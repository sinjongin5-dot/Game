# 1518 춤 전염병 — 30초 쇼츠

1518년 스트라스부르에서 실제로 일어난 "춤 전염병"을 다룬 세로형(1080×1920, 30fps) 30초 영상.
그림·자막·음악 모두 코드로 생성한다 (외부 이미지/음원 없음).

- `dancing-plague-1518.mp4` — 완성본 (바로 업로드 가능)
- `index.html` — 캔버스 2D 애니메이션 원본. 브라우저에서 열고 화면을 누르면 소리와 함께 재생
- `audio.m4a` — 합성한 배경음악
- `tools/make_audio.py` — 음악/효과음 합성 (numpy)
- `tools/render.mjs` — Playwright로 프레임 캡처
- `tools/build-fonts.mjs` — 폰트 복사 (Black Han Sans, Noto Sans KR / OFL 라이선스)

## 구성

| 시간 | 장면 |
|---|---|
| 0–3초 | 훅: "1518년 여름, 춤추다 죽었다" |
| 3–7초 | 스트라스부르, 트로페아 부인이 길에서 춤추기 시작 |
| 7–11초 | 엿새 동안 멈추지 않음 |
| 11–15초 | 일주일 뒤 34명 → 한 달 뒤 400명 |
| 15–20초 | 의사들의 진단 "뜨거운 피", 처방은 "더 춤춰라" — 무대와 악사 |
| 20–25초 | 쓰러지는 사람들, "하루 최대 15명" 기록 |
| 25–30초 | 9월에 갑자기 멈춤, 원인은 500년째 미스터리 |

## 다시 만들기

```bash
python3 tools/make_audio.py /tmp/audio.wav
node tools/render.mjs frames /tmp/frames
ffmpeg -framerate 30 -i /tmp/frames/f%04d.png -i /tmp/audio.wav \
  -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k \
  -movflags +faststart -shortest dancing-plague-1518.mp4
```

## 사실 관계 메모

- 발생지는 당시 신성로마제국의 자유도시 스트라스부르(지금의 프랑스).
- 34명·400명은 널리 인용되는 수치이고, "하루 최대 15명 사망"은 일부 후대 기록에만 나오며
  당대 사료로는 사망자 수가 확인되지 않는다. 그래서 자막도 "기록까지"로 표현했다.
- 원인은 맥각(호밀 곰팡이) 중독설, 집단 심인성 질환설 등이 있으나 확정된 것은 없다.
