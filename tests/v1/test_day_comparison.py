"""Saved synthetic day values belong to a particular validated run."""

from uuid import uuid4

import pytest
from jsonschema import Draft202012Validator
from sqlalchemy import select, text

from service import models_v1 as m
from service.domain.canonical import canonical_bytes, content_hash, parse_json
from tests.v1.helpers import dump
from tests.v1.test_contracts import assert_schema
from tests.v1.test_evaluation_csv_preview import _csv, _preview
from tests.v1.test_http import request
from tests.v1.test_run_comparison import saved_pair
from tests.v1.test_workspace import headers, mutate
from tests.v1.test_workspace import workspace as workspace_fixture

workspace = workspace_fixture


def _create(client, index=0):
    preset = client.get("/api/v1/workspace", headers=headers()).json()["data"][
        "presets"
    ][index]
    change = mutate(client, "", preset["create_body"])
    return change["change_id"], preset


def _evaluate(client, change_id, preset, revision=1):
    body = {
        "suite_version_id": preset["create_body"]["suite_version_id"],
        "case_inputs": preset["case_inputs"],
    }
    return mutate(client, f"/{change_id}/evaluation-runs", body, revision)["run"]


def _read(client, run, role="reviewer"):
    url = (
        f"/api/v1/changes/{run['change_id']}/evaluation-runs/{run['id']}/day-comparison"
    )
    response = client.get(url, headers=headers(role))
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert_schema(data, "evaluation-day-comparison-v1.schema.json")
    assert data == {
        "schema": "evaluation_day_comparison_v1",
        "run_id": run["id"],
        "recorded_revision": run["recorded_revision"],
        "run_input_sha256": run["run_input_sha256"],
        "cases": data["cases"],
    }
    return data["cases"]


def _case(case_id, status, actual=None, expected=None):
    return {
        "case_id": case_id,
        "status": status,
        "actual_days": actual,
        "expected_days": expected,
        "delta_days": None if actual is None else actual - expected,
    }


def test_saved_days_are_run_specific_after_csv_correction_and_approval(workspace):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    preset["case_inputs"][0]["claim_days"] = 0
    first = _evaluate(client, change_id, preset)
    preset["case_inputs"][0]["claim_days"] = 12
    preview = _preview(client, change_id, _csv(preset), revision=2).json()["data"]
    assert preview["ready"]
    path = f"/{change_id}/evaluation-runs"
    second = mutate(client, path, preview["evaluation"], 2)["run"]
    mutate(client, f"/{change_id}/submit", {}, 3)
    for revision, (stage, actor) in enumerate(
        [("domain", "reviewer"), ("release", "approver")], start=4
    ):
        mutate(
            client,
            f"/{change_id}/{stage}-decision",
            {"decision": "APPROVE", "reason": "Synthetic review completed"},
            revision,
            actor,
        )
    before = dump(factory)
    assert _read(client, first) == [_case("harbor-base", "AVAILABLE", 0, 12)]
    assert _read(client, second, "auditor") == [
        _case("harbor-base", "AVAILABLE", 12, 12)
    ]
    assert first["case_results"][0]["verdict"] == "FAIL"
    assert second["case_results"][0]["verdict"] == "PASS"
    assert_schema(first, "evaluation-run-v2.schema.json")
    url = f"/api/v1/changes/{change_id}/evaluation-runs/{first['id']}/coverage"
    coverage = client.get(url, headers=headers()).json()["data"]
    assert_schema(coverage, "evaluation-coverage-v1.schema.json")
    assert coverage["version"] == 1 and "actual_days" not in coverage["cases"][0]
    assert dump(factory) == before


def test_public_presets_only_and_no_days_for_inconclusive_case(workspace):
    client, factory, _ = workspace
    for index, case_id, expected in [(1, "orchard-base", 18), (2, "lantern-base", 24)]:
        change_id, preset = _create(client, index)
        case = preset["case_inputs"][0]
        case["claim_days"] = 9999
        run = _evaluate(client, change_id, preset)
        assert _read(client, run, "approver") == [
            _case(case_id, "AVAILABLE", 9999, expected)
        ]
    case["case_context"] = {}
    incomplete = _evaluate(client, change_id, preset, revision=2)
    assert incomplete["case_results"][0]["verdict"] == "INCONCLUSIVE"
    assert _read(client, incomplete) == [_case(case_id, "INCONCLUSIVE")]
    with factory() as db:
        records = db.scalars(select(m.EvaluationCoverage)).all()
        assert len(records) == 3
        assert {row.format_version for row in records} == {2}
        stored = next(row for row in records if row.run_id == incomplete["id"])
        assert parse_json(stored.canonical_payload)["cases"][0]["actual_days"] is None


@pytest.fixture
def private_pack(monkeypatch):
    """Seed a synthetic pack with the public name and an unpublished policy."""
    from service import workspace as profile

    original = profile.add_payload

    def seed_variant(db, model, payload):
        if model is m.PolicySnapshot:
            payload["pack_snapshot"]["rules"][0]["clause_id"] = "internal-clause"
        return original(db, model, payload)

    monkeypatch.setattr(profile, "add_payload", seed_variant)


@pytest.mark.usefixtures("private_pack")
def test_public_name_and_synthetic_flags_do_not_authorize_a_different_pack(workspace):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    run = _evaluate(client, change_id, preset)
    assert run["case_results"][0]["verdict"] == "PASS"
    url = f"/api/v1/changes/{change_id}/evaluation-runs/{run['id']}/coverage"
    report = client.get(url, headers=headers()).json()["data"]
    assert report["clauses"][0]["clause_id"] == "internal-clause"
    with factory() as db:
        record = db.scalars(select(m.EvaluationCoverage)).one()
        assert parse_json(record.canonical_payload)["cases"][0]["actual_days"] is None
    assert _read(client, run) == [_case("harbor-base", "NOT_RECORDED")]


