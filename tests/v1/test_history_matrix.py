"""Verify the exact ordered history handed to the approval verifier."""

from copy import deepcopy

import pytest

from service.commands import execute_command
from service.domain.evidence import verify_evidence
from service.repositories import load_history
from tests.v1.helpers import command, evaluated, setup
from tests.v1.test_runs import inputs


@pytest.fixture(scope="module")
def approved_history(tmp_path_factory):
    factory, actors, body = setup(tmp_path_factory.mktemp("history-matrix"))
    try:
        identity, _ = evaluated(factory, actors, body, claim_days=29)
        decision = {"decision": "APPROVE", "reason": "Reviewed synthetic cases"}
        for revision, (actor, route, payload) in enumerate(
            [
                ("analyst", "evaluation-runs", inputs(body)),
                ("analyst", "submit", {}),
                ("reviewer", "domain-decision", decision),
                ("approver", "release-decision", decision),
            ],
            start=2,
        ):
            execute_command(
                factory, actors[actor], command(payload, route, identity, revision)
            )
        with factory() as db:
            return load_history(db, "tenant-a", identity)
    finally:
        factory.kw["bind"].dispose()


def test_three_distinct_actors_can_approve_after_reevaluation(approved_history):
    history = approved_history
    assert [r["gate_summary"] for r in history["runs"]] == ["BLOCK", "PASS"]
    assert history["snapshot"]["requester_id"] == "analyst"
    assert [d["actor_id"] for d in history["decisions"]] == ["reviewer", "approver"]
    evidence = verify_evidence(history)
    assert evidence["historical_integrity"] == "VALID"
    assert evidence["approved_revision"] == 6


def assert_invalid(history):
    evidence = verify_evidence(history)
    assert evidence["historical_integrity"] == "INVALID"
    assert evidence["approved_revision"] is None
    assert evidence["envelope_sha256"] is None


@pytest.mark.parametrize(
    "collection", ["snapshots", "transitions", "runs", "decisions", "events"]
)
@pytest.mark.parametrize("damage", ["missing", "duplicate", "swapped"])
def test_corrupt_ordered_history(approved_history, collection, damage):
    history = deepcopy(approved_history)
    records = history[collection]
    if damage == "missing":
        del records[0]
    elif damage == "duplicate":
        records.insert(1, deepcopy(records[0]))
    else:
        records[0], records[1] = records[1], records[0]
    assert_invalid(history)


@pytest.mark.parametrize(
    "collection,field,value",
    [
        ("snapshots", "status", "PENDING_RELEASE"),
        ("snapshots", "revision", 7),
        ("snapshots", "requester_id", "reviewer"),
        ("snapshots", "owner_id", "approver"),
        ("snapshots", "assessment_sha256", "0" * 64),
        ("transitions", "to_state", "PENDING_RELEASE"),
        ("transitions", "revision_to", 7),
        ("transitions", "actor_id", "reviewer"),
        ("transitions", "next_snapshot_sha256", "0" * 64),
        ("runs", "gate_summary", "PASS"),
        ("runs", "recorded_revision", 7),
        ("runs", "actor_id", "approver"),
        ("runs", "run_input_sha256", "0" * 64),
        ("decisions", "decision", "REJECT"),
        ("decisions", "output_revision", 7),
        ("decisions", "actor_id", "analyst"),
        ("decisions", "assessment_sha256", "0" * 64),
        ("events", "kind", "DOMAIN_APPROVE"),
        ("events", "sequence", 7),
        ("events", "actor_id", "approver"),
        ("events", "transition_sha256", "0" * 64),
    ],
)
def test_corrupt_historical_field(approved_history, collection, field, value):
    history = deepcopy(approved_history)
    record = history[collection][0]
    assert record[field] != value
    record[field] = value
    assert_invalid(history)
