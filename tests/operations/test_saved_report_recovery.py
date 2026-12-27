"""Corrupt an earlier report in an isolated database without changing its run."""

import sqlite3
from contextlib import closing

import pytest

from service.domain.canonical import canonical_bytes, content_hash, parse_json
from service.recovery import backup_database, file_sha256, restore_database
from tests.v1.test_workspace import headers, mutate
from tests.v1.test_workspace import workspace as workspace_fixture

workspace = workspace_fixture


def _two_runs(client):
    preset = client.get("/api/v1/workspace", headers=headers()).json()["data"][
        "presets"
    ][0]
    change = mutate(client, "", preset["create_body"])
    path = f"/{change['change_id']}/evaluation-runs"
    body = {
        "suite_version_id": change["suite_version_id"],
        "case_inputs": preset["case_inputs"],
    }
    first = mutate(client, path, body, 1)["run"]
    mutate(client, path, body, 2)
    return first["id"]


def _damage(path, run_id):
    # Preserve the schema, row counts and report checksum. Only comparison
    # against the actual stored evaluation can catch this inconsistency.
    with closing(sqlite3.connect(path)) as db, db:
        trigger = "v1_evaluation_coverage_no_update"
        (sql,) = db.execute(
            "SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?", (trigger,)
        ).fetchone()
        db.execute("DROP TRIGGER v1_evaluation_coverage_no_update")
        (raw,) = db.execute(
            "SELECT canonical_payload FROM v1_evaluation_coverage WHERE run_id=?",
            (run_id,),
        ).fetchone()
        report = parse_json(raw)
        report["cases"][0]["actual_days"] += 1
        db.execute(
            "UPDATE v1_evaluation_coverage SET canonical_payload=?, payload_sha256=? "
            "WHERE run_id=?",
            (
                canonical_bytes(report),
                content_hash("evaluation-coverage", report),
                run_id,
            ),
        )
        db.execute(sql)


def test_backup_rejects_rewritten_day_in_older_run(workspace, tmp_path):
    client, _, _ = workspace
    run_id = _two_runs(client)
    source, backup = tmp_path / "workspace.db", tmp_path / "bad.bak"
    _damage(source, run_id)
    with pytest.raises(ValueError, match="Saved evaluation report"):
        backup_database(source, backup)
    assert not backup.exists()
    assert not list(tmp_path.glob(".caseproof-backup-*"))


def test_restore_checks_older_reports_before_publishing(workspace, tmp_path):
    client, _, _ = workspace
    run_id = _two_runs(client)
    backup, restored = tmp_path / "copy.bak", tmp_path / "restored.db"
    receipt = backup_database(tmp_path / "workspace.db", backup)
    _damage(backup, run_id)
    receipt["backup_sha256"] = file_sha256(backup)
    with pytest.raises(ValueError, match="Saved evaluation report"):
        restore_database(backup, restored, receipt)
    assert not restored.exists()
