// 서버 로직 자동 점검: node tools/smoke.js
// 가짜 접속 두 개로 접속 → 채굴/설치 → 제작 → 적 처치 → 피격/사망/잔불 회수 → 보스 깨우기까지 확인한다.
'use strict';
const os = require('os'), path = require('path'), fs = require('fs');
const assert = require('assert');
const AF = require('../shared/core.js');
const { Game } = require('../server/game.js');
const Store = require('../server/storage.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emberdeep-'));
const game = new Game(new Store(dir), { seed: 12345 });
const T = AF.TILE, P = AF.P;
const fake = (name) => {
  const c = { ip: 'test', inbox: [], send(m) { c.inbox.push(m); }, sendRaw(s) { c.inbox.push(JSON.parse(s)); } };
  game.onMessage(c, { t: 'join', name });
  return c;
};
const last = (c, t) => [...c.inbox].reverse().find((m) => m.t === t);
const tick = (n = 1) => { for (let i = 0; i < n; i++) game.tick(0.05); };

const a = fake('알파'), b = fake('베타');
assert(last(a, 'welcome'), 'welcome 수신');
assert(last(b, 'welcome'), '두 번째 플레이어 welcome');
const dup = fake('알파');
assert.strictEqual(last(dup, 'err').m.includes('접속 중'), true, '중복 이름 거부');
const pa = a.player, pb = b.player;

// 청크 요청
game.onMessage(a, { t: 'chunks', l: [-1, 0, 1] });
assert(a.inbox.filter((m) => m.t === 'chunk').length === 3, '청크 응답');

// 스냅샷에 상대 플레이어가 보인다
tick(2);
const snap = last(a, 's');
assert(snap.p.some((p) => p.n === '베타'), '스냅샷에 다른 플레이어');

// 채굴: 발밑 흙/잔디
const tx = Math.floor((pa.x + 5) / T), ty = Math.floor((pa.y + P.h + 1) / T);
const before = game.world.get(tx, ty);
assert(before !== 0, '발밑이 비어있지 않음');
game.onMessage(a, { t: 'mine', x: tx, y: ty });
assert.strictEqual(game.world.get(tx, ty), 0, '채굴 후 공기');
tick(1);
assert(AF.invCount(pa.d.inv, 'dirt') === 1, '흙 획득');
// 멀리 있는 블록은 거부
const far = game.world.get(tx + 40, ty + 2);
game.onMessage(a, { t: 'mine', x: tx + 40, y: ty + 2 });
assert.strictEqual(game.world.get(tx + 40, ty + 2), far, '먼 블록 채굴 거부');
// 설치: 다시 메우기
const slot = pa.d.inv.findIndex((it) => it && it.id === 'dirt');
game.onMessage(a, { t: 'place', x: tx, y: ty, s: slot });
assert.strictEqual(game.world.get(tx, ty), AF.B.dirt, '흙 설치');
game.onMessage(b, { t: 'chunks', l: [Math.floor(tx / AF.CW)] });
game.onMessage(a, { t: 'mine', x: tx, y: ty });
assert(b.inbox.some((m) => m.t === 'tile' && m.x === tx && m.id === 0), '타일 변경이 구독 중인 다른 플레이어에게 전달');
game.onMessage(a, { t: 'place', x: tx, y: ty, s: pa.d.inv.findIndex((it) => it && it.id === 'dirt') });

// 제작
AF.invAdd(pa.d.inv, 'log', 3);
const rPlanks = AF.recipes.findIndex((r) => r.out === 'planks');
game.onMessage(a, { t: 'craft', r: rPlanks });
assert.strictEqual(AF.invCount(pa.d.inv, 'planks'), 4, '판자 제작');
const rPick = AF.recipes.findIndex((r) => r.out === 'wood_pick');
game.onMessage(a, { t: 'craft', r: rPick });
assert.strictEqual(AF.invCount(pa.d.inv, 'wood_pick'), 0, '작업대 없이 곡괭이 제작 불가');

// 적 처치 → 잔불 분배
const e = game.spawnEnemy('hollow', pa.x + 16, pa.y);
pa.d.sel = 0;
let hits = 0;
for (let q = 1; e.hp > 0 && q < 40; q++) { game.onMessage(a, { t: 'hit', e: e.id, k: 'light', q }); hits++; game.onMessage(b, { t: 'hit', e: e.id, k: 'light', q }); }
assert(!game.enemies.has(e.id), '망자 처치');
assert(pa.d.embers > 0 && pb.d.embers > 0, '참여자 모두 잔불 획득');
console.log(`망자 처치: ${hits}타, 잔불 ${pa.d.embers}`);

// 중복 타격 방지
const e2 = game.spawnEnemy('fallen_knight', pa.x + 16, pa.y);
const hp0 = e2.hp;
game.onMessage(a, { t: 'hit', e: e2.id, k: 'light', q: 999 });
game.onMessage(a, { t: 'hit', e: e2.id, k: 'light', q: 999 });
assert.strictEqual(hp0 - e2.hp, Math.round(AF.items.broken_sword.weapon.light.dmg), '같은 공격은 한 번만');

