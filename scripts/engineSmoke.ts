/**
 * 엔진 스모크 테스트: 모든 적을 상대로 수백 판을 헤드리스로 돌려
 * 예외, 무한 루프, 진행 불가 상황이 없는지 확인한다.
 *   npm run test:engine
 */
import { Battle } from '../src/engine/battle';
import { autoPlayTurnSync } from '../src/sim/autoPlayer';
import { getCardDef, ALL_CARDS } from '../src/data/cards';
import { ENEMIES, scaledEnemyLp } from '../src/data/enemies';
import { getCharacter } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { describeCard } from '../src/engine/describe';

const GAMES = Number(process.argv[2] ?? 200);
let failures = 0;

// 1) 모든 카드 텍스트 생성 확인
for (const c of ALL_CARDS) {
  const lines = describeCard(c);
  for (const l of lines) if (/undefined|NaN|\[object/.test(l)) {
    console.error(`텍스트 오류: ${c.id}: ${l}`);
    failures++;
  }
}

// 2) 결정론 확인: 같은 시드 → 같은 결과
function playOne(seed: string, enemyId: string, deckIds: string[], floor = 1) {
  const ch = getCharacter('inscriber');
  const enemy = ENEMIES.find((e) => e.id === enemyId)!;
  const b = new Battle({
    seed,
    floor,
    enemyId,
    enemyLp: scaledEnemyLp(enemy, floor),
    player: { name: ch.name, lp: ch.lp, maxLp: ch.lp, energy: ch.energy, draw: ch.draw, deck: deckIds.map(getCardDef) },
  });
  b.runUntilIdle();
  let turns = 0;
  while (!b.isOver() && turns < 60) {
    autoPlayTurnSync(b);
    b.runUntilIdle();
    turns++;
  }
  return b;
}

const ch = getCharacter('inscriber');
const a1 = playOne('DETERMINISM', 'street_jax', ch.starterDeck);
const a2 = playOne('DETERMINISM', 'street_jax', ch.starterDeck);
if (JSON.stringify(a1.state.log) !== JSON.stringify(a2.state.log)) {
  console.error('결정론 실패: 같은 시드에서 다른 결과');
  failures++;
} else console.log('✔ 결정론: 같은 시드 → 같은 로그');

// 3) 대량 전투
const rng = new Rng('smoke');
const commons = ALL_CARDS.filter((c) => c.pool === 'common' || c.pool === 'inscriber').map((c) => c.id);
for (const enemy of ENEMIES) {
  let wins = 0;
  let totalTurns = 0;
  let stalls = 0;
  let lpLeft = 0;
  for (let g = 0; g < GAMES; g++) {
    // 절반은 스타터 덱, 절반은 무작위 카드 6장을 섞은 덱
    const deck = [...ch.starterDeck];
    if (g % 2 === 1) for (let i = 0; i < 6; i++) deck.push(rng.pick(commons));
    try {
      const b = playOne(`S${g}-${enemy.id}`, enemy.id, deck, enemy.tier === 'normal' ? 1 + (g % 10) : 1);
      if (!b.isOver()) stalls++;
      if (b.state.winner === 'player') {
        wins++;
        lpLeft += b.state.player.lp;
      }
      totalTurns += b.state.turn;
      if (b.state.chain.length > 0) {
        console.error(`체인 잔류: ${enemy.id} game ${g}`);
        failures++;
      }
      if (!b.isOver() && b.state.resolving.length > 0) {
        console.error(`해결 중 카드 잔류: ${enemy.id} game ${g}`);
        failures++;
      }
    } catch (e) {
      failures++;
      console.error(`예외: ${enemy.id} game ${g}:`, e);
      if (failures > 5) process.exit(1);
    }
  }
  console.log(
    `${enemy.name.padEnd(10)} [${enemy.tier}] 승률 ${((wins / GAMES) * 100).toFixed(1)}%  평균 ${(totalTurns / GAMES).toFixed(1)}턴  교착 ${stalls}  승리 시 잔여 LP ${wins ? Math.round(lpLeft / wins) : 0}`,
  );
}

if (failures > 0) {
  console.error(`✘ 실패 ${failures}건`);
  process.exit(1);
}
console.log('✔ 엔진 스모크 테스트 통과');
