# 잿불 심연 (Emberdeep)

**2D 사이드뷰 샌드박스 × 소울라이크 멀티플레이 게임.**
블록을 캐고 쌓아 거점을 짓고, 스태미나를 관리하며 예고 동작을 읽고 구르고 패리해서 싸운다.
죽으면 잔불(경험치/화폐)을 떨어뜨리고, 다시 죽기 전에 되찾아야 한다.

- 설치할 패키지 없음 — Node.js 18 이상만 있으면 된다 (WebSocket 도 직접 구현)
- 이미지 파일 없음 — 블록·캐릭터·적·아이콘을 전부 코드로 그린다
- 서버와 브라우저가 같은 코드(`shared/`)로 같은 월드를 만든다 → 서버는 바뀐 블록만 전송

## 실행

```bash
node server.js
```

- 이 컴퓨터: http://localhost:3000
- 같은 와이파이의 친구: 서버 창에 표시되는 `http://내부IP:3000`
- Windows 는 `start-server.bat`, macOS 는 `start-server.command` 를 더블클릭해도 된다

환경 변수:

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PORT` | 3000 | 포트 |
| `SEED` | 무작위 | 새 월드를 만들 때의 시드 (이미 `data/world.json` 이 있으면 무시) |
| `PVP` | 0 | `1` 이면 플레이어끼리 공격 가능 |
| `DATA_DIR` | `./data` | 월드/플레이어 저장 위치 |

월드는 30초마다, 그리고 서버를 Ctrl+C 로 끌 때 `data/` 에 저장된다. 처음부터 다시 하려면 `data/` 폴더를 지우면 된다.

## 인터넷 공개 (Render)

1. https://render.com → New → Web Service → 이 저장소 연결
2. Root Directory: `emberdeep`, Build: `npm install`, Start: `npm start`, Health Check: `/status`
   (또는 `emberdeep/render.yaml` 을 Blueprint 로 사용)
3. 배포된 `https://….onrender.com` 주소를 친구에게 공유

> 무료 인스턴스는 디스크가 유지되지 않아 재시작하면 월드가 초기화된다. 월드를 유지하려면 유료 디스크를 붙이고 `DATA_DIR` 을 그 경로로 지정할 것.

## 조작

| 키 | 동작 |
| --- | --- |
| `A` `D` / `Space` / `W` `S` | 이동 / 점프 / 사다리 |
| `Shift` | 구르기 (무적 시간) · 누르고 있으면 달리기 |
| 좌클릭 / 우클릭 | 무기를 들었을 때: 약공격 / 강공격 |
| 좌클릭 유지 / 우클릭 | 무기가 아닐 때: 채굴 / 블록 설치·아이템 사용 |
| `Q` | 패리 — 성공하면 적이 무너지고 다음 약공격이 치명타 |
| `R` | 잔불 병(회복) |
| `F` | 제단에서 쉬기 (회복, 부활 지점, 레벨업) |
| `1`~`9`, 휠 | 핫바 |
| `E` | 가방·제작 |
| `Enter` / `Tab` / `H` | 채팅 / 플레이어 목록 / 도움말 |

## 게임 흐름

1. 시작 제단 주변에서 나무를 맨손으로 캐서 판자 → 작업대 → 나무 곡괭이
2. 돌 곡괭이로 철광석, 화로에서 철 주괴 → 철 직검·대도끼·단검, 철 곡괭이
3. 깊은 곳(지하 약 50m 아래)에서 잔불 광맥 → 잔불 결정 → **나만의 제단** 제작 가능
4. 밤에는 지상에도 망자가 나온다. 지하로 갈수록 적이 강해지고 잔불도 많이 준다
5. 동쪽의 돌기둥 사이 **고대 통로**를 따라 내려가면 **심연의 파수꾼**이 잠든 방이 있다
   - 통로 끝에 제단이 있다. 2페이즈(체력 50%)부터 공격이 빨라지고 화염 폭발이 추가된다
   - 보스 체력은 방 안의 인원수에 비례. 처치하면 참여자 전원이 `파수꾼의 심장`(잔불 병 +1) 획득

전투 규칙:

- 공격·구르기·패리·달리기 모두 스태미나를 쓴다
- 적의 모든 공격에는 예고가 있다: **흰 빛 = 패리 가능**, **붉은 빛 = 패리 불가**(구르기로 회피)
- 예고 동작 중인 적을 때리면 추가 피해, 강공격은 강인도를 깎아 적을 경직시킨다
- 적을 함께 때린 사람은 모두 잔불을 받는다

## 구조