// 적 공격 → 피격 판정 (aid 검증)
e2.target = pa; e2.st = 'windup'; e2.atk = 0; e2.stT = 10; e2.cd = 0;
tick(1);
assert.strictEqual(e2.st, 'active', '예고 → 판정 전환');
const hpBefore = pa.d.hp;
game.onMessage(a, { t: 'hurt', e: e2.id, d: e2.aid });
game.onMessage(a, { t: 'hurt', e: e2.id, d: e2.aid });
assert(pa.d.hp < hpBefore, '피격 데미지');
assert.strictEqual(hpBefore - pa.d.hp, Math.round(AF.enemies.fallen_knight.attacks[0].dmg * e2.mul), '같은 공격은 한 번만 피격');
game.onMessage(a, { t: 'hurt', e: e2.id, d: 123456 });

// 패리 → 경직 → 치명타
e2.st = 'windup'; e2.stT = 10; tick(1);
game.onMessage(b, { t: 'parry', e: e2.id, d: e2.aid });
assert.strictEqual(e2.st, 'stun', '패리 성공 시 경직');
const hp1 = e2.hp;
game.onMessage(b, { t: 'hit', e: e2.id, k: 'light', q: 5000 });
assert.strictEqual(hp1 - e2.hp, Math.round(AF.items.broken_sword.weapon.light.dmg * 3), '치명타 3배');

// 회복
pa.d.hp = 30;
game.onMessage(a, { t: 'heal' });
assert(pa.d.hp > 30 && pa.d.flasks === 2, '잔불 병 회복');

// 사망 → 잔불 떨굼 → 부활 → 회수
const em = pa.d.embers;
game.damagePlayer(pa, 9999);
assert(pa.dead && pa.d.embers === 0 && pa.d.lost && pa.d.lost.n === em, '사망 시 잔불 떨굼');
const lost = pa.d.lost;
tick(85);
assert(!pa.dead && pa.d.hp === AF.playerStats(pa.d.lv).maxHp && pa.d.flasks === pa.d.maxFlasks, '부활');
pa.x = lost.x - P.w / 2; pa.y = lost.y + 6 - P.h;
tick(1);
assert(pa.d.embers === em && !pa.d.lost, '잔불 회수');

// 제단 휴식 + 레벨업
const sx = AF.SPAWN_X, sy = game.world.surfaceY(sx);
pa.x = sx * T; pa.y = sy * T - P.h - 0.01;
game.onMessage(a, { t: 'rest' });
assert(last(a, 'rested'), '제단 휴식');
pa.d.embers = 5000;
game.onMessage(a, { t: 'lvl', s: 'vig' });
assert.strictEqual(pa.d.lv.vig, 2, '레벨업');

// 적 AI 시뮬레이션: 망자가 플레이어에게 다가와 공격을 시작하는가
game.enemies.clear();
pb.x = pa.x; pb.y = pa.y;
const h = game.spawnEnemy('hollow', pa.x + 80, pa.y);
let attacked = false;
for (let i = 0; i < 200 && !attacked; i++) { tick(1); if (h.st === 'windup' || h.st === 'active') attacked = true; }
assert(attacked, '망자가 접근해서 공격 개시');

// 원거리/비행/점프형/보스 AI 가 예외 없이 동작
for (const type of ['bone_archer', 'ash_bat', 'cave_slime']) game.spawnEnemy(type, pa.x + 100, pa.y - 20);
tick(200);

// 보스: 보스 방에 들어가면 깨어난다
const A = AF.ARENA;
game.bossCooldown = 0;
pa.x = (A.x + 4) * T; pa.y = (A.y + A.h) * T - P.h - 0.01;
tick(25);
const boss = game.enemies.get(game.bossId);
assert(boss, '보스 생성');
assert(boss.st !== 'dormant', '보스 기상');
for (let i = 0; i < 300; i++) tick(1);
console.log(`보스 상태: ${boss.st}, 체력 ${boss.hp}/${boss.maxHp}, 투사체 ${game.projs.size}`);
// 보스 처치
for (let q = 10000; game.enemies.has(boss.id) && q < 10600; q++) { boss.hp = Math.min(boss.hp, 30); game.onMessage(a, { t: 'hit', e: boss.id, k: 'heavy', q }); }
assert(!game.enemies.has(boss.id), '보스 처치');
assert(AF.invCount(pa.d.inv, 'warden_heart') === 1, '보스 보상');
const hs = pa.d.inv.findIndex((it) => it && it.id === 'warden_heart');
game.onMessage(a, { t: 'use', s: hs });
assert.strictEqual(pa.d.maxFlasks, 4, '심장 사용 → 병 +1');

// 스폰 시스템
game.enemies.clear();
pa.x = 0; pa.y = 120 * T; pb.x = 0; pb.y = 120 * T;
for (let i = 0; i < 400; i++) tick(1);
console.log(`지하 스폰: ${game.enemies.size}마리 (${[...game.enemies.values()].map((e) => e.type).join(', ')})`);

// 저장/불러오기
game.save();
const g2 = new Game(new Store(dir), {});
assert.strictEqual(g2.world.seed, 12345, '시드 저장');
assert.strictEqual(g2.world.get(tx, ty), AF.B.dirt, '블록 변경 저장');
assert(g2.saved['알파'].lv.vig === 2, '플레이어 저장');

game.leave(a); game.leave(b);
fs.rmSync(dir, { recursive: true, force: true });
console.log('✔ 모든 점검 통과');
