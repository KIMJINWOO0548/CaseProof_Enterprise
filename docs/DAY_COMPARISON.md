# 저장된 평가의 일수 비교

검토자는 **해당 실행에서 나온 일수**와 **당시 적용된 공개 규칙의 기준 일수**를 함께 확인할 수 있다. 예를 들어 Harbor의 기준이 12일일 때 평가 결과가 10일이면 차이는 −2일이다. 나중에 12일로 수정해도 첫 평가의 10일은 그대로 남는다.

웹에서는 **평가 이력 조회**에서 수정 전후의 **기준 실행**과 **대상 실행**을 고른다. **선택한 실행 비교**를 누른 뒤 `harbor-base`를 열면 두 실행에 기록된 일수가 표시된다.

값은 공개 합성 사례의 검토에만 쓴다. 이 조회는 평가를 다시 실행하거나 제출·승인 조건을 변경하지 않는다. 실제 고객 정보나 청구 데이터를 입력해서는 안 된다.

## 조회

`GET /api/v1/changes/{change_id}/evaluation-runs/{run_id}/day-comparison`

독립형 v1 작업공간의 Bearer 인증을 사용한다. 쿼리 매개변수는 없다. 서버는 매번 현재 역할과 테넌트를 확인하고 전체 변경 이력을 검증한 뒤 해당 변경에 속한 실행만 찾는다.

200 응답의 `data`는 [JSON Schema](../contracts/evaluation-day-comparison-v1.schema.json)를 따른다. `schema`는 `evaluation_day_comparison_v1`이다. 화면은 `run_id`, `recorded_revision`, `run_input_sha256`이 선택한 실행과 일치할 때만 표시한다. `cases`에는 저장된 전체 사례가 `case_id` 오름차순으로 한 번씩 나온다.

| 사례 상태 | 표시 방법 |
| --- | --- |
| `AVAILABLE` | 평가 결과 `actual_days`, 기준 `expected_days`, 차이 `delta_days`를 정수로 표시한다. 0일도 유효하다. |
| `NOT_RECORDED` | 완료된 사례이지만 이전 저장 형식이거나 보고서가 없거나 공개 대상에 해당하지 않는다. 세 수치는 모두 `null`이다. |
| `INCONCLUSIVE` | 평가가 완료되지 않아 비교할 수 없다. 세 수치는 모두 `null`이다. |

차이는 평가 결과에서 기준을 뺀 값이다. 음수이면 기준보다 짧고 양수이면 길다. `data.cases`의 예시는 다음과 같다.

```json
[
  {
    "case_id": "harbor-base",
    "status": "AVAILABLE",
    "actual_days": 10,
    "expected_days": 12,
    "delta_days": -2
  }
]
```

인증이 없으면 401, 역할이 없으면 403, 접근할 수 있는 변경이나 실행을 찾지 못하면 404를 반환한다. 잘못된 식별자나 추가 쿼리는 422다. 기록이 서로 맞지 않으면 409를 반환한다. 이때 이전에 표시한 수치를 재사용하지 않는다.

## 공개 범위

등록된 Harbor·Orchard·Lantern의 단일 합성 사례 중 평가가 완료된 건만 수치를 저장한다. 데이터셋·평가기·출처가 합성 자료이고 모델과 프롬프트 없이 로컬 결정론 어댑터를 사용해야 한다. 저장된 작업공간 프리셋, 스냅샷 식별자, 승인된 출처와 규칙도 일치해야 한다. CSV로 평가해도 같은 조건을 적용한다.

공개 여부는 평가 당시 고정된 정책 팩 전체를 기준으로 확인한다. 먼저 현재 테넌트와 정책 팩의 테넌트가 같은지 검사한다. 합성 작업공간 초기화가 바꾼 `tenant_id`만 사본에서 원래 값 `fictional`로 되돌리고, `content_hash("public-day-pack", ...)`를 [등록된 공개 버전](../service/evaluation/day_comparison.py)과 대조한다. 같은 이름이나 합성 표시만으로는 허용되지 않는다. 조회 중 현재 파일이나 외부 서비스를 읽지 않는다.

## 저장 형식과 호환성

