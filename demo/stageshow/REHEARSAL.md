# CaseProof · 서류 제출 기한 검토

[가로 영상](../../docs/demo/wide.mp4) · [세로 영상](../../docs/demo/compact.mp4) · [처음 10일](../../docs/demo/wide-start.png) · [제출 후 12일](../../docs/demo/wide.png) · [세로 정지 화면](../../docs/demo/compact.png)

저장소를 내려받았다면 [미리보기](../../docs/demo/index.html)를 브라우저에서 여세요. 별도 서버나 토큰 없이 재생과 일시 정지가 가능합니다. GitHub에서는 [README](../../README.md)의 GIF 또는 위의 영상 파일을 이용하세요.

## 장면과 실제 기능

[Stageshow](https://github.com/benjitaylor/skills)의 `table-edit` 예제에서 숫자를 선택하고 덮어쓰는 동작을 가져왔습니다. [장면](Review.tsx)과 [스타일](review.css)은 CaseProof의 접힌 문서와 조항 대조 화면을 바탕으로 만들었습니다. 세로 화면에서는 조항을 입력란 위로 옮깁니다. 입력을 12일로 바꾸는 동안 평가 결과는 10일에 머물고 재평가가 끝난 뒤 두 막대가 일치합니다.

| 재생 위치 | 화면에서 확인할 내용 |
| --- | --- |
| 0초 | 입력한 10일과 [합성 규칙](../../datasets/packs/fictional_harbor.json) `harbor-base`의 12일이 달라 평가에 실패합니다. |
| 3초 | 요청자가 답변 일수를 12일로 고칩니다. 이 시점에는 아직 제출할 수 없습니다. |
| 6초 | **전체 사례 평가**를 실행합니다. |
| 7초 | 평가를 통과해 **현업 검토 제출**을 선택할 수 있습니다. |
| 10초 | 요청이 **현업 검토 대기**로 이동합니다. 이후 검토와 승인은 영상에 포함하지 않았습니다. |

H-1의 문장은 숫자로 된 합성 규칙을 풀어 쓴 시연용 문구입니다. [실제 웹 화면](../../docs/images/web-mismatch.png)의 입력, 근거, 제출 동작을 한 장면으로 요약합니다. 실제 웹에서 첫 평가를 저장하면 새 평가 입력란에 Harbor의 기본값 12일이 채워집니다. 사용자가 다시 평가하기 전까지 저장된 10일은 바뀌지 않습니다. 시연은 서버를 호출하거나 승인 기록을 만들지 않습니다. [두 평가를 나란히 보는 화면](../../docs/images/web-comparison.png)과 [독립 검토자가 승인한 뒤의 화면](../../docs/images/web-review.jpg)은 실제 앱을 합성 계정으로 조작해 캡처했습니다.

## 다시 만들기

[렌더러](render.mjs)는 외부 Stageshow 작업 폴더를 인수로 받습니다. 이 작업에는 Stageshow 1.1.1의 `kit`, `examples/table-edit`, `scripts/film.mjs`, 해당 작업 폴더의 React·Lucide·Playwright Core·esbuild 의존성, Chrome, FFmpeg가 필요합니다. 소스 사용 조건은 [MIT 라이선스](LICENSE)를 참조하세요. 일반 앱 실행에는 이 도구들이 필요하지 않습니다.

저장소 루트에서 아래 PowerShell 명령을 실행합니다. `STAGESHOW_ROOT`는 키트가 있는 폴더로, `CHROME_PATH`는 필요한 경우 Chrome 실행 파일로 지정합니다. 결과를 보존하려면 매번 새 출력 폴더를 사용하세요.

```powershell
$kit = $env:STAGESHOW_ROOT
$id = [DateTime]::UtcNow.ToString("yyyyMMddTHHmmssZ") + "-" + [Guid]::NewGuid().ToString("N").Substring(0,8)
$out = "reports/runs/$id"
node demo/stageshow/render.mjs $kit $out preview
$url = [Uri]::new((Resolve-Path "$out/review.html").Path).AbsoluteUri
foreach ($width in 1280,390) {
    node "$kit/scripts/film.mjs" $url --select .ss-stage --width $width --gate --every 700 --count 21 --out "$out/official-$width.png" --report "$out/official-$width.json"
}
node demo/stageshow/render.mjs $kit "$out/production" film
node demo/stageshow/check-motion.mjs $kit "$out/production"
```

`preview`는 임시 폴더에 Stageshow 장면을 만듭니다. `film`은 첫 장면이 재생을 시작하면 크기별로 14초 동안 초당 24장씩 336장을 캡처합니다. 다섯 장면의 순서, 주요 요소의 잘림, 버튼 문구의 표시 영역, 두 막대의 길이 비율을 확인합니다.

[가상 시계 검사](check-motion.mjs)는 같은 `review.html`을 초당 60단계로 진행하며 Stageshow 1.1.1의 움직임 관찰기와 판정 함수를 사용합니다. 새 파일 `motion.json`에 결과와 직접 확인할 장면을 기록합니다. 이 검사는 장면 자체의 움직임을 점검합니다. 실제 기기의 재생 성능과 프레임 누락 여부는 실시간 검사에서 따로 확인하세요.

검토가 끝나면 `production`에서 `wide`와 `compact` 각각의 MP4·GIF·PNG와 `-start.png`를 `docs/demo/`로 옮깁니다. `-start.png`는 첫 프레임이고, 일반 PNG는 동작 줄이기를 선택한 사용자를 위한 마지막 장면입니다. 팔레트와 중간 프레임은 제외합니다.

## 2026-12-27 리허설 기록

- 가로 1440×756과 세로 720×1200 MP4에서 각 336프레임, GIF에서 각 168프레임을 확인했습니다. 가상 시계 기준으로 장면 전환은 두 버전 모두 0·74·154·176·243번 프레임에서 시작합니다. 첫 프레임을 0으로 셉니다.
- 실시간 리허설에서 글자와 버튼, 막대의 배치를 조정했습니다. 가로의 `--slow 8`과 세로의 `--states --slow 5` 검사에서 필수 배치 검사는 통과했습니다. 최대 표본 간격은 각각 206.3ms, 506.0ms였습니다. 두 실행의 움직임 판정은 `inconclusive`였고 종료 코드는 2입니다. 가로 검토 후 숫자 전환을 추가로 수정했습니다.
- 가상 시계 검사는 버튼 안의 문구 영역이 6.6px 변하는 장면을 찾아냈습니다. 문구 영역을 고정하고 글자와 배경색이 함께 바뀌도록 수정했습니다. 수정 후 각 839개 표본에서 누락된 구간이 없었고 자동 판정은 `no-issues-detected`였습니다. 수동 검토 대상으로 표시된 숫자 입력과 평가 버튼 전환은 두 화면의 원본 프레임에서 확인했습니다.
- 최종 렌더의 672개 원본 프레임에서 크기와 일수 비율을 검사했습니다. 로컬 미리보기는 Chrome에서 320·390·640·660·768·1061·1280·1440px 폭을 확인했습니다. 두 동영상은 0.08·3.4·6.6·7.6·11.1초로 이동해 확인했습니다.
- 최종 네 파일의 모든 프레임을 디코딩해 표시 시각이 이어지는지 확인했습니다. 각 파일의 재생 시간은 14초입니다. GIF는 프레임당 80ms와 90ms를 사용하며, 초당 12장 기준의 표시 시각과 최대 약 3.33ms 차이가 났습니다. 원본과 인코딩 결과를 대조한 수치는 [검증 기록](../../docs/VALIDATION.md)에 있습니다.
- Chrome에서 키보드로 가로·세로 MP4를 각각 끝까지 재생했습니다. 이 환경에서 각 336프레임 중 브라우저가 보고한 손상과 누락은 모두 0건입니다. 로컬 README의 `picture`는 320px와 1440px에서 동작 줄이기 설정에 따라 PNG와 GIF를 선택했습니다.
- 무음 영상의 장면별 해설은 미리보기 본문에 있습니다. 실시간 표본 공백의 움직임, 외부 사용자 평가, 화면 낭독기 발화는 검증하지 못했습니다. [실행 기록](../../docs/VALIDATION.md)
