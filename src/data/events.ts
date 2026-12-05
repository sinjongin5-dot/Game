/**
 * 지도 이벤트. 선택지 → 결과(Outcome) 목록. 확률 분기는 런 시드로 결정된다.
 * 결과 적용은 run/runState.ts 의 applyOutcomes 가 맡는다.
 */

export type Outcome =
  | { o: 'gold'; n: number }
  /** 양수면 회복, 음수면 LP 손실 (이벤트로는 LP 1 미만으로 떨어지지 않는다) */
  | { o: 'lp'; n: number }
  /** 최대 LP의 비율만큼 회복 */
  | { o: 'healPct'; pct: number }
  | { o: 'maxLp'; n: number }
  | { o: 'blanks'; n: number }
  | { o: 'shards'; n: number }
  | { o: 'relic'; rarity?: 'common' | 'uncommon' | 'rare' }
  | { o: 'card'; id: string }
  | { o: 'curse'; id: string }
  /** 덱에서 카드를 골라 제거 */
  | { o: 'remove'; n: number }
  /** 덱에서 카드를 골라 복제 */
  | { o: 'duplicate' }
  /** 카드 보상 화면 (선택지 수, 등급) */
  | { o: 'cardReward'; tier: 'normal' | 'elite' | 'boss' }
  /** 듀얼 돌입. 이기면 해당 등급의 보상 */
  | { o: 'fight'; tier: 'normal' | 'elite' };

export interface EventBranch {
  /** 확률 가중치 */
  w: number;
  text: string;
  outcomes: Outcome[];
}

export interface EventChoice {
  label: string;
  /** 결과 미리보기 (플레이어에게 보이는 힌트) */
  hint: string;
  require?: { gold?: number; lpAbove?: number; blanks?: number; shards?: number; deckMin?: number };
  /** 하나뿐이면 확정 결과, 여럿이면 가중치 추첨 */
  branches: EventBranch[];
}

export interface EventDef {
  id: string;
  title: string;
  glyph: string;
  color: number;
  /** 등장 가능한 막 */
  acts: number[];
  text: string;
  choices: EventChoice[];
}

const LEAVE: EventChoice = { label: '떠난다', hint: '아무 일도 일어나지 않는다.', branches: [{ w: 1, text: '미련 없이 발길을 돌렸다.', outcomes: [] }] };

