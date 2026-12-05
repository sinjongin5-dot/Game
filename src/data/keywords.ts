/** 툴팁용 용어 사전. 카드 텍스트에 등장하는 모든 키워드/상태/규칙 용어. */
import type { KeywordId, StatusId } from '../engine/types';

export interface GlossaryEntry {
  name: string;
  desc: string;
}

export const KEYWORDS: Record<KeywordId, GlossaryEntry> = {
  pierce: { name: '관통', desc: '수비 표시 몬스터를 공격할 때, 공격력이 수비력을 넘은 만큼 상대 LP에 피해를 준다.' },
  guard: { name: '수호', desc: '상대 몬스터는 수호를 가진 몬스터만 공격할 수 있다.' },
  haste: { name: '속공', desc: '소환한 턴에도 공격할 수 있다.' },
  regen: { name: '재생', desc: '내 턴 시작 시, 수치×100 만큼 LP를 회복한다.' },
  exhaust: { name: '소멸', desc: '사용 후(또는 파괴 시) 묘지 대신 제외 존으로 간다. 이번 듀얼에서 다시 쓸 수 없다.' },
  retain: { name: '보존', desc: '턴 종료 시 패에서 버려지지 않는다.' },
  chain: { name: '연쇄', desc: '이번 턴에 이미 다른 카드를 사용했다면, 효과가 한 번 더 발동한다.' },
  reflect: { name: '반사', desc: '공격받을 때, 공격한 몬스터에게 이 몬스터 DEF의 절반만큼 피해를 준다.' },
  stealth: { name: '은신', desc: '소환 시 1턴 동안 은신한다. 은신 중에는 공격 대상·효과 대상이 되지 않는다. 공격하면 해제된다.' },
  revive: { name: '부활', desc: '처음 파괴될 때 묘지로 가지 않고, 수치가 절반이 되어 같은 자리에 되살아난다.' },
  unplayable: { name: '사용 불가', desc: '이 카드는 사용할 수 없다.' },
  ethereal: { name: '휘발', desc: '턴 종료 시 패에 남아 있으면 제외된다.' },
  innate: { name: '선수', desc: '듀얼 시작 시 반드시 첫 패에 들어온다.' },
  doom: { name: '자괴', desc: '필드에 나온 뒤 내 턴이 수치만큼 끝나면 스스로 파괴된다.' },
  unique: { name: '유일', desc: '같은 이름의 카드는 듀얼당 1번만 사용할 수 있다.' },
  sticky: { name: '고착', desc: '패에서 버려지지 않는다. 턴 종료 시 패에 남아 있으면 LP 200을 잃는다.' },
  shackled: { name: '속박', desc: '이 몬스터는 공격할 수 없다.' },
};

export const STATUSES: Record<StatusId, GlossaryEntry> = {
  seal: { name: '봉인', desc: '공격할 수 없고, 표시 형식을 바꿀 수 없다. 주인의 턴 종료 시 1 감소.' },
  vulnerable: { name: '취약', desc: '몬스터: 전투 시 수치가 30% 감소한다. 듀얼리스트: 받는 LP 피해가 50% 증가한다.' },
  weak: { name: '약화', desc: '공격할 때 ATK가 30% 감소한다.' },
  stealth: { name: '은신', desc: '공격 대상·효과 대상이 되지 않는다. 공격하면 해제된다.' },
};

export const RULE_TERMS: Record<string, GlossaryEntry> = {
  tribute: { name: '제물', desc: '레벨 5~6은 제물 1체, 레벨 7 이상은 제물 2체를 바쳐야 소환할 수 있다.' },
  defDamage: { name: '몬스터 피해', desc: '몬스터가 받는 효과 피해는 DEF를 깎는다. DEF가 0이 되면 파괴된다.' },
  attribute: { name: '속성 상성', desc: '상성 우위 속성과 전투하면 ATK/DEF +300. 화염→질풍→대지→수류→화염, 광휘⇄암흑, 기계→광휘, 수류→기계.' },
  synergy: { name: '종족 시너지', desc: '같은 종족 2체: ATK +200. 3체: ATK +400 / DEF +200.' },
  chain: { name: '체인', desc: '함정이 발동하면 상대도 반응할 수 있다. 쌓인 체인은 나중에 발동한 것부터 역순으로 처리된다.' },
};
