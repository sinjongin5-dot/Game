/**
 * 밸런스 시뮬레이터: 자동 플레이어로 헤드리스 전투를 대량으로 돌려
 * 카드별 승률 기여도, 사용률, 사용당 평균 피해량을 집계한다.
 *
 *   npm run sim                         # 기본: 카드당 120판, 일반/엘리트 적 순환
 *   npm run sim -- --games 400          # 카드당 판 수
 *   npm run sim -- --enemy mask_nox     # 특정 적만 상대
 *   npm run sim -- --floor 8            # 층 (적 LP 스케일)
 *   npm run sim -- --csv out.csv        # CSV 저장
 *   npm run sim -- --mode add           # 교체 대신 2장 추가 (덱 희석 효과 포함)
 *
 * 방식: 기준 덱(캐릭터 스타터 덱)으로 기준 승률을 구한 뒤, 같은 시드 세트로
 *   - replace(기본): 스타터의 기본 몬스터 2장을 후보 카드 2장으로 교체
 *   - add: 후보 카드 2장을 추가
 * 한 덱을 돌려 승률 차이(Δ)를 계산한다. 같은 시드를 쓰므로 카드 자체의 영향이 비교적 깨끗하게 드러난다.
 */
import { writeFileSync } from 'node:fs';
import { Battle } from '../src/engine/battle';
import { autoPlayTurnSync } from '../src/sim/autoPlayer';
import { ALL_CARDS, getCardDef } from '../src/data/cards';
import { ENEMIES, getEnemyDef, scaledEnemyLp } from '../src/data/enemies';
import { getCharacter } from '../src/data/characters';
import type { CardDef } from '../src/engine/types';

// ───────────────────────── 인자 ─────────────────────────

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const GAMES = Math.max(10, Number(arg('games') ?? 120));
const FLOOR = Math.max(1, Number(arg('floor') ?? 3));
const ENEMY = arg('enemy');
const CSV = arg('csv');
const CHARACTER = arg('character') ?? 'inscriber';
const MODE: 'replace' | 'add' = arg('mode') === 'add' ? 'add' : 'replace';
const MAX_TURNS = 40;

if (ENEMY && !ENEMIES.some((e) => e.id === ENEMY)) {
  console.error(`알 수 없는 적: ${ENEMY}\n사용 가능: ${ENEMIES.map((e) => e.id).join(', ')}`);
  process.exit(1);
}

const enemyPool = ENEMY ? [getEnemyDef(ENEMY)] : ENEMIES.filter((e) => e.tier !== 'boss');
const ch = getCharacter(CHARACTER);

// ───────────────────────── 전투 실행 ─────────────────────────

interface GameResult {
  win: boolean;
  turns: number;
  lpLeft: number;
  plays: Record<string, number>;
  damage: Record<string, number>;
}

function playGame(seed: string, deck: CardDef[], enemyIdx: number): GameResult {
  const enemy = enemyPool[enemyIdx % enemyPool.length];
  const b = new Battle({
    seed,
    floor: FLOOR,
    enemyId: enemy.id,
    enemyLp: scaledEnemyLp(enemy, FLOOR),
    player: { name: ch.name, lp: ch.lp, maxLp: ch.lp, energy: ch.energy, draw: ch.draw, deck },
  });
  b.runUntilIdle();
  let turns = 0;
  while (!b.isOver() && turns < MAX_TURNS) {
    autoPlayTurnSync(b);
    b.runUntilIdle();
    turns++;
  }
  return {
    win: b.state.winner === 'player',
    turns: b.state.turn,
    lpLeft: b.state.winner === 'player' ? b.state.player.lp : 0,
    plays: b.state.stats.playsByCard,
    damage: b.state.stats.damageByCard,
  };
}

interface Agg {
  games: number;
  wins: number;
  turns: number;
  lpLeft: number;
  plays: Record<string, number>;
  damage: Record<string, number>;
}

function runSet(label: string, deck: CardDef[]): Agg {
  const agg: Agg = { games: 0, wins: 0, turns: 0, lpLeft: 0, plays: {}, damage: {} };
  for (let g = 0; g < GAMES; g++) {
    const r = playGame(`SIM-${g}`, deck, g);
    agg.games++;
    if (r.win) agg.wins++;
    agg.turns += r.turns;
    agg.lpLeft += r.lpLeft;
    for (const [k, v] of Object.entries(r.plays)) agg.plays[k] = (agg.plays[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.damage)) agg.damage[k] = (agg.damage[k] ?? 0) + v;
  }
  void label;
  return agg;
}

// ───────────────────────── 실행 ─────────────────────────

const t0 = Date.now();
const starter = ch.starterDeck.map(getCardDef);
console.log(`BLANK DUEL 밸런스 시뮬레이터`);
// 교체 대상: 스타터에서 가장 많이 들어 있는 카드 (기본 몬스터)
const counts = new Map<string, number>();
for (const id of ch.starterDeck) counts.set(id, (counts.get(id) ?? 0) + 1);
const replaceId = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
console.log(`캐릭터 ${ch.name} · 층 ${FLOOR} · 카드당 ${GAMES}판 · 상대: ${enemyPool.map((e) => e.name).join(', ')}`);
console.log(MODE === 'replace' ? `방식: 「${getCardDef(replaceId).name}」 2장을 후보 카드 2장으로 교체\n` : `방식: 후보 카드 2장 추가\n`);

