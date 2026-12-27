"""A queue page shares a chain check within one consistent database view."""

import sqlite3
from contextlib import closing

import pytest
from sqlalchemy import event, text, update

from service import models_v1 as m
from service import repositories
from service.api.errors import DomainError
from service.commands import execute_command
from service.domain.types import ActorContext
from tests.v1.helpers import command, dump
from tests.v1.test_change_pagination import create
from tests.v1.test_workspace import headers
from tests.v1.test_workspace import workspace as workspace_fixture

workspace = workspace_fixture


def test_each_page_checks_the_entire_chain_once_and_only_visible_revisions(
    workspace, monkeypatch
):
    client, _, _ = workspace
    ids = sorted(create(client, title=f"Synthetic {i}") for i in range(4))
    original = repositories.decode
    events, revisions = [], []

    def observe(row, *args, **kwargs):
        value = original(row, *args, **kwargs)
        if isinstance(row, m.AuditEvent):
            events.append(value["sequence"])
        if isinstance(row, m.ChangeRevision):
            revisions.append(value["change_id"])
        return value

    monkeypatch.setattr(repositories, "decode", observe)
    page = client.get("/api/v1/changes?limit=3", headers=headers()).json()
    assert [row["change_id"] for row in page["data"]] == ids[:3]
    assert sorted(events) == [1, 2, 3, 4]
    assert sorted(revisions) == ids[:3]
    events.clear()
    revisions.clear()
    next_page = client.get(
        "/api/v1/changes", headers=headers(), params={"after": ids[2]}
    ).json()
    assert [row["change_id"] for row in next_page["data"]] == ids[3:]
    assert sorted(events) == [1, 2, 3, 4]
    assert revisions == ids[3:]


def test_a_concurrent_commit_cannot_mix_two_revisions_in_one_page(workspace, tmp_path):
    client, factory, _ = workspace
    identity = create(client)
    preset = client.get("/api/v1/workspace", headers=headers()).json()["data"][
        "presets"
    ][0]
    engine = factory.kw["bind"]
    engine.dispose()
    with closing(sqlite3.connect(tmp_path / "workspace.db")) as connection:
        assert connection.execute("PRAGMA journal_mode=WAL").fetchone() == ("wal",)
    committed = []

    def evaluate_after_page_selection(conn, cursor, sql, parameters, context, many):
        if committed or "v1_change" not in sql.split() or "LIMIT" not in sql:
            return
        actor = ActorContext("fictional", "analyst", frozenset({"ANALYST"}))
        body = {
            "suite_version_id": preset["create_body"]["suite_version_id"],
            "case_inputs": preset["case_inputs"],
        }
        result = execute_command(
            factory, actor, command(body, "evaluation-runs", identity, 1)
        )
        committed.append(result.result_revision)

    event.listen(engine, "after_cursor_execute", evaluate_after_page_selection)
    try:
        first = client.get("/api/v1/changes", headers=headers()).json()["data"][0]
    finally:
        event.remove(engine, "after_cursor_execute", evaluate_after_page_selection)
    assert committed == [2]
    assert first["status"] == "DRAFT"
    assert first["revision"] == 1 and first["active_run_id"] is None
    latest = client.get("/api/v1/changes", headers=headers()).json()["data"][0]
    assert latest["revision"] == 2 and latest["active_run_id"]


def test_related_reads_preserve_primary_key_order_without_fetching_payloads(workspace):
    _, factory, _ = workspace
    engine = factory.kw["bind"]
    projections = []

    def observe(conn, cursor, sql, parameters, context, many):
        if sql.lstrip().startswith("SELECT"):
            projections.append((sql, [column[0] for column in cursor.description]))

    event.listen(engine, "after_cursor_execute", observe)
    try:
        with factory.begin() as db:
            repositories.lock_related(db, "fictional")
    finally:
        event.remove(engine, "after_cursor_execute", observe)
    expected = sorted(
        (
            table
            for table in m.BaseV1.metadata.tables.values()
            if table.info.get("immutable")
            and table is not m.IdempotencyRecord.__table__
        ),
        key=lambda table: table.name,
    )
    assert len(projections) == len(expected)
    for (sql, columns), table in zip(projections, expected, strict=True):
        keys = [column.name for column in table.primary_key]
        assert columns == keys
        assert f"FROM {table.name} " in " ".join(sql.split())
        assert f"WHERE {table.name}.tenant_id =" in sql
        assert sql.strip().endswith(
            "ORDER BY " + ", ".join(f"{table.name}.{key}" for key in keys)
        )


@pytest.mark.parametrize("damage", ["revision", "audit-event"])
def test_off_page_damage_has_the_correct_scope(workspace, damage):
    client, factory, _ = workspace
    first, second, hidden = sorted(
        create(client, title=f"Synthetic page item {i}") for i in range(3)
    )
    foreign = create(client, actor="other")

    def read(actor="analyst", **params):
        response = client.get(
            "/api/v1/changes", headers=headers(actor), params={"limit": 2, **params}
        )
        assert response.status_code == 200
        return response.json()

    original = read()
    other = read("other")
    assert [row["change_id"] for row in original["data"]] == [first, second]
    assert [row["change_id"] for row in other["data"]] == [foreign]
    assert all(row["status"] == "DRAFT" for row in original["data"] + other["data"])

    # Alter just the lookahead row in this disposable SQLite workspace.
    with factory.begin() as db:
        if damage == "revision":
            db.execute(text("DROP TRIGGER v1_change_revision_no_update"))
            target = update(m.ChangeRevision).where(
                m.ChangeRevision.tenant_id == "fictional",
                m.ChangeRevision.change_id == hidden,
            )
        else:
            db.execute(text("DROP TRIGGER v1_audit_event_no_update"))
            target = update(m.AuditEvent).where(
                m.AuditEvent.tenant_id == "fictional", m.AuditEvent.subject_id == hidden
            )
        assert db.execute(target.values(payload_sha256="f" * 64)).rowcount == 1

    before = dump(factory)
    page = read()
    assert page["pagination"] == {"limit": 2, "next_cursor": second}
    assert [row["change_id"] for row in page["data"]] == [first, second]
    last = read(after=second)
    assert last["pagination"]["next_cursor"] is None
    assert [row["change_id"] for row in last["data"]] == [hidden]

    invalid = last["data"]
    if damage == "revision":
        assert page == original
    else:
        # All of this tenant's entries depend on the same complete audit chain.
        invalid = page["data"] + invalid
    for row in invalid:
        assert row == {
            "change_id": row["change_id"],
            "tenant_id": "fictional",
            "title": "기록 무결성 오류",
            "pack_version_id": "—",
            "revision": 1,
            "status": "INTEGRITY_INVALID",
        }
    assert read("other") == other
    assert dump(factory) == before


def test_mixed_tenant_page_is_rejected_before_projection(workspace):
    client, factory, _ = workspace
    own, foreign = create(client), create(client, actor="other")
    with factory.begin() as db:
        rows = [
            db.get(m.Change, ("fictional", own)),
            db.get(m.Change, ("other", foreign)),
        ]
        with pytest.raises(DomainError) as denied:
            repositories.page_snapshots(db, "fictional", rows)
        assert denied.value.code == "NOT_FOUND"
