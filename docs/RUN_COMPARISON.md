# Saved evaluation-run history and comparison

## 판정이 달라진 사례부터 검토하기

웹과 Windows에서 두 평가를 열면 **판정 변경** 칩이 선택된다. 양쪽에 모두 있는 사례의 통과·실패·미확정 배지가 서로 다를 때만 목록에 남는다. 사례가 추가·누락됐거나 입력, 오류 코드, 완료 상태만 바뀌었다면 웹의 **전체 사례** 또는 Windows의 **전체**에서 확인한다. 필터는 저장된 기록과 승인 조건에 영향을 주지 않는다.

사례를 선택하면 오른쪽 패널에 두 평가의 근거 조항과 감사 로그가 표시된다. 좁은 웹 화면에서는 표 아래에 배치한다. 감사 로그는 해당 평가를 저장한 개정의 이벤트다. 서버가 검증한 개정 순서, 실행 ID와 해시를 대조하며 원문이나 담당자 이름을 추정하지 않는다. 조항을 확정하지 못했거나 기록을 확인할 수 없다면 해당 사유를 표시한다.

비교 대상은 같은 요청에 저장된 두 실행이다. 입력이나 출처가 달라질 수도 있으므로 판정 변화만으로 규칙 변경의 효과를 단정할 수 없다.

## Windows · 2026-12-27

Use **실행 비교** → **저장된 실행 비교**, choose **기준 평가** and
**비교 대상**, then choose **비교 열기**. The [Windows example](images/windows-comparison.png)
shows a Lantern change from 25 days to 24 days against a 24-day clause.
Start with **판정 변경**. Use **전체** to include unchanged verdicts and missing cases.
The active decision remains tied to the latest authorized evaluation.

## Web workspace · 2026-12-27

Open **평가 이력 조회**, select a baseline and candidate and choose
**선택한 실행 비교**. The active chip and case ID search stay above the list.
**판정 상태 변경** also includes changes to result metadata. **판정 변경** compares verdicts only.
The web view pages through 50 rows at a time. **사례 닫기** and Escape
return focus to the table. Selecting another pair invalidates earlier reads.
The [example](images/web-comparison.png) shows a saved 10-day answer at
revision 2 and a 12-day answer at revision 3. Both charts use the same scale.

The [day comparison](DAY_COMPARISON.md) comes from separate, authorized
reads after selecting a case. Missing, inconclusive or inconsistent results
cannot supply a number. Matching input and output digests alone are insufficient
to display a value. On narrow screens the [two revisions stack](images/web-comparison-mobile.png).

Loading history temporarily pauses actions on the open selection. If the
newest saved run conflicts with that selection, the warning stays visible
until an authorized reload. **최신 상태 다시 열기** keeps manual values keyed by
case ID only for the same pack, candidate, sources, dataset, suite and evaluator.
**최신 증거 조회** also checks the revision references that the server already
returns. If a later revision exists, the evidence panel identifies both
revisions. Choose **최신 요청 열기** to reload the detail with the same input
rules. A newer revision can be a submission or decision as well as an evaluation.
**현재 조건과 결정 사유 조회** offers the same shortcut for a newer evaluation
on the same draft only if the server still allows the analyst to evaluate.
A revoked analyst or mismatched request cannot keep the previous draft open
through this shortcut.
Reselect CSV files after reopening. The web workspace checks on demand.
A later change can still occur before submission, so the server checks the
expected revision independently.

If the requester opens the same draft while a save is in flight, the detail
read can return a previous passing revision. A successful receipt or an
explicit stale-revision response disables actions on that old revision in
either response order. Reopen the latest state before continuing. A different
selected request and a detail that already shows the new revision stay open.

The web workspace treats HTTP 409 `EVIDENCE_RECORD_TAMPERED`,
`EXECUTION_CONFIG_UNVERIFIED`, `AUDIT_INTEGRITY_FAILURE` and
`REQUEST_CONTEXT_CHANGED` from a saved-run read as a loss of trust in
the open selection. It closes any decision dialog and withdraws the old
evidence and actions. Selecting the request again performs a new authorized
read before restoring controls. An ordinary temporary service error retains
the selection and offers retry. Neither path rewrites the stored run.
The history and comparison JSON contracts remain v1.

The standalone `/api/v1` workspace can inspect saved v2 runs for its selected
change. Select **평가 이력 조회**, choose a baseline and candidate, then compare.
Selecting an older baseline leaves the current evaluation, correction inputs
and original-request recovery intact. Zero or one run shows a message explaining that the normal
two-run comparison workflow needs another saved evaluation.

