// 잿불 심연 (Emberdeep) — 공용 코어
// 서버(Node)와 브라우저가 같은 파일을 그대로 사용한다.
// 여기에는 상수, 결정적 노이즈, 콘텐츠 레지스트리, 전투/인벤토리 공식이 있다.
(function (root) {
  'use strict';
  const AF = {};

  // ── 기본 상수 ──
  AF.TILE = 16;        // 타일 한 칸의 픽셀 크기
  AF.CW = 32;          // 청크 가로 타일 수
  AF.WH = 160;         // 월드 세로 타일 수
  AF.TICK = 20;        // 서버 틱(Hz)
  AF.DAY_LEN = 720;    // 낮/밤 한 바퀴(초)
  AF.INV = 36;         // 인벤토리 칸 수 (0~8 = 핫바)
  AF.VIEW_X = 70;      // 엔티티를 보내주는 가로 반경(타일)
  AF.VIEW_Y = 45;      // 세로 반경(타일)

  // ── 결정적 해시/노이즈 (Math.sin 등 엔진마다 다를 수 있는 함수는 쓰지 않는다) ──
  function hash(x, y, s) {
    let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  AF.hash = hash;
  AF.lerp = lerp;
  AF.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  AF.noise1 = (x, s) => {
    const i = Math.floor(x);
    return lerp(hash(i, 0, s), hash(i + 1, 0, s), smooth(x - i));
  };
  AF.noise2 = (x, y, s) => {
    const ix = Math.floor(x), iy = Math.floor(y), u = smooth(x - ix), v = smooth(y - iy);
    return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), u), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), u), v);
  };
  AF.fbm1 = (x, s, oct) => {
    let sum = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { sum += amp * AF.noise1(x * f, s + i * 131); norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  };
  AF.fbm2 = (x, y, s, oct) => {
    let sum = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) { sum += amp * AF.noise2(x * f, y * f, s + i * 131); norm += amp; amp *= 0.5; f *= 2; }
    return sum / norm;
  };

  // ── 콘텐츠 레지스트리: 새 블록/아이템/레시피/적은 content.js 에서 define* 한 줄로 추가 ──
  AF.blocks = [];       // 숫자 id → 블록 정의
  AF.B = {};            // 이름 → 숫자 id
  AF.items = {};        // 아이템 id → 정의
  AF.recipes = [];
  AF.enemies = {};
  AF.spawnTable = [];

  AF.defineBlock = function (name, p) {
    if (AF.blocks.length >= 255) throw new Error('블록은 255개까지 정의할 수 있습니다');
    const id = AF.blocks.length;
    const b = Object.assign({
      id, name, label: name, solid: true, hardness: 1, tool: null, tier: 0,
      drop: name, dropChance: 1, light: 0, color: '#888888', tex: 'noise',
    }, p);
    AF.blocks.push(b);
    AF.B[name] = id;
    if (b.item !== false && b.drop === name) AF.defineItem(name, { label: b.label, place: name, icon: { block: name } });
    return b;
  };
  AF.defineItem = function (id, p) {
    AF.items[id] = Object.assign({ id, label: id, stack: 99 }, p);
    if (AF.items[id].weapon || AF.items[id].tool) AF.items[id].stack = 1;
    return AF.items[id];
  };
  AF.defineRecipe = (r) => { r.n = r.n || 1; AF.recipes.push(r); return r; };
  AF.defineEnemy = (id, p) => (AF.enemies[id] = Object.assign({ id, poise: 20, cooldown: 0.8, embers: 10, drops: [] }, p));
  AF.defineSpawn = (s) => AF.spawnTable.push(Object.assign({ weight: 1, minDepth: -999, maxDepth: 999 }, s));

  // ── 플레이어 움직임/전투 상수 ──
  AF.P = {
    w: 10, h: 28,
    walk: 140, sprint: 215, jump: 470, gravity: 1600, maxFall: 980,
    rollTime: 0.48, rollSpeed: 300, iStart: 0.03, iEnd: 0.36, rollCost: 20,
    sprintCost: 20, staRegen: 48, staDelay: 0.55,
    parryTime: 0.5, parryStart: 0.02, parryEnd: 0.22, parryCost: 12,
    healTime: 1.1, hurtTime: 0.38, hurtInvuln: 0.6,
    reach: 6,            // 채굴/설치 거리(타일)
    climb: 110,
  };
  AF.playerStats = (lv) => ({
    maxHp: 100 + (lv.vig - 1) * 12,
    maxSta: 100 + (lv.end - 1) * 7,
    dmgMul: 1 + (lv.str - 1) * 0.05,
    heal: 0.45,
  });
  AF.levelOf = (lv) => lv.vig + lv.end + lv.str - 2;
  AF.levelCost = (level) => Math.floor(120 * Math.pow(1.13, level - 1));

  AF.FIST = {
    reach: 14, height: 18, crit: 2,
    light: { dmg: 5, sta: 10, windup: 0.12, active: 0.08, recovery: 0.18, lunge: 60, poise: 4 },
    heavy: { dmg: 9, sta: 18, windup: 0.3, active: 0.1, recovery: 0.3, lunge: 90, poise: 8 },
  };
  AF.weaponOf = (id) => (id && AF.items[id] && AF.items[id].weapon) || AF.FIST;

  // 공격 판정 상자: 몸 중심(cx)에서 바라보는 방향으로 뻗는다. box = {x, y, w, h}
  AF.attackBox = (cx, top, f, box) => ({ x: f > 0 ? cx + box.x : cx - box.x - box.w, y: top + box.y, w: box.w, h: box.h });
  AF.playerAttackBox = (x, y, f, weapon, kind) => {
    const r = weapon.reach * (kind === 'heavy' ? 1.15 : 1);
    return AF.attackBox(x + AF.P.w / 2, y, f, { x: -2, y: AF.P.h - weapon.height - 4, w: r + 8, h: weapon.height + 4 });
  };
  AF.overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  // ── 채굴 ──
  AF.mineTime = (b, item) => {
    if (!b || b.hardness < 0) return Infinity;
    let t = b.hardness;
    const tool = item && item.tool;
    if (b.tool && tool && tool.type === b.tool) t /= tool.speed;
    else if (b.tool && b.tier > 0) t *= 3;
    return Math.max(0.05, t);
  };
  AF.canHarvest = (b, item) => !(b.tier > 0) || !!(item && item.tool && item.tool.type === b.tool && item.tool.tier >= b.tier);

  // ── 인벤토리 (배열 [{id, n} | null]) ──
  AF.newInv = () => new Array(AF.INV).fill(null);
  AF.invCount = (inv, id) => inv.reduce((s, it) => s + (it && it.id === id ? it.n : 0), 0);
  AF.invAdd = (inv, id, n) => {
    const def = AF.items[id];
    if (!def) return n;
    const max = def.stack;
    for (let i = 0; i < inv.length && n > 0; i++) {
      const it = inv[i];
      if (it && it.id === id && it.n < max) { const k = Math.min(n, max - it.n); it.n += k; n -= k; }
    }
    for (let i = 0; i < inv.length && n > 0; i++) {
      if (!inv[i]) { const k = Math.min(n, max); inv[i] = { id, n: k }; n -= k; }
    }
    return n; // 남은 개수 (0이면 전부 들어감)
  };
  AF.invRemove = (inv, id, n) => {
    for (let i = inv.length - 1; i >= 0 && n > 0; i--) {
      const it = inv[i];
      if (it && it.id === id) { const k = Math.min(n, it.n); it.n -= k; n -= k; if (it.n <= 0) inv[i] = null; }
    }
    return n === 0;
  };
  AF.canCraft = (inv, r) => Object.keys(r.in).every((k) => AF.invCount(inv, k) >= r.in[k]);
  AF.nearStation = (world, tx, ty, station, rad) => {
    for (let y = ty - rad; y <= ty + rad; y++) for (let x = tx - rad; x <= tx + rad; x++) {
      const b = AF.blocks[world.get(x, y)];
      if (b && b.station === station) return true;
    }
    return false;
  };
  AF.nearInteract = (world, tx, ty, kind, rad) => {
    for (let y = ty - rad; y <= ty + rad; y++) for (let x = tx - rad; x <= tx + rad; x++) {
      const b = AF.blocks[world.get(x, y)];
      if (b && b.interact === kind) return { x, y };
    }
    return null;
  };

  // 하루 시간(0~1) → 하늘 밝기(0~15). 0.0 = 아침, 0.5 = 해질녘 직전, 0.75 = 한밤
  AF.skyLight = (t) => {
    const d = (t % 1 + 1) % 1;
    if (d < 0.55) return 15;
    if (d < 0.62) return Math.round(lerp(15, 4, (d - 0.55) / 0.07));
    if (d < 0.93) return 4;
    return Math.round(lerp(4, 15, (d - 0.93) / 0.07));
  };
  AF.isNight = (t) => AF.skyLight(t) < 9;

  if (typeof module !== 'undefined' && module.exports) module.exports = AF;
  else root.AF = AF;
})(this);
