// 잿불 심연 — 적 AI 행동
// content.js 의 적 정의에서 ai: '이름' 으로 고른다. 새 행동은 AI 객체에 함수 하나를 추가하면 된다.
// 모든 공격은 windup(예고) → active(판정) → recover(빈틈) 순서를 따른다. 예고 동안 피하거나 패리하는 것이 핵심.
'use strict';
const AF = require('../shared/core.js');
const T = AF.TILE, P = AF.P;

const ecx = (e) => e.x + e.w / 2;
const ecy = (e) => e.y + e.h / 2;
const pcx = (p) => p.x + P.w / 2;
const pcy = (p) => p.y + P.h / 2;
const approach = (v, to, d) => (v < to ? Math.min(v + d, to) : Math.max(v - d, to));

function curAtk(e) { return e.def.attacks[e.atk]; }

function startAttack(e, atk) {
  e.st = 'windup';
  e.stT = 0;
  e.atk = e.def.attacks.indexOf(atk);
}

function pickAttack(e, g, t) {
  const dx = pcx(t) - ecx(e), dy = pcy(t) - ecy(e), adx = Math.abs(dx), ady = Math.abs(dy);
  const list = e.def.attacks.filter((a) =>
    !a.comboOnly && (a.phase || 1) <= e.phase && adx <= a.range && adx >= (a.minRange || 0) &&
    ady <= (a.vrange || (a.leap ? 140 : a.proj ? 160 : Math.max(36, e.h * 0.9))) &&
    (!a.proj || AF.lineClear(g.world, ecx(e), e.y + 8, pcx(t), pcy(t))));
  return list.length ? list[Math.floor(Math.random() * list.length)] : null;
}

function onActive(e, g, atk) {
  const t = e.target;
  if (atk.lunge) e.vx = atk.lunge * e.f;
  if (atk.jump) { e.vx = atk.jump.vx * e.f; e.vy = atk.jump.vy; }
  if (atk.proj && t) g.spawnProj(e, atk.proj, t);
  if (atk.dash && t) {
    const dx = pcx(t) - ecx(e), dy = pcy(t) - ecy(e), d = Math.hypot(dx, dy) || 1;
    e.vx = (dx / d) * atk.dash; e.vy = (dy / d) * atk.dash;
  }
  if (atk.leap) {
    const dx = t ? pcx(t) - ecx(e) : e.f * 120;
    e.vy = -640;
    e.vx = AF.clamp(dx / ((2 * 640) / P.gravity), -540, 540);
    e.f = Math.sign(dx) || e.f;
  }
  if (atk.waves && !atk.leap) g.spawnWaves(e);
}

// 공격 진행 상태 처리. 공격/경직 중이면 true
function attackPhases(e, g, dt) {
  const fr = Math.max(0, 1 - 9 * dt);
  const m = e.speedMul;
  if (e.st === 'windup') {
    const atk = curAtk(e);
    // 예고 전반부에는 대상을 따라 몸을 돌린다 (후반부엔 고정 → 구르기로 뒤로 돌아가면 빗나감)
    if (e.target && e.stT < atk.windup * m * 0.5) e.f = Math.sign(pcx(e.target) - ecx(e)) || e.f;
    e.vx *= fr; if (e.fly) e.vy *= fr;
    if (e.stT >= atk.windup * m) { e.st = 'active'; e.stT = 0; g.newAid(e); onActive(e, g, atk); }
    return true;
  }
  if (e.st === 'active') {
    const atk = curAtk(e);
    let done;
    if (atk.leap || atk.jump) done = (e.stT > 0.18 && e.onGround) || e.stT >= atk.active;
    else { done = e.stT >= atk.active; e.vx *= Math.max(0, 1 - 3 * dt); }
    if (done) {
      e.st = 'recover'; e.stT = 0;
      if (atk.leap && atk.waves) g.spawnWaves(e);
    }
    return true;
  }
  if (e.st === 'recover') {
    const atk = curAtk(e);
    e.vx *= fr; if (e.fly) e.vy = approach(e.vy, -30, 400 * dt);
    if (e.stT >= atk.recovery * m) {
      const next = atk.next && Math.random() < (atk.nextChance || 0.5) && e.def.attacks.find((a) => a.name === atk.next);
      if (next && e.target) { e.f = Math.sign(pcx(e.target) - ecx(e)) || e.f; startAttack(e, next); }
      else { e.st = 'chase'; e.cd = e.def.cooldown * (0.6 + Math.random() * 0.8); }
    }
    return true;
  }
  if (e.st === 'stagger') { e.vx *= fr; if (e.stT >= 0.6) e.st = 'chase'; return true; }
  if (e.st === 'stun') { e.vx *= fr; if (e.fly) e.vy = approach(e.vy, 60, 300 * dt); if (e.stT >= 2.2) e.st = 'chase'; return true; }
  return false;
}

// 앞에 낭떠러지가 있는가 (배회 중 떨어지지 않기 위함)
function cliffAhead(e, g, dir) {
  const tx = Math.floor((dir > 0 ? e.x + e.w + 2 : e.x - 2) / T), ty = Math.floor((e.y + e.h + 2) / T);
  for (let i = 0; i < 3; i++) if (g.world.isSolid(tx, ty + i)) return false;
  return true;
}

function wander(e, g, dt) {
  e.st = 'idle';
  e.wT -= dt;
  if (e.wT <= 0) { e.wDir = [-1, 0, 0, 1][Math.floor(Math.random() * 4)]; e.wT = 1 + Math.random() * 2.5; }
  if (e.wDir && e.onGround && cliffAhead(e, g, e.wDir)) e.wDir = -e.wDir;
  e.vx = approach(e.vx, e.wDir * e.def.speed * 0.4, 500 * dt);
  if (e.wDir) e.f = e.wDir;
  if (e.hitWall && e.onGround) e.vy = -420;
}

