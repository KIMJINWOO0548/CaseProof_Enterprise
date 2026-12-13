# CaseProof · 서류 제출 기한 검토

[가로 영상](../../docs/demo/wide.mp4) · [세로 영상](../../docs/demo/compact.mp4) · [가로 정지 화면](../../docs/demo/wide.png) · [세로 정지 화면](../../docs/demo/compact.png)

저장소를 내려받았다면 [미리보기](../../docs/demo/index.html)를 브라우저에서 여세요. 별도 서버나 토큰 없이 재생과 일시 정지가 가능합니다. GitHub에서는 [README](../../README.md)의 GIF 또는 위의 영상 파일을 이용하세요.

## 장면과 실제 기능

[Stageshow](https://github.com/benjitaylor/skills)의 `table-edit` 예제에서 숫자를 선택하고 덮어쓰는 동작을 가져왔습니다. [장면](Review.tsx)과 [스타일](review.css)은 CaseProof의 접힌 문서, 청록색 강조, 조항 대조와 검토 단계에 맞췄습니다. 세로 화면에서는 조항을 입력란 위로 옮깁니다.

| 재생 위치 | 화면에서 확인할 내용 |
| --- | --- |
| 0초 | 입력한 10일과 [합성 규칙](../../datasets/packs/fictional_harbor.json) `harbor-base`의 12일이 달라 평가에 실패합니다. |
| 3초 | 요청자가 답변 일수를 12일로 고칩니다. 이 시점에는 아직 제출할 수 없습니다. |
| 6초 | **전체 사례 평가**를 실행합니다. |
| 7초 | 평가를 통과해 **현업 검토 제출**을 선택할 수 있습니다. |
| 10초 | 요청이 **현업 검토 대기**로 이동합니다. 이후 검토와 승인은 영상에 포함하지 않았습니다. |

H-1의 문장과 항만 약관이라는 제목은 숫자로 된 합성 규칙을 설명하는 시연용 문구입니다. 실제 약관을 인용하지 않았습니다. 이 영상은 [실제 웹 화면](../../docs/images/web-review.jpg)의 평가 입력, 근거, 제출 동작을 한 장면으로 요약합니다. 시연은 서버를 호출하지 않으며 승인 기록을 생성하지 않습니다.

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
```

`preview`는 임시 폴더에 실제 Stageshow 장면을 만듭니다. `film`은 너비별로 14초 동안 24fps로 336장을 캡처하고 다섯 장면의 순서와 주요 요소의 잘림을 검사합니다. 결과를 검토한 후 `production`의 `wide`와 `compact` 파일 중 PNG, MP4, GIF만 `docs/demo/`에 복사합니다. 팔레트 파일과 중간 프레임은 제외합니다.

## 리허설 기록

- 1280px와 390px에서 일반 재생과 동작 줄이기용 마지막 장면을 확인했습니다. 첫 시안의 조항 여백과 숫자 입력 폭을 수정하고, 버튼의 아이콘과 문구가 바뀌어도 자리 이동이 줄어들도록 조정했습니다.
- 두 크기 모두 필수 배치 검사 결과는 `rehearsal passed`입니다. 버튼 문구의 시작 위치를 고정해 좌우 여백 경고를 해소했습니다. 실시간 녹화 중 샘플 간격이 길어진 구간이 있어 전체 모션 판정은 `inconclusive`이고 종료 코드는 2였습니다. 글자가 바뀔 때 위치가 움직인다는 권고가 남았습니다.
- 별도 시각 검토에서 조항의 숫자와 제출 단계가 잘 보이는지 확인하고 마지막 안내에 수정 전후 값을 명시했습니다. 실제 사용자 평가, 운영 승인, 화면 낭독기 발화 검사는 포함하지 않았습니다.
