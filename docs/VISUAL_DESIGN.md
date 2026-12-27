# Review workspace visual design

## 2026-12-27 · 저장한 답변과 조항을 대조하는 방법

[웹 검토](images/web-mismatch.png)와 [Windows의 좁은 창](images/windows-inline-review.png)에서 먼저 읽을 값은 **평가 결과 일수**와 **당시 적용한 조항 기준**이다. 막대 옆에 일수를 쓰고, 같거나 다른 이유를 문장으로 표시한다. 0일은 길이 0의 막대와 숫자 0으로 보인다. 저장된 값이 없을 때는 그 사유를 읽을 수 있다. [기록 범위](DAY_COMPARISON.md)

- 웹은 밝은 문서 위에 짙은 남색 조항 기준선을 둔다. 접힌 모서리와 청록색 강조는 [시연](demo/index.html)과 같은 시각 언어를 쓴다. 규칙을 찾았다는 표시와 답변의 통과 여부를 구분한다.
- 시스템 고대비 모드에서는 일수 막대를 테두리로 그린다. 비어 있는 눈금과 0일 표시는 그대로 남는다. 현재 단계와 펼친 사례를 이중 밑줄로 표시하고, 판정 분포와 범례에는 통과에 실선, 실패에 이중선, 미확정에 점선을 쓴다.
- [수정 전후 비교](images/web-comparison.png)에서는 두 평가의 값을 하나의 눈금으로 읽는다. [모바일](images/web-comparison-mobile.png)에서는 위아래로 배치한다. 가로 1280px 미만에서 바로가기를 제공하고, 높이 640px 이하에서는 본문과 함께 스크롤해 작업 영역을 확보한다.
- Windows는 어두운 검토 표를 유지한다. 검증 사례를 좁혀도 하단 분포는 저장된 전체 결과를 보여 준다. [실행 비교](images/windows-comparison.png)의 두 일수는 기준 평가와 비교 대상의 값이다. 조항 기준은 별도 문장으로 읽을 수 있다.
- [CSV 점검](CSV_PREVIEW.md)에서는 입력과 저장된 결과를 구분한다. [최종 승인 창](images/web-decision.png)에서는 대상 개정, 평가와 출처 조건, 앞선 현업 검토 사유를 확인한 뒤 사유를 작성한다.
- 좁은 화면에서 CSV의 기록 기준 시각과 특약 코드, 확인 근거 ID는 한 줄의 너비를 모두 쓴다. 긴 식별자는 줄을 바꿔 끝까지 읽을 수 있다.
- 다른 창에서 저장한 개정을 발견하면 열어 둔 평가를 과거 결과로 표시하고 최신 요청을 여는 동작을 제공한다. 새로 읽은 평가와 복원된 수동 입력의 차이를 확인한 뒤 재평가할 수 있다.

웹 본문은 데스크톱 15px, 992px 미만 16px로 설정했다. 작은 참조 문구는 각각 13px와 15px 이상이다. 조작 요소의 목표 크기는 웹 44pt, Windows 60 DIP이다. 화면에서 보이는 버튼 표면과 실제 클릭 영역은 다를 수 있다. [검사 환경과 미확인 범위](VALIDATION.md)

## 2026-12-14 · 답변 일수와 적용 조항 대조

[가로 시연](demo/wide.png)에서는 입력값과 조항을 나란히 놓는다. [세로 시연](demo/compact.png)에서는 조항을 입력란 위로 옮겨 두 수치를 한 화면에서 읽을 수 있게 한다. 실패·재평가 필요·통과·현업 검토 대기를 색상과 문구로 함께 표시한다. 단계 표시줄은 현업 검토에서 멈춘다.

실제 앱에서는 **답변 일수**와 **전체 사례 평가**로 평가할 값과 범위를 안내한다. **수정 요청 만들기**는 반려된 요청을 보존하고 새 초안을 만드는 동작이다. 시연에 사용한 문서 모양과 조항 문장은 합성 규칙을 설명하기 위한 연출이다. [제작 및 검증 기록](../demo/stageshow/REHEARSAL.md)

## 2026-12-13 · Windows와 웹의 작업 현황

작업 시작 시에는 어느 요청을 먼저 볼지 결정하고, 상세에서는 어떤 조항이 판정에 적용됐는지 확인한다. 시작 화면의 빈 표를 단계별 작업함으로 바꾸고, 요청을 고르면 사례와 근거를 나란히 읽도록 했다. 검토자의 판단을 대신할 자동 추천이나 가상의 활동 수치는 사용하지 않는다.

| 화면 | 무엇을 확인하는가 | 조작 |
| --- | --- | --- |
| [Windows 로그인](images/windows-sign-in.png) · [웹 로그인](images/web-sign-in.png) | 연결할 환경과 역할별 토큰 | 서류의 접힌 모서리와 확인 표시를 공통 표식으로 사용한다. |
| [Windows 작업 현황](images/windows-queue.png) | 검토 단계별 실제 건수 | 단계명 또는 막대를 눌러 목록을 좁히고 전체 보기로 돌아간다. |
| [웹 작업 현황](images/web-queue.png) | 규칙 팩별 요청과 대기 단계 | 단계 선택 시 이전 검색어를 지우고 해당 상태를 적용한다. |
| [Windows 검토](images/windows-case-review.png) | 실패와 미확정, 사례 근거 | 필터는 표에만 적용하고 전체 실행의 분포는 고정한다. |
| [웹 검토](images/web-review.jpg) | 저장된 판정과 현재 출처 상태, 결정 사유 | 선택한 사례에서 조항을 열고 승인 시점의 기록과 대조한다. |

