# CaseProof Enterprise

**보험 규칙을 바꿀 때 어느 답변이 약관과 어긋나는지 찾고, 누가 어떤 근거로 승인하거나 반려했는지 확인하세요.**

CaseProof는 요청자, 현업 검토자, 최종 승인자가 같은 변경 요청을 검토하는 Windows·웹 작업대입니다. 합성 데이터로 사례별 판정과 적용 조항을 대조하고, 수정 전후의 평가와 결정 사유를 보관합니다.

[Windows에서 시작](desktop/README.ko.md) · [웹에서 시작](START_HERE.md) · [최신 Windows 빌드](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/workflows/ci.yml?query=branch%3Amain)

## 14초 시연 · 서류 제출 기한 검토

<picture>
  <source media="(prefers-reduced-motion: reduce) and (max-width: 600px)" srcset="docs/demo/compact.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/wide.png">
  <source media="(max-width: 600px)" srcset="docs/demo/compact.gif">
  <img src="docs/demo/wide.gif" alt="합성 조항 H-1의 제출 기한 12일과 다른 답변 10일을 발견하고, 12일로 수정해 재평가한 뒤 현업 검토에 제출하는 과정">
</picture>

답변에는 **10일**, [합성 조항 H-1](datasets/packs/fictional_harbor.json)에는 **12일**이 적혀 있습니다. 요청자가 입력을 고쳐 평가를 통과하면 현업 검토에 제출할 수 있습니다. 최종 승인은 별도 담당자가 결정합니다.

Stageshow로 검토 과정을 단순화한 무음 시연입니다. 아래 Windows와 웹 이미지는 실제 앱에서 캡처했습니다.

[가로 MP4](docs/demo/wide.mp4) · [세로 MP4](docs/demo/compact.mp4) · [정지 화면](docs/demo/wide.png) · [모바일 미리보기](docs/demo/compact.png) · [시연 재생 및 제작 방법](demo/stageshow/REHEARSAL.md)

저장소를 내려받았다면 [미리보기 페이지](docs/demo/index.html)를 브라우저에서 열어 원하는 장면을 다시 볼 수 있습니다.

## Windows 작업대

[로그인](docs/images/windows-sign-in.png) 후 [작업 현황](docs/images/windows-queue.png)에서 단계를 고르면 해당 요청만 작업함에 남습니다. 요청을 열고 **확인 필요**를 선택해 실패하거나 판정이 미확정인 사례를 찾으세요.

![Windows에서 통과 두 건, 실패 한 건, 미확정 한 건을 나란히 보고 선택한 사례의 적용 조항을 대조하는 화면](docs/images/windows-case-review.png)

오른쪽에서 선택한 사례의 조항·버전·업무 기준일을 확인하세요. [좁은 창](docs/images/windows-inline-review.png)에서는 선택한 행 아래에 근거가 표시됩니다. 사례를 필터링해도 하단 막대에는 저장된 전체 평가의 판정 분포가 남습니다.

[실행과 로컬 빌드](desktop/README.ko.md) · [화면 검증 기록](docs/VALIDATION.md) · [게시된 릴리스](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/releases/latest)

## 웹 검토 작업대

[로그인](docs/images/web-sign-in.png) 후 [작업 현황](docs/images/web-queue.png)에서 요청을 열고 **근거 보기**를 선택하세요. 실패한 사례에서 해당 입력으로 바로 이동할 수 있습니다. 답변 일수를 바꾸거나 CSV를 선택하면 다시 평가할 때까지 이전 결과를 제출할 수 없습니다.

**현재 조건과 결정 사유 조회**에서 저장된 평가, 지금의 출처 요건과 검토자별 사유를 대조하세요. **최신 증거 조회**는 승인 당시의 무결성과 현재 출처 적격성을 구분합니다. [모바일 실패 사례](docs/images/web-review-mobile.jpg)에서는 상단 바로가기로 작업함·상세·검토 기록·증거를 오갈 수 있습니다.

![합성 요청의 적용 조항과 두 검토자의 결정 사유를 함께 표시한 웹 작업대](docs/images/web-review.jpg)

