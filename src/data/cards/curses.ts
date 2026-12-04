/** 저주/상태 카드 + 토큰 */
import type { CardDef } from '../../engine/types';

export const CURSE_CARDS: CardDef[] = [
  {
    id: 'cur_ink_blot', name: '잉크 얼룩', kind: 'spell', spellType: 'normal', cost: 0, rarity: 'common', pool: 'curse',
    keywords: [{ id: 'unplayable' }],
    effects: [],
    flavor: '지워지지 않는 실수. 각인사에게 가장 무서운 것.',
  },
  {
    id: 'sts_noise', name: '노이즈', kind: 'spell', spellType: 'normal', cost: 0, rarity: 'common', pool: 'status',
    keywords: [{ id: 'unplayable' }, { id: 'ethereal' }],
    effects: [],
    flavor: '치지직— 아크 비전 신호 간섭.',
  },
];

export const TOKEN_CARDS: CardDef[] = [
  {
    id: 'tok_ink_wisp', name: '잉크 위습', kind: 'monster', cost: 0, rarity: 'common', pool: 'token',
    level: 1, atk: 500, def: 500, attribute: 'dark', tribe: 'elemental', effects: [],
    flavor: '백지에서 흘러나온 작은 그림자.',
  },
  {
    id: 'tok_gear_drone', name: '기어 드론', kind: 'monster', cost: 0, rarity: 'common', pool: 'token',
    level: 1, atk: 600, def: 600, attribute: 'machine', tribe: 'machine', effects: [],
    flavor: '양산형. 이름은 시리얼 넘버로 대신한다.',
  },
];