`GET /api/v1/changes/{change_id}/evaluation-runs` takes no query parameters and
returns `data` with schema `evaluation_run_history_v1`: `runs`, `total_runs`,
`limit: 100` and `truncated`. Runs are ordered by recorded revision descending,
then ID ascending; timestamps are display metadata. The complete authorized
history is validated before the latest 100 summaries are projected. This is a
response limit, not a bound on history validation cost.

`GET /api/v1/changes/{change_id}/evaluation-runs/compare` requires exactly one
`baseline_run_id` and one `candidate_run_id`, each a lowercase UUIDv4. Duplicate,
missing, malformed and extra query values return `INVALID_REQUEST` (422).
Both IDs must belong to the full validated history of the authorized change,
including runs outside the 100 displayed summaries. Unknown and foreign IDs
return generic `NOT_FOUND` (404). Same-run comparison is allowed even when only
one run is stored. Legacy v1 and tampered history fail closed; GETs do not repair
or rewrite any records.

The `evaluation_comparison_v1` response preserves baseline/candidate order and
includes their summaries, case-ID-sorted union `rows`, `changed_counts`, `mode`
and `context_reasons`. Each side contains only the saved verdict, completion,
resolution/error/critical state, input/output hashes and sorted source identity
and hash references. A missing side is `null`. More than 1000 union cases returns
`COMPARISON_LIMIT_EXCEEDED` (422) without case details. The history summary
`payload_sha256` is the original purpose-separated
`content_hash('evaluation-run', original_run)`, never a hash of projected JSON.
Existing version IDs and execution/input digests remain visible.

`presence_changed` counts added/missing cases. On shared cases the remaining
dimensions compare input hashes, output hashes, source refs and result state.
Dimension counts may overlap; `any_changed` counts union rows with any change.
Presence-only rows do not manufacture input/output/result differences against a
missing side. Context reasons are sorted fixed codes: `CASE_SET_CHANGED`,
`CONFIG_CHANGED`, `INPUT_CHANGED`, `SOURCE_REFS_CHANGED`, `VERSION_CHANGED`.

Mode is `INCOMPLETE` if either run is incomplete, otherwise `CONTEXT_CHANGED`
when reasons exist, otherwise `SAME_CONTEXT`. Incomplete comparisons retain
their context reasons. Same-run comparisons have zero changes/reasons, including
an incomplete run. Output-only differences do not themselves change context.
A normal corrected 29→30 demo input produces FAIL→PASS and `INPUT_CHANGED`;
this describes changed inputs and outcomes, without measuring model quality.

Configuration/version/case-set changes cannot normally occur inside one valid
change: changing immutable snapshots requires a new change. Their projection
semantics are tested with separate pure fixtures, while the API retains the
existing fixed-reference integrity checks. No raw historical inputs, source
bodies, model responses or private evaluator gold are reconstructed or exposed.
Hashes cannot explain an exact text/value change. No ranking, significance,
release recommendation or approval is produced.

The two additive response schemas and structural examples are in `contracts/`.
Behavior checks live in `tests/v1/test_run_comparison.py`,
`tests/v1/test_run_projection.py` and the real JavaScript-handler harness
`scripts/check_run_comparison.cjs`. Handler checks are distinct from browser QA.
Current local verification is recorded in [VALIDATION.md](VALIDATION.md).

- [x] Pure descriptive projection, deterministic rows, bounds and original hashes.
- [x] Authenticated tenant-scoped GETs over complete validated same-change history.
- [x] Lazy read-only controls with empty/loading/error/context states and delayed-response guards.
- [x] Full-table equality checks for successful and rejected GETs, including audit,
  idempotency, run payloads, revisions and active-run selection.

Synthetic local demo only. No real-model execution, external expert assessment,
production capacity guarantee or Windows validation is implied by these checks.

## Web case triage filters (2026-11-06)

The web table opens with **판정 변경**. Choose **전체 사례**, **모든 변경** or a specific change dimension to explore other differences. **사례 ID 검색** matches literal text regardless of case and narrows the selected chip. The count describes the filtered table. Context warnings and the full hash disclosure cover the entire comparison. Filtering sends no requests and preserves the latest submission checks. Selecting another run clears the comparison and its filters.

The scoped public reference, observed/inferred boundaries and executed feature matrix are in [recon](../replica/recon.md) and [parity](../replica/parity.md). This is a local workflow adaptation, not a model-quality ranking or trace reconstruction.
