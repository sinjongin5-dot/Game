// 잿불 심연 — HUD v2: 장식 바, 잔불 병, 잔불 카운터, 핫바, 미니맵(탐험한 곳만), 획득 알림, 보스 바
'use strict';
const HUD = (() => {
  const T = AF.TILE;
  const MW = 90, MH = 60; // 미니맵 타일 범위
  const mm = document.createElement('canvas'); mm.width = MW; mm.height = MH;
  const mmc = mm.getContext('2d');
  const mmImg = mmc.createImageData(MW, MH);
  let mmT = 0, mmOrigin = { x: 0, y: 0 }, mmShrines = [];
  let hpGhost = 100, staGhost = 100, bossGhost = 1, emShown = 0, emPop = 0, nameT = 0, lastSel = -1;
  const feed = [];
  const clamp = AF.clamp;
  const SERIF = '"Nanum Myeongjo", serif', SANS = '"Noto Sans KR", sans-serif';

  function addFeed(id, n, text) {
    const ex = feed.find((f) => f.id === id && id && f.life > 1);
    if (ex) { ex.n += n; ex.life = 3.2; ex.pop = 0.25; return; }
    feed.push({ id, n, text, life: 3.2, pop: 0.25 });
    if (feed.length > 6) feed.shift();
  }

  // ── 그리기 도구 ──
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function frame(c, x, y, w, h, u, glow) {
    c.fillStyle = 'rgba(8,6,6,0.82)';
    rr(c, x - 3 * u, y - 3 * u, w + 6 * u, h + 6 * u, 3 * u); c.fill();
    c.strokeStyle = glow ? 'rgba(255,200,130,0.85)' : 'rgba(150,120,90,0.55)';
    c.lineWidth = 1 * u;
    rr(c, x - 2.5 * u, y - 2.5 * u, w + 5 * u, h + 5 * u, 2.5 * u); c.stroke();
    c.strokeStyle = 'rgba(255,230,190,0.08)';
    c.beginPath(); c.moveTo(x - 1.5 * u, y - 1.5 * u); c.lineTo(x + w + 1.5 * u, y - 1.5 * u); c.stroke();
  }
  function diamond(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.fill(); }
  function bar(c, x, y, w, h, u, f, ghost, cols, ghostCol, t) {
    frame(c, x, y, w, h, u);
    c.fillStyle = 'rgba(30,20,20,0.95)'; c.fillRect(x, y, w, h);
    if (ghost > f) { c.fillStyle = ghostCol; c.fillRect(x, y, w * clamp(ghost, 0, 1), h); }
    const fw = w * clamp(f, 0, 1);
    if (fw > 0) {
      const g = c.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, cols[0]); g.addColorStop(0.45, cols[1]); g.addColorStop(1, cols[2]);
      c.fillStyle = g; c.fillRect(x, y, fw, h);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(x, y, fw, Math.max(1, h * 0.28));
      // 흐르는 광택
      const sx = x + ((t * 0.25) % 1.4 - 0.2) * w;
      const sg = c.createLinearGradient(sx - 30 * u, 0, sx + 30 * u, 0);
      sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.14)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
      c.save(); c.beginPath(); c.rect(x, y, fw, h); c.clip(); c.fillStyle = sg; c.fillRect(x, y, fw, h); c.restore();
      c.fillStyle = 'rgba(255,240,220,0.6)'; c.fillRect(x + fw - u, y, u, h);
    }
    diamond(c, x + w + 3 * u, y + h / 2, 3.5 * u, '#8a6a48');
    diamond(c, x + w + 3 * u, y + h / 2, 2 * u, '#d8b080');
  }
  function flame(c, x, y, s, t) {
    const fl = Math.sin(t * 9) * 0.08 + Math.sin(t * 13) * 0.05;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.drawImage(FX.glow('rgb(255,120,40)'), x - s * 1.6, y - s * 1.8, s * 3.2, s * 3.2);
    c.restore();
    const layer = (k, col) => {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(x, y - s * (1.1 + fl) * k);
      c.quadraticCurveTo(x + s * 0.75 * k, y - s * 0.2 * k, x + s * 0.45 * k, y + s * 0.35 * k);
      c.quadraticCurveTo(x, y + s * 0.6 * k, x - s * 0.45 * k, y + s * 0.35 * k);
      c.quadraticCurveTo(x - s * 0.75 * k, y - s * 0.2 * k, x, y - s * (1.1 + fl) * k);
      c.fill();
    };
    layer(1, '#e0501c'); layer(0.72, '#ff9a3a'); layer(0.42, '#fff0b8');
  }
  function flask(c, x, y, s, full, t) {
    c.fillStyle = '#4a3220'; c.fillRect(x - s * 0.18, y - s * 0.95, s * 0.36, s * 0.22);
    c.fillStyle = 'rgba(200,190,170,0.5)'; c.fillRect(x - s * 0.24, y - s * 0.75, s * 0.48, s * 0.3);
    c.beginPath(); c.ellipse(x, y, s * 0.48, s * 0.5, 0, 0, Math.PI * 2);
    c.fillStyle = full ? 'rgba(60,40,30,0.9)' : 'rgba(40,34,32,0.9)'; c.fill();
    if (full) {
      c.save(); c.clip();
      const lvl = y - s * 0.2 + Math.sin(t * 3 + x) * s * 0.04;
      const g = c.createLinearGradient(0, lvl, 0, y + s * 0.5);
      g.addColorStop(0, '#ffd27a'); g.addColorStop(1, '#e05a1a');
      c.fillStyle = g; c.fillRect(x - s, lvl, s * 2, s);
      c.restore();
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.5;
      c.drawImage(FX.glow('rgb(255,140,50)'), x - s, y - s, s * 2, s * 2); c.restore();
    }
    c.strokeStyle = full ? 'rgba(255,220,170,0.7)' : 'rgba(140,120,100,0.5)'; c.lineWidth = s * 0.07;
    c.beginPath(); c.ellipse(x, y, s * 0.48, s * 0.5, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.fillRect(x - s * 0.28, y - s * 0.25, s * 0.08, s * 0.25);
  }

  function draw(ctx, W, H, u, dt) {
    const t = performance.now() / 1000, s = G.self, st = AF.playerStats(s.lv);
    // ── 생명/스태미나 ──
    hpGhost = s.hp >= hpGhost ? s.hp : Math.max(s.hp, hpGhost - dt * s.mhp * 0.3);
    staGhost = Local.sta >= staGhost ? Local.sta : Math.max(Local.sta, staGhost - dt * st.maxSta * 0.6);
    const x = 70 * u, y = 24 * u;
    // 레벨 엠블럼
    const ex = 38 * u, ey = 38 * u;
    ctx.fillStyle = 'rgba(8,6,6,0.85)'; ctx.beginPath(); ctx.arc(ex, ey, 24 * u, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(200,150,100,0.6)'; ctx.lineWidth = 1.5 * u; ctx.beginPath(); ctx.arc(ex, ey, 21 * u, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,200,140,0.15)'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.arc(ex, ey, 17 * u, 0, Math.PI * 2); ctx.stroke();
    flame(ctx, ex, ey + 2 * u, 11 * u, t);
    ctx.font = `800 ${10 * u}px ${SANS}`; ctx.textAlign = 'center';
    ctx.lineWidth = 3 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(AF.levelOf(s.lv), ex, ey + 19 * u);
    ctx.fillStyle = '#ffe8c0'; ctx.fillText(AF.levelOf(s.lv), ex, ey + 19 * u);
    const hpW = (160 + (s.mhp - 100) * 1.1) * u, stW = (140 + (st.maxSta - 100) * 1.1) * u;
    bar(ctx, x, y, hpW, 11 * u, u, s.hp / s.mhp, hpGhost / s.mhp, ['#e0584a', '#a8261c', '#5a0e0a'], 'rgba(230,180,90,0.85)', t);
    bar(ctx, x, y + 19 * u, stW, 7 * u, u, Math.max(0, Local.sta) / st.maxSta, staGhost / st.maxSta, ['#9ad07a', '#4a9a3a', '#1e4a1a'], 'rgba(200,220,120,0.5)', t + 3);
    ctx.font = `600 ${8.5 * u}px ${SANS}`; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,235,210,0.85)';
    ctx.fillText(`${s.hp} / ${s.mhp}`, x + 5 * u, y + 8.6 * u);
    // 잔불 병
    for (let i = 0; i < s.mfl; i++) flask(ctx, x + 8 * u + i * 17 * u, y + 44 * u, 13 * u, i < s.fl, t);
    ctx.font = `700 ${9 * u}px ${SANS}`;
    ctx.fillStyle = 'rgba(240,215,180,0.8)';
    keycap(ctx, x + s.mfl * 17 * u + 6 * u, y + 37 * u, 'R', u);

    // ── 잔불 카운터 ──
    emShown += (s.em - emShown) * Math.min(1, dt * 6);
    if (Math.abs(s.em - emShown) < 1) emShown = s.em;
    if (emPop > 0) emPop -= dt;
    const bx = W - 196 * u, by = H - 54 * u, bw = 176 * u, bh = 34 * u;
    frame(ctx, bx, by, bw, bh, u, emPop > 0);
    const eg = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    eg.addColorStop(0, 'rgba(90,40,16,0.55)'); eg.addColorStop(1, 'rgba(20,12,10,0.2)');
    ctx.fillStyle = eg; ctx.fillRect(bx, by, bw, bh);
    flame(ctx, bx + 18 * u, by + bh / 2 + 2 * u, 10 * u, t);
    ctx.textAlign = 'right';
    ctx.font = `800 ${(18 + (emPop > 0 ? emPop * 10 : 0)) * u}px ${SERIF}`;
    ctx.fillStyle = '#ffd9a0';
    ctx.shadowColor = 'rgba(255,120,40,0.7)'; ctx.shadowBlur = 10 * u;
    ctx.fillText(Math.round(emShown).toLocaleString(), bx + bw - 10 * u, by + bh / 2 + 6.5 * u);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left'; ctx.font = `${9 * u}px ${SANS}`; ctx.fillStyle = '#c08a5a';
    ctx.fillText('잔불', bx + 34 * u, by + bh / 2 + 3.5 * u);

    drawFeed(ctx, W, H, u, dt, bx, by);
    drawHotbar(ctx, W, H, u, dt, t);
    drawBoss(ctx, W, H, u, dt, t);
    drawMinimap(ctx, W, H, u, dt, t);
  }

  function keycap(ctx, x, y, k, u) {
    const w = 13 * u, h = 13 * u;
    ctx.fillStyle = '#2a2420'; rr(ctx, x, y, w, h, 2 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(200,170,130,0.6)'; ctx.lineWidth = u; rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 2 * u); ctx.stroke();
    ctx.fillStyle = '#f0e0c8'; ctx.textAlign = 'center'; ctx.font = `700 ${8 * u}px ${SANS}`;
    ctx.fillText(k, x + w / 2, y + h * 0.7);
    ctx.textAlign = 'left';
  }

  function drawFeed(ctx, W, H, u, dt, bx, by) {
    let yy = by - 12 * u;
    for (let i = feed.length - 1; i >= 0; i--) {
      const f = feed[i];
      f.life -= dt; if (f.pop > 0) f.pop -= dt;
      if (f.life <= 0) { feed.splice(i, 1); continue; }
      const a = Math.min(1, f.life * 2) * Math.min(1, (3.2 - f.life) * 6);
      const slide = (1 - Math.min(1, (3.2 - f.life) * 5)) * 30 * u;
      ctx.globalAlpha = a;
      const w = 150 * u, h = 24 * u, x = W - 20 * u - w + slide, y = yy - h;
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, 'rgba(10,8,8,0.7)'); g.addColorStop(1, 'rgba(10,8,8,0.8)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      if (f.id) { ctx.imageSmoothingEnabled = false; ctx.drawImage(TX.icon(f.id), x + w - 26 * u, y + 2 * u, 20 * u, 20 * u); }
      ctx.textAlign = 'right';
      ctx.font = `600 ${(11 + (f.pop > 0 ? f.pop * 8 : 0)) * u}px ${SANS}`;
      ctx.fillStyle = '#f0e2c8';
      ctx.fillText(f.text || `${AF.items[f.id].label}  +${f.n}`, x + w - (f.id ? 32 : 8) * u, y + 16 * u);
      yy -= h + 4 * u;
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  function drawHotbar(ctx, W, H, u, dt, t) {
    const inv = G.self.inv || [];
    const sz = 42 * u, gap = 5 * u, total = 9 * sz + 8 * gap;
    const x0 = (W - total) / 2, y0 = H - sz - 18 * u;
    if (Local.sel !== lastSel) { lastSel = Local.sel; nameT = 2.2; }
    nameT -= dt;
    // 받침
    const g = ctx.createLinearGradient(0, y0 - 10 * u, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g; ctx.fillRect(x0 - 40 * u, y0 - 10 * u, total + 80 * u, H - y0 + 10 * u);
    for (let i = 0; i < 9; i++) {
      const sel = i === Local.sel;
      const x = x0 + i * (sz + gap), y = y0 - (sel ? 4 * u : 0);
      ctx.fillStyle = sel ? 'rgba(70,44,22,0.92)' : 'rgba(14,11,10,0.8)';
      rr(ctx, x, y, sz, sz, 3 * u); ctx.fill();
      const ig = ctx.createLinearGradient(0, y, 0, y + sz);
      ig.addColorStop(0, 'rgba(255,255,255,0.07)'); ig.addColorStop(1, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = ig; rr(ctx, x, y, sz, sz, 3 * u); ctx.fill();
      ctx.strokeStyle = sel ? '#ffcf8a' : 'rgba(200,170,130,0.28)';
      ctx.lineWidth = (sel ? 2 : 1) * u;
      rr(ctx, x + 0.5, y + 0.5, sz - 1, sz - 1, 3 * u); ctx.stroke();
      if (sel) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + Math.sin(t * 3) * 0.1;
        ctx.drawImage(FX.glow('rgb(255,170,80)'), x - sz * 0.3, y - sz * 0.3, sz * 1.6, sz * 1.6); ctx.restore();
      }
      const it = inv[i];
      if (it) {
        ctx.imageSmoothingEnabled = false;
        const ic = TX.icon(it.id), pad = 6 * u;
        ctx.drawImage(ic, x + pad, y + pad, sz - pad * 2, sz - pad * 2);
        if (it.n > 1) {
          ctx.font = `800 ${10.5 * u}px ${SANS}`; ctx.textAlign = 'right';
          ctx.lineWidth = 3 * u; ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.strokeText(it.n, x + sz - 3 * u, y + sz - 3.5 * u);
          ctx.fillStyle = '#fff'; ctx.fillText(it.n, x + sz - 3 * u, y + sz - 3.5 * u);
        }
      }
      ctx.font = `600 ${8 * u}px ${SANS}`; ctx.textAlign = 'left';
      ctx.fillStyle = sel ? 'rgba(255,220,170,0.9)' : 'rgba(255,255,255,0.3)';
      ctx.fillText(i + 1, x + 4 * u, y + 11 * u);
    }
    const it = inv[Local.sel];
    if (it && nameT > 0) {
      const def = AF.items[it.id];
      ctx.globalAlpha = Math.min(1, nameT * 1.5);
      ctx.textAlign = 'center';
      ctx.font = `700 ${15 * u}px ${SERIF}`;
      const label = def.label, w = ctx.measureText(label).width;
      const yy = y0 - 16 * u;
      ctx.strokeStyle = 'rgba(220,180,130,0.45)'; ctx.lineWidth = u;
      ctx.beginPath(); ctx.moveTo(W / 2 - w / 2 - 50 * u, yy - 5 * u); ctx.lineTo(W / 2 - w / 2 - 10 * u, yy - 5 * u);
      ctx.moveTo(W / 2 + w / 2 + 10 * u, yy - 5 * u); ctx.lineTo(W / 2 + w / 2 + 50 * u, yy - 5 * u); ctx.stroke();
      ctx.lineWidth = 3 * u; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.strokeText(label, W / 2, yy);
      ctx.fillStyle = def.weapon ? '#ffe2b0' : '#f0e4d0'; ctx.fillText(label, W / 2, yy);
      ctx.globalAlpha = 1;
    }
  }

  function drawBoss(ctx, W, H, u, dt, t) {
    const boss = G.enemyList.find((e) => AF.enemies[e.k].boss && e.s !== 'dormant');
    if (!boss) { bossGhost = 1; return; }
    const f = boss.hp / boss.mh;
    bossGhost = Math.max(f, bossGhost - dt * 0.22);
    const w = Math.min(W * 0.62, 680 * u), x = (W - w) / 2, y = H - 108 * u;
    ctx.textAlign = 'left';
    ctx.font = `800 ${16 * u}px ${SERIF}`;
    ctx.lineWidth = 3 * u; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    const name = AF.enemies[boss.k].label;
    ctx.strokeText(name, x, y - 9 * u);
    ctx.fillStyle = '#efe0c0'; ctx.fillText(name, x, y - 9 * u);
    if (boss.ph === 2) { ctx.font = `600 ${10 * u}px ${SANS}`; ctx.fillStyle = '#ff8a5a'; ctx.fillText('— 격노', x + ctx.measureText(name).width + 70 * u, y - 10 * u); }
    bar(ctx, x, y, w, 9 * u, u, f, bossGhost, ['#d04a30', '#8a1810', '#3a0806'], 'rgba(220,170,70,0.85)', t);
    // 50% 표시
    ctx.fillStyle = 'rgba(255,220,180,0.6)'; ctx.fillRect(x + w * 0.5 - 0.5 * u, y - 2 * u, u, 13 * u);
  }

  // ── 미니맵 ──
  function rebuildMinimap() {
    const b = Local.b, W2 = G.world;
    const cx = Math.floor((b.x + 5) / T), cy = Math.floor((b.y + 14) / T);
    const ox = cx - (MW >> 1), oy = AF.clamp(cy - (MH >> 1), 0, AF.WH - MH);
    mmOrigin = { x: ox, y: oy };
    mmShrines = [];
    const d = mmImg.data;
    for (let y = 0; y < MH; y++) {
      const wy = oy + y;
      for (let x = 0; x < MW; x++) {
        const wx = ox + x, i = (y * MW + x) * 4;
        const ch = Math.floor(wx / AF.CW);
        const ex = G.explored.get(ch);
        if (!ex || !ex[wy * AF.CW + (wx - ch * AF.CW)] || !G.ready.has(ch)) { d[i + 3] = 0; continue; }
        const id = W2.get(wx, wy), bl = AF.blocks[id];
        let r, g, bb, a = 255;
        if (id === 0 || !bl.solid) {
          if (wy <= R.surf(wx)) { r = 70; g = 90; bb = 120; a = 70; } else { r = 26; g = 22; bb = 30; }
        } else { [r, g, bb] = TX.avgColor[id]; }
        if (bl.interact === 'shrine') mmShrines.push([x, y]);
        if (bl.light >= 10) { r = 255; g = 170; bb = 80; }
        d[i] = r; d[i + 1] = g; d[i + 2] = bb; d[i + 3] = a;
      }
    }
    mmc.putImageData(mmImg, 0, 0);
  }

  function drawMinimap(ctx, W, H, u, dt, t) {
    if (!Local.b) return;
    if ((mmT -= dt) <= 0) { mmT = 0.25; rebuildMinimap(); }
    const k = 2 * u, w = MW * k, h = MH * k, x = W - w - 18 * u, y = 18 * u;
    frame(ctx, x, y, w, h, u);
    ctx.fillStyle = 'rgba(4,4,8,0.85)'; ctx.fillRect(x, y, w, h);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mm, x, y, w, h);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const toS = (wx, wy) => [x + (wx / T - mmOrigin.x) * k, y + (wy / T - mmOrigin.y) * k];
    for (const [sx, sy] of mmShrines) diamond(ctx, x + (sx + 0.5) * k, y + (sy + 0.5) * k, 3 * u, '#ffb050');
    if (G.self.lost) {
      const [lx, ly] = toS(G.self.lost.x, G.self.lost.y);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(FX.glow('rgb(255,140,50)'), lx - 8 * u, ly - 8 * u, 16 * u, 16 * u);
      ctx.globalCompositeOperation = 'source-over';
      diamond(ctx, lx, ly, (2.5 + Math.sin(t * 5)) * u, '#ffe0a0');
    }
    for (const p of G.playerList) {
      const [px, py] = toS(p.rx + 5, p.ry + 14);
      ctx.fillStyle = p.c || '#fff'; ctx.beginPath(); ctx.arc(px, py, 2.5 * u, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#000'; ctx.lineWidth = u; ctx.stroke();
    }
    for (const e of G.enemyList) {
      const def = AF.enemies[e.k];
      if (!def.boss) continue;
      const [px, py] = toS(e.rx + def.w / 2, e.ry + def.h / 2);
      diamond(ctx, px, py, 4 * u, '#ff4030');
    }
    const [mx, my] = toS(Local.b.x + 5, Local.b.y + 14);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(mx + Local.f * 4 * u, my); ctx.lineTo(mx - Local.f * 3 * u, my - 3 * u); ctx.lineTo(mx - Local.f * 3 * u, my + 3 * u); ctx.fill();
    ctx.restore();
    // 보스 방 방향
    const A = AF.ARENA, ax = (A.x + A.w / 2 - mmOrigin.x) * k, ay = (A.y + A.h / 2 - mmOrigin.y) * k;
    if (ax < 0 || ax > w || ay < 0 || ay > h) {
      const cx = w / 2, cy = h / 2, an = Math.atan2(ay - cy, ax - cx);
      const ex = x + cx + Math.cos(an) * (w / 2 - 8 * u), ey = y + cy + Math.sin(an) * (h / 2 - 8 * u);
      ctx.save(); ctx.translate(ex, ey); ctx.rotate(an);
      ctx.fillStyle = 'rgba(255,90,60,0.9)'; ctx.beginPath(); ctx.moveTo(6 * u, 0); ctx.lineTo(-4 * u, -4 * u); ctx.lineTo(-4 * u, 4 * u); ctx.fill();
      ctx.restore();
    }
    // 정보 줄
    const tx = Math.floor(Local.cx() / T), ty = Math.floor(Local.cy() / T), depth = ty - R.surf(tx);
    const d = ((G.time % 1) + 1) % 1, night = AF.isNight(G.time);
    ctx.font = `600 ${9.5 * u}px ${SANS}`; ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(240,225,200,0.75)';
    const info = `${night ? '☾ 밤' : d > 0.5 ? '☀ 해질녘' : '☀ 낮'}   ${depth > 0 ? '지하 ' + depth + 'm' : '지상'}   x ${tx}`;
    ctx.fillText(info, x + w, y + h + 16 * u);
    ctx.fillStyle = 'rgba(240,225,200,0.45)';
    ctx.fillText(`접속 ${G.playerList.length + 1}명 · H 도움말 · E 가방 · Enter 채팅`, x + w, y + h + 30 * u);
  }

  function gainEmbers() { emPop = 0.35; }

  return { draw, addFeed, gainEmbers, keycap };
})();
