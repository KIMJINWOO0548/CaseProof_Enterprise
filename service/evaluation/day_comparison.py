"""Display-only measurements for the three public synthetic workspace presets."""

from service.domain.canonical import content_hash
from service.domain.state_machine import SNAPSHOT_IDS
from service.repositories import require

# Frozen for coverage v2. See docs/DAY_COMPARISON.md for future versions.
_PUBLIC_PACKS_V2 = {
    "harbor": "cbeefc665fed608f7c841d79a75319e0722ef7e4fd1b240c3288cd38231740ee",
    "orchard": "abde6ef72c8531d1462e6c1b7c084a437aa37a6411184e09a2af61ccfaa592dd",
    "lantern": "a5b656f7d318bf4b555bdf52dd983f585bcb3b774913f0f4856b58c4a1d435b0",
}


def _public_pack(snapshot, policies):
    name = snapshot["pack_version_id"]
    if name not in _PUBLIC_PACKS_V2 or len(policies) != 1:
        return None
    pack = policies[0].get("pack_snapshot")
    if not isinstance(pack, dict) or pack.get("tenant_id") != snapshot["tenant_id"]:
        return None
    # seed_workspace changes only tenant_id when copying the published fixture.
    published = dict(pack, tenant_id="fictional")
    if content_hash("public-day-pack", published) != _PUBLIC_PACKS_V2[name]:
        return None
    return pack


def public_expected_days(history, result):
    """Allow only a completed public case bound to its original synthetic source."""
    snapshot, refs = history["snapshot"], history["refs"]
    suite = refs["suite"]
    preset = suite.get("workspace")
    if not (
        result["complete"]
        and isinstance(preset, dict)
        and refs["dataset"].get("synthetic") is True
        and refs["evaluator"].get("synthetic") is True
        and refs["model"] is None
        and refs["prompt"] is None
        and len(refs["adapters"]) == len(refs["sources"]) == 1
        and refs["adapters"][0].get("kind") == "fake-deterministic"
    ):
        return None
    pack = _public_pack(snapshot, refs["policies"])
    if pack is None:
        return None
    source = refs["sources"][0]
    rule = pack["rules"][0]
    case_id = rule["rule_id"]
    scope = ("pack_version_id", "product_id", "workflow", "rule_key", *SNAPSHOT_IDS)
    try:
        (case,) = preset["case_inputs"]
        if (
            preset["id"] == preset["pack_id"] == pack["pack_id"]
            and all(preset["create_body"][key] == snapshot[key] for key in scope)
            and suite["required_case_ids"] == [case_id]
            and result["case_id"] == case["case_id"] == case_id
            and source["synthetic"] is True
            and source["status"] == "APPROVED"
            and source["source_id"] == rule["source_id"]
            and source["policy_version_id"] == pack["sources"][0]["policy_version"]
            and source["value"] == case["claim_days"] == rule["value"]
            and [ref["id"] for ref in result["source_refs"]] == [source["id"]]
        ):
            return rule["value"]
    except (KeyError, TypeError, ValueError):
        # Unregistered and older suites have no public measurement contract.
        return None
    return None


def day_comparison(history, run, recorded_cases=None):
    """Check recorded outputs against the original run. Never infer missing days."""
    cases = []
    for index, result in enumerate(run["case_results"]):
        actual = expected = delta = None
        status = "NOT_RECORDED" if result["complete"] else "INCONCLUSIVE"
        if recorded_cases is not None:
            case = recorded_cases[index]
            actual = case["actual_days"]
            expected = public_expected_days(history, result)
            if expected is None:
                require(actual is None)
            else:
                require(case["selected_rule_id"] == result["case_id"])
                require(type(actual) is int and 0 <= actual <= 9999)
                require(
                    content_hash("case-output", {"claim_days": actual})
                    == result["output_sha256"]
                )
                delta = actual - expected
                require(result["verdict"] == ("PASS" if delta == 0 else "FAIL"))
                status = "AVAILABLE"
        cases.append(
            {
                "case_id": result["case_id"],
                "status": status,
                "actual_days": actual,
                "expected_days": expected,
                "delta_days": delta,
            }
        )
    return {
        "schema": "evaluation_day_comparison_v1",
        "run_id": run["id"],
        "recorded_revision": run["recorded_revision"],
        "run_input_sha256": run["run_input_sha256"],
        "cases": cases,
    }
