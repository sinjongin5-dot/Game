// 잿불 심연 — 캐릭터/적 스프라이트 v2
// 각 캐릭터를 별도 버퍼에 그린 뒤 외곽선과 피격 섬광을 입혀 합성한다.
// 팔다리는 관절(허벅지/정강이)로 움직이고, 망토와 깃털은 속도에 따라 휘날린다.
'use strict';
const SPR = (() => {
  const P = AF.P;
  const lerp = AF.lerp, clamp = AF.clamp;
  const ease = (t) => 1 - (1 - t) * (1 - t);
  const bufA = document.createElement('canvas'), bufB = document.createElement('canvas');
  const a = bufA.getContext('2d'), b = bufB.getContext('2d');
  const sway = new Map(); // 망토 흔들림 상태 (엔티티별)
  const now = () => performance.now() / 1000;

  // ── 버퍼 렌더 (외곽선 + 섬광) ──
  function buffered(ctx, scale, x, footY, hw, top, bottom, draw, opt = {}) {
    const pad = 4;
    const BW = Math.ceil(hw * 2 * scale) + pad * 2, BH = Math.ceil((bottom - top) * scale) + pad * 2;
    if (bufA.width < BW || bufA.height < BH) {
      bufA.width = bufB.width = Math.max(bufA.width, BW);
      bufA.height = bufB.height = Math.max(bufA.height, BH);
    }
    a.setTransform(1, 0, 0, 1, 0, 0);
    a.clearRect(0, 0, BW, BH);
    a.setTransform(scale, 0, 0, scale, pad + hw * scale, pad - top * scale);
    a.imageSmoothingEnabled = false;
    draw(a);
    a.setTransform(1, 0, 0, 1, 0, 0);
    if (opt.flash) {
      a.globalCompositeOperation = 'source-atop';
      a.fillStyle = opt.flash;
      a.fillRect(0, 0, BW, BH);
      a.globalCompositeOperation = 'source-over';
    }
    const o = Math.max(1, Math.round(scale * 0.6));
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, BW, BH);
    for (const [ox, oy] of [[-o, 0], [o, 0], [0, -o], [0, o]]) b.drawImage(bufA, 0, 0, BW, BH, ox, oy, BW, BH);
    b.globalCompositeOperation = 'source-in';
    b.fillStyle = opt.outline || 'rgba(8,6,8,0.92)';
    b.fillRect(0, 0, BW, BH);
    b.globalCompositeOperation = 'source-over';
    const dx = x - hw - pad / scale, dy = footY + top - pad / scale;
    const al = ctx.globalAlpha;
    ctx.globalAlpha = al * (opt.alpha == null ? 1 : opt.alpha);
    ctx.drawImage(bufB, 0, 0, BW, BH, dx, dy, BW / scale, BH / scale);
    ctx.drawImage(bufA, 0, 0, BW, BH, dx, dy, BW / scale, BH / scale);
    ctx.globalAlpha = al;
  }

  // 발밑 그림자 (땅까지의 거리에 따라 작아진다)
  function shadow(ctx, cx, footY, w) {
    if (!G.world) return;
    const tx = Math.floor(cx / 16);
    let gy = null;
    for (let ty = Math.floor((footY - 2) / 16); ty < Math.floor(footY / 16) + 6; ty++) if (G.world.isSolid(tx, ty)) { gy = ty * 16; break; }
    if (gy === null) return;
    const h = Math.max(0, gy - footY), k = clamp(1 - h / 90, 0, 1);
    if (k <= 0) return;
    ctx.fillStyle = `rgba(0,0,0,${0.35 * k})`;
    ctx.beginPath(); ctx.ellipse(cx, gy, w * (0.5 + k * 0.5), 2.2 * k + 0.6, 0, 0, Math.PI * 2); ctx.fill();
  }

  // ── 공용 그리기 도구 ──
  const lg = (c, x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  function limb(c, x, y, a1, a2, l1, l2, w, col1, col2, foot) {
    c.save();
    c.translate(x, y); c.rotate(a1);
    c.fillStyle = col1; c.fillRect(-w / 2, -0.5, w, l1 + 1);
    c.translate(0, l1); c.rotate(a2);
    c.fillStyle = col2; c.fillRect(-w / 2, 0, w, l2);
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(-w / 2, 0, w * 0.35, l2);
    if (foot) { c.fillStyle = foot; c.fillRect(-w / 2, l2 - 1.6, w + 2, 2); }
    c.restore();
  }
  function legPose(state, ph) {
    if (state === 'air') return [[-0.7, 1.1], [0.35, 0.5]];
    if (state === 'run') return [[Math.sin(ph) * 0.85, Math.max(0, -Math.cos(ph)) * 1.2 + 0.1], [-Math.sin(ph) * 0.85, Math.max(0, Math.cos(ph)) * 1.2 + 0.1]];
    if (state === 'walk') return [[Math.sin(ph) * 0.55, Math.max(0, -Math.cos(ph)) * 0.7], [-Math.sin(ph) * 0.55, Math.max(0, Math.cos(ph)) * 0.7]];
    if (state === 'crouch') return [[-0.6, 1.2], [0.5, 0.9]];
    return [[-0.1, 0.05], [0.12, 0.02]];
  }
  function updSway(id, vx, vy, f) {
    let s = sway.get(id);
    if (!s) sway.set(id, (s = { v: 0, w: 0, t: 0 }));
    const target = clamp((vx * f) / 200, -0.3, 1.25) + clamp(vy / 600, -0.3, 0.6);
    s.w += (target - s.v) * 0.12; s.w *= 0.8; s.v += s.w;
    s.t = now();
    return s.v;
  }
  function cape(c, x, y, len, wid, sw, col, t) {
    const th = 0.12 + sw * 0.9;
    const bx = x - Math.sin(th) * len, by = y + Math.cos(th) * len;
    const wave = Math.sin(t * 7) * (0.6 + sw * 1.5);
    c.fillStyle = lg(c, x, y, bx, by, [TX.shade(col, 0.42), TX.shade(col, 0.62)]);
    c.beginPath();
    c.moveTo(x - 1.5, y);
    c.lineTo(x + 2.5, y);
    c.quadraticCurveTo(bx + 2 + wave, (y + by) / 2, bx + wid * 0.5 * Math.cos(th), by + wid * 0.5 * Math.sin(th) + wave * 0.5);
    c.lineTo(bx + wid * 0.15, by + 1 + wave);
    c.lineTo(bx - wid * 0.2, by - 0.5);
    c.lineTo(bx - wid * 0.5 * Math.cos(th), by - wid * 0.5 * Math.sin(th) + 1);
    c.quadraticCurveTo(bx - 2, (y + by) / 2, x - 1.5, y);
    c.fill();
  }

  // 무기 각도 (0 = 정면, + = 아래)
  const REST = 0.95;
  function swingPose(name, k, at, combo) {
    let a0 = combo ? 1.9 : -1.9, a1 = combo ? -1.1 : 1.3, thrust = false;
    if (name === 'heavy' || name === 'overhead' || name === 'slam') { a0 = -2.6; a1 = 1.5; }
    if (name === 'lunge' || name === 'thrust' || name === 'stab') thrust = true;
    if (name === 'sweep') { a0 = -2.2; a1 = 1.7; }
    let ang = REST, ext = 0, trail = null;
    if (thrust) {
      if (at < k.windup) { ang = lerp(REST, 0.15, ease(at / k.windup)); ext = -4 * ease(at / k.windup); }
      else if (at < k.windup + k.active) { ang = 0.05; ext = 6; trail = 'thrust'; }
      else { const p = Math.min(1, (at - k.windup - k.active) / k.recovery); ang = lerp(0.05, REST, p); ext = lerp(6, 0, p); }
      return { ang, ext, trail };
    }
    if (at < k.windup) ang = lerp(REST, a0, ease(at / k.windup));
    else if (at < k.windup + k.active) { const p = (at - k.windup) / k.active; ang = lerp(a0, a1, ease(p)); trail = [a0, ang, 1]; }
    else { const p = Math.min(1, (at - k.windup - k.active) / k.recovery); ang = lerp(a1, REST, p * p); if (p < 0.3) trail = [a0, a1, 1 - p / 0.3]; }
    return { ang, ext, trail };
  }

  // 초승달 모양 베기 궤적
  function slash(c, trail, r, col, heavy) {
    if (!trail) return;
    if (trail === 'thrust') {
      c.save(); c.globalCompositeOperation = 'lighter';
      c.fillStyle = lg(c, 0, 0, r + 10, 0, ['rgba(255,240,210,0)', heavy ? 'rgba(255,160,80,0.7)' : 'rgba(255,245,220,0.7)']);
      c.beginPath(); c.moveTo(4, -2.5); c.lineTo(r + 12, 0); c.lineTo(4, 2.5); c.fill();
      c.restore();
      return;
    }
    let [s, e, k] = trail;
    const dir = e >= s ? 1 : -1;
    c.save();
    c.globalCompositeOperation = 'lighter';
    const base = heavy ? [255, 150, 70] : col || [255, 240, 215];
    let fill;
    if (c.createConicGradient) {
      const g = c.createConicGradient(Math.min(s, e), 0, 0);
      const span = Math.abs(e - s) / (Math.PI * 2);
      const tail = `rgba(${base},0)`, head = `rgba(${base},${0.75 * k})`;
      if (dir > 0) { g.addColorStop(0, tail); g.addColorStop(Math.min(1, span), head); }
      else { g.addColorStop(0, head); g.addColorStop(Math.min(1, span), tail); }
      g.addColorStop(Math.min(1, span + 0.001), 'rgba(0,0,0,0)');
      fill = g;
    } else fill = `rgba(${base},${0.4 * k})`;
    c.fillStyle = fill;
    c.beginPath();
    c.arc(0, 0, r + 3, s, e, dir < 0);
    c.arc(0, 0, r * 0.45, e, s, dir > 0);
    c.closePath();
    c.fill();
    c.strokeStyle = `rgba(255,255,255,${0.55 * k})`;
    c.lineWidth = 0.8;
    c.beginPath(); c.arc(0, 0, r + 2.5, lerp(s, e, 0.55), e, dir < 0); c.stroke();
    c.restore();
  }

  // 손에 든 물건 (어깨에서 회전된 좌표계, +x 방향으로 뻗음)
  function heldItem(c, id) {
    const def = id && AF.items[id];
    if (!def) { c.fillStyle = '#6a6c76'; c.fillRect(5, -1.8, 3, 3.6); return 8; }
    if (def.place) { c.drawImage(TX.base[AF.B[def.place]][0], 5, -3, 6, 6); return 9; }
    const shape = def.icon && def.icon.shape, col = (def.icon && def.icon.c) || '#ccc';
    if (shape === 'sword' || shape === 'dagger') {
      const L = def.weapon.reach * 0.82;
      c.fillStyle = '#3a2a1c'; c.fillRect(2, -1.1, 5, 2.2);
      c.fillStyle = '#6a4a2c'; for (let i = 2.5; i < 7; i += 1.5) c.fillRect(i, -1.1, 0.6, 2.2);
      c.fillStyle = '#e0c070'; c.fillRect(1, -1.4, 1.2, 2.8);
      c.fillStyle = '#c8a050'; c.fillRect(7, -3.6, 1.6, 7.2);
      c.fillStyle = '#f0d890'; c.fillRect(7, -3.6, 0.6, 7.2);
      c.fillStyle = lg(c, 0, -1.4, 0, 1.4, ['#ffffff', col, TX.shade(col, 0.55)]);
      c.beginPath(); c.moveTo(8.6, -1.4); c.lineTo(L, -1.2); c.lineTo(L + 3, 0); c.lineTo(L, 1.2); c.lineTo(8.6, 1.4); c.fill();
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(9.5, -0.2, L - 11, 0.5);
      return L + 3;
    }
    if (shape === 'axe') {
      const L = def.weapon.reach * 0.82;
      c.fillStyle = lg(c, 0, -1, 0, 1, ['#8a6238', '#4a321e']); c.fillRect(0, -1.1, L + 2, 2.2);
      c.fillStyle = '#5a5a62'; c.fillRect(L * 0.4, -1.3, 1.2, 2.6); c.fillRect(L - 9, -1.3, 1.2, 2.6);
      c.fillStyle = lg(c, L - 8, -10, L + 4, 6, ['#ffffff', col, TX.shade(col, 0.5)]);
      c.beginPath(); c.moveTo(L - 7, -1); c.lineTo(L - 4, -9); c.quadraticCurveTo(L + 5, -7, L + 3, 2); c.quadraticCurveTo(L + 3, 6, L - 4, 6); c.lineTo(L - 7, 1.5); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.fillRect(L + 2, -6, 0.8, 9);
      return L + 3;
    }
    if (shape === 'pick') {
      c.fillStyle = lg(c, 0, -1, 0, 1, ['#9c7445', '#4a321e']); c.fillRect(1, -1, 14, 2);
      c.fillStyle = TX.shade(col, 0.75);
      c.beginPath(); c.moveTo(12, -8); c.quadraticCurveTo(18, 0, 12, 8); c.lineTo(15.5, 0); c.closePath(); c.fill();
      c.fillStyle = col; c.fillRect(13, -6, 2.2, 12);
      c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect(13, -6, 0.7, 12);
      return 16;
    }
    c.drawImage(TX.icon(id), 4, -5, 10, 10);
    return 10;
  }

  // ═════════════ 플레이어 ═════════════
  function drawPlayer(ctx, scale, o) {
    const w = (o.held && AF.items[o.held] && AF.items[o.held].weapon) || AF.FIST;
    const t = now();
    const sw = updSway('p' + o.id, o.vx || 0, o.vy || 0, o.f);
    shadow(ctx, o.x + P.w / 2, o.y + P.h, 7);
    const flash = o.flash > 0 ? `rgba(255,90,70,${Math.min(0.7, o.flash * 2)})` : o.iflash ? 'rgba(255,255,255,0.25)' : null;
    buffered(ctx, scale, o.x + P.w / 2, o.y + P.h, 50, -62, 6, (c) => {
      c.scale(o.f, 1);
      knight(c, o, w, t, sw);
    }, { flash, alpha: o.alpha });
  }

  function knight(c, o, w, t, sw) {
    const anim = o.anim, at = o.at, col = o.color || '#b8432f';
    if (anim === 'roll') {
      const k = at / P.rollTime;
      c.translate(0, -8);
      c.rotate(k * Math.PI * 2);
      c.fillStyle = TX.shade(col, 0.5); c.beginPath(); c.arc(-1, 0, 8.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = lg(c, -6, -6, 6, 6, ['#c3c6cf', '#6e717b']); c.beginPath(); c.arc(0, 0, 6.3, 0, Math.PI * 2); c.fill();
      c.fillStyle = col; c.fillRect(-2.5, -1.5, 5, 3);
      c.fillStyle = '#b0b3bc'; c.beginPath(); c.arc(3.5, -4, 3.4, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#16161a'; c.fillRect(4, -4.5, 3, 1);
      return;
    }
    if (anim === 'dead') { c.translate(-12, -2); c.rotate(-Math.PI / 2); c.translate(0, 12); }
    if (anim === 'hurt') c.rotate(-0.22);
    const walking = anim === 'walk' || anim === 'run' || o.mining;
    const ph = o.phase || 0;
    const air = anim === 'jump' || anim === 'fall';
    const breathe = !walking && !air ? Math.sin(t * 2.2) * 0.35 : 0;
    const bob = anim === 'walk' ? Math.abs(Math.sin(ph)) * -0.9 : anim === 'run' ? Math.abs(Math.sin(ph)) * -1.4 : 0;
    const lean = anim === 'run' ? 0.12 : 0;
    const heal = anim === 'heal';
    const crouch = heal ? 1.5 : 0;
    const legs = legPose(air ? 'air' : anim === 'run' ? 'run' : anim === 'walk' ? 'walk' : 'idle', ph);
    const metal = '#8f929c', metalD = '#55575f', metalL = '#d0d3db';
    // 망토
    cape(c, -1, -20 + bob + crouch, 16, 7, sw + (air ? 0.4 : 0) + (anim === 'run' ? 0.3 : 0), col, t + (o.id || 0));
    // 뒷다리
    limb(c, -1, -11 + bob + crouch, legs[1][0], legs[1][1], 5.2, 5.4, 3.2, '#3a3b42', '#45474f', '#1e1e22');
    c.save();
    c.translate(0, bob + breathe * 0.3 + crouch);
    c.rotate(lean);
    // 뒷팔
    const backA = walking ? -Math.sin(ph) * 0.6 + 0.2 : 0.25 + breathe * 0.05;
    limb(c, -2.5, -19, backA, -0.3, 4, 4, 2.6, metalD, '#4a4c54', null);
    // 몸통 (갑옷)
    c.fillStyle = lg(c, -5, -21, 5, -11, [metalL, metal, metalD]);
    c.beginPath(); c.moveTo(-5, -21); c.lineTo(4.5, -21); c.lineTo(4, -11); c.lineTo(-4.5, -11); c.closePath(); c.fill();
    // 겉옷 + 문장
    c.fillStyle = lg(c, 0, -19, 0, -6, [TX.shade(col, 1.1), TX.shade(col, 0.7)]);
    c.beginPath(); c.moveTo(-2.2, -19.5); c.lineTo(2.6, -19.5); c.lineTo(3, -6.5); c.lineTo(0.4, -7.5); c.lineTo(-2.6, -6.5); c.closePath(); c.fill();
    c.fillStyle = '#f0c868';
    c.beginPath(); c.moveTo(0.2, -17); c.lineTo(1.6, -15.2); c.lineTo(0.2, -13.4); c.lineTo(-1.2, -15.2); c.fill();
    c.fillStyle = '#3a2618'; c.fillRect(-4.6, -12.2, 9, 1.8);
    c.fillStyle = '#e0c070'; c.fillRect(-0.4, -12.2, 1.6, 1.8);
    // 머리 (투구)
    const hy = -21.5 + breathe * 0.2;
    c.fillStyle = lg(c, -4, hy - 8, 4, hy, [metalL, metal, metalD]);
    c.beginPath(); c.arc(0, hy - 4.2, 4.3, Math.PI, 0); c.lineTo(4.3, hy); c.lineTo(-4.3, hy); c.closePath(); c.fill();
    c.fillStyle = '#121216'; c.fillRect(0.6, hy - 4.6, 3.8, 1.3);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(-2.5, hy - 7.6, 2.5, 0.8);
    c.fillStyle = metalD; c.fillRect(0.4, hy - 2.6, 0.7, 2.2); c.fillRect(2, hy - 2.6, 0.7, 2.2);
    // 깃털 장식
    c.fillStyle = TX.shade(col, 1.05);
    c.beginPath(); c.moveTo(-0.5, hy - 8.4); c.quadraticCurveTo(-5 - sw * 2, hy - 10.5, -9 - sw * 4, hy - 6 + Math.sin(t * 6) * 0.8); c.quadraticCurveTo(-5, hy - 7, -1.5, hy - 7.2); c.fill();
    // 앞다리
    c.restore();
    limb(c, 1, -11 + bob + crouch, legs[0][0], legs[0][1], 5.2, 5.4, 3.3, '#4a4b53', '#5a5c65', '#26262b');
    c.save();
    c.translate(0, bob + breathe * 0.3 + crouch);
    c.rotate(lean);
    // 앞팔 + 무기
    let pose = { ang: REST + breathe * 0.04, ext: 0, trail: null };
    if (anim === 'light' || anim === 'heavy') pose = swingPose(anim, w[anim], at, o.combo);
    else if (anim === 'parry') pose = { ang: at < P.parryEnd ? -0.45 : lerp(-0.45, REST, Math.min(1, (at - P.parryEnd) / 0.2)), ext: 2 };
    else if (heal) pose = { ang: -2.1, ext: -1 };
    else if (o.mining) pose = { ang: -0.6 + Math.sin(t * 18) * 1.0, ext: 0 };
    else if (anim === 'climb') pose = { ang: -1.4 + Math.sin(t * 8) * 0.4, ext: 0 };
    else if (air) pose = { ang: 0.3, ext: 0 };
    else if (walking) pose.ang = REST - Math.sin(ph) * 0.25;
    c.save();
    c.translate(1 + pose.ext, -19);
    if (anim === 'light' || anim === 'heavy') slash(c, pose.trail, w.reach * 0.85 + 5, null, anim === 'heavy');
    c.rotate(pose.ang);
    c.fillStyle = lg(c, 0, -1.6, 0, 1.6, [metalL, metal]); c.fillRect(0, -1.6, 6, 3.2);
    c.fillStyle = metalD; c.fillRect(4.6, -1.9, 2.4, 3.8);
    if (heal) {
      c.fillStyle = 'rgba(255,170,70,0.35)'; c.beginPath(); c.arc(8, 0, 6, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffb347'; c.fillRect(6, -2.2, 4.2, 4.4); c.fillStyle = '#fff1c0'; c.fillRect(6.6, -1.6, 1.4, 2.4);
      c.fillStyle = '#5a3f28'; c.fillRect(10, -1, 1.6, 2);
    } else heldItem(c, o.held);
    c.restore();
    // 어깨 보호대
    c.fillStyle = lg(c, -1, -23, 4, -17, [metalL, metal]);
    c.beginPath(); c.ellipse(1.2, -19.8, 3.4, 2.5, -0.2, 0, Math.PI * 2); c.fill();
    if (anim === 'parry' && at < P.parryEnd) {
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = `rgba(255,246,208,${0.7 - at * 2.5})`;
      c.beginPath(); c.arc(8, -17, 9, -1.3, 1.3); c.lineTo(8, -17); c.fill();
      c.globalCompositeOperation = 'source-over';
    }
    c.restore();
  }

  // ═════════════ 적 ═════════════
  function enemyPose(e, def) {
    const atk = def.attacks[e.a];
    const m = e.m || 1;
    if (!atk || !['windup', 'active', 'recover'].includes(e.s)) return { ang: REST, ext: 0, trail: null, tele: 0 };
    const k = { windup: atk.windup * m, active: atk.active, recovery: atk.recovery * m };
    const at = e.s === 'windup' ? e.tt : e.s === 'active' ? k.windup + e.tt : k.windup + k.active + e.tt;
    const pose = swingPose(atk.name, k, Math.min(at, k.windup + k.active + k.recovery), 0);
    pose.tele = e.s === 'windup' ? clamp(e.tt / k.windup, 0, 1) : 0;
    pose.unparry = atk.parry === false;
    pose.atk = atk;
    return pose;
  }
  function teleFlash(pose) {
    if (!pose.tele || pose.tele < 0.5) return null;
    const p = (pose.tele - 0.5) / 0.5;
    const pulse = 0.25 + Math.abs(Math.sin(p * Math.PI * 2.5)) * 0.35;
    return pose.unparry ? `rgba(255,40,20,${pulse})` : `rgba(255,250,230,${pulse})`;
  }
  // 예고 섬광 (별 모양, 버퍼 밖에서 가산 합성)
  function glint(ctx, x, y, pose, size) {
    if (!pose.tele || pose.tele < 0.3) return;
    const k = (pose.tele - 0.3) / 0.7;
    const col = pose.unparry ? 'rgb(255,60,30)' : 'rgb(255,240,200)';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = size * (0.4 + k * 0.8);
    ctx.globalAlpha = 0.5 + k * 0.5;
    ctx.drawImage(FX.glow(col), x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
    ctx.fillStyle = col;
    ctx.translate(x, y); ctx.rotate(k * 1.2);
    for (let i = 0; i < 2; i++) {
      ctx.rotate(Math.PI / 2 * i);
      ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(0, -r * 0.14); ctx.lineTo(r, 0); ctx.lineTo(0, r * 0.14); ctx.fill();
    }
    ctx.restore();
  }
  function stunMark(ctx, x, y) {
    const t = now();
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const an = t * 4 + (i * Math.PI * 2) / 3;
      ctx.drawImage(FX.glow('rgb(255,80,60)'), x + Math.cos(an) * 8 - 3, y + Math.sin(an) * 2.5 - 3, 6, 6);
    }
    ctx.restore();
    ctx.font = '800 6px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText('치명타 가능', x, y - 6);
    ctx.fillStyle = '#ff6a50'; ctx.fillText('치명타 가능', x, y - 6);
  }

  const PAL = {
    hollow: { skin: '#80766a', cloth: '#4b4036', cloth2: '#3a2f27', eye: '#ffb04a', blade: '#8a7868', len: 22, lean: 0.18 },
    knight: { skin: '#3b3e4a', cloth: '#7a1f1f', cloth2: '#4a1212', eye: '#ff5533', blade: '#c0c3cc', len: 34, lean: 0 },
    skeleton: { skin: '#ddd6c2', cloth: null, eye: '#7fd0ff', blade: '#8a6238', len: 0, lean: 0.06 },
  };

  function humanoid(c, e, def, pal, pose, t) {
    const look = def.look;
    const moving = (e.s === 'chase' || e.s === 'idle') && Math.abs(e.vx || 0) > 8;
    const ph = t * 9 + e.i;
    const legs = legPose(e.s === 'stun' ? 'crouch' : moving ? 'walk' : 'idle', ph);
    const stun = e.s === 'stun';
    if (e.s === 'stagger') c.rotate(-0.28);
    if (stun) c.translate(0, 3);
    c.rotate(pal.lean);
    const sw = updSway('e' + e.i, e.vx || 0, 0, e.f);
    const isK = look === 'knight', isS = look === 'skeleton';
    if (isK) cape(c, -1, -20, 17, 8, sw * 0.8, pal.cloth, t + e.i);
    if (look === 'hollow') {
      // 넝마 조각
      c.fillStyle = pal.cloth2;
      for (let i = 0; i < 3; i++) { const yy = -18 + i * 3; c.beginPath(); c.moveTo(-3, yy); c.lineTo(-7 - sw * 3 - Math.sin(t * 5 + i) , yy + 3); c.lineTo(-3, yy + 2); c.fill(); }
    }
    const legCol = isS ? pal.skin : isK ? '#2a2c35' : TX.shade(pal.skin, 0.75);
    const legW = isS ? 1.6 : 3;
    limb(c, -1, -11, legs[1][0], legs[1][1], 5, 5.4, legW, TX.shade(legCol, 0.75), TX.shade(legCol, 0.75), isK ? '#16161c' : null);
    // 몸통
    if (isS) {
      c.fillStyle = pal.skin; c.fillRect(-0.6, -20, 1.6, 9);
      for (let i = 0; i < 4; i++) { c.fillRect(-3.4, -19 + i * 2.2, 6.8 - i * 0.6, 1); }
      c.fillRect(-3, -12, 6, 1.4);
    } else {
      c.fillStyle = lg(c, -4, -21, 4, -11, isK ? ['#5a5e6c', '#3b3e4a', '#22242c'] : [TX.shade(pal.skin, 1.1), TX.shade(pal.skin, 0.75)]);
      c.beginPath(); c.moveTo(-4.5, -21); c.lineTo(4.2, -21); c.lineTo(3.6, -11); c.lineTo(-4, -11); c.closePath(); c.fill();
      if (pal.cloth) {
        c.fillStyle = lg(c, 0, -19, 0, -5, [pal.cloth, pal.cloth2]);
        if (isK) { c.beginPath(); c.moveTo(-2.4, -19.5); c.lineTo(2.8, -19.5); c.lineTo(3.2, -5.5); c.lineTo(-2.8, -5.5); c.fill(); }
        else { c.beginPath(); c.moveTo(-4.5, -16); c.lineTo(4, -17); c.lineTo(4.6, -7); c.lineTo(2, -8.5); c.lineTo(0, -6); c.lineTo(-2.5, -8); c.lineTo(-5, -7); c.fill(); }
      }
    }
    // 머리
    if (isK) {
      c.fillStyle = lg(c, -4, -31, 4, -21, ['#5a5e6c', '#2a2c35']);
      c.fillRect(-4.2, -29.5, 8.6, 8.5);
      c.fillStyle = '#4a4d58'; c.beginPath(); c.moveTo(-3, -29.5); c.lineTo(-6, -34); c.lineTo(-1.5, -29.5); c.fill();
      c.beginPath(); c.moveTo(2, -29.5); c.lineTo(5, -34); c.lineTo(3.5, -29.5); c.fill();
      c.fillStyle = '#0a0a0e'; c.fillRect(0.4, -26.3, 4, 1.4);
    } else if (isS) {
      c.fillStyle = pal.skin; c.beginPath(); c.arc(0.5, -25, 3.8, 0, Math.PI * 2); c.fill();
      c.fillRect(-1, -22.5, 4.5, 2);
      c.fillStyle = '#1a1614'; c.fillRect(1, -26, 1.6, 1.6); c.fillRect(3.2, -26, 1.2, 1.6); c.fillRect(1.2, -21.6, 2.6, 0.6);
    } else {
      c.fillStyle = lg(c, -3, -28, 3, -21, [TX.shade(pal.skin, 1.1), TX.shade(pal.skin, 0.8)]);
      c.beginPath(); c.arc(0.5, -24.5, 3.6, 0, Math.PI * 2); c.fill();
      c.fillStyle = pal.cloth2; c.beginPath(); c.arc(0, -25.5, 4.2, Math.PI * 0.9, Math.PI * 2.1); c.lineTo(-4.5, -21); c.fill();
      c.fillStyle = '#1a1210'; c.fillRect(1.4, -25.5, 3, 1.8);
    }
    c.fillStyle = pal.eye; c.fillRect(isK ? 2.2 : 2.3, isK ? -26 : -25, 1.4, 1.1);
    // 앞다리
    limb(c, 1, -11, legs[0][0], legs[0][1], 5, 5.4, legW, legCol, legCol, isK ? '#22222a' : null);
    // 팔 + 무기
    c.save();
    c.translate(1 + pose.ext, -19);
    if (isS) {
      const atk = def.attacks[e.a];
      const draw = e.s === 'windup' && atk && atk.proj ? pose.tele : 0;
      c.rotate(-0.1);
      c.fillStyle = pal.skin; c.fillRect(0, -0.8, 6, 1.4);
      c.strokeStyle = '#7a5532'; c.lineWidth = 1.6;
      c.beginPath(); c.arc(4, 0, 9, -1.2, 1.2); c.stroke();
      c.strokeStyle = '#e8e8e8'; c.lineWidth = 0.5;
      const sx = 4 + Math.cos(1.2) * 9;
      c.beginPath(); c.moveTo(sx, -Math.sin(1.2) * 9); c.lineTo(sx - draw * 6, 0); c.lineTo(sx, Math.sin(1.2) * 9); c.stroke();
      if (draw) { c.fillStyle = '#bbb'; c.fillRect(sx - draw * 6, -0.4, 14, 0.8); c.fillStyle = '#ddd'; c.fillRect(sx - draw * 6 + 13, -1, 2, 2); }
    } else {
      const atk = def.attacks[e.a];
      slash(c, pose.trail, pal.len + 6, isK ? [255, 200, 180] : [230, 220, 200], atk && atk.dmg >= 30);
      c.rotate(pose.ang);
      c.fillStyle = isK ? '#3b3e4a' : TX.shade(pal.skin, 0.9); c.fillRect(0, -1.5, 6, 3);
      c.fillStyle = '#3a2a1e'; c.fillRect(5, -1, 4, 2);
      if (isK) { c.fillStyle = '#8a7a5a'; c.fillRect(8.6, -4, 1.6, 8); }
      c.fillStyle = lg(c, 0, -1.4, 0, 1.4, ['#ffffff', pal.blade, TX.shade(pal.blade, 0.5)]);
      c.beginPath(); c.moveTo(10, -1.3); c.lineTo(pal.len + 4, -1); c.lineTo(pal.len + 6, 0); c.lineTo(pal.len + 4, 1); c.lineTo(10, 1.3); c.fill();
      if (look === 'hollow') { c.fillStyle = 'rgba(90,50,30,0.6)'; c.fillRect(14, -1.2, 3, 1.4); c.fillRect(22, 0, 2, 1); }
    }
    c.restore();
  }

  function slime(c, e, def, pose, t) {
    let sx = 1, sy = 1;
    if (e.s === 'windup') { sy = 0.6 + Math.sin(t * 40) * 0.05; sx = 1.3; }
    else if (e.s === 'active') { sy = 1.25; sx = 0.85; }
    else { sy = 1 + Math.sin(t * 5 + e.i) * 0.07; sx = 2 - sy; }
    c.scale(sx, sy);
    c.fillStyle = lg(c, 0, -12, 0, 0, ['rgba(150,190,140,0.95)', 'rgba(70,100,70,0.95)']);
    c.beginPath(); c.moveTo(-8, 0); c.quadraticCurveTo(-9, -11, 0, -11); c.quadraticCurveTo(9, -11, 8, 0); c.closePath(); c.fill();
    c.fillStyle = 'rgba(40,60,40,0.6)'; c.beginPath(); c.arc(-1, -4, 2.5, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(230,255,220,0.75)'; c.fillRect(-5, -9, 3, 1.5); c.fillRect(-6, -7, 1, 2);
    c.fillStyle = '#101410'; c.fillRect(1.5, -6.5, 1.6, 2.4); c.fillRect(4.6, -6.5, 1.6, 2.4);
    c.fillStyle = '#fff'; c.fillRect(1.5, -6.5, 0.7, 0.7); c.fillRect(4.6, -6.5, 0.7, 0.7);
  }

  function bat(c, e, def, pose, t) {
    const flap = e.s === 'windup' ? 0.15 : Math.sin(t * 22 + e.i) * 0.9;
    c.translate(0, -5 + (e.s === 'windup' ? Math.sin(t * 50) * 0.8 : 0));
    for (const side of [-1, 1]) {
      c.fillStyle = side < 0 ? '#2a2026' : '#3a2e34';
      c.beginPath(); c.moveTo(0, -1);
      c.lineTo(side * 5, -4 - flap * 5); c.lineTo(side * 11, -3 - flap * 7);
      c.lineTo(side * 9, 1 - flap * 2); c.lineTo(side * 6.5, 0); c.lineTo(side * 4, 1.5); c.closePath(); c.fill();
      c.strokeStyle = '#18121a'; c.lineWidth = 0.5;
      c.beginPath(); c.moveTo(0, -1); c.lineTo(side * 11, -3 - flap * 7); c.stroke();
    }
    c.fillStyle = lg(c, 0, -4, 0, 4, ['#4a3e44', '#2a2228']); c.beginPath(); c.ellipse(0, 0, 3.8, 4, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#2a2228'; c.beginPath(); c.moveTo(-2, -3); c.lineTo(-2.5, -6); c.lineTo(-0.5, -3.5); c.fill(); c.beginPath(); c.moveTo(1, -3.5); c.lineTo(2.5, -6); c.lineTo(2.6, -3); c.fill();
    c.fillStyle = '#ff4a3a'; c.fillRect(0.8, -1.6, 1.3, 1.2); c.fillRect(2.6, -1.6, 1.1, 1.2);
  }

  function warden(c, e, def, pose, t) {
    const atk = def.attacks[e.a];
    const glowK = e.ph === 2 ? 1 : 0.6;
    const dormant = e.s === 'dormant';
    let crouch = 0;
    if (dormant) crouch = 12;
    else if (atk && atk.leap && e.s === 'windup') crouch = 9 * pose.tele;
    else if (e.s === 'stagger' || e.s === 'stun') crouch = 7;
    else if (e.s === 'roar') crouch = -2;
    c.translate(0, crouch);
    const moving = e.s === 'chase';
    const ph = t * 6;
    const legs = legPose(moving ? 'walk' : dormant ? 'crouch' : 'idle', ph);
    limb(c, -5, -20, legs[1][0], legs[1][1], 10, 10, 8, '#1c1a20', '#1e1c22', '#121014');
    // 몸통
    c.fillStyle = lg(c, -18, -46, 18, -16, ['#46424e', '#2c2a31', '#18171c']);
    c.beginPath(); c.moveTo(-19, -45); c.lineTo(17, -46); c.lineTo(13, -17); c.lineTo(-13, -16); c.closePath(); c.fill();
    c.fillStyle = '#3d3a44';
    c.beginPath(); c.moveTo(-22, -46); c.lineTo(-8, -50); c.lineTo(-6, -41); c.lineTo(-20, -39); c.fill();
    // 균열
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = `rgba(255,120,40,${0.55 * glowK + Math.sin(t * 3) * 0.15})`;
    c.lineWidth = 1.3;
    c.beginPath();
    c.moveTo(-11, -42); c.lineTo(-5, -33); c.lineTo(-9, -22);
    c.moveTo(9, -43); c.lineTo(3, -31); c.lineTo(8, -20);
    if (e.ph === 2) { c.moveTo(-15, -31); c.lineTo(-3, -27); c.moveTo(14, -29); c.lineTo(4, -25); c.moveTo(-6, -46); c.lineTo(-2, -38); }
    c.stroke();
    const charge = atk && atk.name === 'nova' && e.s === 'windup' ? pose.tele * 9 : 0;
    const cr = (dormant ? 2.5 : 4.5 + Math.sin(t * 5)) + charge;
    const g = c.createRadialGradient(0, -33, 0, 0, -33, cr * 2.6);
    g.addColorStop(0, '#fff1c0'); g.addColorStop(0.35, '#ff8a3a'); g.addColorStop(1, 'rgba(255,60,10,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, -33, cr * 2.6, 0, Math.PI * 2); c.fill();
    c.restore();
    limb(c, 5, -20, legs[0][0], legs[0][1], 10, 10, 8.5, '#26242b', '#2a282f', '#16141a');
    // 머리
    const hb = e.s === 'roar' ? -2 + Math.sin(t * 30) : 0;
    c.fillStyle = lg(c, -7, -58, 7, -45, ['#3a3740', '#1e1c22']);
    c.fillRect(-7, -57 + hb, 14, 12);
    c.fillStyle = '#5a5462';
    c.beginPath(); c.moveTo(-6, -55 + hb); c.quadraticCurveTo(-16, -60, -15, -68 + hb); c.lineTo(-9, -54 + hb); c.fill();
    c.beginPath(); c.moveTo(6, -55 + hb); c.quadraticCurveTo(16, -60, 15, -68 + hb); c.lineTo(9, -54 + hb); c.fill();
    c.fillStyle = dormant ? '#4a2818' : '#ffb04a';
    c.fillRect(1, -52 + hb, 4.5, 2); c.fillRect(-4.5, -52 + hb, 3.5, 2);
    if (e.s === 'roar') { c.fillStyle = '#ff6a20'; c.fillRect(-2, -47 + hb, 6, 2); }
    // 망치
    c.save();
    c.translate(13, -39);
    if (pose.trail) slash(c, pose.trail, 52, [255, 150, 70], true);
    c.rotate(dormant ? 1.45 : pose.ang);
    c.fillStyle = '#2c2a31'; c.fillRect(0, -3.5, 10, 7);
    c.fillStyle = lg(c, 0, -2, 0, 2, ['#7a5a40', '#3a2818']); c.fillRect(8, -2, 34, 4);
    c.fillStyle = lg(c, 38, -11, 52, 11, ['#5e5868', '#3a3642', '#1e1c22']); c.fillRect(37, -11, 16, 22);
    c.fillStyle = '#6e6878'; c.fillRect(37, -11, 16, 2);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = `rgba(255,110,30,${0.35 * glowK})`; c.fillRect(39, -7, 12, 14);
    c.restore();
  }

  function drawEnemy(ctx, scale, e) {
    const def = AF.enemies[e.k];
    if (!def) return;
    const t = now();
    const pose = enemyPose(e, def);
    const cx = e.rx + def.w / 2, foot = e.ry + def.h;
    const flash = (G.hitT.get(e.i) || 0) > t - 0.1 ? 'rgba(255,255,255,0.8)' : teleFlash(pose);
    const look = def.look;
    if (look !== 'bat') shadow(ctx, cx, foot, def.w * 0.6);
    if (look === 'warden') {
      buffered(ctx, scale, cx, foot, 80, -115, 8, (c) => { c.scale(e.f, 1); warden(c, e, def, pose, t); }, { flash });
      if (atkIs(e, def, 'nova') && (e.s === 'windup' || e.s === 'active')) {
        const r = e.s === 'windup' ? 20 + pose.tele * 30 : 85;
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(255,90,30,${e.s === 'active' ? 0.85 : 0.35})`;
        ctx.lineWidth = e.s === 'active' ? 7 : 2;
        ctx.beginPath(); ctx.arc(cx, e.ry + def.h / 2, r, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      glint(ctx, cx + e.f * 46, e.ry + 6, pose, 18);
      if (e.s === 'stun') stunMark(ctx, cx, e.ry - 18);
      if (e.ph === 2 && Math.random() < 0.5) FX.add({ x: e.rx + Math.random() * def.w, y: e.ry + Math.random() * def.h, vy: -50, color: 'rgb(255,138,58)', size: 1.5, life: 0.9, kind: 'ember' });
      return;
    }
    if (look === 'slime') {
      buffered(ctx, scale, cx, foot, 16, -20, 4, (c) => { c.scale(e.f, 1); slime(c, e, def, pose, t); }, { flash });
      glint(ctx, cx, e.ry - 4, pose, 7);
    } else if (look === 'bat') {
      buffered(ctx, scale, cx, foot, 16, -20, 6, (c) => { c.scale(e.f, 1); bat(c, e, def, pose, t); }, { flash });
      glint(ctx, cx, e.ry - 6, pose, 7);
    } else {
      const s = def.h / 28;
      buffered(ctx, scale, cx, foot, 52 * s, -62 * s, 5, (c) => { c.scale(e.f * s, s); humanoid(c, e, def, PAL[look] || PAL.hollow, pose, t); }, { flash });
      glint(ctx, cx + e.f * (def.w / 2 + 8), e.ry + def.h * 0.28, pose, 11);
    }
    if (e.s === 'stun') stunMark(ctx, cx, e.ry - 6);
  }
  const atkIs = (e, def, name) => def.attacks[e.a] && def.attacks[e.a].name === name;

  function drawProj(ctx, pr) {
    if (pr.k === 'arrow') {
      const an = Math.atan2(pr.vy, pr.vx);
      ctx.save();
      ctx.translate(pr.rx + pr.w / 2, pr.ry + pr.h / 2);
      ctx.rotate(an);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-6, 0); ctx.stroke();
      ctx.fillStyle = '#7a5532'; ctx.fillRect(-7, -0.6, 12, 1.2);
      ctx.fillStyle = '#d0d0d8'; ctx.beginPath(); ctx.moveTo(5, -1.8); ctx.lineTo(9, 0); ctx.lineTo(5, 1.8); ctx.fill();
      ctx.fillStyle = '#e8e2cf'; ctx.fillRect(-8, -2, 3, 1.2); ctx.fillRect(-8, 0.8, 3, 1.2);
      ctx.restore();
    } else if (pr.k === 'wave') {
      const t = now();
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(FX.glow('rgb(255,110,40)'), pr.rx - 14, pr.ry - 8, pr.w + 28, pr.h + 16);
      for (let i = 0; i < 3; i++) {
        const h = pr.h * (0.6 + Math.sin(t * 30 + i * 2) * 0.2 + i * 0.15);
        ctx.fillStyle = ['rgba(255,70,20,0.6)', 'rgba(255,150,50,0.6)', 'rgba(255,235,170,0.6)'][i];
        ctx.beginPath();
        ctx.moveTo(pr.rx - 2 + i * 2, pr.ry + pr.h);
        ctx.quadraticCurveTo(pr.rx + pr.w / 2 - Math.sign(pr.vx) * 3, pr.ry + pr.h - h * 1.4, pr.rx + pr.w + 2 - i * 2, pr.ry + pr.h);
        ctx.fill();
      }
      ctx.restore();
      if (Math.random() < 0.6) FX.add({ x: pr.rx + Math.random() * pr.w, y: pr.ry + pr.h - 4, vy: -70, vx: -pr.vx * 0.1, color: 'rgb(255,138,58)', size: 1.4, life: 0.5, kind: 'ember' });
    }
  }

  return { drawPlayer, drawEnemy, drawProj, shadow, swingPose };
})();