const base = runSet('baseline', starter);
const baseWin = base.wins / base.games;
console.log(`기준 (스타터 덱 ${starter.length}장): 승률 ${(baseWin * 100).toFixed(1)}%  평균 ${(base.turns / base.games).toFixed(1)}턴  승리 시 잔여 LP ${base.wins ? Math.round(base.lpLeft / base.wins) : 0}\n`);

const candidates = ALL_CARDS.filter(
  (c) => (c.pool === ch.pool || c.pool === 'common') && !c.keywords?.some((k) => k.id === 'unplayable'),
);

interface Row {
  id: string;
  name: string;
  rarity: string;
  winRate: number;
  delta: number;
  usePerGame: number;
  useRate: number;
  dmgPerUse: number;
}

const rows: Row[] = [];
for (const c of candidates) {
  let deck: CardDef[];
  if (MODE === 'add') deck = [...starter, c, c];
  else {
    if (c.id === replaceId) continue;
    let removed = 0;
    deck = starter.filter((d) => (d.id === replaceId && removed < 2 ? (removed++, false) : true));
    deck.push(c, c);
  }
  const agg = runSet(c.id, deck);
  const plays = agg.plays[c.id] ?? 0;
  const dmg = agg.damage[c.id] ?? 0;
  const winRate = agg.wins / agg.games;
  rows.push({
    id: c.id,
    name: c.name,
    rarity: c.rarity,
    winRate,
    delta: winRate - baseWin,
    usePerGame: plays / agg.games,
    // 덱에 2장 → 한 판에 뽑을 수 있는 기회 대비 사용 비율의 근사치 (판당 사용 수 / 2)
    useRate: Math.min(1, plays / agg.games / 2),
    dmgPerUse: plays > 0 ? dmg / plays : 0,
  });
  process.stdout.write('.');
}
process.stdout.write('\n\n');

rows.sort((a, b) => b.delta - a.delta);

const pad = (s: string, n: number) => {
  // 한글은 폭 2로 계산
  let w = 0;
  for (const ch of s) w += /[ㄱ-힝]/.test(ch) ? 2 : 1;
  return s + ' '.repeat(Math.max(0, n - w));
};
console.log(`${pad('카드', 26)}${pad('희귀도', 10)}${pad('승률', 9)}${pad('Δ기준', 9)}${pad('판당 사용', 11)}${pad('사용률', 9)}사용당 피해`);
console.log('─'.repeat(90));
for (const r of rows) {
  const sign = r.delta >= 0 ? '+' : '';
  console.log(
    `${pad(r.name, 26)}${pad(r.rarity, 10)}${pad((r.winRate * 100).toFixed(1) + '%', 9)}${pad(sign + (r.delta * 100).toFixed(1), 9)}${pad(r.usePerGame.toFixed(2), 11)}${pad((r.useRate * 100).toFixed(0) + '%', 9)}${Math.round(r.dmgPerUse)}`,
  );
}

// 경고: 지나치게 강하거나 쓰이지 않는 카드
const strong = rows.filter((r) => r.delta > 0.15);
const unused = rows.filter((r) => r.useRate < 0.15);
console.log('');
if (strong.length) console.log(`⚠ 과도하게 강할 수 있음 (Δ > +15%p): ${strong.map((r) => r.name).join(', ')}`);
if (unused.length) console.log(`⚠ 자동 플레이어가 거의 쓰지 않음 (사용률 < 15%): ${unused.map((r) => r.name).join(', ')}`);
if (!strong.length && !unused.length) console.log('✔ 눈에 띄는 이상치 없음');

// 적별 승률
console.log('\n적별 기준 승률:');
for (let i = 0; i < enemyPool.length; i++) {
  let w = 0;
  let n = 0;
  for (let g = i; g < GAMES; g += enemyPool.length) {
    const r = playGame(`SIM-${g}`, starter, g);
    n++;
    if (r.win) w++;
  }
  console.log(`  ${pad(enemyPool[i].name, 22)} ${n ? ((w / n) * 100).toFixed(1) : '0.0'}%  (${n}판)`);
}

if (CSV) {
  const lines = ['id,name,rarity,win_rate,delta,use_per_game,use_rate,dmg_per_use'];
  for (const r of rows) lines.push([r.id, `"${r.name}"`, r.rarity, r.winRate.toFixed(4), r.delta.toFixed(4), r.usePerGame.toFixed(3), r.useRate.toFixed(3), r.dmgPerUse.toFixed(1)].join(','));
  writeFileSync(CSV, lines.join('\n'), 'utf8');
  console.log(`\nCSV 저장: ${CSV}`);
}
console.log(`\n완료 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
