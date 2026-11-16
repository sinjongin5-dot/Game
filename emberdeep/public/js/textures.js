// 잿불 심연 — 절차적 픽셀 텍스처 (외부 이미지 파일 없이 코드로 그린다)
// 새 블록 텍스처 스타일은 STYLES 에, 새 아이콘 모양은 ICONS 에 함수를 추가하면 된다.
'use strict';
const TX = (() => {
  const S = 16;
  const blocks = [];      // 블록 id → canvas
  const walls = {};       // 동굴 배경벽
  const iconCache = {};
  const urlCache = {};

  const rng = (seed) => { let s = (seed % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; };
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const shade = (h, f) => { const [r, g, b] = hex(h); const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c(r)},${c(g)},${c(b)})`; };
  const mk = (draw, w = S, h = S) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g); return c; };
  const px = (g, x, y, col, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
  const noiseFill = (g, col, r, lo = 0.84, hi = 0.3) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) px(g, x, y, shade(col, lo + r() * hi)); };
  const line = (g, x0, y0, x1, y1, col, t = 1) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) px(g, Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), col, t, t);
  };

  const STYLES = {
    none() {},
    noise(g, b, r) { noiseFill(g, b.color, r); },
    grass(g, b, r) {
      noiseFill(g, b.color, r);
      for (let x = 0; x < S; x++) { const d = 3 + Math.floor(r() * 3); for (let y = 0; y < d; y++) px(g, x, y, shade(b.top, 0.85 + r() * 0.3)); }
    },
    stone(g, b, r) {
      noiseFill(g, b.color, r, 0.88, 0.22);
      for (let i = 0; i < 5; i++) { const x = Math.floor(r() * 14), y = Math.floor(r() * 14); px(g, x, y, shade(b.color, 0.68), 2, 1); px(g, x + 1, y + 1, shade(b.color, 1.18)); }
    },
    ore(g, b, r) {
      STYLES.stone(g, b, r);
      for (let i = 0; i < 6; i++) {
        const x = 1 + Math.floor(r() * 12), y = 1 + Math.floor(r() * 12);
        px(g, x, y, shade(b.ore, 0.8), 2, 2); px(g, x, y, shade(b.ore, 1.25));
      }
    },
    log(g, b, r) {
      for (let x = 0; x < S; x++) { const f = x % 4 === 0 ? 0.7 : 0.9 + r() * 0.2; for (let y = 0; y < S; y++) px(g, x, y, shade(b.color, f * (0.95 + r() * 0.1))); }
    },
    leaves(g, b, r) {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (r() > 0.12) px(g, x, y, shade(b.color, 0.7 + r() * 0.5));
    },
    planks(g, b, r) {
      noiseFill(g, b.color, r, 0.92, 0.14);
      for (let y = 0; y < S; y += 4) { px(g, 0, y + 3, shade(b.color, 0.62), S, 1); px(g, (y * 5 + 3) % S, y, shade(b.color, 0.62), 1, 3); }
    },
    brick(g, b, r) {
      px(g, 0, 0, shade(b.color, 0.55), S, S);
      for (let row = 0; row < 4; row++) {
        const off = row % 2 ? 4 : 0;
        for (let bx = -1; bx < 2; bx++) {
          const x0 = bx * 8 + off;
          for (let y = row * 4; y < row * 4 + 3; y++) for (let x = x0; x < x0 + 7; x++) if (x >= 0 && x < S) px(g, x, y, shade(b.color, 0.85 + r() * 0.3));
        }
      }
    },
    glass(g, b) {
      px(g, 0, 0, 'rgba(168,216,232,0.18)', S, S);
      g.strokeStyle = shade(b.color, 0.9); g.lineWidth = 1; g.strokeRect(0.5, 0.5, 15, 15);
      line(g, 3, 9, 9, 3, 'rgba(255,255,255,0.6)'); line(g, 6, 12, 12, 6, 'rgba(255,255,255,0.35)');
    },
    torch(g) {
      px(g, 7, 7, '#6e4b2c', 2, 8); px(g, 7, 7, '#8a6238', 1, 8);
      px(g, 6, 3, '#ff7b2e', 4, 4); px(g, 7, 2, '#ffb347', 2, 4); px(g, 7, 4, '#fff1b0', 2, 2);
    },
    ladder(g, b) {
      px(g, 2, 0, shade(b.color, 0.8), 2, S); px(g, 12, 0, shade(b.color, 0.8), 2, S);
      for (let y = 2; y < S; y += 5) px(g, 2, y, b.color, 12, 2);
    },
    workbench(g, b, r) {
      for (let y = 2; y < 7; y++) for (let x = 0; x < S; x++) px(g, x, y, shade(b.color, 0.9 + r() * 0.2));
      px(g, 0, 6, shade(b.color, 0.6), S, 1);
      px(g, 1, 7, shade(b.color, 0.7), 3, 9); px(g, 12, 7, shade(b.color, 0.7), 3, 9);
      px(g, 4, 3, '#9a9ca4', 4, 1); px(g, 10, 2, '#5a5a62', 2, 3);
    },
    furnace(g, b, r) {
      noiseFill(g, b.color, r, 0.85, 0.25);
      px(g, 0, 0, shade(b.color, 0.6), S, 2);
      px(g, 4, 7, '#1a1416', 8, 7); px(g, 5, 10, '#ff7b2e', 6, 4); px(g, 6, 11, '#ffd27a', 4, 2);
    },
    shrine(g, b, r) {
      for (let y = 10; y < S; y++) for (let x = 2; x < 14; x++) px(g, x, y, shade('#5a5560', 0.85 + r() * 0.3));
      px(g, 1, 14, '#3f3b44', 14, 2);
      px(g, 4, 8, '#47434d', 8, 2);
      px(g, 5, 5, '#ff7b2e', 6, 3); px(g, 6, 3, '#ffb347', 4, 3); px(g, 7, 2, '#fff1b0', 2, 3);
      line(g, 9, 0, 6, 9, '#c9c9d2');
    },
  };

  // 아이템 아이콘
  const ICONS = {
    stick(g, ic) { line(g, 3, 13, 12, 4, ic.c, 2); },
    lump(g, ic) { px(g, 4, 5, ic.c, 8, 7); px(g, 3, 7, ic.c, 10, 4); px(g, 5, 6, shade(ic.c, 1.8), 2, 1); px(g, 9, 9, shade(ic.c, 1.5), 1, 1); },
    ingot(g, ic) { px(g, 3, 8, shade(ic.c, 0.7), 11, 4); px(g, 4, 6, ic.c, 9, 3); px(g, 5, 6, shade(ic.c, 1.15), 5, 1); },
    crystal(g, ic) {
      for (let y = 0; y < 12; y++) { const w = y < 6 ? y + 1 : 12 - y; px(g, 8 - w / 2, 2 + y, y < 6 ? shade(ic.c, 1.2) : ic.c, w, 1); }
      px(g, 7, 4, '#fff1b0', 1, 3);
    },
    bone(g, ic) { line(g, 4, 12, 11, 5, ic.c, 2); px(g, 2, 11, ic.c, 3, 3); px(g, 11, 2, ic.c, 3, 3); },
    heart(g, ic) {
      const rows = ['01100110', '11111111', '11111111', '11111111', '01111110', '00111100', '00011000'];
      rows.forEach((r, y) => [...r].forEach((v, x) => v === '1' && px(g, 4 + x, 4 + y, y < 2 && x < 3 ? shade(ic.c, 1.4) : ic.c)));
    },
    pick(g, ic) {
      line(g, 4, 13, 10, 5, '#7a5532', 2);
      line(g, 4, 3, 8, 2, ic.c, 2); line(g, 8, 2, 12, 4, ic.c, 2); line(g, 12, 4, 13, 8, ic.c, 2);
    },
    sword(g, ic) {
      const len = ic.short ? 6 : 10;
      line(g, 6, 9, 6 + len * 0.7, 9 - len * 0.7, ic.c, 2);
      px(g, 6 + len * 0.7, 9 - len * 0.7, '#ffffff');
      line(g, 3, 8, 7, 12, '#8a6238', 2);
      line(g, 2, 13, 4, 11, '#5a3f28', 2);
    },
    dagger(g, ic) { line(g, 6, 10, 11, 5, ic.c, 2); line(g, 4, 9, 7, 12, '#8a6238', 1); line(g, 3, 13, 5, 11, '#5a3f28', 2); },
    axe(g, ic) {
      line(g, 3, 14, 11, 3, '#7a5532', 2);
      px(g, 9, 1, ic.c, 5, 7); px(g, 13, 2, ic.c, 2, 5); px(g, 9, 1, shade(ic.c, 1.2), 1, 7);
    },
  };

  function build() {
    for (const b of AF.blocks) {
      if (!b.id) continue;
      const fn = STYLES[b.tex] || STYLES.noise;
      blocks[b.id] = mk((g) => fn(g, b, rng(b.id * 7919 + 13)));
    }
    const wall = (col, seed) => mk((g) => {
      const r = rng(seed);
      noiseFill(g, col, r, 0.85, 0.25);
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, S, S);
    });
    walls.dirt = wall('#6b4a2f', 5);
    walls.stone = wall('#6d6c70', 7);
    walls.deep = wall('#3d3c48', 9);
  }

  function icon(id) {
    if (iconCache[id]) return iconCache[id];
    const def = AF.items[id];
    let c;
    if (!def) c = mk((g) => px(g, 4, 4, '#f0f', 8, 8));
    else if (def.icon && def.icon.block) c = blocks[AF.B[def.icon.block]];
    else c = mk((g) => (ICONS[def.icon && def.icon.shape] || ICONS.lump)(g, def.icon || { c: '#888' }));
    return (iconCache[id] = c);
  }

  function iconURL(id) {
    if (!urlCache[id]) urlCache[id] = icon(id).toDataURL();
    return urlCache[id];
  }

  return { build, blocks, walls, icon, iconURL, shade, STYLES, ICONS };
})();
