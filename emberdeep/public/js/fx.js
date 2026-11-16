// 잿불 심연 — 이펙트: 파티클(발광 스프라이트), 데미지 숫자, 환경 입자, 화면 섬광, 충격파
'use strict';
const FX = (() => {
  const parts = [];
  const texts = [];
  const rings = [];
  const motes = [];
  const glowCache = new Map();
  let flashA = 0, flashCol = '255,255,255';

  // 색깔별 발광 원 스프라이트 (lighter 합성으로 그리면 블룸처럼 보인다)
  function glow(color) {
    let c = glowCache.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, color);
      gr.addColorStop(0.25, color.replace(/rgb\(([^)]+)\)/, 'rgba($1,0.55)'));
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      glowCache.set(color, c);
    }
    return c;
  }
  const rgb = (h) => { if (h.startsWith('rgb')) return h; const n = parseInt(h.slice(1), 16); return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`; };

  const add = (o) => { if (parts.length < 1200) parts.push(Object.assign({ vx: 0, vy: 0, g: 0, size: 2, life: 0.6, kind: 'dot', drag: 0 }, o, { max: o.life || 0.6 })); };

  function sparks(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 120 + Math.random() * 260;
      add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, g: 900, color: rgb(color), size: 1.2, life: 0.22 + Math.random() * 0.25, kind: 'spark', drag: 2 });
    }
    add({ x, y, color: rgb(color), size: 26, life: 0.12, kind: 'glow' });
  }
  function dust(x, y, n) {
    for (let i = 0; i < n; i++) add({ x: x + (Math.random() - 0.5) * 10, y: y - 2, vx: (Math.random() - 0.5) * 90, vy: -8 - Math.random() * 30, g: -6, color: 'rgba(170,160,150,0.5)', size: 3 + Math.random() * 3, life: 0.5 + Math.random() * 0.3, kind: 'smoke', drag: 3 });
  }
  function debris(x, y, b) {
    const c = b.color || '#888';
    for (let i = 0; i < 10; i++) add({ x: x + (Math.random() - 0.5) * 10, y: y + (Math.random() - 0.5) * 10, vx: (Math.random() - 0.5) * 160, vy: -90 - Math.random() * 140, g: 1000, color: TX.shade(c, 0.6 + Math.random() * 0.6), size: 1.5 + Math.random() * 1.5, life: 0.5 + Math.random() * 0.4, kind: 'chunk' });
    dust(x, y + 6, 3);
  }
  function embers(x, y, n, seek) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 110;
      add({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, color: Math.random() < 0.5 ? 'rgb(255,138,58)' : 'rgb(255,210,122)', size: 1.6, life: 1.3 + Math.random() * 0.6, kind: 'ember', drag: 1.2, seek: seek ? 0.35 + Math.random() * 0.35 : 0 });
    }
  }
  function ash(x, y, n) {
    for (let i = 0; i < n; i++) add({ x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 22, vx: (Math.random() - 0.5) * 60, vy: -20 - Math.random() * 60, g: -10, color: 'rgba(30,26,26,0.8)', size: 3 + Math.random() * 4, life: 1 + Math.random(), kind: 'smoke', drag: 1.5 });
  }
  function ring(x, y, color, r1, life, w) { rings.push({ x, y, color, r1, life, max: life, w: w || 3 }); }
  function flash(a, col) { flashA = Math.max(flashA, a); flashCol = col || '255,255,255'; }
  function text(x, y, s, color, big) { texts.push({ x, y, s, color, life: big ? 1.5 : 1.0, max: big ? 1.5 : 1.0, big, vx: (Math.random() - 0.5) * 20 }); }

  // ── 환경 입자 (재, 먼지, 반딧불) ──
  function ambient(dt, vx, vy, vw, vh, under, night) {
    const want = Math.min(70, Math.floor((vw * vh) / 3500));
    while (motes.length < want) motes.push(newMote(vx, vy, vw, vh, under, night, true));
    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i];
      m.t += dt;
      m.x += (m.vx + Math.sin(m.t * m.fq) * m.amp) * dt;
      m.y += (m.vy + Math.cos(m.t * m.fq * 0.7) * m.amp * 0.5) * dt;
      if (m.x < vx - 20 || m.x > vx + vw + 20 || m.y < vy - 20 || m.y > vy + vh + 20 || m.under !== under) motes[i] = newMote(vx, vy, vw, vh, under, night, false);
    }
  }
  function newMote(vx, vy, vw, vh, under, night, anywhere) {
    const firefly = !under && night && Math.random() < 0.35;
    const m = {
      x: vx + Math.random() * vw, y: anywhere ? vy + Math.random() * vh : (Math.random() < 0.5 ? vy - 10 : vy + Math.random() * vh),
      vx: under ? (Math.random() - 0.5) * 6 : 6 + Math.random() * 10, vy: under ? -2 - Math.random() * 4 : 4 + Math.random() * 8,
      t: Math.random() * 10, fq: 0.5 + Math.random(), amp: firefly ? 18 : 6, size: firefly ? 1.4 : 0.6 + Math.random() * 1.1,
      firefly, under, a: 0.25 + Math.random() * 0.45,
    };
    if (!anywhere && Math.random() < 0.5) m.x = Math.random() < 0.5 ? vx - 10 : vx + vw + 10;
    return m;
  }

  function update(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      if (p.seek && Local.b && p.max - p.life > p.seek) {
        const dx = Local.cx() - p.x, dy = Local.cy() - p.y, d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 1600 * dt; p.vy += (dy / d) * 1600 * dt; p.vx *= 0.9; p.vy *= 0.9;
        if (d < 8) { p.life = 0; continue; }
      }
      if (p.drag) { const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy *= k; }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === 'chunk' && G.world && G.world.isSolid(Math.floor(p.x / 16), Math.floor(p.y / 16))) { p.vy *= -0.3; p.vx *= 0.6; p.y -= 1; }
    }
    for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].life -= dt) <= 0) rings.splice(i, 1);
    flashA = Math.max(0, flashA - dt * 3);
  }

  // 빛을 받는 입자 (조명 아래)
  function drawShaded(ctx) {
    for (const p of parts) {
      if (p.kind !== 'smoke' && p.kind !== 'chunk') continue;
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 1.5);
      ctx.fillStyle = p.color;
      if (p.kind === 'smoke') {
        const s = p.size * (1.6 - k * 0.6);
        ctx.beginPath(); ctx.arc(p.x, p.y, s / 2, 0, Math.PI * 2); ctx.fill();
      } else ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  // 스스로 빛나는 입자 (조명 위, 가산 합성)
  function drawGlow(ctx, vx, vy) {
    ctx.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      if (p.kind === 'smoke' || p.kind === 'chunk') continue;
      const k = p.life / p.max;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025); ctx.stroke();
      } else if (p.kind === 'glow') {
        const s = p.size * (1 + (1 - k));
        ctx.drawImage(glow(p.color), p.x - s, p.y - s, s * 2, s * 2);
      } else {
        const s = p.size * 4;
        ctx.drawImage(glow(p.color), p.x - s, p.y - s, s * 2, s * 2);
        ctx.fillStyle = '#fff4d8';
        ctx.fillRect(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.7, p.size * 0.7);
      }
    }
    for (const r of rings) {
      const k = 1 - r.life / r.max;
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.w * (1 - k) + 0.5;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r1 * (0.2 + k * 0.8), 0, Math.PI * 2); ctx.stroke();
    }
    // 환경 입자
    for (const m of motes) {
      if (m.firefly) {
        const tw = 0.5 + Math.sin(m.t * 3 + m.fq * 9) * 0.5;
        ctx.globalAlpha = tw * 0.9;
        ctx.drawImage(glow('rgb(200,255,120)'), m.x - 6, m.y - 6, 12, 12);
      } else {
        ctx.globalAlpha = m.a * (m.under ? 0.5 : 0.8);
        ctx.fillStyle = m.under ? '#a8a0b8' : '#e8d8c0';
        ctx.fillRect(m.x, m.y, m.size, m.size);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawTexts(ctx, dt) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt;
      if (t.life <= 0) { texts.splice(i, 1); continue; }
      const age = t.max - t.life;
      t.y -= dt * (t.big ? 12 : 26) * Math.max(0.2, 1 - age);
      t.x += t.vx * dt;
      const pop = age < 0.12 ? 1 + (1 - age / 0.12) * 0.8 : 1;
      ctx.globalAlpha = Math.min(1, (t.life / t.max) * 2.5);
      const size = (t.big ? 11 : 8) * pop;
      ctx.font = `800 ${size}px "Noto Sans KR", sans-serif`;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(10,6,6,0.9)';
      ctx.strokeText(t.s, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.s, t.x, t.y);
    }
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'alphabetic';
  }

  function drawFlash(ctx, W, H) {
    if (flashA <= 0) return;
    ctx.fillStyle = `rgba(${flashCol},${flashA * 0.5})`;
    ctx.fillRect(0, 0, W, H);
  }

  return { glow, sparks, dust, debris, embers, ash, ring, flash, text, add, ambient, update, drawShaded, drawGlow, drawTexts, drawFlash };
})();