Windows는 어두운 잉크색 배경에 민트색으로 선택과 주 동작을 표시한다. 웹은 같은 색의 상단 바 아래 밝은 지면을 사용한다. 양쪽 모두 실패·미확정·통과에 텍스트를 병기한다. 좁은 Windows 창에서는 선택 행 바로 아래에서 근거를 읽고, 모바일 웹에서는 상단 바로가기로 작업함과 검토 기록을 오간다.

## 2026-12-13 · 사례에서 승인 근거까지

보험 규칙 검토자는 실패한 사례가 어느 날짜와 조항을 기준으로 판정됐는지 먼저 확인한다.
기존 이력 화면에서 평가를 다시 찾아 조항 전체를 탐색하는 방법은 과거 실행 대조에 적합하다.
최신 실패를 확인할 때는 실행을 다시 고를 필요가 없어 사례 행에서 직접 조항을 여는 방식을 선택했다.
로그인 시 모든 근거를 미리 읽는 방식은 사용자가 선택하지 않은 변경까지 조회하므로 제외했다.

- **작업함**은 인증 후 모두 불러온 목록에서 단계별 건수를 계산한다. 단계를 선택하면 제목 검색을 지우고 상태 필터를 적용한다. 개별 변경을 열기 전에는 상세나 근거를 추가로 요청하지 않는다.
- **변경 상세**는 상태와 개정 번호, 최신 평가, 사례, 제출·결정 동작 순으로 읽는다. 사례를 열면 저장된 실행의 ID·기록 개정·입력 해시와 사례·판정을 대조한다. 확정된 사례의 규칙과 조항 연결이 일치할 때만 적용 조항을 표시한다. 미확정과 조항 기록 부재를 구분한다.
- **재평가** 입력은 합성 팩의 기본값에서 시작한다. 저장 결과에서 원래 입력 일수를 추정하지 않는다. 수동 입력을 바꾸거나 CSV를 고르면 저장된 PASS 제출을 잠근다. 새 평가를 실행하거나 입력을 기본값으로 돌리고 파일 선택을 해제하면 기존 제출 조건을 다시 적용한다.
- **검토 기록**은 요청한 시점의 역할별 동작, 결정 사유, 승인 당시 출처를 보여 준다. 실제 쓰기에서는 서버가 권한과 개정을 다시 확인한다. **증거 확인**은 기존 원본 JSON과 무결성·현재 출처·외부 앵커를 별도로 제공한다.
- **키보드와 좁은 화면**에서는 근거를 열고 Escape로 사례에 복귀하거나 해당 사례의 새 입력으로 이동할 수 있다. 1280px 미만에서는 선택 후 작업함·상세·기록·증거 바로가기를 사용한다. 본문 이동 링크는 로그인과 작업공간에서 각각 보이는 영역으로 연결된다.

접힌 문서와 확인 표시를 결합한 로컬 SVG를 로그인, 헤더, 탭에 함께 쓴다. 기존 SUIT와 잉크·아이리스·피치 색상을 유지했다.
브라우저 관찰과 측정 범위는 [검증 기록](VALIDATION.md)에서 확인할 수 있다.

## 2026-11-01 · Original visual design

2026-11-01. The v1 workspace now uses an ink masthead, iris selection/actions,
peach brand accent and locally bundled SUIT variable type. This gives the
review workbench a stronger identity while keeping the actual change and its
evidence central. There are no simulated metrics, chat features or live-status
claims. The original `/api` interface and stored execution/evidence formats
are unaffected.

## Visual and interaction decisions

| Element | Applied choice and reason | Files |
| --- | --- | --- |
| Identity | Ink `#24223f`, iris `#5945d8`, peach `#ffbd9d`, canvas `#f3f3f8`, text `#28283c`, evidence green `#146c52`. A compact dark title band supplies the focal contrast. | `service/static/v1.html`, `v1.css` |
| Typography | Unmodified SUIT Variable, 100–900, served locally with `font-display: swap`. Larger selected-change title and quieter UUID distinguish content from references. | `v1.css`, `vendor/suit/`, `service/workspace.py` |
| Inspection | Queue and inspector remain parallel from 992px; evidence becomes a third panel from 1280px. Narrow screens preserve the queue/detail/evidence order. | `v1.css` |
| Current stage | Four actual workflow states are labeled. Only the returned current state has `aria-current="step"`; a rejected request marks no active stage. Earlier steps are never fabricated as completed. | `v1.js`, `scripts/v1_ui_probe.js` |
| Evidence | Only actual `VALID` / `ELIGIBLE` values receive success color. `NOT_CONFIGURED` remains neutral, and evidence is loaded explicitly. | `v1.js`, `v1.css` |
| Feedback | Native dialogs stay opaque; linked error summaries, field focus, 44px mobile controls and reduced-motion rules are retained. Motion is limited to interaction feedback. | `v1.html`, `v1.css`, `v1.js` |

