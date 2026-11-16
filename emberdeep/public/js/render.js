// 잿불 심연 — 렌더러 v2
// 하늘(구름·별·원경 산맥·안개) → 배경벽+그림자 → 블록(노출 면 자동 처리) → 스프라이트 → 조명(어둠) →
// 발광(횃불 불꽃, 광원 블룸, 입자) → 글자/표시 → 색보정·비네트 → HUD
'use strict';
const R = (() => {
  const T = AF.TILE, P = AF.P;
  let cv, ctx, W = 0, H = 0, dpr = 1, scale = 2, camX = 0, camY = 0, viewX = 0, viewY = 0, shakeA = 0;
  let lightCv, lightCtx, light = null, lightFrame = 0;
  const surfCache = new Map();
  let lights = [];
  let stars = null, clouds = [];
  const lerp = AF.lerp, clamp = AF.clamp;
  const now = () => performance.now() / 1000;

  function surf(x) {
    let v = surfCache.get(x);
    if (v === undefined) { v = G.world.surfaceY(x); if (surfCache.size > 6000) surfCache.clear(); surfCache.set(x, v); }
    return v;
  }

  function init(canvas) {
    cv = canvas;
    ctx = cv.getContext('2d');
    lightCv = document.createElement('canvas');
    lightCtx = lightCv.getContext('2d');
    buildSkyAssets();
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = cv.width = Math.floor(innerWidth * dpr);
    H = cv.height = Math.floor(innerHeight * dpr);
    scale = Math.max(2, Math.round(W / (T * 42)));
  }
  function mouseWorld() { return { x: viewX + (Input.mouse.x * dpr) / scale, y: viewY + (Input.mouse.y * dpr) / scale }; }
  function snapCamera() { const b = Local.b; if (!b) return; camX = b.x - W / scale / 2; camY = b.y - H / scale / 2; }

  function buildSkyAssets() {
    stars = TX.mk((g) => {
      for (let i = 0; i < 260; i++) {
        const x = Math.random() * 512, y = Math.random() * 512, s = Math.random();
        g.fillStyle = `rgba(255,${230 + s * 25},${210 + s * 45},${0.3 + s * 0.7})`;
        g.fillRect(x, y, s > 0.92 ? 2 : 1, s > 0.92 ? 2 : 1);
      }
    }, 512, 512);
    for (let i = 0; i < 5; i++) {
      clouds.push(TX.mk((g) => {
        const n = 6 + Math.floor(Math.random() * 5);
        for (let k = 0; k < n; k++) {
          const x = 40 + Math.random() * 160, y = 40 + Math.random() * 24, r = 14 + Math.random() * 22;
          const gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
      }, 240, 100));
    }
  }

  // ═════════════ 이펙트 API (다른 모듈에서 사용) ═════════════
  const sparks = (x, y, c, n) => FX.sparks(x, y, c, n);
  const dust = (x, y, n) => FX.dust(x, y, n);
  const debris = (x, y, b) => FX.debris(x, y, b);
  const embersBurst = (x, y, n, seek) => FX.embers(x, y, n, seek);
  const text = (x, y, s, c, big) => FX.text(x, y, s, c, big);
  function shake(a) { shakeA = Math.max(shakeA, a); }
  function parryFlash(x, y) {
    FX.sparks(x, y, '#fff6d0', 22);
    FX.ring(x, y, 'rgba(255,246,208,1)', 34, 0.35, 4);
    FX.flash(0.5);
    shake(6);
  }

  function event(ev) {
    switch (ev.k) {
      case 'hit':
        FX.text(ev.x + (Math.random() - 0.5) * 10, ev.y - 4, String(ev.n), ev.c ? '#ff5a40' : '#f6ead2', ev.c);
        G.hitT.set(ev.e, now());
        if (ev.c) { FX.sparks(ev.x, ev.y + 8, '#ff3a2a', 30); FX.ring(ev.x, ev.y + 8, 'rgba(255,80,50,1)', 40, 0.4, 5); FX.flash(0.35, '255,60,40'); shake(9); }
        FX.ash(ev.x, ev.y + 10, 3);
        break;
      case 'phit':
        if (ev.id === G.id) FX.text(ev.x, ev.y - 8, '-' + ev.n, '#ff6a5a', ev.n >= 30);
        else { FX.text(ev.x, ev.y - 8, String(ev.n), '#ffa090'); FX.sparks(ev.x, ev.y + 8, '#d04030', 6); G.hitT.set('p' + ev.id, now()); }
        break;
      case 'parry': FX.sparks(ev.x, ev.y, '#fff6d0', 18); FX.ring(ev.x, ev.y, 'rgba(255,246,208,1)', 30, 0.35, 3); FX.text(ev.x, ev.y - 14, '패리!', '#fff1b0', true); break;
      case 'kill':
        FX.ash(ev.x, ev.y, 22); FX.embers(ev.x, ev.y, 18, false);
        FX.add({ x: ev.x, y: ev.y, color: 'rgb(255,130,50)', size: 30, life: 0.3, kind: 'glow' });
        break;
      case 'pdeath': FX.ash(ev.x, ev.y, 34); FX.embers(ev.x, ev.y, 24, false); break;
      case 'heal':
        for (let i = 0; i < 16; i++) FX.add({ x: ev.x + (Math.random() - 0.5) * 16, y: ev.y + 28 - Math.random() * 28, vy: -40 - Math.random() * 50, color: 'rgb(255,179,71)', size: 1.6, life: 0.9, kind: 'ember' });
        FX.ring(ev.x, ev.y + 14, 'rgba(255,180,90,1)', 22, 0.5, 2);
        break;
      case 'quake': shake(10); FX.dust(ev.x, ev.y, 18); FX.ring(ev.x, ev.y - 4, 'rgba(255,120,50,1)', 70, 0.45, 4); break;
      case 'bossawake': UI.banner('심연의 파수꾼', 'boss'); shake(12); FX.flash(0.3, '255,90,40'); break;
      case 'phase2': UI.toast('파수꾼의 잔불이 격렬하게 타오른다!'); shake(14); FX.flash(0.5, '255,90,40'); FX.embers(ev.x, ev.y + 20, 50, false); break;
      case 'bossdead': UI.banner('거대한 잔불을 거두었다', 'victory'); FX.flash(0.6, '255,200,120'); break;
    }
  }

  // ═════════════ 메인 ═════════════
  function draw(dt) {
    const b = Local.b;
    if (!b || !G.world) return;
    const t = now();
    const vw = W / scale, vh = H / scale;
    const mw = mouseWorld();
    const look = clamp((mw.x - b.x) * 0.12, -40, 40);
    const tx = b.x + P.w / 2 - vw / 2 + Local.f * 14 + look, ty = b.y + P.h / 2 - vh / 2 - 14 + clamp((mw.y - b.y) * 0.08, -24, 24);
    const k = Math.min(1, dt * 5);
    camX += (tx - camX) * k; camY += (ty - camY) * k;
    camY = clamp(camY, -vh * 0.5, AF.WH * T - vh);
    shakeA *= Math.pow(0.002, dt);
    const sx = (Math.random() - 0.5) * shakeA, sy = (Math.random() - 0.5) * shakeA;
    viewX = Math.round((camX + sx) * scale) / scale;
    viewY = Math.round((camY + sy) * scale) / scale;

    const camTile = (viewY + vh / 2) / T, camCol = Math.floor((viewX + vw / 2) / T);
    const ug = clamp((camTile - surf(camCol) - 2) / 14, 0, 1);
    const deep = clamp((camTile - 96) / 20, 0, 1);
    const night = 1 - AF.skyLight(G.time) / 15;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    drawSky(vw, vh, t, ug);
    ctx.setTransform(scale, 0, 0, scale, -viewX * scale, -viewY * scale);
    const x0 = Math.floor(viewX / T) - 1, x1 = Math.floor((viewX + vw) / T) + 1;
    const y0 = Math.max(0, Math.floor(viewY / T) - 1), y1 = Math.min(AF.WH - 1, Math.floor((viewY + vh) / T) + 1);
    drawTiles(x0, x1, y0, y1);

    for (const e of G.enemyList) SPR.drawEnemy(ctx, scale, e);
    for (const p of G.playerList) {
      const ht = G.hitT.get('p' + p.i) || 0;
      SPR.drawPlayer(ctx, scale, { id: p.i, x: p.rx, y: p.ry, f: p.f, anim: p.a, at: p.tt, color: p.c, held: p.h, vx: p.vx, vy: 0, phase: p.rx * 0.22, mining: p.a === 'mine', flash: t - ht < 0.15 ? 0.3 : 0 });
    }
    const it = G.self.inv[Local.sel];
    SPR.drawPlayer(ctx, scale, {
      id: 'me', x: b.x, y: b.y, f: Local.f, anim: Local.anim, at: Local.at, color: G.color, held: it && it.id,
      vx: b.vx, vy: b.vy, phase: b.x * 0.22, combo: Local.combo, mining: Local.mine.on, flash: Local.flash,
      iflash: Local.anim === 'roll' && Local.iframes(),
      alpha: Local.inv > 0 && Local.anim !== 'hurt' && Math.floor(Local.inv * 16) % 2 ? 0.55 : 1,
    });
    for (const pr of G.projList) SPR.drawProj(ctx, pr);
    FX.update(dt);
    FX.drawShaded(ctx);

    if (++lightFrame % 2 === 0 || !light) light = computeLight(x0, x1, y0, y1);
    drawDarkness(night, ug, deep);
    drawGlows(t);
    FX.ambient(dt, viewX, viewY, vw, vh, ug > 0.5, night > 0.5);
    FX.drawGlow(ctx, viewX, viewY);
    FX.drawTexts(ctx, dt);
    drawHover(t);
    drawTags(t);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    grade(night, ug, deep);
    FX.drawFlash(ctx, W, H);
    HUD.draw(ctx, W, H, dpr, dt);
    drawCursor(t);
  }

  // ═════════════ 하늘 ═════════════
  function mixc(a, b2, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b2.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
    return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
  }
  function skyColors(tod) {
    const d = ((tod % 1) + 1) % 1;
    const day = ['#3d72b0', '#93b8d8', '#ecd2a8'], dusk = ['#2a2856', '#b0566a', '#f6a860'], nightC = ['#070a1c', '#141c3a', '#2a2540'];
    const mix3 = (A, B, k) => A.map((c, i) => mixc(c, B[i], k));
    if (d < 0.5) return day;
    if (d < 0.58) return mix3(day, dusk, (d - 0.5) / 0.08);
    if (d < 0.64) return mix3(dusk, nightC, (d - 0.58) / 0.06);
    if (d < 0.9) return nightC;
    if (d < 0.95) return mix3(nightC, dusk, (d - 0.9) / 0.05);
    return mix3(dusk, day, (d - 0.95) / 0.05);
  }

  function drawSky(vw, vh, t, ug) {
    const sl = AF.skyLight(G.time) / 15;
    const [c0, c1, c2] = skyColors(G.time);
    const horizon = ((58 * T - viewY) * scale);
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(H, horizon + 200));
    g.addColorStop(0, c0); g.addColorStop(0.55, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (ug >= 1) { ctx.fillStyle = '#060508'; ctx.fillRect(0, 0, W, H); return; }
    ctx.globalAlpha = 1 - ug;
    // 별
    const nightA = clamp(1 - sl * 1.4, 0, 1);
    if (nightA > 0) {
      ctx.globalAlpha = nightA * (1 - ug);
      for (let y = -((viewY * 0.05 * scale) % 512 + 512) % 512 - 512; y < H; y += 512) for (let x = -((viewX * 0.05 * scale) % 512 + 512) % 512; x < W; x += 512) ctx.drawImage(stars, x, y);
      ctx.globalAlpha = nightA * (1 - ug) * (0.5 + Math.sin(t * 1.3) * 0.5);
      ctx.drawImage(stars, 200, 120, 512, 512, 0, 0, W, H);
    }
    // 해/달
    const d = ((G.time % 1) + 1) % 1;
    const isDay = d < 0.6 || d > 0.92;
    const arc = isDay ? (d < 0.6 ? (d + 0.08) / 0.68 : (d - 0.92) / 0.68) : (d - 0.6) / 0.32;
    const ox = W * (0.08 + arc * 0.84), oy = H * 0.62 - Math.sin(arc * Math.PI) * H * 0.5 + (40 * T - viewY) * scale * 0.06;
    ctx.globalAlpha = 1 - ug;
    ctx.globalCompositeOperation = 'lighter';
    const rad = (isDay ? 26 : 18) * dpr;
    ctx.drawImage(FX.glow(isDay ? 'rgb(255,200,130)' : 'rgb(150,170,220)'), ox - rad * 5, oy - rad * 5, rad * 10, rad * 10);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = isDay ? '#fff2d0' : '#e4e8f4';
    ctx.beginPath(); ctx.arc(ox, oy, rad, 0, Math.PI * 2); ctx.fill();
    if (!isDay) { ctx.fillStyle = 'rgba(150,160,190,0.45)'; ctx.beginPath(); ctx.arc(ox - rad * 0.3, oy - rad * 0.2, rad * 0.25, 0, 7); ctx.arc(ox + rad * 0.35, oy + rad * 0.3, rad * 0.18, 0, 7); ctx.fill(); }
    // 구름
    ctx.globalAlpha = (0.35 + sl * 0.4) * (1 - ug);
    for (let i = 0; i < 9; i++) {
      const cw = 240 * dpr * (1 + (i % 3) * 0.4), span = W + cw * 2;
      const cx = (((i * 397 + t * (6 + (i % 4) * 3) * dpr - viewX * 0.08 * scale * (0.5 + (i % 3) * 0.3)) % span) + span) % span - cw;
      const cy = (40 + (i * 53) % 160) * dpr - (viewY - 40 * T) * scale * 0.04;
      ctx.drawImage(clouds[i % clouds.length], cx, cy, cw, cw * 0.42);
    }
    // 원경 산맥 (멀수록 하늘색에 녹아든다)
    // [가로 시차, 세로 시차, 높이 올림, 진폭, 노이즈 주기(px), 안개]
    const layers = [[0.06, 0.12, 190, 150, 560, 0.72], [0.14, 0.22, 135, 120, 430, 0.5], [0.26, 0.36, 80, 80, 300, 0.28], [0.42, 0.52, 30, 45, 210, 0.1]];
    const silhouette = mixc('#1c1a24', '#0a0a10', 1 - sl);
    const hz = (58 * T - viewY) * scale;
    layers.forEach(([par, vpar, lift, amp, per, haze], li) => {
      ctx.globalAlpha = 1 - ug;
      const baseY = hz * vpar + (1 - vpar) * H * 0.56 - lift * dpr;
      ctx.fillStyle = mixc(silhouette, c1, haze * (0.45 + sl * 0.5));
      ctx.beginPath();
      ctx.moveTo(0, H);
      const step = 4 * dpr;
      for (let x = 0; x <= W + step; x += step) {
        const wx = (viewX * scale * par + x) / (per * dpr);
        let h = AF.fbm1(wx, 77 + li * 31, 4) * amp * dpr * 1.6;
        if (li === 3) { const tn = AF.noise1(wx * 14, 9); h += Math.max(0, tn - 0.45) * 60 * dpr; } // 숲 실루엣
        ctx.lineTo(x, baseY - h);
      }
      ctx.lineTo(W, H);
      ctx.fill();
      // 산자락 안개
      const fg = ctx.createLinearGradient(0, baseY - 70 * dpr, 0, baseY + 30 * dpr);
      fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, mixc(c2, '#000000', 0.35) + '66');
      ctx.fillStyle = fg; ctx.fillRect(0, baseY - 70 * dpr, W, 100 * dpr);
    });
    ctx.globalAlpha = 1;
  }

  // ═════════════ 타일 ═════════════
  function drawTiles(x0, x1, y0, y1) {
    const world = G.world, B = AF.blocks;
    lights = [];
    for (let x = x0; x <= x1; x++) {
      if (!G.ready.has(Math.floor(x / AF.CW))) { ctx.fillStyle = '#050407'; ctx.fillRect(x * T, y0 * T, T, (y1 - y0 + 1) * T); continue; }
      const s = surf(x);
      for (let y = y0; y <= y1; y++) {
        const id = world.get(x, y), bl = B[id];
        // 배경벽 + 그림자
        if (y > s && !bl.solid) {
          const tyy = world.tunnelY(x), A = AF.ARENA;
          const inRuin = (tyy !== null && y >= tyy - 4 && y <= tyy + 1) || (x >= A.x - 2 && x < A.x + A.w + 2 && y >= A.y - 2 && y <= A.y + A.h + 1);
          ctx.drawImage(TX.wall(inRuin ? 'ruin' : y - s < 5 ? 'dirt' : y > 100 ? 'deep' : 'stone', x, y), x * T, y * T);
          if (B[world.get(x, y - 1)].solid) ctx.drawImage(TX.ao.top, x * T, y * T);
          if (B[world.get(x, y + 1)].solid) ctx.drawImage(TX.ao.bottom, x * T, y * T);
          if (B[world.get(x - 1, y)].solid) ctx.drawImage(TX.ao.left, x * T, y * T);
          if (B[world.get(x + 1, y)].solid) ctx.drawImage(TX.ao.right, x * T, y * T);
        }
        if (!id) continue;
        let mask = 0;
        if (bl.solid) {
          if (!B[world.get(x, y - 1)].solid) mask |= 1;
          if (!B[world.get(x + 1, y)].solid) mask |= 2;
          if (!B[world.get(x, y + 1)].solid) mask |= 4;
          if (!B[world.get(x - 1, y)].solid) mask |= 8;
        }
        ctx.drawImage(TX.tile(id, x, y, mask), x * T, y * T);
        if (id === AF.B.grass && (mask & 1)) ctx.drawImage(TX.tufts[((x * 2654435761) >>> 0) % 6], x * T, y * T - 7);
        if (bl.light) lights.push([x, y, id]);
      }
    }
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
    for (const p of G.playerList) dyn(p.rx + P.w / 2, p.ry + P.h / 2, 7);
    for (const pr of G.projList) if (pr.k === 'wave') dyn(pr.rx, pr.ry, 10);
    for (const e of G.enemyList) if (AF.enemies[e.k].boss) dyn(e.rx + 20, e.ry + 20, e.ph === 2 ? 11 : 8);
    if (G.self.lost) dyn(G.self.lost.x, G.self.lost.y, 7);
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
    // 탐험 기록 (미니맵)
    for (let x = 0; x < w; x++) {
      const wx = lx0 + x, ch = Math.floor(wx / AF.CW);
      if (!G.ready.has(ch)) continue;
      let ex = G.explored.get(ch);
      if (!ex) G.explored.set(ch, (ex = new Uint8Array(AF.CW * AF.WH)));
      const lx = wx - ch * AF.CW;
      for (let y = 0; y < h; y++) if (L[y * w + x] >= 3) ex[(ly0 + y) * AF.CW + lx] = 1;
    }
    return { lx0, ly0, w, h, L };
  }

  function drawDarkness(night, ug, deep) {
    const { lx0, ly0, w, h, L } = light;
    if (lightCv.width !== w || lightCv.height !== h) { lightCv.width = w; lightCv.height = h; }
    const img = lightCtx.createImageData(w, h), d = img.data;
    const r = 4 + deep * 8, g = 4 + night * 3, b = 10 + night * 10 + ug * 4;
    for (let i = 0; i < L.length; i++) {
      const a = Math.min(0.94, Math.pow(1 - L[i] / 15, 1.45));
      d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = a * 255;
    }
    lightCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lightCv, lx0 * T, ly0 * T, w * T, h * T);
    ctx.imageSmoothingEnabled = false;
  }

  const LIGHT_COL = { torch: 'rgb(255,160,70)', shrine: 'rgb(255,130,50)', old_shrine: 'rgb(255,130,50)', furnace: 'rgb(255,110,40)', ember_ore: 'rgb(255,100,40)' };
  function flameShape(x, y, s, t, seed) {
    const fl = Math.sin(t * 11 + seed) * 0.12 + Math.sin(t * 17 + seed * 2) * 0.08;
    const lay = (k, col, dx) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x + dx * k, y - s * (1.2 + fl) * k);
      ctx.quadraticCurveTo(x + s * 0.7 * k, y - s * 0.2 * k, x + s * 0.4 * k, y + s * 0.3 * k);
      ctx.quadraticCurveTo(x, y + s * 0.5 * k, x - s * 0.4 * k, y + s * 0.3 * k);
      ctx.quadraticCurveTo(x - s * 0.7 * k, y - s * 0.2 * k, x + dx * k, y - s * (1.2 + fl) * k);
      ctx.fill();
    };
    lay(1, 'rgba(230,80,24,0.95)', Math.sin(t * 7 + seed) * 0.8);
    lay(0.7, 'rgba(255,160,60,0.95)', Math.sin(t * 9 + seed) * 0.5);
    lay(0.4, 'rgba(255,245,200,1)', 0);
  }
  function drawGlows(t) {
    ctx.globalCompositeOperation = 'lighter';
    for (const [x, y, id] of lights) {
      const bl = AF.blocks[id];
      const col = LIGHT_COL[bl.name] || 'rgb(255,150,70)';
      const fl = 0.85 + Math.sin(t * 9 + x * 3.1) * 0.07 + Math.sin(t * 23 + y) * 0.05;
      const r = bl.light * (bl.name === 'ember_ore' ? 2.2 : 4.2) * fl;
      ctx.globalAlpha = bl.name === 'ember_ore' ? 0.35 : 0.45;
      ctx.drawImage(FX.glow(col), x * T + 8 - r, y * T + 6 - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (const [x, y, id] of lights) {
      const name = AF.blocks[id].name;
      if (name === 'torch') {
        flameShape(x * T + 8, y * T + 5, 3.2, t, x * 7 + y);
        if (Math.random() < 0.04) FX.add({ x: x * T + 8, y: y * T + 2, vy: -30, vx: (Math.random() - 0.5) * 10, color: 'rgb(255,179,71)', size: 1, life: 0.7, kind: 'ember' });
      } else if (name === 'shrine' || name === 'old_shrine') {
        flameShape(x * T + 8, y * T + 8, 4.6, t, x * 5 + y);
        if (Math.random() < 0.2) FX.add({ x: x * T + 4 + Math.random() * 8, y: y * T + 5, vy: -22 - Math.random() * 25, vx: (Math.random() - 0.5) * 12, color: Math.random() < 0.5 ? 'rgb(255,138,58)' : 'rgb(255,210,122)', size: 1.3, life: 1.5, kind: 'ember' });
      } else if (name === 'furnace' && Math.random() < 0.05) {
        FX.add({ x: x * T + 8, y: y * T + 9, vy: -20, color: 'rgb(255,138,58)', size: 1, life: 0.6, kind: 'ember' });
      } else if (name === 'ember_ore' && Math.random() < 0.01) {
        FX.add({ x: x * T + Math.random() * 16, y: y * T + Math.random() * 16, vy: -8, color: 'rgb(255,160,80)', size: 1, life: 1, kind: 'ember' });
      }
    }
    // 잃어버린 잔불
    const Lo = G.self.lost;
    if (Lo) {
      const p = 1 + Math.sin(t * 4) * 0.2;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(FX.glow('rgb(255,150,60)'), Lo.x - 22 * p, Lo.y - 22 * p, 44 * p, 44 * p);
      ctx.drawImage(FX.glow('rgb(255,240,200)'), Lo.x - 5, Lo.y - 5, 10, 10);
      ctx.globalCompositeOperation = 'source-over';
      if (Math.random() < 0.35) FX.add({ x: Lo.x + (Math.random() - 0.5) * 8, y: Lo.y, vy: -35, color: 'rgb(255,179,71)', size: 1.3, life: 0.9, kind: 'ember' });
    }
  }

  // ═════════════ 표시 ═════════════
  function drawHover(t) {
    const h = Local.hover;
    if (!h || UI.blocking()) return;
    const x = h.x * T, y = h.y * T, a = 0.55 + Math.sin(t * 5) * 0.2;
    ctx.strokeStyle = `rgba(255,236,200,${a})`;
    ctx.lineWidth = 1;
    const c = 4;
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + T, y, -1, 1], [x, y + T, 1, -1], [x + T, y + T, -1, -1]]) {
      ctx.moveTo(cx + dx * 0.5, cy + dy * c); ctx.lineTo(cx + dx * 0.5, cy + dy * 0.5); ctx.lineTo(cx + dx * c, cy + dy * 0.5);
    }
    ctx.stroke();
    if (Local.mine.on && Local.mine.x === h.x && Local.mine.y === h.y) {
      const bl = G.world.block(h.x, h.y), pr = Math.min(1, Local.mine.t / AF.mineTime(bl, Local.held()));
      ctx.fillStyle = `rgba(0,0,0,${pr * 0.35})`;
      ctx.fillRect(x, y, T, T);
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      const n = Math.floor(pr * 7), cx = x + 8, cy = y + 8;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const an = i * 2.4 + h.x;
        const r1 = 2 + pr * 6;
        ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(an) * r1 * 0.6, cy + Math.sin(an) * r1 * 0.6 + 1); ctx.lineTo(cx + Math.cos(an) * r1, cy + Math.sin(an) * r1);
      }
      ctx.stroke();
      // 진행 링
      ctx.strokeStyle = 'rgba(255,220,160,0.8)';
      ctx.beginPath(); ctx.arc(cx, y - 5, 3, -Math.PI / 2, -Math.PI / 2 + pr * Math.PI * 2); ctx.stroke();
    }
  }

  function textOutlined(s, x, y, col, size, weight) {
    ctx.font = `${weight || 700} ${size}px "Noto Sans KR", sans-serif`;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,6,6,0.85)';
    ctx.strokeText(s, x, y);
    ctx.fillStyle = col;
    ctx.fillText(s, x, y);
  }
  function smallBar(x, y, w, h, f, col, ghost) {
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = 'rgba(60,30,30,0.9)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = col; ctx.fillRect(x, y, w * clamp(f, 0, 1), h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(x, y, w * clamp(f, 0, 1), h * 0.4);
  }
  function drawTags(t) {
    ctx.textAlign = 'center';
    for (const p of G.playerList) {
      const x = p.rx + P.w / 2, y = p.ry - 14;
      textOutlined(p.n, x, y, p.c || '#fff', 6.5, 700);
      if (p.hp < p.mh && p.a !== 'dead') smallBar(x - 11, y + 2.5, 22, 1.8, p.hp / p.mh, '#c0392b');
    }
    for (const e of G.enemyList) {
      const def = AF.enemies[e.k];
      if (def.boss || e.hp >= e.mh) continue;
      smallBar(e.rx + def.w / 2 - 12, e.ry - (def.look === 'knight' ? 16 : 10), 24, 2, e.hp / e.mh, '#c43a2a');
    }
    // 상호작용 안내
    if (Local.b && !G.dead && !UI.blocking()) {
      const tx = Math.floor(Local.cx() / T), ty = Math.floor(Local.cy() / T);
      const s = AF.nearInteract(G.world, tx, ty, 'shrine', 2);
      if (s) {
        const x = s.x * T + 8, y = s.y * T - 14 + Math.sin(t * 3) * 1.5;
        ctx.fillStyle = 'rgba(10,8,8,0.8)';
        ctx.fillRect(x - 25, y - 7, 50, 12);
        ctx.strokeStyle = 'rgba(255,200,130,0.6)'; ctx.lineWidth = 0.5; ctx.strokeRect(x - 25, y - 7, 50, 12);
        ctx.fillStyle = '#3a2e24'; ctx.fillRect(x - 22, y - 5, 8, 8);
        ctx.strokeStyle = '#d8b080'; ctx.strokeRect(x - 22, y - 5, 8, 8);
        ctx.textAlign = 'center';
        textOutlined('F', x - 18, y + 1.6, '#ffe8c0', 6, 800);
        textOutlined('제단에서 쉬기', x + 5, y + 1.6, '#ffd8a0', 5.5, 600);
      }
    }
  }

  function grade(night, ug, deep) {
    ctx.globalCompositeOperation = 'soft-light';
    const surfaceNight = night * (1 - ug);
    if (surfaceNight > 0.05) { ctx.fillStyle = `rgba(40,60,150,${0.45 * surfaceNight})`; ctx.fillRect(0, 0, W, H); }
    if (ug > 0.05) { ctx.fillStyle = `rgba(60,70,120,${0.35 * ug * (1 - deep)})`; ctx.fillRect(0, 0, W, H); }
    if (deep > 0.05) { ctx.fillStyle = `rgba(160,60,30,${0.35 * deep})`; ctx.fillRect(0, 0, W, H); }
    if (night < 0.2 && ug < 0.5) { ctx.fillStyle = 'rgba(255,200,140,0.18)'; ctx.fillRect(0, 0, W, H); }
    ctx.globalCompositeOperation = 'source-over';
    // 비네트
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${0.3 + ug * 0.25 + night * 0.15})`);
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    // 피격/빈사
    const s = G.self;
    const low = s.hp / s.mhp;
    const hurt = Math.max(Local.flash * 0.9, low < 0.3 && !G.dead ? 0.22 + Math.sin(now() * 5) * 0.1 : 0);
    if (hurt > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.85);
      g.addColorStop(0, 'rgba(140,0,0,0)'); g.addColorStop(1, `rgba(140,0,0,${Math.min(0.7, hurt)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (G.dead) { ctx.fillStyle = 'rgba(20,0,0,0.35)'; ctx.fillRect(0, 0, W, H); }
  }

  function drawCursor(t) {
    if (UI.blocking()) return;
    const x = Input.mouse.x * dpr, y = Input.mouse.y * dpr, u = dpr;
    const held = Local.held();
    const combat = !!(held && held.weapon);
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 3 * u;
    ctx.beginPath(); ctx.arc(x, y, 7 * u, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = combat ? 'rgba(255,170,110,0.95)' : 'rgba(255,240,215,0.9)'; ctx.lineWidth = 1.4 * u;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) { const a0 = i * Math.PI / 2 + 0.35 + (combat ? t * 0.8 : 0); ctx.moveTo(x + Math.cos(a0) * 7 * u, y + Math.sin(a0) * 7 * u); ctx.arc(x, y, 7 * u, a0, a0 + 0.9); }
    ctx.stroke();
    ctx.fillStyle = combat ? '#ffb070' : '#fff4e0';
    ctx.fillRect(x - u, y - u, 2 * u, 2 * u);
  }

  return { init, draw, mouseWorld, snapCamera, sparks, dust, debris, embersBurst, parryFlash, text, shake, event, surf };
})();