웹은 CDN 없이 번들된 [Tabler 1.7.3](https://docs.tabler.io/ui/getting-started)과 OFL-1.1 SUIT 글꼴을 사용합니다. [화면 설계](docs/VISUAL_DESIGN.md) · [참고 제품의 근거 검토 방식](docs/AI_UI_REFERENCES.md) · [오류·포커스 점검](docs/UI_FOCUS_AUDIT.md)

## 기술 및 검증 범위

서버 `5.3.0.dev6`의 `/api/v1`은 개정, 전체 사례 평가, 정정 연결, 독립 승인, 승인 당시의 근거 조회를 제공합니다. 전이 원장과 고정 승인 증거로 변경 이력을 대조하며, 요청을 다시 보내도 변경이 중복 처리되지 않도록 합니다. 기존 `/api` 프로필도 실행할 수 있습니다. [현재 상태](docs/STATUS.md) · [검증 기록](docs/VALIDATION.md) · [버전 통합 내역](docs/V53_INTEGRATION.md)

- Windows 작업대는 .NET/WPF, 서버와 웹은 FastAPI·SQLAlchemy·HTML/JavaScript를 사용합니다. 로컬 시연은 SQLite로 실행합니다. PostgreSQL 권한·행 단위 보안, 통계, 로컬 복구의 검증 결과는 개별 기록에서 확인할 수 있습니다.
- 합성 데이터만 사용합니다. `/api`에는 가상 조직 2개, 역할 4개, 규칙 10개와 예제 20개가 있습니다. 별도 `/api/v1` 작업 공간에는 합성 규칙 팩 3개가 있습니다. 두 프로필에서 각 사용자 단위로 재시도를 처리합니다.
- LLM 연동, 운영 인증, 외부 증거 앵커, 360건 연구 및 외부 독립 검토는 별도 범위입니다. PostgreSQL 권한 실험은 운영 배포 수용을 검증하지 않습니다.
- `PASS`는 사례의 숫자가 합성 규칙과 일치했다는 의미입니다. `APPROVED_FOR_DEMO`는 시연 승인만을 의미합니다.

## 시연을 직접 따라 하기

시연과 같은 작업대는 `/api/v1` 서버를 사용합니다. Windows에서는 아래 명령으로 시작하세요. [첫 실행과 프로필 안내](START_HERE.md)

```powershell
py -3.12 -m venv .venv
$env:CASEPROOF_DEMO_MODE = '1'
.\.venv\Scripts\python.exe -m pip install --require-hashes -r requirements-dev.lock
.\.venv\Scripts\python.exe -m scripts.windows_checks scripts.v1_demo --port 8766
```

`http://127.0.0.1:8766/v1`을 엽니다. 실행 명령이 일회용 프로필을 만들고 폴더 경로를 표시합니다. Git에 포함되지 않는 로컬 `profile.json`에서 역할별 토큰을 복사합니다. 브라우저는 토큰을 영구 저장하지 않습니다. 같은 합성 데이터베이스를 쓰려면 `--profile <path>`를 지정해 다시 시작합니다. 앱 시작과 데이터베이스 마이그레이션·초기 자료 생성은 별도 단계입니다. [작업대](docs/G4_WORKSPACE.md) · [규칙 팩](docs/G3_POLICIES.md) · [PostgreSQL 검증](docs/G2_POSTGRES.md) · [로컬 복구](docs/operations/RECOVERY.md)

1. `analyst` 토큰으로 접속해 **새 변경 요청**을 엽니다. `Harbor` 규칙 팩을 고르고 제목을 입력한 뒤 **초안 저장**을 선택합니다.
2. `harbor-base`의 **답변 일수**에 `10`을 입력하고 **전체 사례 평가**를 실행합니다. **근거 보기**에서 적용 조항 H-1과 업무 기준일을 확인합니다.
3. 답변 일수를 `12`로 고쳐 다시 평가합니다. 통과하면 **현업 검토 제출**을 선택합니다. **현업 검토 대기**가 시연의 마지막 단계입니다.

저장된 평가는 이력에서 [두 실행을 비교](docs/RUN_COMPARISON.md)할 수 있습니다. 응답을 받지 못하면 같은 브라우저 프로필과 주소에서 다시 로그인한 뒤 [원래 요청 복구](docs/REQUEST_RECONNECT.md)를 선택하세요.

dev6는 실행 설정의 버전을 기록합니다. 이전 프로필은 보관하고, `LEGACY_UNVERIFIED`로 표시되는 기존 v1 실행은 새 일회용 프로필에서 다시 평가합니다. [실행 설정 형식](docs/EXECUTION_CONFIG.md)

NumPy 통계 검증은 `requirements-evaluation.lock`, PostgreSQL 검증은 `requirements-postgres.lock`의 해시 고정 환경을 사용합니다. [릴리스 점검표](docs/operations/RELEASE_READINESS.md)에 로컬 시험과 외부 검증 상태를 기록했습니다.

## 기본 데모 실행

지원 대상은 Python 3.11–3.13입니다. Node.js는 JavaScript 문법 검사에 사용합니다. 데모는 별도 계정이나 API 키 없이 실행할 수 있습니다. [환경별 실제 검증 결과](docs/VALIDATION.md)

### Windows PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --require-hashes -r requirements-dev.lock
$env:CASEPROOF_DEMO_MODE = '1'
.\.venv\Scripts\python.exe -m service.cli init-demo
.\.venv\Scripts\python.exe -m uvicorn service.app:app --host 127.0.0.1 --port 8000 --workers 1
```

위 명령은 가상 환경을 활성화하지 않고도 실행할 수 있습니다. 3.12가 없으면 지원하는 다른 Python 버전을 사용하세요.

### macOS / Linux

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --require-hashes -r requirements-dev.lock
export CASEPROOF_DEMO_MODE=1
.venv/bin/python -m service.cli init-demo
.venv/bin/python -m uvicorn service.app:app --host 127.0.0.1 --port 8000 --workers 1
```

[http://127.0.0.1:8000](http://127.0.0.1:8000)을 엽니다. 초기화 명령은 자동 만료되지 않는 새 로컬 토큰을 한 번 표시합니다. 토큰을 비공개로 보관하세요. **연결 해제 / 역할 변경**으로 역할을 바꿀 수 있으며, 브라우저는 토큰을 메모리에만 보관합니다. 초기화는 기존 데이터베이스와 자격 증명을 보존합니다. 별도 시연에는 `CASEPROOF_DATABASE_URL`과 `init-demo --database`에 같은 새 데이터베이스 경로를 지정합니다.

## 기본 데모 시나리오

1. `aurora-analyst`로 접속해 `AUTO-101 / DOCUMENT_WINDOW_DAYS` 변경을 등록합니다.
2. `2026-06-30`에 `30`일, `2026-07-01`에 `20`일이 적용되는지 평가합니다.
3. 현업 검토를 요청합니다. `aurora-reviewer`로 접속해 근거를 살펴보고 승인 이유를 기록합니다.
4. `aurora-approver`로 접속해 이유와 함께 데모 승인을 기록합니다.
5. 근거에서 감사 및 기록 검사가 `true`, `external_trust_anchor`와 `real_release`가 `false`인지 확인합니다.

기본 데모에서 평가에 실패하면 변경이 차단됩니다. 다시 시험하려면 새 변경을 등록합니다. 저장된 평가 실행과 연결된 정정 이력을 다루려면 위의 `/api/v1` 실행 명령을 사용합니다.

## 검증 명령

저장소의 최상위 폴더에서 가상 환경의 Python으로 실행합니다.

```bash
python -m pytest -q
python -m scripts.smoke
python -m scripts.check_ui_syntax
python -m scripts.check_package
```

스모크 검사 결과는 새 `reports/runs/<run-id>/` 폴더에 저장합니다. 출력 경로를 직접 지정하려면 `python -m scripts.smoke --output reports/my-run/smoke.json`처럼 새 파일 경로를 지정합니다. 테스트 토큰은 일회용 DB에 사용하는 공개 테스트 자료입니다. 실제 데모는 초기화가 발급한 토큰을 사용합니다.

별도 브라우저 시나리오는 다음과 같이 실행합니다.

```bash
python -m pip install --require-hashes -r requirements-browser.lock
python -m playwright install chromium
python -m scripts.browser_e2e
```

브라우저 검사는 별도 로컬 서버와 임시 데이터베이스를 만들고, 검사에서 생성한 파일을 정리합니다. 브라우저 설치와 실제 실행 결과는 각각 기록합니다.

[GitHub Actions](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/actions/workflows/ci.yml?query=branch%3Amain)에서 해당 커밋의 CI 결과를 확인할 수 있습니다. 의존성 검사와 Docker·브라우저·플랫폼별 확인 결과는 [검증 기록](docs/VALIDATION.md)에 있습니다.

## 설계와 문서

| 문서 | 내용 |
| --- | --- |
| [목표 설계](prebuild/01_TARGET_DESIGN.md) | 제품 범위, 설계 판단, 지켜야 할 조건 |
| [구현 계약](prebuild/08_IMPLEMENTATION_CONTRACTS.md) | API, 트랜잭션, 상태·근거·데이터 계약 |
| [개발 안내](prebuild/05_DEVELOPMENT_GUIDE.md) | 개발 절차, 안전 범위, 검증 방법 |
| [구현 계획](prebuild/02_IMPLEMENTATION_PLAN.md) | 개발 순서와 수용 기준 |
| [버전별 계약](contracts/README.md) | 스키마, 구조 예제, 독립 v1 API |
| [현재 상태](docs/STATUS.md) | 구현된 기능과 계획 |
| [배포 안내](docs/PUBLISHING.md) | 공개·패키징 절차 |
| [출처와 라이선스](docs/PROVENANCE.md) | 원본, 보존한 코드, 제외 대상과 라이선스 |

목표 아키텍처는 모듈형 모놀리스입니다. 엔터프라이즈 기능 전체, 실제 모델 실험, 전문가 검토, 외부 운영 근거는 각자의 수용 기준으로 검증합니다.

## 기여와 보안

기여 전에 [기여 안내](CONTRIBUTING.md), [보안 신고 안내](SECURITY.md), [행동 강령](CODE_OF_CONDUCT.md)을 확인하세요. 프로젝트 원본 파일은 [Apache-2.0](LICENSE)을 따르며, 의존성마다 별도 라이선스가 적용됩니다. 공개 Windows 실행 파일과 확인 범위는 [릴리스](https://github.com/KIMJINWOO0548/CaseProof_Enterprise/releases/latest)에 기록합니다.