## Primary references and reuse boundaries

| Source | Observed benefit / applied area | Excluded / license scope |
| --- | --- | --- |
| [Linear](https://linear.app/) | Its current product context keeps an issue alongside review/activity/properties. Read-only computed styles established a dark canvas and strong type hierarchy. Adapted the contrast and object/context hierarchy into our header and inspector. | No full issue system or marketing hero. [Terms §1.3](https://linear.app/terms) reserve materials/software; proprietary UI, no SPDX asserted. No code/assets copied. |
| [Raycast](https://www.raycast.com/) | Public AI/tool examples separate actions from activity; computed styles established strong dark/light contrast and headline hierarchy. Applied direct action emphasis and a restrained focal surface. | No chat metaphor, keyboard-shortcut claims or product renders. [Terms §VI](https://www.raycast.com/terms-of-service) reserve software/content/trademarks; extension licenses do not license its UI. No code/assets copied. |
| [Langfuse Sessions](https://langfuse.com/docs/observability/features/sessions) | Related records remain in context. Existing list/detail/evidence separation is retained. | No unsupported scores/cost widgets/sharing. Core MIT excludes enterprise directories; [pinned licenses and earlier LangSmith/Dify review](AI_UI_REFERENCES.md) retain their distinct scopes. |
| [SUIT](https://github.com/sun-typeface/SUIT/tree/55118d981336d8fce005eb62888c12c0568ef7b0) | Korean/Latin UI type; actual font binary and license are bundled. | OFL-1.1, Reserved Font Name SUIT; original bytes and full notice preserved. This is the only new third-party asset. |

Linear/Raycast research used official text, accessible product structure and
computed styles. Remote screenshot APIs failed, so their screenshots or
animation details were **not visually inspected** in this pass. Earlier
Langfuse image inspection is recorded separately. Local CaseProof screenshots
are actual browser captures of a disposable synthetic profile, not upstream
assets or mockups.

UI/UX Pro Max was read and `--design-system` searched twice. Its landing-page
and Brutalism recommendations did not fit this approval workspace; those
layouts were rejected rather than persisted as a verified design system.
Readable type, contrast, selected-state distinction and reduced motion were
used as general guidance. Frontend Design supplied the subject-specific
palette/type/layout review. Uncodixfy's final review removed redundant English
labels and preserved functional hierarchy; its broad style bans do not
override the user's explicit request for a more vivid interface.

GitHub MCP fetched the pinned SUIT license; downloaded Git blob identities and
SHA-256 were checked. Context7 retrieved official FastAPI FileResponse
documentation for explicit `media_type`; a regression reproduces an OS MIME
guess of `application/octet-stream` and requires `font/woff2` without changing
global MIME settings. Existing Tabler bytes remain untouched.

## Verification scope

The new stage assertion first failed against the old renderer. The native
Chrome 156 flow then passed creation, full-suite evaluation, committed-response
loss/replay, rejection, linked correction, separate approvals and evidence
lookup. Its existing error-focus probe checks invalid-reason POST0, linked
field focus, reset and Escape at 1440/390px. RequestClient source is unchanged.

The MIME regression failed before the explicit route and passed afterward;
affected Python checks reported 4 PASS and 1 optional Python-browser SKIP. The
separate MCP browser execution is an actual run, not that skipped Python test.
Node replay/uncertain-denial checks and UI syntax checks passed. Full CI and
archive/installed checks are recorded with their exact source commit in
[validation](VALIDATION.md).

The final local suite included the new font regression: **913 PASS, 458 optional
SKIP, 22 subtests PASS**, with 3 warnings. This environment has NumPy but no active
PostgreSQL server or Python Playwright; CI exercises those database/statistics
checks separately. Windows socketpair initialization was retried 57 times;
application requests and assertions were not retried. Baseline smoke was 12/12.
The measured normal text pairs are 5.53–15.27:1; input border and focus outline
against white are 3.22:1 and 3.25:1. These are selected measurements, not a complete
WCAG certification. [Actual flow, dimensions and measurements](evidence/g1-g6/ui-visual-refresh.json).

Implementation `b0c3d64` passed all 9 CI jobs: each ordinary OS/Python matrix
reported 912 PASS, actual PostgreSQL 460 PASS and paired statistics 34 PASS.
[CI evidence](evidence/g1-g6/ci-b0c3d64.json) and the
[exact source/wheel/outside-checkout checks](evidence/g1-g6/installed-b0c3d64.json)
are preserved. A subsequent style-only refinement uses the muted text token
for non-current stage labels, measured at 5.53:1, and removes an unused color
rule. The desktop/mobile captures and computed-style check were repeated.

This is a synthetic review prototype. Independent usability observation,
screen-reader speech, real insurance decisions, external anchors/models and
production deployment are not established by visual or automated checks.