```
emberdeep/
├─ server.js            HTTP(정적 파일) + WebSocket + 게임 루프 + 콘솔 명령
├─ server/
│  ├─ ws.js             최소 WebSocket 구현
│  ├─ game.js           서버 권한 로직 (월드, 인벤토리, 체력, 적, 스폰, 저장)
│  ├─ ai.js             적 행동 (근접/원거리/비행/점프/보스)
│  └─ storage.js        JSON 저장
├─ shared/              ← 서버와 브라우저가 똑같이 사용
│  ├─ core.js           상수, 결정적 노이즈, 레지스트리, 전투/인벤토리 공식
│  ├─ content.js        ★ 블록·아이템·레시피·적·스폰 규칙 (데이터)
│  ├─ world.js          청크 월드, 지형/동굴/광석/나무/구조물 생성
│  └─ physics.js        타일 충돌
├─ public/
│  ├─ index.html, style.css
│  └─ js/
│     ├─ textures.js     절차적 텍스처 (변형 4종, 노출 면 자동 음영·둥근 모서리, 입체 블록 아이콘)
│     ├─ sprites.js      캐릭터/적 (관절 애니메이션, 망토, 외곽선, 피격 섬광, 베기 궤적)
│     ├─ render.js       하늘·원경·타일·조명·발광·색보정
│     ├─ fx.js           파티클(블룸), 데미지 숫자, 환경 입자, 충격파
│     ├─ hud.js          체력/스태미나, 잔불 병, 핫바, 미니맵(탐험한 곳만), 획득 알림, 보스 바
│     ├─ ui.js           타이틀, 가방(드래그·툴팁·제작 분류), 제단, 채팅
│     └─ input.js net.js local.js(내 캐릭터) main.js(보간/루프)
└─ tools/
   ├─ smoke.js          서버 로직 자동 점검 (npm run check)
   └─ preview.js        월드 생성 ASCII 미리보기
```

### 권한 분담 (멀티플레이 설계)

- **서버**: 블록 변경, 인벤토리, 체력·잔불, 적 AI, 데미지 수치, 사망·부활 판정
- **클라이언트**: 자기 캐릭터 이동, 스태미나, 공격 타이밍과 명중 판정
- 명중은 *공격자 화면*, 피격은 *맞는 사람 화면* 기준으로 판정하고 서버가 거리·중복·시간을 검증한다.
  그래서 지연이 있어도 "분명 굴렀는데 맞았다"가 생기지 않는다.
- 엔티티는 플레이어 주변(가로 70칸, 세로 45칸)만 전송하고, 지형은 시드로 각자 생성한 뒤 바뀐 블록만 받는다.

## 확장하기

모든 콘텐츠는 `shared/content.js` 의 데이터다. 서버를 재시작하면 서버와 클라이언트에 동시에 반영된다.

**새 블록** (반드시 맨 뒤에 추가 — 블록은 숫자 id 로 저장된다):

```js
defineBlock('obsidian', { label: '흑요석', hardness: 6, tool: 'pick', tier: 3, color: '#1c1428', tex: 'stone' });
```

**새 무기 + 레시피**:

```js
defineItem('ember_blade', {
  label: '잔불 검', icon: { shape: 'sword', c: '#ff9a4a' },
  weapon: { reach: 34, height: 24, crit: 3,
    light: { dmg: 30, sta: 16, windup: 0.15, active: 0.1, recovery: 0.24, lunge: 100, poise: 16 },
    heavy: { dmg: 60, sta: 30, windup: 0.45, active: 0.12, recovery: 0.4, lunge: 160, poise: 36 } },
});
defineRecipe({ out: 'ember_blade', in: { iron_ingot: 2, ember_crystal: 3 }, at: 'furnace' });
```

**새 적** (공격은 예고 → 판정 → 빈틈 구조. `ai` 는 `server/ai.js`, `look` 은 `public/js/render.js` 의 그리기):

```js
defineEnemy('grave_brute', {
  label: '무덤 거한', hp: 300, w: 18, h: 36, speed: 60, sight: 14, embers: 400, poise: 90, ai: 'melee', look: 'knight',
  attacks: [{ name: 'overhead', range: 40, windup: 1.2, active: 0.15, recovery: 1.0, dmg: 60, box: { x: -4, y: -6, w: 48, h: 44 }, parry: false }],
});
defineSpawn({ type: 'grave_brute', minDepth: 60, weight: 1 });
```

- 새 텍스처 스타일: `public/js/textures.js` 의 `STYLES`, 새 아이콘: `ICONS`
- 새 AI: `server/ai.js` 의 `AI` 객체에 함수 추가
- 새 적 외형: `public/js/render.js` 의 `drawEnemy` 에 분기 추가 (없으면 기본 인간형으로 그려짐)
- 새 메시지: 서버는 `Game` 에 `on_<타입>(player, msg)` 메서드만 추가하면 자동으로 연결된다

## 서버 콘솔 명령

```
help | players | say <메시지> | save | items | enemies
give <이름> <아이템id> [개수] | embers <이름> <양> | time <0~1>
tp <이름> <타일x> [타일y] | tp <이름> boss | spawn <적id> <이름>
```

## 점검

```bash
npm run check
```

`tools/smoke.js` 가 가짜 접속 2개로 채굴·설치·제작·전투·패리·사망·잔불 회수·보스·저장을 자동으로 확인한다.
