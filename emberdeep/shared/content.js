// 잿불 심연 — 게임 콘텐츠 정의
// 블록/아이템/레시피/적/스폰 규칙은 전부 여기 데이터로 정의된다.
// 새 콘텐츠를 추가할 때는 이 파일에 define* 를 한 줄 추가하면 서버와 클라이언트에 동시에 반영된다.
// (주의: 블록은 숫자 id 로 저장되므로 기존 블록 순서를 바꾸지 말고 항상 맨 뒤에 추가할 것)
(function () {
  'use strict';
  const AF = typeof module !== 'undefined' && module.exports ? require('./core.js') : window.AF;
  const { defineBlock, defineItem, defineRecipe, defineEnemy, defineSpawn } = AF;

  // ═════════════ 블록 ═════════════
  // hardness: 맨손 채굴 시간(초), -1 = 파괴 불가 / tool+tier: 해당 등급 곡괭이가 있어야 드롭
  // tex: textures.js 의 텍스처 스타일 / light: 0~15 발광
  defineBlock('air', { label: '공기', solid: false, hardness: 0, drop: null, item: false, color: null, tex: 'none' });
  defineBlock('grass', { label: '잔디', hardness: 0.6, drop: 'dirt', color: '#6b5a3a', top: '#5d8a3c', tex: 'grass' });
  defineBlock('dirt', { label: '흙', hardness: 0.5, color: '#6b4a2f', tex: 'noise' });
  defineBlock('stone', { label: '돌', hardness: 1.4, tool: 'pick', tier: 1, color: '#6d6c70', tex: 'stone' });
  defineBlock('deepslate', { label: '심층암', hardness: 2.4, tool: 'pick', tier: 1, drop: 'stone', color: '#3d3c48', tex: 'stone' });
  defineBlock('log', { label: '통나무', solid: false, hardness: 1.2, color: '#6e4b2c', tex: 'log' });
  defineBlock('leaves', { label: '나뭇잎', solid: false, hardness: 0.2, drop: 'stick', dropChance: 0.25, color: '#3c6a2c', tex: 'leaves' });
  defineBlock('planks', { label: '나무 판자', hardness: 1.0, color: '#9c7445', tex: 'planks' });
  defineBlock('coal_ore', { label: '석탄 광석', hardness: 1.8, tool: 'pick', tier: 1, drop: 'coal', color: '#6d6c70', ore: '#18181b', tex: 'ore' });
  defineBlock('iron_ore', { label: '철 광석', hardness: 2.6, tool: 'pick', tier: 2, color: '#6d6c70', ore: '#d1a47c', tex: 'ore' });
  defineBlock('ember_ore', { label: '잔불 광맥', hardness: 3.4, tool: 'pick', tier: 3, drop: 'ember_crystal', color: '#3d3c48', ore: '#ff7b2e', light: 7, tex: 'ore' });
  defineBlock('bedrock', { label: '기반암', hardness: -1, drop: null, item: false, color: '#17171c', tex: 'stone' });
  defineBlock('ruin_brick', { label: '고대 벽돌', hardness: -1, drop: null, item: false, color: '#4b4139', tex: 'brick' });
  defineBlock('brick', { label: '석재 벽돌', hardness: 2.0, tool: 'pick', tier: 1, color: '#7f776b', tex: 'brick' });
  defineBlock('torch', { label: '횃불', solid: false, hardness: 0.05, light: 14, color: '#ffb347', tex: 'torch' });
  defineBlock('ladder', { label: '사다리', solid: false, climb: true, hardness: 0.4, color: '#9c7445', tex: 'ladder' });
  defineBlock('workbench', { label: '작업대', solid: false, hardness: 1.0, station: 'workbench', color: '#8a6238', tex: 'workbench' });
  defineBlock('furnace', { label: '화로', solid: false, hardness: 2.0, tool: 'pick', tier: 1, station: 'furnace', light: 6, color: '#56545a', tex: 'furnace' });
  defineBlock('shrine', { label: '잔불 제단', solid: false, hardness: 3.0, tool: 'pick', tier: 1, light: 12, interact: 'shrine', color: '#b05a24', tex: 'shrine' });
  defineBlock('old_shrine', { label: '오래된 제단', solid: false, hardness: -1, drop: null, item: false, light: 12, interact: 'shrine', color: '#b05a24', tex: 'shrine' });
  defineBlock('glass', { label: '유리', hardness: 0.4, color: '#a8d8e8', tex: 'glass' });
  defineBlock('sand', { label: '모래', hardness: 0.5, color: '#c9b37a', tex: 'noise' });

  // ═════════════ 아이템 ═════════════
  // icon: textures.js 가 그리는 픽셀 아이콘 (shape + 색)
  defineItem('stick', { label: '막대기', icon: { shape: 'stick', c: '#9c7445' } });
  defineItem('coal', { label: '석탄', icon: { shape: 'lump', c: '#222226' } });
  defineItem('iron_ingot', { label: '철 주괴', icon: { shape: 'ingot', c: '#d8d8de' } });
  defineItem('ember_crystal', { label: '잔불 결정', icon: { shape: 'crystal', c: '#ff8a3a' } });
  defineItem('bone', { label: '뼛조각', icon: { shape: 'bone', c: '#e8e2cf' } });
  defineItem('warden_heart', {
    label: '파수꾼의 심장', desc: '사용하면 잔불 병의 최대 개수가 1 늘어난다.',
    icon: { shape: 'heart', c: '#ff4d2e' }, use: 'maxFlask',
  });

  // 도구: tool.type = 블록의 tool 과 일치하면 speed 배로 빨리 캔다
  defineItem('wood_pick', { label: '나무 곡괭이', tool: { type: 'pick', tier: 1, speed: 2.2 }, icon: { shape: 'pick', c: '#9c7445' } });
  defineItem('stone_pick', { label: '돌 곡괭이', tool: { type: 'pick', tier: 2, speed: 3.2 }, icon: { shape: 'pick', c: '#8d8c90' } });
  defineItem('iron_pick', { label: '철 곡괭이', tool: { type: 'pick', tier: 3, speed: 5 }, icon: { shape: 'pick', c: '#e2e2ea' } });

  // 무기: light = 약공격, heavy = 강공격 / windup·active·recovery 초 단위 / crit = 패리 후 일격 배율
  defineItem('broken_sword', {
    label: '부러진 직검', desc: '깨어날 때 쥐고 있던 검. 날이 반쯤 사라졌다.',
    icon: { shape: 'sword', c: '#a9a9b3', short: true },
    weapon: {
      reach: 24, height: 22, crit: 3,
      light: { dmg: 11, sta: 14, windup: 0.15, active: 0.1, recovery: 0.22, lunge: 90, poise: 10 },
      heavy: { dmg: 22, sta: 26, windup: 0.4, active: 0.12, recovery: 0.36, lunge: 140, poise: 24 },
    },
  });
  defineItem('iron_sword', {
    label: '철 직검', desc: '균형 잡힌 기사의 검.',
    icon: { shape: 'sword', c: '#e2e2ea' },
    weapon: {
      reach: 32, height: 24, crit: 3,
      light: { dmg: 20, sta: 15, windup: 0.16, active: 0.1, recovery: 0.24, lunge: 95, poise: 14 },
      heavy: { dmg: 40, sta: 28, windup: 0.42, active: 0.12, recovery: 0.38, lunge: 150, poise: 32 },
    },
  });
  defineItem('dagger', {
    label: '도적의 단검', desc: '짧고 빠르다. 패리 후 일격이 특히 치명적이다.',
    icon: { shape: 'dagger', c: '#cfd3dc' },
    weapon: {
      reach: 18, height: 18, crit: 4.5,
      light: { dmg: 12, sta: 9, windup: 0.08, active: 0.08, recovery: 0.13, lunge: 80, poise: 6 },
      heavy: { dmg: 22, sta: 18, windup: 0.24, active: 0.1, recovery: 0.26, lunge: 200, poise: 14 },
    },
  });
  defineItem('greataxe', {
    label: '전쟁 대도끼', desc: '무겁고 느리지만 한 방에 적의 자세를 무너뜨린다.',
    icon: { shape: 'axe', c: '#c9c9d2' },
    weapon: {
      reach: 40, height: 34, crit: 2.5,
      light: { dmg: 36, sta: 26, windup: 0.38, active: 0.14, recovery: 0.42, lunge: 80, poise: 40 },
      heavy: { dmg: 64, sta: 40, windup: 0.72, active: 0.16, recovery: 0.56, lunge: 120, poise: 75 },
    },
  });

  // ═════════════ 레시피 ═════════════
  // at: 근처(4칸)에 있어야 하는 작업 블록
  defineRecipe({ out: 'planks', n: 4, in: { log: 1 } });
  defineRecipe({ out: 'stick', n: 4, in: { planks: 2 } });
  defineRecipe({ out: 'workbench', in: { planks: 6 } });
  defineRecipe({ out: 'torch', n: 4, in: { stick: 1, coal: 1 } });
  defineRecipe({ out: 'ladder', n: 4, in: { stick: 6 } });
  defineRecipe({ out: 'wood_pick', in: { planks: 3, stick: 2 }, at: 'workbench' });
  defineRecipe({ out: 'stone_pick', in: { stone: 3, stick: 2 }, at: 'workbench' });
  defineRecipe({ out: 'furnace', in: { stone: 10 }, at: 'workbench' });
  defineRecipe({ out: 'brick', n: 4, in: { stone: 4 }, at: 'furnace' });
  defineRecipe({ out: 'glass', n: 2, in: { sand: 2 }, at: 'furnace' });
  defineRecipe({ out: 'iron_ingot', in: { iron_ore: 1, coal: 1 }, at: 'furnace' });
  defineRecipe({ out: 'iron_pick', in: { iron_ingot: 3, stick: 2 }, at: 'workbench' });
  defineRecipe({ out: 'iron_sword', in: { iron_ingot: 3, stick: 1 }, at: 'workbench' });
  defineRecipe({ out: 'dagger', in: { iron_ingot: 1, stick: 1, bone: 2 }, at: 'workbench' });
  defineRecipe({ out: 'greataxe', in: { iron_ingot: 6, stick: 2 }, at: 'workbench' });
  defineRecipe({ out: 'shrine', in: { brick: 6, ember_crystal: 2 }, at: 'workbench' });

  // ═════════════ 적 ═════════════
  // ai: server/ai.js 의 행동 이름 / look: 클라이언트 렌더러 이름
  // attacks[].box: 몸 중심 기준 앞쪽으로 뻗는 판정 {x, y, w, h}
  // range/minRange: 이 거리(px)일 때 해당 공격 선택 / parry:false = 패리 불가 / next: 연계 공격
  defineEnemy('hollow', {
    label: '잿빛 망자', hp: 45, w: 12, h: 28, speed: 70, sight: 13, embers: 25, poise: 20, ai: 'melee', look: 'hollow',
    drops: [{ item: 'bone', chance: 0.3 }],
    attacks: [
      { name: 'slash', range: 28, windup: 0.55, active: 0.14, recovery: 0.5, dmg: 16, box: { x: -2, y: 2, w: 30, h: 24 }, lunge: 110 },
      { name: 'lunge', range: 64, minRange: 30, windup: 0.75, active: 0.22, recovery: 0.75, dmg: 22, box: { x: 0, y: 6, w: 24, h: 20 }, lunge: 330 },
    ],
  });
  defineEnemy('cave_slime', {
    label: '동굴 점액', hp: 30, w: 14, h: 10, speed: 60, sight: 10, embers: 15, poise: 8, ai: 'hopper', look: 'slime',
    attacks: [
      { name: 'hop', range: 80, windup: 0.5, active: 0.7, recovery: 0.6, dmg: 12, box: { x: -9, y: -2, w: 18, h: 14 }, jump: { vx: 170, vy: -380 }, parry: false },
    ],
  });
  defineEnemy('bone_archer', {
    label: '해골 궁수', hp: 35, w: 10, h: 28, speed: 62, sight: 18, embers: 35, poise: 12, ai: 'ranged', look: 'skeleton',
    keep: [80, 200], drops: [{ item: 'bone', chance: 0.7, n: 2 }],
    attacks: [
      { name: 'shoot', range: 280, minRange: 40, windup: 0.85, active: 0.05, recovery: 0.7, proj: { type: 'arrow', speed: 340, dmg: 14, g: 320 } },
      { name: 'stab', range: 24, windup: 0.4, active: 0.1, recovery: 0.45, dmg: 10, box: { x: -2, y: 4, w: 24, h: 20 }, lunge: 80 },
    ],
  });
  defineEnemy('ash_bat', {
    label: '잿빛 박쥐', hp: 16, w: 12, h: 10, speed: 95, sight: 14, embers: 12, poise: 4, ai: 'flyer', look: 'bat',
    attacks: [
      { name: 'swoop', range: 100, windup: 0.5, active: 0.45, recovery: 0.6, dmg: 9, box: { x: -8, y: -3, w: 16, h: 16 }, dash: 300, parry: false },
    ],
  });
  defineEnemy('fallen_knight', {
    label: '몰락한 기사', hp: 190, w: 14, h: 32, speed: 82, sight: 16, embers: 260, poise: 60, cooldown: 0.6, ai: 'melee', look: 'knight',
    drops: [{ item: 'iron_ingot', chance: 0.5, n: 2 }],
    attacks: [
      { name: 'slash', range: 34, windup: 0.48, active: 0.13, recovery: 0.4, dmg: 28, box: { x: -2, y: 2, w: 38, h: 28 }, lunge: 140, next: 'slash2', nextChance: 0.65 },
      { name: 'slash2', comboOnly: true, range: 34, windup: 0.32, active: 0.13, recovery: 0.55, dmg: 26, box: { x: -2, y: 2, w: 38, h: 28 }, lunge: 160 },
      { name: 'thrust', range: 80, minRange: 34, windup: 0.85, active: 0.22, recovery: 0.8, dmg: 36, box: { x: 0, y: 10, w: 34, h: 14 }, lunge: 400 },
      { name: 'overhead', range: 40, windup: 1.05, active: 0.14, recovery: 0.9, dmg: 48, box: { x: -6, y: -8, w: 46, h: 40 }, lunge: 60 },
    ],
  });
  defineEnemy('abyss_warden', {
    label: '심연의 파수꾼', hp: 1400, w: 40, h: 56, speed: 95, sight: 40, embers: 6000, poise: 220, cooldown: 0.5,
    ai: 'boss', look: 'warden', boss: true,
    drops: [{ item: 'warden_heart', chance: 1, all: true }, { item: 'ember_crystal', chance: 1, n: 3, all: true }],
    attacks: [
      { name: 'sweep', range: 76, windup: 0.75, active: 0.18, recovery: 0.6, dmg: 40, box: { x: -14, y: 8, w: 96, h: 48 }, lunge: 160 },
      { name: 'slam', range: 64, windup: 1.1, active: 0.12, recovery: 1.0, dmg: 55, box: { x: 0, y: -10, w: 70, h: 66 }, waves: true, parry: false },
      { name: 'leap', range: 340, minRange: 110, windup: 0.6, active: 1.2, recovery: 0.8, dmg: 50, box: { x: -34, y: 24, w: 68, h: 34 }, leap: true, waves: true, parry: false },
      { name: 'nova', phase: 2, range: 90, windup: 1.25, active: 0.25, recovery: 0.9, dmg: 45, box: { x: -80, y: -24, w: 160, h: 92 }, parry: false },
    ],
  });

  // ═════════════ 스폰 규칙 ═════════════
  // depth = 지표면 아래 타일 수 / night: 밤에만 / air: 공중에 스폰
  defineSpawn({ type: 'hollow', maxDepth: 4, night: true, weight: 6 });
  defineSpawn({ type: 'hollow', minDepth: 8, weight: 4 });
  defineSpawn({ type: 'cave_slime', minDepth: 6, maxDepth: 55, weight: 4 });
  defineSpawn({ type: 'ash_bat', minDepth: 10, weight: 3, air: true });
  defineSpawn({ type: 'bone_archer', minDepth: 28, weight: 3 });
  defineSpawn({ type: 'fallen_knight', minDepth: 48, weight: 1 });

  // ═════════════ 고정 구조물 ═════════════
  AF.SPAWN_X = 3;                                   // 시작 제단 x
  AF.ARENA = { x: 300, y: 118, w: 46, h: 16 };      // 보스 방 내부 (타일)
  AF.TUNNEL = { x0: 200 };                          // 고대 통로 입구 x
  AF.BOSS = 'abyss_warden';
  AF.BOSS_RESPAWN = 300;                            // 보스 재등장(초)

  if (typeof module !== 'undefined' && module.exports) module.exports = AF;
})();
