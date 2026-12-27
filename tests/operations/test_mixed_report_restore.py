"""A quarantined restore keeps each run's original report and disclosure scope."""

import sqlite3
from contextlib import closing

from sqlalchemy import event, select

from service import models_v1 as m
from service.db import make_engine, session_factory
from service.domain.canonical import canonical_bytes, content_hash, parse_json
from service.evaluation.coverage import read_reports
from service.recovery import backup_database, restore_database
from service.repositories import load_history
from tests.v1.test_day_comparison import _create, _evaluate
from tests.v1.test_workspace import workspace as workspace_fixture

workspace = workspace_fixture


def _historical_writer(session, flush_context, instances):
    """Simulate older writers before INSERT, keeping immutable triggers enabled."""
    for row in list(session.new):
        if not isinstance(row, m.EvaluationCoverage):
            continue
        report = parse_json(row.canonical_payload)
        if report["recorded_revision"] == 2:
            session.expunge(row)
        elif report["recorded_revision"] == 3:
            report["version"] = row.format_version = 1
            for case in report["cases"]:
                del case["actual_days"]
            row.canonical_payload = canonical_bytes(report)
            row.payload_sha256 = content_hash("evaluation-coverage", report)


def _stored_reports(path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        return db.execute(
            "SELECT run_id, format_version, tenant_id, run_input_sha256, "
            "evaluation_sha256, canonical_payload, payload_sha256 "
            "FROM v1_evaluation_coverage ORDER BY tenant_id, run_id"
        ).fetchall()


def test_mixed_reports_survive_quarantine_without_inferring_missing_days(
    workspace, tmp_path
):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    case = preset["case_inputs"][0]
    case["claim_days"] = 0
    event.listen(factory, "before_flush", _historical_writer)
    try:
        missing = _evaluate(client, change_id, preset, 1)
        legacy = _evaluate(client, change_id, preset, 2)
    finally:
        event.remove(factory, "before_flush", _historical_writer)
    current = _evaluate(client, change_id, preset, 3)
    assert missing["run_input_sha256"] == current["run_input_sha256"]
    assert legacy["run_input_sha256"] == current["run_input_sha256"]
    case["case_context"]["contract_date"] = None
    incomplete = _evaluate(client, change_id, preset, 4)
    assert incomplete["case_results"][0]["error_code"] == "MISSING_REQUIRED_DATE"

    source = tmp_path / "workspace.db"
    backup, restored = tmp_path / "mixed.bak", tmp_path / "quarantined.db"
    before = _stored_reports(source)
    assert sorted(row[:2] for row in before) == sorted(
        [(legacy["id"], 1), (current["id"], 2), (incomplete["id"], 2)]
    )
    receipt = backup_database(source, backup)
    result = restore_database(backup, restored, receipt)
    assert result["authorization_state"] == "QUARANTINED"
    assert _stored_reports(source) == _stored_reports(backup) == before
    assert _stored_reports(restored) == before

    # Inspect offline as the owner. No actors are reactivated for these reads.
    engine = make_engine("sqlite:///" + restored.as_posix())
    try:
        with session_factory(engine)() as db:
            assert not any(db.scalars(select(m.Actor.enabled)))
            history = load_history(db, "fictional", change_id)
            assert history["runs"] == [missing, legacy, current, incomplete]
            reports = [read_reports(db, history, run) for run in history["runs"]]
    finally:
        engine.dispose()

    assert reports[0]["coverage"] == {
        "version": 1,
        "availability": "UNAVAILABLE",
        "run_id": missing["id"],
        "reason": "NO_SAVED_COVERAGE",
    }
    for run, report in zip(history["runs"], reports, strict=True):
        coverage, days = report["coverage"], report["days"]
        assert coverage["run_id"] == days["run_id"] == run["id"]
        assert [c["case_id"] for c in days["cases"]] == ["harbor-base"]
        assert coverage["version"] == 1
        if run["id"] != missing["id"]:
            assert coverage["availability"] == "AVAILABLE"
            assert "actual_days" not in coverage["cases"][0]
    assert [
        (c["status"], c["actual_days"], c["expected_days"], c["delta_days"])
        for report in reports
        for c in report["days"]["cases"]
    ] == [
        ("NOT_RECORDED", None, None, None),
        ("NOT_RECORDED", None, None, None),
        ("AVAILABLE", 0, 12, -12),
        ("INCONCLUSIVE", None, None, None),
    ]
