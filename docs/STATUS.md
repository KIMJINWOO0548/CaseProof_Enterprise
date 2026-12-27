# 구현 상태 — 5.3.0.dev6

## 2026-12-27 · 판정 변경 검토

웹과 Windows의 [저장 평가 비교](RUN_COMPARISON.md)는 두 평가의 통과·실패·미확정이 바뀐 사례부터 표시한다. 상단 필터로 범위를 바꾸고, 선택한 사례의 근거 조항과 평가 저장 이벤트를 개정별로 확인한다. 감사 로그에 쓰이는 정보는 기존 권한으로 조회한 실행 시각과 검증된 감사 이벤트 참조다.

## 2026-12-27 · 답변 수정과 재평가

독립형 `/api/v1`에서 [공개 합성 사례의 일수](DAY_COMPARISON.md)를 적용 조항과 나란히 확인한다. [웹](images/web-comparison.png)과 [Windows](images/windows-comparison.png)에서 수정 전후를 비교할 수 있다. 예전 기록에 없는 숫자는 표시하지 않는다. [14초 시연과 장면별 해설](demo/index.html)은 첫 실패에서 현업 검토 요청까지 보여 준다.

- [합성 CSV](CSV_PREVIEW.md)는 등록된 사례로 양식을 만들고, 점검한 값과 날짜·특약을 확인한 뒤 평가한다. 파일 점검만으로 평가가 저장되지는 않는다.
- [더 최근의 평가](RUN_COMPARISON.md)가 확인되면 이전 결과의 제출을 막는다. 사용자가 새로 조회하기 전까지는 다른 창의 변경을 자동으로 감지하지 않는다.
- 저장과 [요청 복구](REQUEST_RECONNECT.md)에서 대상과 권한을 다시 확인한다. 잠금 대기 중 권한 회수와 취소는 [PostgreSQL 전용 검사](G2_POSTGRES.md)와 로컬 검사를 구분한다.
- [목록 조회](CHANGE_LIST_PAGINATION.md)는 한 페이지 안에서 같은 시점의 감사 기록을 사용한다. [백업과 복원](operations/RECOVERY.md)은 저장된 조항 보고서를 실행별로 대조한다.

기본 `/api`의 제출 조건은 유지된다. 데모 승인 기록은 실제 보험금 지급이나 운영 배포를 실행하지 않는다. 외부 서명은 연결하지 않았다. [검증 결과와 남은 항목](VALIDATION.md)

## 이전 작업

2026-12-14 · [Stageshow 시연](demo/wide.mp4)은 합성 규칙 H-1에서 답변 일수를 수정하고 현업 검토를 요청하는 과정을 보여 준다. [세로 영상](demo/compact.mp4)과 [정지 화면](demo/wide.png)을 함께 제공한다. Windows와 웹의 로그인·평가·반려 후 수정 안내를 정리하고 실제 화면 8장을 다시 캡처했다. [검증 범위](VALIDATION.md)

2026-12-13 · [Windows 작업 현황](images/windows-queue.png)과 [웹 작업 현황](images/web-queue.png)에서 검토 단계별 요청을 바로 찾을 수 있다. [Windows 사례 검토](images/windows-case-review.png)에서는 저장된 전체 판정 분포와 현재 선택한 사례를 구분한다. [웹 검토](images/web-review.jpg)는 적용 조항과 승인 기록을 함께 보여 준다. [검사 기록](evidence/workbench-design-20261213.json)

2026-12-13 · 저장 직후 변경 제목에 초점을 두고, 기다리는 중 검색창으로 이동했다면 그 위치를 유지한다. 390px 합성 프로필에서 새 요청 생성 후 첫 입력까지 Tab 1회, 세 역할 키보드 승인 후 임시 DB와 증거 해시 일치를 확인했다. [검사 기록](evidence/v1-keyboard-20261213.json)

