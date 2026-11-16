// 잿불 심연 — 절차적 픽셀 텍스처 v2
// · 블록마다 4가지 변형, 노출된 면에 하이라이트/그림자와 둥근 모서리를 자동으로 굽는다
// · 셀룰러 노이즈로 돌/심층암 질감, 아이콘은 자동 외곽선, 블록 아이템은 입체 큐브 아이콘
// 새 블록 텍스처 스타일은 STYLES 에, 새 아이콘 모양은 ICONS 에 함수를 추가하면 된다.
'use strict';
const TX = (() => {
  const S = 16, VAR = 4;
  const base = [];             // base[id][variant] = canvas
  const edged = new Map();     // id*64 + v*16 + mask → canvas
  const walls = {};            // name → [variants]
  const ao = {};               // 배경벽 그림자 오버레이
  const tufts = [];            // 잔디 풀잎
  const iconCache = {}, urlCache = {};
  const avgColor = [];         // 미니맵용 블록 평균색

  const rng = (seed) => { let s = (Math.abs(seed | 0) % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const shade = (h, f) => { const [r, g, b] = hex(h); const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c(r)},${c(g)},${c(b)})`; };
  const mixHex = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
  const mk = (draw, w = S, h = S) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, c); return c; };
  const px = (g, x, y, col, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const line = (g, x0, y0, x1, y1, col, t = 1) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 1;
    for (let i = 0; i <= n; i++) px(g, Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), col, t, t);
  };

  // 이음매 없는 셀룰러(보로노이) 노이즈 → {d1, d2, cell}
  function worley(r, n, sy = 1) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push({ x: r() * S, y: r() * S, s: r() });
    const out = [];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let d1 = 1e9, d2 = 1e9, cell = 0;
      for (let i = 0; i < n; i++) for (let ox = -S; ox <= S; ox += S) for (let oy = -S; oy <= S; oy += S) {
        const dx = pts[i].x + ox - x - 0.5, dy = (pts[i].y + oy - y - 0.5) * sy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < d1) { d2 = d1; d1 = d; cell = i; } else if (d < d2) d2 = d;
      }
      out.push({ d1, d2, cell, pt: pts[cell], x, y });
    }
    return { cells: out, pts };
  }

  function rocky(g, col, r, n, sy, crack) {
    const { cells } = worley(r, n, sy);
    for (const c of cells) {
      const edge = c.d2 - c.d1;
      let f = 0.8 + c.pt.s * 0.22 + (r() - 0.5) * 0.08;
      // 위·왼쪽은 밝게, 아래·오른쪽은 어둡게 → 돌덩이 입체감
      const dx = c.x + 0.5 - c.pt.x, dy = c.y + 0.5 - c.pt.y, d = Math.hypot(dx, dy) || 1;
      f += (1 - Math.min(1, edge / 3)) * ((-dx - dy) / d) * 0.14;
      if (edge < crack) f *= 0.62;
      px(g, c.x, c.y, shade(col, f));
    }
  }

  const NATURAL = new Set(['noise', 'grass', 'stone', 'ore', 'deep', 'sand']);

  const STYLES = {
    none() {},
    noise(g, b, r) {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = AF.noise2(x / 3 + b.id * 7, y / 3, 11) - 0.5;
        px(g, x, y, shade(b.color, 0.9 + n * 0.35 + (r() - 0.5) * 0.12));
      }
      for (let i = 0; i < 4; i++) { const x = Math.floor(r() * 15), y = Math.floor(r() * 15); px(g, x, y, shade(b.color, 1.3), 2, 1); px(g, x, y + 1, shade(b.color, 0.6), 2, 1); }
      if (b.name === 'dirt' && r() < 0.6) { const x = Math.floor(r() * 12); line(g, x, 0, x + 3, 5, shade('#5a3a20', 0.8)); }
    },
    sand(g, b, r) {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const ripple = Math.sin((x + y * 2.2 + r() * 0.6) * 0.9) * 0.05;
        px(g, x, y, shade(b.color, 0.94 + ripple + (r() - 0.5) * 0.1));
      }
      for (let i = 0; i < 5; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), shade(b.color, r() < 0.5 ? 1.2 : 0.75));
    },
    grass(g, b, r) {
      STYLES.noise(g, { ...b, color: b.color, name: 'dirt' }, r);
      const top = b.top;
      for (let x = 0; x < S; x++) {
        const d = 3 + Math.floor(r() * 2.5) + (x % 5 === 0 ? 1 : 0);
        for (let y = 0; y < d; y++) px(g, x, y, shade(top, (y === 0 ? 1.25 : 1.02 - y * 0.06) + (r() - 0.5) * 0.12));
        px(g, x, d, shade(top, 0.55));
      }
    },
    stone(g, b, r) { rocky(g, b.color, r, 5, 1, 0.9); },
    deep(g, b, r) { rocky(g, b.color, r, 6, 1.9, 0.8); for (let i = 0; i < 3; i++) px(g, Math.floor(r() * 14), Math.floor(r() * 16), shade('#6a70a0', 0.8), 2, 1); },
    ore(g, b, r) {
      (b.name === 'ember_ore' ? STYLES.deep : STYLES.stone)(g, b, r);
      const n = 4 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const x = 1 + Math.floor(r() * 12), y = 1 + Math.floor(r() * 12), w = 2 + (r() < 0.5 ? 1 : 0);
        px(g, x - 1, y, shade(b.ore, 0.35), w + 2, 2); px(g, x, y - 1, shade(b.ore, 0.35), w, 4);
        px(g, x, y, shade(b.ore, 0.85), w, 2);
        px(g, x, y, shade(b.ore, 1.35));
        if (b.light) px(g, x + 1, y + 1, '#fff1c0');
      }
    },
    log(g, b, r) {
      const off = [];
      for (let x = 0; x < S; x++) off.push(Math.floor(r() * 3));
      for (let x = 0; x < S; x++) for (let y = 0; y < S; y++) {
        const groove = (x + Math.floor((y + off[x]) / 5)) % 4 === 0;
        px(g, x, y, shade(b.color, (groove ? 0.62 : 0.92 + (r() - 0.5) * 0.14) * (x < 2 ? 0.85 : x > 13 ? 0.8 : 1)));
      }
      if (r() < 0.5) { const y = 3 + Math.floor(r() * 9); px(g, 6, y, shade(b.color, 0.45), 3, 3); px(g, 7, y + 1, shade(b.color, 1.2)); }
    },
    leaves(g, b, r) {
      for (let i = 0; i < 26; i++) {
        const x = Math.floor(r() * 15), y = Math.floor(r() * 15), f = 0.65 + r() * 0.55;
        px(g, x, y, shade(b.color, f * 0.8), 2, 2);
        px(g, x, y, shade(b.color, f * 1.15));
      }
      for (let i = 0; i < 4; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), shade(b.color, 1.45));
    },
    planks(g, b, r) {
      for (let row = 0; row < 4; row++) {
        const tint = 0.88 + r() * 0.2;
        for (let y = row * 4; y < row * 4 + 4; y++) for (let x = 0; x < S; x++) {
          const grain = AF.noise2(x / 4 + row * 9, y * 1.5, 3) * 0.18;
          px(g, x, y, shade(b.color, tint + grain - 0.09 + (y === row * 4 ? 0.12 : 0)));
        }
        px(g, 0, row * 4 + 3, shade(b.color, 0.5), S, 1);
        const seam = (row * 7 + 3) % S;
        px(g, seam, row * 4, shade(b.color, 0.55), 1, 3);
        px(g, (seam + 2) % S, row * 4 + 1, '#3a2a1a');
      }
    },
    brick(g, b, r) {
      px(g, 0, 0, shade(b.color, 0.45), S, S);
      for (let row = 0; row < 4; row++) {
        const off = row % 2 ? 4 : 0;
        for (let bx = -1; bx < 2; bx++) {
          const x0 = bx * 8 + off, tint = 0.82 + r() * 0.3;
          for (let y = row * 4; y < row * 4 + 3; y++) for (let x = x0; x < x0 + 7; x++) {
            if (x < 0 || x >= S) continue;
            let f = tint + (r() - 0.5) * 0.1;
            if (y === row * 4) f += 0.14;
            if (y === row * 4 + 2) f -= 0.12;
            px(g, x, y, shade(b.color, f));
          }
        }
      }
      if (b.name === 'ruin_brick') {
        for (let i = 0; i < 5; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 3), shade('#4a6a34', 0.8 + r() * 0.4));
        if (r() < 0.6) { let x = Math.floor(r() * 12), y = 2; for (let i = 0; i < 6; i++) { px(g, x, y, shade(b.color, 0.35)); x += r() < 0.5 ? 1 : 0; y += 1; } }
      }
    },
    glass(g, b) {
      const gr = g.createLinearGradient(0, 0, 16, 16);
      gr.addColorStop(0, 'rgba(200,235,250,0.32)'); gr.addColorStop(1, 'rgba(120,180,210,0.15)');
      g.fillStyle = gr; g.fillRect(0, 0, S, S);
      px(g, 0, 0, shade(b.color, 1.05), S, 1); px(g, 0, 0, shade(b.color, 1.05), 1, S);
      px(g, 0, 15, shade(b.color, 0.6), S, 1); px(g, 15, 0, shade(b.color, 0.6), 1, S);
      line(g, 3, 9, 9, 3, 'rgba(255,255,255,0.7)'); line(g, 4, 11, 11, 4, 'rgba(255,255,255,0.3)');
    },
    torch(g) {
      px(g, 7, 7, '#4a321e', 2, 9); px(g, 7, 7, '#8a6238', 1, 9);
      px(g, 6, 6, '#3a3a40', 4, 2);
    },
    ladder(g, b) {
      px(g, 2, 0, shade(b.color, 0.6), 3, S); px(g, 11, 0, shade(b.color, 0.6), 3, S);
      px(g, 2, 0, shade(b.color, 0.95), 1, S); px(g, 11, 0, shade(b.color, 0.95), 1, S);
      for (let y = 2; y < S; y += 5) { px(g, 2, y, b.color, 12, 2); px(g, 2, y, shade(b.color, 1.2), 12, 1); px(g, 2, y + 2, 'rgba(0,0,0,0.35)', 12, 1); }
    },
    workbench(g, b, r) {
      for (let y = 3; y < 7; y++) for (let x = 0; x < S; x++) px(g, x, y, shade(b.color, (y === 3 ? 1.2 : 0.95) + (r() - 0.5) * 0.12));
      px(g, 0, 7, shade(b.color, 0.45), S, 1);
      px(g, 1, 8, shade(b.color, 0.75), 3, 8); px(g, 12, 8, shade(b.color, 0.75), 3, 8);
      px(g, 1, 8, shade(b.color, 0.95), 1, 8); px(g, 4, 11, shade(b.color, 0.6), 8, 2);
      px(g, 3, 1, '#9a9ca4', 5, 2); px(g, 3, 1, '#c8cad2', 5, 1); px(g, 6, 0, '#6e4b2c', 1, 3);
      px(g, 10, 0, '#5a5a62', 3, 3); px(g, 11, 2, '#6e4b2c', 1, 2);
    },
    furnace(g, b, r) {
      STYLES.brick(g, { ...b, name: 'brick', color: '#6a666e' }, r);
      px(g, 3, 6, '#100c0c', 10, 8); px(g, 4, 5, '#100c0c', 8, 1);
      px(g, 4, 10, '#c03a10', 8, 4); px(g, 5, 11, '#ff8a2a', 6, 3); px(g, 6, 12, '#ffe08a', 4, 2);
      px(g, 2, 14, '#3a3a40', 12, 2);
    },
    shrine(g, b, r) {
      for (let y = 11; y < S; y++) for (let x = 2; x < 14; x++) px(g, x, y, shade('#5d5864', (y === 11 ? 1.2 : 0.8) + (r() - 0.5) * 0.15));
      px(g, 0, 14, '#34303a', S, 2); px(g, 0, 14, '#4a4552', S, 1);
      px(g, 4, 8, '#47434d', 8, 3); px(g, 3, 8, '#5d5864', 10, 1);
      // 꽂힌 검
      px(g, 8, 0, '#d8d8e0', 1, 9); px(g, 7, 0, '#9a9aa4', 1, 9); px(g, 5, 3, '#8a7a5a', 6, 1);
    },
  };

  // ── 노출 면 굽기 (하이라이트/그림자/둥근 모서리) ──
  function bakeEdges(src, b, mask) {
    const c = mk((g) => g.drawImage(src, 0, 0));
    if (!mask || !b.solid || b.tex === 'glass') return c;
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, S, S), d = img.data;
    const mul = (x, y, f) => { const i = (y * S + x) * 4; d[i] = Math.min(255, d[i] * f); d[i + 1] = Math.min(255, d[i + 1] * f); d[i + 2] = Math.min(255, d[i + 2] * f); };
    const clear = (x, y) => { d[(y * S + x) * 4 + 3] = 0; };
    const T = mask & 1, Rr = mask & 2, Bt = mask & 4, L = mask & 8;
    for (let i = 0; i < S; i++) {
      if (T) { mul(i, 0, 1.35); mul(i, 1, 1.12); }
      if (Bt) { mul(i, 15, 0.45); mul(i, 14, 0.72); }
      if (L) { mul(0, i, 1.12); }
      if (Rr) { mul(15, i, 0.62); mul(14, i, 0.86); }
    }
    if (NATURAL.has(b.tex)) {
      const corner = (cx, cy, sx, sy) => { clear(cx, cy); clear(cx + sx, cy); clear(cx, cy + sy); mul(cx + sx, cy + sy, 0.8); };
      if (T && L) corner(0, 0, 1, 1);
      if (T && Rr) corner(15, 0, -1, 1);
      if (Bt && L) corner(0, 15, 1, -1);
      if (Bt && Rr) corner(15, 15, -1, -1);
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  function tile(id, x, y, mask) {
    const v = ((x * 73856093) ^ (y * 19349663)) & 3;
    const key = id * 64 + v * 16 + mask;
    let c = edged.get(key);
    if (!c) { c = bakeEdges(base[id][v], AF.blocks[id], mask); edged.set(key, c); }
    return c;
  }
  function wall(kind, x, y) { return walls[kind][((x * 7349) ^ (y * 9151)) & 3]; }

  // ── 아이템 아이콘 ──
  const ICONS = {
    stick(g, ic) { line(g, 3, 13, 12, 4, shade(ic.c, 0.7), 2); line(g, 3, 12, 11, 4, ic.c); },
    lump(g, ic) {
      px(g, 4, 5, ic.c, 8, 7); px(g, 3, 7, ic.c, 10, 4); px(g, 5, 4, ic.c, 5, 1);
      px(g, 5, 6, shade(ic.c, 2.2), 2, 1); px(g, 9, 9, shade(ic.c, 1.8)); px(g, 4, 10, shade(ic.c, 0.5), 8, 1);
    },
    ingot(g, ic) {
      px(g, 2, 8, shade(ic.c, 0.65), 13, 4); px(g, 4, 6, ic.c, 9, 3);
      px(g, 4, 6, shade(ic.c, 1.2), 9, 1); px(g, 2, 8, shade(ic.c, 0.85), 13, 1); px(g, 5, 9, 'rgba(255,255,255,0.6)', 3, 1);
    },
    crystal(g, ic) {
      for (let y = 0; y < 13; y++) { const w = y < 6 ? y + 1 : 13 - y; px(g, Math.round(8 - w / 2), 1 + y, y < 6 ? shade(ic.c, 1.25) : shade(ic.c, 0.85), w, 1); }
      px(g, 8, 2, shade(ic.c, 0.7), 1, 11); px(g, 6, 4, '#fff1c0', 1, 3); px(g, 7, 5, '#fff', 1, 1);
    },
    bone(g, ic) { line(g, 4, 12, 11, 5, ic.c, 2); px(g, 2, 11, ic.c, 3, 3); px(g, 11, 2, ic.c, 3, 3); px(g, 12, 3, '#fff'); line(g, 5, 12, 11, 6, shade(ic.c, 0.75)); },
    heart(g, ic) {
      const rows = ['011000110', '111101111', '111111111', '111111111', '011111110', '001111100', '000111000', '000010000'];
      rows.forEach((r, y) => [...r].forEach((v, x) => v === '1' && px(g, 3 + x, 4 + y, y < 2 && x < 4 ? shade(ic.c, 1.5) : y > 4 ? shade(ic.c, 0.7) : ic.c)));
      px(g, 5, 5, '#fff');
    },
    pick(g, ic) {
      line(g, 4, 13, 10, 6, '#5a3f28', 2); line(g, 4, 12, 9, 6, '#9c7445');
      line(g, 3, 4, 7, 2, shade(ic.c, 0.75), 2); line(g, 7, 2, 11, 3, shade(ic.c, 0.75), 2); line(g, 11, 3, 13, 7, shade(ic.c, 0.75), 2);
      line(g, 3, 4, 7, 2, ic.c); line(g, 7, 2, 11, 3, shade(ic.c, 1.2)); line(g, 12, 4, 13, 6, ic.c);
    },
    sword(g, ic) {
      const len = ic.short ? 6 : 10;
      const ex = Math.round(6 + len * 0.72), ey = Math.round(9 - len * 0.72);
      line(g, 6, 9, ex, ey, shade(ic.c, 0.7), 2);
      line(g, 6, 8, ex - 1, ey, ic.c);
      line(g, 7, 8, ex, ey, '#ffffff');
      if (ic.short) px(g, ex, ey, shade(ic.c, 0.5), 2, 1);
      line(g, 3, 7, 8, 12, '#b89a5a', 1); line(g, 3, 8, 7, 12, '#7a6238');
      line(g, 2, 13, 4, 11, '#4a321e', 2); px(g, 1, 14, '#d0b060', 2, 2);
    },
    dagger(g, ic) {
      line(g, 6, 10, 12, 4, shade(ic.c, 0.7), 2); line(g, 7, 10, 12, 5, '#fff');
      line(g, 4, 8, 8, 12, '#b89a5a'); line(g, 2, 13, 5, 10, '#4a321e', 2); px(g, 1, 14, '#e8e2cf', 2, 2);
    },
    axe(g, ic) {
      line(g, 3, 14, 11, 4, '#4a321e', 2); line(g, 3, 13, 10, 4, '#9c7445');
      px(g, 9, 1, shade(ic.c, 0.75), 6, 8); px(g, 13, 0, shade(ic.c, 0.75), 2, 10);
      px(g, 10, 2, ic.c, 4, 6); px(g, 14, 1, '#ffffff', 1, 8); px(g, 9, 4, shade(ic.c, 0.5), 2, 3);
    },
  };

  // 불투명 픽셀 둘레에 1px 외곽선
  function outlined(src, col) {
    const w = src.width + 2, h = src.height + 2;
    return mk((g) => {
      for (const [ox, oy] of [[0, 1], [2, 1], [1, 0], [1, 2]]) g.drawImage(src, ox, oy);
      g.globalCompositeOperation = 'source-in';
      g.fillStyle = col; g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
      g.drawImage(src, 1, 1);
    }, w, h);
  }

  // 입체 블록 아이콘 (32x32)
  function cubeIcon(tex) {
    return mk((g) => {
      g.imageSmoothingEnabled = false;
      const s = 13;
      // 윗면
      g.setTransform(s / 16, s / 32, -s / 16, s / 32, 16, 4);
      g.drawImage(tex, 0, 0);
      // 왼쪽 면
      g.setTransform(s / 16, s / 32, 0, s / 16 * 1.05, 16 - s, 4 + s / 2);
      g.drawImage(tex, 0, 0);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, 16, 16);
      // 오른쪽 면
      g.setTransform(s / 16, -s / 32, 0, s / 16 * 1.05, 16, 4 + s);
      g.drawImage(tex, 0, 0);
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 0, 16, 16);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }, 32, 32);
  }

  function build() {
    for (const b of AF.blocks) {
      if (!b.id) { base[0] = []; continue; }
      const fn = STYLES[b.tex] || STYLES.noise;
      base[b.id] = [];
      for (let v = 0; v < VAR; v++) base[b.id].push(mk((g) => fn(g, b, rng(b.id * 7919 + v * 104729 + 13))));
      // 평균색 (미니맵)
      const d = base[b.id][0].getContext('2d').getImageData(0, 0, S, S).data;
      let r = 0, g2 = 0, bl = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { r += d[i]; g2 += d[i + 1]; bl += d[i + 2]; n++; }
      avgColor[b.id] = n ? [r / n, g2 / n, bl / n] : [0, 0, 0];
    }
    const mkWall = (col, seed, style) => {
      const arr = [];
      for (let v = 0; v < VAR; v++) arr.push(mk((g) => {
        const r = rng(seed + v * 31);
        if (style === 'rock') rocky(g, col, r, 4, 1, 1.1); else STYLES.noise(g, { id: seed, color: col, name: 'wall' }, r);
        g.fillStyle = 'rgba(6,5,10,0.58)'; g.fillRect(0, 0, S, S);
      }));
      return arr;
    };
    walls.dirt = mkWall('#6b4a2f', 5, 'noise');
    walls.stone = mkWall('#6d6c70', 7, 'rock');
    walls.deep = mkWall('#3d3c48', 9, 'rock');
    walls.ruin = mkWall('#4b4139', 11, 'rock');
    // 벽 그림자
    const grad = (x0, y0, x1, y1) => mk((g) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); });
    ao.top = grad(0, 0, 0, 9); ao.bottom = grad(0, 16, 0, 10); ao.left = grad(0, 0, 8, 0); ao.right = grad(16, 0, 8, 0);
    // 풀잎
    for (let v = 0; v < 6; v++) tufts.push(mk((g) => {
      const r = rng(900 + v * 17);
      for (let x = 0; x < S; x++) {
        if (r() < 0.35) continue;
        const h = 1 + Math.floor(r() * 4), lean = r() < 0.5 ? 0 : r() < 0.5 ? -1 : 1;
        for (let y = 0; y < h; y++) px(g, x + (y > 1 ? lean : 0), 7 - y, shade('#5d8a3c', 0.85 + y * 0.12 + r() * 0.15));
      }
      if (v >= 4) { const x = 3 + Math.floor(r() * 10); px(g, x, 3, ['#e8c840', '#d86a8a', '#f0f0f0'][v % 3], 2, 2); px(g, x, 5, '#3c6a2c', 1, 2); }
    }, S, 8));
  }

  function icon(id) {
    if (iconCache[id]) return iconCache[id];
    const def = AF.items[id];
    let c;
    if (!def) c = mk((g) => px(g, 4, 4, '#f0f', 8, 8));
    else if (def.icon && def.icon.block) {
      const b = AF.blocks[AF.B[def.icon.block]];
      c = b.solid && b.tex !== 'glass' ? cubeIcon(base[b.id][0]) : outlined(base[b.id][0], 'rgba(10,8,8,0.85)');
    } else c = outlined(mk((g) => (ICONS[def.icon && def.icon.shape] || ICONS.lump)(g, def.icon || { c: '#888' })), 'rgba(10,8,8,0.9)');
    return (iconCache[id] = c);
  }
  function iconURL(id) {
    if (!urlCache[id]) {
      const src = icon(id);
      // 브라우저 확대 시 흐려지지 않게 64px 로 키워 저장
      urlCache[id] = mk((g) => { g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, 64, 64); }, 64, 64).toDataURL();
    }
    return urlCache[id];
  }

  return { build, tile, wall, walls, ao, tufts, icon, iconURL, shade, mixHex, avgColor, base, STYLES, ICONS, mk };
})();