export const EVENTS: EventDef[] = [
  {
    id: 'vending',
    title: '버려진 카드 자판기',
    glyph: '販',
    color: 0xffc94a,
    acts: [1, 2, 3],
    text: '골목 끝에서 깜박이는 카드 자판기. 화면에는 「한 팩 30G」라는 글자가 겨우 보인다. 옆면은 누군가 걷어찬 자국투성이다.',
    choices: [
      {
        label: '30골드를 넣는다',
        hint: '골드 -30 · 카드 보상',
        require: { gold: 30 },
        branches: [{ w: 1, text: '덜컹, 하고 봉인된 팩이 떨어졌다.', outcomes: [{ o: 'gold', n: -30 }, { o: 'cardReward', tier: 'normal' }] }],
      },
      {
        label: '옆면을 걷어찬다',
        hint: '골드를 얻거나, 다친다',
        branches: [
          { w: 1, text: '동전 반환구에서 골드가 쏟아졌다!', outcomes: [{ o: 'gold', n: 45 }] },
          { w: 1, text: '자판기가 스파크를 튀기며 반격했다. 손이 저리다.', outcomes: [{ o: 'lp', n: -350 }] },
        ],
      },
      LEAVE,
    ],
  },
  {
    id: 'ink_spring',
    title: '잉크 샘',
    glyph: '泉',
    color: 0x7fe9ff,
    acts: [1, 2, 3],
    text: '폐공장 바닥에서 검푸른 잉크가 끝없이 솟아오른다. 각인사들 사이에서는 이 잉크를 마시면 몸에 문양이 새겨진다는 소문이 돈다.',
    choices: [
      {
        label: '잉크를 마신다',
        hint: '최대 LP +400 · 덱에 「잉크 얼룩」',
        branches: [{ w: 1, text: '목구멍이 타는 듯하더니 팔에 빛나는 문양이 떠올랐다. 하지만 카드 한 장이 잉크로 얼룩졌다.', outcomes: [{ o: 'maxLp', n: 400 }, { o: 'curse', id: 'cur_ink_blot' }] }],
      },
      {
        label: '병에 담는다',
        hint: '각인 파편 +2',
        branches: [{ w: 1, text: '굳은 잉크 덩어리를 깨뜨리자 쓸 만한 파편이 나왔다.', outcomes: [{ o: 'shards', n: 2 }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'old_workshop',
    title: '낡은 각인사의 공방',
    glyph: '工',
    color: 0x3ff0ff,
    acts: [1, 2, 3],
    text: '먼지 쌓인 작업대 위에 손때 묻은 도구와 봉인된 카드 상자가 놓여 있다. 상자에는 날카로운 보안 바늘이 달려 있다.',
    choices: [
      {
        label: '상자를 억지로 연다',
        hint: 'LP -400 · 백지 카드 +1',
        require: { lpAbove: 400 },
        branches: [{ w: 1, text: '바늘에 찔렸지만 상자 안에는 깨끗한 백지 카드가 들어 있었다.', outcomes: [{ o: 'lp', n: -400 }, { o: 'blanks', n: 1 }] }],
      },
      {
        label: '도구를 챙긴다',
        hint: '각인 파편 +1 · 골드 +25',
        branches: [{ w: 1, text: '쓸 만한 정과 줄을 챙겼다. 나머지는 고물상에 넘기면 되겠다.', outcomes: [{ o: 'shards', n: 1 }, { o: 'gold', n: 25 }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'gambler',
    title: '길거리 도박사',
    glyph: '賭',
    color: 0xff9a3d,
    acts: [1, 2, 3],
    text: '「카드 세 장 중 에이스를 찾으면 두 배! 간단하지?」 선글라스를 낀 사내가 손을 비비며 웃는다.',
    choices: [
      {
        label: '50골드를 건다',
        hint: '골드 +50 또는 -50',
        require: { gold: 50 },
        branches: [
          { w: 45, text: '에이스! 사내는 이를 갈며 골드를 내밀었다.', outcomes: [{ o: 'gold', n: 50 }] },
          { w: 55, text: '빈 카드였다. 사내의 손놀림이 너무 빨랐다.', outcomes: [{ o: 'gold', n: -50 }] },
        ],
      },
      {
        label: '속임수를 폭로한다',
        hint: '듀얼 (일반)',
        branches: [{ w: 1, text: '「감히 날 사기꾼 취급해?」 사내가 듀얼 디스크를 펼쳤다.', outcomes: [{ o: 'fight', tier: 'normal' }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'incinerator',
    title: '카드 소각장',
    glyph: '燒',
    color: 0xff5a3d,
    acts: [1, 2, 3],
    text: '쓸모없어진 카드가 끝없이 불길 속으로 떨어진다. 관리인은 아무 말 없이 화구를 가리킨다.',
    choices: [
      {
        label: '카드 1장을 태운다',
        hint: '덱에서 카드 1장 제거',
        require: { deckMin: 6 },
        branches: [{ w: 1, text: '불꽃이 카드를 삼켰다. 덱이 한결 가벼워졌다.', outcomes: [{ o: 'remove', n: 1 }] }],
      },
      {
        label: '카드 2장을 태운다',
        hint: 'LP -300 · 덱에서 카드 2장 제거',
        require: { deckMin: 7, lpAbove: 300 },
        branches: [{ w: 1, text: '열기에 손을 데었지만, 두 장을 불길에 던져 넣었다.', outcomes: [{ o: 'lp', n: -300 }, { o: 'remove', n: 2 }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'replicator',
    title: '불법 복제기',
    glyph: '複',
    color: 0xb388ff,
    acts: [1, 2, 3],
    text: '「정품 인증? 그런 건 없어.」 지하 상가 구석에서 낡은 카드 복제기가 웅웅거린다. 사용료는 40골드.',
    choices: [
      {
        label: '카드를 복제한다',
        hint: '골드 -40 · 덱의 카드 1장 복제',
        require: { gold: 40 },
        branches: [{ w: 1, text: '복제기가 뜨겁게 달아오르더니, 똑같은 카드 한 장을 뱉어 냈다.', outcomes: [{ o: 'gold', n: -40 }, { o: 'duplicate' }] }],
      },
      {
        label: '부품을 뜯어 간다',
        hint: '각인 파편 +1 · 덱에 「노이즈」',
        branches: [{ w: 1, text: '회로 기판에서 파편을 긁어냈다. 대신 정전기 섞인 잡음 카드가 덱에 섞였다.', outcomes: [{ o: 'shards', n: 1 }, { o: 'curse', id: 'sts_noise' }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'fallen_duelist',
    title: '쓰러진 듀얼리스트',
    glyph: '倒',
    color: 0x9fb4d8,
    acts: [1, 2, 3],
    text: '골목에 쓰러진 듀얼리스트. 흩어진 카드 사이로 희미한 숨소리가 들린다.',
    choices: [
      {
        label: '덱을 뒤진다',
        hint: '카드 보상 (엘리트) · 덱에 「잉크 얼룩」',
        branches: [{ w: 1, text: '좋은 카드가 몇 장 있었다. 양심 한구석이 잉크처럼 얼룩진다.', outcomes: [{ o: 'cardReward', tier: 'elite' }, { o: 'curse', id: 'cur_ink_blot' }] }],
      },
      {
        label: '응급처치를 한다',
        hint: '골드 -25 · 무엇인가 얻을지도',
        require: { gold: 25 },
        branches: [
          { w: 60, text: '정신을 차린 듀얼리스트가 감사의 표시로 유물을 건넸다.', outcomes: [{ o: 'gold', n: -25 }, { o: 'relic', rarity: 'common' }] },
          { w: 40, text: '그는 고맙다는 말만 남기고 비틀거리며 사라졌다. 마음은 따뜻하다.', outcomes: [{ o: 'gold', n: -25 }, { o: 'healPct', pct: 0.15 }] },
        ],
      },
      LEAVE,
    ],
  },
  {
    id: 'neon_shrine',
    title: '네온 사당',
    glyph: '祠',
    color: 0xff3da5,
    acts: [1, 2, 3],
    text: '고층 빌딩 사이에 끼인 작은 사당. 네온 등불 아래 헌금함이 놓여 있다. 「소원을 들어 드립니다」',
    choices: [
      {
        label: '기도한다',
        hint: '최대 LP의 25% 회복',
        branches: [{ w: 1, text: '따뜻한 빛이 몸을 감쌌다. 피로가 씻겨 나간다.', outcomes: [{ o: 'healPct', pct: 0.25 }] }],
      },
      {
        label: '75골드를 헌금한다',
        hint: '골드 -75 · 유물',
        require: { gold: 75 },
        branches: [{ w: 1, text: '헌금함이 빛나더니 제단 위에 무언가가 나타났다.', outcomes: [{ o: 'gold', n: -75 }, { o: 'relic' }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'server_room',
    title: '벼락 맞은 서버실',
    glyph: '雷',
    color: 0x7d8cff,
    acts: [1, 2, 3],
    text: '천장이 뚫린 서버실. 낙뢰에 녹아내린 랙 사이로 아직 전류가 흐르는 카드 데이터가 반짝인다.',
    choices: [
      {
        label: '빛나는 데이터를 잡는다',
        hint: '백지 카드를 얻거나, 감전된다',
        branches: [
          { w: 1, text: '데이터가 손안에서 굳어 하얀 백지 카드가 되었다!', outcomes: [{ o: 'blanks', n: 1 }] },
          { w: 1, text: '온몸에 전류가 흘렀다.', outcomes: [{ o: 'lp', n: -500 }] },
        ],
      },
      {
        label: '식은 부품을 회수한다',
        hint: '각인 파편 +1',
        branches: [{ w: 1, text: '안전한 곳의 부품만 챙겼다.', outcomes: [{ o: 'shards', n: 1 }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'challenge',
    title: '도전장',
    glyph: '挑',
    color: 0xff5a7a,
    acts: [1, 2, 3],
    text: '벽에 칼로 꽂힌 도전장. 「이 길을 지나려는 각인사여, 실력을 증명하라.」 그림자 속에서 누군가 기다리고 있다.',
    choices: [
      {
        label: '도전을 받아들인다',
        hint: '엘리트 듀얼 · 승리 시 유물',
        branches: [{ w: 1, text: '그림자에서 가면을 쓴 듀얼리스트가 걸어 나왔다.', outcomes: [{ o: 'fight', tier: 'elite' }] }],
      },
      {
        label: '도전장을 찢는다',
        hint: '골드 +15',
        branches: [{ w: 1, text: '도전장 뒷면에 골드 몇 닢이 테이프로 붙어 있었다.', outcomes: [{ o: 'gold', n: 15 }] }],
      },
    ],
  },
  {
    id: 'blank_echo',
    title: '백지의 메아리',
    glyph: '白',
    color: 0xe8f4ff,
    acts: [1, 2, 3],
    text: '새하얀 방. 벽도 바닥도 모두 거대한 백지 카드로 되어 있다. 무엇이든 새길 수 있을 것 같은 감각이 손끝을 간지럽힌다.',
    choices: [
      {
        label: '벽을 뜯어낸다',
        hint: '최대 LP -300 · 백지 카드 +2',
        branches: [{ w: 1, text: '벽이 찢어질 때마다 몸에서 무언가가 빠져나갔다. 손에는 백지 두 장이 남았다.', outcomes: [{ o: 'maxLp', n: -300 }, { o: 'blanks', n: 2 }] }],
      },
      {
        label: '바닥의 문양을 베낀다',
        hint: '각인 파편 +3 · LP -200',
        require: { lpAbove: 200 },
        branches: [{ w: 1, text: '눈이 아플 때까지 문양을 베꼈다. 손에 파편 세 조각이 쥐어져 있었다.', outcomes: [{ o: 'lp', n: -200 }, { o: 'shards', n: 3 }] }],
      },
      LEAVE,
    ],
  },
  {
    id: 'lost_wallet',
    title: '떨어진 지갑',
    glyph: '財',
    color: 0xffe08a,
    acts: [1, 2, 3],
    text: '두툼한 지갑이 길바닥에 떨어져 있다. 안에는 골드와 함께 낯선 듀얼리스트의 카드 한 장이 꽂혀 있다.',
    choices: [
      {
        label: '챙긴다',
        hint: '골드 +70 · 덱에 「노이즈」',
        branches: [{ w: 1, text: '골드를 챙기자 카드에서 기분 나쁜 잡음이 흘러나왔다.', outcomes: [{ o: 'gold', n: 70 }, { o: 'curse', id: 'sts_noise' }] }],
      },
      {
        label: '주인을 찾아 준다',
        hint: '무언가 돌아올지도',
        branches: [
          { w: 50, text: '주인은 크게 기뻐하며 사례금을 건넸다.', outcomes: [{ o: 'gold', n: 35 }] },
          { w: 30, text: '주인은 각인사였다. 답례로 각인 파편을 나눠 주었다.', outcomes: [{ o: 'shards', n: 2 }] },
          { w: 20, text: '아무리 기다려도 주인은 나타나지 않았다. 지갑은 경찰에 맡겼다.', outcomes: [] },
        ],
      },
      LEAVE,
    ],
  },
];

const BY_ID = new Map(EVENTS.map((e) => [e.id, e]));

export function getEvent(id: string): EventDef {
  const e = BY_ID.get(id);
  if (!e) throw new Error(`알 수 없는 이벤트: ${id}`);
  return e;
}
