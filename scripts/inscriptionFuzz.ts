/**
 * 각인 시스템 퍼즈 테스트:
 *  1) 무작위 레시피 수천 개 — 검증·컴파일·텍스트·자동 작명·공유 코드 왕복
 *  2) 각인 카드를 섞은 덱으로 모든 적과 헤드리스 전투 — 예외·교착·체인 잔류 검사
 *  3) 융합·대가 제거 결과물의 일관성
 *   npm run test:inscription [-- 레시피 수]
 */
import { Battle } from '../src/engine/battle';
import { autoPlayTurnSync } from '../src/sim/autoPlayer';
import { getCardDef } from '../src/data/cards';
import { ENEMIES, scaledEnemyLp } from '../src/data/enemies';
import { getCharacter } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { describeCard } from '../src/engine/describe';
import { MODULE_COUNTS } from '../src/data/inscription/modules';
import { compileRecipe, computePower, fuseRecipes, recipeId, removeDrawback, validateRecipe, MAX_SLOTS, NAME_MAX } from '../src/inscription/recipe';
import { decodeRecipe, encodeRecipe } from '../src/inscription/shareCode';
import { randomRecipe } from '../src/inscription/random';
import { registerInscribed } from '../src/inscription/registry';
import { addDrawback, addKeyword, adjustStat, placeEffect, removeSlot, setKind, setLevel, setSlotPart, setSpellType, setTiming, setTrapType } from '../src/inscription/edit';
import { CONDITION_MODULES, DRAWBACK_MODULES, EFFECT_MODULES, KEYWORD_MODULES, TARGET_MODULES, TRIGGER_MODULES } from '../src/data/inscription/modules';
import type { Recipe } from '../src/inscription/recipe';

const N = Number(process.argv[2] ?? 3000);
let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.error('✘', msg);
  if (failures > 20) process.exit(1);
};

console.log(`모듈: 트리거 ${MODULE_COUNTS.triggers} · 조건 ${MODULE_COUNTS.conditions} · 효과 ${MODULE_COUNTS.effects} · 대상 ${MODULE_COUNTS.targets} · 키워드 ${MODULE_COUNTS.keywords} · 대가 ${MODULE_COUNTS.drawbacks}`);

