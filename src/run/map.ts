/**
 * 막(act) 지도 생성: 15층 갈림길 + 보스. 같은 시드·막이면 같은 지도.
 * 규칙 (슬레이 더 스파이어식):
 *  - 6갈래 경로를 아래에서 위로 그린다. 한 칸씩 좌/중/우로만 움직이고, 경로끼리 교차하지 않는다.
 *  - 1층은 전부 일반 듀얼, 9층은 보물, 15층은 휴식처, 마지막은 보스.
 *  - 엘리트·휴식처는 6층부터. 같은 특수 노드가 연달아 이어지지 않는다.
 *  - 지도마다 각인소 2곳 이상, 카드샵 1곳 이상, 라이벌 난입 1곳.
 */
import { Rng } from '../core/rng';

export type NodeType = 'battle' | 'elite' | 'event' | 'shop' | 'rest' | 'workshop' | 'treasure' | 'rival' | 'boss';

export interface MapNode {
  row: number;
  col: number;
  type: NodeType;
  /** 다음 층에서 갈 수 있는 노드의 열 */
  next: number[];
  /** 렌더링용 미세 흔들림 (-0.5 ~ 0.5) */
  jx: number;
  jy: number;
}

export interface ActMap {
  act: number;
  /** rows[row] = 그 층의 노드들 (열 순서) */
  rows: MapNode[][];
}

export const ACT_NAMES: Record<number, string> = { 1: '네온 하층가', 2: '공중 회랑', 3: '백지의 탑' };

export const MAP_ROWS = 15;
export const MAP_COLS = 7;
export const BOSS_ROW = MAP_ROWS;
const PATHS = 6;

export const NODE_INFO: Record<NodeType, { name: string; glyph: string; color: number; desc: string }> = {
  battle: { name: '일반 듀얼', glyph: '鬪', color: 0x9fb4d8, desc: '층을 지키는 듀얼리스트와 겨룬다. 카드·골드·각인 파편을 얻는다.' },
  elite: { name: '엘리트 듀얼', glyph: '鬼', color: 0xff5a7a, desc: '강적. 이기면 유물과 백지 카드를 얻는다.' },
  event: { name: '이벤트', glyph: '?', color: 0x7fe9ff, desc: '무슨 일이 일어날지 모른다.' },
  shop: { name: '카드샵', glyph: '店', color: 0xffc94a, desc: '골드로 카드·유물·백지 카드를 사고, 카드를 처분한다.' },
  rest: { name: '휴식처', glyph: '憩', color: 0x4dffa0, desc: 'LP를 회복하거나, 파편을 다듬거나, 덱을 정리한다.' },
  workshop: { name: '각인소', glyph: '刻', color: 0x3ff0ff, desc: '백지 카드에 능력을 새기고, 각인 카드를 고친다.' },
  treasure: { name: '보물', glyph: '寶', color: 0xffe08a, desc: '잠긴 상자. 유물이 들어 있다.' },
  rival: { name: '라이벌 난입', glyph: '敵', color: 0x7dffcf, desc: '라이벌 각인사가 길을 막는다. 위험하지만 보상이 크다.' },
  boss: { name: '보스', glyph: '王', color: 0xff3da5, desc: '이 구역의 주인.' },
};

export function nodeAt(map: ActMap, row: number, col: number): MapNode | undefined {
  return map.rows[row]?.find((n) => n.col === col);
}

/** row 층의 col 노드에서 갈 수 있는 다음 노드들 */
export function nextNodes(map: ActMap, row: number, col: number): MapNode[] {
  const n = nodeAt(map, row, col);
  if (!n) return [];
  return n.next.map((c) => nodeAt(map, row + 1, c)).filter((x): x is MapNode => !!x);
}

