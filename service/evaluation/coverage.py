"""Read-only report computed from the same resolver calls as the saved run."""

from datetime import date, timedelta

from sqlalchemy import select

from service import models_v1 as m
from service.api.errors import DomainError
from service.api.schemas_v1 import JSONModel
from service.domain.canonical import canonical_bytes, content_hash, parse_json
from service.domain.state_machine import SNAPSHOT_IDS
from service.evaluation.day_comparison import day_comparison
from service.repositories import require


def _scoped_rules(history, cases):
    packs = [
        p["pack_snapshot"] for p in history["refs"]["policies"] if "pack_snapshot" in p
    ]
    snapshot = history["snapshot"]
    pack = packs[0] if len(packs) == 1 else None
    if any(c["reason_codes"] == ["INVALID_PACK"] for c in cases):
        pack = None
    if pack and (
        pack["tenant_id"] != snapshot["tenant_id"]
        or pack["pack_id"] != snapshot["pack_version_id"]
    ):
        pack = None
    if not pack:
        return None
    versions = {s["source_id"]: s["policy_version"] for s in pack["sources"]}
    return {
        rule["rule_id"]: (rule, versions[rule["source_id"]])
        for rule in sorted(
            pack["rules"], key=lambda item: (item["clause_id"], item["rule_id"])
        )
        if all(
            rule[key] == snapshot[key] for key in ("product_id", "workflow", "rule_key")
        )
    }


def build_coverage(history, run, cases, *, version=1):
    return _summarize(_scoped_rules(history, cases), run, cases, version)


def _summarize(scope, run, cases, version):
    rows = []
    cases = sorted(cases, key=lambda c: c["case_id"])
    if scope:
        for rule, policy_version in scope.values():
            selected = [
                c
                for c in cases
                if c["selected_rule_id"] == rule["rule_id"] and c["complete"]
            ]
            boundaries = []
            for key in ("valid_from", "valid_to"):
                if not rule.get(key):
                    continue
                day = date.fromisoformat(rule[key])
                for offset in (-1, 0):
                    if offset == -1 and day == date.min:
                        continue
                    target = (day + timedelta(days=offset)).isoformat()
                    matching = [
                        c["case_id"]
                        for c in cases
                        if c["basis_date"] == target
                        and (
                            c["selected_rule_id"]
                            or c["reason_codes"] == ["NO_APPLICABLE_APPROVED_RULE"]
                        )
                        and any(
                            x["rule_id"] == rule["rule_id"]
                            and set(x["reason_codes"])
                            <= {"OUTSIDE_BUSINESS_INTERVAL", "LOWER_PRIORITY"}
                            for x in c["candidates"]
                        )
                    ]
                    boundaries.append(
                        {
                            "boundary": key,
                            "offset": offset,
                            "date": target,
                            "case_ids": matching,
                        }
                    )
            rows.append(
                {
                    "rule_id": rule["rule_id"],
                    "clause_id": rule["clause_id"],
                    "policy_version": policy_version,
                    "case_ids": [c["case_id"] for c in selected],
                    "unselected_candidate_count": sum(
                        c["selected_rule_id"] != rule["rule_id"]
                        and any(
                            x["rule_id"] == rule["rule_id"] for x in c["candidates"]
                        )
                        for c in cases
                    ),
                    "passed": sum(c["verdict"] == "PASS" for c in selected),
                    "failed": sum(c["verdict"] == "FAIL" for c in selected),
                    "boundaries": boundaries,
                }
            )
    return dict(
        version=version,
        availability="AVAILABLE",
        run_id=run["id"],
        recorded_revision=run["recorded_revision"],
        run_input_sha256=run["run_input_sha256"],
        **{k: run[k] for k in SNAPSHOT_IDS},
        clause_count=len({r["clause_id"] for r in rows}) if scope is not None else None,
        case_count=len(cases),
        executed_case_count=sum(
            bool(c["selected_rule_id"]) and c["complete"] for c in cases
        ),
        executed_clause_count=len({r["clause_id"] for r in rows if r["case_ids"]}),
        inconclusive_case_count=sum(
            not c["complete"] or not c["selected_rule_id"] for c in cases
        ),
        gap_case_ids=[
            c["case_id"]
            for c in cases
            if c["reason_codes"] == ["NO_APPLICABLE_APPROVED_RULE"]
        ],
        clauses=rows,
        cases=cases,
    )


