/** Pixi 애플리케이션 + 16:9 가상 해상도(1920×1080) 레터박스 스케일링 */
import { Application, Container } from 'pixi.js';
import { H, W } from './theme';

export class GameApp {
  readonly app = new Application();
  /** 1920×1080 가상 좌표계 루트 */
  readonly world = new Container();
  private host!: HTMLElement;

  async init(host: HTMLElement): Promise<void> {
    this.host = host;
    await this.app.init({
      background: 0x02030a,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      resizeTo: host,
      preference: 'webgl',
      powerPreference: 'high-performance',
    });
    host.appendChild(this.app.canvas);
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.app.stage.addChild(this.world);
    this.app.stage.eventMode = 'static';
    this.app.renderer.on('resize', () => this.layout());
    window.addEventListener('resize', () => this.layout());
    this.layout();
  }

  private layout(): void {
    const sw = this.host.clientWidth;
    const sh = this.host.clientHeight;
    const s = Math.min(sw / W, sh / H);
    this.world.scale.set(s);
    this.world.position.set(Math.floor((sw - W * s) / 2), Math.floor((sh - H * s) / 2));
    this.app.stage.hitArea = this.app.screen;
  }

  /** 화면 좌표 → 가상 좌표 */
  toWorld(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.world.x) / this.world.scale.x, y: (y - this.world.y) / this.world.scale.y };
  }
}
