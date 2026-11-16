// 잿불 심연 — 월드 (청크 단위, 시드 기반 결정적 생성)
// 서버와 클라이언트가 같은 시드로 같은 지형을 생성하고, 서버는 "바뀐 타일(diff)"만 보낸다.
(function () {
  'use strict';
  const AF = typeof module !== 'undefined' && module.exports ? require('./core.js') : window.AF;
  const { hash, CW, WH } = AF;

  class World {
    constructor(seed) {
      this.seed = seed | 0;
      this.chunks = new Map();   // cx → Uint8Array(CW*WH)
      this.diffs = new Map();    // cx → Map(index → blockId)  (생성 이후 바뀐 타일)
      this.trackDiffs = true;
      const A = AF.ARENA;
      this._tunnel = null;
      this.arenaFloor = A.y + A.h - 1;
    }

    surfaceY(x) {
      const s = this.seed;
      let y = 60 + (AF.fbm1(x / 70, s, 4) - 0.5) * 36 + (AF.fbm1(x / 13, s + 7, 2) - 0.5) * 5;
      // 시작 지점 주변은 평평하게
      const d = Math.abs(x - AF.SPAWN_X);
      if (d < 12) y = AF.lerp(60, y, Math.max(0, (d - 4) / 8));
      return Math.floor(y);
    }

    // 고대 통로의 바닥 높이(지표 → 보스 방 입구)
    tunnelY(x) {
      const x0 = AF.TUNNEL.x0, x1 = AF.ARENA.x - 1;
      if (x < x0 || x > x1) return null;
      if (!this._tunnel) {
        const y0 = this.surfaceY(x0), y1 = this.arenaFloor;
        this._tunnel = { y0, y1 };
      }
      const { y0, y1 } = this._tunnel;
      return Math.round(AF.lerp(y0, y1, (x - x0) / (x1 - x0)));
    }

    chunk(cx) {
      let c = this.chunks.get(cx);
      if (!c) {
        c = this.gen(cx);
        const d = this.diffs.get(cx);
        if (d) for (const [i, id] of d) c[i] = id;
        this.chunks.set(cx, c);
      }
      return c;
    }

    get(x, y) {
      if (y < 0) return 0;
      if (y >= WH) return AF.B.bedrock;
      const cx = Math.floor(x / CW);
      return this.chunk(cx)[y * CW + (x - cx * CW)];
    }

    set(x, y, id) {
      if (y < 0 || y >= WH) return false;
      const cx = Math.floor(x / CW), i = y * CW + (x - cx * CW);
      this.chunk(cx)[i] = id;
      if (this.trackDiffs) {
        let d = this.diffs.get(cx);
        if (!d) this.diffs.set(cx, (d = new Map()));
        d.set(i, id);
      }
      return true;
    }

    applyDiffs(cx, list) {
      const c = this.chunk(cx);
      for (const [i, id] of list) c[i] = id;
    }

    diffList(cx) {
      const d = this.diffs.get(cx);
      return d ? [...d.entries()] : [];
    }

    block(x, y) { return AF.blocks[this.get(x, y)]; }
    isSolid(x, y) { return AF.blocks[this.get(x, y)].solid; }

    gen(cx) {
      const W = CW, H = WH, B = AF.B, s = this.seed, x0 = cx * W;
      const t = new Uint8Array(W * H);
      for (let lx = 0; lx < W; lx++) {
        const x = x0 + lx, sy = this.surfaceY(x);
        const dirtD = 3 + Math.floor(hash(x, 7, s) * 3);
        const deepY = 98 + Math.floor(AF.noise1(x / 20, s + 5) * 12);
        const sandy = sy >= 68;
        for (let y = 0; y < H; y++) {
          let id = 0;
          if (y >= H - 1 || (y === H - 2 && hash(x, y, s) < 0.6) || (y === H - 3 && hash(x, y, s + 1) < 0.25)) id = B.bedrock;
          else if (y === sy) id = sandy ? B.sand : B.grass;
          else if (y > sy) {
            const d = y - sy;
            id = d <= dirtD ? (sandy && d < 3 ? B.sand : B.dirt) : y > deepY ? B.deepslate : B.stone;
            if (d > 3) {
              const k = Math.min(d, 70) / 70;
              const ridge = Math.abs(AF.fbm2(x / 46, y / 24, s + 11, 3) - 0.5);
              const blob = AF.fbm2(x / 26, y / 15, s + 23, 3);
              if (ridge < 0.022 + k * 0.022 || blob > 0.69 - k * 0.035) id = 0;
            }
            if (id === B.stone || id === B.deepslate) {
              if (d > 3 && AF.noise2(x / 3.2, y / 3.2, s + 101) > 0.835) id = B.coal_ore;
              else if (d > 16 && AF.noise2(x / 3, y / 3, s + 202) > 0.85) id = B.iron_ore;
              else if (y > 108 && AF.noise2(x / 2.6, y / 2.6, s + 303) > 0.88) id = B.ember_ore;
            }
          }
          t[y * W + lx] = id;
        }
      }
      this.genTrees(t, x0);
      this.genStructures(t, x0);
      return t;
    }

    noTree(x) {
      return Math.abs(x - AF.SPAWN_X) < 6 || (x > AF.TUNNEL.x0 - 8 && x < AF.TUNNEL.x0 + 8);
    }

    genTrees(t, x0) {
      const s = this.seed, B = AF.B, P = 0.13;
      const isTree = (x) => hash(x, 3, s + 404) < P && !this.noTree(x) && this.surfaceY(x) < 68;
      for (let tx = x0 - 3; tx < x0 + CW + 3; tx++) {
        if (!isTree(tx) || isTree(tx - 1) || isTree(tx - 2)) continue;
        const sy = this.surfaceY(tx), h = 4 + Math.floor(hash(tx, 5, s) * 3), top = sy - h;
        for (let y = sy - 1; y >= top; y--) this.stamp(t, x0, tx, y, B.log, true);
        for (let dy = -2; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) === 2 && (dy === -2 || dy === 1)) continue;
          if (Math.abs(dx) + Math.abs(dy) >= 3 && hash(tx + dx, top + dy, s + 9) < 0.4) continue;
          this.stamp(t, x0, tx + dx, top + dy, B.leaves, true);
        }
      }
    }

    stamp(t, x0, x, y, id, onlyAir) {
      const lx = x - x0;
      if (lx < 0 || lx >= CW || y < 0 || y >= WH) return;
      if (onlyAir && t[y * CW + lx] !== 0) return;
      t[y * CW + lx] = id;
    }

    genStructures(t, x0) {
      const B = AF.B, A = AF.ARENA, x1 = x0 + CW;
      // 시작 제단
      if (AF.SPAWN_X >= x0 && AF.SPAWN_X < x1) {
        const sy = this.surfaceY(AF.SPAWN_X);
        this.stamp(t, x0, AF.SPAWN_X, sy - 1, B.old_shrine);
      }
      // 고대 통로 입구의 기둥
      const tx0 = AF.TUNNEL.x0;
      for (const px of [tx0 - 5, tx0 - 2]) {
        if (px < x0 - 1 || px > x1) continue;
        const sy = this.surfaceY(px);
        for (let y = sy - 1; y >= sy - 5; y--) this.stamp(t, x0, px, y, B.ruin_brick);
        this.stamp(t, x0, px, sy - 6, B.torch);
      }
      // 고대 통로
      if (x1 > tx0 && x0 <= A.x) {
        for (let x = Math.max(x0, tx0); x < Math.min(x1, A.x); x++) {
          const cy = this.tunnelY(x), sy = this.surfaceY(x);
          for (let y = cy - 3; y <= cy; y++) this.stamp(t, x0, x, y, 0);
          this.stamp(t, x0, x, cy + 1, B.ruin_brick);
          if (cy - 4 > sy) this.stamp(t, x0, x, cy - 4, B.ruin_brick);
          if ((x - tx0) % 12 === 6 && cy - 3 > sy) this.stamp(t, x0, x, cy - 3, B.torch);
        }
        const shX = A.x - 8;
        if (shX >= x0 && shX < x1) this.stamp(t, x0, shX, this.tunnelY(shX), B.old_shrine);
      }
      // 보스 방
      if (x1 > A.x - 2 && x0 <= A.x + A.w + 1) {
        for (let x = Math.max(x0, A.x - 2); x < Math.min(x1, A.x + A.w + 2); x++) {
          for (let y = A.y - 2; y <= A.y + A.h + 1; y++) {
            const inside = x >= A.x && x < A.x + A.w && y >= A.y && y < A.y + A.h;
            this.stamp(t, x0, x, y, inside ? 0 : B.ruin_brick);
          }
          // 입구
          if (x < A.x) for (let y = this.arenaFloor - 3; y <= this.arenaFloor; y++) this.stamp(t, x0, x, y, 0);
          if ((x - A.x) % 9 === 4 && x >= A.x && x < A.x + A.w) this.stamp(t, x0, x, A.y, B.torch);
        }
      }
    }
  }

  AF.World = World;
  if (typeof module !== 'undefined' && module.exports) module.exports = AF;
})();
