/**
 * 런 시뮬레이터: 자동 플레이어가 지도·전투·보상·상점·휴식·이벤트·보물을 끝까지 진행한다.
 *  - 규칙 검증: 소프트락(같은 화면에서 진행 불가), 무한 루프, 잘못된 상태 전이, 세이브 왕복 일관성
 *  - 결정론: 같은 시드 + 같은 선택 → 같은 결과
 *  - 밸런스: 도달 층, 승률, 전투당 LP 손실, 골드 흐름
 *
 *   npm run test:run                    # 기본 60런
 *   npm run test:run -- --runs 200
 *   npm run test:run -- --seed ABCD-EFGH --verbose
 */
import { Battle } from '../src/engine/battle';
import { autoPlayTurnSync } from '../src/sim/autoPlayer';
import { Rng } from '../src/core/rng';
import { getCardDef } from '../src/data/cards';
import { getEvent } from '../src/data/events';
import { getEnemyDef } from '../src/data/enemies';
import { NODE_INFO, type MapNode, MAP_ROWS, BOSS_ROW, generateActMap } from '../src/run/map';
import {
  ACTS,
  availableNodes,
  buyShopItem,
  canRemoveCard,
  chooseEvent,
  choiceBlocked,
  enterNode,
  eventContinue,
  eventPick,
  eventPickStep,
  finishReward,
  leaveNode,
  loseBattle,
  newRun,
  openTreasure,
  removalPrice,
  restAction,
  runScore,
  shopRemoveCard,
  takeReward,
  winBattle,
  type Pending,
  type RunState,
} from '../src/run/runState';
import { battleSetupFor } from '../src/run/runBattle';
import { deserializeRun, serializeRun } from '../src/run/save';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const RUNS = Math.max(1, Number(arg('runs') ?? 60));
const ONE_SEED = arg('seed');
const VERBOSE = process.argv.includes('--verbose');
const MAX_TURNS = 40;

let failures = 0;
function fail(msg: string): void {
  failures++;
  console.error('  ✗ ' + msg);
}

// ───────────────────────── 지도 규칙 검사 ─────────────────────────

function checkMap(seed: string, act: number): void {
  const m = generateActMap(seed, act);
  const all = m.rows.flat();
  const count = (t: string) => all.filter((n) => n.type === t).length;
  if (m.rows.length !== MAP_ROWS + 1) fail(`${seed} 막${act}: 층 수 ${m.rows.length}`);
  if (m.rows[0].some((n) => n.type !== 'battle')) fail(`${seed} 막${act}: 1층에 전투가 아닌 노드`);
  if (m.rows[8].some((n) => n.type !== 'treasure')) fail(`${seed} 막${act}: 9층 보물 아님`);
  if (m.rows[MAP_ROWS - 1].some((n) => n.type !== 'rest')) fail(`${seed} 막${act}: 15층 휴식처 아님`);
  if (count('workshop') < 2) fail(`${seed} 막${act}: 각인소 ${count('workshop')}곳`);
  if (count('shop') < 1) fail(`${seed} 막${act}: 카드샵 없음`);
  if (count('rival') !== 1) fail(`${seed} 막${act}: 라이벌 ${count('rival')}곳`);
  for (const n of all) {
    if ((n.type === 'elite' || n.type === 'rest') && n.row < 5 && n.row !== MAP_ROWS - 1) fail(`${seed} 막${act}: ${n.row + 1}층 ${n.type}`);
    if (n.row < MAP_ROWS - 1 && n.next.length === 0) fail(`${seed} 막${act}: 막다른 노드 r${n.row}c${n.col}`);
    for (const c of n.next) if (n.row < MAP_ROWS - 1 && !m.rows[n.row + 1].some((x) => x.col === c)) fail(`${seed} 막${act}: 끊긴 간선`);
  }
  // 교차 검사: (a→b), (c→d) with a<c && b>d
  for (let r = 0; r < MAP_ROWS - 1; r++) {
    const edges = m.rows[r].flatMap((n) => n.next.map((t) => [n.col, t] as const));
    for (const [a, b] of edges) for (const [c, d] of edges) if (a < c && b > d) fail(`${seed} 막${act}: ${r + 1}층 간선 교차`);
  }
  // 모든 노드가 1층에서 도달 가능
  const reach = new Set(m.rows[0].map((n) => `0|${n.col}`));
  for (let r = 0; r < MAP_ROWS - 1; r++) for (const n of m.rows[r]) if (reach.has(`${r}|${n.col}`)) for (const c of n.next) reach.add(`${r + 1}|${c}`);
  for (const n of all) if (n.row < BOSS_ROW && !reach.has(`${n.row}|${n.col}`)) fail(`${seed} 막${act}: 도달 불가 노드 r${n.row}c${n.col}`);
  // 결정론
  if (JSON.stringify(generateActMap(seed, act)) !== JSON.stringify(m)) fail(`${seed} 막${act}: 같은 시드인데 지도가 다르다`);
}