def test_arbitrary_suite_is_never_a_day_source(tmp_path):
    app, factory, change_id, first, _ = saved_pair(tmp_path)
    url = f"/api/v1/changes/{change_id}/evaluation-runs/{first['id']}/day-comparison"
    response = request(app, "GET", url)
    assert response.status_code == 200
    assert response.json()["data"]["cases"] == [
        _case("case-a", "NOT_RECORDED"),
        _case("case-b", "NOT_RECORDED"),
    ]
    with factory() as db:
        for record in db.scalars(select(m.EvaluationCoverage)):
            cases = parse_json(record.canonical_payload)["cases"]
            assert all(case["actual_days"] is None for case in cases)


def test_day_comparison_reauthorizes_and_matches_its_openapi_responses(workspace):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    run = _evaluate(client, change_id, preset)
    other_id, _ = _create(client)
    template = "/api/v1/changes/{change_id}/evaluation-runs/{run_id}/day-comparison"
    path = template.format(change_id=change_id, run_id=run["id"])
    route = client.get("/openapi.json").json()["paths"][template]["get"]
    responses = route["responses"]
    assert {"200", "401", "403", "404", "409", "422", "500", "503"} <= responses.keys()

    def check(response, status):
        assert response.status_code == status
        schema = responses[str(status)]["content"]["application/json"]["schema"]
        assert schema["required"] == ["data" if status == 200 else "error"]
        Draft202012Validator.check_schema(schema)
        Draft202012Validator(schema).validate(response.json())

    check(client.get(path, headers=headers()), 200)
    check(client.get(path), 401)
    check(client.get(path, headers=headers("other")), 404)
    check(client.get(path.replace(change_id, other_id), headers=headers()), 404)
    check(client.get(path.replace(run["id"], str(uuid4())), headers=headers()), 404)
    check(client.get(path + "?extra=1", headers=headers()), 422)
    with factory.begin() as db:
        db.get(m.Actor, ("fictional", "reviewer")).roles_payload = canonical_bytes([])
    check(client.get(path, headers=headers("reviewer")), 403)


def _replace_report(factory, report):
    """Install a saved historical or inconsistent specimen in this temporary DB."""
    with factory.begin() as db:
        db.execute(text("DROP TRIGGER v1_evaluation_coverage_no_update"))
        row = db.scalars(select(m.EvaluationCoverage)).one()
        row.format_version = report["version"]
        row.canonical_payload = canonical_bytes(report)
        row.payload_sha256 = content_hash("evaluation-coverage", report)


def test_old_coverage_and_missing_coverage_never_supply_inferred_numbers(workspace):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    run = _evaluate(client, change_id, preset)
    url = f"/api/v1/changes/{change_id}/evaluation-runs/{run['id']}/coverage"
    report = client.get(url, headers=headers()).json()["data"]
    assert_schema(report, "evaluation-coverage-v1.schema.json")
    _replace_report(factory, report)
    assert _read(client, run) == [_case("harbor-base", "NOT_RECORDED")]
    assert client.get(url, headers=headers()).json()["data"] == report
    with factory.begin() as db:
        db.execute(text("DROP TRIGGER v1_evaluation_coverage_no_delete"))
        db.execute(text("DELETE FROM v1_evaluation_coverage"))
    assert _read(client, run) == [_case("harbor-base", "NOT_RECORDED")]
    assert (
        client.get(url, headers=headers()).json()["data"]["reason"]
        == "NO_SAVED_COVERAGE"
    )


@pytest.mark.parametrize(
    "issue",
    [
        "revision",
        "case",
        "total",
        "days",
        "extra",
        "version",
        "candidate",
        "scope",
        "reason",
    ],
)
def test_inconsistent_saved_reports_are_withheld_from_both_views(workspace, issue):
    client, factory, _ = workspace
    change_id, preset = _create(client)
    preset["case_inputs"][0]["claim_days"] = 1
    if issue == "reason":
        preset["case_inputs"][0]["case_context"] = {}
    run = _evaluate(client, change_id, preset)
    url = f"/api/v1/changes/{change_id}/evaluation-runs/{run['id']}"
    with factory() as db:
        report = parse_json(
            db.scalars(select(m.EvaluationCoverage)).one().canonical_payload
        )
    if issue == "revision":
        report["recorded_revision"] += 1
    elif issue == "case":
        report["cases"][0]["verdict"] = "PASS"
    elif issue == "total":
        # Old report with an inconsistent aggregate.
        report = client.get(url + "/coverage", headers=headers()).json()["data"]
        report["clauses"][0]["failed"] = 0
    elif issue == "days":
        report["cases"][0]["actual_days"] = 2  # Still a FAIL, different output.
    elif issue == "reason":
        assert not report["cases"][0]["complete"]
        report["cases"][0]["reason_codes"] = ["NO_RULE_IN_SCOPE"]
    elif issue == "candidate":
        report["cases"][0]["candidates"][0]["clause_id"] = "unrelated"
    elif issue == "scope":
        report["cases"][0]["candidates"][0]["source_id"] = "unrelated"
    elif issue == "extra":
        report["cases"][0]["claim_days"] = 12
    else:
        report["version"] = 3
    _replace_report(factory, report)
    for view in ("coverage", "day-comparison"):
        response = client.get(url + "/" + view, headers=headers())
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "EVIDENCE_RECORD_TAMPERED"
