"""A06. A foreign tenant cannot learn which change, run or request exists."""

from uuid import uuid4

from tests.v1 import test_workspace
from tests.v1.helpers import dump
from tests.v1.test_evaluation_csv_preview import _csv, _preview

workspace = test_workspace.workspace


def test_cross_tenant_workspace_paths(workspace):
    client, factory, _ = workspace
    owner = test_workspace.headers()
    outsider = test_workspace.headers("other")
    preset = client.get("/api/v1/workspace", headers=owner).json()["data"]["presets"][0]
    key = uuid4().hex
    created = client.post(
        "/api/v1/changes",
        json=preset["create_body"],
        headers=owner | {"Idempotency-Key": key},
    )
    assert created.status_code == 201
    change = created.json()["data"]
    identity = change["change_id"]
    detail = f"/api/v1/changes/{identity}"
    evaluation = {
        "suite_version_id": change["suite_version_id"],
        "case_inputs": preset["case_inputs"],
    }
    runs = [
        test_workspace.mutate(
            client, f"/{identity}/evaluation-runs", evaluation, revision
        )["run"]["id"]
        for revision in (1, 2)
    ]
    before = dump(factory)
    assert client.get("/api/v1/changes", headers=outsider).json()["data"] == []

    def hidden(response):
        assert response.status_code == 404, response.text
        assert response.json()["error"]["code"] == "NOT_FOUND"
        for private in (identity, *runs, change["title"], key):
            assert private not in response.text

    endpoints = [
        detail,
        detail + "/review",
        detail + "/evidence",
        detail + "/evaluation-runs",
        detail + f"/evaluation-runs/{runs[0]}/coverage",
        detail
        + f"/evaluation-runs/compare?baseline_run_id={runs[0]}&candidate_run_id={runs[1]}",
        f"/api/v1/mutations/{key}",
    ]
    for path in endpoints:
        assert client.get(path, headers=owner).status_code == 200
        hidden(client.get(path, headers=outsider))

    hidden(_preview(client, identity, _csv(preset), actor="other", revision=3))
    decision = {"decision": "REJECT", "reason": "Independent review"}
    for suffix, body in (
        ("evaluation-runs", evaluation),
        ("submit", {}),
        ("domain-decision", decision),
        ("release-decision", decision),
    ):
        hidden(
            client.post(
                f"{detail}/{suffix}",
                json=body,
                headers=outsider
                | {"Idempotency-Key": uuid4().hex, "X-Expected-Revision": "3"},
            )
        )
    assert dump(factory) == before