// ───────────────────────── 자동 진행 ─────────────────────────

interface RunResult {
  seed: string;
  victory: boolean;
  act: number;
  floor: number;
  score: number;
  killedBy: string | null;
  lpLossPerBattle: number[];
  battles: number;
  gold: number;
  deck: number;
  relics: number;
  trace: string[];
}

/** 노드 선호: LP가 낮으면 휴식처, 높으면 엘리트 */
function chooseNode(run: RunState, nodes: MapNode[], rng: Rng): MapNode {
  const lpRatio = run.lp / run.maxLp;
  const score = (n: MapNode) => {
    switch (n.type) {
      case 'rest':
        return lpRatio < 0.55 ? 6 : 1;
      case 'elite':
      case 'rival':
        return lpRatio > 0.75 ? 3 : 0.3;
      case 'shop':
        return run.gold >= 120 ? 4 : 1;
      case 'workshop':
        return run.blanks > 0 ? 3 : 1;
      case 'treasure':
        return 5;
      case 'event':
        return 2;
      default:
        return 2;
    }
  };
  return rng.weighted(nodes, score);
}

function fightBattle(run: RunState): { won: boolean; turns: number; lpLeft: number } {
  const p = run.pending;
  if (p.k !== 'battle') throw new Error('전투 아님');
  const b = new Battle(battleSetupFor(run, p));
  b.runUntilIdle();
  let turns = 0;
  while (!b.isOver() && turns < MAX_TURNS) {
    autoPlayTurnSync(b);
    b.runUntilIdle();
    turns++;
  }
  return { won: b.state.winner === 'player', turns: b.state.turn, lpLeft: b.state.player.lp };
}

