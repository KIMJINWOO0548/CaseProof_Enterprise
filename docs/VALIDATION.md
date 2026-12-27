# 검증 결과 — 5.3.0.dev6

## 2026-12-27 · 판정 변경 필터와 사례별 감사 기록

- [웹의 Lantern 합성 검사](images/web-verdict-changes.png)에서는 실제 SQLite 작업공간으로 판정 변경 2건, 모든 변경 3건, 전체 4건을 확인했다. 행을 전환하고 빈 조건에서 전체 목록으로 돌아왔다. Harbor에서는 양쪽 조항 H-1과 감사 이벤트 두 건이 연결됐다. 사례 선택 후 일수 두 건, 조항 두 건과 증거 한 건을 GET으로 읽었다.
- Chrome 159에서 320·390·1024·1440px 비교 영역에 가로 넘침이 없었으며, 이 영역의 axe 검사에서 위반이 보고되지 않았다. 별도 1,000건 합성 응답으로 페이지 이동과 검색을 검증했다. 1024px에서 고정 필터에 가려지던 제목을 수정하고 네 너비에서 제목 위치를 확인했다.
- [Windows 실행 비교](images/windows-comparison.png)는 합성 서버와 연결한 검사에서 캡처했다. 최종 .NET 10 Release 빌드는 경고와 오류 없이 끝났다. WPF 검사에서 판정 조합 7건 중 판정 변경 3건, 모든 변경 6건, 대상 확인 필요 4건, 전체 7건으로 집계했다.
- 앞선 시도에서 임시 서버 기동과 브라우저 탐색이 제한 시간을 초과했다. 서버가 기동된 뒤 실화면 검사를 마쳤다. 별도 브라우저 검사에서는 대기 한도와 캡처 방식을 조정했다.

아래의 전체 검사와 [이전 검증 파일](evidence/workbench-20261227.json)은 `0934063` 시점의 작업을 다룬다. 이후 웹 비교 변경은 `node scripts/check_run_comparison.cjs` 25건과 `node scripts/check_case_review.cjs` 35건을 통과했다. 판정이 같은 사례, 한쪽에만 있는 사례, 필터와 검색의 교집합, 실행과 연결되지 않은 이벤트, 권한 회수 등을 확인했다. 이 검사는 DOM 모형에서 실제 처리 코드를 실행한다.

## 2026-12-27 · 수정 전후의 근거와 제출 안전성

Windows에서 합성 데이터와 임시 SQLite 작업공간을 사용했다. 기준 소스는 `be28fef`다. [검사 명령·종료 코드·도구 버전·소스 해시](evidence/workbench-20261227.json)와 [현재 구현 범위](STATUS.md)를 함께 참조한다. 이번 기록은 로컬 검사 결과다. 아래 이전 날짜의 CI 결과는 각 기록의 커밋에만 해당한다.

### 기능과 호환성

