"""Revoke a credential while a runtime command demonstrably waits on PG17."""

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep

import pytest
from sqlalchemy import event, select, text, update

from service import models_v1 as m
from service.api.errors import DomainError
from service.auth import current_actor
from service.commands import execute_command
from service.domain.canonical import canonical_bytes
from tests.v1.helpers import command


def tenant_owner(connection, actor):
    connection.execute(
        text("SELECT set_config('app.tenant_id', :tenant, true)"),
        {"tenant": actor.tenant_id},
    )
    connection.exec_driver_sql("SET LOCAL lock_timeout = '3s'")


def effects(pg_factory, actor):
    with pg_factory.begin() as db:
        current_actor(db, actor)
        return {
            t.name: db.execute(select(t).order_by(*t.primary_key.columns)).all()
            for t in m.BaseV1.metadata.tables.values()
        }


def confirm_blocking(owner, worker_pid):
    deadline = monotonic() + 6
    # Arrival at an ORM event alone does not prove a real row lock wait.
    while not owner.scalar(
        text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:worker))"),
        {"worker": worker_pid},
    ):
        assert monotonic() < deadline, "no confirmed row lock wait"
        sleep(0.02)


@pytest.mark.parametrize(
    "action,revocation,denial",
    [
        ("create", {"roles_payload": canonical_bytes(["AUDITOR"])}, "FORBIDDEN"),
        ("replay", {"enabled": False}, "UNAUTHENTICATED"),
        ("evaluate", {"roles_payload": canonical_bytes(["AUDITOR"])}, "FORBIDDEN"),
    ],
    ids=[
        "new-after-role-change",
        "same-key-after-deactivation",
        "evaluation-change-lock",
    ],
)
def test_revoke_during_confirmed_lock_wait(
    pg_factory, pg_owner_engine, pg_seed, action, revocation, denial
):
    actors, body = pg_seed
    actor = actors["analyst"]
    head = select(m.TenantAuditHead.tenant_id).where(
        m.TenantAuditHead.tenant_id == actor.tenant_id
    )
    blocked_row = head
    request = command(body)
    if action == "replay":
        assert not execute_command(pg_factory, actor, request).replayed
    elif action == "evaluate":
        identity = execute_command(pg_factory, actor, request).data["change_id"]
        blocked_row = select(m.Change.id).where(
            m.Change.tenant_id == actor.tenant_id, m.Change.id == identity
        )
        request = command(
            {
                "suite_version_id": body["suite_version_id"],
                "case_inputs": [
                    {"case_id": case, "claim_days": 30, "case_context": {}}
                    for case in ("case-a", "case-b")
                ],
            },
            "evaluation-runs",
            identity,
            1,
        )
    before = effects(pg_factory, actor)
    announced = Queue()
    looked_up = []

    def contender():
        session = pg_factory()
        pinned = []

        @event.listens_for(session, "do_orm_execute")
        def detect_head(state):
            if not state.is_select:
                return
            columns = getattr(state.statement, "column_descriptions", ())
            entity = columns[0].get("entity") if columns else None
            if entity is m.IdempotencyRecord:
                looked_up.append(True)
            if entity is m.TenantAuditHead and not pinned:
                cached = session.get(m.Actor, (actor.tenant_id, actor.actor_id))
                assert cached.enabled
                pinned.append(cached)
                conn = session.connection()
                conn.exec_driver_sql("SET LOCAL lock_timeout = '12s'")
                announced.put(conn.scalar(text("SELECT pg_backend_pid()")))

        try:
            result = execute_command(lambda: session, actor, request)
        except DomainError as exc:
            return exc.code
        return "replayed" if result.replayed else "created"

    target = (m.Actor.tenant_id == actor.tenant_id) & (m.Actor.id == actor.actor_id)
    original = None
    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            with pg_owner_engine.begin() as owner:
                tenant_owner(owner, actor)
                owner.execute(blocked_row.with_for_update()).one()
                original = owner.execute(
                    select(m.Actor.enabled, m.Actor.roles_payload).where(target)
                ).one()
                waiting = pool.submit(contender)
                confirm_blocking(owner, announced.get(timeout=8))
                if action == "evaluate":
                    # The worker must already hold the visible head while waiting for this change.
                    assert owner.scalar(head) == actor.tenant_id
                    assert owner.scalar(head.with_for_update(skip_locked=True)) is None
                revoke = update(m.Actor).where(target).values(**revocation)
                assert owner.execute(revoke).rowcount == 1
            outcome = waiting.result(timeout=15)
    finally:
        # pg_seed is session-scoped. Restore only our synthetic actor.
        if original is not None:
            with pg_owner_engine.begin() as owner:
                tenant_owner(owner, actor)
                owner.execute(
                    update(m.Actor)
                    .where(target)
                    .values(
                        enabled=original.enabled, roles_payload=original.roles_payload
                    )
                )
    after = effects(pg_factory, actor)
    changed = [name for name in before if before[name] != after[name]]
    assert (outcome, looked_up, changed) == (denial, [], [])
