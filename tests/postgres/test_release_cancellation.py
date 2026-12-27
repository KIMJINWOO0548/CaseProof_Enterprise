"""Observe a cancelled release from a second physical PostgreSQL session."""

from asyncio import CancelledError
from functools import partial

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from service import commands
from service.auth import current_actor
from service.models_v1 import Change, IdempotencyRecord
from service.repositories import load_history
from tests.v1.helpers import command, pending_release


@pytest.mark.parametrize(
    "failure",
    [CancelledError, DBAPIError],
    ids=["request-cancelled", "statement-timeout"],
)
def test_release_cancelled_after_result_flush(
    pg_engine, pg_factory, pg_seed, monkeypatch, failure
):
    actors, body = pg_seed
    approver = actors["approver"]
    identity = pending_release(pg_factory, actors, body)
    request = command(
        {"decision": "APPROVE", "reason": "Synthetic release review"},
        "release-decision",
        identity,
        4,
    )
    record = select(
        IdempotencyRecord.change_id,
        IdempotencyRecord.result_revision,
        IdempotencyRecord.payload_sha256,
    ).where(
        IdempotencyRecord.tenant_id == approver.tenant_id,
        IdempotencyRecord.actor_id == approver.actor_id,
        IdempotencyRecord.key == request.key,
    )

    def observe(factory):
        # A fresh transaction for each read prevents an old snapshot masking a commit.
        with factory() as db, db.begin():
            current_actor(db, approver)
            db.execute(text("SET LOCAL lock_timeout = '2s'"))
            history = load_history(db, approver.tenant_id, identity)
            return history, db.execute(record).one_or_none()

    with pg_engine.connect() as writer, pg_engine.connect() as observer:
        writing = partial(pg_factory, bind=writer)
        observing = partial(pg_factory, bind=observer)
        with observer.begin():
            observer_pid = observer.scalar(text("SELECT pg_backend_pid()"))
        before, missing = observe(observing)
        assert before["snapshot"]["status"] == "PENDING_RELEASE"
        assert before["snapshot"]["revision"] == 4 and missing is None
        during = []
        delayed_query = "SELECT pg_sleep(2)"

        def interrupt(stage):
            if stage != "idempotency":
                return
            assert writer.scalar(text("SELECT pg_backend_pid()")) != observer_pid
            # Read the flushed SQL rows directly, without triggering an ORM autoflush.
            assert writer.execute(record).one()[:2] == (identity, 5)
            envelope = select(Change.approval_envelope_sha256).where(
                Change.tenant_id == approver.tenant_id, Change.id == identity
            )
            assert writer.scalar(envelope) is not None
            during.append(observe(observing))
            if failure is CancelledError:
                raise CancelledError("cancelled before commit")
            # Limit the timeout to this deliberately delayed statement.
            writer.exec_driver_sql("SET LOCAL statement_timeout = '100ms'")
            writer.exec_driver_sql(delayed_query)
            pytest.fail("PostgreSQL did not interrupt the delayed query")

        with monkeypatch.context() as patch:
            patch.setattr(commands, "checkpoint", interrupt)
            with pytest.raises(failure) as stopped:
                commands.execute_command(writing, approver, request)
        if failure is DBAPIError:
            assert stopped.value.statement == delayed_query
            assert stopped.value.orig.sqlstate == "57014"
        assert during == [(before, None)]
        assert not writer.in_transaction()
        assert observe(observing) == (before, None)

        # Reuse the original key on the other backend, then replay on the cancelled one.
        saved = commands.execute_command(observing, approver, request)
        assert not saved.replayed and saved.result_revision == 5
        after, committed = observe(writing)
        assert committed is not None and committed[:2] == (identity, 5)
        assert after["snapshot"] == saved.data
        assert after["snapshot"]["status"] == "APPROVED_FOR_DEMO"
        assert after["tenant_head"]["sequence"] == before["tenant_head"]["sequence"] + 1
        assert [note["stage"] for note in after["decisions"]] == ["DOMAIN", "RELEASE"]
        assert after["assessment"] and after["envelope"]

        replay = commands.execute_command(writing, approver, request)
        assert replay.replayed and replay.data == saved.data
        assert observe(observing) == (after, committed)