| 기록 | 동작 |
| --- | --- |
| 보고서가 없거나 저장 형식 1인 실행 | 기존 기록을 그대로 읽는다. 현재 프리셋, 판정, 입력·출력 해시로 일수를 추정하지 않는다. |
| 새 실행의 저장 형식 2 | 같은 트랜잭션의 `v1_evaluation_coverage` 한 행에 각 사례의 `actual_days`만 추가한다. 허용되지 않은 사례에는 `null`을 저장한다. 기준과 차이는 조회할 때 고정된 규칙 및 출처를 확인해 계산한다. |
| 기존 `/coverage` | 저장 형식 2도 [기존 버전 1 응답](../contracts/evaluation-coverage-v1.schema.json)으로 돌려준다. 수치는 포함하지 않는다. |

두 조회 모두 저장 버전과 원본 실행, 스냅샷, 사례별 판정·완료 여부·오류, 규칙 후보의 출처와 조항, 집계 및 경계 날짜별 사례 목록을 대조한다. 기록된 수치가 있으면 원래 출력 해시와 판정도 확인한다. 원문이나 전체 입력 컨텍스트를 추가로 저장하지 않으므로 과거의 모든 입력 사실을 독립적으로 재현할 수는 없다. 이 검사는 외부 기관의 서명이나 검증을 제공하지 않는다.

`evaluation_run_v2`, [기존 실행 간 비교](RUN_COMPARISON.md), 승인 봉인, 멱등 요청 재생의 형식은 유지된다. 기존 실행을 업데이트하거나 과거 요청을 다시 처리하지 않는다.

### 이전 버전에서 전환할 때

1. 기존 프로필을 [백업하고 복구 절차](operations/RECOVERY.md)를 확인한다. 서버와 클라이언트가 같은 형식을 지원하는지 점검한다.
2. 이전 실행에 저장된 일수가 없으면 그대로 보존한다. 수정 전후 일수를 모두 비교하려면 새 버전에서 각각 평가해 저장해야 한다.
3. 이전 서버로 되돌아가면 형식 2의 보고서가 `NO_SAVED_COVERAGE`로 보일 수 있다. 예전 서버의 표시만으로 원본 보고서가 유실됐다고 판단하지 않는다.

이전 커밋 `be28fef`와 새 코드로 같은 임시 SQLite 프로필을 읽어 위 동작을 확인했다. 이전 서버에서 새 기록을 수정하는 경우나 두 버전의 서버를 동시에 운영하는 경우는 검증하지 않았다. [검사 기록](VALIDATION.md)

### 검증 범위

DB 소유자가 보고서와 그 검사값을 함께 바꿀 수 있으면 일부 후보 사유, 적용 날짜 또는 동순위 표시의 모순은 남을 수 있다. 과거 입력 전체가 없으므로 해당 사유를 다시 계산해 독립적으로 입증할 수 없다. 외부 보관 증거가 필요한 경우 이 데모의 일수 대조나 백업 검사만으로 판단하지 않는다.

## 공개 버전 갱신

1. [공개 합성 팩](../datasets/packs/)의 변경 근거와 단위, 사례, 규칙 및 출처를 검토한다. 미공개 팩은 등록하지 않는다.
2. 저장소 루트에서 지원하는 가상 환경의 Python으로 공개 파일의 식별값을 확인한다.

   ```python
   from pathlib import Path

   from service.domain.canonical import content_hash, parse_json

   for name in ("harbor", "orchard", "lantern"):
       path = Path("datasets/packs") / f"fictional_{name}.json"
       pack = parse_json(path.read_bytes())
       assert pack["tenant_id"] == "fictional"
       print(name, content_hash("public-day-pack", pack))
   ```

3. 기존 저장 형식 2의 공개 기준은 고정한다. 대상 팩을 바꾸려면 새 저장 버전에서 별도 허용 목록을 사용하고 이전 버전별 조회 경로를 보존한다. 기존 미저장 건에는 수치를 채우지 않는다.
4. [일수 조회](../tests/v1/test_day_comparison.py), [조항 보고서](../tests/v1/test_run_coverage.py), [백업과 복원](../tests/operations/test_recovery_populated_coverage.py) 테스트에 기존·신규 버전이 함께 저장된 경우를 추가해 확인한다.
