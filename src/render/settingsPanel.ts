/**
 * 게임 내 설정 패널 (전투·타이틀 공용). 음량 3종, 연출 속도(1x / 2x / 즉시), 화면 흔들림.
 * 값은 core/settings 에 즉시 저장되고, 사운드·음악·연출 배율이 이벤트로 바로 반영된다.
 * (마일스톤 6의 전용 설정 화면도 같은 settings 값을 편집한다)
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from 'pixi.js';
import gsap from 'gsap';
import { settings, settingsEvents, updateSettings, type AnimSpeed } from '../core/settings';
import { sound } from '../audio/sound';
import { applyTimeScale } from './fx/timeScale';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from './theme';
import { HoloButton, holoPanel } from './widgets';

const PW = 760;
const PH = 620;

type VolumeKey = 'masterVolume' | 'bgmVolume' | 'sfxVolume';

class Slider extends Container {
  private knob = new Graphics();
  private fill = new Graphics();
  private valueText: Text;
  private dragging = false;

  constructor(
    label: string,
    private key: VolumeKey,
    private trackW = 380,
  ) {
    super();
    const t = new Text({ text: label, style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
    t.anchor.set(0, 0.5);
    const track = new Graphics().roundRect(0, -5, trackW, 10, 5).fill({ color: 0x1a2244 }).stroke({ width: 1, color: 0x3a4a80 });
    track.position.set(170, 0);
    this.fill.position.set(170, 0);
    this.knob.position.set(170, 0);
    this.valueText = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 22, fontWeight: '700', fill: COLORS.cyan }, resolution: TEXT_RES });
    this.valueText.anchor.set(0, 0.5);
    this.valueText.position.set(170 + trackW + 24, 0);
    const hit = new Container();
    hit.position.set(170, 0);
    hit.hitArea = new Rectangle(-14, -22, trackW + 28, 44);
    hit.eventMode = 'static';
    hit.cursor = 'pointer';
    hit.on('pointerdown', (e: FederatedPointerEvent) => {
      this.dragging = true;
      this.setFromPointer(e);
    });
    hit.on('globalpointermove', (e: FederatedPointerEvent) => {
      if (this.dragging) this.setFromPointer(e);
    });
    const stop = () => {
      if (this.dragging) sound.play('click', { volume: 0.6 });
      this.dragging = false;
    };
    hit.on('pointerup', stop);
    hit.on('pointerupoutside', stop);
    this.addChild(t, track, this.fill, this.knob, this.valueText, hit);
    this.redraw();
  }

  private setFromPointer(e: FederatedPointerEvent): void {
    const p = this.toLocal(e.global);
    const v = Math.max(0, Math.min(1, (p.x - 170) / this.trackW));
    updateSettings({ [this.key]: Math.round(v * 20) / 20 } as Partial<typeof settings>);
    this.redraw();
  }

  redraw(): void {
    const v = settings[this.key];
    this.fill.clear().roundRect(0, -5, Math.max(10, this.trackW * v), 10, 5).fill({ color: COLORS.cyan, alpha: 0.85 });
    this.knob.clear().circle(this.trackW * v, 0, 14).fill({ color: 0x0a0f24 }).stroke({ width: 3, color: COLORS.cyan });
    this.valueText.text = `${Math.round(v * 100)}%`;
  }
}

export class SettingsPanel extends Container {
  private sliders: Slider[] = [];
  private speedButtons: { b: HoloButton; v: AnimSpeed }[] = [];
  private shakeBtn: HoloButton;
  private offSettings: () => void;
  /** 열려 있는 동안 키 입력이 아래 화면(턴 종료 단축키 등)으로 새지 않게 막는다. */
  private keyHandler = (e: KeyboardEvent) => {
    if (!this.visible) return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      sound.play('click', { volume: 0.6 });
      this.close();
    }
  };

  constructor() {
    super();
    this.visible = false;
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.75 });
    dim.eventMode = 'static';
    dim.on('pointertap', () => {
      sound.play('click', { volume: 0.6 });
      this.close();
    });
    this.addChild(dim);
    const panel = new Container();
    panel.position.set((W - PW) / 2, (H - PH) / 2);
    const bg = holoPanel(PW, PH, COLORS.cyan, 0.95);
    bg.eventMode = 'static';
    panel.addChild(bg);
    const title = new Text({ text: '설정', style: { fontFamily: FONT_TITLE, fontSize: 48, fill: COLORS.white, letterSpacing: 6 }, resolution: TEXT_RES });
    title.position.set(48, 34);
    const sub = new Text({ text: 'SETTINGS', style: { fontFamily: FONT_NUM, fontSize: 16, fontWeight: '700', fill: COLORS.cyan, letterSpacing: 8 }, resolution: TEXT_RES });
    sub.position.set(160, 58);
    panel.addChild(title, sub);
    const rows: [string, VolumeKey][] = [
      ['마스터 음량', 'masterVolume'],
      ['배경음악', 'bgmVolume'],
      ['효과음', 'sfxVolume'],
    ];
    rows.forEach(([label, key], i) => {
      const s = new Slider(label, key);
      s.position.set(56, 150 + i * 74);
      panel.addChild(s);
      this.sliders.push(s);
    });
    const speedLabel = new Text({ text: '연출 속도', style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
    speedLabel.anchor.set(0, 0.5);
    speedLabel.position.set(56, 386);
    panel.addChild(speedLabel);
    const speeds: [string, AnimSpeed][] = [
      ['1x', 1],
      ['2x', 2],
      ['즉시', 0],
    ];
    speeds.forEach(([label, v], i) => {
      const b = new HoloButton(label, 130, 54, COLORS.cyan, () => this.setSpeed(v), 22);
      b.position.set(226 + 65 + i * 144, 386);
      panel.addChild(b);
      this.speedButtons.push({ b, v });
    });
    const shakeLabel = new Text({ text: '화면 흔들림', style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
    shakeLabel.anchor.set(0, 0.5);
    shakeLabel.position.set(56, 466);
    panel.addChild(shakeLabel);
    this.shakeBtn = new HoloButton('', 200, 54, COLORS.cyan, () => updateSettings({ screenShake: !settings.screenShake }), 22);
    this.shakeBtn.position.set(226 + 100, 466);
    panel.addChild(this.shakeBtn);
    const close = new HoloButton('닫기 (Esc)', 240, 64, COLORS.gold, () => this.close(), 24);
    close.position.set(PW / 2, PH - 58);
    panel.addChild(close);
    this.addChild(panel);
    this.offSettings = settingsEvents.on('changed', () => this.refresh());
    window.addEventListener('keydown', this.keyHandler, true);
    this.refresh();
  }

  private setSpeed(v: AnimSpeed): void {
    updateSettings({ animSpeed: v });
    applyTimeScale();
  }

  private refresh(): void {
    if (this.destroyed) return;
    for (const s of this.sliders) s.redraw();
    for (const { b, v } of this.speedButtons) b.setColor(settings.animSpeed === v ? COLORS.gold : 0x3a6a9a);
    this.shakeBtn.setText(settings.screenShake ? '켜짐' : '꺼짐');
    this.shakeBtn.setColor(settings.screenShake ? COLORS.cyan : 0x3a6a9a);
  }

  get isOpen(): boolean {
    return this.visible;
  }

  open(): void {
    gsap.killTweensOf(this);
    this.refresh();
    this.visible = true;
    this.alpha = 0;
    gsap.to(this, { alpha: 1, duration: 0.15 });
  }

  close(): void {
    if (!this.visible) return;
    gsap.to(this, { alpha: 0, duration: 0.12, onComplete: () => (this.visible = false) });
  }

  override destroy(): void {
    window.removeEventListener('keydown', this.keyHandler, true);
    this.offSettings();
    gsap.killTweensOf(this);
    super.destroy({ children: true });
  }
}

/** 화면 우상단 톱니 버튼 */
export function gearButton(onClick: () => void): Container {
  const c = new Container();
  const g = new Graphics();
  const draw = (hover: boolean) => {
    g.clear();
    const col = hover ? COLORS.gold : COLORS.cyan;
    const teeth = 8;
    const pts: number[] = [];
    for (let i = 0; i < teeth * 2; i++) {
      const a = (i / (teeth * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? 22 : 17;
      pts.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.circle(0, 0, 30).fill({ color: 0x060a1c, alpha: 0.85 }).stroke({ width: 2, color: col, alpha: 0.7 });
    g.poly(pts).stroke({ width: 3, color: col });
    g.circle(0, 0, 7).stroke({ width: 3, color: col });
  };
  draw(false);
  c.addChild(g);
  c.eventMode = 'static';
  c.cursor = 'pointer';
  c.hitArea = new Rectangle(-32, -32, 64, 64);
  c.on('pointerover', () => {
    draw(true);
    gsap.to(g, { rotation: g.rotation + 0.6, duration: 0.3 });
  });
  c.on('pointerout', () => draw(false));
  c.on('pointertap', (e: FederatedPointerEvent) => {
    if (e.button !== 0) return;
    sound.play('click');
    onClick();
  });
  return c;
}
