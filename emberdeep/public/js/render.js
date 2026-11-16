// 잿불 심연 — 렌더링 (타일, 조명, 캐릭터, 적, 이펙트, HUD)
'use strict';
const R = (() => {
  const T = AF.TILE, P = AF.P;
  let cv, ctx, W = 0, H = 0, dpr = 1, scale = 2, camX = 0, camY = 0, viewX = 0, viewY = 0, shakeA = 0;
  const parts = [];
  const texts = [];
  let lightCv, lightCtx, light = null, lightFrame = 0;
  const surfCache = new Map();
  let hpGhost = 100, bossGhost = 1, hotbarNameT = 0, lastSel = -1, shrinesInView = [];
  const lerp = AF.lerp, clamp = AF.clamp;
  const ease = (t) => 1 - (1 - t) * (1 - t);

  function surf(x) {
    let v = surfCache.get(x);
    if (v === undefined) { v = G.world.surfaceY(x); if (surfCache.size > 5000) surfCache.clear(); surfCache.set(x, v); }
    return v;
  }

  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    lightCv = document.createElement('canvas');
    lightCtx = lightCv.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = cv.width = Math.floor(innerWidth * dpr);
    H = cv.height = Math.floor(innerHeight * dpr);
    scale = Math.max(2, Math.round(W / (T * 44)));
  }
  function mouseWorld() { return { x: viewX + (Input.mouse.x * dpr) / scale, y: viewY + (Input.mouse.y * dpr) / scale }; }
  function snapCamera() { const b = Local.b; if (!b) return; camX = b.x - W / scale / 2; camY = b.y - H / scale / 2; }

  // ═════════════ 이펙트 ═════════════
  const addP = (o) => { if (parts.length < 900) parts.push(Object.assign({ vx: 0, vy: 0, g: 0, size: 2, life: 0.6, glow: false }, o, { max: o.life || 0.6 })); };
  function sparks(x, y, color, n) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, s = 80 + Math.random() * 220; addP({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, g: 700, color, size: 1.5, life: 0.25 + Math.random() * 0.25, glow: true }); }
  }
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) addP({ x: x + (Math.random() - 0.5) * 10, y, vx: (Math.random() - 0.5) * 60, vy: -10 - Math.random() * 30, g: -10, color: 'rgba(160,150,140,0.6)', size: 2.5, life: 0.5 });
  }
  function debris(x, y, b) {
    const c = b.color || '#888';
    for (let i = 0; i < 8; i++) addP({ x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 140, vy: -80 - Math.random() * 120, g: 900, color: TX.shade(c, 0.7 + Math.random() * 0.5), size: 2, life: 0.6 });
  }
  function embersBurst(x, y, n, toLocal) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 90;
      addP({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, g: 0, color: Math.random() < 0.5 ? '#ff8a3a' : '#ffd27a', size: 1.6, life: 1.2 + Math.random() * 0.6, glow: true, seek: toLocal ? 0.35 + Math.random() * 0.3 : 0 });
    }
  }
  function ash(x, y, n) {
    for (let i = 0; i < n; i++) addP({ x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 20, vx: (Math.random() - 0.5) * 50, vy: -20 - Math.random() * 50, g: -15, color: 'rgba(40,36,34,0.85)', size: 2.5, life: 1 + Math.random() });
  }
  function parryFlash(x, y) {
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; addP({ x, y, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, color: '#fff6d0', size: 2, life: 0.3, glow: true }); }
    shake(5);
  }
  function text(x, y, s, color, big) { texts.push({ x, y, s, color, life: big ? 1.4 : 0.9, max: big ? 1.4 : 0.9, big }); }
  function shake(a) { shakeA = Math.max(shakeA, a); }

  // 서버 이벤트 → 이펙트
  function event(ev) {
    switch (ev.k) {
      case 'hit':
        text(ev.x + (Math.random() - 0.5) * 10, ev.y, String(ev.n), ev.c ? '#ff5040' : '#f4e6c8', ev.c);
        if (ev.c) { sparks(ev.x, ev.y + 8, '#ff3030', 24); shake(8); }
        ash(ev.x, ev.y + 10, 2);
        break;
      case 'phit':
        if (ev.id === G.id) text(ev.x, ev.y - 6, '-' + ev.n, '#ff6a5a');
        else { text(ev.x, ev.y - 6, String(ev.n), '#ff9a8a'); sparks(ev.x, ev.y + 8, '#c03030', 6); }
        break;
      case 'parry': sparks(ev.x, ev.y, '#fff6d0', 16); text(ev.x, ev.y - 14, '패리!', '#fff1b0', true); break;
      case 'kill': ash(ev.x, ev.y, 18); embersBurst(ev.x, ev.y, 14, false); break;
      case 'pdeath': ash(ev.x, ev.y, 30); embersBurst(ev.x, ev.y, 20, false); break;
      case 'heal': for (let i = 0; i < 12; i++) addP({ x: ev.x + (Math.random() - 0.5) * 14, y: ev.y + 28 - Math.random() * 28, vy: -40 - Math.random() * 40, color: '#ffb347', size: 2, life: 0.8, glow: true }); break;
      case 'quake': shake(9); dust(ev.x, ev.y, 14); break;
      case 'bossawake': UI.banner('심연의 파수꾼', 'boss'); shake(10); break;
      case 'phase2': UI.toast('파수꾼의 잔불이 격렬하게 타오른다!'); shake(12); embersBurst(ev.x, ev.y + 20, 40, false); break;
      case 'bossdead': UI.banner('거대한 잔불을 거두었다', 'victory'); break;
    }
  }

  // ═════════════ 메인 그리기 ═════════════
  function draw(dt) {
    const b = Local.b;
    if (!b || !G.world) return;
    const vw = W / scale, vh = H / scale;
    const tx = b.x + P.w / 2 - vw / 2 + Local.f * 18, ty = b.y + P.h / 2 - vh / 2 - 12;
    const k = Math.min(1, dt * 6);
    camX += (tx - camX) * k; camY += (ty - camY) * k;
    camY = clamp(camY, -vh * 0.5, AF.WH * T - vh);
    shakeA *= Math.pow(0.0015, dt);
    const sx = (Math.random() - 0.5) * shakeA, sy = (Math.random() - 0.5) * shakeA;
    viewX = Math.round((camX + sx) * scale) / scale;
    viewY = Math.round((camY + sy) * scale) / scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    drawSky(vw, vh);
    ctx.setTransform(scale, 0, 0, scale, -viewX * scale, -viewY * scale);
    const x0 = Math.floor(viewX / T) - 1, x1 = Math.floor((viewX + vw) / T) + 1;
    const y0 = Math.max(0, Math.floor(viewY / T) - 1), y1 = Math.min(AF.WH - 1, Math.floor((viewY + vh) / T) + 1);
    drawTiles(x0, x1, y0, y1);
    drawLost();
    for (const e of G.enemyList) drawEnemy(e);
    for (const p of G.playerList) drawPlayer(p, false);
    drawPlayer(null, true);
    for (const pr of G.projList) drawProj(pr);
    updateParts(dt, false);
    if (++lightFrame % 2 === 0 || !light) light = computeLight(x0, x1, y0, y1);
    drawLight();
    updateParts(dt, true);
    drawTexts(dt);
    drawHover();
    drawTags();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawHUD(dt);
  }

  function drawSky(vw, vh) {
    const t = G.time, sl = AF.skyLight(t) / 15;
    const camDepth = clamp((viewY + vh / 2) / T - 66, 0, 24) / 24;
    const top = mix('#0a0c18', '#4f6e96', sl), bot = mix('#1b1620', '#c4a07e', sl * sl);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix(top, '#050507', camDepth));
    g.addColorStop(1, mix(bot, '#070608', camDepth));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (camDepth >= 1) return;
    // 해/달
    const d = ((t % 1) + 1) % 1;
    const isDay = d < 0.6 || d > 0.93;
    const arc = isDay ? (d < 0.6 ? d / 0.6 : (d - 0.93) / 0.67) : (d - 0.6) / 0.33;
    const ox = W * (0.1 + arc * 0.8), oy = H * (0.55 - Math.sin(arc * Math.PI) * 0.4) - (viewY - 40 * T) * scale * 0.05;
    ctx.globalAlpha = 1 - camDepth;
    ctx.fillStyle = isDay ? 'rgba(255,226,170,0.9)' : 'rgba(220,226,240,0.85)';
    ctx.beginPath(); ctx.arc(ox, oy, (isDay ? 18 : 12) * dpr, 0, Math.PI * 2); ctx.fill();
    // 원경 산
    const layers = [[0.15, '#2a2833', 46, 30], [0.35, '#1d1b24', 54, 22]];
    for (const [par, col, base, amp] of layers) {
      ctx.fillStyle = mix(col, '#0c0b10', 1 - sl);
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 6 * dpr) {
        const wx = (viewX * par + x / scale) / 60;
        const hy = (base - AF.fbm1(wx, 77 + par * 100, 4) * amp) * T;
        ctx.lineTo(x, (hy - viewY * (0.6 + par)) * scale * 0.5 + H * 0.35);
      }
      ctx.lineTo(W, H);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawTiles(x0, x1, y0, y1) {
    const world = G.world;
    shrinesInView = [];
    for (let x = x0; x <= x1; x++) {
      if (!G.ready.has(Math.floor(x / AF.CW))) { ctx.fillStyle = '#050507'; ctx.fillRect(x * T, y0 * T, T, (y1 - y0 + 1) * T); continue; }
      const s = surf(x);
      for (let y = y0; y <= y1; y++) {
        const id = world.get(x, y);
        const bl = AF.blocks[id];
        if (y > s && !bl.solid) ctx.drawImage(y - s < 5 ? TX.walls.dirt : y > 100 ? TX.walls.deep : TX.walls.stone, x * T, y * T);
        if (id) ctx.drawImage(TX.blocks[id], x * T, y * T);
        if (bl.interact === 'shrine') shrinesInView.push([x, y]);
        if (id === AF.B.torch && Math.random() < 0.02) addP({ x: x * T + 8, y: y * T + 3, vy: -25, vx: (Math.random() - 0.5) * 10, color: '#ffb347', size: 1, life: 0.6, glow: true });
      }
    }
    for (const [x, y] of shrinesInView) if (Math.random() < 0.15) addP({ x: x * T + 4 + Math.random() * 8, y: y * T + 6, vy: -20 - Math.random() * 25, vx: (Math.random() - 0.5) * 12, color: Math.random() < 0.5 ? '#ff8a3a' : '#ffd27a', size: 1.3, life: 1.4, glow: true });
  }

  function drawLost() {
    const L = G.self.lost;
    if (!L) return;
    const t = performance.now() / 1000;
    const r = 4 + Math.sin(t * 4) * 1.2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, 16);
    g.addColorStop(0, 'rgba(255,170,80,0.9)'); g.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.x, L.y, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff1c0'; ctx.beginPath(); ctx.arc(L.x, L.y, r * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (Math.random() < 0.3) addP({ x: L.x + (Math.random() - 0.5) * 6, y: L.y, vy: -30, color: '#ffb347', size: 1.2, life: 0.8, glow: true });
  }

  // ═════════════ 조명 ═════════════
  function computeLight(x0, x1, y0, y1) {
    const M = 14, world = G.world;
    const lx0 = x0 - M, lx1 = x1 + M, ly0 = Math.max(0, y0 - M), ly1 = Math.min(AF.WH - 1, y1 + M);
    const w = lx1 - lx0 + 1, h = ly1 - ly0 + 1;
    const L = new Uint8Array(w * h), op = new Uint8Array(w * h);
    const buckets = Array.from({ length: 16 }, () => []);
    const sky = AF.skyLight(G.time);
    const put = (i, v) => { if (v > L[i]) { L[i] = v; buckets[v].push(i); } };
    for (let x = 0; x < w; x++) {
      const wx = lx0 + x;
      if (!G.ready.has(Math.floor(wx / AF.CW))) { for (let y = 0; y < h; y++) op[y * w + x] = 1; continue; }
      let open = true;
      for (let y = 0; y <= ly1; y++) {
        const bl = AF.blocks[world.get(wx, y)];
        if (y >= ly0) {
          const i = (y - ly0) * w + x;
          if (bl.solid) op[i] = 1;
          if (open) put(i, sky);
          if (bl.light) put(i, bl.light);
        }
        if (bl.solid || bl.tex === 'leaves') open = false;
      }
    }
    const dyn = (px, py, v) => {
      const x = Math.floor(px / T) - lx0, y = Math.floor(py / T) - ly0;
      if (x >= 0 && x < w && y >= 0 && y < h) put(y * w + x, v);
    };
    if (Local.b) dyn(Local.cx(), Local.cy(), G.dead ? 3 : 8);
    for (const p of G.playerList) dyn(p.rx + P.w / 2, p.ry + P.h / 2, 6);
    for (const pr of G.projList) if (pr.k === 'wave') dyn(pr.rx, pr.ry, 9);
    for (const e of G.enemyList) if (AF.enemies[e.k].boss) dyn(e.rx + 20, e.ry + 20, e.ph === 2 ? 10 : 7);
    if (G.self.lost) dyn(G.self.lost.x, G.self.lost.y, 6);
    for (let v = 15; v > 0; v--) {
      const q = buckets[v];
      for (let j = 0; j < q.length; j++) {
        const i = q[j];
        if (L[i] !== v) continue;
        const x = i % w, y = (i / w) | 0;
        const spread = (n) => { const nv = v - (op[n] ? 4 : 1); if (nv > L[n]) { L[n] = nv; buckets[nv].push(n); } };
        if (x > 0) spread(i - 1);
        if (x < w - 1) spread(i + 1);
        if (y > 0) spread(i - w);
        if (y < h - 1) spread(i + w);
      }
    }
    return { lx0, ly0, w, h, L };
  }

  function drawLight() {
    const { lx0, ly0, w, h, L } = light;
    if (lightCv.width !== w || lightCv.height !== h) { lightCv.width = w; lightCv.height = h; }
    const img = lightCtx.createImageData(w, h), d = img.data;
    const night = 1 - AF.skyLight(G.time) / 15;
    for (let i = 0; i < L.length; i++) {
      const a = Math.min(0.93, Math.pow(1 - L[i] / 15, 1.5)); // 완전한 암흑 대신 아주 희미한 윤곽
      d[i * 4] = 3; d[i * 4 + 1] = 3 + night * 3; d[i * 4 + 2] = 9 + night * 10; d[i * 4 + 3] = a * 255;
    }
    lightCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lightCv, lx0 * T, ly0 * T, w * T, h * T);
    ctx.imageSmoothingEnabled = false;
  }

  function updateParts(dt, glowPass) {
    if (glowPass) ctx.globalCompositeOperation = 'lighter';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.glow !== glowPass) continue;
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      if (p.seek && Local.b && p.max - p.life > p.seek) {
        const dx = Local.cx() - p.x, dy = Local.cy() - p.y, d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 1400 * dt; p.vy += (dy / d) * 1400 * dt; p.vx *= 0.92; p.vy *= 0.92;
        if (d < 8) { p.life = 0; continue; }
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = Math.min(1, p.life / p.max * 1.5);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawTexts(dt) {
    ctx.textAlign = 'center';
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt;
      if (t.life <= 0) { texts.splice(i, 1); continue; }
      t.y -= dt * (t.big ? 14 : 22);
      ctx.globalAlpha = Math.min(1, (t.life / t.max) * 2);
      ctx.font = `bold ${t.big ? 11 : 8}px "Noto Sans KR", sans-serif`;
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.fillText(t.s, t.x + 0.7, t.y + 0.7);
      ctx.fillStyle = t.color;
      ctx.fillText(t.s, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  function drawHover() {
    const h = Local.hover;
    if (!h || UI.blocking()) return;
    ctx.strokeStyle = 'rgba(255,240,210,0.55)';
    ctx.lineWidth = 1 / scale * 2;
    ctx.strokeRect(h.x * T + 0.5, h.y * T + 0.5, T - 1, T - 1);
    if (Local.mine.on && Local.mine.x === h.x && Local.mine.y === h.y) {
      const bl = G.world.block(h.x, h.y), pr = Math.min(1, Local.mine.t / AF.mineTime(bl, Local.held()));
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 1;
      const n = Math.floor(pr * 6);
      ctx.beginPath();
      const cx = h.x * T + 8, cy = h.y * T + 8;
      for (let i = 0; i < n; i++) { const a = i * 2.4; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * (3 + pr * 5), cy + Math.sin(a) * (3 + pr * 5)); }
      ctx.stroke();
    }
  }

  function drawTags() {
    ctx.textAlign = 'center';
    ctx.font = '7px "Noto Sans KR", sans-serif';
    for (const p of G.playerList) {
      const x = p.rx + P.w / 2, y = p.ry - 6;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText(p.n, x + 0.6, y + 0.6);
      ctx.fillStyle = p.c || '#fff'; ctx.fillText(p.n, x, y);
      if (p.hp < p.mh && p.a !== 'dead') bar(x - 10, y + 2, 20, 2, p.hp / p.mh, '#c0392b');
    }
    // 제단 안내
    if (Local.b && !G.dead) {
      const tx = Math.floor(Local.cx() / T), ty = Math.floor(Local.cy() / T);
      const s = AF.nearInteract(G.world, tx, ty, 'shrine', 2);
      if (s && !UI.blocking()) {
        ctx.font = '7px "Noto Sans KR", sans-serif';
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText('[F] 제단에서 쉬기', s.x * T + 8.6, s.y * T - 5.4);
        ctx.fillStyle = '#ffd27a'; ctx.fillText('[F] 제단에서 쉬기', s.x * T + 8, s.y * T - 6);
      }
    }
    for (const e of G.enemyList) {
      const def = AF.enemies[e.k];
      if (def.boss || e.hp >= e.mh) continue;
      bar(e.rx + def.w / 2 - 12, e.ry - 6, 24, 2, e.hp / e.mh, '#a33');
    }
  }
  function bar(x, y, w, h, f, col) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x - 0.5, y - 0.5, w + 1, h + 1);
    ctx.fillStyle = col; ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
  }

  // ═════════════ 캐릭터 ═════════════
  // 무기 각도: 0 = 정면, 양수 = 아래쪽. 시작 각 → 휘두름 → 복귀
  const REST = 0.95;
  function swingPose(name, k, at, combo) {
    let a0 = combo ? 1.9 : -1.9, a1 = combo ? -1.1 : 1.3, thrust = false;
    if (name === 'heavy' || name === 'overhead' || name === 'slam') { a0 = -2.6; a1 = 1.5; }
    if (name === 'lunge' || name === 'thrust' || name === 'stab') thrust = true;
    if (name === 'sweep') { a0 = -2.2; a1 = 1.7; }
    let ang = REST, ext = 0, trail = null;
    if (thrust) {
      if (at < k.windup) { ang = lerp(REST, 0.15, ease(at / k.windup)); ext = -4 * ease(at / k.windup); }
      else if (at < k.windup + k.active) { ang = 0.05; ext = 6; }
      else { const p = Math.min(1, (at - k.windup - k.active) / k.recovery); ang = lerp(0.05, REST, p); ext = lerp(6, 0, p); }
      return { ang, ext, trail, thrust: true };
    }
    if (at < k.windup) ang = lerp(REST, a0, ease(at / k.windup));
    else if (at < k.windup + k.active) { const p = (at - k.windup) / k.active; ang = lerp(a0, a1, p); trail = [a0, ang]; }
    else { const p = Math.min(1, (at - k.windup - k.active) / k.recovery); ang = lerp(a1, REST, p * p); if (p < 0.25) trail = [lerp(a0, a1, p * 4), a1]; }
    return { ang, ext, trail };
  }

  function drawItemInHand(id, len) {
    const def = id && AF.items[id];
    if (!def) return 6;
    if (def.place) { ctx.drawImage(TX.blocks[AF.B[def.place]], 4, -3, 6, 6); return 8; }
    const shape = def.icon && def.icon.shape, c = (def.icon && def.icon.c) || '#ccc';
    if (shape === 'sword' || shape === 'dagger') {
      const L = def.weapon.reach * 0.8;
      ctx.fillStyle = '#5a3f28'; ctx.fillRect(1, -1, 5, 2);
      ctx.fillStyle = '#8a7a5a'; ctx.fillRect(6, -3, 1.5, 6);
      ctx.fillStyle = c; ctx.fillRect(7.5, -1, L - 6, 2);
      ctx.fillStyle = '#fff'; ctx.fillRect(7.5, -1, L - 6, 0.6);
      ctx.beginPath(); ctx.moveTo(L + 1.5, -1); ctx.lineTo(L + 3.5, 0); ctx.lineTo(L + 1.5, 1); ctx.fillStyle = c; ctx.fill();
      return L + 3;
    }
    if (shape === 'axe') {
      const L = def.weapon.reach * 0.8;
      ctx.fillStyle = '#6e4b2c'; ctx.fillRect(1, -1, L, 2);
      ctx.fillStyle = c;
      ctx.beginPath(); ctx.moveTo(L - 8, -1); ctx.lineTo(L - 4, -9); ctx.lineTo(L + 2, -8); ctx.lineTo(L + 1, 4); ctx.lineTo(L - 5, 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(L + 0.5, -8, 1, 11);
      return L + 2;
    }
    if (shape === 'pick') {
      ctx.fillStyle = '#6e4b2c'; ctx.fillRect(1, -1, 13, 2);
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(13, -7); ctx.quadraticCurveTo(17, 0, 13, 7); ctx.lineTo(14.5, 0); ctx.closePath(); ctx.fill();
      ctx.fillRect(12, -6, 2, 12);
      return 14;
    }
    ctx.drawImage(TX.icon(id), 4, -4, 8, 8);
    return 8;
  }

  function drawTrail(trail, r, heavy) {
    if (!trail) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = heavy ? 'rgba(255,170,90,0.35)' : 'rgba(255,240,215,0.3)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, Math.min(trail[0], trail[1]), Math.max(trail[0], trail[1]));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawPlayer(p, local) {
    let x, y, f, anim, at, color, held, flash = 0, combo = 0, mining = false;
    if (local) {
      const b = Local.b;
      x = b.x; y = b.y; f = Local.f; anim = Local.anim; at = Local.at; color = G.color; flash = Local.flash;
      const it = G.self.inv[Local.sel]; held = it && it.id; combo = Local.combo; mining = Local.mine.on;
      if (Local.inv > 0 && anim !== 'hurt' && Math.floor(Local.inv * 20) % 2) ctx.globalAlpha = 0.6;
    } else {
      x = p.rx; y = p.ry; f = p.f; anim = p.a; at = p.tt; color = p.c; held = p.h; mining = anim === 'mine';
    }
    const w = (held && AF.items[held] && AF.items[held].weapon) || AF.FIST;
    ctx.save();
    ctx.translate(x + P.w / 2, y + P.h);
    ctx.scale(f, 1);
    if (anim === 'roll') {
      ctx.translate(0, -8);
      ctx.rotate((at / P.rollTime) * Math.PI * 2);
      ctx.fillStyle = TX.shade(color, 0.55); ctx.beginPath(); ctx.arc(0, 0, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#8b8d96'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#a3a5ad'; ctx.fillRect(2, -6, 5, 5);
      ctx.fillStyle = color; ctx.fillRect(-3, -1, 6, 3);
      ctx.restore(); ctx.globalAlpha = 1;
      return;
    }
    if (anim === 'dead') { ctx.rotate(-Math.PI / 2); ctx.translate(-2, -6); ctx.globalAlpha *= 0.85; }
    if (anim === 'hurt') ctx.rotate(-0.25);
    const walking = anim === 'walk' || anim === 'run';
    const ph = walking ? performance.now() / (anim === 'run' ? 60 : 85) : 0;
    const l1 = walking ? Math.sin(ph) * 3 : 0;
    const bob = walking ? Math.abs(Math.sin(ph)) * 0.8 : 0;
    const air = anim === 'jump' || anim === 'fall';
    // 망토
    const flap = walking ? 2 + Math.sin(ph * 0.5) : air ? 4 : 1;
    ctx.fillStyle = TX.shade(color, 0.5);
    ctx.beginPath(); ctx.moveTo(-4, -20 + bob); ctx.lineTo(1, -20 + bob); ctx.lineTo(-2 - flap, -4); ctx.lineTo(-7 - flap, -5); ctx.closePath(); ctx.fill();
    // 다리
    ctx.fillStyle = '#34343a';
    ctx.fillRect(-4 + l1, air ? -10 : -9, 3, air ? 8 : 9);
    ctx.fillRect(1 - l1, -9, 3, 9);
    ctx.fillStyle = '#25252a';
    ctx.fillRect(-4 + l1, -2, 4, 2); ctx.fillRect(1 - l1, -2, 4, 2);
    // 몸통
    ctx.translate(0, bob);
    const hurtTint = flash > 0;
    ctx.fillStyle = hurtTint ? '#d0705f' : '#878992'; ctx.fillRect(-5, -20, 10, 11);
    ctx.fillStyle = color; ctx.fillRect(-2, -19, 5, 10);
    ctx.fillStyle = '#4a3a2a'; ctx.fillRect(-5, -11, 10, 2);
    // 투구
    ctx.fillStyle = hurtTint ? '#e08a7a' : '#a3a5ad'; ctx.fillRect(-4, -28, 8, 8);
    ctx.fillStyle = '#c4c6ce'; ctx.fillRect(-4, -28, 8, 1);
    ctx.fillStyle = '#111'; ctx.fillRect(0, -25, 4, 1.2);
    ctx.fillStyle = TX.shade(color, 0.8); ctx.fillRect(-3, -30, 4, 2);
    // 팔 + 무기
    let pose = { ang: REST, ext: 0, trail: null };
    if (anim === 'light' || anim === 'heavy') pose = swingPose(anim, w[anim], at, combo);
    else if (anim === 'parry') pose = { ang: at < P.parryEnd ? -0.5 : lerp(-0.5, REST, Math.min(1, (at - P.parryEnd) / 0.2)), ext: 2 };
    else if (anim === 'heal') pose = { ang: -1.9, ext: 0 };
    else if (mining) pose = { ang: -0.6 + Math.sin(performance.now() / 55) * 1.0, ext: 0 };
    else if (anim === 'climb') pose = { ang: -1.4 + Math.sin(performance.now() / 120) * 0.4, ext: 0 };
    else if (air) pose = { ang: 0.4, ext: 0 };
    ctx.save();
    ctx.translate(1 + pose.ext, -18);
    if (anim === 'light' || anim === 'heavy') drawTrail(pose.trail, w.reach * 0.85 + 4, anim === 'heavy');
    ctx.rotate(pose.ang);
    ctx.fillStyle = '#7b7d86'; ctx.fillRect(0, -1.5, 6, 3);
    ctx.translate(5, 0);
    if (anim === 'heal') {
      ctx.fillStyle = 'rgba(255,150,60,0.5)'; ctx.beginPath(); ctx.arc(3, 0, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffb347'; ctx.fillRect(1, -2, 4, 4); ctx.fillStyle = '#6e4b2c'; ctx.fillRect(2, -4, 2, 2);
    } else drawItemInHand(held);
    ctx.restore();
    if (anim === 'parry' && at < P.parryEnd) {
      ctx.fillStyle = `rgba(255,246,208,${0.6 - at * 2})`;
      ctx.beginPath(); ctx.arc(8, -16, 7, -1.2, 1.2); ctx.lineTo(8, -16); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ═════════════ 적 ═════════════
  function enemyPose(e, def) {
    const atk = def.attacks[e.a];
    const m = e.m || 1;
    if (!atk || !['windup', 'active', 'recover'].includes(e.s)) return { ang: REST, ext: 0, trail: null, tele: 0 };
    const k = { windup: atk.windup * m, active: atk.active, recovery: atk.recovery * m };
    const at = e.s === 'windup' ? e.tt : e.s === 'active' ? k.windup + e.tt : k.windup + k.active + e.tt;
    const pose = swingPose(atk.name, k, Math.min(at, k.windup + k.active + k.recovery), 0);
    pose.tele = e.s === 'windup' ? e.tt / k.windup : 0;
    pose.unparry = atk.parry === false;
    return pose;
  }

  function telegraph(x, y, pose, size) {
    if (!pose.tele) return;
    const p = pose.tele;
    if (p < 0.35) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const a = (p - 0.35) / 0.65;
    ctx.fillStyle = pose.unparry ? `rgba(255,50,30,${0.25 + a * 0.6})` : `rgba(255,236,190,${0.2 + a * 0.6})`;
    const r = size * (0.5 + a * 0.6);
    ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x, y - r * 0.25); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 0.25); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.25, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.25, y); ctx.fill();
    ctx.restore();
  }

  const PALETTE = {
    hollow: { skin: '#7a7064', cloth: '#4b4036', eye: '#ffb04a', weapon: '#8a7464', len: 22, lean: 0.12 },
    knight: { skin: '#3b3e4a', cloth: '#7a1f1f', eye: '#ff5533', weapon: '#b8bac4', len: 34, lean: 0 },
    skeleton: { skin: '#d9d3c0', cloth: null, eye: '#7fd0ff', weapon: '#8a6238', len: 0, lean: 0.05 },
  };

  function drawHumanoidEnemy(e, def, pal) {
    const pose = enemyPose(e, def);
    const s = def.h / 28;
    ctx.save();
    ctx.translate(e.rx + def.w / 2, e.ry + def.h);
    ctx.scale(e.f * s, s);
    if (e.s === 'stagger') ctx.rotate(-0.3);
    if (e.s === 'stun') ctx.translate(0, 6);
    ctx.rotate(pal.lean);
    const walking = e.s === 'chase' || e.s === 'idle';
    const ph = walking ? performance.now() / 110 + e.i : 0;
    const l1 = walking && Math.abs(e.vx || 0) > 5 ? Math.sin(ph) * 3 : 0;
    ctx.fillStyle = TX.shade(pal.skin, 0.7);
    ctx.fillRect(-4 + l1, -9, 3, 9); ctx.fillRect(1 - l1, -9, 3, 9);
    ctx.fillStyle = pal.skin; ctx.fillRect(-4, -20, 8, 11);
    if (pal.cloth) { ctx.fillStyle = pal.cloth; ctx.fillRect(-4, -18, 8, 9); ctx.fillRect(-5, -10, 3, 4); ctx.fillRect(2, -11, 3, 5); }
    if (e.k === 'bone_archer') { ctx.fillStyle = '#2a2622'; for (let i = 0; i < 3; i++) ctx.fillRect(-3, -18 + i * 3, 6, 1); }
    ctx.fillStyle = pal.skin; ctx.fillRect(-3, -27, 7, 7);
    if (e.k === 'fallen_knight') { ctx.fillStyle = '#2a2c35'; ctx.fillRect(-4, -28, 9, 8); ctx.fillStyle = '#7a1f1f'; ctx.fillRect(-2, -31, 3, 3); }
    ctx.fillStyle = pal.eye; ctx.fillRect(1, -25, 2, 1.5);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = pal.eye + '55'; ctx.fillRect(0, -26, 4, 3.5);
    ctx.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.translate(1 + pose.ext, -18);
    if (e.k === 'bone_archer') {
      const draw = e.s === 'windup' && def.attacks[e.a].proj ? pose.tele : 0;
      ctx.strokeStyle = '#8a6238'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(4, 0, 9, -1.2, 1.2); ctx.stroke();
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 0.6;
      const sx = 4 + Math.cos(1.2) * 9;
      ctx.beginPath(); ctx.moveTo(sx, -Math.sin(1.2) * 9); ctx.lineTo(sx - draw * 6, 0); ctx.lineTo(sx, Math.sin(1.2) * 9); ctx.stroke();
      if (draw) { ctx.fillStyle = '#ccc'; ctx.fillRect(sx - draw * 6, -0.5, 14, 1); }
    } else {
      drawTrail(pose.trail, pal.len + 6, def.attacks[e.a] && def.attacks[e.a].dmg >= 30);
      ctx.rotate(pose.ang);
      ctx.fillStyle = TX.shade(pal.skin, 0.85); ctx.fillRect(0, -1.5, 6, 3);
      ctx.fillStyle = '#3a2a1e'; ctx.fillRect(5, -1, 4, 2);
      ctx.fillStyle = pal.weapon; ctx.fillRect(9, -1.2, pal.len - 4, 2.4);
      if (e.k === 'fallen_knight') { ctx.fillStyle = '#8a7a5a'; ctx.fillRect(8, -3.5, 1.5, 7); }
    }
    ctx.restore();
    ctx.restore();
    const tip = e.rx + def.w / 2 + e.f * (def.w / 2 + 6);
    telegraph(tip, e.ry + def.h * 0.3, pose, 10);
    if (e.s === 'stun') stunMark(e.rx + def.w / 2, e.ry - 4);
  }

  function stunMark(x, y) {
    const t = performance.now() / 1000;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 3; i++) {
      const a = t * 4 + (i * Math.PI * 2) / 3;
      ctx.fillStyle = '#ff5050';
      ctx.fillRect(x + Math.cos(a) * 7 - 1, y + Math.sin(a) * 2 - 1, 2, 2);
    }
    ctx.restore();
    ctx.font = 'bold 6px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff6050';
    ctx.fillText('치명타 가능', x, y - 5);
  }

  function drawSlime(e, def) {
    const pose = enemyPose(e, def);
    const t = performance.now() / 1000;
    let sx = 1, sy = 1;
    if (e.s === 'windup') { sy = 0.6 + Math.sin(t * 40) * 0.05; sx = 1.25; }
    else if (e.s === 'active') { sy = 1.25; sx = 0.85; }
    else { sy = 1 + Math.sin(t * 5 + e.i) * 0.06; sx = 2 - sy; }
    const cx = e.rx + def.w / 2, by = e.ry + def.h;
    ctx.save();
    ctx.translate(cx, by);
    ctx.scale(sx * e.f, sy);
    ctx.fillStyle = 'rgba(94,125,90,0.88)';
    ctx.beginPath(); ctx.ellipse(0, -5, 8, 6, 0, Math.PI, 0); ctx.lineTo(8, 0); ctx.lineTo(-8, 0); ctx.fill();
    ctx.fillStyle = 'rgba(190,230,170,0.5)'; ctx.fillRect(-4, -9, 3, 2);
    ctx.fillStyle = '#1a1a1a'; ctx.fillRect(1, -6, 1.5, 2); ctx.fillRect(4, -6, 1.5, 2);
    ctx.restore();
    telegraph(cx, e.ry - 4, pose, 7);
    if (e.s === 'stun') stunMark(cx, e.ry - 4);
  }

  function drawBat(e, def) {
    const pose = enemyPose(e, def);
    const t = performance.now() / 1000;
    const cx = e.rx + def.w / 2, cy = e.ry + def.h / 2;
    const flap = e.s === 'windup' ? 0.2 : Math.sin(t * 22 + e.i) * 0.9;
    ctx.save();
    ctx.translate(cx, cy + (e.s === 'windup' ? Math.sin(t * 50) : 0));
    ctx.scale(e.f, 1);
    ctx.fillStyle = '#2f262c';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(side * 10, -4 - flap * 6); ctx.lineTo(side * 7, 1); ctx.lineTo(side * 4, 0); ctx.fill();
    }
    ctx.fillStyle = '#3a3036'; ctx.beginPath(); ctx.ellipse(0, 0, 4, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff4a3a'; ctx.fillRect(1, -1.5, 1.4, 1.4); ctx.fillRect(3, -1.5, 1.2, 1.2);
    ctx.restore();
    telegraph(cx, cy - 8, pose, 7);
  }

  function drawWarden(e, def) {
    const pose = enemyPose(e, def);
    const t = performance.now() / 1000;
    const atk = def.attacks[e.a];
    const glow = e.ph === 2 ? 1 : 0.6;
    ctx.save();
    ctx.translate(e.rx + def.w / 2, e.ry + def.h);
    ctx.scale(e.f, 1);
    const dormant = e.s === 'dormant';
    let crouch = 0;
    if (dormant) crouch = 12;
    else if (atk && atk.leap && e.s === 'windup') crouch = 8 * pose.tele;
    else if (e.s === 'stagger' || e.s === 'stun') crouch = 6;
    ctx.translate(0, crouch);
    const walking = e.s === 'chase';
    const ph = walking ? t * 7 : 0;
    const l1 = walking ? Math.sin(ph) * 5 : 0;
    // 다리
    ctx.fillStyle = '#232128';
    ctx.fillRect(-14 + l1, -18, 9, 18); ctx.fillRect(4 - l1, -18, 9, 18);
    // 몸통
    ctx.fillStyle = '#2c2a31';
    ctx.beginPath(); ctx.moveTo(-18, -44); ctx.lineTo(18, -44); ctx.lineTo(13, -16); ctx.lineTo(-13, -16); ctx.closePath(); ctx.fill();
    // 잔불 균열
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(255,110,30,${0.5 * glow + Math.sin(t * 3) * 0.15})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-10, -40); ctx.lineTo(-4, -32); ctx.lineTo(-8, -22);
    ctx.moveTo(9, -42); ctx.lineTo(3, -30); ctx.lineTo(8, -20);
    if (e.ph === 2) { ctx.moveTo(-14, -30); ctx.lineTo(-2, -26); ctx.moveTo(14, -28); ctx.lineTo(4, -24); }
    ctx.stroke();
    const cr = 4 + Math.sin(t * 5) * 1 + (atk && atk.name === 'nova' && e.s === 'windup' ? pose.tele * 8 : 0);
    const g = ctx.createRadialGradient(0, -33, 0, 0, -33, cr * 2.5);
    g.addColorStop(0, '#fff1c0'); g.addColorStop(0.4, '#ff8a3a'); g.addColorStop(1, 'rgba(255,60,10,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -33, cr * 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // 머리와 뿔
    ctx.fillStyle = '#26242b'; ctx.fillRect(-7, -56, 14, 12);
    ctx.fillStyle = '#4a4550';
    ctx.beginPath(); ctx.moveTo(-6, -54); ctx.lineTo(-14, -64); ctx.lineTo(-9, -52); ctx.fill();
    ctx.beginPath(); ctx.moveTo(6, -54); ctx.lineTo(14, -64); ctx.lineTo(9, -52); ctx.fill();
    ctx.fillStyle = dormant ? '#5a3020' : '#ffb04a';
    ctx.fillRect(1, -51, 4, 2); ctx.fillRect(-4, -51, 3, 2);
    // 망치
    ctx.save();
    ctx.translate(12, -38);
    drawTrail(pose.trail, 50, true);
    ctx.rotate(dormant ? 1.45 : pose.ang);
    ctx.fillStyle = '#2c2a31'; ctx.fillRect(0, -3, 10, 6);
    ctx.fillStyle = '#5a4030'; ctx.fillRect(8, -2, 34, 4);
    ctx.fillStyle = '#3d3a44'; ctx.fillRect(38, -10, 14, 20);
    ctx.fillStyle = '#56525e'; ctx.fillRect(38, -10, 14, 3);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,100,30,${0.3 * glow})`; ctx.fillRect(40, -6, 10, 12);
    ctx.restore();
    ctx.restore();
    if (atk && atk.name === 'nova' && (e.s === 'windup' || e.s === 'active')) {
      const cx = e.rx + def.w / 2, cy = e.ry + def.h / 2;
      const r = e.s === 'windup' ? 20 + pose.tele * 20 : 80;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255,90,30,${e.s === 'active' ? 0.8 : 0.4})`;
      ctx.lineWidth = e.s === 'active' ? 6 : 2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    telegraph(e.rx + def.w / 2 + e.f * 44, e.ry + 10, pose, 16);
    if (e.s === 'stun') stunMark(e.rx + def.w / 2, e.ry - 12);
    if (e.ph === 2 && Math.random() < 0.4) addP({ x: e.rx + Math.random() * def.w, y: e.ry + Math.random() * def.h, vy: -40, color: '#ff8a3a', size: 1.5, life: 0.8, glow: true });
  }

  function drawEnemy(e) {
    const def = AF.enemies[e.k];
    if (!def) return;
    switch (def.look) {
      case 'slime': return drawSlime(e, def);
      case 'bat': return drawBat(e, def);
      case 'warden': return drawWarden(e, def);
      default: return drawHumanoidEnemy(e, def, PALETTE[def.look] || PALETTE.hollow);
    }
  }

  function drawProj(pr) {
    if (pr.k === 'arrow') {
      const a = Math.atan2(pr.vy, pr.vx);
      ctx.save();
      ctx.translate(pr.rx + pr.w / 2, pr.ry + pr.h / 2);
      ctx.rotate(a);
      ctx.fillStyle = '#8a6238'; ctx.fillRect(-6, -0.5, 10, 1);
      ctx.fillStyle = '#ccc'; ctx.fillRect(4, -1, 3, 2);
      ctx.fillStyle = '#ddd'; ctx.fillRect(-7, -1.5, 2, 3);
      ctx.restore();
    } else if (pr.k === 'wave') {
      const t = performance.now() / 1000;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const h = pr.h * (0.6 + Math.sin(t * 30 + i * 2) * 0.2 + i * 0.15);
        ctx.fillStyle = ['rgba(255,80,20,0.5)', 'rgba(255,150,50,0.5)', 'rgba(255,230,160,0.5)'][i];
        ctx.beginPath();
        ctx.moveTo(pr.rx, pr.ry + pr.h);
        ctx.quadraticCurveTo(pr.rx + pr.w / 2, pr.ry + pr.h - h * 1.3, pr.rx + pr.w, pr.ry + pr.h);
        ctx.fill();
      }
      ctx.restore();
      if (Math.random() < 0.5) addP({ x: pr.rx + Math.random() * pr.w, y: pr.ry + pr.h, vy: -60, color: '#ff8a3a', size: 1.5, life: 0.4, glow: true });
    }
  }

  // ═════════════ HUD ═════════════
  function drawHUD(dt) {
    const u = dpr, s = G.self, st = AF.playerStats(s.lv);
    ctx.textBaseline = 'alphabetic';
    // 피격/빈사 비네트
    const low = s.hp / s.mhp;
    const vig = Math.max(Local.flash * 0.9, low < 0.3 && !G.dead ? 0.25 + Math.sin(performance.now() / 200) * 0.1 : 0);
    if (vig > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.8);
      g.addColorStop(0, 'rgba(120,0,0,0)'); g.addColorStop(1, `rgba(120,0,0,${Math.min(0.7, vig)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    // 체력/스태미나 바 (최대치가 오를수록 길어진다)
    hpGhost = Math.max(s.hp, hpGhost - dt * s.mhp * 0.35);
    const x = 24 * u, y = 22 * u;
    const hpW = (150 + (s.mhp - 100) * 1.1) * u, stW = (130 + (st.maxSta - 100) * 1.1) * u;
    hudBar(x, y, hpW, 9 * u, s.hp / s.mhp, hpGhost / s.mhp, '#9e2a22', '#e0b050');
    hudBar(x, y + 14 * u, stW, 6 * u, Math.max(0, Local.sta) / st.maxSta, 0, '#3f8a4a', null);
    // 잔불 병
    const fx = x, fy = y + 30 * u;
    for (let i = 0; i < s.mfl; i++) {
      const full = i < s.fl;
      ctx.fillStyle = full ? '#ff9a3a' : 'rgba(80,60,50,0.7)';
      ctx.fillRect(fx + i * 11 * u, fy + 3 * u, 8 * u, 9 * u);
      ctx.fillStyle = full ? '#ffe0a0' : 'rgba(60,50,40,0.7)';
      ctx.fillRect(fx + i * 11 * u + 2 * u, fy + 4 * u, 2 * u, 4 * u);
      ctx.fillStyle = '#5a3f28';
      ctx.fillRect(fx + i * 11 * u + 2.5 * u, fy, 3 * u, 3 * u);
    }
    ctx.font = `${10 * u}px "Noto Sans KR", sans-serif`;
    ctx.fillStyle = 'rgba(240,225,200,0.75)';
    ctx.textAlign = 'left';
    ctx.fillText('R 회복', fx + s.mfl * 11 * u + 6 * u, fy + 11 * u);

    // 잔불(화폐)
    ctx.textAlign = 'right';
    ctx.font = `600 ${16 * u}px "Nanum Myeongjo", serif`;
    const ex = W - 24 * u, ey = H - 24 * u;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(ex - 150 * u, ey - 22 * u, 156 * u, 30 * u);
    ctx.fillStyle = '#ffcf8a';
    ctx.fillText(s.em.toLocaleString(), ex - 6 * u, ey);
    ctx.font = `${10 * u}px "Noto Sans KR", sans-serif`;
    ctx.fillStyle = '#d09060';
    ctx.textAlign = 'left';
    ctx.fillText('잔불', ex - 144 * u, ey - 2 * u);

    drawHotbar(u, dt);
    drawBossBar(u, dt);

    // 정보
    if (Local.b) {
      ctx.textAlign = 'right';
      ctx.font = `${10 * u}px "Noto Sans KR", sans-serif`;
      ctx.fillStyle = 'rgba(240,225,200,0.65)';
      const tx = Math.floor(Local.cx() / T), ty = Math.floor(Local.cy() / T);
      const depth = ty - surf(tx);
      const d = ((G.time % 1) + 1) % 1;
      const tod = AF.isNight(G.time) ? '밤' : d > 0.5 ? '해질녘' : '낮';
      ctx.fillText(`${tod}  ·  x ${tx}  ·  ${depth > 0 ? '지하 ' + depth + 'm' : '지상'}  ·  접속 ${G.playerList.length + 1}명`, W - 16 * u, 20 * u);
      const A = AF.ARENA, ax = A.x + A.w / 2 - tx;
      if (Math.abs(ax) > 30) ctx.fillText(`고대 통로와 파수꾼의 방: ${ax > 0 ? '▶ 동쪽' : '◀ 서쪽'} ${Math.abs(ax)}m`, W - 16 * u, 34 * u);
      ctx.fillText('H 도움말 · E 가방 · Enter 채팅', W - 16 * u, (Math.abs(ax) > 30 ? 48 : 34) * u);
    }
  }

  function hudBar(x, y, w, h, f, ghost, col, ghostCol) {
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(x - 2 * dpr, y - 2 * dpr, w + 4 * dpr, h + 4 * dpr);
    ctx.fillStyle = 'rgba(40,30,30,0.9)';
    ctx.fillRect(x, y, w, h);
    if (ghostCol && ghost > f) { ctx.fillStyle = ghostCol; ctx.fillRect(x, y, w * clamp(ghost, 0, 1), h); }
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x, y, w * clamp(f, 0, 1), h * 0.35);
  }

  function drawHotbar(u, dt) {
    const inv = G.self.inv || [];
    const sz = 38 * u, gap = 4 * u, total = 9 * sz + 8 * gap;
    const x0 = (W - total) / 2, y0 = H - sz - 16 * u;
    if (Local.sel !== lastSel) { lastSel = Local.sel; hotbarNameT = 2; }
    hotbarNameT -= dt;
    for (let i = 0; i < 9; i++) {
      const x = x0 + i * (sz + gap);
      ctx.fillStyle = i === Local.sel ? 'rgba(90,60,30,0.85)' : 'rgba(0,0,0,0.55)';
      ctx.fillRect(x, y0, sz, sz);
      ctx.strokeStyle = i === Local.sel ? '#ffcf8a' : 'rgba(200,180,150,0.25)';
      ctx.lineWidth = (i === Local.sel ? 2 : 1) * u;
      ctx.strokeRect(x + 0.5, y0 + 0.5, sz - 1, sz - 1);
      const it = inv[i];
      if (it) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(TX.icon(it.id), x + 5 * u, y0 + 5 * u, sz - 10 * u, sz - 10 * u);
        if (it.n > 1) {
          ctx.font = `bold ${10 * u}px "Noto Sans KR", sans-serif`;
          ctx.textAlign = 'right';
          ctx.fillStyle = '#000'; ctx.fillText(it.n, x + sz - 2 * u, y0 + sz - 2 * u);
          ctx.fillStyle = '#fff'; ctx.fillText(it.n, x + sz - 3 * u, y0 + sz - 3 * u);
        }
      }
      ctx.font = `${8 * u}px "Noto Sans KR", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillText(i + 1, x + 3 * u, y0 + 10 * u);
    }
    const it = inv[Local.sel];
    if (it && hotbarNameT > 0) {
      ctx.globalAlpha = Math.min(1, hotbarNameT);
      ctx.font = `${13 * u}px "Nanum Myeongjo", serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#000'; ctx.fillText(AF.items[it.id].label, W / 2 + u, y0 - 9 * u);
      ctx.fillStyle = '#f0e0c0'; ctx.fillText(AF.items[it.id].label, W / 2, y0 - 10 * u);
      ctx.globalAlpha = 1;
    }
  }

  function drawBossBar(u, dt) {
    const boss = G.enemyList.find((e) => AF.enemies[e.k].boss && e.s !== 'dormant');
    if (!boss) { bossGhost = 1; return; }
    const f = boss.hp / boss.mh;
    bossGhost = Math.max(f, bossGhost - dt * 0.25);
    const w = Math.min(W * 0.6, 640 * u), x = (W - w) / 2, y = H - 100 * u;
    ctx.font = `${14 * u}px "Nanum Myeongjo", serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#000'; ctx.fillText(AF.enemies[boss.k].label, x + u, y - 7 * u);
    ctx.fillStyle = '#e8d8b8'; ctx.fillText(AF.enemies[boss.k].label, x, y - 8 * u);
    hudBar(x, y, w, 8 * u, f, bossGhost, '#8a1e18', '#d0a040');
  }

  function mix(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }

  return { init, draw, mouseWorld, snapCamera, sparks, dust, debris, embersBurst, parryFlash, text, shake, event };
})();
