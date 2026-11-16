// 잿불 심연 — 타일 충돌 물리 (플레이어와 적이 같이 사용)
(function () {
  'use strict';
  const AF = typeof module !== 'undefined' && module.exports ? require('./core.js') : window.AF;
  const T = AF.TILE;

  AF.boxHitsSolid = function (world, x, y, w, h) {
    const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 0.001) / T);
    const y0 = Math.floor(y / T), y1 = Math.floor((y + h - 0.001) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (world.isSolid(tx, ty)) return true;
    return false;
  };

  AF.boxTouches = function (world, x, y, w, h, prop) {
    const x0 = Math.floor(x / T), x1 = Math.floor((x + w - 0.001) / T);
    const y0 = Math.floor(y / T), y1 = Math.floor((y + h - 0.001) / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (world.block(tx, ty)[prop]) return true;
    return false;
  };

  // b = {x, y, w, h, vx, vy, onGround} (x,y = 왼쪽 위, 픽셀)
  // stepUp: 한 칸 턱은 자동으로 올라간다
  AF.moveBody = function (world, b, dt, stepUp) {
    const wasGround = b.onGround;
    b.onGround = false;
    b.hitWall = false;
    b.landV = 0;
    let dx = b.vx * dt, dy = b.vy * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6));
    dx /= steps; dy /= steps;
    for (let i = 0; i < steps; i++) {
      if (dx) {
        const nx = b.x + dx;
        if (!AF.boxHitsSolid(world, nx, b.y, b.w, b.h)) b.x = nx;
        else {
          let stepped = false;
          if (stepUp && (wasGround || b.onGround)) {
            const row = Math.floor((b.y + b.h - 0.01) / T);
            const ny = row * T - b.h - 0.01;
            if (b.y - ny <= T + 0.5 && !AF.boxHitsSolid(world, nx, ny, b.w, b.h)) { b.x = nx; b.y = ny; stepped = true; }
          }
          if (!stepped) {
            if (dx > 0) b.x = Math.floor((nx + b.w) / T) * T - b.w - 0.001;
            else b.x = (Math.floor(nx / T) + 1) * T + 0.001;
            b.vx = 0; dx = 0; b.hitWall = true;
          }
        }
      }
      if (dy) {
        const ny = b.y + dy;
        if (!AF.boxHitsSolid(world, b.x, ny, b.w, b.h)) b.y = ny;
        else {
          if (dy > 0) { b.y = Math.floor((ny + b.h) / T) * T - b.h - 0.001; b.onGround = true; b.landV = b.vy; }
          else b.y = (Math.floor(ny / T) + 1) * T + 0.001;
          b.vy = 0; dy = 0;
        }
      }
    }
    if (!b.onGround && b.vy >= 0 && AF.boxHitsSolid(world, b.x, b.y + 1, b.w, b.h)) b.onGround = true;
  };

  // 두 점 사이에 단단한 블록이 없는가 (시야 판정)
  AF.lineClear = function (world, x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 8);
    for (let i = 1; i < n; i++) {
      const x = x0 + (x1 - x0) * (i / n), y = y0 + (y1 - y0) * (i / n);
      if (world.isSolid(Math.floor(x / T), Math.floor(y / T))) return false;
    }
    return true;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = AF;
})();