export function generateActMap(seed: string, act: number): ActMap {
  const rng = new Rng(`${seed}|map|${act}`);
  // 1) 경로 그리기: edges[row] = Set("from>to")
  const edges: Set<string>[] = Array.from({ length: MAP_ROWS }, () => new Set<string>());
  const used: Set<number>[] = Array.from({ length: MAP_ROWS }, () => new Set<number>());
  const starts: number[] = [];
  for (let p = 0; p < PATHS; p++) {
    let col = rng.int(0, MAP_COLS - 1);
    // 처음 두 경로는 서로 다른 출발점
    if (p === 1) while (col === starts[0]) col = rng.int(0, MAP_COLS - 1);
    starts.push(col);
    used[0].add(col);
    for (let row = 0; row < MAP_ROWS - 1; row++) {
      const options = [-1, 0, 1].map((d) => col + d).filter((c) => c >= 0 && c < MAP_COLS);
      let to = rng.pick(options);
      // 교차 방지: (row, to) → (row+1, col) 간선이 이미 있으면 교차한다
      for (let guard = 0; guard < 4 && to !== col && edges[row].has(`${to}>${col}`); guard++) to = rng.pick(options);
      if (to !== col && edges[row].has(`${to}>${col}`)) to = col;
      edges[row].add(`${col}>${to}`);
      used[row + 1].add(to);
      col = to;
    }
  }
  // 2) 노드 만들기
  const rows: MapNode[][] = [];
  for (let row = 0; row < MAP_ROWS; row++) {
    const cols = [...used[row]].sort((a, b) => a - b);
    rows.push(
      cols.map((c) => ({
        row,
        col: c,
        type: 'battle' as NodeType,
        next: row < MAP_ROWS - 1 ? [...edges[row]].filter((e) => Number(e.split('>')[0]) === c).map((e) => Number(e.split('>')[1])).sort((a, b) => a - b) : [3],
        jx: rng.next() - 0.5,
        jy: rng.next() - 0.5,
      })),
    );
  }
  for (const r of rows) for (const n of r) n.next = [...new Set(n.next)];
  rows.push([{ row: BOSS_ROW, col: 3, type: 'boss', next: [], jx: 0, jy: 0 }]);
  // 3) 노드 종류
  const parents = (n: MapNode) => (n.row === 0 ? [] : rows[n.row - 1].filter((p) => p.next.includes(n.col)));
  const fixed = (row: number): NodeType | null => (row === 0 ? 'battle' : row === 8 ? 'treasure' : row === MAP_ROWS - 1 ? 'rest' : null);
  const special = new Set<NodeType>(['elite', 'rest', 'shop', 'workshop']);
  for (let row = 0; row < MAP_ROWS; row++) {
    for (const n of rows[row]) {
      const f = fixed(row);
      if (f) {
        n.type = f;
        continue;
      }
      const weights: [NodeType, number][] = [
        ['battle', 45],
        ['event', 22],
        ['elite', row >= 5 ? 9 : 0],
        ['rest', row >= 5 && row !== MAP_ROWS - 2 ? 11 : 0],
        ['shop', row >= 2 ? 6 : 0],
        ['workshop', row >= 2 ? 8 : 0],
      ];
      const ps = parents(n);
      let pick: NodeType = 'battle';
      for (let guard = 0; guard < 12; guard++) {
        pick = rng.weighted(weights.filter((w) => w[1] > 0), (w) => w[1])[0];
        // 같은 특수 노드가 연달아 오지 않게, 휴식처 바로 앞 층엔 휴식처를 두지 않는다
        if (special.has(pick) && ps.some((p) => p.type === pick)) continue;
        if (pick === 'rest' && row === MAP_ROWS - 2) continue;
        break;
      }
      n.type = pick;
    }
  }
  // 4) 보장: 각인소 2+, 카드샵 1+, 라이벌 1
  const candidates = (row0: number, row1: number, from: NodeType[]) =>
    rows.slice(row0, row1 + 1).flat().filter((n) => from.includes(n.type) && !fixed(n.row));
  const ensure = (type: NodeType, count: number, row0: number, row1: number) => {
    let have = rows.flat().filter((n) => n.type === type).length;
    let pool = candidates(row0, row1, ['battle', 'event']).filter((n) => !parents(n).some((p) => p.type === type));
    while (have < count && pool.length) {
      const n = rng.pick(pool);
      n.type = type;
      have++;
      pool = pool.filter((x) => x !== n && !(x.row === n.row + 1 && n.next.includes(x.col)) && !(x.row === n.row - 1 && x.next.includes(n.col)));
    }
  };
  ensure('workshop', 2, 2, 12);
  ensure('shop', 1, 3, 12);
  const rivalPool = candidates(5, 11, ['battle']);
  if (rivalPool.length) rng.pick(rivalPool).type = 'rival';
  else {
    const any = candidates(5, 11, ['event', 'battle', 'elite']);
    if (any.length) rng.pick(any).type = 'rival';
  }
  return { act, rows };
}
