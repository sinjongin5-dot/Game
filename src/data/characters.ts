/** 플레이어 캐릭터 정의 */
import type { CardPool } from '../engine/types';

export interface CharacterDef {
  id: string;
  name: string;
  title: string;
  lp: number;
  energy: number;
  draw: number;
  color: number;
  starterDeck: string[];
  /** 보상으로 등장하는 전용 카드 풀 (공용 풀과 함께 사용) */
  pool: CardPool;
  description: string;
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'inscriber',
    name: '렌',
    title: '백지의 각인사',
    lp: 4000,
    pool: 'inscriber',
    energy: 3,
    draw: 5,
    color: 0x3ff0ff,
    description: '몬스터, 마법, 함정을 고르게 다루는 균형형 듀얼리스트. 백지 카드에 능력을 새길 수 있는 유일한 사람.',
    starterDeck: [
      'ins_neon_swordsman',
      'ins_neon_swordsman',
      'ins_circuit_guard',
      'ins_circuit_guard',
      'ins_arc_spark',
      'ins_arc_spark',
      'ins_inscribe_breath',
      'ins_backflow_barrier',
      'ins_backflow_barrier',
      'ins_needle_snare',
      'ins_ink_drake',
      'ins_boost_protocol',
    ],
  },
];

export function getCharacter(id: string): CharacterDef {
  const c = CHARACTERS.find((x) => x.id === id);
  if (!c) throw new Error(`알 수 없는 캐릭터: ${id}`);
  return c;
}
