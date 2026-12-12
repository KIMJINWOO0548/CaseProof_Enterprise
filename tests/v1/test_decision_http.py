"""A08/A16: exercise both decision endpoints with the real command ledger."""

import pytest

from service.repositories import load_history
from tests.v1.helpers import dump
from tests.v1.test_evidence_http import create, fixture, post
from tests.v1.test_http import request


def test_decision_endpoints_document_required_reason_and_trim_bounds(tmp_path):
    app, factory, _ = fixture(tmp_path)
    try:
        paths = app.openapi()["paths"]
        for stage in ("domain", "release"):
            path = f"/api/v1/changes/{{change_id}}/{stage}-decision"
            content = paths[path]["post"]["requestBody"]["content"]
            schema = content["application/json"]["schema"]
            assert "reason" in schema["required"]
            reason = schema["properties"]["reason"]
            assert reason["minLength"] == 8
            assert reason["maxLength"] == 500
            assert "strip()" in reason["description"]
    finally:
        factory.kw["bind"].dispose()


@pytest.mark.parametrize(
    "stage,actor,revision,length",
    [("domain", "reviewer", 3, 8), ("release", "approver", 4, 500)],
)
def test_invalid_reason_never_reserves_decision_key(
    tmp_path, stage, actor, revision, length
):
    app, factory, body = fixture(tmp_path)
    try:
        identity = create(app, body, "evaluated")
        base = f"/api/v1/changes/{identity}"
        post(app, base + "/submit", {}, revision=2)
        if stage == "release":
            post(
                app,
                base + "/domain-decision",
                {"decision": "APPROVE", "reason": "Independent review"},
                "reviewer",
                3,
            )
        path = f"{base}/{stage}-decision"
        headers = {
            "Authorization": f"Bearer {actor}",
            "Idempotency-Key": "decision_boundary_key",
            "X-Expected-Revision": str(revision),
        }

        def decide(**fields):
            payload = {"decision": "APPROVE", **fields}
            return request(app, "POST", path, payload, headers)

        before = dump(factory)
        for fields in (
            {},
            {"reason": " \t\n\u3000" * 3},
            {"reason": " " + "가" * 7},
            {"reason": "가" * 501},
            {"reason": " " + "가" * 500},
        ):
            invalid = decide(**fields)
            assert invalid.status_code == 422, invalid.text
            assert invalid.json()["error"]["code"] == "INVALID_REQUEST"
            assert dump(factory) == before

        reason = "가" * length
        original = decide(reason=f"\u3000{reason}\t" if length == 8 else reason)
        assert original.status_code == 200, original.text
        assert original.json()["replayed"] is False
        assert original.json()["result_revision"] == revision + 1
        with factory() as db:
            history = load_history(db, "tenant-a", identity)
        note = history["decisions"][-1]
        assert note["reason"] == reason and note["actor_id"] == actor

        committed = dump(factory)
        conflict = decide(reason="Different reason")
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
        assert dump(factory) == committed

        replay = decide(reason=reason)
        assert replay.status_code == 200
        assert replay.json() == {**original.json(), "replayed": True}
        assert dump(factory) == committed
    finally:
        factory.kw["bind"].dispose()
