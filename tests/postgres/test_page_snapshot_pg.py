"""One page, one snapshot, then a clean checkout of the same PG17 backend."""

import hashlib
from functools import partial

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select, text

from service import models_v1 as m
from service.auth import current_actor
from service.commands import execute_command
from service.db import session_factory
from service.domain.types import json_payload
from service.workspace import create_workspace_app
from tests.v1.helpers import command
from tests.v1.test_workspace import headers


def test_page_pins_one_revision_and_returns_a_clean_backend(
    pg_database, pg_factory, pg_engine, pg_seed, monkeypatch
):
    actors, body = pg_seed
    actor = actors["analyst"]
    created = execute_command(pg_factory, actor, command(body)).data
    identity = created["change_id"]
    # Target our row even when earlier tests populated the session-scoped tenant.
    with pg_factory.begin() as db:
        current_actor(db, actor)
        previous = db.scalar(
            select(m.Change.id)
            .where(m.Change.tenant_id == actor.tenant_id, m.Change.id < identity)
            .order_by(m.Change.id.desc())
            .limit(1)
        )
    params = {"limit": 1}
    if previous:
        params["after"] = previous
    evaluation = command(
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
    token = headers()["Authorization"].removeprefix("Bearer ")
    registry = {
        hashlib.sha256(token.encode()).hexdigest(): {
            "tenant_id": actor.tenant_id,
            "actor_id": actor.actor_id,
        }
    }
    monkeypatch.setenv("CASEPROOF_DEMO_MODE", "1")
    reader = create_engine(
        pg_database.app_url,
        isolation_level="READ COMMITTED",
        pool_size=1,
        max_overflow=0,
        pool_timeout=5,
    )
    committed = []

    @event.listens_for(reader, "after_cursor_execute")
    def evaluate_after_selection(conn, cursor, sql, parameters, context, many):
        if committed or "v1_change" not in sql.split() or "LIMIT" not in sql:
            return
        assert conn.scalar(text("SHOW transaction_isolation")) == "repeatable read"
        assert conn.scalar(text("SELECT pg_backend_pid()")) == backend
        # Both sessions use the non-owner role. Commit before history is read.
        with pg_engine.begin() as writer:
            writer.exec_driver_sql("SET LOCAL lock_timeout = '3s'")
            assert writer.scalar(text("SELECT pg_backend_pid()")) != backend
            result = execute_command(
                partial(pg_factory, bind=writer), actor, evaluation
            )
        assert result.result_revision == 2
        committed.append(result.data["run"]["id"])

    def assert_clean_checkout():
        with reader.connect() as conn:
            assert conn.scalar(text("SELECT pg_backend_pid()")) == backend
            assert conn.scalar(text("SHOW transaction_isolation")) == "read committed"
            assert not conn.scalar(
                text("SELECT current_setting('app.tenant_id', true)")
            )
            assert conn.scalar(text("SELECT count(*) FROM v1_actor")) == 0

    try:
        with reader.connect() as conn:
            backend = conn.scalar(text("SELECT pg_backend_pid()"))
        app = create_workspace_app(session_factory(reader), registry)
        path = "/api/v1/changes"
        with TestClient(app) as client:
            first = client.get(path, headers=headers(), params=params)
            assert first.status_code == 200 and len(committed) == 1
            assert first.json()["data"] == [json_payload(created)]
            assert_clean_checkout()
            # Invalid paging arguments roll back after actor authentication.
            assert (
                client.get(path, headers=headers(), params={"limit": 0}).status_code
                == 422
            )
            assert_clean_checkout()
            latest = client.get(path, headers=headers(), params=params)
            assert latest.status_code == 200
            (row,) = latest.json()["data"]
            assert row["change_id"] == identity and row["revision"] == 2
            assert row["active_run_id"] == committed[0]
    finally:
        reader.dispose()
