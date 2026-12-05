/** 타이틀 화면 (마일스톤 6에서 풀 버전으로 확장). 오디오 잠금 해제를 위한 첫 클릭도 받는다. */
import { Container, FillGradient, Graphics, Text, Ticker } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton } from '../render/widgets';
import { SettingsPanel, gearButton } from '../render/settingsPanel';
import type { GameApp } from '../render/app';
import { formatSeed } from '../core/rng';

export class TitleScreen extends Container {
  private grid = new Graphics();
  private t = 0;
  private tick: (t: Ticker) => void;

  constructor(
    private gameApp: GameApp,
    seed: string,
    actions: { start: () => void; workshop: () => void; codex: () => void },
  ) {
    super();
    music.play('title', 1.5);
    const bg = new Graphics();
    bg.rect(0, 0, W, H).fill(
      new FillGradient({
        type: 'linear',
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
          { offset: 0, color: 0x02030a },
          { offset: 0.55, color: 0x0b1236 },
          { offset: 1, color: 0x170a2a },
        ],
        textureSpace: 'local',
      }),
    );
    this.addChild(bg, this.grid);
    // 바벨 아크 실루엣
    const tower = new Graphics();
    tower.poly([W / 2 - 60, H, W / 2 - 34, 300, W / 2 - 12, 140, W / 2, 60, W / 2 + 12, 140, W / 2 + 34, 300, W / 2 + 60, H]).fill({ color: 0x03040c });
    for (let y = 200; y < H; y += 26) tower.rect(W / 2 - 30 - (y - 200) * 0.03, y, 60 + (y - 200) * 0.06, 2).fill({ color: COLORS.cyan, alpha: 0.25 });
    tower.circle(W / 2, 60, 8).fill({ color: COLORS.gold });
    this.addChild(tower);
    for (let i = 0; i < 40; i++) {
      const b = new Graphics();
      const bw = 40 + Math.random() * 90;
      const bh = 120 + Math.random() * 380;
      const x = Math.random() * W;
      if (Math.abs(x - W / 2) < 120) continue;
      b.rect(0, 0, bw, bh).fill({ color: 0x050816 });
      for (let k = 0; k < 14; k++) b.rect(6 + Math.random() * (bw - 12), 8 + Math.random() * (bh - 16), 3, 2).fill({ color: Math.random() < 0.5 ? COLORS.cyan : COLORS.magenta, alpha: 0.6 });
      b.position.set(x, H - bh);
      this.addChild(b);
    }
    const title = new Text({
      text: '백지의 듀얼리스트',
      style: { fontFamily: FONT_TITLE, fontSize: 120, fill: COLORS.white, letterSpacing: 6, dropShadow: { color: COLORS.cyan, blur: 26, distance: 0, alpha: 0.9 } },
      resolution: TEXT_RES,
    });
    title.anchor.set(0.5);
    title.position.set(W / 2, 360);
    const sub = new Text({
      text: 'B L A N K   D U E L',
      style: { fontFamily: FONT_NUM, fontSize: 40, fontWeight: '900', fill: COLORS.gold, letterSpacing: 12 },
      resolution: TEXT_RES,
    });
    sub.anchor.set(0.5);
    sub.position.set(W / 2, 470);
    const tag = new Text({
      text: '모든 분쟁을 카드로 해결하는 도시, 네오 아르카. 백지 카드를 쥔 각인사가 탑을 오른다.',
      style: { fontFamily: FONT_BODY, fontSize: 22, fill: COLORS.dim },
      resolution: TEXT_RES,
    });
    tag.anchor.set(0.5);
    tag.position.set(W / 2, 540);
    const btn = new HoloButton('듀얼 시작', 340, 86, COLORS.cyan, actions.start, 34);
    btn.position.set(W / 2, 680);
    const ws = new HoloButton('각인 공방', 260, 66, COLORS.gold, actions.workshop, 26);
    ws.position.set(W / 2 - 145, 790);
    const cx = new HoloButton('각인 도감', 260, 66, COLORS.gold, actions.codex, 26);
    cx.position.set(W / 2 + 145, 790);
    const seedT = new Text({ text: `SEED  ${formatSeed(seed)}   ·   F1: 개발자 패널`, style: { fontFamily: FONT_NUM, fontSize: 16, fill: COLORS.dim, letterSpacing: 3 }, resolution: TEXT_RES });
    seedT.anchor.set(0.5);
    seedT.position.set(W / 2, 1030);
    const settingsPanel = new SettingsPanel();
    const gear = gearButton(() => settingsPanel.open());
    gear.position.set(W - 50, 46);
    this.addChild(title, sub, tag, btn, ws, cx, seedT, gear, settingsPanel);
    gsap.fromTo(title, { alpha: 0, y: 330 }, { alpha: 1, y: 360, duration: 1.2, ease: 'power3.out' });
    gsap.fromTo(sub, { alpha: 0 }, { alpha: 1, duration: 1.2, delay: 0.4 });
    gsap.fromTo(btn, { alpha: 0 }, { alpha: 1, duration: 0.8, delay: 0.8 });
    gsap.fromTo([ws, cx], { alpha: 0 }, { alpha: 1, duration: 0.8, delay: 1.0 });
    this.tick = (tk) => {
      this.t += tk.deltaTime * 0.01;
      const g = this.grid;
      g.clear();
      for (let k = 0; k < 18; k++) {
        const p = (k / 18 + this.t * 0.2) % 1;
        const y = H * 0.62 + p * p * H * 0.5;
        g.moveTo(0, y).lineTo(W, y).stroke({ width: 1, color: COLORS.magenta, alpha: 0.18 * p });
      }
      for (let i = -20; i <= 20; i++) g.moveTo(W / 2 + i * 20, H * 0.62).lineTo(W / 2 + i * 160, H + 20).stroke({ width: 1, color: COLORS.magenta, alpha: 0.12 });
    };
    gameApp.app.ticker.add(this.tick);
  }

  override destroy(): void {
    this.gameApp.app.ticker.remove(this.tick);
    super.destroy({ children: true });
  }
}
