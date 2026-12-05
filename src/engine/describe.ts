/** 카드 정의 → 한국어 카드 텍스트 자동 생성. 각인 카드도 같은 함수로 텍스트가 만들어진다. */
import type { CardDef, EffectBlock, EffectSpec, KeywordInst } from './types';
import { KEYWORDS, STATUSES } from '../data/keywords';
import { TRIGGERS } from './effects/triggers';
import { conditionsText } from './effects/conditions';
import { TARGETS } from './effects/targets';
import { EFFECTS } from './effects/effects';

export function keywordLabel(k: KeywordInst): string {
  const name = KEYWORDS[k.id].name;
  return k.n ? `${name} ${k.n}` : name;
}

function effectText(e: EffectSpec): string {
  const info = EFFECTS[e.id];
  const tspec = e.target ?? info.defaultTarget;
  const tText = tspec ? TARGETS[tspec.id].text(tspec) : '';
  return info.text(e, tText);
}

export function blockText(block: EffectBlock, def: CardDef): string {
  if (block.text) return block.text;
  const trig = TRIGGERS[block.trigger.id];
  let head = '';
  if (block.trigger.id === 'onPlay') head = '';
  else if (block.trigger.id === 'continuous') head = def.kind === 'monster' ? '' : '필드에 있는 한, ';
  else head = `${trig.text}: `;
  const cond = conditionsText(block.conditions);
  const body = block.effects.map(effectText).join(', ');
  const limit = block.limit === 'oncePerTurn' ? ' (턴당 1회)' : block.limit === 'oncePerDuel' ? ' (듀얼당 1회)' : '';
  return `${head}${cond}${body}.${limit}`;
}

/** 카드 본문 줄 목록 (키워드 줄 + 효과 줄) */
export function describeCard(def: CardDef): string[] {
  const lines: string[] = [];
  const kws = def.keywords?.filter((k) => k.id !== 'unplayable') ?? [];
  if (def.keywords?.some((k) => k.id === 'unplayable')) lines.push('사용할 수 없다.');
  if (kws.length) lines.push(kws.map(keywordLabel).join(' · '));
  let prevTrigger: string | null = null;
  for (const b of def.effects) {
    // 같은 타이밍이 이어지면 머리말을 반복하지 않는다 (각인 카드의 다중 슬롯)
    if (!b.text && prevTrigger === b.trigger.id && TRIGGERS[b.trigger.id].text && b.trigger.id !== 'continuous') {
      lines.push(`이어서, ${blockText({ ...b, trigger: { id: 'onPlay' } }, def)}`);
    } else lines.push(blockText(b, def));
    prevTrigger = b.text ? null : b.trigger.id;
  }
  return lines;
}

/** 텍스트에 등장하는 용어들 (툴팁용) */
export function glossaryFor(def: CardDef): { name: string; desc: string }[] {
  const out: { name: string; desc: string }[] = [];
  const seen = new Set<string>();
  const add = (name: string, desc: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    out.push({ name, desc });
  };
  for (const k of def.keywords ?? []) add(KEYWORDS[k.id].name, KEYWORDS[k.id].desc);
  for (const b of def.effects) {
    for (const e of b.effects) {
      if (e.id === 'setStatus' && e.status) add(STATUSES[e.status].name, STATUSES[e.status].desc);
      if (e.id === 'damage' && e.target && TARGETS[e.target.id].text(e.target).includes('몬스터')) {
        add('몬스터 피해', '몬스터가 받는 효과 피해는 DEF를 깎는다. DEF가 0이 되면 파괴된다.');
      }
    }
  }
  if (def.kind === 'monster' && (def.level ?? 0) >= 5) {
    add('제물', '레벨 5~6은 제물 1체, 레벨 7 이상은 제물 2체를 바쳐야 소환할 수 있다.');
  }
  if (def.kind === 'trap') add('함정', '마법·함정 존에 뒷면으로 세팅된다. 세팅한 다음 턴부터, 조건이 만족되면 자동으로 발동한다.');
  return out;
}

export function kindLabel(def: CardDef): string {
  if (def.kind === 'monster') return `레벨 ${def.level ?? 1} 몬스터`;
  if (def.kind === 'spell') {
    return def.spellType === 'continuous' ? '지속 마법' : def.spellType === 'field' ? '필드 마법' : '일반 마법';
  }
  return def.trapType === 'continuous' ? '지속 함정' : def.trapType === 'counter' ? '카운터 함정' : '일반 함정';
}