const rng = new Rng('inscription-fuzz');
const recipes = [];
const rarity: Record<string, number> = {};
const costs: Record<number, number> = {};
for (let i = 0; i < N; i++) {
  const r = randomRecipe(rng);
  const v = validateRecipe(r);
  if (!v.ok) {
    fail(`생성기가 무효 레시피를 만들었다: ${v.errors.join(' / ')}`);
    continue;
  }
  const def = compileRecipe(r);
  rarity[def.rarity] = (rarity[def.rarity] ?? 0) + 1;
  costs[def.cost] = (costs[def.cost] ?? 0) + 1;
  if (def.cost > 3) fail(`예산 내 레시피인데 코스트 ${def.cost}`);
  if (!def.name || def.name.length > NAME_MAX) fail(`이름 길이 오류: "${def.name}"`);
  for (const l of describeCard(def)) if (/undefined|NaN|\[object|null/.test(l)) fail(`텍스트 오류 ${def.id}: ${l}`);
  const code = encodeRecipe(r);
  const back = decodeRecipe(code);
  if (!back.ok) fail(`공유 코드 왕복 실패: ${back.error} (${code})`);
  else if (recipeId(back.recipe) !== def.id) fail(`공유 코드 왕복 후 id 불일치: ${def.id}`);
  // 손상된 코드는 거부되어야 한다
  const broken = code.slice(0, -1) + (code.endsWith('a') ? 'b' : 'a');
  if (decodeRecipe(broken).ok) fail('손상된 코드가 통과했다');
  recipes.push(r);
}
console.log(`✔ 레시피 ${recipes.length}개 검증·컴파일·공유 코드 왕복`);
console.log(`  레어도 분포 ${JSON.stringify(rarity)} · 코스트 분포 ${JSON.stringify(costs)}`);

// 대가 제거 / 융합
let fusions = 0;
for (let i = 0; i + 1 < recipes.length && i < 600; i += 2) {
  const a = recipes[i];
  const b = recipes[i + 1];
  if (a.drawbacks.length) {
    const removed = removeDrawback(a, a.drawbacks[0]);
    const v = validateRecipe(removed);
    if (!v.ok) fail(`대가 제거 결과가 무효: ${v.errors[0]}`);
    if (computePower(removed).net < computePower(a).net) fail('대가 제거 후 파워가 줄었다');
  }
  const f = fuseRecipes(a, b);
  // 융합 직후엔 덜어내야 할 수도 있다: 슬롯을 줄이고 대가를 붙여 맞춰 본다
  while (f.slots.length > MAX_SLOTS) f.slots.pop();
  const v = validateRecipe(f);
  if (v.ok) fusions++;
  else if (!v.errors.every((e) => e.startsWith('파워 예산') || e.includes('효과 슬롯을 하나 이상'))) fail(`융합 결과 규칙 오류: ${v.errors[0]}`);
  compileRecipe(f);
}
console.log(`✔ 대가 제거·융합 일관성 (그대로 유효한 융합 ${fusions}건)`);

// 각인 화면 편집 연산: 무작위 드래그 앤 드롭을 흉내 낸다. 성공한 편집은 예산·슬롯 수 외의 규칙을 깨면 안 된다.
const editRng = new Rng('inscription-edit-fuzz');
let edits = 0;
let rejected = 0;
const allowed = (e: string) => e.startsWith('파워 예산') || e.includes('효과 슬롯을 하나 이상');
for (let i = 0; i < Math.max(300, N / 5); i++) {
  let r: Recipe = editRng.chance(0.5) ? recipes[i % recipes.length] : randomRecipe(editRng);
  for (let step = 0; step < 14; step++) {
    const op = editRng.int(0, 11);
    const slot = editRng.int(0, r.slots.length);
    let res: ReturnType<typeof placeEffect> | null = null;
    if (op <= 3) res = placeEffect(r, slot, editRng.pick(EFFECT_MODULES).id);
    else if (op === 4 && r.slots.length) res = setSlotPart(r, slot % r.slots.length, 'trigger', editRng.pick(TRIGGER_MODULES).id);
    else if (op === 5 && r.slots.length) res = setSlotPart(r, slot % r.slots.length, 'condition', editRng.chance(0.2) ? null : editRng.pick(CONDITION_MODULES).id);
    else if (op === 6 && r.slots.length) res = setSlotPart(r, slot % r.slots.length, 'target', editRng.pick(TARGET_MODULES).id);
    else if (op === 7) res = addKeyword(r, editRng.pick(KEYWORD_MODULES).id);
    else if (op === 8) res = addDrawback(r, editRng.pick(DRAWBACK_MODULES).id);
    else if (op === 9) res = setKind(r, editRng.pick(['monster', 'spell', 'trap'] as const));
    else if (op === 10) {
      if (r.kind === 'spell') res = setSpellType(r, editRng.chance(0.5) ? 'normal' : 'continuous');
      else if (r.kind === 'trap') res = editRng.chance(0.5) ? setTrapType(r, editRng.chance(0.5) ? 'normal' : 'continuous') : setTiming(r, editRng.pick(TRIGGER_MODULES.filter((t) => t.timing)).id);
      else res = { ok: true, recipe: adjustStat(setLevel(r, editRng.int(1, 8)), 'atk', editRng.pick([-500, -100, 100, 500])) };
    } else if (r.slots.length) res = { ok: true, recipe: removeSlot(r, slot % r.slots.length) };
    if (!res) continue;
    if (!res.ok) {
      rejected++;
      if (!res.error || /undefined|NaN/.test(res.error)) fail(`편집 거부 메시지 오류: "${res.error}"`);
      continue;
    }
    edits++;
    r = res.recipe;
    const v = validateRecipe(r);
    const bad = v.errors.filter((e) => !allowed(e));
    if (bad.length) {
      fail(`편집 후 규칙 위반: ${bad[0]} :: ${JSON.stringify(r)}`);
      break;
    }
    compileRecipe(r);
  }
}
console.log(`✔ 각인 화면 편집 연산 ${edits}회 적용 · ${rejected}회 거부 (규칙 위반 0)`);

// 헤드리스 전투
const ch = getCharacter('inscriber');
const GAMES = Math.max(40, Math.floor(N / 20));
let stalls = 0;
let wins = 0;
let played = 0;
for (let g = 0; g < GAMES; g++) {
  const enemy = ENEMIES[g % ENEMIES.length];
  const deck = [...ch.starterDeck];
  for (let k = 0; k < 4; k++) deck.push(registerInscribed(recipes[(g * 4 + k) % recipes.length]).id);
  try {
    const b = new Battle({
      seed: `INSC${g}`,
      floor: 1,
      enemyId: enemy.id,
      enemyLp: scaledEnemyLp(enemy, 1),
      player: { name: ch.name, lp: ch.lp, maxLp: ch.lp, energy: ch.energy, draw: ch.draw, deck: deck.map(getCardDef) },
    });
    b.runUntilIdle();
    let turns = 0;
    while (!b.isOver() && turns < 60) {
      autoPlayTurnSync(b);
      b.runUntilIdle();
      turns++;
    }
    if (!b.isOver()) stalls++;
    if (b.state.winner === 'player') wins++;
    for (const [id, n] of Object.entries(b.state.stats.playsByCard)) if (id.startsWith('insc_')) played += n;
    if (b.state.chain.length > 0) fail(`체인 잔류: game ${g}`);
  } catch (e) {
    fail(`전투 예외 game ${g}: ${(e as Error).stack}`);
  }
}
console.log(`✔ 각인 카드 덱 전투 ${GAMES}판 · 승 ${wins} · 교착 ${stalls} · 각인 카드 사용 ${played}회`);
if (played === 0) fail('자동 플레이어가 각인 카드를 한 번도 쓰지 않았다');

if (failures > 0) {
  console.error(`✘ 실패 ${failures}건`);
  process.exit(1);
}
console.log('✔ 각인 퍼즈 테스트 통과');
