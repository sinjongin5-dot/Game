/** 런 화면(지도·보상·상점·휴식·이벤트·보물) 공통 바탕: HUD, 토스트, 덱 열람, 나가기 확인 */
import { Container } from 'pixi.js';
import gsap from 'gsap';
import type { GameApp } from '../render/app';
import type { RunState } from '../run/runState';
import { DeckOverlay, RunHud } from '../render/runWidgets';
import { CardView } from '../render/cardView';
import { Dialog, Toaster, addTicker } from '../render/uiKit';
import { COLORS } from '../render/theme';

export interface RunCtl {
  readonly app: GameApp;
  readonly run: RunState;
  /** 상태를 바꾼 뒤: 자동 저장 + HUD 갱신 */
  commit(): void;
  /** run.pending 에 맞는 화면으로 이동 */
  advance(): void;
  /** 저장하고 타이틀로 */
  quitToTitle(): void;
}

/** 하위 트리의 카드 뷰를 모두 갱신 (포일·기울기·하이라이트 애니메이션) */
export function tickCards(root: Container, dt: number): void {
  for (const c of root.children) {
    if (c instanceof CardView) {
      if (!c.destroyed) c.tick(dt);
    } else if (c instanceof Container && c.children.length) tickCards(c, dt);
  }
}

export abstract class RunScreen extends Container {
  protected readonly main = new Container();
  protected readonly fx = new Container();
  protected readonly overlay = new Container();
  readonly hud: RunHud;
  protected readonly toaster = new Toaster(120);
  protected modal: Container | null = null;
  private stopTick: () => void;

  constructor(protected ctl: RunCtl) {
    super();
    this.hud = new RunHud(ctl.run, { openDeck: () => this.openDeck(), quit: () => this.confirmQuit() });
    this.addChild(this.main, this.fx, this.hud, this.overlay, this.hud.tooltip, this.toaster);
    this.stopTick = addTicker(ctl.app.app, (dt) => {
      tickCards(this, dt);
      this.tick(dt);
    });
    this.main.alpha = 0;
    gsap.to(this.main, { alpha: 1, duration: 0.4 });
  }

  protected tick(_dt: number): void {}

  protected get run(): RunState {
    return this.ctl.run;
  }

  /** 상태 반영: 저장 + HUD */
  protected commit(): void {
    this.ctl.commit();
    this.hud.refresh();
  }

  protected openModal(c: Container): void {
    this.closeModal();
    this.modal = c;
    this.overlay.addChild(c);
  }

  protected closeModal(): void {
    if (this.modal && !this.modal.destroyed) this.modal.destroy({ children: true });
    this.modal = null;
  }

  openDeck(): void {
    if (this.modal) return;
    this.openModal(new DeckOverlay(this.run.deck, { title: '덱', onClose: () => this.closeModal() }));
  }

  private confirmQuit(): void {
    if (this.modal) return;
    this.openModal(
      new Dialog('저장 후 나가기', '진행 상황은 자동으로 저장된다. 타이틀에서 「이어하기」로 지금 화면부터 다시 시작할 수 있다.', [
        { label: '나가기', color: COLORS.magenta, onClick: () => this.ctl.quitToTitle() },
        { label: '계속하기', onClick: () => this.closeModal() },
      ]),
    );
  }

  override destroy(): void {
    this.stopTick();
    gsap.killTweensOf(this.main);
    super.destroy({ children: true });
  }
}
