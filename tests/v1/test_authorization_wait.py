"""Inject a revocation at each lock boundary in the command transaction.

SQLite serializes writers with BEGIN IMMEDIATE. This is a controlled state
change on the same connection, with real concurrent waits tested on PG17.
"""

import pytest
from sqlalchemy import event, update

from service import models_v1 as m
from service.api.errors import DomainError
from service.auth import current_actor
from service.commands import execute_command
from service.domain.canonical import canonical_bytes
from tests.v1.helpers import command, dump, pending_release, setup


@pytest.fixture
def workspace(tmp_path):
    factory, actors, body = setup(tmp_path)
    try:
        yield factory, actors, body
    finally:
        factory.kw["bind"].dispose()


def revoke(db, actor, disable):
    # Use Core so the cached ORM object retains its original credentials.
    table = m.Actor.__table__
    target = (table.c.tenant_id == actor.tenant_id) & (table.c.id == actor.actor_id)
    changes = (
        {"enabled": False}
        if disable
        else {"roles_payload": canonical_bytes(["AUDITOR"])}
    )
    assert (
        db.connection().execute(update(table).where(target).values(**changes)).rowcount
        == 1
    )


@pytest.mark.parametrize(
    "lock,existing,disable",
    [
        (m.TenantAuditHead, False, True),
        (m.TenantAuditHead, True, False),
        (m.Change, False, False),
        (m.Change, True, True),
    ],
    ids=[
        "create-disabled",
        "create-replay-demoted",
        "release-demoted",
        "release-replay-disabled",
    ],
)
def test_revocation_precedes_lookup_and_has_no_effects(
    workspace, lock, existing, disable
):
    factory, actors, body = workspace
    if lock is m.TenantAuditHead:
        actor = actors["analyst"]
        request = command(body)
    else:
        identity = pending_release(factory, actors, body)
        actor = actors["approver"]
        request = command(
            {"decision": "APPROVE", "reason": "Synthetic release review"},
            "release-decision",
            identity,
            4,
        )
    original = execute_command(factory, actor, request) if existing else None
    before = dump(factory)
    session = factory()
    trace = []
    pinned = []

    @event.listens_for(session, "do_orm_execute")
    def at_lock(state):
        if not state.is_select:
            return
        columns = getattr(state.statement, "column_descriptions", ())
        entity = columns[0].get("entity") if columns else None
        trace.append(entity)
        if entity is lock and not pinned:
            assert m.Actor in trace
            if lock is m.Change:
                assert m.TenantAuditHead in trace
            cached = session.get(m.Actor, (actor.tenant_id, actor.actor_id))
            assert cached.enabled and cached.roles_payload == canonical_bytes(
                sorted(actor.roles)
            )
            pinned.append(cached)
            revoke(session, actor, disable)

    try:
        result = execute_command(lambda: session, actor, request)
    except DomainError as exc:
        outcome = exc.code
    else:
        outcome = "replayed" if result.replayed else "created"
    assert len(pinned) == 1
    after = dump(factory)
    changed = [name for name in before if before[name] != after[name]]
    denial = "UNAUTHENTICATED" if disable else "FORBIDDEN"
    assert (outcome, trace.count(m.IdempotencyRecord), changed) == (denial, 0, [])

    # The injected update rolls back too. The original key must still work.
    retry = execute_command(factory, actor, request)
    assert retry.replayed is existing
    if original is not None:
        assert retry.data == original.data
        assert dump(factory) == before


def test_current_actor_reads_credentials_even_when_identity_is_cached(workspace):
    factory, actors, _ = workspace
    actor = actors["analyst"]
    with factory.begin() as db:
        cached = db.get(m.Actor, (actor.tenant_id, actor.actor_id))
        assert cached.enabled and current_actor(db, actor).roles == actor.roles
        revoke(db, actor, disable=False)
        assert current_actor(db, actor).roles == frozenset({"AUDITOR"})