function simulateRun(seed: string, choiceSeed = seed): RunResult {
  const run = newRun(seed);
  const rng = new Rng(`${choiceSeed}|bot`);
  const trace: string[] = [];
  const lpLoss: number[] = [];
  let killedBy: string | null = null;
  let steps = 0;
  let lastSig = '';
  let sameCount = 0;
  while (run.pending.k !== 'over') {
    if (++steps > 3000) {
      fail(`${seed}: 진행 단계가 너무 많다 (무한 루프 의심) pending=${run.pending.k}`);
      break;
    }
    // 세이브 왕복: 직렬화 → 복원 → 다시 직렬화가 같아야 한다
    if (steps % 7 === 0) {
      const a = serializeRun(run);
      const r = deserializeRun(a);
      if (!r.ok) fail(`${seed}: 세이브 복원 실패 ${r.reason}`);
      else {
        const b = serializeRun(r.run);
        if (JSON.parse(a).run && JSON.stringify(JSON.parse(a).run) !== JSON.stringify(JSON.parse(b).run)) fail(`${seed}: 세이브 왕복 불일치 (${run.pending.k})`);
      }
    }
    const sig = `${run.pending.k}|${JSON.stringify(run.pending).length}|${run.gold}|${run.deck.length}|${run.floor}`;
    sameCount = sig === lastSig ? sameCount + 1 : 0;
    lastSig = sig;
    if (sameCount > 20) {
      fail(`${seed}: 소프트락 의심 — ${run.pending.k}에서 진행이 멈췄다`);
      break;
    }
    const p = run.pending;
    switch (p.k) {
      case 'map': {
        const nodes = availableNodes(run);
        if (!nodes.length) {
          fail(`${seed}: 지도에서 갈 곳이 없다 (막${run.act} pos=${JSON.stringify(run.pos)})`);
          return result();
        }
        const n = chooseNode(run, nodes, rng);
        enterNode(run, n.row, n.col);
        trace.push(`${run.act}-${n.row + 1}:${NODE_INFO[n.type].name}`);
        break;
      }
      case 'battle': {
        const before = run.lp;
        const res = fightBattle(run);
        if (res.won) {
          lpLoss.push(before - res.lpLeft);
          winBattle(run, res.lpLeft, res.turns);
          trace.push(`  승 ${getEnemyDef(p.enemyId).name} LP ${before}→${res.lpLeft}`);
        } else {
          killedBy = p.enemyId;
          loseBattle(run, res.turns);
          trace.push(`  패 ${getEnemyDef(p.enemyId).name}`);
        }
        break;
      }
      case 'reward': {
        p.items.forEach((it, i) => {
          if (it.taken) return;
          if (it.t === 'cards') {
            if (it.ids.length && rng.chance(0.8)) takeReward(run, i, rng.pick(it.ids));
          } else if (it.t === 'relicChoice') takeReward(run, i, rng.pick(it.ids));
          else takeReward(run, i);
        });
        // 잘못된 선택은 거부되어야 한다
        const ci = p.items.findIndex((it) => it.t === 'cards');
        if (ci >= 0 && takeReward(run, ci, 'not_a_card') !== 'invalid') fail(`${seed}: 잘못된 카드 보상이 받아들여졌다`);
        finishReward(run);
        break;
      }
      case 'shop': {
        for (let guard = 0; guard < 4; guard++) {
          const affordable = p.items.map((it, i) => ({ it, i })).filter(({ it }) => !it.sold && it.price <= run.gold);
          if (!affordable.length || rng.chance(0.3)) break;
          const { i } = rng.pick(affordable);
          const goldBefore = run.gold;
          const err = buyShopItem(run, i);
          if (err) fail(`${seed}: 상점 구매 실패 ${err}`);
          if (run.gold < 0 || run.gold !== goldBefore - p.items[i].price) fail(`${seed}: 상점 골드 계산 오류`);
          if (!buyShopItem(run, i)) fail(`${seed}: 같은 물건을 두 번 샀다`);
        }
        if (canRemoveCard(run) && run.gold >= removalPrice(run)) {
          const curse = run.deck.findIndex((id) => getCardDef(id).pool === 'curse' || getCardDef(id).pool === 'status');
          if (curse >= 0) shopRemoveCard(run, curse);
        }
        leaveNode(run);
        break;
      }
      case 'rest': {
        const lpRatio = run.lp / run.maxLp;
        const err = lpRatio < 0.7 ? restAction(run, 'heal') : canRemoveCard(run) && rng.chance(0.3) ? restAction(run, 'remove', rng.int(0, run.deck.length - 1)) : restAction(run, 'shards');
        if (err) restAction(run, 'shards');
        if (!restAction(run, 'shards')) fail(`${seed}: 휴식처에서 두 번 쉬었다`);
        leaveNode(run);
        break;
      }
      case 'treasure':
        openTreasure(run);
        if (openTreasure(run)) fail(`${seed}: 보물 상자를 두 번 열었다`);
        leaveNode(run);
        break;
      case 'workshop':
        // 자동 각인은 각인 퍼즈 테스트에서 따로 검증한다
        leaveNode(run);
        break;
      case 'event': {
        if (!p.result) {
          const def = getEvent(p.id);
          const ok = def.choices.map((c, i) => ({ c, i })).filter(({ c }) => !choiceBlocked(run, c));
          if (!ok.length) {
            fail(`${seed}: 이벤트 ${p.id}에서 고를 수 있는 선택지가 없다`);
            leaveNode(run);
            break;
          }
          const pick = rng.pick(ok);
          const err = chooseEvent(run, pick.i);
          if (err) fail(`${seed}: 이벤트 선택 실패 ${err}`);
          const after = run.pending as Pending;
          trace.push(`  이벤트 ${def.title}: ${pick.c.label} → ${after.k === 'event' ? after.result?.changes.join(', ') : ''}`);
          break;
        }
        const step = eventPickStep(run);
        if (step) {
          const err = eventPick(run, rng.int(0, run.deck.length - 1));
          if (err) fail(`${seed}: 이벤트 카드 선택 실패 ${err}`);
          break;
        }
        eventContinue(run);
        break;
      }
    }
    if (run.lp > run.maxLp) fail(`${seed}: LP가 최대치를 넘었다 ${run.lp}/${run.maxLp}`);
    if (run.gold < 0) fail(`${seed}: 골드가 음수`);
    if (run.deck.length < 5) fail(`${seed}: 덱이 5장 미만`);
    const now = run.pending as Pending;
    if (now.k !== 'over' && now.k !== 'battle' && run.lp <= 0) fail(`${seed}: LP 0인데 런이 계속된다`);
  }
  return result();

  function result(): RunResult {
    const victory = run.pending.k === 'over' && run.pending.victory;
    return {
      seed,
      victory,
      act: run.act,
      floor: run.floor,
      score: runScore(run, victory),
      killedBy,
      lpLossPerBattle: lpLoss,
      battles: run.stats.battles,
      gold: run.stats.goldEarned,
      deck: run.deck.length,
      relics: run.relics.length,
      trace,
    };
  }
}