class _Candidate(JSONModel):
    rule_id: str
    source_id: str
    policy_version: str
    clause_id: str
    eligible: bool
    reason_codes: list[str]


class _CoverageCase(JSONModel):
    case_id: str
    basis_date: str | None
    recorded_as_of: str | None
    selected_rule_id: str | None
    verdict: str
    complete: bool
    error_code: str | None
    reason_codes: list[str]
    tie_rule_ids: list[str]
    candidates: list[_Candidate]


def _check_case(case, result, scope):
    trace = _CoverageCase.model_validate(case)
    require(
        all(
            case[key] == result[key]
            for key in ("case_id", "complete", "verdict", "error_code")
        )
    )
    if trace.candidates:
        # The resolver lists every rule in scope once, including excluded ones.
        require(scope is not None)
        require(len(trace.candidates) == len(scope))
        require({item.rule_id for item in trace.candidates} == scope.keys())
        for item in trace.candidates:
            rule, version = scope[item.rule_id]
            require(item.clause_id == rule["clause_id"])
            require(
                item.source_id == rule["source_id"] and item.policy_version == version
            )
    if trace.selected_rule_id is None:
        # A suite without a policy pack can still evaluate its registered sources.
        if trace.reason_codes == ["PACK_UNAVAILABLE"]:
            require(scope is None and not trace.candidates)
        elif trace.reason_codes == ["MULTIPLE_PACKS"]:
            require(
                scope is None
                and trace.error_code == "POLICY_CONFLICT"
                and not trace.complete
            )
        else:
            require(not trace.complete and trace.reason_codes == [trace.error_code])
    else:
        selected = [
            candidate.rule_id for candidate in trace.candidates if candidate.eligible
        ]
        require(selected == [trace.selected_rule_id])
        require(
            trace.reason_codes == ["APPROVED_RULE_SELECTED"] and not trace.tie_rule_ids
        )


def _project_reports(row, history, run):
    report = parse_json(row.canonical_payload)
    version = report["version"]
    require(
        type(version) is int and version == row.format_version and version in (1, 2)
    )
    require(canonical_bytes(report) == row.canonical_payload)
    require(row.payload_sha256 == content_hash("evaluation-coverage", report))
    require(row.evaluation_sha256 == content_hash("evaluation-run", run))
    require(row.run_input_sha256 == run["run_input_sha256"])

    cases = report["cases"]
    require(type(cases) is list and len(cases) == len(run["case_results"]))
    days = day_comparison(history, run, cases if version == 2 else None)
    # The public coverage contract remains version 1 and contains no numeric results.
    report["version"] = 1
    scope = _scoped_rules(history, cases)
    for case, result in zip(cases, run["case_results"], strict=True):
        if version == 2:
            del case["actual_days"]
        _check_case(case, result, scope)
    # Rebuild only the projection over the original trace and pinned policy.
    # This also checks all run identities, counts, gaps and boundary assignments.
    require(
        canonical_bytes(report) == canonical_bytes(_summarize(scope, run, cases, 1))
    )
    return {"coverage": report, "days": days}


def read_reports(db, history, run):
    rows = db.scalars(
        select(m.EvaluationCoverage)
        .where(
            m.EvaluationCoverage.tenant_id == run["tenant_id"],
            m.EvaluationCoverage.run_id == run["id"],
        )
        .limit(2)
    ).all()
    require(len(rows) <= 1)
    if not rows:
        return {
            "coverage": {
                "version": 1,
                "availability": "UNAVAILABLE",
                "run_id": run["id"],
                "reason": "NO_SAVED_COVERAGE",
            },
            "days": day_comparison(history, run),
        }
    try:
        return _project_reports(rows[0], history, run)
    except (KeyError, TypeError, ValueError, AttributeError, IndexError, OverflowError):
        raise DomainError("EVIDENCE_RECORD_TAMPERED") from None