- [일수 비교](DAY_COMPARISON.md)와 저장 보고서의 불일치, 공개 범위, 미확정 결과, 이전 형식, 복구를 검사했다. 이전 코드가 만든 프로필을 새 코드에서 열었을 때 승인 증거와 재전송 응답이 유지됐다. 과거 일수는 `NOT_RECORDED`, 새 평가 결과는 12일이었다. 이전 서버로 새 형식을 읽으면 `NO_SAVED_COVERAGE`가 됐다.
- [합성 CSV](CSV_PREVIEW.md)는 같은 사례를 웹과 Windows에서 대조했다. 서버가 정규화한 정상 입력 7건과 잘못된 응답 11건을 양쪽이 동일하게 처리했다. Windows에서 미리보기 취소와 기존 파일 보호를 확인했다. 웹에서는 응답을 늦춰 수동 10일과 CSV 12일이 각각 한 번만 기록되고 입력란에 남은 17일이 섞이지 않는지 확인했다.
- [같은 초안으로 웹과 Windows에서 CSV를 교환](CSV_PREVIEW.md#두-작업대에서-같은-초안-이어-보기)해 개정 2의 통과, 3의 실패, 4의 통과를 확인했다. Chrome 두 탭에서 다른 평가를 저장한 뒤 이전 통과 결과로 제출할 수 없음을 확인했다. 저장 중 같은 요청을 다시 열었을 때 조회와 저장 응답의 순서가 바뀌어도 이전 개정은 잠겼다. 다른 요청의 선택은 유지됐다. 테스트 도구의 응답 전달 오류는 별도 실행에서 전달 시점만 제어해 확인했다.
- [재연결](REQUEST_RECONNECT.md)은 응답이 끊긴 요청과 서버에 도달하지 않은 요청을 구분했다. Windows 두 프로세스가 서로 다른 복구 대상을 표시할 때 이전 버튼으로 새 요청이 전송되지 않았다. 잠금 뒤 권한 재확인의 SQLite 회귀 검사와 [PostgreSQL 전용 검사](G2_POSTGRES.md)는 구분한다.

### 화면과 시연

- Chrome의 고대비 모드에서 일수 막대가 배경에 묻히는 현상을 재현하고 `csvRevisionProbe`에 회귀 검사를 추가했다. 수정 후 어두운 1280px 화면과 밝은 390px 화면에서 10일과 12일을 구분했다. 320px에서 0일의 막대 너비는 0이었고 숫자는 남았다. 이 표시 변경 뒤 브라우저·작업공간 관련 검사 14건이 통과했고 선택 검사 6건은 건너뛰었다.

- .NET 10 Release 빌드에서 경고·오류는 없었다. 로컬 캐시로 만든 Windows x64 독립 실행형 앱에서 검토·반려·수정·평가 비교·승인 복구 등 통합 검사 17건을 통과했다. 창 배율은 96 DPI였다. 별도 레이아웃 검사에서 조작 요소 37개의 짧은 쪽이 최소 60 DIP였다. 초기 파일 대화상자 검사에서 문서 폴더에 생성된 합성 파일 두 개는 생성 시각·내용·크기·해시를 확인해 각 검사 폴더로 옮겼다. 현재 내보내기는 사용자가 새 이름을 입력해야 한다.
- Chrome에서 웹의 평가, 결정, 복구 및 비교를 확인했다. 실제 색을 측정한 76개 상태에서 최소 글자 대비는 4.8대 1이었다. Impeccable은 정적 후보 13건을 보고했다. 대비 후보였던 **작업함으로**와 **취소**의 실제 최소 대비는 각각 4.8대 1과 13.42대 1이었다. 320px 수동 입력과 390px CSV 저장 중 화면, 로그인 두 크기에서 axe 검사 위반은 없었다.
- 로컬 `/v1` 로그인 화면의 Lighthouse 모바일 측정은 최종 문구에서 접근성 100, 성능 74였다. 이전 측정은 100과 95였다. 총 차단 시간은 219.5ms에서 1,404ms로 늘었다. 단일 호스트의 두 관찰로 원인을 특정할 수 없다. 인증 후 전체 작업대 점수나 접근성 인증으로 해석하지 않는다.
- [Stageshow 제작 기록](../demo/stageshow/REHEARSAL.md)에서 실시간 리허설 표본 간격 문제와 가상 시계 검사를 구분했다. 가상 시계로 버튼 문구 영역의 6.6px 변화를 찾아 수정했다. 최종 원본에서 두 크기 모두 버튼 글자 대비는 7.77대 1 이상이었다. Chrome에서 가로·세로 MP4를 키보드로 끝까지 재생해 각각 336프레임 중 누락·손상 0건을 확인했다. GIF와 MP4의 프레임 시각, 크기별 원본과의 유사도는 실행 기록에 남겼다.

### 자동 검사와 남은 범위

- 최종 전체 검사에서 **1,177건 통과, 하위 검사 22건 통과, 실패 0건, 건너뜀 483건, 경고 3건**이었다. 직전 실행에서 출처 적격성 검사 한 건이 실패해 DOM 모형에 빠진 `getAttribute`를 추가했다. 기존 단언은 유지했다. 건너뛴 항목은 PostgreSQL 17 미연결 473건, 선택 브라우저 6건, NumPy 미설치 2건, Windows 심볼릭 링크 권한 부족 2건이다. Python Playwright가 없어 `scripts.browser_e2e`는 실행하지 않았다. 경고는 Starlette TestClient 지원 변경 예고와 SQLAlchemy 테이블 의존 순환에 관한 것이다.

- Windows의 `scripts.windows_checks`는 WinError 10014 소켓 초기화에만 적용했다. 전체 검사와 합성 스모크의 초기화 재시도는 각각 0회였다. 합성 스모크는 12건 모두 통과했다. 기본 `/api`의 Node 브라우저 흐름과 DB 단언은 통과했지만 임시 서버 로그 정리에서 WinError 32로 실행기가 종료 코드 1을 반환했다. 서버 종료 확인 후 해당 임시 폴더를 정리했다.
- 신규 Python 11개는 Ruff 검사와 형식을 통과했다. 변경 파일 25개 전체에는 진단 54건과 형식 차이 10개가 남았다. 기준은 63건과 12개였다. 신규 JS 계열 6개는 Biome 검사에 통과했다. 기존 파일을 포함한 15개에서는 변경 전과 같이 오류 10건과 경고 3건이 남았다.
- Semgrep의 로컬 규칙 6개로 변경 코드 51개를 검사했다. 처음 시간 초과한 두 파일은 별도로 확인했다. Trivy의 오프라인 검사에서는 Python 잠금 파일 5개의 의존성에서 알려진 취약점 일치가 없었다. 후보 소스의 Gitleaks 검출 24건은 기존 해시와 합성 멱등성 예시였다. Actionlint는 통과했다. Hadolint는 기존 Dockerfile 23행의 DL3025를 보고했다.
- 운영 DB와 외부 서명, 실제 보험금 결정, 독립적인 전문가 검토, 화면 낭독기 발화 및 Windows 고배율은 검증하지 않았다. DB 소유자가 보고서와 로컬 검사값을 함께 다시 작성할 때의 [검증 한계](DAY_COMPARISON.md#검증-범위)가 남아 있다.

## 2026-12-14 · Stageshow와 실제 앱의 검토 단계 대조

- [시연 제작 기록](../demo/stageshow/REHEARSAL.md) · [검증 명령과 파일 해시](evidence/stageshow-20261214.json)
- 별도의 임시 SQLite 작업공간에서 Chrome으로 `harbor-base`의 답변 일수에 10을 넣었다. H-1, 업무 기준일 2025-02-02와 제출 차단을 확인했다. 12일로 고쳐 전체 사례 평가를 통과한 뒤 제출하자 `PENDING_DOMAIN_REVIEW`가 됐다. 시연 범위는 이 단계까지다.
- Windows Release 빌드 경고·오류 0건, 96 DPI 자동화 17건 통과. 웹 작업대는 320~1440px 사이 7개 너비에서 문서 가로 넘침이 없었다. Windows와 웹에서 합성 계정으로 실제 화면 8장을 다시 캡처했다. 12월 13일 검증 기록의 이미지 해시는 [그날의 소스](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/tree/d521ec66a21a8c3595bec859051c8efe10b34ad7/docs/images)를 기준으로 한다.
- 실시간 Stageshow 녹화 중 샘플 간격이 길어진 구간이 있어 전체 모션 판정은 보류했다. 가로·세로 영상은 별도로 가상 시계를 이용해 프레임 단위로 생성했다. 아래 수치는 로컬 합성 데이터 검사 결과이며 운영 인증이나 외부 사용자 평가를 포함하지 않는다.
- 가로·세로 모두 정지 화면 검사 통과. FFprobe로 MP4 336프레임과 GIF 168프레임이 각각 14초인지 확인했다. Chrome에서 로컬 미리보기의 재생·일시 정지·구간 이동과 링크를 320·390·768·1280px에서 확인했다. README의 `picture` 요소를 로컬에서 시험해 동작 줄이기 설정에 따라 PNG로 바뀌는 것을 확인했다.
- Python 3.12.10에서 전체 검사 1,138건 통과, 하위 검사 22건 통과, 경고 3건. PostgreSQL 17 미연결 467건, 선택적 브라우저 6건과 수치 계산 의존성 2건 등 475건을 건너뛰었다. 합성 스모크 검사 12건 통과. `scripts.windows_checks`의 WinError 10014 우회는 소켓 초기화에만 적용되며 전체 검사와 스모크 검사 모두 재시도 0회였다.

## 2026-12-13 · Windows와 웹의 요청 대기열 및 사례 검토

- [검증 기록과 파일별 SHA-256](evidence/workbench-design-20261213.json) · [화면과 설계 근거](VISUAL_DESIGN.md)
- Windows 릴리스 빌드 후 실제 WPF 창과 임시 SQLite 워크스페이스로 자동화 17건을 통과했다. 첫 시도에서 좁은 창의 계정 표시가 가려지는 문제를 찾아 수정했다. 재검사에서 단계별 건수, 전체 판정과 선택한 사례, 창 너비별 근거 위치, 세 역할의 검토와 응답 유실 후 복구를 확인했다.
- Chrome에서 합성 요청으로 320~1440px 사이의 일곱 가지 너비를 검사했다. 390px에서는 키보드로 시정과 두 단계 승인을 마친 후 수락한 POST 6건과 저장된 전이 6건을 대조했다. Node 사례 검토 검사 24건을 통과했다.
- Python 웹 관련 검사 13건 통과, 선택적 브라우저 검사 6건 건너뜀. `scripts.windows_checks`의 WinError 10014 우회는 소켓 초기화 단계에만 적용되며 이번 실행의 재시도는 0회였다.
- 이 기록은 로컬 합성 데이터 검증에 한정된다. 이전 커밋의 전체 CI 결과는 아래에 별도로 기록했다. 실제 사용자 평가와 운영 환경 인증은 포함하지 않는다.

## 2026-12-13 · 저장 후 키보드 초점과 승인 기록 대조

새 변경을 저장한 뒤 제목으로 초점을 옮겼다. 변경 상태는 제목의 접근성 설명으로 연결했다. 응답을 기다리는 중 검색으로 이동한 사용자는 그대로 검색을 이어갈 수 있다. [검사 결과와 소스 해시](evidence/v1-keyboard-20261213.json)

- Windows Chrome 158, 390×844에서 키보드로만 새 요청 생성부터 실패 사례 확인, Escape 복귀, 입력 시정, 재평가, 제출, 두 차례 승인과 증거 확인까지 진행했다. 두 검토자 모두 공백 사유로 제출하면 네트워크 쓰기 없이 오류 요약에서 사유 입력으로 이동할 수 있었다.
- 변경 생성 직후 첫 입력까지 Tab이 30회에서 1회로 줄었다. 같은 탐색 순서로 세 역할을 거치며 누른 Tab과 Shift+Tab의 합은 119회에서 82회로 줄었다. 합성 작업함의 요청 수는 실행할 때마다 한 건씩 늘었다. 이 수치는 자동화한 경로에 한정된다.
- 서버 쓰기 6건과 임시 SQLite의 개정·전이·멱등 기록 각 6건을 대조했다. 두 평가 중 최신 실행이 선택됐고, 서로 다른 세 사용자의 제출·검토·승인과 최종 증거 해시가 화면에 표시된 기록과 일치했다. DB는 읽기 전용으로 열었다.
- 초점 검사 1건이 수정 전 실패했다. 이후 사례 검토 20건, 제출 15건, 실행 비교 13건을 통과했다. Windows의 UI·브라우저·작업공간 집중 검사는 11건 통과, 선택 Python 브라우저 6건 건너뜀, 경고 1건이었다. Windows 래퍼의 소켓 쌍 초기화 재시도는 0회였다.

## 2026-12-13 · 웹 v1 사례 검토와 시정 (`76f666e`)

검사에는 합성 데이터와 임시 SQLite 프로필을 사용했다. [실행 기록과 파일 해시](evidence/v1-case-review-20261213.json)에는 결과를 재확인할 명령과 실패한 시도를 담았다. [승인 요청](images/v1-case-review.jpg)과 [실패 사례](images/v1-case-mobile.jpg)는 실제 Chrome에서 캡처했다.

- Windows의 중간 전체 회귀에서 1,135건과 하위 검사 22건이 통과했고, 조건부 475건을 건너뛰었다. 경고는 3건이었다. 첫 실행 중 발생한 CLI 시간 초과는 격리 재실행과 전체 재실행에서 통과했다. 이후 추가한 조직 분리·정적 자산·배포물·화면 수정은 집중 검사로 확인했다. 합성 스모크 12건도 통과했다.
- 사례별 근거, 저장 결과와 현재 조건, 응답 순서, 입력 변경 및 조회 권한 회수에 대해 실제 JS 처리기를 실행했다. 이력·조항·비교·CSV 점검에서 접근 거부 뒤 열린 사유나 제출 버튼이 남는 네 경우를 재현하고 수정했다. 이 시점에 사례 검토 18건, 제출 15건, 평가 비교 13건을 통과했다.
- Chrome 158에서 세 역할의 실패 사례 확인, Escape로 초점 복귀, 입력 시정, 재평가, 단계별 승인과 사유 확인, 응답 유실 복구를 확인했다. 320·375·390·768·1024·1280·1440px에서 문서 가로 넘침은 모두 0이었다. 전체 화면 낭독기 사용성 검증과 외부 사용자 관찰은 남아 있다.
- Lighthouse 13.6.0으로 로그인 전 로컬 `/v1`을 측정했다. 변경 전 성능 73·접근성 98, 변경 후 두 실행에서 각각 80·100과 66·100이었다. 첫 콘텐츠 표시 시점은 4.4초에서 2.4초와 1.4초로 바뀌었고 Tabler CSS 전송량은 686,313바이트에서 89,162바이트로 줄었다. 동시 작업 부하가 있는 단일 호스트 측정이므로 성능 점수 개선을 단정할 수 없다. 압축은 공개 정적 경로에만 적용하며 인증 API와 범위 요청 응답을 별도 검사했다.
- 새 Python 테스트 6개 파일은 Ruff 검사와 서식을 통과했다. 기존 5개 파일은 기준점의 진단 30건 중 28건과 서식 차이가 남았다. JS·CSS 네 파일의 Biome lint는 경고와 함께 통과했고 통합 검사는 서식 차이를 보고했다. Gitleaks가 표시한 기존 합성 키·기록과 매니페스트 해시는 실제 자료와 구분해 검토했다.

로컬 전체 검사에서 PG17 467건, NumPy 2건과 선택 Python 브라우저 6건을 건너뛰었다. 브라우저는 기존 Node Playwright와 Chrome을 사용했다. 이 결과는 웹 데모에 한정하며 독립적인 전문가 검토, 실제 운영 배포 또는 보험금 지급 판단의 근거로 쓰지 않는다.

## 2026-12-13 · 승인 기록과 HTTP 경계

Windows, Python 3.12.10, 임시 SQLite에서 `python -m scripts.windows_checks pytest -q --tb=short`로 실행했다. 이 래퍼는 WinError 10014가 난 소켓 쌍 초기화만 재시도한다. 아래 집중 검사에서 재시도는 0회였다. 실행 폴더는 `reports/runs/20261212T164327Z-6c426975/`다.

- G1.3 · 승인된 이력의 다섯 목록에서 누락·복제·순서 교환과 개별 필드 변경을 검사했다. 새 검사 37건 중 12건이 수정 전 실패했다. 수정 뒤 이력·근거·무결성·트랜잭션·저장 기록 연결·HTTP 관련 7개 파일의 120건이 통과했다. 원장 전체 재작성에 대한 독립 보증은 아니다.
- G1.4 · 실제 HTTP의 두 결정 단계에서 잘못된 사유가 422와 쓰기 0건을 남기고 같은 키로 다시 제출할 수 있음을 확인했다. OpenAPI의 누락된 길이 제한 검사 1건이 수정 전 실패했다. `test_decision_http.py`, `test_replay_matrix.py`, `test_http.py` 31건이 수정 뒤 통과했다. 현재 작업공간에서 생성한 스키마와 저장본을 대조했다.
- A06 · 다른 테넌트로 상세·검토·증거·실행 목록·비교·조항·원래 요청을 읽고 CSV 점검과 네 종류의 명령을 시도했다. 모두 404였으며 변경 전후의 전체 DB 내용이 같았다. `test_workspace_isolation.py`에서 검증한다.

## 2026-11-07 개발 안내와 소스 패키지

Linux / Python 3.12.14. 기준선 `0855bde`에서 `python VERIFY_PACKAGE.py`는 392 source files PASS였다. 개발 안내·참조·필수 배포 파일 검사만 수정하고 앱·데이터·기존 인수 테스트·안전 계약·역사적 provenance는 유지했다. 새 안내 누락을 찾지 못하는 회귀 1건을 먼저 재현했으며, 안내 및 `AGENTS.md` 누락 검사 2건은 수정 후 통과했다.

- `python -m pytest -q`: **914 passed, 459 skipped, 3 warnings, 22 subtests passed**, exit 0. 457개 PostgreSQL, 1개 선택적 Playwright, 1개 선택적 수치통계 검사는 이 로컬 환경에 필요한 구성·의존성이 없어 SKIPPED다.
- `python -m scripts.smoke`, `python -m scripts.check_ui_syntax`, `node --check service/static/v1.js`, `node scripts/v1_ui_probe.js`, `node scripts/check_uncertain_recovery.cjs`: 모두 exit 0. 실제 브라우저 실행을 대신하지 않는다.
- `python -m scripts.check_package`: 13 schemas, 63 examples, 14 canonical vectors, exit 0.
- `python -m build --no-isolation --outdir dist/public-guides` 및 `python -m scripts.check_distribution dist/public-guides`: wheel/sdist 생성과 포함 파일 검사 exit 0. 새 개발 안내·`AGENTS.md`·시작 안내를 sdist 필수 파일로 검사한다.

- 별도 가상환경에 `requirements.lock`을 hash 검증으로 설치한 뒤 새 wheel을 `--no-deps`로 설치했다. `pip check`와 저장소 밖 `scripts/check_distribution.py --installed` 모두 exit 0이며 자산·seed·HTML·health 검사를 통과했다.

새 결과는 `reports/runs/20261107T150000Z-guide-validation/`에 기록했다. Windows·다른 Python 버전·PostgreSQL·수치통계·의존성 감사의 새 결과는 해당 commit의 CI와 별도로 대조한다. 연구·외부 검수·운영 배포 Gate를 이 문서 변경으로 통과 처리하지 않는다.

## 합성 평가 사례 CSV

2026-11-20 감자 PC의 격리 사본에서 Python 기반 Windows 검사 래퍼로 포맷·권한·리비전·쓰기 없음, 고정된 50개 사례와 원본 정규화 해시를 확인했다. 전체 검사는 1,088 통과, 조건부 473 건너뜀, 하위 검사 22 통과였다. 실제 Chrome 시험을 포함한 집중 검사 5개와 합성 스모크·UI 문법·패키지 검사도 통과했다. Windows 소켓 초기화 재시도는 전체 검사 147회, 집중 검사 1회였다. 실제 PostgreSQL 17과 고객 자료는 이번 검사에서 사용하지 않았다.

## CP2 and CP6 request reconnect (2026-11-16)

The implementation starts from local `f9b290a` on
`codex/caseproof-request-recovery-20261116`. Desktop `main` was clean at
`f586b6f`. Read-only remote heads were `01c24d7` for the earlier reliability
branch and `8a407ba` for `main`. The starting improvement source was one commit
ahead of the earlier reliability ref and diverged from remote main by
20 local and three remote commits. Work and commits stayed local.

- The client test first failed because a new client could not read the saved
  intent. It passed after persistence, including write-before-send, identical
  retry, different actor and workspace isolation, and a pre-send quota error.
  A second test reproduced a wrong-change success response clearing the slot.
  The fix validates the expected status, resource and result revision.
- Two SQLite connections racing the same key initially produced a 409 after
  one commit. After explicit serialization, they returned one original and
  one replay with one row set. The independent workflow test also checks
  post-write/precommit rollback, dropped committed HTTP response, changed-input
  conflict, live role revocation and older backup quarantine. Literal states
  and revisions and direct SQL/SHA-256 checks cover the approval, evaluation
  version and source bytes. The integrated focused run passed 6 tests.
- The opted-in native Chromium 156.0.8078.4 test passed through the documented
  local launcher in 30.47s, with zero socketpair/listener initialization
  retries. It dropped a committed submit response, closed the tab, restarted
  the server, and recovered with the same key, body, revision and context.
  It verified live 403 after opening a review dialog and zero decision rows,
  then same-origin stale restore with old token 401, rotated AUDITOR access,
  blocked replay and unchanged historical approval/evaluation/source hashes.
  Logs, JUnit, runtime hashes and browser captures are in
  `reports/runs/20261116T042128Z-a178958b/`.
- A separate real loopback PostgreSQL 17.11 cluster passed all 460 existing
  role, RLS, migration, concurrency and lock tests in 37.44s using a
  non-owner app role. Zero skips and zero socketpair initialization retries.
  The owned cluster was shut down. Logs and source hashes are in
  `reports/runs/20261116-cp6-independent-e8bfc1/pg17-final/`.
  The browser's file-identity restore contract applies to SQLite.

The full run at implementation commit `4036a43` recorded 1072 pass, 459
skip, 22 subtests and one Windows launcher cleanup failure. The existing
profile served authenticated HTTP before `taskkill` returned exit 255.
The unchanged test passed in isolation. The follow-up uses the owned
subprocess handle for termination and waits for exit. Its five launcher
tests passed without altering HTTP or database assertions.

The full-run exit codes and local commit binding are stored in
`reports/runs/20261116T041211Z-da7d7919/`. CP1 GUI continuation, independent
insurance business truth, production restores and cross-device recovery
remain outside this validation.

## Connected evaluation clusters (2026-11-16)

1016 passed, 458 skipped, 22 subtests passed, 3 warnings in 477.91s.
Initialization-only socketpair retries: 35. Evaluation tests 43/43 passed,
including previously unrun NumPy bootstrap checks installed from the hash lock.
Shared and transitive document/source/incident relations now form one cluster;
independence is still an assumption, not independently verified business gold.
Real PostgreSQL remains unrun. See connected-evaluation evidence and independence
boundary documents. These results do not certify external business accuracy.

## Reviewed reactivation and real browser (2026-11-16)

Full regression: 1006 passed, 459 optional skipped, 22 subtests passed, 3 warnings
in 256.82s. Windows initialization-only socketpair retries: 49. Separate real
Chromium against a fresh synthetic loopback demo: 2/2 PASS in 9.15s. The bare
suite still skips browser because it has no profile URL; that is not substituted
for this separate executed result. Real PG17 remains unavailable (no server or
private admin configuration); its skipped checks are not passes.
Independent review: 9/9 plus second-grant failure with full transaction rollback.
See `docs/evidence/reviewed-reactivation-20261116.json`. The reactivation helper
requires an offline owner, independently trusted current grants and deployment
of only the rotated registry. It does not automate or certify those judgments.

## Restore quarantine regression (2026-11-16)

997 passed, 459 optional skipped, 22 subtests passed, 3 warnings in 202.06s.
Existing Windows initialization-only wrapper retried socketpair creation 110
times; no application requests or assertions were retried. Focused checks 75/75;
independent scoped review 32/32 plus concurrent/publication-failure injection.
See `docs/evidence/restore-quarantine-20261116.json` for hashes and unrun checks.
This does not certify production readiness or the optional PostgreSQL/browser paths.

## 2026-11-16 final cleanup regression completed

Final implementation9396d81:992 passed,459 optional skipped,22 subtests passed,
3 warnings,523.28 seconds,exit0. Command: `python -m scripts.windows_checks pytest
-q --tb=short`. The existing Windows wrapper reported127 socketpair initialization
retries; application requests and assertions were not retried or weakened.
Browser, PostgreSQL and numerical evaluation skips remain unverified, not passed.
This result supersedes the running/pending notes below; historical failures remain
preserved. [Machine-readable evidence](evidence/reliability-20261116.json).

## 2026-11-16 smoke failure cleanup

The preceding unchanged full suite completed with988 passed,459 optional skipped,
22 subtests,3 warnings in483.65s using scripts.windows_checks;81 initialization-only
socketpair retries were reported. The unwrapped run had949 passed,22 failures and
17 errors originating in Windows10014; both local logs are preserved separately.

Four independent injections at table creation, seeding, client startup and request
execution reproduced missing engine disposal (4 RED). Three also reproduced a
secondary Windows32 cleanup error masking the original exception. A finally now
disposes the engine before TemporaryDirectory cleanup. No failed report is published.
Existing smoke output checks plus the four injections:7 PASS,3.21s,0 initialization
retries. Full regression for this final cleanup change is running, not yet passed.
Optional browser, real PostgreSQL and numerical evaluation remain unrun here.

## 2026-11-16 Windows single-process demo loop

Normal-permission startup reproduced Proactor accept WinError64 after application
startup; authenticated readiness failed within20 seconds. The HTTP-only Windows
demo now uses a standard asyncio.Runner with local SelectorEventLoop. Global
policy, installed stdlib, auth rules, ports and server workload limits are unchanged.
The existing real CLI test verifies authenticated200, anonymous401, static assets,
original database digest and secret-free logs. Startup suite5/5 passed in5.05s.
Final full regression is running; do not infer a complete pass from this result.

## 2026-11-16 local recovery URI verification

From origin recovery commit 0a3e66a, on a separate Windows worktree (old checkout untouched).
`python -m pytest tests/operations/test_recovery_request_ledger.py -q -x --tb=short`:
RED: 1 failed (`sqlite3.OperationalError: unable to open database file`).
GREEN: 27 passed in 78.91 seconds after preserving SQLite URI escaping through
SQLAlchemy URL decoding. Added backup/restore checks for #, percent and space in
paths, with original database bytes unchanged. Read-only mode remains enforced.
Full-suite fail-fast run: 520 passed, 459 optional skipped, 22 subtests passed,
1 failure in demo-startup cleanup (`taskkill` exit 1). Not a full release pass.
Local log: reports/runs/reliability-20261116/pytest.log (not included in source package).
No production database, external service or permissions changed.

## Local recovery request-ledger integrity — 2026-11-09 UTC

This independent increment uses accessible remote commit
`19112383f7387e340a3906d6277e746fc6d41e6d` and the separate
`improve/recovery-ledger-integrity-20261109` branch. Inaccessible preservation
archives were not read or represented as restored/integrated. Only the local
SQLite v1 recovery inspector changes; normal mutation/replay and UI sources are
unchanged. No schema migration or production database is involved.

Python 3.12.14 dependencies were installed in a project-local venv from
`requirements-dev.lock` with `--require-hashes`. The existing recovery baseline
passed 12 tests. New corruption cases first produced **21 failures/1 pass**:
damaged payload, fingerprint/status alias mismatch, self-rehashed response,
missing record, duplicate record and equal-count missing/duplicate corruption
were accepted by inspect/backup/restore. The initial targeted GREEN was
**34 passed**. Two additional positive rejection paths were then added.

The complete `.venv/bin/python -m pytest -q` run passed **985 tests, 459 optional
skips, 22 subtests**, exit 0, in 136.22 seconds. This includes all 24 new cases:
21 corruption/operation combinations and approval/domain-rejection/release-rejection
restore paths with unchanged original-response replay. Existing warnings were
one Starlette/httpx deprecation and two SQLAlchemy cyclic-FK sort warnings.
Optional skips are real PG17 (457), NumPy (1) and Python Playwright (1).

`python -m scripts.smoke` passed **12/12** and `python -m scripts.check_ui_syntax`
passed. Raw command results, baseline manifest differences and logs are under the
new ignored run directory `reports/runs/20261109T152116Z-a0bc5667-recovery-ledger/`.
The source manifest initially failed with **16 added/9 changed files already in
the remote baseline**, independently of this recovery change; that failure was
preserved before any manifest update. Byte-manifest reconciliation is separate
from functional tests and does not authenticate authorship or safety.

`python -m scripts.check_package` passed with **427 source files, 15 schemas,
65 examples and 14 canonical vectors**. After comparing the official base and
the explicitly permitted recovery/documentation changes, the source manifest
was reconciled; `python VERIFY_PACKAGE.py` passed for all **427 source files**.

Real PG/RLS, Windows, browser execution, external anchors, independent human
review and production recovery were not run. The stored fingerprint is checked
against its indexed value; the original request body is not independently
reconstructed. See [the recovery boundary](operations/RECOVERY.md#success-request-ledger-consistency).

## Local saved-run comparison — 2026-11-02 UTC

The isolated feature worktree uses Python 3.12.14, SQLite 3.53.1, FastAPI 0.162.0,
SQLAlchemy 2.1.6, Pydantic 2.14.1, pytest 9.2.0 and Node 24.19.0 on Linux.
Imports were checked against this worktree, using the existing task venv rather
than an editable original checkout. No dependency installation was required.

Independent HTTP RED was 14 failures for missing GET behavior; pure projection
RED was 7 failures for the missing module; real JS-handler RED was 7 failures for
the absent controls; response-schema RED was 1 failure for the absent contract.
Two early GREEN attempts exposed test-fixture mistakes (frozen command payloads
and immutable/FK protections); their failures were preserved and the fixtures
corrected. An additive OpenAPI path-count expectation was updated from 8 to 9.
Browser QA's run-option readability correction had its own 1-fail/6-pass RED
before the revision/status-first label change.

The affected tests passed **61/61** with one existing dependency warning. The
complete suite passed **961 tests, 459 optional skips, 22 subtests**, three
existing warnings, exit 0. Optional skips cover unavailable Python Playwright,
NumPy and real PG17/RLS/concurrency; those are not reported as passing checks.
The real JS-handler harness additionally passed **10/10** scenarios, including
delayed history/comparison after role/change selection, changed run selectors,
read failure/retry, literal untrusted identifiers and latest incomplete veto.

The tests persist corrected FAIL→PASS runs normally and compare every v1 table
before/after GETs. They check authentication/revocation, wrong tenant/change/run,
exact duplicate-free UUID query parameters, legacy/tampered history, original
payload digests, sorted rows and zero-change same-run output. A real 101-run
history proves full validation before the 100-summary slice, old-ID comparison
and rejection of tampering outside the displayed slice. A normally persisted
1001-case run proves safe 422 bounds without writes. Pure fixtures exercise
configuration/version/case-set differences without weakening same-change
immutable-reference validation. A latest incomplete saved run remains the
submission gate even while inspecting an older PASS.

`python -m scripts.smoke` passed 12/12; `scripts.check_ui_syntax` and
`scripts.check_package` passed. The two additive schemas/examples are checked
against actual HTTP output. Source manifest regeneration and byte verification
are part of the local delivery checks. Exact logs, command outcomes and source
hashes are retained in the separate task delivery folder; generated runtime
evidence is not inserted into source fixtures.

The parent task owns the actual local HTTP browser run and independent internal
review. Their reports are separate from the Node DOM-handler checks and this
worker's Python suite. No new browser dependency, real model, Windows run,
external expert review or production-capacity claim is made here.

## 로컬 제출 안내·409 시정 문맥 — 2026-11-02 UTC

현재 화면에서 평가 전/BLOCK에도 제출이 활성화되고 실제 409 뒤 상세·평가·입력이 사라지는 흐름을 재현했다.
수정 후 최신 COMPLETE/PASS에만 일반 제출을 열고, 그 외에는 평가/수정 안내를 표시한다.
알려진 409는 새 권한 조회를 통과한 최신 상세·동일 모음 입력·선택 행 요약을 복원한다.
권한/조회 실패는 이전 상세를 지우며, 원래 키·body·revision의 미확정 복구는 별도 유지한다.
서버 gate·API JSON·인증/권한·합성 어댑터·출처 판정은 변경하지 않았다.

이번 기준선은 source manifest **398개 PASS**, 표적 **11 PASS**였다.
새 실제 JS handler 검사는 초기 15개 중 **3 PASS/12 FAIL**로 RED였고,
선택 행의 이전 revision을 별도로 확인한 뒤 **11 PASS/4 FAIL** RED를 보존했다.
최종 handler는 **15/15 PASS**, 표적 pytest는 **15 passed/1 optional skipped**,
전체는 **932 passed, 459 skipped, 22 subtests passed**, 기존 경고 3개, exit 0이다.
smoke 12/12·JS 문법·원래 요청/불확정 복구 검사도 통과했다.

Browser 플러그인/스킬이 없어 `frontend-testing-debugging`의 허용 경로로 세션에 이미 있던
Node Playwright 1.62.1과 system Chromium 154.0.8037.57을 사용했다. 새 설치는 없다.
이는 저장소 선택 Python Playwright lock 1.64.1 실행이 아니다. 정확한 주소는
`http://127.0.0.1:8766/v1`, caller-owned 임시 SQLite와 공개 합성 test identity만 사용했다.
1440x1000·390x844의 현재 화면에서 평가 전/BLOCK 차단, PASS 제출, 실제 stale PASS→409,
최신 revision/입력 11/선택/오류 ID 보존, 정상 시정 제출을 확인했다.
성공 commit 응답만 중단한 평가도 동일 키·본문·revision으로 재생했고, 중복 run 없이 revision 2였다.
page error·framework overlay는 0, 검사한 모바일 가로 넘침은 0이다.
기존 favicon 404·시험한 409·의도적 response abort console 항목은 별도로 설명한다.

첫 브라우저 사후 probe는 두 번째 create의 이전 ID/일시적 요청 banner를 기다리는 시험 조정 오류로 실패했다.
`after-attempt-1`에 실패를 보존했으며 통과로 집계하지 않는다. 행 동기화 이전 통과 화면도 그대로 보존했다.
최종 행 동기화 후 화면/결과는 외부 증거의 별도 `after-final/`에 저장·검토했다.
정식 Product Design screenshot audit, 전체 접근성/스크린리더, 독립 사용자 검수는 수행하지 않았다.
일반 suite의 PG457·NumPy1·선택 Python browser1 skip과 별도 실제 Node browser 실행을 구분한다.
백엔드/SQL 변경이 없어 PG는 재실행하지 않았고, 원격 GitHub/CI·Windows 검증도 이번에는 하지 않았다.
이번 로그와 소스 해시는 새 `reports/runs/*-submit-guidance/`에 보존한다.

## 로컬 출처 적격성 표시 정정 — 2026-11-02 UTC

정상 API의 29일 주장/30일 합성 근거 사례에서 run은 BLOCK, 제출은 409 `RELEASE_GATE_BLOCKED`인데
증거의 출처 전용 `current_approval_eligibility=ELIGIBLE`이 UI에서 `현재 승인 적격성`으로 표시됐다.
이는 승인 우회가 아니라 출처 진단의 표시·설명 혼동이다. 기존 JSON 필드·출처 판정·승인 gate·seal·replay는 보존했다.
화면은 `현재 출처 적격성`과 별도 승인 조건을 표시하고, 실제 OpenAPI 설명도 같은 의미를 명시한다.

Linux/Python 3.12.14/기존 hash lock 환경의 기준선은 **929 passed, 459 skipped, 22 subtests passed**였다.
새 검사 2개는 실제 evidence 클릭 handler의 라벨과 OpenAPI의 의미 설명에서 RED였고,
BLOCK 평가·제출 거부·출처 ELIGIBLE의 기존 HTTP 동작은 RED 실행에서도 이미 통과했다.
수정 후 관련 **44 passed**, 전체 **931 passed, 459 skipped, 22 subtests passed**, 기존 경고 3개, exit 0이다.
smoke 12/12·JS 문법·기존 응답 유실 복구·새 DOM handler 검사도 통과했다.

새 Node 검사는 실제 UI handler를 작은 DOM harness에서 실행한 것이며 브라우저·레이아웃·접근성 관찰이 아니다.
실제 PG457·선택 NumPy1·선택 Python Playwright1은 이번 일반 실행에서 skip이다.
도메인/SQL/역할 코드와 API handler AST(해당 OpenAPI 설명 제외)가 동일함을 대조했으므로 PG는 재실행하지 않았다.
이전 f95ed024의 실제 PG17.11 460 PASS는 별도 증거이며 새 브랜치 실행으로 바꾸어 기록하지 않는다.
원격 GitHub/CI·Windows·외부 사람 검수는 미실행이다. 새 로그·재현 명령은 `reports/runs/*-evidence-source-label/`와 별도 복원 패키지에 보존한다.

## 로컬 합성 증권 팩 증분 — 2026-11-01 UTC

Linux / Python 3.12.14 / 기존 `requirements-dev.lock` hash 설치 / 임시 SQLite에서 실행했다.
기준선 `f586b6f`의 전체 결과는 **912 passed, 459 skipped, 22 subtests passed**였고,
새 팩과 전용 검사 추가 후 **929 passed, 459 skipped, 22 subtests passed**였다. 양쪽 모두 기존 경고 3개와 exit 0이다.
설정 파일 부재로 전용 검사 17개가 RED(설정 fixture 오류, exit 1)를 보인 뒤,
팩 추가 후 기존 정책 검사와 함께 **45 passed**였다. 기존 테스트·보험 데이터·runtime 122개 파일의 bytes는 보존됐다.

baseline smoke와 최종 smoke는 각각 **12/12**, UI 문법·실제 요청 복구 Node 검사 2개도 통과했다.
459 skip은 실제 PG17 미구성 457개, 선택 NumPy 검사 1개, 선택 Python Playwright 1개다.
원격 CI·Windows·실제 PG·외부 검수는 이번 브랜치에서 실행하지 않았다.
증분은 [명시적 PackRegistry 사용](SYNTHETIC_SECURITIES_REVIEW.md)까지이며 새 팩의 HTTP/UI 흐름을 완료했다고 주장하지 않는다.

원본 UI의 로컬 Chromium 캡처는 이미지 없이 정지해 중지했고, 30초 제한 재시도도 exit 124로 실패했다.
이 결과를 브라우저 PASS로 집계하지 않는다. 보존한 기존 committed UI 이미지는 새 캡처가 아니다.
명령·exit·버전·해시·원본 출력은 이번 `reports/runs/*-synthetic-securities/`와 별도 복원 패키지에 보존한다.

## 추가 시각 개편 — 2026-11-01 KST

구현 `b0c3d64`의 [CI41226797390](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41226797390)는 **9 success / PR 전용1skip**이다. Linux Python3.11/3.12/3.13·Windows3.12 각각 **912 PASS,459 optional SKIP,22 subtests PASS,3 warnings**이며, 별도 실제 PG17.11은 **460 PASS/0skip**, NumPy는 **34 PASS**다. [명령·JUnit·checksum](evidence/g1-g6/ci-b0c3d64.json), [정확한 source ZIP·wheel·저장소 밖 설치·Gitleaks](evidence/g1-g6/installed-b0c3d64.json)을 기록했다. 소스 ZIP은390개 source hash+manifest를 검증했다. Gitleaks 원시 종료값은1이며, 이력23/작업 소스22 후보를 해시·합성 요청키로 분류했고 자격 증명/미해결은0이었다. 보안 인증으로 해석하지 않는다.

후속 대비 보정은 현재 단계 이외의 라벨을 기존 muted 색상으로 맞춰5.53:1로 높이고 사용되지 않는 next 색상 규칙을 제거했다.1440/390px의 실제 computed color·줄바꿈·현재 단계·화면을 재확인했다. 서버 동작과 폰트 bytes는 b0c3d64와 같으며, 최신 HEAD의 CI는 해당 SHA의 GitHub Actions 결과로 구분한다.

[설계·1차 출처](VISUAL_DESIGN.md), [Chrome 실제 동선·화면·대비](evidence/g1-g6/ui-visual-refresh.json). 검토 단계 표시는 기존 렌더러에서 RED를 확인한 뒤 실제 생성→평가→응답 유실 복구→반려→시정→분리 승인→증거 조회에서 GREEN이었다. 오류 링크 안정화 timeout은 보존했고, 선택적 smooth scroll 제거·소유 페이지 재생성 후 제한 시간 내 전체 동선을 통과했다. 이전 세션 간섭과 scroll 각각의 기여는 분리 실험하지 않았다.

최종 로컬 전체는 **913 PASS / 458 optional SKIP / 22 subtests PASS / 3 warnings**였다. 새 font MIME 회귀도 포함됐고, Windows socketpair 초기화만57회 재시도했다. 애플리케이션 요청·단언 재시도는 없다. 현재 PG 서버와 Python Playwright가 없어 관련 검사는 SKIP이며, NumPy는 설치된 환경이다. 별도 MCP Chrome156 검사는 실제 실행됐다. 관련 Python은4 PASS/1 optional SKIP, Node 원래 요청 복구·거부 이후 복구·문법 검사 PASS, baseline smoke12/12, manifest390 source/패키지 구조 검사 PASS다. 정확한 commit의 CI·설치 배포물 결과는 완료 기록에서 분리한다.

선택한 정상 텍스트 대비5.53–15.27:1, input 경계3.22:1, focus3.25:1을 측정했다.375/390/768/1024/1280/1440px 가로 넘침0, reduced-motion 전환0s, 실제 SUIT loaded/HTTP200 `font/woff2`였다. 이는 전체 WCAG 인증이나 독립 사용자/스크린리더 검수는 아니다. 외부 앵커·모델·운영 검증은 그대로 미실행이다.

## 이전 핵심 구현 `643e25f` — 2026-11-01 KST

[실제 CI41222223392](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41222223392), [명령·JUnit·checksum](evidence/g1-g6/ci-643e25f.json): **9 success / push의 PR 전용1skip**. Linux3.11/3.12/3.13·Windows3.12 각각 **911 passed,459 optional skipped,22 subtests,3 warnings**다. 459skip은 PG457+NumPy1+Python-browser1이며 별도 job에서 실제 PG17.11 **460 PASS/0skip**, NumPy **34 PASS**를 실행했다. 빈 collection을 성공으로 세지 않았다. OSV는 dev35/evaluation36/postgres37 dependencies에서 known vulnerability record0/skipped dependency0이었다.

[643e25f 배포물](evidence/g1-g6/installed-643e25f-wheel.json)은 새 runtime-only hash 환경·pipcheck·체크아웃 밖 설치 후 baseline assets와 실제 V2 생성→전체 평가 PASS→VALID 근거·immutable refs를 통과했다. 소켓 초기화만5회 재시도했다. wheel/sdist 내용·license notice·private/runtime 제외, 소스ZIP 내부379개 source hash와 committed manifest의 일치를 확인했다. de1fc5e와 비교한 runtime 변경은 v1 HTML/CSS/JS뿐이며 Python/reference/dataset bytes는 같다. 독립 Windows 설치로 집계하지 않는다.

[Gitleaks 최신 결과](evidence/g1-g6/gitleaks-643e25f-summary.json)는 이력23개/작업소스22개 원본 후보(exit1)를 보존했다. 각각 digest16/15개와 합성멱등성키7개로 판별했고 실제credential/미해결0이다. 예외·suppress 규칙을 추가하지 않았으며 비밀의 완전한 부재를 보증하지 않는다. 라이선스·출처의 확정 범위와 미확정 소유권은 THIRD_PARTY_NOTICES에 남긴다.

후속 완료 기록 commit은 문서/증거만 바꾸고 구현 bytes를 보존한다. 해당 HEAD의 CI도 별도로 확인하며, 이전 commit의 결과를 새 코드의 결과라고 바꾸어 기록하지 않는다.

## 후속 UI 오류 회복·라이선스 감사 — 2026-11-01 KST

[현재 화면 7단계 감사](UI_FOCUS_AUDIT.md)와 [도구/스킬 실행](evidence/g1-g6/ux-tools-skills.json)을 기록했다. UI/UX Pro Max 실제 검색, Product Design preflight, Frontend Design/Uncodixfy 검토, GitHub MCP의 고정 LICENSE 원문, Context7의 Playwright 공식 초점/Escape 문서와 IAB/Playwright 실제 관찰을 구분한다. Langfuse MIT core/상용 ee, Dify 추가 조건부 수정 Apache2, LangSmith 상용 제품을 같은 라이선스로 취급하지 않았다. 코드·자산 복제는 없었다.

공백 사유의 모달 밖 오류와 투명 배경을 이번 캡처에서 재현했다. 수정 후 실제 Chrome의 1440/390px에서 요약 초점·필드 링크·aria-invalid/describedby·정상 입력 해제·재열기·Escape·불투명 배경·잘못된 입력 POST0을 확인했다. 합성409 후 전역 오류 초점, 실제 IAB401 초점도 확인했고 같은 원래 fixture의 revision3/결정0을 보존했다. 전체 3인 반려→시정→승인과 committed-response 복구도 최신 UI에서 다시 통과했다. [Native 결과](evidence/g1-g6/ux-native-workflow.json), [표적3PASS/1선택skip](evidence/g1-g6/ux-final-target.txt). 초기 probe의 로딩 대기 누락은 실패로 보존하고 실제 업무 실패로 합산하지 않았다.

선행 최종 core `de1fc5e`의 [CI](evidence/g1-g6/ci-de1fc5e.json)는 9개 success/PR전용1skip, Linux3.11/3.12/3.13·Windows3.12 각각911 PASS/459 optional skip/22subtests, 실제 PG17.11 460 PASS, 수치34 PASS다. [fresh runtime-only wheel/sourceZIP](evidence/g1-g6/installed-de1fc5e-wheel.json)은 설치된 V2 생성·전체 평가·검증 refs까지 통과했다. [새 비밀 검사](evidence/g1-g6/gitleaks-de1fc5e-summary.json)의 이력23·작업소스22 후보는 해시/합성멱등성키로 판별했고 실제자격증명/미해결0, 원본exit1을 보존했다. 후속 UI 소스는 새 SHA의 CI/배포물 검사로 구분한다.

## dev6 실행 설정·진단·전체 회귀 — 2026-11-01 KST

[실제 로컬 전체 출력](evidence/g1-g6/ordinary-dev6-final.txt), [소스 범위와 명령](evidence/g1-g6/ordinary-dev6-final.json): **904 passed, 1 optional Python-browser skipped, 3 warnings, 22 subtests passed**, exit 0, 472.91초. 소켓 초기화만 662회 재시도했으며 테스트 본문·HTTP mutation을 반복하지 않았다. 이 실행은 마지막 CLI listener 보강 전의 고정된 V2/identity/API/UI 소스다. CLI 보강 후 최종 commit은 별도 전체 CI로 검증한다. 감독자의 이전 전체 실행 CLI TimeoutExpired(15초)는 보존했고 동일 원본 검사의 단독 실행은 사용자 보고 3.98초, 이 세션 14.64초로 각각 통과했다. timeout·기존 테스트는 변경하지 않았다.

평가 후 봉인 전 Dataset/SourceBundle을 한 행만 자체 재해시한 독립 RED 2개를 확인했다. `evaluation_run_v2`는 `run-config-v2`로 candidate/bundle/dataset/suite/evaluator/model/prompt/adapter 전체를 결합한다. V1 gold·기존 canonical bytes는 보존하며 이전 실행을 자동 변환하지 않는다. [형식과 fail-closed 경계](EXECUTION_CONFIG.md), [실행 기록](evidence/g1-g6/execution-config-verification.json), [재해시·non-null model/prompt 검사](evidence/g1-g6/tamper-config-verification.json)를 대조한다. 마지막 identity 보강 이전 V1 범위 회귀 528 PASS와 최종 전체 904 PASS를 구분한다.

증거 GET의 immutable refs 누락은 HTTP RED 후 보완했다. 관련 57 PASS 뒤 canonical identity 누락의 500을 별도로 재현했고 [RED](evidence/g1-g6/missing-identity-http-red.txt)→[200 INVALID/null refs GREEN](evidence/g1-g6/missing-identity-http-green.txt)을 확인했다. 이전 V1 기록은 인증된 조회에서 LEGACY_UNVERIFIED/null refs이며 mutation은 409다. 인증·tenant 경계와 원래 저장 요청의 역사적 replay 계약은 유지한다.

[최신 실제 Chrome 156](evidence/g1-g6/ai-ui-browser-dev6.json)은 새 V2 프로필에서 XSS 흐름과 깨끗한 캡처 흐름 두 번을 실행했다. 각 교정 변경의 DB에는 revision/transition/event 5개, decision 2개, V2 run과 VALID 증거가 있었다. 서버 성공 commit 후 응답 abort→원래 키 복구, 3인 승인, 1280/1440/390/375px, Escape, WebStorage 비사용과 이전 형식 UI 차단을 확인했다. 캡처는 실제 V2 데이터다. 이 Windows 재검증은 기본 서버 시작의 10014 실패 뒤 명시적 loopback listener와 프로세스 내 SelectorEventLoop로 실행했다. 정상 실행기 보강의 별도 결과를 후속 기록한다.

`651a5bc`의 [실제 CI 증거](evidence/g1-g6/ci-651a5bc.json)는 9개 성공/PR 전용 1개 skip, 일반 각 868 PASS, 실제 PG17.11 460 PASS, NumPy 평가 34 PASS다. [격리 wheel](evidence/g1-g6/installed-651a5bc-wheel.json)은 runtime-only 환경에서 실행했다. 후속 dev6 전체 CI/새 설치를 이전 결과로 대체하지 않는다.

Gitleaks 8.30.1 공식 바이너리의 게시 SHA-256 확인 후 Git 전체 이력과 작업 소스를 redaction 모드로 검사했다. 각각 원본 후보 20개(exit 1)를 보존하고 해시 기록 14개·합성 멱등성 키 6개로 판별했으며 실제 credential/미해결 후보는 0개였다. [명령·출처·판별 근거](evidence/g1-g6/gitleaks-summary.json). suppress/allowlist를 추가하지 않았으며 완전한 유출 부재 보증으로 표현하지 않는다. 라이선스·출처의 확인된 범위와 미확정 소유권은 THIRD_PARTY_NOTICES를 따른다.

최종 CLI 시작은 기본 ProactorEventLoop와 명시적 loopback listener를 사용한다. 실제 시작 실패 RED 후 Windows 10014의 첫 listen만 최대 128회·20ms로 제한해 재시도하고 실패 소켓을 닫는다. 다른 OS/오류는 즉시 실패한다. [실제 CLI·제한 검사 5 PASS](evidence/g1-g6/demo-startup-verification.json), [실행 출력](evidence/g1-g6/demo-startup-verified.txt). 테스트는 인증 200·무인증 401·HTML/JS 200·DB 파일 hash 보존·소유 process 정리를 확인했다. HTTP나 mutation 재시도는 없다. 10014의 운영체제 원인은 확정하지 않았다.

보강한 실행기로 [새 V2 복구 훈련](evidence/g1-g6/recovery-drill-dev6.json)을 다시 실행해 service outage·token theft·rollback/restore·evidence tampering의 **4개 PASS, exit 0**을 확인했다. 기본 실행기를 사용했고 controller의 socketpair 초기화 재시도는 0회였다. 관찰된 RTO/RPO와 초기화 시도는 해당 JSON의 로컬 환경 수치다.

## AI UI 및 후속 인수 검증 — 2026-11-01 KST

Langfuse·LangSmith·Dify의 공식 자료를 조사하고 [적용 범위](AI_UI_REFERENCES.md)를 기록했다. 목록과 상세를 병렬 배치하고 닫힌 native dialog의 Tabler 표시 충돌을 수정했다. [Chrome 156 native 실행](evidence/g1-g6/ai-ui-browser.json)은 반려→시정→3인 승인·증거 VALID, 성공 commit 뒤 response abort와 같은 key 복구, XSS title/reason 비실행·WebStorage 비사용·Escape 초점 복귀를 통과했다. 1280/1440px 정렬과 390/375px 가로 넘침을 검사했다. [실측 대비/44px 표적](evidence/g1-g6/ai-ui-metrics.json), [GET 오류·로딩·빈 상태](evidence/g1-g6/ai-ui-error-states.json)는 각 검사 범위를 구분한다. 임의 GET 응답을 주입한 화면 시험을 서버 권한 검증으로 세지 않는다. 도구 setup 실패와 과거 click timeout은 PASS에 합산하지 않았다.

추가 HTTP route/resource/expected-revision key 충돌·원본 replay 표적은 **33 passed**, exit 0이었다. Windows 소켓 초기화만 52회 재시도했다. 새 PG 서로 다른 변경 경합 검사는 수집했고 후속 CI를 기다린다. 선택적 Python Playwright는 여전히 미설치 skip이며 실제 MCP 실행과 구분한다.

백엔드 커밋 `e9b67ac`의 [CI](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41214934555)는 **9개 job success, PR 전용 1개 skipped**다. Linux Python 3.11/3.12/3.13·Windows 3.12, PG17 **459 passed**, 수치 통계·OSV·UI 문법·격리 배포물 설치를 실제 실행했다. 별도 로컬 fresh runtime-only wheel 설치도 exit 0이며 소켓 초기화 6회만 재시도했다. 후속 UI/검사 소스는 새 commit/CI로 별도 검증한다.

## G1–G6 로컬 구현 — 2026-10-31 KST

[비 PG 전체 출력](evidence/g1-g6/ordinary-pytest.txt): 862 passed, 1 optional Python-browser skipped, 3 warnings, 22 subtests passed, exit 0. 실제 Chrome 156 MCP의 3인 반려→시정→승인, committed response 유실 뒤 같은 key 복구, XSS 비실행, WebStorage 비사용, 375px 및 focus 검사를 별도 실행했다. 후속 native-click 재실행 timeout은 성공에 합산하지 않는다. UI/UX Pro Max 검토와 AI 제품 레이아웃 조사는 후속 화면 변경으로 구분한다.

[복구 훈련](evidence/g1-g6/recovery-drill.json)은 실제 임시 server process 중지/재시작, token disablement, 변조 거부, 새 DB 복구의 4개 PASS다. 기존 target 덮어쓰기·손상 hash·빈 tenant head 이상·Windows connection close 회귀를 추가했다. 결과의 RTO/RPO는 해당 로컬 합성 환경의 측정이며 운영 보장 수치가 아니다.

실제 PG17.11 표적 459 PASS 뒤, 물리 backend를 barrier 전 반환하는 시험 결함을 재현해 연결을 유지하도록 수정했다. 이후 Windows PG startup/socket 10014/timeout 실패를 보존했으며 최종 PG CI는 아직 확인 전이다. 초기화만 재시도하고 SQL mutation/assertion을 재실행하지 않는다. 기존 단위 시험과 원본 gold 답은 변경하지 않았다.

OpenAPI Bearer 선언과 실제 HTTP/작업공간/수치 평가 표적 회귀는 **61 passed**, exit 0이다. 응답 유실 뒤 권한 거부가 와도 원래 미확정 키를 보존하도록 Node RED→GREEN 회귀를 추가했다.

NumPy 2.4.6·psycopg 3.3.6은 승인된 프로젝트 환경에 별도 hash lock으로 설치했다. 공개/비공개 artifact 경로 거부, 모델 allowlist, split 연결 성분, paired/불완전 비교, 전체 case 모음 및 최신 incomplete veto를 검사했다. 외부 모델은 연결하지 않았다.

재현 실패도 보존한다: 누락 모듈 RED, 기록-link와 중첩 FK 변조 재현, adapter timeout/UUID source bridge RED, 테스트 모듈 이름 충돌, private path RED, socket 초기화 64회 제한 재현. [초기화 회귀 RED](evidence/g1-g6/windows-initialization-red.txt) 후 128회·20ms의 bounded 초기화만 허용했고 다른 오류·module 재실행은 거부했다.

G5.2 optional external job mode, 외부 anchor/독립 key custodian, 동의받은 보험 검수자와 독립 설치·사용자 관찰·운영 검증은 미실행이다. 사용자가 현재 자료·인프라가 없음을 확인했으며 외부 검수 bonus는 0이다.


## 5.3.0.dev4 — G1.2 불변 저장과 SQLite migration

2026-10-31 KST. Windows / Python 3.12.10 / SQLAlchemy 2.1.6 /
Alembic 1.20.1 / 임시 합성 SQLite / 단일 worker. 새 프로젝트 검증 환경과
체크아웃 밖의 별도 wheel 환경을 사용했다. [공개 실행 증거](evidence/g12/verification.json),
[전체 pytest 출력](evidence/g12/full-pytest.txt), [실제 CLI 기록](evidence/g12/migration-cli.json).

| 검사 | 관찰 결과 |
| --- | --- |
| 변경 전 manifest | 콘솔 PASS 223개; 원본 stdout 보존본으로 가장하지 않음 |
| 새 환경 hash lock 설치·pip check | exit 0; 기존 버전 유지, Alembic/Mako/MarkupSafe 추가 |
| 기존 baseline 재현 | 456 passed + 22 subtests, exit 0 |
| 신규 schema 검사 | **223 passed**, exit 0; FK·UNIQUE·정수·불변 기록·rollback·baseline 보존 |
| 최종 전체 pytest | **679 passed + 22 subtests**, exit 0, 경고 3개 |
| 실제 Alembic CLI | upgrade → check → downgrade → upgrade → check 모두 exit 0 |
| baseline smoke | **12/12**, exit 0 |
| JS 문법·실제 요청 재시도 함수 | 각각 exit 0; 새 브라우저 실행과 구별 |
| wheel/sdist·격리 wheel 설치 실행 | **5.3.0.dev4 PASS**, runtime model·migration source·Tabler notices 포함; import·seed·HTML·health·CSS 확인 |
| 실제 GitHub CI | 코드 `fdac40d`의 [실행](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41164118260) success; Linux 3.11/3.12/3.13·Windows 3.12·배포물·JS·OSV의 **7개 job 성공**, push의 PR 전용 1개 skipped |

초기 [누락 모듈 실패](evidence/g12/schema-red.txt), fixture tenant 삽입 순서 오류,
독립 검토에서 재현한 [5개 실패](evidence/g12/review-red.txt), constraint 이름 충돌로
인한 Alembic roundtrip 실패를 보존했다. DDL에 실제 BEGIN을 적용하고 immutable
PK/UNIQUE 충돌을 INSERT 전에 거부해 실패 도중 partial DDL과 OR REPLACE 우회를
차단했다. 제약 이름을 전체 열 조합으로 고정한 뒤 [최종 schema 검사](evidence/g12/schema-green.txt)가 통과했다.

전체 suite는 `scripts.windows_checks`의 소켓 초기화만 230회 재시도했다.
HTTP/assertion 재시도는 없다. 기존 Starlette deprecation 1개와 Alembic의 순환
FK 정렬 경고 2개가 남는다. Alembic 자동 diff만으로 순환 FK 전체를 검증했다고
주장하지 않으며 실제 FK 삽입·tenant 참조 거부·commit/rollback 검사와 구분한다.
체크아웃 밖 wheel 실행은 초기화 1회 재시도했다.

이번 변경은 baseline UI를 수정하지 않아 새 브라우저 실행을 하지 않았다.
G1.3 executor/이력 재구성, G1.4 HTTP, G1.5/1.6 gate/봉인 검증,
G2 PostgreSQL 권한/RLS/경합, 독립 사용자·전문가 검수와 운영 검증은 미완료다.
SQLite owner의 전체 재작성에 대한 외부 보증도 제공하지 않는다.

## 5.3.0.dev3 — Tabler 검토 화면

Windows / Python 3.12.10 / Chrome 156 / 임시 합성 SQLite. [새 로그](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/tree/8a407ba0c64bb662ecb7713e98da88a7b5079bd0/reports/runs/20261030T142434Z-a01caa29)와 [화면 범위](UI_WORKSPACE.md)를 함께 읽는다. UI 자체와 승인 기록을 실제 브라우저에서 조작했고, DB에서도 결과를 확인했다.

| 검사 | 실제 결과 |
| --- | --- |
| 최종 전체 pytest | **456 passed + 22 subtests passed**, exit 0; 기존 deprecation 경고 1개 |
| 새 UI asset 회귀 | 페이지의 stylesheet 부재로 1 failed → 실제 경로·원본 SHA-256·라이선스·경로 탈출 차단 1 passed |
| Node 실제 요청 함수 | 중복 클릭 때 2회 전송하는 실패 관찰 → 동시 전송 공유·actor 범위·원래 키 재시도·세션 무효화 PASS |
| 실제 브라우저 승인 시나리오 | **12개 assertion PASS**: 생성→서로 다른 규정 2개→현업 검토→다른 최종 승인자→증거 |
| 응답 유실 | 실제 commit 뒤 성공 응답만 폐기; 역할 전환 후 원래 actor가 동일 key/body/revision으로 복구 |
| DB 교차 확인 | 최종 revision 6, 전이 1–6, 서로 다른 담당자 3명, 결정 2개, RELEASE note 1개 |
| 브라우저 보조 검사 | **11개 assertion PASS**: 검색·필터·라벨·live region·세션/상세/증거 응답 순서·실패 시 payload 제거 |
| XSS / 잘못된 입력 | 저장된 markup 제목을 text로 렌더링; 실제 서버 422를 표시하고 입력 폼 유지 |
| 반응형 | Tabler 최종 화면 375/768/1024/1440 viewport에서 `scrollWidth <= clientWidth` 확인; 이미지도 실제 캡처 |
| 상태 글자 대비 | upstream 작은 badge 1.97–4.04:1 관찰 → 앱 색 보정 후 녹색 6.46 / 적색 7.20 / 황색 6.33:1 |
| 외부 UI 리소스 | 해당 Chrome 실행의 외부 origin 리소스 0개; Tabler CSS는 local route에서 제공 |
| 빌드 / 배포물 내용 / 격리 설치 | 5.3.0.dev3 wheel·sdist PASS, vendor CSS·MIT notices 포함; 체크아웃 밖 seed·HTML·health·stylesheet 응답 PASS |
| 실제 GitHub CI | 코드 `e328d01`의 [실행](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41078723763) success; Linux 3.11/3.12/3.13·Windows 3.12·빌드/설치·JS·OSV의 7개 job 성공, push에서 PR 전용 검사 1개 skipped |

전체 suite는 `scripts.windows_checks`를 사용했고 최종 소켓 초기화 재시도는 366회였다. HTTP/assertion을 재시도한 것은 아니다. UI probe 첫 시도는 이전 mutation 완료 전에 disabled 역할 전환 버튼을 눌러 실패했다. probe가 작업 완료를 기다리도록 수정한 재실행은 통과했다. CSS 없는 `about:blank`에서 나온 대비 값은 유효 검증으로 집계하지 않았고, probe에 stylesheet 부재 거부를 추가했다. 모바일 4px overflow는 Tabler `row-cards` 배치로 수정했다.

Chrome DevTools MCP의 모바일 전체 캡처가 지연돼 중단하고, Playwright MCP로 화면 크기 검사·실제 캡처를 수행했다. 별도 Python `scripts.browser_e2e`는 Playwright 패키지 부재로 exit 1이며 **미실행**으로 취급한다. MCP 브라우저 실행과 이 CLI를 구별한다. 새 Python/npm 패키지 설치나 전역 변경은 없었다. 기본 favicon 404 및 입력 오류 시험의 422는 관찰했으며 콘솔 전체가 무오류였다고 주장하지 않는다.

이는 baseline `/api`의 UI 검증이다. 신규 v1 HTTP/DB, PostgreSQL/RLS, 완전 접근성 인증, 독립 사용자 관찰·외부 전문가 검수 및 운영 검증은 미완료다. 내부 AI 검토는 외부 검수로 집계하지 않는다. 페이지 새로고침 시 메모리의 토큰·미확인 요청 복구 정보가 사라지는 제약이 남는다.

## 5.3.0.dev2 G1.1 — 2026-10-30 KST

실행은 Windows / Python 3.12.10 / 프로젝트 가상환경이다. [이번 run](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/tree/8a407ba0c64bb662ecb7713e98da88a7b5079bd0/reports/runs/20261029T154037Z-4b5b5b75)은 10월 29일 UTC에 시작해 30일 UTC에 이어서 수행했다. v1 테스트는 DB 없이 실행하며 기존 HTTP 회귀는 임시 합성 SQLite를 사용했다.

| 검사 | 실제 결과 |
| --- | --- |
| 변경 전 manifest | 콘솔에서 204개 PASS 관찰; 원본 stdout 보존본으로 가장하지 않음 |
| 새 DTO·상태 전이 RED | 모듈 부재로 collection 오류 2개, exit 2 |
| 최초 구현 | 122 passed / 1 failed; float 거부가 TypeError로 새어 나오던 validation 경계 수정 |
| 최종 관련 검사 | **150 passed**, exit 0; 정규화 결과를 frozen JSON Schema와 대조, 44개 기존 예제 포함 |
| 최종 전체 pytest | **455 passed + 22 subtests passed**, exit 0, 기존 경고 1개 |
| baseline 보존 | 기존 코드·테스트·합성 데이터 41개 byte 일치, 변경 0개 |
| smoke | **12/12**, exit 0; 원본 JSON은 `reports/runs/20261030T140952Z-1229374d/` |
| JS 문법 / 요청 함수 재시도 / pip check | 모두 exit 0 |
| wheel/sdist build 및 내용 검사 | **5.3.0.dev2 PASS**; v1 모듈 포함 |
| 프로젝트 격리 환경에 wheel 설치, 체크아웃 밖 실행 | **PASS**, exit 0; v1 import/DTO parse, 기존 seed·HTML·health |

전체 pytest의 `scripts.windows_checks`는 소켓 초기화 오류만 1,995회 재시도했다. 개별 초기화의 최대 횟수는 64이며 HTTP 요청·assertion은 재실행하지 않았다. 설치 검사는 초기화 1회, smoke는 0회 재시도했다. 이 환경 문제를 수정했다고 주장하지 않는다.

신규 Pydantic API는 Context7의 공식 문서 조회로 확인했다. 라우터가 선택한 구현 에이전트와 읽기 검토 에이전트는 사용량 제한으로 실패했으며 코드 변경을 남기지 않았다. 구현·검증은 주 에이전트가 수행했다. 독립 외부 검수로 집계하지 않는다.

아직 하지 않은 검사: 실제 v1 HTTP/DB integration, PostgreSQL/RLS, 브라우저 E2E, 실제 모델·운영 환경. 이 구현은 내부 `TransitionChecks` 값 자체를 증거로 인증하지 않는다. 검증된 DB 이력과 gate를 생성하는 executor가 필요하며 [범위와 호출 계약](V1_FOUNDATION.md)에 명시했다. 기존 14개 canonical vector는 전체 suite에 포함된다.

코드 커밋 `0678bfa`의 [CI](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/41070957936)는 7개 job success, PR 전용 dependency review는 skipped였다. 후속 UI 커밋과 구분한다. 코드 검증 후 변경한 README·평가표·상태/검증 문서는 기능 검사를 재실행한 것으로 보고하지 않는다.

## 5.3.0.dev1 통합 — 2026-10-30 KST

이번 결과는 Windows / Python 3.12.10 / 신규 임시 SQLite / hash lock 환경이다. 실행 로그는 [이번 run](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/tree/8a407ba0c64bb662ecb7713e98da88a7b5079bd0/reports/runs/20261029T151200Z-a53be001)에 있다. 아래 v5.3 원본의 Linux 기록은 별도 이력이다.

| 이번 검사 | 실제 결과 |
| --- | --- |
| 입력 v5.3 원본 byte manifest | 187개, 불일치 0, 입력 폴더 변경 없음 |
| 새 reference/tool 회귀 | 수정 전 11 failed / 4 passed → 수정 후 관련 기존 회귀 포함 47 passed |
| 서비스 경계 병합 | 수정 전 관찰 42 failed / 74 passed → 새 3모듈+기존 service/transition/idempotency 202 passed |
| 독립 리뷰 감사 ID 회귀 | 4 failed → 4 passed; list/dict ID를 잘못 읽어 500을 내던 진단 수정 |
| v1 canonical | import 부재 실패 → 13 passed; 고정 vector 14개와 runtime rejection 포함 |
| 최종 전체 pytest | **305 passed + 22 subtests passed**, exit 0, 기존 deprecation warning 1개 |
| 최종 smoke | **12/12**, exit 0 |
| JS 문법 / 실제 요청 함수 재시도 검사 | PASS; 브라우저 렌더링·클릭 검증과 별개 |
| pip check / hash lock 설치 | PASS, 프로젝트 환경만 변경 |
| wheel/sdist build 및 내용 검사 | PASS, 버전 5.3.0.dev1, 서비스·데이터·라이선스·canonical 모듈 포함 |
| 새 환경에 wheel 설치 후 체크아웃 밖 실행 | PASS, 임시 seed·HTML·health·canonical import, exit 0 |
| package contracts | 12 schemas / 62 examples / 14 vectors 구조 검사 PASS |

### 실제 GitHub CI

코드 커밋 `8eba9de12d7279c2784b50cc97c97dbca072c7a8`의 [CI 실행](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/runs/40902657873)이 **success**로 완료됐다. Linux Python 3.11·3.12·3.13, Windows Python 3.12, 배포물 빌드/체크아웃 밖 설치, JS 문법, OSV dependency audit의 7개 job이 성공했다. `Pull request dependency changes`는 push 이벤트에 적용되지 않아 skipped이며 실패를 숨긴 결과가 아니다. 이 결과는 해당 커밋의 합성 테스트 범위이며 PostgreSQL·브라우저·운영 인증 근거가 아니다.

`scripts.windows_checks`는 WinError10014 소켓 초기화만 제한적으로 재시도한다. 서비스 요청/assertion을 재실행하지 않으며, Windows 기본 서버 실행 안정성이나 PG 운영 성능을 증명하지 않는다. 로그는 최초 실패를 포함해 보존했다. 초기 배포물 검사는 이전 dev0와 dev1을 같은 dist에서 세어 실패했고, 버전별 두 파일을 격리해 정상 통과했다. 최초 설치 검사는 기능 assertion 통과 뒤 검증 wrapper가 임시 cwd 안에서 정리하려다 Windows 파일 잠금 오류가 발생했다. cwd를 먼저 복구한 재실행은 exit 0이었다.

서비스 병합 red 기록은 실행 당시 콘솔 관찰을 옮긴 요약이며 원본 stdout으로 가장하지 않는다. reference·감사 ID·canonical red/green과 전체 suite는 실제 raw 출력 파일이다.

브라우저 E2E, PostgreSQL/RLS, 외부 리뷰·실보험·운영 인증·외부 모델은 이번에 수행하지 않았다. OSV 검사는 위 실제 원격 CI에서 수행됐으며 로컬 실행과 구분한다.

---

## 입력 패키지의 이전 기록 (2026-10-29, Linux)

로컬 release-check 기록은 `docs/evidence/v5.3/`에 보존한다. 실행 환경은 Python 3.12.14, Linux x86_64, temporary SQLite, 고정 lock 의존성이다.

| 검사 | 결과 |
| --- | --- |
| `python -m pip check` | PASS |
| `python -m pytest -q` | 221 passed, 1 기존 Starlette/httpx deprecation warning, 22 subtests passed |
| `python -m scripts.smoke --output docs/evidence/v5.3/smoke.json` | PASS, 12/12 checks |
| `python -m scripts.check_ui_syntax` | PASS, 1 JavaScript file |
| `python -m scripts.check_package` | PASS, 12 schemas / 62 examples / 14 canonical vectors / 175 files |
| `pip-audit` on locked runtime dependencies | No known vulnerabilities found (OSV service; it checks hash presence, not hash validity) |
| submit-integrity regression | PASS, 3 cases; corrupted JSON now fails closed with HTTP 409 and keeps DRAFT/revision unchanged |

`pytest.log`, command metadata, lock hashes, smoke JSON and review history are bundled beside this file. Structural schema checks do not implement the planned `/api/v1` endpoints.

## 미실행 범위

- Chromium 다운로드가 손상된 ZIP으로 실패해 browser E2E를 실행하지 못했다. UI JavaScript syntax는 별도 통과했다.
- Python 3.11/3.13, Windows, macOS, Docker/PostgreSQL, remote GitHub Actions는 이 실행에서 확인하지 않았다.
- 외부 SME 검수, 비공개 holdout 연구, production 인증과 실제 보험 의사결정 적용은 수행하지 않았다.

이 결과는 기록된 로컬 실행의 증거이며 공개 저장소 CI green, 보안 인증 또는 배포 승인을 뜻하지 않는다.

## 2026-11-06 comparison triage

Host Python 3.12 existing virtual environment: full suite **962 passed / 458 skipped / 22 subtests passed**, 3 existing warnings, exit 0. Skips are 457 unavailable PostgreSQL checks and one optional Playwright browser check. Initialization-only Windows wrapper retries: 0. Smoke 12/12, baseline JS syntax and structural package checks each exit 0. Actual modified comparison-handler harness: RED 10/1 → GREEN 11/0; v1.js Node syntax exit 0. [Commands, source evidence and limitations](../replica/verification.md). No real browser visual or external/production acceptance claim.

Phase2 host verification completed:962pytest PASS/458optional SKIP/22subtests; smoke12/12, syntax and package421files PASS. Windows initialization wrapper0retries. See replica/depth-review.md for measured scope and remaining gaps.

Phase2 Chromium156 verification completed: native keyboard flow,1440/390px document overflow0, no page exceptions. Synthetic API interception; backend tests separate. Evidence and remaining professional accessibility/production gaps: replica/depth-review.md.

## 2026-11-20 isolated Windows acceptance

- The queue generation regression holds an authorized response from the real loopback API in Chromium, revokes the profile and verifies that the newer failure remains visible. The Node pagination probe rejects duplicate IDs, descending order and a cursor beyond the last record.
- API continuation already existed at b388703, but the actual v1 UI returned only 200 rows. The shared list reader now finishes all pages atomically; a failed continuation is an explicit failed load. Reconnect checks the stored mutation result before reposting an absent request.
- Independent Node reproduction: 200 instead of 201 (red), then 201 plus failed-page rejection (green). Real Chromium rendered 201 synthetic paged responses, rejected a dropped continuation, recovered a committed request by GET after process restart, and verified revoked roles/old-backup quarantine. A separate API test persisted 201 actual synthetic records.
- Broad Windows recovery suite: 1073 passed, 459 skipped, 22 subtests (before final UI edits); final affected tests: 21 passed, 1 optional browser-profile skip; native reconnect/browser matrix: 1 passed. Smoke 12/12, UI syntax and package check passed before edits. Windows initialization-only wrapper used; native baseline had WinError 10014 failures. No OS/runtime setting was changed.
- After the queue refresh and fixture changes, both opt-in Chromium tests for real SQLite pagination and request reconnect ran. Focused suite: 8 passed, 1 optional browser-profile skip. Full `python -m scripts.windows_checks pytest -q` with `CASEPROOF_V1_RECONNECT_BROWSER=1`: 1077 passed, 458 skipped, 22 subtests passed, exit 0. The Windows wrapper retried socket initialization 119 times.
- Evidence: ../../outputs/caseproof from this isolated workspace. PostgreSQL, production behavior, release manifest and installer were not validated.

## 2026-11-20 · CP1 읽기·저장 경계

임시 SQLite에서 원자 롤백과 멱등 재생, 실제 마이그레이션과 권한 재검사, 보고서 해시, 분모·경계와 최고순위 동률을 검사했다. Chrome에서 v1 런처로 키보드 조항·사례 탐색과 열람 회수 후 표시 제거를 확인했다. 명령과 결과는 격리 작업공간의 `outputs/caseproof/implementation-result.md`에 있다.

## 2026-11-20 · Patched Windows integration candidate (synthetic data only)

- Reconciled local request recovery and the latest review workspace against upstream main `8a407ba`, keeping its development guide and historical evidence. This is a local integration candidate, not an upstream merge or release.
- The existing `0002_coverage` SQLite and PostgreSQL migration definitions declare `canonical_payload` before `payload_sha256`; the ORM metadata declared the reverse. SQLite recovery correctly rejects a physical schema whose field order does not match the model. Before the correction, the real-browser restore acceptance and a new populated-coverage regression both failed in `backup_database` with `Unsupported v1 schema: v1_evaluation_coverage`. Aligning the model, without changing either migration or recovery validation, fixed the regression. The focused case checks that stored evidence matches byte-for-byte after verified backup and quarantined restore.
- Windows/Python 3.13.16 and Chromium 156.0.8078.4: 45 focused tests passed (no skips), including real Chromium on the v1 SQLite service, 201 persisted records (200+1), queue request races, authorization revocation, committed response loss followed by GET-only recovery after browser/app restart, and CSV and coverage flows. Windows socket startup retries in this focused run: 0. The legacy Node harness now checks that an explicit not-found response is required before reposting the same original request.
- PostgreSQL 17 was not available in the Windows test environment. Earlier PostgreSQL results in this document apply to their historical revisions, not this candidate or the coverage migration. No production database, customer data, deployment, or external review was used.
- Source handoff keeps excluded archive/report data out of the ZIP; the five historical links now point to their existing upstream revision. Validate both a checkout and a newly extracted ZIP with the existing verification scripts.