2026-12-13 · 웹 v1의 [사례 검토 화면](images/v1-case-review.jpg)에서 적용 조항·정책 버전·업무 기준일과 승인 사유를 함께 확인할 수 있다. 실패한 사례에서 해당 입력으로 이동하고, 아직 평가하지 않은 수동 수정·CSV 선택이 있으면 과거 PASS 제출을 막는다. 조회 결과가 뒤늦게 도착하거나 권한이 바뀌는 상황을 검증했다. [모바일 화면](images/v1-case-mobile.jpg) · [설계](VISUAL_DESIGN.md) · [실행 범위](VALIDATION.md)

2026-12-13 · 승인 이력 검증에서 스냅샷 해시와 전이·이벤트·실행·결정의 순서를 대조한다. 승인 증거의 저장 형식은 유지한다. 검토 사유의 원문과 공백 제거 후 길이 제한, 기존 이력·비교·조항 조회 및 페이지네이션을 [v1 API 문서](api/v1-openapi.json)에 반영했다. [검증 범위](VALIDATION.md)

2026-11-20 합성 평가 사례 CSV 점검을 추가했다. 변경 작성자가 고정된 모음의 누락·중복과 입력 오류를 수정한 뒤 기존 평가 명령으로 제출할 수 있다. 점검은 평가나 감사 원장을 쓰지 않는다. [API 계약](api/v1-openapi.json) · [검증](VALIDATION.md#합성-평가-사례-csv)

2026-11-16 로컬 개선(CP2·CP6). 브라우저가 요청 전 원래 키·본문·리비전을
저장한다. 같은 계정으로 재접속하면 같은 DB에서 처리 결과를 복구하고 현재
상태를 재조회한다. 이전 백업에서는 미확정 요청 재전송이 차단되며 계정
격리와 검토된 재활성화가 적용된다. 실제 Chromium 재접속·복원, 독립
SQLite 요청/증거 검사와 별도 PG17.11 회귀를 실행했다.
[복구 계약](REQUEST_RECONNECT.md) · [검증](VALIDATION.md).
당시 CP1 화면 이어보기는 설계 단계였다. 2026-11-20 검증 사본에서는 [목록 이어보기](CHANGE_LIST_PAGINATION.md#cp1-integration-design)를 구현하고 실제 브라우저에서 201건을 확인했다.

2026-11-09 UTC 독립 증분: SQLite v1 복구 검사에서 성공 요청 원장의 내용과
각 역사 revision의 1:1 대응을 검증한다. 손상·누락·중복 및 같은 행 수의 보상형
누락/중복을 거부하고, 저장된 과거 응답을 당시 snapshot/run과 대조한다.
[복구 범위](operations/RECOVERY.md#success-request-ledger-consistency)와
[실행 결과](VALIDATION.md)를 구분한다. 접근 제한 보존본의 복원·대체·전체 통합은 아니다.

2026-11-02 UTC 로컬 증분: 선택 변경의 저장된 v2 평가 이력과 기준/대상 비교를
읽기 전용 GET 및 지연 조회 패널로 제공한다. 전체 이력의 기존 무결성 검증 뒤
최근 100개를 표시하며, 비교는 최대 1000개 합집합 사례의 결과·해시 차이만 보여 준다.
입력/출처/설정 문맥과 결과 변화를 구분하며 최신 평가·제출 gate·원래 요청 복구는
기존 흐름을 따른다. [정확한 계약과 한계](RUN_COMPARISON.md),
[이번 실행](VALIDATION.md)을 참고한다. 모델 품질 판정이나 실제 보험 승인이 아니다.

로컬 제출 흐름을 보강했다. 평가 전·BLOCK·미완료는 재평가 안내와 함께 일반 제출을 비활성화하며,
알려진 409 뒤에는 새 권한 조회를 통과한 최신 상세·선택 행·동일 모음 입력을 복원한다.
401/403/404와 조회 실패는 이전 상세를 지우고, 미확정 요청은 기존 키·내용·revision으로 별도 복구한다.
서버 gate·JSON·권한·LLM 의미는 바꾸지 않았다. [이번 실행](VALIDATION.md)은 일반 932 PASS와 실제 데스크톱·모바일 브라우저 흐름을 구분한다.

로컬 품질 점검에서 증거 화면의 출처 전용 ELIGIBLE이 전체 승인 가능 여부처럼 표시되는 혼동을 재현했다.
표시를 `현재 출처 적격성`으로 바로잡고 평가·검토 단계·역할 분리는 별도 조건임을 명시했다.
기존 JSON 필드와 도메인 판정은 그대로이며, [실행 범위](VALIDATION.md)는 일반 931 PASS와 선택 검사 skip을 구분한다.

로컬 강화 브랜치의 첫 증분은 [합성 증권 문서 검토 팩](SYNTHETIC_SECURITIES_REVIEW.md) 1개다.
기존 계약의 정수 일수·시점·출처 판정기를 설정으로 재사용한다. 기존 보험 팩 3개와 기본 UI preset은 그대로이며,
새 팩의 HTTP/UI 등록·금융 금액 추출·실제 공시 기한·투자 판단은 구현하거나 검증한 범위가 아니다.

2026-11-01 KST. 기존 `/api`와 독립적인 v1 작업공간을 제공한다. `python -m scripts.v1_demo`가 명시적으로 새 임시 프로필을 준비하며 앱 시작 시 DB 변환·seed를 실행하지 않는다. baseline의 멱등성과 digest bytes는 보존한다.

| 단계 | 구현·관찰 | 남은 경계 |
| --- | --- | --- |
| G1 | strict HTTP/DTO, 원자적 전이·감사·멱등성, 전체 평가, 승인 manifest/envelope, 링크 및 중첩 FK 재구성 | 전체 DB owner 재작성은 독립 보증 범위 밖 |
| G2 | 별도 frozen PG17 migration, 비소유자 role/RLS, 실제 86 FK 공격·동시 요청·교착 상태 검사 | 정확한 구현 CI의 PG460 PASS: 같은 키 100회·서로 다른 변경 경합; 운영 DB 배포 검증은 별도 |
| G3 | 3개 허구 팩, 이중 시점·rider 보류·우선순위·소급 판정, registry, 실제 세 번째 팩 API/브라우저 흐름 | 실제 보험 규정·외부 팩 검수 아님 |
| G4 | 실제 Tabler, 시정 연결·전체 모음·3인 승인·응답 유실 복구, XSS 비실행·메모리 토큰 | Langfuse·LangSmith·Dify를 참고한 병렬 목록/상세, 실제 Chrome 재검증; 독립 사용자 관찰 없음 |
| G5.1 | model/gold allowlist·연결 성분 split·정확한 NumPy PCG64 paired bootstrap | 공개 fixture만 검증; 160/80/120 비공개 연구·SME 검수 없음 |
| G5.2 | 실제 provider capability=false; 현재 adapter는 제한된 결정론적 로컬 실행 | optional 외부 job/lease 확장은 미구현·미활성, 실모델 결과 없음 |
| G6 | 새 파일만 허용하는 backup/restore, token disablement, 실제 process outage·tamper·복구 훈련 | 외부 anchor/WORM·동의받은 외부 검수·운영 검증 SKIPPED, bonus 0 |

dev6의 고정된 실행·HTTP·UI 소스에 대한 로컬 전체 회귀는 **904 passed, 1 optional Python-browser skipped, 22 subtests passed**였다. Windows socketpair 초기화만 662회 재시도했다. 이후 CLI listener를 보강했고 정확한 구현643e25f의 전체 CI·새 배포물 검사까지 통과했다(아래 참조). 초기 CLI 15초 timeout 실패와 수정 없는 단독 통과를 모두 보존한다.

`651a5bc`의 [CI](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41216084641)는 일반 각 868 PASS, PG17.11 **460 PASS**, 수치 통계 34 PASS, OSV·JS·배포물까지 **9개 job 성공**이었다. 과거 결과는 별도로 보존하며 아래643e25f에서 후속 dev6도 재검증했다. 실제 PG role/RLS/물리 연결 경합을 SQLite 검사와 구분한다.

새 실행은 완전한 설정을 묶는 `evaluation_run_v2`다. 평가 후 어댑터·데이터셋·출처 묶음의 부분 재작성과 canonical identity 누락을 독립 재현 후 보강했다. V1 저장 bytes는 보존하며 `LEGACY_UNVERIFIED`로 조회하고 재승인을 차단한다. [실행 형식 경계](EXECUTION_CONFIG.md), 검증된 `immutable_refs`의 공개 범위를 따른다.

실행 증거와 실패는 [VALIDATION](VALIDATION.md), [로컬 복구 결과](evidence/g1-g6/recovery-drill.json)에 기록한다. 내부 AI 검토는 외부 전문가/사용자 검수로 집계하지 않는다. 합성 데모의 PASS·승인은 실제 지급/계약 결정이나 운영 배포 승인이 아니다.

후속 AI UI는 Chrome 156의 native clicks로 반려→시정→별도 검토자 승인·증거, committed response 유실 복구, 1280/1440px 병렬 배치·390/375px 넘침·닫힌 dialog·Escape 복귀를 검사했다. 합성 GET 403/404/409/422·로딩·빈 목록도 별도 관찰했다. 주요 텍스트 대비는 6.32 이상이며 모바일 표적은 44px였다. [최신 V2 실행 범위](evidence/g1-g6/ai-ui-browser-dev6.json), [화면 측정](evidence/g1-g6/ai-ui-metrics.json).

실제 CLI의 Windows 10014 시작 실패를 독립 재현한 뒤 초기화만 제한적으로 보강했다. [CLI 5개 검사](evidence/g1-g6/demo-startup-verification.json)와 [새 V2 복구 4개 훈련](evidence/g1-g6/recovery-drill-dev6.json)이 통과했다. 최종 구현 CI와 격리 배포물의 실제 결과를 아래에 기록한다.

후속 [결정 흐름 UX 감사](UI_FOCUS_AUDIT.md)로 모달 투명 배경과 모달 밖 오류를 재현·수정했다. 1440/390px 요약/필드 초점·Escape·오류 초기화·잘못된 입력 POST0, 전체 3인 시정 승인 흐름을 실제 Chrome으로 재검증했다. [de1fc5e CI](evidence/g1-g6/ci-de1fc5e.json)는 9개 성공, 일반 각 911 PASS·PG460 PASS였으며 후속 UI643e25f도 아래의 별도 CI·배포물 검사에서 통과했다.

## dev6 핵심 구현 검증

구현 commit `643e25f`의 [CI](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41222223392)는 **9개 job success / PR 전용 1개 skipped**다. Linux Python3.11/3.12/3.13·Windows3.12 각각 **911 PASS**, 실제 PG17.11 **460 PASS**, NumPy 평가 **34 PASS**를 확인했다. 일반 job의 선택 의존성 skip과 실제 PG/NumPy 별도 실행을 구분한다. [정확한 결과와 명령](evidence/g1-g6/ci-643e25f.json).

[새 runtime-only wheel](evidence/g1-g6/installed-643e25f-wheel.json)은 체크아웃 밖 설치·V2 생성/평가·VALID 근거/immutable refs까지 통과했다. 소스 ZIP과 내부379개 source hash도 검증했다. 후속 완료 기록 변경은 문서·증거만 갱신하며 같은 구현을 유지한다. 실제 최신 브랜치 CI는 GitHub Actions에서 commit SHA별로 확인한다.

현재 UI는 합성 검토 데모로 캡처·native 동선 검증을 마쳤다. 스크린리더 발화·독립 사용자/전문가·설치 검수, 비공개360연구, 외부 provider/job·anchor/WORM·운영 검증은 완료하지 않았다. 해당 외부 검수 bonus는0이다.

## 추가 시각 개편

잉크·아이리스·피치 색상, 로컬 SUIT 글꼴, 실제 현재 검토 단계와 넓은 화면의 독립 증거 패널을 적용했다. [설계·출처](VISUAL_DESIGN.md), [실제 화면·측정](evidence/g1-g6/ui-visual-refresh.json)을 기록했다. Chrome156에서 전체 반려/시정/승인·원래 요청 복구·오류 초점을 통과했고,375/390/768/1024/1280/1440px 가로 넘침0과 모션 감소를 확인했다. MIME 회귀는 RED→GREEN, 관련 Python4 PASS·선택 브라우저1 SKIP이다. 앞선 핵심 검증과 새 변경의 최종 CI는 SHA를 구분해 [VALIDATION](VALIDATION.md)에 기록한다.

시각 구현 `b0c3d64`의 [CI](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41226797390)는9개 성공이다. OS별 전체 각각912 PASS, 실제 PG460 PASS, 통계34 PASS이며 [새 배포물 설치·source ZIP](evidence/g1-g6/installed-b0c3d64.json)도 통과했다. 후속 현재 단계 외 라벨 대비 보정은 실제1440/390px에서5.53:1로 확인했다. 일반 CI의 선택 검사 skip을 실제 PG/NumPy 실행과 구분한다. 외부 검수와 운영 검증의 미완료 범위는 변함없다.

## 2026-11-06 — saved comparison triage

Added change-dimension filtering and literal case-ID search to the existing read-only comparison table. Whole-comparison warnings, hash references and latest-run approval gates remain visible and unchanged. Actual JavaScript handlers: RED 10 passed / 1 failed, GREEN 11 passed / 0 failed; full verification is recorded in replica/verification.md. [Scope and source](../replica/recon.md).

2026-11-06 phase2: bounded 50-case paging, per-case provenance inspection and lazy raw JSON rendering. Twelve real-handler scenarios and fifteen submit/recovery scenarios pass; full HTTP suite962 passed/458 optional skips. See replica/depth-review.md for own-only benchmark and remaining gaps.

Phase2 host verification completed:962pytest PASS/458optional SKIP/22subtests; smoke12/12, syntax and package421files PASS. Windows initialization wrapper0retries. See replica/depth-review.md for measured scope and remaining gaps.

Phase2 Chromium156 verification completed: native keyboard flow,1440/390px document overflow0, no page exceptions. Synthetic API interception; backend tests separate. Evidence and remaining professional accessibility/production gaps: replica/depth-review.md.

## 2026-11-20 isolated Windows acceptance

- Queue refreshes and filters now respect the current request. Delayed responses cannot replace a newer failure or restore rows after sign-out. The client checks ordering and cursor continuity before showing the queue.
- API continuation already existed at b388703, but the actual v1 UI returned only 200 rows. The shared list reader now finishes all pages atomically; a failed continuation is an explicit failed load. Reconnect checks the stored mutation result before reposting an absent request.
- Independent Node reproduction: 200 instead of 201 (red), then 201 plus failed-page rejection (green). Real Chromium rendered 201 synthetic paged responses, rejected a dropped continuation, recovered a committed request by GET after process restart, and verified revoked roles/old-backup quarantine. A separate API test persisted 201 actual synthetic records.
- Broad Windows recovery suite: 1073 passed, 459 skipped, 22 subtests (before final UI edits); final affected tests: 21 passed, 1 optional browser-profile skip; native reconnect/browser matrix: 1 passed. Smoke 12/12, UI syntax and package check passed before edits. Windows initialization-only wrapper used; native baseline had WinError 10014 failures. No OS/runtime setting was changed.
- Evidence: ../../outputs/caseproof from this isolated workspace. PostgreSQL, production behavior, release manifest and installer were not validated.

## 2026-11-20 · CP1 조항별 검증

v1 전체 평가가 조항·규칙별 선택, 사례 판정, 시행·종료 경계의 검증 이력을 같은 트랜잭션에서 저장한다. 평가 이력의 ‘조항별 검증’에서 당시 기록을 조회할 수 있다. 이전 v2 평가는 보고서가 없는 경우 UNAVAILABLE이다. 실제 PG17 출시는 별도 검증 대상이다.

## 2026-11-07 개발 안내·패키지 검사

개발 안내 경로와 현재 프로필 설명을 정리하고 필수 안내 누락 검사 2건을 추가했다. 런타임·안전 계약·기존 증거는 유지한다. Linux/Python 3.12.14의 새 전체 검사는 914 passed, 459 optional checks skipped, 22 subtests passed다. 새 브라우저·PostgreSQL·수치통계 검증은 이 로컬 실행에 포함하지 않으며 기존 Gate 수용과 외부 검증 범위는 바뀌지 않는다. [상세 검증](VALIDATION.md#2026-11-07-개발-안내와-소스-패키지).