function groundChase(e, g, dt, t) {
  const dx = pcx(t) - ecx(e), dy = pcy(t) - ecy(e), adx = Math.abs(dx);
  e.f = Math.sign(dx) || e.f;
  let want = 0;
  const keep = e.def.keep;
  if (keep) {
    if (adx < keep[0]) want = -Math.sign(dx);
    else if (adx > keep[1]) want = Math.sign(dx);
    if (want && e.onGround && want !== Math.sign(dx) && cliffAhead(e, g, want)) want = 0;
  } else if (adx > 12) want = Math.sign(dx);
  e.vx = approach(e.vx, want * e.def.speed * e.spd, 700 * dt);
  if (e.onGround && ((e.hitWall && want) || (dy < -40 && adx < 60))) e.vy = -470;
}

const AI = {
  // 근접형(및 keep 이 있으면 거리 유지형 원거리)
  melee(e, g, dt) {
    if (attackPhases(e, g, dt)) return;
    const t = (e.target = g.findTarget(e));
    if (!t) return wander(e, g, dt);
    e.st = 'chase';
    if (e.cd <= 0) {
      const a = pickAttack(e, g, t);
      if (a) { e.f = Math.sign(pcx(t) - ecx(e)) || e.f; return startAttack(e, a); }
    }
    groundChase(e, g, dt, t);
  },

  ranged(e, g, dt) { AI.melee(e, g, dt); },

  // 비행형: 중력 없음, 대상 머리 위를 맴돌다 급강하
  flyer(e, g, dt) {
    if (attackPhases(e, g, dt)) return;
    const t = (e.target = g.findTarget(e));
    e.bob = (e.bob || 0) + dt;
    if (!t) {
      e.st = 'idle';
      e.wT -= dt;
      if (e.wT <= 0) { e.wT = 1 + Math.random() * 2; e.wvx = (Math.random() - 0.5) * 80; e.wvy = (Math.random() - 0.5) * 60; }
      e.vx = approach(e.vx, e.wvx || 0, 200 * dt); e.vy = approach(e.vy, e.wvy || 0, 200 * dt);
      if (e.vx) e.f = Math.sign(e.vx);
      return;
    }
    e.st = 'chase';
    const tx = pcx(t) + Math.cos(e.bob * 1.7) * 40, ty = t.y - 34 + Math.sin(e.bob * 2.3) * 12;
    const dx = tx - ecx(e), dy = ty - ecy(e), d = Math.hypot(dx, dy) || 1;
    const sp = e.def.speed * e.spd;
    e.vx = approach(e.vx, (dx / d) * sp, 400 * dt);
    e.vy = approach(e.vy, (dy / d) * sp, 400 * dt);
    e.f = Math.sign(pcx(t) - ecx(e)) || e.f;
    if (e.cd <= 0 && Math.hypot(pcx(t) - ecx(e), pcy(t) - ecy(e)) < e.def.attacks[0].range &&
        AF.lineClear(g.world, ecx(e), ecy(e), pcx(t), pcy(t))) startAttack(e, e.def.attacks[0]);
  },

  // 점프형: 웅크렸다가 대상 쪽으로 뛰어든다
  hopper(e, g, dt) {
    if (attackPhases(e, g, dt)) return;
    const t = (e.target = g.findTarget(e));
    if (e.onGround) e.vx = approach(e.vx, 0, 600 * dt);
    if (!t) {
      e.st = 'idle';
      if (e.onGround && Math.random() < dt * 0.5) { e.f = Math.random() < 0.5 ? -1 : 1; e.vy = -200; e.vx = e.f * 60; }
      return;
    }
    e.st = 'chase';
    const dx = pcx(t) - ecx(e);
    e.f = Math.sign(dx) || e.f;
    if (!e.onGround) return;
    const a = e.cd <= 0 && pickAttack(e, g, t);
    if (a) return startAttack(e, a);
    if (Math.random() < dt * 1.5) { e.vy = -230; e.vx = e.f * 90; }
  },

  // 보스: 보스 방 안의 플레이어만 노린다. 아무도 없으면 체력을 회복하고 잠든다.
  boss(e, g, dt) {
    const inArena = (p) => g.inArena(p.x + P.w / 2, p.y + P.h / 2);
    const any = g.alivePlayers().some(inArena);
    if (!any) {
      if (e.st !== 'dormant') g.resetBoss(e);
      return;
    }
    if (e.st === 'dormant') { g.awakenBoss(e); return; }
    if (e.st === 'roar') { e.vx *= 0.8; if (e.stT >= 1.5) { e.st = 'chase'; e.cd = 0.4; } return; }
    if (e.phase === 1 && e.hp < e.maxHp * 0.5 && e.st !== 'active') {
      e.phase = 2; e.speedMul = 0.78; e.spd = 1.3; e.st = 'roar'; e.stT = 0;
      g.event({ k: 'phase2', x: ecx(e), y: e.y, g: 1 });
      return;
    }
    if (attackPhases(e, g, dt)) return;
    const t = (e.target = g.findTarget(e, inArena));
    if (!t) return;
    e.st = 'chase';
    if (e.cd <= 0) {
      const a = pickAttack(e, g, t);
      if (a) { e.f = Math.sign(pcx(t) - ecx(e)) || e.f; return startAttack(e, a); }
    }
    groundChase(e, g, dt, t);
  },
};

module.exports = AI;
