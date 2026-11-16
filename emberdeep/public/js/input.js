// 잿불 심연 — 입력 (키보드/마우스)
'use strict';
const Input = {
  keys: new Set(),
  pressedKeys: new Set(),
  mouse: { x: 0, y: 0, down: [false, false, false], pressed: [false, false, false] },
  wheel: 0,

  init(canvas) {
    const gameKeys = ['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
    window.addEventListener('keydown', (e) => {
      if (UI.typing()) return;
      if (gameKeys.includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressedKeys.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = [false, false, false]; });
    canvas.addEventListener('mousemove', (e) => { this.mouse.x = e.clientX; this.mouse.y = e.clientY; });
    canvas.addEventListener('mousedown', (e) => {
      if (e.button > 2) return;
      this.mouse.down[e.button] = true;
      this.mouse.pressed[e.button] = true;
      e.preventDefault();
    });
    window.addEventListener('mouseup', (e) => { if (e.button <= 2) this.mouse.down[e.button] = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  },

  down(...codes) { return codes.some((c) => this.keys.has(c)); },
  pressed(...codes) { return codes.some((c) => this.pressedKeys.has(c)); },
  mouseDown(b) { return this.mouse.down[b]; },
  mousePressed(b) { return this.mouse.pressed[b]; },
  endFrame() { this.pressedKeys.clear(); this.mouse.pressed = [false, false, false]; this.wheel = 0; },
};