// ───────────────────────── 실행 ─────────────────────────

const t0 = Date.now();
const seeds = ONE_SEED ? [ONE_SEED] : Array.from({ length: RUNS }, (_, i) => `SIM${String(i).padStart(5, '0')}`);
console.log(`지도 규칙 검사 (${seeds.length}시드 × ${ACTS}막)…`);
for (const s of seeds) for (let a = 1; a <= ACTS; a++) checkMap(s, a);

console.log('결정론 검사…');
for (const s of seeds.slice(0, 5)) {
  const a = simulateRun(s);
  const b = simulateRun(s);
  if (JSON.stringify(a) !== JSON.stringify(b)) fail(`${s}: 같은 시드·같은 선택인데 결과가 다르다`);
}

console.log(`런 ${seeds.length}회 자동 진행…`);
const results = seeds.map((s) => simulateRun(s));
if (VERBOSE) for (const r of results) console.log(`\n[${r.seed}]\n` + r.trace.join('\n'));

const n = results.length;
const wins = results.filter((r) => r.victory).length;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const losses = results.flatMap((r) => r.lpLossPerBattle);
const byAct = [1, 2, 3].map((a) => results.filter((r) => r.act >= a).length);
const killers = new Map<string, number>();
for (const r of results) if (r.killedBy) killers.set(r.killedBy, (killers.get(r.killedBy) ?? 0) + 1);

console.log('\n── 결과 ──');
console.log(`런 승리 ${wins}/${n} (${((wins / n) * 100).toFixed(1)}%)`);
console.log(`막 도달: ${byAct.map((c, i) => `${i + 1}막 ${c}`).join(' · ')} · 1막 보스 도달 ${results.filter((r) => r.act > 1 || r.floor >= MAP_ROWS + 1).length}`);
console.log(`평균 도달 노드 ${avg(results.map((r) => r.floor)).toFixed(1)} · 평균 전투 ${avg(results.map((r) => r.battles)).toFixed(1)} · 평균 점수 ${avg(results.map((r) => r.score)).toFixed(0)}`);
console.log(`전투당 LP 손실 평균 ${avg(losses).toFixed(0)} (최대 ${Math.max(0, ...losses)})`);
console.log(`평균 골드 획득 ${avg(results.map((r) => r.gold)).toFixed(0)} · 최종 덱 ${avg(results.map((r) => r.deck)).toFixed(1)}장 · 유물 ${avg(results.map((r) => r.relics)).toFixed(1)}개`);
console.log(`패배 원인: ${[...killers.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${getEnemyDef(k).name} ${v}`).join(' · ') || '없음'}`);
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)}초)`);
if (failures) {
  console.error(`\n실패 ${failures}건`);
  process.exit(1);
}
console.log('\n모든 검사 통과');
