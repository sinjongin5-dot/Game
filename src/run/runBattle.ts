/** 런 상태 → 전투 엔진 설정 (화면과 시뮬레이터가 같은 규칙을 쓰도록 한곳에 둔다) */
import type { BattleSetup } from '../engine/battle';
import { getCardDef } from '../data/cards';
import { getCharacter } from '../data/characters';
import { relicSetups } from '../data/relics';
import { playerBattleStats, type BattlePending, type RunState } from './runState';

export function battleSetupFor(run: RunState, p: BattlePending): BattleSetup {
  const ch = getCharacter(run.characterId);
  const { energy, draw } = playerBattleStats(run);
  return {
    seed: run.seed,
    floor: p.floorKey,
    enemyId: p.enemyId,
    enemyLp: p.enemyLp,
    player: { name: ch.name, lp: Math.max(1, run.lp), maxLp: run.maxLp, energy, draw, deck: run.deck.map(getCardDef) },
    relics: relicSetups(run.relics),
  };
}
