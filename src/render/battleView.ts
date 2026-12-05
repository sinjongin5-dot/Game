/**
 * 전투 화면. Battle(로직)의 상태를 읽어 그리고, 입력을 명령으로 바꿔 콜백으로 넘긴다.
 * - reconcile(): 상태 → 화면 동기화 (모든 카드의 목표 위치 계산 후 트윈)
 * - present(events): 액션 하나의 연출 묶음을 순서대로 재생 (끝나야 다음 액션 진행)
 */
import { ColorMatrixFilter, Container, FederatedPointerEvent, FillGradient, Graphics, Rectangle, Sprite, Text, Texture, Ticker } from 'pixi.js';
import gsap from 'gsap';
import { josa } from '../core/josa';
import { fxTimeScale, hitStop, resetTimeScale, slowMo } from './fx/timeScale';
import { BloomFilter, DissolveFilter, HoloScanFilter, PillarFilter, ShockwaveFilter } from './fx/filters';
import { ENEMY_LINES, PLAYER_LINES } from '../data/dialogue';
import { music } from '../audio/music';
import { SettingsPanel, gearButton } from './settingsPanel';
import { ActBackground, actForFloor } from './actBackground';
import type { Battle, PlayCommand } from '../engine/battle';
import type { VisualEvent } from '../engine/visual';
import type { AttackTarget, CardDef, CardInst, IntentIcon, Side, TargetRef } from '../engine/types';
import { canChangePosition, canMonsterAttack, duelist, findMonster, locateCard, monstersOf, validAttackTargets } from '../engine/rules';
import { effectiveAtk, effectiveDef, predictBattle } from '../engine/stats';
import { enemyAttackPreview } from '../engine/ai';
import { TARGETS } from '../engine/effects/targets';
import { evalValue } from '../engine/effects/values';
import { getCardDef } from '../data/cards';
import { ATTRIBUTES } from '../data/attributes';
import { settings } from '../core/settings';
import { sound } from '../audio/sound';
import { CARD_H, CARD_W, CardView, frameColor } from './cardView';
import { COLORS, FONT_BODY, FONT_NUM, FONT_TITLE, H, RARITY_COLORS, TEXT_RES, W } from './theme';
import { HoloButton, InspectPanel, PileViewer, burst, drawArrow, floatText, holoPanel, numText, ring } from './widgets';
import type { GameApp } from './app';

// ───────────────────────── 레이아웃 상수 ─────────────────────────

const ZX = [760, 960, 1160];
const ROW = { enemyST: 116, enemyMon: 318, playerMon: 588, playerST: 772 };
const FIELD_SCALE = 0.55;
const ST_SCALE = 0.42;
const HAND_Y = 978;
const HAND_SCALE = 0.62;
const HAND_HOVER_SCALE = 1.0;
const PILE = {
  player: { deck: { x: 1400, y: 772 }, grave: { x: 1520, y: 772 }, banished: { x: 1640, y: 772 }, field: { x: 560, y: 772 } },
  enemy: { deck: { x: 420, y: 116 }, grave: { x: 540, y: 116 }, banished: { x: 420, y: 116 }, field: { x: 1360, y: 116 } },
};
const RESOLVE_POS = { x: 1330, y: 452 };
const CAST_POS = { x: 960, y: 830 };
const ENEMY_PANEL = { x: 28, y: 22, w: 360, h: 220 };
const PLAYER_PANEL = { x: 28, y: 850, w: 360, h: 206 };
const ENEMY_LP_TARGET = { x: ENEMY_PANEL.x + ENEMY_PANEL.w / 2, y: ENEMY_PANEL.y + ENEMY_PANEL.h / 2 };
const PLAYER_LP_TARGET = { x: PLAYER_PANEL.x + PLAYER_PANEL.w / 2, y: PLAYER_PANEL.y + PLAYER_PANEL.h / 2 };
const ENERGY_POS = { x: 470, y: 948 };
const PLAY_LINE_Y = 830;

export interface BattleViewCallbacks {
  play(cmd: PlayCommand): boolean;
  endTurn(): void;
  changePosition(uid: number): void;
  setAttackTarget(uid: number, t: AttackTarget | null): boolean;
  /** picked: 승리 보상으로 고른 카드 id (건너뛰면 undefined) */
  onGameOverAction(action: 'next' | 'workshop' | 'retry' | 'newRun', picked?: string): void;
  /** 승리 보상 후보 카드 3장 */
  rewardChoices(): CardDef[];
  /** 승리 전리품 (백지 카드·각인 파편)과 현재 보유량 */
  loot(): { blanks: number; shards: number; haveBlanks: number; haveShards: number };
}

type Mode =
  | { k: 'idle' }
  | { k: 'dragCard'; uid: number; offX: number; offY: number; startX: number; startY: number; moved: boolean }
  | { k: 'aim'; uid: number; fromKeyboard: boolean }
  | { k: 'selected'; uid: number }
  | { k: 'tribute'; uid: number; need: number; selected: number[] }
  | { k: 'attackDrag'; uid: number; startX: number; startY: number; moved: boolean };

interface Placement {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  z: number;
  faceUp: boolean;
  mode: 'full' | 'field';
}

export class BattleView extends Container {
  private battle: Battle;
  private cb: BattleViewCallbacks;
  private gameApp: GameApp;

  // 레이어
  private bgLayer = new Container();
  private matLayer = new Container();
  private cardLayer = new Container();
  private arrowLayer = new Graphics();
  private previewLayer = new Container();
  private fxLayer = new Container();
  private uiLayer = new Container();
  private dragLayer = new Container();
  private overlayLayer = new Container();
  private topLayer = new Container();

  private views = new Map<number, CardView>();
  private mode: Mode = { k: 'idle' };
  private hoverHandUid: number | null = null;
  private pointer = { x: W / 2, y: H / 2 };
  private arrowPhase = 0;
  private busy = false;
  private hoverAttackTarget: AttackTarget | null = null;
  private hoverChoice: TargetRef | null = null;

  // UI 요소
  private endTurnBtn!: HoloButton;
  private inspect = new InspectPanel();
  private pileViewer = new PileViewer();
  private enemyLpText!: Text;
  private playerLpText!: Text;
  private enemyLpBar = new Graphics();
  private playerLpBar = new Graphics();
  private enemyStatusText!: Text;
  private playerStatusText!: Text;
  private energyText!: Text;
  private energyOrb = new Graphics();
  private intentBox = new Container();
  private chainBox = new Container();
  private pileLabels: Record<string, Text> = {};
  private pileBacks: Record<string, Container> = {};
  private turnText!: Text;
  private hintText!: Text;
  private toastLayer = new Container();
  private posButtons = new Container();
  private crisisG = new Graphics();
  private dangerG = new Graphics();
  private lpDisplay = { player: 0, enemy: 0 };
  private chainEntries: { uid: number; index: number; side: Side; name: string; resolving?: boolean }[] = [];
  private keyHandler: (e: KeyboardEvent) => void;
  private tickerFn: (t: Ticker) => void;
  private gameOverShown = false;
  // 드래그 궤적 잔상
  private trail: { x: number; y: number; life: number }[] = [];
  private trailG = new Graphics();
  private trailColor: number = COLORS.cyan;
  /** 턴 시작 드로우의 첫 장에 슬로우모션 */
  private drawMomentPending = false;
  private settingsPanel = new SettingsPanel();
  /** 승리 보상 카드 (포일·기울기 애니메이션용) */
  private rewardViews: CardView[] = [];

  constructor(gameApp: GameApp, battle: Battle, cb: BattleViewCallbacks) {
    super();
    this.gameApp = gameApp;
    this.battle = battle;
    this.cb = cb;
    this.addChild(
      this.bgLayer,
      this.matLayer,
      this.cardLayer,
      this.posButtons,
      this.arrowLayer,
      this.previewLayer,
      this.fxLayer,
      this.uiLayer,
      this.dragLayer,
      this.inspect,
      this.toastLayer,
      this.overlayLayer,
      this.pileViewer,
      this.topLayer,
      this.settingsPanel,
    );
    this.cardLayer.sortableChildren = true;
    this.fxLayer.addChild(this.trailG);
    this.trailG.blendMode = 'add';
    this.fxLayer.filters = [new BloomFilter(1.3, 0.5, 4).filter];
    this.buildBackground();
    this.buildMat();
    this.buildUI();
    this.lpDisplay.player = battle.state.player.lp;
    this.lpDisplay.enemy = battle.state.enemy.lp;
    this.updateLp(false);
    this.pileViewer.onHoverCard = (def) => this.showInspect(def);

    this.eventMode = 'static';
    this.hitArea = new Rectangle(0, 0, W, H);
    this.on('globalpointermove', (e: FederatedPointerEvent) => this.onPointerMove(e));
    this.on('pointerup', (e: FederatedPointerEvent) => this.onPointerUp(e));
    this.on('pointerupoutside', (e: FederatedPointerEvent) => this.onPointerUp(e));
    this.on('rightclick', () => this.cancelMode());

    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler);
    this.tickerFn = (t) => this.onTick(t);
    gameApp.app.ticker.add(this.tickerFn);
    this.reconcile(false);
    music.play(this.baseTrack(), 1.2);
  }

  override destroy(): void {
    resetTimeScale();
    window.removeEventListener('keydown', this.keyHandler);
    this.gameApp.app.ticker.remove(this.tickerFn);
    gsap.killTweensOf(this);
    super.destroy({ children: true });
  }

  // ───────────────────────── 배경 / 매트 ─────────────────────────

  private actBg!: ActBackground;

  private buildBackground(): void {
    // 막별 패럴랙스 배경 + 그 위에 반투명 어둠막과 원근 그리드 (필드 가독성 유지)
    this.actBg = new ActBackground(actForFloor(this.battle.state.floor));
    this.bgLayer.addChild(this.actBg);
    const g = new Graphics();
    const grad = new FillGradient({
      type: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 0, y: 1 },
      colorStops: [
        { offset: 0, color: 'rgba(3,5,16,0.35)' },
        { offset: 0.5, color: 'rgba(6,9,30,0.62)' },
        { offset: 1, color: 'rgba(2,3,10,0.55)' },
      ],
      textureSpace: 'local',
    });
    g.rect(0, 0, W, H).fill(grad);
    // 원근 그리드
    for (let i = -14; i <= 14; i++) {
      g.moveTo(W / 2 + i * 40, H / 2).lineTo(W / 2 + i * 220, H + 40).stroke({ width: 1, color: COLORS.cyan, alpha: 0.05 });
      g.moveTo(W / 2 + i * 40, H / 2).lineTo(W / 2 + i * 220, -40).stroke({ width: 1, color: COLORS.magenta, alpha: 0.035 });
    }
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const yb = H / 2 + (H / 2 + 40) * t * t;
      const yt = H / 2 - (H / 2 + 40) * t * t;
      g.moveTo(0, yb).lineTo(W, yb).stroke({ width: 1, color: COLORS.cyan, alpha: 0.04 });
      g.moveTo(0, yt).lineTo(W, yt).stroke({ width: 1, color: COLORS.magenta, alpha: 0.03 });
    }
    this.bgLayer.addChild(g);
    this.bgLayer.addChild(this.crisisG);
  }

  private zoneRect(g: Graphics, x: number, y: number, scale: number, color: number, label?: string): void {
    const w = CARD_W * scale + 14;
    const h = CARD_H * scale + 14;
    g.roundRect(x - w / 2, y - h / 2, w, h, 10).fill({ color: 0x0a1230, alpha: 0.55 }).stroke({ width: 1.5, color, alpha: 0.45 });
    // 모서리 브래킷
    const c = 14;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const cx = x + (sx * w) / 2;
      const cy = y + (sy * h) / 2;
      g.moveTo(cx, cy - sy * c).lineTo(cx, cy).lineTo(cx - sx * c, cy).stroke({ width: 3, color, alpha: 0.9 });
    }
    if (label) {
      const t = new Text({ text: label, style: { fontFamily: FONT_NUM, fontSize: 11, fill: color, letterSpacing: 2 }, resolution: TEXT_RES });
      t.alpha = 0.5;
      t.anchor.set(0.5);
      t.position.set(x, y);
      this.matLayer.addChild(t);
    }
  }

  private buildMat(): void {
    const g = new Graphics();
    // 매트 판
    const matTop = 30;
    const matBot = 850;
    g.roundRect(620, matTop, 680, matBot - matTop, 24).fill({ color: 0x050a1c, alpha: 0.5 }).stroke({ width: 2, color: COLORS.cyan, alpha: 0.15 });
    // 중앙선
    g.rect(400, 452, 1120, 2).fill({ color: COLORS.cyan, alpha: 0.35 });
    g.rect(400, 448, 1120, 10).fill({ color: COLORS.cyan, alpha: 0.05 });
    g.poly([960, 436, 978, 453, 960, 470, 942, 453]).stroke({ width: 2, color: COLORS.gold, alpha: 0.8 });
    // 회로 문양
    for (let i = 0; i < 26; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      let x = 640 + ((i * 97) % 640);
      let y = 452 + side * (30 + ((i * 53) % 340));
      g.moveTo(x, y);
      for (let s = 0; s < 3; s++) {
        if ((i + s) % 2 === 0) x += ((i * 31 + s * 17) % 80) - 40;
        else y += side * (((i * 13 + s * 29) % 50) - 10);
        g.lineTo(x, y);
      }
      g.stroke({ width: 1, color: side > 0 ? COLORS.cyan : COLORS.magenta, alpha: 0.12 });
      g.circle(x, y, 2).fill({ color: side > 0 ? COLORS.cyan : COLORS.magenta, alpha: 0.3 });
    }
    this.matLayer.addChild(g);
    const z = new Graphics();
    for (let i = 0; i < 3; i++) {
      this.zoneRect(z, ZX[i], ROW.enemyMon, FIELD_SCALE, COLORS.magenta, 'MONSTER');
      this.zoneRect(z, ZX[i], ROW.enemyST, ST_SCALE, COLORS.magenta, 'SPELL/TRAP');
      this.zoneRect(z, ZX[i], ROW.playerMon, FIELD_SCALE, COLORS.cyan, 'MONSTER');
      this.zoneRect(z, ZX[i], ROW.playerST, ST_SCALE, COLORS.cyan, 'SPELL/TRAP');
    }
    this.zoneRect(z, PILE.player.field.x, PILE.player.field.y, ST_SCALE, COLORS.gold, 'FIELD');
    this.zoneRect(z, PILE.enemy.field.x, PILE.enemy.field.y, ST_SCALE, COLORS.gold, 'FIELD');
    this.zoneRect(z, PILE.player.deck.x, PILE.player.deck.y, ST_SCALE, COLORS.cyan, 'DECK');
    this.zoneRect(z, PILE.player.grave.x, PILE.player.grave.y, ST_SCALE, COLORS.cyan, 'GRAVE');
    this.zoneRect(z, PILE.player.banished.x, PILE.player.banished.y, ST_SCALE, COLORS.dim, 'BANISH');
    this.zoneRect(z, PILE.enemy.grave.x, PILE.enemy.grave.y, ST_SCALE, COLORS.magenta, 'GRAVE');
    this.matLayer.addChildAt(z, 1);

    // 더미 (클릭으로 열람)
    const mkPile = (key: string, x: number, y: number, title: string, list: () => CardDef[], sorted: boolean, faceDown: boolean) => {
      const c = new Container();
      c.position.set(x, y);
      const back = new Container();
      c.addChild(back);
      this.pileBacks[key] = back;
      // 장수 배지: 카드 우상단 모서리에 원형으로 (카드 하단의 ATK/DEF 띠와 겹치지 않도록)
      const badge = new Graphics();
      badge.circle(0, 0, 19).fill({ color: 0x05070d, alpha: 0.92 }).stroke({ width: 2, color: COLORS.cyan, alpha: 0.9 });
      badge.position.set(46, -62);
      c.addChild(badge);
      const label = new Text({ text: '0', style: { fontFamily: FONT_NUM, fontSize: 18, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
      label.anchor.set(0.5);
      label.position.set(46, -62);
      c.addChild(label);
      this.pileLabels[key] = label;
      c.eventMode = 'static';
      c.cursor = 'pointer';
      c.hitArea = new Rectangle(-55, -75, 110, 150);
      c.on('pointertap', () => {
        sound.play('click');
        const cards = list();
        const shown = sorted ? [...cards].sort((a, b) => a.kind.localeCompare(b.kind) || a.cost - b.cost || a.name.localeCompare(b.name)) : [...cards].reverse();
        this.pileViewer.open(title, shown, sorted ? '순서는 공개되지 않습니다' : '위쪽이 최근');
      });
      c.on('pointerover', () => gsap.to(c.scale, { x: 1.06, y: 1.06, duration: 0.12 }));
      c.on('pointerout', () => gsap.to(c.scale, { x: 1, y: 1, duration: 0.12 }));
      void faceDown;
      this.uiLayer.addChild(c);
    };
    const st = this.battle.state;
    mkPile('pdeck', PILE.player.deck.x, PILE.player.deck.y, '덱', () => st.player.deck.map((c) => c.def), true, true);
    mkPile('pgrave', PILE.player.grave.x, PILE.player.grave.y, '묘지', () => st.player.grave.map((c) => c.def), false, false);
    mkPile('pban', PILE.player.banished.x, PILE.player.banished.y, '제외 존', () => st.player.banished.map((c) => c.def), false, false);
    mkPile('egrave', PILE.enemy.grave.x, PILE.enemy.grave.y, '상대 묘지', () => st.enemy.grave.map((c) => c.def), false, false);
  }

  // ───────────────────────── UI ─────────────────────────

  private buildUI(): void {
    const st = this.battle.state;
    const enemy = this.battle.enemyDef;
    // 적 패널
    const ep = new Container();
    ep.position.set(ENEMY_PANEL.x, ENEMY_PANEL.y);
    ep.addChild(holoPanel(ENEMY_PANEL.w, ENEMY_PANEL.h, enemy.color));
    const portrait = new Graphics();
    const ac = ATTRIBUTES[enemy.attribute].color;
    portrait.circle(62, 74, 46).fill({ color: 0x05060f }).stroke({ width: 3, color: enemy.color });
    portrait.circle(62, 74, 54).stroke({ width: 1, color: enemy.color, alpha: 0.5 });
    portrait.circle(62, 74, 34).fill({ color: ac, alpha: 0.18 });
    ep.addChild(portrait);
    const init = new Text({ text: enemy.name.slice(0, 1), style: { fontFamily: FONT_TITLE, fontSize: 46, fill: enemy.color }, resolution: TEXT_RES });
    init.anchor.set(0.5);
    init.position.set(62, 74);
    ep.addChild(init);
    const tier = enemy.tier === 'boss' ? 'BOSS' : enemy.tier === 'elite' ? 'ELITE' : 'DUELIST';
    const tierT = new Text({ text: tier, style: { fontFamily: FONT_NUM, fontSize: 12, fontWeight: '900', fill: enemy.tier === 'normal' ? COLORS.dim : COLORS.gold, letterSpacing: 3 }, resolution: TEXT_RES });
    tierT.position.set(126, 18);
    const nameT = new Text({ text: enemy.name, style: { fontFamily: FONT_TITLE, fontSize: 30, fill: COLORS.white }, resolution: TEXT_RES });
    nameT.position.set(124, 32);
    const titleT = new Text({ text: enemy.title, style: { fontFamily: FONT_BODY, fontSize: 13, fill: COLORS.dim }, resolution: TEXT_RES });
    titleT.position.set(126, 70);
    if (titleT.width > 220) titleT.scale.x = 220 / titleT.width;
    ep.addChild(tierT, nameT, titleT);
    this.enemyLpText = numText('0', 40, COLORS.white);
    this.enemyLpText.position.set(124, 96);
    const lpL = new Text({ text: 'LP', style: { fontFamily: FONT_NUM, fontSize: 16, fontWeight: '900', fill: COLORS.magenta }, resolution: TEXT_RES });
    lpL.position.set(96, 112);
    ep.addChild(lpL, this.enemyLpText, this.enemyLpBar);
    this.enemyLpBar.position.set(20, 152);
    this.enemyStatusText = new Text({ text: '', style: { fontFamily: FONT_BODY, fontSize: 14, fontWeight: '700', fill: 0xff8a8a }, resolution: TEXT_RES });
    this.enemyStatusText.position.set(20, 176);
    ep.addChild(this.enemyStatusText);
    ep.eventMode = 'static';
    ep.hitArea = new Rectangle(0, 0, ENEMY_PANEL.w, ENEMY_PANEL.h);
    this.uiLayer.addChild(ep);

    // 인텐트 박스
    this.intentBox.position.set(ENEMY_PANEL.x, ENEMY_PANEL.y + ENEMY_PANEL.h + 12);
    this.uiLayer.addChild(this.intentBox);

    // 체인 박스
    this.chainBox.position.set(ENEMY_PANEL.x, 520);
    this.uiLayer.addChild(this.chainBox);

    // 플레이어 패널
    const pp = new Container();
    pp.position.set(PLAYER_PANEL.x, PLAYER_PANEL.y);
    pp.addChild(holoPanel(PLAYER_PANEL.w, PLAYER_PANEL.h, COLORS.cyan));
    const pport = new Graphics();
    pport.circle(62, 70, 46).fill({ color: 0x05060f }).stroke({ width: 3, color: COLORS.cyan });
    pport.circle(62, 70, 54).stroke({ width: 1, color: COLORS.cyan, alpha: 0.5 });
    pport.rect(44, 46, 36, 50).fill({ color: 0xffffff, alpha: 0.9 });
    pport.rect(48, 50, 28, 42).stroke({ width: 1.5, color: COLORS.cyan });
    pp.addChild(pport);
    const pname = new Text({ text: st.player.name, style: { fontFamily: FONT_TITLE, fontSize: 30, fill: COLORS.white }, resolution: TEXT_RES });
    pname.position.set(124, 22);
    const ptitle = new Text({ text: '백지의 각인사', style: { fontFamily: FONT_BODY, fontSize: 13, fill: COLORS.dim }, resolution: TEXT_RES });
    ptitle.position.set(126, 60);
    pp.addChild(pname, ptitle);
    this.playerLpText = numText('0', 40, COLORS.white);
    this.playerLpText.position.set(124, 84);
    const plpL = new Text({ text: 'LP', style: { fontFamily: FONT_NUM, fontSize: 16, fontWeight: '900', fill: COLORS.cyan }, resolution: TEXT_RES });
    plpL.position.set(96, 100);
    pp.addChild(plpL, this.playerLpText, this.playerLpBar);
    this.playerLpBar.position.set(20, 142);
    this.playerStatusText = new Text({ text: '', style: { fontFamily: FONT_BODY, fontSize: 14, fontWeight: '700', fill: 0xff8a8a }, resolution: TEXT_RES });
    this.playerStatusText.position.set(20, 166);
    pp.addChild(this.playerStatusText);
    this.uiLayer.addChild(pp);

    // 에너지 오브
    const eo = new Container();
    eo.position.set(ENERGY_POS.x, ENERGY_POS.y);
    eo.addChild(this.energyOrb);
    this.energyText = numText('3/3', 30, COLORS.white);
    this.energyText.anchor.set(0.5);
    eo.addChild(this.energyText);
    const el = new Text({ text: 'ENERGY', style: { fontFamily: FONT_NUM, fontSize: 11, fontWeight: '700', fill: COLORS.cyan, letterSpacing: 2 }, resolution: TEXT_RES });
    el.anchor.set(0.5);
    el.position.set(0, 66);
    eo.addChild(el);
    this.uiLayer.addChild(eo);
    this.drawEnergyOrb();

    // 턴 종료 버튼
    this.endTurnBtn = new HoloButton('턴 종료', 230, 74, COLORS.gold, () => this.tryEndTurn(), 30);
    this.endTurnBtn.position.set(1740, 948);
    this.uiLayer.addChild(this.endTurnBtn);
    const keyHint = new Text({ text: '[E]', style: { fontFamily: FONT_NUM, fontSize: 12, fill: COLORS.dim }, resolution: TEXT_RES });
    keyHint.anchor.set(0.5);
    keyHint.position.set(1740, 998);
    this.uiLayer.addChild(keyHint);

    // 턴/힌트 표시
    this.turnText = new Text({ text: '', style: { fontFamily: FONT_NUM, fontSize: 16, fontWeight: '700', fill: COLORS.cyan, letterSpacing: 3 }, resolution: TEXT_RES });
    this.turnText.anchor.set(0, 1);
    this.turnText.position.set(410, 444);
    this.uiLayer.addChild(this.turnText);
    this.hintText = new Text({ text: '', style: { fontFamily: FONT_BODY, fontSize: 22, fontWeight: '700', fill: COLORS.gold, stroke: { color: 0x000000, width: 5 } }, resolution: TEXT_RES });
    this.hintText.anchor.set(0.5);
    this.hintText.position.set(960, 700);
    this.uiLayer.addChild(this.hintText);

    // 설정 (톱니) — Esc 로도 연다
    const gear = gearButton(() => this.settingsPanel.open());
    gear.position.set(W - 50, 46);
    this.uiLayer.addChild(gear);

    this.inspect.position.set(1588, 112);
    this.fxLayer.addChild(this.dangerG);
  }

  private drawEnergyOrb(): void {
    const g = this.energyOrb;
    g.clear();
    const e = this.battle.state.player.energy;
    const has = e > 0;
    g.circle(0, 0, 58).fill({ color: COLORS.cyan, alpha: has ? 0.08 : 0.02 });
    g.circle(0, 0, 50).fill({ color: 0x041220 }).stroke({ width: 3, color: has ? COLORS.cyan : 0x335566 });
    g.circle(0, 0, 42).stroke({ width: 1, color: COLORS.cyan, alpha: 0.4 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.arrowPhase * 0.3;
      g.circle(Math.cos(a) * 46, Math.sin(a) * 46, 1.6).fill({ color: COLORS.cyan, alpha: has ? 0.8 : 0.2 });
    }
    this.energyText.text = `${e}/${this.battle.state.player.energyPerTurn}`;
    this.energyText.style.fill = has ? COLORS.white : 0x66788a;
  }

  private updateLp(animate: boolean): void {
    const st = this.battle.state;
    for (const side of ['player', 'enemy'] as const) {
      const d = duelist(st, side);
      const text = side === 'player' ? this.playerLpText : this.enemyLpText;
      const bar = side === 'player' ? this.playerLpBar : this.enemyLpBar;
      const target = d.lp;
      const draw = () => {
        const v = Math.round(this.lpDisplay[side]);
        text.text = String(v);
        const ratio = Math.max(0, Math.min(1, v / Math.max(1, d.maxLp)));
        bar.clear();
        bar.roundRect(0, 0, 320, 12, 6).fill({ color: 0x000000, alpha: 0.6 }).stroke({ width: 1, color: 0x334477 });
        const col = ratio > 0.5 ? (side === 'player' ? COLORS.cyan : COLORS.magenta) : ratio > 0.25 ? COLORS.gold : COLORS.red;
        if (ratio > 0) bar.roundRect(1, 1, 318 * ratio, 10, 5).fill({ color: col });
        text.style.fill = ratio <= 0.25 ? COLORS.red : COLORS.white;
      };
      if (animate && this.lpDisplay[side] !== target) {
        gsap.to(this.lpDisplay, {
          [side]: target,
          duration: 0.7,
          ease: 'power1.out',
          onUpdate: () => {
            draw();
            sound.play('lpTick', { throttleMs: 45, volume: 0.5 });
          },
        });
      } else {
        this.lpDisplay[side] = target;
        draw();
      }
      const statusTxt = side === 'player' ? this.playerStatusText : this.enemyStatusText;
      const parts: string[] = [];
      if ((d.statuses.vulnerable ?? 0) > 0) parts.push(`취약 ${d.statuses.vulnerable}`);
      if (side === 'player' && d.drawPenalty > 0) parts.push(`다음 드로우 -${d.drawPenalty}`);
      statusTxt.text = parts.join('  ·  ');
    }
  }

  // ───────────────────────── 인텐트 / 체인 표시 ─────────────────────────

  private intentIcon(icon: IntentIcon): Graphics {
    const g = new Graphics();
    const col: Record<IntentIcon, number> = {
      summon: COLORS.gold,
      trap: COLORS.trap,
      attack: COLORS.red,
      buff: COLORS.green,
      debuff: 0xb388ff,
      destroy: COLORS.red,
      heal: COLORS.green,
      field: COLORS.cyan,
      unknown: COLORS.dim,
    };
    const c = col[icon];
    g.circle(0, 0, 17).fill({ color: 0x05060f }).stroke({ width: 2, color: c });
    switch (icon) {
      case 'summon':
        g.poly([0, -10, 3, -3, 10, -3, 4, 2, 6, 10, 0, 5, -6, 10, -4, 2, -10, -3, -3, -3]).fill({ color: c });
        break;
      case 'trap':
        g.roundRect(-7, -9, 14, 18, 2).fill({ color: c });
        g.rect(-3, -5, 6, 10).fill({ color: 0x05060f });
        break;
      case 'attack':
        g.poly([-8, 8, 6, -6, 9, -9, 8, -4, -6, 10]).fill({ color: c });
        g.rect(-10, 4, 8, 3).fill({ color: c });
        break;
      case 'buff':
        g.poly([0, -10, 9, 2, 3, 2, 3, 10, -3, 10, -3, 2, -9, 2]).fill({ color: c });
        break;
      case 'debuff':
        g.poly([0, 10, 9, -2, 3, -2, 3, -10, -3, -10, -3, -2, -9, -2]).fill({ color: c });
        break;
      case 'destroy':
        g.moveTo(-8, -8).lineTo(8, 8).moveTo(8, -8).lineTo(-8, 8).stroke({ width: 4, color: c });
        break;
      case 'heal':
        g.rect(-3, -9, 6, 18).fill({ color: c });
        g.rect(-9, -3, 18, 6).fill({ color: c });
        break;
      case 'field':
        g.poly([-10, 6, 0, -8, 10, 6]).stroke({ width: 3, color: c });
        break;
      case 'unknown':
        break;
    }
    return g;
  }

  private intentKey = '';
  private refreshIntent(): void {
    const st = this.battle.state;
    const plan = st.intent;
    const key = st.winner || !plan ? 'none' : `${plan.moveId}|${st.turn}|${enemyAttackPreview(st).length}`;
    if (key === this.intentKey) return;
    this.intentKey = key;
    this.intentBox.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!plan || st.winner) return;
    const rows = plan.steps;
    const atkPreview = enemyAttackPreview(st);
    const h = 52 + Math.max(1, rows.length) * 40 + (atkPreview.length ? 26 : 0);
    this.intentBox.addChild(holoPanel(ENEMY_PANEL.w, h, COLORS.red, 0.78));
    const head = new Text({ text: `다음 행동 · ${plan.label}`, style: { fontFamily: FONT_BODY, fontSize: 16, fontWeight: '900', fill: 0xffb0b0 }, resolution: TEXT_RES });
    head.position.set(16, 12);
    this.intentBox.addChild(head);
    if (rows.length === 0) {
      const t = new Text({ text: '아무것도 하지 않는다', style: { fontFamily: FONT_BODY, fontSize: 15, fill: COLORS.dim }, resolution: TEXT_RES });
      t.position.set(56, 52);
      this.intentBox.addChild(t);
    }
    rows.forEach((s, i) => {
      const row = new Container();
      row.position.set(14, 44 + i * 40);
      const icon = this.intentIcon(s.icon);
      icon.position.set(20, 18);
      const label = new Text({ text: s.label, style: { fontFamily: FONT_BODY, fontSize: 15, fontWeight: '700', fill: COLORS.white }, resolution: TEXT_RES });
      label.position.set(46, 8);
      if (label.width > 210) label.scale.x = 210 / label.width;
      row.addChild(icon, label);
      if (s.value !== undefined) {
        const v = numText(s.kind === 'summon' ? `ATK ${s.value}` : s.value > 0 ? String(s.value) : String(s.value), 15, s.icon === 'buff' || s.icon === 'heal' ? COLORS.green : COLORS.red);
        v.anchor.set(1, 0);
        v.position.set(ENEMY_PANEL.w - 30, 10);
        row.addChild(v);
      }
      row.eventMode = 'static';
      row.hitArea = new Rectangle(0, 0, ENEMY_PANEL.w - 28, 38);
      row.on('pointerover', () => {
        if (s.kind === 'set') this.showTooltip('뒷면으로 카드를 1장 세팅한다. 어떤 카드인지는 알 수 없다. 함정일 가능성이 높다.', row);
        else this.showInspect(getCardDef(s.cardId));
      });
      row.on('pointerout', () => {
        this.hideTooltip();
        this.showInspect(null);
      });
      this.intentBox.addChild(row);
    });
    if (atkPreview.length) {
      const t = new Text({
        text: `⚔ 몬스터 공격 예정 ${atkPreview.length}체 (붉은 화살표)`,
        style: { fontFamily: FONT_BODY, fontSize: 13, fontWeight: '700', fill: 0xff8a8a },
        resolution: TEXT_RES,
      });
      t.position.set(16, h - 30);
      this.intentBox.addChild(t);
    }
  }

  private tooltip: Container | null = null;
  private showTooltip(text: string, anchor: Container): void {
    this.hideTooltip();
    const c = new Container();
    const t = new Text({ text, style: { fontFamily: FONT_BODY, fontSize: 15, lineHeight: 21, fill: COLORS.white, wordWrap: true, breakWords: true, wordWrapWidth: 300 }, resolution: TEXT_RES });
    t.position.set(14, 10);
    c.addChild(holoPanel(t.width + 28, t.height + 20, COLORS.gold, 0.95), t);
    const p = anchor.getGlobalPosition();
    const lp = this.toLocal(p);
    c.position.set(lp.x + ENEMY_PANEL.w, lp.y);
    this.topLayer.addChild(c);
    this.tooltip = c;
  }

  private hideTooltip(): void {
    this.tooltip?.destroy({ children: true });
    this.tooltip = null;
  }

  private refreshChain(): void {
    this.chainBox.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (this.chainEntries.length < 2) return;
    const head = new Text({ text: 'CHAIN', style: { fontFamily: FONT_NUM, fontSize: 22, fontWeight: '900', fill: COLORS.gold, letterSpacing: 6 }, resolution: TEXT_RES });
    head.position.set(10, 0);
    this.chainBox.addChild(head);
    this.chainEntries.forEach((e, i) => {
      const c = new Container();
      c.position.set(i * 10, 36 + (this.chainEntries.length - 1 - i) * 52);
      const col = e.side === 'player' ? COLORS.cyan : COLORS.magenta;
      c.addChild(holoPanel(320, 46, col, e.resolving ? 0.98 : 0.85));
      const n = numText(String(e.index), 26, col);
      n.position.set(14, 6);
      const t = new Text({ text: e.name, style: { fontFamily: FONT_BODY, fontSize: 17, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
      t.position.set(56, 11);
      c.addChild(n, t);
      if (e.resolving) c.alpha = 0.55;
      this.chainBox.addChild(c);
    });
  }

  // ───────────────────────── 배치 계산 ─────────────────────────

  private handLayout(hand: CardInst[]): Map<number, Placement> {
    const out = new Map<number, Placement>();
    const n = hand.length;
    if (n === 0) return out;
    const spacing = Math.min(150, 980 / Math.max(1, n));
    const hoverIdx = hand.findIndex((c) => c.uid === this.hoverHandUid);
    hand.forEach((c, i) => {
      const off = i - (n - 1) / 2;
      let x = 960 + off * spacing;
      let y = HAND_Y + Math.abs(off) * Math.abs(off) * 4;
      let rot = off * 0.045;
      let scale = HAND_SCALE;
      let z = 100 + i;
      if (hoverIdx >= 0 && this.mode.k === 'idle') {
        if (i === hoverIdx) {
          y = HAND_Y - 160;
          rot = 0;
          scale = HAND_HOVER_SCALE;
          z = 300;
        } else {
          x += (i < hoverIdx ? -1 : 1) * 60;
        }
      }
      const sel = this.mode.k === 'selected' && this.mode.uid === c.uid;
      if (sel) {
        y = HAND_Y - 120;
        rot = 0;
        scale = 0.85;
        z = 300;
      }
      out.set(c.uid, { x, y, scale, rotation: rot, z, faceUp: true, mode: 'full' });
    });
    return out;
  }

  private computePlacements(): Map<number, Placement> {
    const st = this.battle.state;
    const out = this.handLayout(st.player.hand);
    for (const side of ['player', 'enemy'] as const) {
      const d = duelist(st, side);
      const monY = side === 'player' ? ROW.playerMon : ROW.enemyMon;
      const stY = side === 'player' ? ROW.playerST : ROW.enemyST;
      d.monsters.forEach((m, i) => {
        if (!m) return;
        out.set(m.card.uid, { x: ZX[i], y: monY, scale: FIELD_SCALE, rotation: m.position === 'def' ? -Math.PI / 2 : 0, z: 20, faceUp: true, mode: 'field' });
      });
      d.spellTraps.forEach((s, i) => {
        if (!s) return;
        const reveal = !s.faceDown || (side === 'enemy' && st.revealEnemySets);
        out.set(s.card.uid, { x: ZX[i], y: stY, scale: ST_SCALE, rotation: 0, z: 10, faceUp: reveal, mode: 'field' });
      });
      if (d.field) {
        const p = PILE[side].field;
        out.set(d.field.card.uid, { x: p.x, y: p.y, scale: ST_SCALE, rotation: 0, z: 10, faceUp: true, mode: 'field' });
      }
    }
    st.resolving.forEach((c, i) => {
      out.set(c.uid, { x: RESOLVE_POS.x + i * 30, y: RESOLVE_POS.y + i * 20, scale: 0.72, rotation: 0, z: 400 + i, faceUp: true, mode: 'full' });
    });
    return out;
  }

  private pilePos(side: Side, zone: string): { x: number; y: number } {
    if (zone === 'deck') return PILE[side].deck;
    if (zone === 'banished') return PILE[side].banished;
    return PILE[side].grave;
  }

  private ensureView(card: CardInst, spawn: { x: number; y: number }, faceUp: boolean): CardView {
    let v = this.views.get(card.uid);
    if (v) return v;
    v = new CardView(card.uid, card.def);
    v.position.set(spawn.x, spawn.y);
    v.scale.set(ST_SCALE);
    v.setFaceUp(faceUp);
    v.eventMode = 'static';
    v.cursor = 'pointer';
    this.bindCardEvents(v);
    this.cardLayer.addChild(v);
    this.views.set(card.uid, v);
    return v;
  }

  /** 상태 → 화면 동기화 */
  reconcile(animate: boolean): void {
    const st = this.battle.state;
    const placements = this.computePlacements();
    const dur = animate ? 0.28 : 0;
    for (const [uid, p] of placements) {
      const loc = locateCard(st, uid);
      if (!loc) continue;
      const spawn = loc.side === 'player' ? PILE.player.deck : { x: ENEMY_LP_TARGET.x + 300, y: ENEMY_LP_TARGET.y };
      const v = this.ensureView(loc.card, spawn, p.faceUp);
      if (v.dragging) continue;
      if (v.mode !== p.mode) v.setMode(p.mode);
      if (v.faceUp !== p.faceUp) this.flip(v, p.faceUp, animate);
      v.zIndex = p.z;
      const t = v.target;
      const changed = t.x !== p.x || t.y !== p.y || t.scale !== p.scale || t.rotation !== p.rotation;
      v.target = { ...p };
      if (changed) {
        gsap.killTweensOf(v);
        gsap.killTweensOf(v.scale);
        if (dur > 0) {
          gsap.to(v, { x: p.x, y: p.y, rotation: p.rotation, duration: dur, ease: 'power3.out' });
          gsap.to(v.scale, { x: p.scale, y: p.scale, duration: dur, ease: 'power3.out' });
        } else {
          v.position.set(p.x, p.y);
          v.rotation = p.rotation;
          v.scale.set(p.scale);
        }
      }
    }
    // 화면에 없어야 할 카드 → 더미로 날려 보내고 제거
    for (const [uid, v] of [...this.views]) {
      if (placements.has(uid) || v.dragging) continue;
      this.views.delete(uid);
      const loc = locateCard(st, uid);
      v.eventMode = 'none';
      const dest = loc ? this.pilePos(loc.side, loc.zone) : { x: v.x, y: v.y - 40 };
      if (dur > 0) {
        gsap.killTweensOf(v);
        gsap.killTweensOf(v.scale);
        gsap.to(v, { x: dest.x, y: dest.y, rotation: 0, duration: 0.35, ease: 'power2.in' });
        gsap.to(v.scale, { x: ST_SCALE * 0.9, y: ST_SCALE * 0.9, duration: 0.35 });
        gsap.to(v, { alpha: loc ? 0.9 : 0, duration: 0.35, onComplete: () => v.destroy({ children: true }) });
      } else v.destroy({ children: true });
    }
    this.refreshFieldInfo();
    this.refreshPiles();
    this.refreshInteractivity();
  }

  private flip(v: CardView, up: boolean, animate: boolean): void {
    if (!animate) {
      v.setFaceUp(up);
      return;
    }
    gsap.to(v.body.scale, {
      x: 0,
      duration: 0.12,
      ease: 'power1.in',
      onComplete: () => {
        v.setFaceUp(up);
        gsap.to(v.body.scale, { x: 1, duration: 0.14, ease: 'power1.out' });
      },
    });
  }

  private refreshFieldInfo(): void {
    const st = this.battle.state;
    for (const side of ['player', 'enemy'] as const) {
      for (const m of monstersOf(st, side)) {
        const v = this.views.get(m.card.uid);
        if (!v) continue;
        v.setStats(effectiveAtk(st, m), effectiveDef(st, m));
        v.setStatuses(m.statuses, (m.statuses.stealth ?? 0) > 0);
      }
    }
    for (const c of st.player.hand) {
      const v = this.views.get(c.uid);
      if (v) v.setCostDisplay(c.def.cost, st.player.energy >= c.def.cost);
    }
    this.drawEnergyOrb();
    this.updateLp(false);
    this.turnText.text = st.winner ? '' : `TURN ${st.turn}  ·  ${st.active === 'player' ? (st.phase === 'main' ? 'MAIN PHASE' : 'BATTLE PHASE') : 'ENEMY TURN'}`;
    // 위기 모드 (LP 1000 이하)
    const crisis = st.player.lp <= 1000 && !st.winner;
    this.crisisG.visible = crisis;
    if (!st.winner) this.setCrisis(crisis);
    this.refreshIntent();
    this.refreshPositionButtons();
  }

  private refreshPiles(): void {
    const st = this.battle.state;
    const set = (key: string, n: number, faceDown: boolean, top?: CardDef) => {
      this.pileLabels[key].text = String(n);
      const lbl = this.pileLabels[key];
      lbl.scale.set(1);
      if (lbl.width > 32) lbl.scale.set(32 / lbl.width);
      const holder = this.pileBacks[key];
      holder.removeChildren().forEach((c) => c.destroy({ children: true }));
      if (n === 0) return;
      const layers = Math.min(4, Math.ceil(n / 4));
      for (let i = 0; i < layers; i++) {
        const v = new CardView(-1, top ?? getCardDef('ins_neon_swordsman'));
        v.setFaceUp(!faceDown && !!top);
        v.setMode('field');
        v.scale.set(ST_SCALE);
        v.position.set(-i * 1.5, -i * 2.5);
        v.eventMode = 'none';
        holder.addChild(v);
      }
    };
    set('pdeck', st.player.deck.length, true);
    set('pgrave', st.player.grave.length, false, st.player.grave[st.player.grave.length - 1]?.def);
    set('pban', st.player.banished.length, false, st.player.banished[st.player.banished.length - 1]?.def);
    set('egrave', st.enemy.grave.length, false, st.enemy.grave[st.enemy.grave.length - 1]?.def);
  }

  private refreshPositionButtons(): void {
    this.posButtons.removeChildren().forEach((c) => c.destroy({ children: true }));
    const st = this.battle.state;
    if (!this.battle.acceptingInput() || this.mode.k !== 'idle') return;
    st.player.monsters.forEach((m, i) => {
      if (!m || !canChangePosition(m)) return;
      const b = new Container();
      const g = new Graphics();
      g.circle(0, 0, 19).fill({ color: 0x06101e }).stroke({ width: 2, color: COLORS.cyan });
      g.arc(0, 0, 9, -2.6, 1.2).stroke({ width: 2.5, color: COLORS.cyan });
      g.poly([7, 5, 12, 0, 3, 0]).fill({ color: COLORS.cyan });
      b.addChild(g);
      b.position.set(ZX[i] + 88, ROW.playerMon + 74);
      b.eventMode = 'static';
      b.cursor = 'pointer';
      b.on('pointerover', () => {
        gsap.to(b.scale, { x: 1.2, y: 1.2, duration: 0.1 });
        this.setHint(m.position === 'atk' ? '수비 표시로 변경' : '공격 표시로 변경');
      });
      b.on('pointerout', () => {
        gsap.to(b.scale, { x: 1, y: 1, duration: 0.1 });
        this.setHint('');
      });
      b.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        sound.play('click');
        this.setHint('');
        this.cb.changePosition(m.card.uid);
      });
      this.posButtons.addChild(b);
    });
  }

  /** 입력 가능 여부에 따른 하이라이트/버튼 상태 */
  refreshInteractivity(): void {
    const b = this.battle;
    const st = b.state;
    const canInput = b.acceptingInput() && !this.busy;
    this.endTurnBtn.setEnabled(canInput && this.mode.k === 'idle');
    for (const c of st.player.hand) {
      const v = this.views.get(c.uid);
      if (!v) continue;
      if (this.mode.k === 'selected' && this.mode.uid === c.uid) v.setHighlight('selected');
      else v.setHighlight(canInput && this.mode.k === 'idle' && b.playRequirement(c.uid).ok ? 'playable' : null);
    }
    for (const side of ['player', 'enemy'] as const) {
      for (const m of monstersOf(st, side)) {
        const v = this.views.get(m.card.uid);
        if (!v) continue;
        let h: CardView['highlight'] = null;
        if (this.mode.k === 'tribute' && side === 'player') h = this.mode.selected.includes(m.card.uid) ? 'selected' : 'target';
        else if (this.mode.k === 'aim') {
          const ref: TargetRef = { kind: 'monster', uid: m.card.uid };
          if (b.isValidChoice(this.mode.uid, ref)) h = this.hoverChoice && this.hoverChoice.kind === 'monster' && this.hoverChoice.uid === m.card.uid ? 'selected' : 'target';
        } else if (this.mode.k === 'attackDrag' && side === 'enemy') {
          if (validAttackTargets(st, 'player').some((t) => t.kind === 'monster' && t.uid === m.card.uid)) h = 'target';
        } else if (side === 'player' && canInput && this.mode.k === 'idle' && canMonsterAttack(st, m)) h = 'playable';
        v.setHighlight(h);
      }
    }
    for (const s of st.player.spellTraps) {
      const v = s && this.views.get(s.card.uid);
      if (v) v.setHighlight(null);
    }
    this.refreshPositionButtons();
  }

  // ───────────────────────── 입력 ─────────────────────────

  private bindCardEvents(v: CardView): void {
    v.on('pointerover', () => this.onCardOver(v));
    v.on('pointerout', () => this.onCardOut(v));
    v.on('pointerdown', (e: FederatedPointerEvent) => this.onCardDown(v, e));
    v.on('rightclick', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (this.mode.k !== 'idle') {
        this.cancelMode();
        return;
      }
      const loc = locateCard(this.battle.state, v.cardUid);
      if (!loc) return;
      if (loc.zone === 'spellTrap' && loc.side === 'enemy' && !v.faceUp) return;
      this.pileViewer.open('카드 상세', [loc.card.def], '');
    });
  }

  private zoneOf(uid: number): ReturnType<typeof locateCard> {
    return locateCard(this.battle.state, uid);
  }

  private onCardOver(v: CardView): void {
    const loc = this.zoneOf(v.cardUid);
    if (!loc) return;
    if (loc.zone === 'hand' && this.mode.k === 'idle') {
      this.hoverHandUid = v.cardUid;
      sound.play('hover', { volume: 0.5 });
      this.reconcile(true);
    }
    if (loc.zone === 'spellTrap' && !v.faceUp) {
      if (loc.side === 'player') this.showInspect(loc.card.def, '세팅됨');
      return;
    }
    if (loc.zone !== 'hand') this.showInspect(loc.card.def);
    else this.showInspect(loc.card.def);
    if (this.mode.k === 'aim' || this.mode.k === 'attackDrag') this.onPointerMoveAt(this.pointer.x, this.pointer.y);
  }

  private onCardOut(v: CardView): void {
    if (this.hoverHandUid === v.cardUid) {
      this.hoverHandUid = null;
      this.reconcile(true);
    }
    this.showInspect(null);
  }

  private showInspect(def: CardDef | null, label?: string): void {
    if (this.mode.k === 'dragCard') def = null;
    this.inspect.show(def, label);
  }

  private onCardDown(v: CardView, e: FederatedPointerEvent): void {
    if (e.button !== 0) return;
    const loc = this.zoneOf(v.cardUid);
    if (!loc) return;
    const p = this.toLocal(e.global);
    if (this.mode.k === 'tribute') {
      if (loc.zone === 'monster' && loc.side === 'player') this.toggleTribute(v.cardUid);
      return;
    }
    if (this.mode.k === 'aim' || this.mode.k === 'selected') {
      // 선택 상태에서 다른 패를 누르면 그 카드로 전환
      if (loc.zone === 'hand' && this.mode.uid !== v.cardUid) {
        this.cancelMode();
      } else return;
    }
    if (!this.battle.acceptingInput() || this.busy) return;
    if (loc.zone === 'hand') {
      this.mode = { k: 'dragCard', uid: v.cardUid, offX: v.x - p.x, offY: v.y - p.y, startX: p.x, startY: p.y, moved: false };
      this.hoverHandUid = null;
      v.dragging = true;
      gsap.killTweensOf(v);
      gsap.killTweensOf(v.scale);
      this.dragLayer.addChild(v);
      gsap.to(v.scale, { x: 0.8, y: 0.8, duration: 0.12 });
      gsap.to(v, { rotation: 0, duration: 0.12 });
      this.showInspect(null);
      return;
    }
    if (loc.zone === 'monster' && loc.side === 'player') {
      this.mode = { k: 'attackDrag', uid: v.cardUid, startX: p.x, startY: p.y, moved: false };
    }
  }

  private onPointerMove(e: FederatedPointerEvent): void {
    const p = this.toLocal(e.global);
    this.onPointerMoveAt(p.x, p.y);
  }

  private onPointerMoveAt(x: number, y: number): void {
    this.pointer = { x, y };
    const m = this.mode;
    if (m.k === 'dragCard') {
      const v = this.views.get(m.uid);
      if (!v) return;
      if (!m.moved && Math.hypot(x - m.startX, y - m.startY) > 8) m.moved = true;
      const req = this.battle.playRequirement(m.uid);
      // 대상 지정 카드: 일정 높이를 넘으면 조준 모드
      if (req.ok && req.choice && y < PLAY_LINE_Y) {
        this.enterAim(m.uid, false);
        return;
      }
      v.x += (x + m.offX - v.x) * 0.6;
      v.y += (y + m.offY - v.y) * 0.6;
      v.rotation = Math.max(-0.25, Math.min(0.25, (x + m.offX - v.x) * 0.004));
      this.updateDragPreview(m.uid, y < PLAY_LINE_Y);
      this.setHint(y < PLAY_LINE_Y ? (req.ok ? this.dropHint(m.uid) : (req.reason ?? '')) : '');
    } else if (m.k === 'aim') {
      this.hoverChoice = this.choiceAt(x, y, m.uid);
      this.updateAimPreview(m.uid);
      this.refreshInteractivity();
    } else if (m.k === 'attackDrag') {
      if (!m.moved && Math.hypot(x - m.startX, y - m.startY) > 10) m.moved = true;
      if (m.moved) {
        this.hoverAttackTarget = this.attackTargetAt(x, y);
        this.updateAttackPreview(m.uid);
        this.refreshInteractivity();
      }
    }
  }

  private dropHint(uid: number): string {
    const c = this.battle.state.player.hand.find((x) => x.uid === uid);
    if (!c) return '';
    if (c.def.kind === 'monster') {
      const need = this.battle.playRequirement(uid).tributes;
      return need > 0 ? `놓으면 제물 ${need}체를 선택합니다` : '놓아서 소환';
    }
    if (c.def.kind === 'trap') return '놓아서 세팅';
    return '놓아서 발동';
  }

  private onPointerUp(e: FederatedPointerEvent): void {
    const p = this.toLocal(e.global);
    const m = this.mode;
    if (m.k === 'dragCard') {
      const v = this.views.get(m.uid);
      this.clearPreview();
      this.setHint('');
      const req = this.battle.playRequirement(m.uid);
      const endDrag = () => {
        if (v) {
          v.dragging = false;
          this.cardLayer.addChild(v);
        }
        this.mode = { k: 'idle' };
      };
      if (!m.moved) {
        // 클릭: 선택 상태로 (키보드와 동일)
        endDrag();
        this.selectHandCard(m.uid);
        return;
      }
      if (p.y < PLAY_LINE_Y) {
        if (!req.ok) {
          endDrag();
          this.reject(req.reason ?? '사용할 수 없습니다.', m.uid);
          this.reconcile(true);
          return;
        }
        if (req.tributes > 0) {
          endDrag();
          this.enterTribute(m.uid, req.tributes);
          return;
        }
        const zone = this.nearestZone(p.x, p.y);
        endDrag();
        if (!this.cb.play({ uid: m.uid, zone })) this.reconcile(true);
        return;
      }
      endDrag();
      this.reconcile(true);
    } else if (m.k === 'aim') {
      if (m.fromKeyboard && !this.hoverChoice) return;
      const target = this.hoverChoice;
      this.mode = { k: 'idle' };
      this.clearPreview();
      this.arrowLayer.clear();
      this.setHint('');
      const v = this.views.get(m.uid);
      if (v) {
        v.dragging = false;
        this.cardLayer.addChild(v);
      }
      if (target && this.battle.isValidChoice(m.uid, target)) {
        if (!this.cb.play({ uid: m.uid, target })) this.reconcile(true);
      } else {
        if (target) this.reject('그 대상은 선택할 수 없습니다.', m.uid);
        this.reconcile(true);
      }
      this.hoverChoice = null;
    } else if (m.k === 'attackDrag') {
      this.mode = { k: 'idle' };
      this.clearPreview();
      if (m.moved) {
        const t = this.attackTargetAt(p.x, p.y);
        const ok = this.cb.setAttackTarget(m.uid, t);
        if (ok) sound.play(t ? 'position' : 'click');
      }
      this.hoverAttackTarget = null;
      this.refreshInteractivity();
    }
  }

  private nearestZone(x: number, _y: number): number | undefined {
    const free = this.battle.state.player.monsters.map((mm, i) => (mm ? -1 : i)).filter((i) => i >= 0);
    if (free.length === 0) return undefined;
    let best = free[0];
    for (const i of free) if (Math.abs(ZX[i] - x) < Math.abs(ZX[best] - x)) best = i;
    return best;
  }

  private selectHandCard(uid: number): void {
    const req = this.battle.playRequirement(uid);
    if (!req.ok) {
      this.reject(req.reason ?? '사용할 수 없습니다.', uid);
      return;
    }
    if (req.tributes > 0) {
      this.enterTribute(uid, req.tributes);
      return;
    }
    if (req.choice) {
      this.enterAim(uid, true);
      return;
    }
    this.mode = { k: 'selected', uid };
    this.setHint('다시 클릭하거나 Enter / 같은 숫자키로 사용 · 우클릭/ESC 취소');
    this.updateDragPreview(uid, true);
    this.reconcile(true);
  }

  private confirmSelected(): void {
    if (this.mode.k !== 'selected') return;
    const uid = this.mode.uid;
    this.mode = { k: 'idle' };
    this.clearPreview();
    this.setHint('');
    if (!this.cb.play({ uid })) this.reconcile(true);
  }

  private enterAim(uid: number, fromKeyboard: boolean): void {
    const v = this.views.get(uid);
    this.mode = { k: 'aim', uid, fromKeyboard };
    this.hoverChoice = null;
    if (v) {
      v.dragging = true;
      this.dragLayer.addChild(v);
      gsap.killTweensOf(v);
      gsap.killTweensOf(v.scale);
      gsap.to(v, { x: CAST_POS.x, y: CAST_POS.y, rotation: 0, duration: 0.18, ease: 'power2.out' });
      gsap.to(v.scale, { x: 0.78, y: 0.78, duration: 0.18 });
    }
    this.setHint('대상을 선택하세요 · 우클릭/ESC 취소');
    this.refreshInteractivity();
  }

  private enterTribute(uid: number, need: number): void {
    this.mode = { k: 'tribute', uid, need, selected: [] };
    const v = this.views.get(uid);
    if (v) {
      v.dragging = true;
      this.dragLayer.addChild(v);
      gsap.to(v, { x: CAST_POS.x, y: CAST_POS.y, rotation: 0, duration: 0.18 });
      gsap.to(v.scale, { x: 0.78, y: 0.78, duration: 0.18 });
    }
    this.setHint(`제물로 바칠 몬스터를 ${need}체 선택하세요 (0/${need}) · 우클릭/ESC 취소`);
    this.refreshInteractivity();
  }

  private toggleTribute(uid: number): void {
    if (this.mode.k !== 'tribute') return;
    const m = this.mode;
    const i = m.selected.indexOf(uid);
    if (i >= 0) m.selected.splice(i, 1);
    else m.selected.push(uid);
    sound.play('click');
    this.setHint(`제물로 바칠 몬스터를 ${m.need}체 선택하세요 (${m.selected.length}/${m.need}) · 우클릭/ESC 취소`);
    if (m.selected.length >= m.need) {
      const cardUid = m.uid;
      const tributes = [...m.selected];
      const v = this.views.get(cardUid);
      if (v) {
        v.dragging = false;
        this.cardLayer.addChild(v);
      }
      this.mode = { k: 'idle' };
      this.setHint('');
      const zone = findMonster(this.battle.state, tributes[0])?.zone;
      if (!this.cb.play({ uid: cardUid, tributes, zone })) this.reconcile(true);
      return;
    }
    this.refreshInteractivity();
  }

  cancelMode(): void {
    const m = this.mode;
    if (m.k === 'idle') {
      if (this.pileViewer.visible) this.pileViewer.close();
      return;
    }
    if (m.k === 'dragCard' || m.k === 'aim' || m.k === 'tribute' || m.k === 'selected') {
      const v = this.views.get(m.uid);
      if (v) {
        v.dragging = false;
        this.cardLayer.addChild(v);
      }
    }
    this.mode = { k: 'idle' };
    this.hoverChoice = null;
    this.hoverAttackTarget = null;
    this.arrowLayer.clear();
    this.clearPreview();
    this.setHint('');
    this.reconcile(true);
  }

  private reject(reason: string, uid?: number): void {
    sound.play('error');
    this.toast(reason, 'warn');
    if (uid !== undefined) {
      const v = this.views.get(uid);
      if (v) gsap.fromTo(v, { x: v.x - 10 }, { x: v.x, duration: 0.3, ease: 'elastic.out(1, 0.3)' });
    }
  }

  private tryEndTurn(): void {
    if (this.mode.k !== 'idle') this.cancelMode();
    if (!this.battle.acceptingInput() || this.busy) return;
    this.cb.endTurn();
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement | null)?.tagName === 'INPUT' || (e.target as HTMLElement | null)?.tagName === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.pileViewer.visible) this.pileViewer.close();
      else if (this.mode.k === 'idle' && !this.gameOverShown) this.settingsPanel.open();
      else this.cancelMode();
      return;
    }
    if (this.pileViewer.visible) return;
    const st = this.battle.state;
    if (k === 'e') {
      this.tryEndTurn();
      return;
    }
    if (k === 'd') {
      this.pileViewer.open('덱', [...st.player.deck.map((c) => c.def)].sort((a, b) => a.kind.localeCompare(b.kind) || a.cost - b.cost), '순서는 공개되지 않습니다');
      return;
    }
    if (k === 'g') {
      this.pileViewer.open('묘지', [...st.player.grave.map((c) => c.def)].reverse(), '위쪽이 최근');
      return;
    }
    if (k === 'x') {
      this.pileViewer.open('제외 존', [...st.player.banished.map((c) => c.def)].reverse(), '');
      return;
    }
    if (k === 'enter') {
      this.confirmSelected();
      return;
    }
    if (/^[0-9]$/.test(k)) {
      const idx = k === '0' ? 9 : Number(k) - 1;
      const card = st.player.hand[idx];
      if (!card || !this.battle.acceptingInput() || this.busy) return;
      if (this.mode.k === 'selected' && this.mode.uid === card.uid) {
        this.confirmSelected();
        return;
      }
      if (this.mode.k !== 'idle') this.cancelMode();
      this.selectHandCard(card.uid);
    }
  }

  // ───────────────────────── 대상 판정 / 미리보기 ─────────────────────────

  private monsterAt(x: number, y: number, side: Side): number | null {
    const st = this.battle.state;
    const rowY = side === 'player' ? ROW.playerMon : ROW.enemyMon;
    const d = duelist(st, side);
    for (let i = 0; i < 3; i++) {
      const m = d.monsters[i];
      if (!m) continue;
      const hw = m.position === 'def' ? (CARD_H * FIELD_SCALE) / 2 : (CARD_W * FIELD_SCALE) / 2;
      const hh = m.position === 'def' ? (CARD_W * FIELD_SCALE) / 2 : (CARD_H * FIELD_SCALE) / 2;
      if (Math.abs(x - ZX[i]) <= hw + 10 && Math.abs(y - rowY) <= hh + 10) return m.card.uid;
    }
    return null;
  }

  private overPanel(x: number, y: number, panel: { x: number; y: number; w: number; h: number }): boolean {
    return x >= panel.x && x <= panel.x + panel.w && y >= panel.y && y <= panel.y + panel.h;
  }

  private attackTargetAt(x: number, y: number): AttackTarget | null {
    const uid = this.monsterAt(x, y, 'enemy');
    if (uid !== null) return { kind: 'monster', uid };
    if (this.overPanel(x, y, ENEMY_PANEL) || (y < ROW.enemyMon - 120 && x > 600 && x < 1320)) return { kind: 'direct' };
    return null;
  }

  private choiceAt(x: number, y: number, uid: number): TargetRef | null {
    const em = this.monsterAt(x, y, 'enemy');
    if (em !== null) return { kind: 'monster', uid: em };
    const pm = this.monsterAt(x, y, 'player');
    if (pm !== null) return { kind: 'monster', uid: pm };
    if (this.overPanel(x, y, ENEMY_PANEL)) {
      const ref: TargetRef = { kind: 'duelist', side: 'enemy' };
      if (this.battle.isValidChoice(uid, ref)) return ref;
    }
    return null;
  }

  private clearPreview(): void {
    this.previewLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  private previewLabel(x: number, y: number, text: string, color: number): void {
    const c = new Container();
    const t = new Text({ text, style: { fontFamily: FONT_NUM, fontSize: 24, fontWeight: '900', fill: color, stroke: { color: 0x000000, width: 5 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    const bg = new Graphics().roundRect(-t.width / 2 - 10, -20, t.width + 20, 40, 10).fill({ color: 0x000000, alpha: 0.7 }).stroke({ width: 2, color });
    c.addChild(bg, t);
    c.position.set(x, y);
    this.previewLayer.addChild(c);
  }

  private refPos(ref: TargetRef): { x: number; y: number } | null {
    if (ref.kind === 'duelist') return ref.side === 'enemy' ? ENEMY_LP_TARGET : PLAYER_LP_TARGET;
    if (ref.kind === 'monster') {
      const loc = findMonster(this.battle.state, ref.uid);
      if (!loc) return null;
      return { x: ZX[loc.zone], y: loc.side === 'player' ? ROW.playerMon : ROW.enemyMon };
    }
    return null;
  }

  /** 카드의 onPlay/onSummon 피해·파괴 효과 예상치 표시 */
  private showEffectPreview(card: CardInst, chosen: TargetRef | null): void {
    const st = this.battle.state;
    const block = card.def.effects.find((b) => b.trigger.id === 'onPlay' || b.trigger.id === 'onSummon');
    if (!block) return;
    const ctx = { side: 'player' as const, sourceUid: card.uid, source: card, chosen: chosen ?? undefined, playedBefore: st.player.cardsPlayedThisTurn };
    const reps = card.def.keywords?.some((k) => k.id === 'chain') && st.player.cardsPlayedThisTurn > 0 ? 2 : 1;
    const totals = new Map<string, { ref: TargetRef; dmg: number; destroy: boolean }>();
    for (const e of block.effects) {
      if (e.id !== 'damage' && e.id !== 'destroy') continue;
      const tspec = e.target ?? (e.id === 'damage' ? { id: 'opp' as const } : undefined);
      if (!tspec) continue;
      const info = TARGETS[tspec.id];
      if (info.random) continue;
      if (info.choice && !chosen) continue;
      const refs = info.resolve(st, ctx, tspec, null);
      for (const r of refs) {
        const key = JSON.stringify(r);
        const cur = totals.get(key) ?? { ref: r, dmg: 0, destroy: false };
        if (e.id === 'damage') cur.dmg += evalValue(st, ctx, e.value) * reps;
        else cur.destroy = true;
        totals.set(key, cur);
      }
    }
    for (const { ref, dmg, destroy } of totals.values()) {
      const pos = this.refPos(ref);
      if (!pos) continue;
      if (ref.kind === 'monster') {
        const loc = findMonster(st, ref.uid)!;
        const kills = destroy || dmg >= effectiveDef(st, loc.mon);
        this.previewLabel(pos.x, pos.y - 70, kills ? (dmg ? `-${dmg} 파괴` : '파괴') : `DEF -${dmg}`, kills ? COLORS.red : COLORS.gold);
      } else if (ref.kind === 'duelist') {
        const mul = (duelist(st, ref.side).statuses.vulnerable ?? 0) > 0 ? 1.5 : 1;
        this.previewLabel(pos.x + 120, pos.y, `LP -${Math.round((dmg * mul) / 100) * 100}`, COLORS.red);
      }
    }
  }

  private updateDragPreview(uid: number, active: boolean): void {
    this.clearPreview();
    if (!active) return;
    const card = this.battle.state.player.hand.find((c) => c.uid === uid);
    if (card) this.showEffectPreview(card, null);
  }

  private updateAimPreview(uid: number): void {
    this.clearPreview();
    const card = this.battle.state.player.hand.find((c) => c.uid === uid);
    if (!card) return;
    if (this.hoverChoice && this.battle.isValidChoice(uid, this.hoverChoice)) this.showEffectPreview(card, this.hoverChoice);
  }

  private updateAttackPreview(uid: number): void {
    this.clearPreview();
    const t = this.hoverAttackTarget;
    const st = this.battle.state;
    const loc = findMonster(st, uid);
    if (!t || !loc) {
      if (loc) this.setHint('빈 곳에 놓으면 공격하지 않습니다');
      return;
    }
    const valid = validAttackTargets(st, 'player').some((v) => v.kind === t.kind && (v.kind === 'direct' || (t.kind === 'monster' && v.uid === t.uid)));
    if (!valid) {
      this.setHint(t.kind === 'direct' ? '상대 필드에 몬스터가 있어 직접 공격할 수 없습니다' : '그 몬스터는 공격할 수 없습니다 (수호/은신)');
      return;
    }
    this.setHint('');
    const def = t.kind === 'monster' ? findMonster(st, t.uid)?.mon ?? null : null;
    const pr = predictBattle(st, loc.mon, def, 'player');
    const pos = t.kind === 'direct' ? ENEMY_LP_TARGET : this.refPos({ kind: 'monster', uid: t.uid })!;
    const lines: string[] = [];
    if (pr.defenderDies) lines.push('파괴!');
    if (pr.attackerDies) lines.push('내 몬스터 파괴');
    if (pr.damageToDefenderLp) lines.push(`상대 LP -${pr.damageToDefenderLp}`);
    if (pr.damageToAttackerLp) lines.push(`내 LP -${pr.damageToAttackerLp}`);
    if (lines.length === 0) lines.push('변화 없음');
    const good = pr.defenderDies || pr.damageToDefenderLp > 0;
    this.previewLabel(pos.x + (t.kind === 'direct' ? 140 : 0), pos.y - (t.kind === 'direct' ? 0 : 74), lines.join(' / '), good && !pr.attackerDies ? COLORS.green : COLORS.red);
  }

  private setHint(t: string): void {
    this.hintText.text = t;
  }

  // ───────────────────────── 프레임 갱신 ─────────────────────────

  private onTick(t: Ticker): void {
    const dt = t.deltaTime;
    this.updateTrail(dt);
    this.actBg.update((dt / 60) * fxTimeScale(), (this.pointer.x - W / 2) / (W / 2), (this.pointer.y - H / 2) / (H / 2));
    this.arrowPhase += dt * 0.02;
    for (const v of this.views.values()) v.tick(dt);
    for (const v of this.rewardViews) if (!v.destroyed) v.tick(dt);
    this.drawArrows();
    if (Math.floor(this.arrowPhase * 30) % 2 === 0) this.drawEnergyOrb();
    if (this.crisisG.visible) {
      const a = 0.25 + Math.sin(this.arrowPhase * 4) * 0.12;
      this.crisisG.clear();
      for (let i = 0; i < 6; i++) this.crisisG.rect(i * 10, i * 10, W - i * 20, H - i * 20).stroke({ width: 12, color: COLORS.red, alpha: a * (1 - i / 6) * 0.6 });
    }
  }

  /** 드래그 중인 카드 뒤로 빛의 궤적을 남긴다 */
  private updateTrail(dt: number): void {
    const m = this.mode;
    if (m.k === 'dragCard') {
      const v = this.views.get(m.uid);
      if (v) {
        this.trailColor = frameColor(v.def);
        const last = this.trail[this.trail.length - 1];
        if (!last || Math.hypot(v.x - last.x, v.y - last.y) > 5) this.trail.push({ x: v.x, y: v.y, life: 1 });
      }
    }
    const decay = 0.055 * dt * fxTimeScale();
    for (const p of this.trail) p.life -= decay;
    while (this.trail.length && this.trail[0].life <= 0) this.trail.shift();
    if (this.trail.length > 28) this.trail.splice(0, this.trail.length - 28);
    const g = this.trailG;
    g.clear();
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1];
      const b = this.trail[i];
      const life = Math.max(0, b.life);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 70 * life, color: this.trailColor, alpha: 0.12 * life, cap: 'round' });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 22 * life, color: this.trailColor, alpha: 0.35 * life, cap: 'round' });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5 * life, color: 0xffffff, alpha: 0.7 * life, cap: 'round' });
    }
  }

  /** "드로우!" 순간: 짧은 슬로우모션 + 덱에서 터지는 집중선 */
  private drawMoment(): void {
    if (settings.animSpeed === 0) return;
    void slowMo(0.3, 280, 320);
    const c = new Container();
    c.position.set(PILE.player.deck.x, PILE.player.deck.y - 20);
    const lines = new Graphics();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + Math.random() * 0.1;
      const r0 = 60 + Math.random() * 30;
      const r1 = r0 + 140 + Math.random() * 160;
      lines.moveTo(Math.cos(a) * r0, Math.sin(a) * r0).lineTo(Math.cos(a) * r1, Math.sin(a) * r1).stroke({ width: 3 + Math.random() * 4, color: i % 3 === 0 ? COLORS.white : COLORS.cyan, alpha: 0.8 });
    }
    lines.blendMode = 'add';
    const t = new Text({ text: 'DRAW!', style: { fontFamily: FONT_NUM, fontSize: 64, fontWeight: '900', fill: COLORS.white, letterSpacing: 6, stroke: { color: 0x02040c, width: 8 }, dropShadow: { color: COLORS.cyan, blur: 20, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    t.position.set(-40, -150);
    c.addChild(lines, t);
    this.fxLayer.addChild(c);
    gsap.fromTo(lines.scale, { x: 0.4, y: 0.4 }, { x: 1.3, y: 1.3, duration: 0.5, ease: 'power2.out' });
    gsap.to(lines, { alpha: 0, duration: 0.5, ease: 'power1.in' });
    gsap.fromTo(t.scale, { x: 2.2, y: 2.2 }, { x: 1, y: 1, duration: 0.22, ease: 'back.out(2)' });
    gsap.to(t, { alpha: 0, y: -190, duration: 0.35, delay: 0.45, onComplete: () => c.destroy({ children: true }) });
  }

  private drawArrows(): void {
    const g = this.arrowLayer;
    g.clear();
    const st = this.battle.state;
    if (st.winner) return;
    const showPlan = st.active === 'player' && st.phase === 'main';
    // 적 공격 예정 (빨강)
    if (showPlan) {
      for (const a of enemyAttackPreview(st)) {
        const from = this.refPos({ kind: 'monster', uid: a.uid });
        const to = a.target.kind === 'direct' ? PLAYER_LP_TARGET : this.refPos({ kind: 'monster', uid: a.target.uid });
        if (from && to) drawArrow(g, from.x - 18, from.y + 60, to.x - 18, to.y - (a.target.kind === 'direct' ? 0 : 60), COLORS.red, -this.arrowPhase, { width: 5, curve: -0.12, alpha: 0.75 });
      }
      // 내 공격 대상 (시안)
      for (const m of monstersOf(st, 'player')) {
        if (!m.attackTarget || (this.mode.k === 'attackDrag' && this.mode.uid === m.card.uid && this.mode.moved)) continue;
        if (!canMonsterAttack(st, m)) continue;
        const from = this.refPos({ kind: 'monster', uid: m.card.uid });
        const to = m.attackTarget.kind === 'direct' ? ENEMY_LP_TARGET : this.refPos({ kind: 'monster', uid: m.attackTarget.uid });
        if (from && to) drawArrow(g, from.x + 18, from.y - 60, to.x + 18, to.y + (m.attackTarget.kind === 'direct' ? 0 : 60), COLORS.cyan, this.arrowPhase, { width: 6, curve: 0.12, alpha: m.targetLocked ? 1 : 0.7 });
      }
    }
    const m = this.mode;
    if (m.k === 'attackDrag' && m.moved) {
      const from = this.refPos({ kind: 'monster', uid: m.uid });
      if (from) drawArrow(g, from.x, from.y - 60, this.pointer.x, this.pointer.y, this.hoverAttackTarget ? COLORS.gold : COLORS.cyan, this.arrowPhase * 2, { width: 9, curve: 0.1 });
    }
    if (m.k === 'aim') {
      drawArrow(g, CAST_POS.x, CAST_POS.y - 120, this.pointer.x, this.pointer.y, this.hoverChoice ? COLORS.gold : COLORS.magenta, this.arrowPhase * 2, { width: 9, curve: 0.15 });
    }
  }

  // ───────────────────────── 연출 (프레젠터) ─────────────────────────

  private wait(sec: number): Promise<void> {
    if (settings.animSpeed === 0) return Promise.resolve();
    return new Promise((r) => gsap.delayedCall(sec, r));
  }

  private shake(intensity: number, dur = 0.3): void {
    if (!settings.screenShake || settings.animSpeed === 0) return;
    const o = { t: 0 };
    gsap.to(o, {
      t: 1,
      duration: dur,
      onUpdate: () => {
        const k = intensity * (1 - o.t);
        this.position.set((Math.random() - 0.5) * k * 2, (Math.random() - 0.5) * k * 2);
      },
      onComplete: () => this.position.set(0, 0),
    });
  }

  private flashScreen(color: number, alpha = 0.5, dur = 0.35): void {
    const g = new Graphics().rect(0, 0, W, H).fill({ color });
    g.alpha = alpha;
    this.fxLayer.addChild(g);
    gsap.to(g, { alpha: 0, duration: dur, onComplete: () => g.destroy() });
  }

  private redEdge(): void {
    const g = this.dangerG;
    g.clear();
    for (let i = 0; i < 8; i++) g.rect(i * 14, i * 14, W - i * 28, H - i * 28).stroke({ width: 16, color: COLORS.red, alpha: 0.5 * (1 - i / 8) });
    g.alpha = 1;
    gsap.to(g, { alpha: 0, duration: 0.7 });
  }

  toast(text: string, tone: 'info' | 'warn' | 'good' | 'bad' = 'info'): void {
    const col = tone === 'warn' ? COLORS.gold : tone === 'good' ? COLORS.green : tone === 'bad' ? COLORS.red : COLORS.cyan;
    const c = new Container();
    const t = new Text({ text, style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '900', fill: COLORS.white }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    const bg = new Graphics()
      .roundRect(-t.width / 2 - 24, -26, t.width + 48, 52, 12)
      .fill({ color: 0x050816, alpha: 0.92 })
      .stroke({ width: 2, color: col });
    c.addChild(bg, t);
    const existing = this.toastLayer.children.length;
    c.position.set(960, 520 - existing * 60);
    c.alpha = 0;
    this.toastLayer.addChild(c);
    gsap.to(c, { alpha: 1, y: c.y - 10, duration: 0.18 });
    gsap.to(c, { alpha: 0, duration: 0.3, delay: 1.6, onComplete: () => c.destroy({ children: true }) });
  }

  private speech(side: Side, text: string): Promise<void> {
    const c = new Container();
    const t = new Text({
      text,
      style: { fontFamily: FONT_BODY, fontSize: 21, fontWeight: '700', lineHeight: 30, fill: COLORS.white, wordWrap: true, breakWords: true, wordWrapWidth: 420 },
      resolution: TEXT_RES,
    });
    t.position.set(20, 14);
    const col = side === 'player' ? COLORS.cyan : this.battle.enemyDef.color;
    const bw = t.width + 40;
    const bh = t.height + 28;
    const bg = new Graphics();
    bg.roundRect(0, 0, bw, bh, 14).fill({ color: 0x060a1c, alpha: 0.95 }).stroke({ width: 2.5, color: col });
    if (side === 'enemy') bg.poly([0, 26, -18, 18, 0, 44]).fill({ color: 0x060a1c }).stroke({ width: 2.5, color: col });
    else bg.poly([0, bh - 44, -18, bh - 18, 0, bh - 26]).fill({ color: 0x060a1c }).stroke({ width: 2.5, color: col });
    c.addChild(bg, t);
    if (side === 'enemy') c.position.set(ENEMY_PANEL.x + ENEMY_PANEL.w + 26, ENEMY_PANEL.y + 10);
    else c.position.set(PLAYER_PANEL.x + PLAYER_PANEL.w + 26, PLAYER_PANEL.y - bh + 60);
    c.alpha = 0;
    c.scale.set(0.8);
    this.topLayer.addChild(c);
    gsap.to(c, { alpha: 1, duration: 0.15 });
    gsap.to(c.scale, { x: 1, y: 1, duration: 0.25, ease: 'back.out(2)' });
    const hold = Math.min(3.5, 1.4 + text.length * 0.045);
    gsap.to(c, { alpha: 0, duration: 0.3, delay: hold, onComplete: () => c.destroy({ children: true }) });
    return this.wait(Math.min(1.1, hold * 0.45));
  }

  private async banner(main: string, sub: string, color: number): Promise<void> {
    const c = new Container();
    const band = new Graphics();
    band.rect(-W, -70, W * 2, 140).fill({ color: 0x02040c, alpha: 0.85 });
    band.rect(-W, -72, W * 2, 3).fill({ color });
    band.rect(-W, 69, W * 2, 3).fill({ color });
    const t = new Text({ text: main, style: { fontFamily: FONT_TITLE, fontSize: 82, fill: COLORS.white, letterSpacing: 8, dropShadow: { color, blur: 18, distance: 0, alpha: 0.9 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    t.y = -10;
    const s = new Text({ text: sub, style: { fontFamily: FONT_NUM, fontSize: 20, fontWeight: '700', fill: color, letterSpacing: 10 }, resolution: TEXT_RES });
    s.anchor.set(0.5);
    s.y = 48;
    c.addChild(band, t, s);
    c.position.set(W / 2, H / 2);
    c.scale.set(1, 0);
    this.overlayLayer.addChild(c);
    await new Promise<void>((r) => {
      gsap
        .timeline({ onComplete: r })
        .to(c.scale, { y: 1, duration: 0.18, ease: 'power3.out' })
        .fromTo(t, { x: -120, alpha: 0 }, { x: 0, alpha: 1, duration: 0.25, ease: 'power3.out' }, 0.05)
        .to({}, { duration: 0.45 })
        .to(c, { alpha: 0, duration: 0.2 });
    });
    c.destroy({ children: true });
  }

  private async cutIn(text: string, sub: string, color: number): Promise<void> {
    const c = new Container();
    const g = new Graphics();
    g.poly([0, 0, W, -60, W, 80, 0, 140]).fill({ color: 0x02030a, alpha: 0.9 });
    g.poly([0, -4, W, -64, W, -56, 0, 4]).fill({ color });
    g.poly([0, 136, W, 76, W, 84, 0, 144]).fill({ color });
    const t = new Text({ text, style: { fontFamily: FONT_TITLE, fontSize: 66, fill: COLORS.white, letterSpacing: 6, dropShadow: { color, blur: 16, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
    t.anchor.set(0.5);
    t.position.set(W / 2, 40);
    const s = new Text({ text: sub, style: { fontFamily: FONT_BODY, fontSize: 24, fontWeight: '900', fill: color }, resolution: TEXT_RES });
    s.anchor.set(0.5);
    s.position.set(W / 2, 98);
    c.addChild(g, t, s);
    c.position.set(0, H / 2 - 60);
    this.overlayLayer.addChild(c);
    await new Promise<void>((r) => {
      gsap
        .timeline({ onComplete: r })
        .fromTo(c, { x: -W }, { x: 0, duration: 0.2, ease: 'power4.out' })
        .fromTo(t, { x: W / 2 + 200 }, { x: W / 2 - 40, duration: 0.9, ease: 'none' }, 0)
        .to(c, { x: W, duration: 0.2, ease: 'power4.in' }, 0.75);
    });
    c.destroy({ children: true });
  }

  private viewPos(uid: number): { x: number; y: number } {
    const v = this.views.get(uid);
    if (v) return { x: v.x, y: v.y };
    const loc = locateCard(this.battle.state, uid);
    if (loc?.zone === 'monster') {
      const m = findMonster(this.battle.state, uid)!;
      return { x: ZX[m.zone], y: m.side === 'player' ? ROW.playerMon : ROW.enemyMon };
    }
    return { x: W / 2, y: H / 2 };
  }

  setBusy(b: boolean): void {
    this.busy = b;
    if (b && this.mode.k !== 'idle') this.cancelMode();
    this.refreshInteractivity();
  }

  async present(events: VisualEvent[]): Promise<void> {
    for (const ev of events) await this.presentOne(ev);
    this.reconcile(true);
  }

  private async presentOne(ev: VisualEvent): Promise<void> {
    const st = this.battle.state;
    switch (ev.v) {
      case 'turnBanner': {
        sound.play('turn');
        this.reconcile(true);
        if (ev.side === 'player') {
          this.drawMomentPending = true;
          await this.banner(ev.turn === 1 ? '듀얼 개시!' : '내 턴!', `TURN ${ev.turn}  —  DRAW`, COLORS.cyan);
        } else {
          await this.banner('상대 턴', `${this.battle.enemyDef.name.toUpperCase()}'S TURN`, COLORS.magenta);
        }
        break;
      }
      case 'draw': {
        const loc = locateCard(st, ev.uid);
        if (!loc) break;
        const v = this.ensureView(loc.card, PILE.player.deck, false);
        v.position.set(PILE.player.deck.x, PILE.player.deck.y);
        v.scale.set(ST_SCALE);
        v.setMode('full');
        sound.play('draw');
        if (this.drawMomentPending) {
          this.drawMomentPending = false;
          this.drawMoment();
        }
        this.reconcile(true);
        this.flip(v, true, true);
        await this.wait(0.11);
        break;
      }
      case 'reshuffle': {
        this.toast(`묘지의 카드 ${ev.count}장을 덱으로 되돌려 섞었다`, 'info');
        for (let i = 0; i < Math.min(6, ev.count); i++) {
          const v = new CardView(-1, getCardDef('ins_neon_swordsman'));
          v.setFaceUp(false);
          v.scale.set(ST_SCALE);
          v.position.set(PILE.player.grave.x, PILE.player.grave.y);
          this.fxLayer.addChild(v);
          gsap.to(v, { x: PILE.player.deck.x, y: PILE.player.deck.y, duration: 0.3, delay: i * 0.05, ease: 'power2.inOut', onComplete: () => v.destroy({ children: true }) });
        }
        sound.play('draw');
        this.refreshPiles();
        await this.wait(0.45);
        break;
      }
      case 'burn': {
        this.toast('패가 가득 차 카드가 묘지로 갔다!', 'warn');
        await this.wait(0.3);
        break;
      }
      case 'energy':
        this.drawEnergyOrb();
        if (ev.side === 'player') gsap.fromTo(this.energyText.scale, { x: 1.4, y: 1.4 }, { x: 1, y: 1, duration: 0.3 });
        break;
      case 'summon': {
        const loc = locateCard(st, ev.uid);
        if (!loc) break;
        await this.presentSummon(loc.card, ev.side, ev.zone, ev.level);
        break;
      }
      case 'tribute': {
        const v = this.views.get(ev.uid);
        if (v) {
          burst(this.fxLayer, v.x, v.y, COLORS.gold, 18, 160);
          gsap.to(v, { alpha: 0.3, duration: 0.2 });
        }
        sound.play('cardPlace');
        await this.wait(0.25);
        break;
      }
      case 'set': {
        sound.play('cardPlace');
        this.reconcile(true);
        await this.wait(0.3);
        break;
      }
      case 'activate': {
        const loc = locateCard(st, ev.uid);
        if (!loc) break;
        const v = this.ensureView(loc.card, ev.side === 'enemy' ? { x: ENEMY_LP_TARGET.x + 300, y: ENEMY_LP_TARGET.y } : CAST_POS, ev.kind === 'spell');
        this.reconcile(true);
        if (ev.kind === 'trap') {
          sound.play('trap');
          // 확 들리며 뒤집힌다 → 충격파 → 컷인
          gsap.killTweensOf(v.scale);
          const sc = v.scale.x;
          await new Promise<void>((r) => {
            gsap
              .timeline({ onComplete: r })
              .to(v.scale, { x: 0, y: sc * 1.5, duration: 0.09, ease: 'power2.in' })
              .add(() => v.setFaceUp(true))
              .to(v.scale, { x: sc * 1.5, y: sc * 1.5, duration: 0.11, ease: 'back.out(3)' })
              .to(v.scale, { x: sc, y: sc, duration: 0.25, ease: 'power2.out' }, '+=0.12');
          });
          if (!v.destroyed) {
            this.shockwave(v.x, v.y, 0.6);
            ring(this.fxLayer, v.x, v.y, COLORS.trap, 30, 260, 0.45, 6);
          }
          this.flashScreen(COLORS.trap, 0.25, 0.3);
          await this.cutIn('함정 발동!', loc.card.def.name, COLORS.trap);
        } else {
          sound.play('spell');
          gsap.fromTo(v.scale, { x: v.scale.x * 1.2, y: v.scale.y * 1.2 }, { x: v.scale.x, y: v.scale.y, duration: 0.3 });
          ring(this.fxLayer, v.x, v.y, COLORS.spell, 30, 220, 0.5);
          this.toast(`${ev.side === 'player' ? '' : '상대: '}마법 「${loc.card.def.name}」 발동!`, 'info');
          await this.wait(0.4);
        }
        break;
      }
      case 'chainAdd': {
        this.chainEntries.push({ uid: ev.uid, index: ev.index, side: ev.side, name: ev.name });
        if (ev.index >= 2) {
          sound.play('chain', { rate: 1 + (ev.index - 2) * 0.15 });
          this.toast(`체인 ${ev.index}!`, 'warn');
        }
        this.refreshChain();
        if (ev.index >= 2) await this.wait(0.35);
        break;
      }
      case 'chainResolve': {
        const e = [...this.chainEntries].reverse().find((x) => x.index === ev.index && !x.resolving);
        if (e) {
          e.resolving = true;
          this.refreshChain();
          if (ev.negated) {
            sound.play('negate');
            this.toast(`체인 ${ev.index} 「${e.name}」 무효`, 'bad');
          }
          this.chainEntries = this.chainEntries.filter((x) => x !== e);
          if (this.chainEntries.length >= 1 || ev.index >= 2) await this.wait(0.3);
          this.refreshChain();
        }
        break;
      }
      case 'chainClear':
        this.chainEntries = [];
        this.refreshChain();
        break;
      case 'effect': {
        const p = this.viewPos(ev.uid);
        ring(this.fxLayer, p.x, p.y, COLORS.gold, 20, 120, 0.4, 4);
        await this.wait(0.15);
        break;
      }
      case 'attackDeclare': {
        const v = this.views.get(ev.attacker);
        if (v) gsap.fromTo(v.scale, { x: FIELD_SCALE * 1.12, y: FIELD_SCALE * 1.12 }, { x: FIELD_SCALE, y: FIELD_SCALE, duration: 0.3 });
        sound.play('attack', { volume: 0.6 });
        await this.wait(0.2);
        break;
      }
      case 'attackNegated': {
        const p = this.viewPos(ev.attacker);
        ring(this.fxLayer, p.x, p.y, COLORS.cyan, 40, 150, 0.4, 8);
        sound.play('negate');
        await floatText(this.fxLayer, p.x, p.y - 60, '공격 무효!', COLORS.cyan, 34, 40, 0.6);
        break;
      }
      case 'battle':
        await this.presentBattle(ev);
        break;
      case 'lp': {
        const diff = ev.to - ev.from;
        const pos = ev.side === 'player' ? PLAYER_LP_TARGET : ENEMY_LP_TARGET;
        if (diff < 0) {
          const big = -diff >= 1000;
          if (big) {
            sound.play('lpBig');
            if (ev.side === 'player') this.redEdge();
            this.shake(big ? 10 : 5, 0.3);
          } else sound.play('hit', { volume: 0.6 });
          void floatText(this.fxLayer, pos.x + 80, pos.y - 20, String(diff), COLORS.red, big ? 64 : 48, 80, 1.1);
        } else {
          sound.play('heal');
          void floatText(this.fxLayer, pos.x + 80, pos.y - 20, `+${diff}`, COLORS.green, 44, 60, 1);
        }
        this.updateLp(true);
        await this.wait(0.5);
        break;
      }
      case 'monsterDamage': {
        const v = this.views.get(ev.uid);
        if (!v) break;
        if (ev.source !== undefined) {
          const from = this.viewPos(ev.source);
          const bolt = new Graphics();
          bolt.moveTo(from.x, from.y).lineTo(v.x, v.y).stroke({ width: 6, color: COLORS.gold, alpha: 0.9 });
          this.fxLayer.addChild(bolt);
          gsap.to(bolt, { alpha: 0, duration: 0.25, onComplete: () => bolt.destroy() });
        }
        sound.play('hit', { volume: 0.7 });
        burst(this.fxLayer, v.x, v.y, COLORS.gold, 12, 140, 5);
        gsap.fromTo(v, { x: v.target.x + 8 }, { x: v.target.x, duration: 0.3, ease: 'elastic.out(1,0.3)' });
        this.refreshFieldInfo();
        await floatText(this.fxLayer, v.x, v.y - 40, `-${ev.amount}`, COLORS.gold, 40, 50, 0.6);
        break;
      }
      case 'monsterRepair': {
        const v = this.views.get(ev.uid);
        if (v) void floatText(this.fxLayer, v.x, v.y - 40, `+${ev.amount}`, COLORS.green, 34, 40, 0.6);
        this.refreshFieldInfo();
        await this.wait(0.2);
        break;
      }
      case 'destroy': {
        const v = this.views.get(ev.uid);
        if (!v) break;
        this.views.delete(ev.uid);
        await this.presentDestroy(v, ev.side);
        break;
      }
      case 'revived': {
        const v = this.views.get(ev.uid);
        if (v) {
          sound.play('summon');
          ring(this.fxLayer, v.x, v.y, COLORS.gold, 20, 200, 0.6);
          void floatText(this.fxLayer, v.x, v.y - 70, '부활!', COLORS.gold, 40, 40, 0.8);
        }
        this.refreshFieldInfo();
        await this.wait(0.5);
        break;
      }
      case 'move':
        this.reconcile(true);
        await this.wait(0.12);
        break;
      case 'stat': {
        const v = this.views.get(ev.uid);
        this.refreshFieldInfo();
        if (v && (ev.atkDelta || ev.defDelta)) {
          const parts: string[] = [];
          if (ev.atkDelta) parts.push(`ATK ${ev.atkDelta > 0 ? '+' : ''}${ev.atkDelta}`);
          if (ev.defDelta) parts.push(`DEF ${ev.defDelta > 0 ? '+' : ''}${ev.defDelta}`);
          const up = ev.atkDelta + ev.defDelta > 0;
          void floatText(this.fxLayer, v.x, v.y - 50, parts.join(' '), up ? COLORS.green : COLORS.red, 26, 40, 0.7);
          await this.wait(0.2);
        }
        break;
      }
      case 'status': {
        this.refreshFieldInfo();
        if (ev.value > 0) {
          const pos = ev.target.kind === 'monster' ? this.viewPos(ev.target.uid) : ev.target.kind === 'duelist' ? (ev.target.side === 'player' ? PLAYER_LP_TARGET : ENEMY_LP_TARGET) : null;
          const names: Record<string, string> = { seal: '봉인', vulnerable: '취약', weak: '약화', stealth: '은신' };
          if (pos) void floatText(this.fxLayer, pos.x, pos.y - 60, `${names[ev.status]} ${ev.value}`, 0xb388ff, 30, 40, 0.7);
          await this.wait(0.2);
        }
        break;
      }
      case 'position': {
        sound.play('position');
        this.reconcile(true);
        await this.wait(0.25);
        break;
      }
      case 'discard': {
        this.reconcile(true);
        await this.wait(0.3);
        break;
      }
      case 'message':
        this.toast(ev.text, ev.tone);
        await this.wait(0.35);
        break;
      case 'speech':
        await this.speech(ev.side, ev.text);
        break;
      case 'intent':
        this.refreshIntent();
        break;
      case 'phase':
        await this.presentPhase(ev.title);
        break;
      case 'gameOver':
        this.refreshIntent();
        await this.finishBlow(ev.winner);
        await this.wait(0.4);
        await this.showGameOver(ev.winner);
        break;
    }
  }

  // ───────────────────────── 보스 연출 ─────────────────────────

  /** 보스 실루엣: 머리 + 어깨 + 코트, 테두리에 림 라이트 */
  private bossSilhouette(color: number): Container {
    const c = new Container();
    const glow = new Graphics();
    const body = new Graphics();
    const shape = (g: Graphics) => {
      g.circle(0, -250, 92);
      g.poly([-70, -170, 70, -170, 250, -60, 300, 420, -300, 420, -250, -60]);
    };
    shape(glow);
    glow.stroke({ width: 18, color, alpha: 0.35 });
    shape(body);
    body.fill({ color: 0x010207 }).stroke({ width: 4, color, alpha: 0.95 });
    // 눈빛
    const eyes = new Graphics();
    eyes.rect(-48, -262, 30, 7).fill({ color });
    eyes.rect(18, -262, 30, 7).fill({ color });
    eyes.blendMode = 'add';
    c.addChild(glow, body, eyes);
    return c;
  }

  /** 보스 등장 컷씬: 실루엣 → 이름 타이포 애니메이션 → 대사. 클릭하면 건너뛴다 */
  async playIntro(): Promise<void> {
    const enemy = this.battle.enemyDef;
    if (enemy.tier !== 'boss' || settings.animSpeed === 0) return;
    const line = this.battle.introLine;
    const c = new Container();
    const bg = new Graphics().rect(0, 0, W, H).fill({ color: 0x000000 });
    bg.eventMode = 'static';
    c.addChild(bg);
    // 수평 광선
    const streaks = new Graphics();
    for (let i = 0; i < 14; i++) {
      const y = 120 + Math.random() * (H - 240);
      streaks.rect(0, y, W, 1 + Math.random() * 3).fill({ color: enemy.color, alpha: 0.15 + Math.random() * 0.3 });
    }
    streaks.blendMode = 'add';
    streaks.alpha = 0;
    c.addChild(streaks);
    const sil = this.bossSilhouette(enemy.color);
    sil.position.set(W * 0.7, H * 0.62);
    sil.alpha = 0;
    sil.scale.set(1.15);
    c.addChild(sil);
    const tag = new Text({ text: `ACT ${enemy.act}  ·  BOSS DUEL`, style: { fontFamily: FONT_NUM, fontSize: 26, fontWeight: '900', fill: enemy.color, letterSpacing: 14 }, resolution: TEXT_RES });
    tag.position.set(160, 330);
    tag.alpha = 0;
    c.addChild(tag);
    const nameRow = new Container();
    nameRow.position.set(160, 380);
    c.addChild(nameRow);
    let nx = 0;
    const letters: Text[] = [];
    for (const ch of [...enemy.name]) {
      const t = new Text({ text: ch, style: { fontFamily: FONT_TITLE, fontSize: 132, fill: COLORS.white, dropShadow: { color: enemy.color, blur: 24, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
      t.position.set(nx, 0);
      nx += ch === ' ' ? 44 : t.width + 4;
      t.alpha = 0;
      nameRow.addChild(t);
      letters.push(t);
    }
    const title = new Text({ text: enemy.title, style: { fontFamily: FONT_BODY, fontSize: 30, fontWeight: '700', fill: COLORS.dim }, resolution: TEXT_RES });
    title.position.set(166, 540);
    title.alpha = 0;
    c.addChild(title);
    const bar = new Graphics().rect(0, 0, 620, 4).fill({ color: enemy.color });
    bar.position.set(160, 528);
    bar.scale.x = 0;
    c.addChild(bar);
    const quote = new Text({ text: line ? `「${line}」` : '', style: { fontFamily: FONT_BODY, fontSize: 30, fontWeight: '700', fill: COLORS.white, wordWrap: true, breakWords: true, wordWrapWidth: 900, lineHeight: 44 }, resolution: TEXT_RES });
    quote.position.set(160, 640);
    quote.alpha = 0;
    c.addChild(quote);
    const skip = new Text({ text: '클릭하여 건너뛰기', style: { fontFamily: FONT_BODY, fontSize: 18, fill: COLORS.dim }, resolution: TEXT_RES });
    skip.anchor.set(1, 1);
    skip.position.set(W - 40, H - 30);
    c.addChild(skip);
    this.topLayer.addChild(c);
    sound.play('bigSummon', { volume: 0.8 });

    await new Promise<void>((resolve) => {
      const tl = gsap.timeline({ onComplete: resolve });
      tl.to(streaks, { alpha: 1, duration: 0.5 }, 0)
        .to(sil, { alpha: 1, duration: 0.9, ease: 'power2.out' }, 0.1)
        .to(sil.scale, { x: 1, y: 1, duration: 1.4, ease: 'power2.out' }, 0.1)
        .to(tag, { alpha: 1, duration: 0.3 }, 0.7);
      letters.forEach((t, i) => {
        tl.fromTo(t, { alpha: 0, y: -120 }, { alpha: 1, y: 0, duration: 0.28, ease: 'back.out(2.2)' }, 0.85 + i * 0.07);
      });
      const afterName = 0.85 + letters.length * 0.07 + 0.2;
      tl.add(() => {
        sound.play('hit', { volume: 0.7 });
        this.shake(10, 0.3);
      }, afterName)
        .to(bar.scale, { x: 1, duration: 0.35, ease: 'power3.out' }, afterName)
        .to(title, { alpha: 1, duration: 0.3 }, afterName + 0.1)
        .to(quote, { alpha: 1, duration: 0.4 }, afterName + 0.45)
        .to({}, { duration: line ? 2.2 : 0.8 })
        .to(c, { alpha: 0, duration: 0.45 });
      bg.on('pointertap', () => tl.progress(1));
    });
    c.destroy({ children: true });
  }

  /** 보스 페이즈 전환: 글리치 플래시 → 충격파 → 페이즈 배너 */
  private async presentPhase(title: string): Promise<void> {
    const enemy = this.battle.enemyDef;
    sound.play('bigSummon');
    this.flashScreen(enemy.color, 0.6, 0.6);
    this.shockwave(ENEMY_LP_TARGET.x + 400, ENEMY_LP_TARGET.y + 200, 1.6);
    this.shake(18, 0.6);
    // 글리치 띠
    const glitch = new Graphics();
    for (let i = 0; i < 18; i++) glitch.rect(0, Math.random() * H, W, 4 + Math.random() * 30).fill({ color: i % 2 ? enemy.color : 0xffffff, alpha: 0.25 });
    glitch.blendMode = 'add';
    this.overlayLayer.addChild(glitch);
    gsap.to(glitch, { alpha: 0, duration: 0.5, ease: 'steps(5)', onComplete: () => glitch.destroy() });
    await slowMo(0.35, 300, 300);
    await this.banner('PHASE 2', title, enemy.color);
  }

  /** 결정타: 슬로우모션 + 줌 + 섬광 (보스는 더 길고 강하게) */
  private async finishBlow(winner: Side): Promise<void> {
    if (settings.animSpeed === 0) return;
    const boss = this.battle.enemyDef.tier === 'boss';
    if (winner === 'player') {
      const target = ENEMY_LP_TARGET;
      this.shockwave(target.x, target.y, boss ? 2 : 1.3);
      const ring1 = new Graphics().circle(0, 0, 60).stroke({ width: 6, color: 0xffffff });
      ring1.position.set(target.x, target.y);
      ring1.blendMode = 'add';
      this.fxLayer.addChild(ring1);
      gsap.to(ring1.scale, { x: 14, y: 14, duration: 1.2, ease: 'power2.out' });
      gsap.to(ring1, { alpha: 0, duration: 1.2, onComplete: () => ring1.destroy() });
      const t = new Text({ text: 'FINISH!', style: { fontFamily: FONT_NUM, fontSize: boss ? 150 : 110, fontWeight: '900', fill: COLORS.white, letterSpacing: 12, stroke: { color: 0x02040c, width: 10 }, dropShadow: { color: COLORS.gold, blur: 30, distance: 0, alpha: 1 } }, resolution: TEXT_RES });
      t.anchor.set(0.5);
      t.position.set(W / 2, H / 2 - 40);
      this.overlayLayer.addChild(t);
      gsap.fromTo(t.scale, { x: 3, y: 3 }, { x: 1, y: 1, duration: 0.35, ease: 'back.out(1.8)' });
      gsap.to(t, { alpha: 0, duration: 0.4, delay: 1.1, onComplete: () => t.destroy() });
      // 화면 줌
      const pivot = { x: target.x + 200, y: target.y + 150 };
      gsap.to(this.scale, { x: 1.06, y: 1.06, duration: 0.6, ease: 'power2.out', yoyo: true, repeat: 1 });
      gsap.to(this.position, { x: -pivot.x * 0.06, y: -pivot.y * 0.06, duration: 0.6, ease: 'power2.out', yoyo: true, repeat: 1, onComplete: () => { this.position.set(0, 0); this.scale.set(1); } });
      this.flashScreen(0xffffff, 0.7, 0.5);
      await slowMo(0.18, boss ? 1300 : 750, 400);
    } else {
      this.flashScreen(COLORS.red, 0.5, 0.8);
      await slowMo(0.3, 600, 300);
    }
  }

  // ───────────────────────── 셰이더 연출 ─────────────────────────

  private shockwaves: ShockwaveFilter[] = [];

  /** 화면 왜곡 충격파: (x, y)는 가상 좌표. strength 1 = 일반 공격 */
  private shockwave(x: number, y: number, strength = 1): void {
    if (settings.animSpeed === 0) return;
    const f = new ShockwaveFilter();
    const b = this.getBounds();
    const g = this.toGlobal({ x, y });
    f.setCenter((g.x - b.x) / b.width, (g.y - b.y) / b.height);
    f.aspect = b.width / b.height;
    f.amplitude = 0.035 * strength;
    this.shockwaves.push(f);
    this.applyScreenFilters();
    const o = { t: 0 };
    gsap.to(o, {
      t: 1,
      duration: 0.6,
      ease: 'power2.out',
      onUpdate: () => {
        f.radius = o.t * 0.55 * Math.sqrt(strength);
        f.amplitude = 0.035 * strength * (1 - o.t);
      },
      onComplete: () => {
        this.shockwaves = this.shockwaves.filter((x) => x !== f);
        this.applyScreenFilters();
        f.filter.destroy();
      },
    });
  }

  private crisisOn = false;
  private crisisLineSaid = false;
  private crisisGrade: ColorMatrixFilter | null = null;

  /** 기본 BGM: 보스면 보스 테마 */
  private baseTrack(): 'boss' | 'battle' {
    return this.battle.enemyDef.tier === 'boss' ? 'boss' : 'battle';
  }

  /** 위기 모드 (내 LP 1000 이하): BGM 전환 + 화면 톤(채도↓, 붉은 기) */
  private setCrisis(on: boolean): void {
    if (on === this.crisisOn) return;
    this.crisisOn = on;
    if (!this.crisisGrade) {
      const cm = new ColorMatrixFilter();
      cm.saturate(-0.4, false);
      cm.tint(0xffb0a8, true);
      cm.alpha = 0;
      this.crisisGrade = cm;
      this.bgLayer.filters = [cm];
      this.matLayer.filters = [cm];
    }
    const cm = this.crisisGrade;
    gsap.to(cm, { alpha: on ? 1 : 0, duration: 1.2 });
    music.play(on ? 'crisis' : this.baseTrack(), on ? 0.8 : 1.5);
    if (on && !this.crisisLineSaid) {
      this.crisisLineSaid = true;
      const lines = PLAYER_LINES.lowLp;
      void this.speech('player', lines[Math.floor(Math.random() * lines.length)]);
      this.toast('위기 모드 — 여기서부터가 진짜 듀얼이다', 'warn');
    }
  }

  private applyScreenFilters(): void {
    const list = this.shockwaves.map((f) => f.filter);
    this.filters = list.length ? list : [];
  }

  /** 소환: 마법진 → 빛기둥 → 위에서 아래로 스캔되는 홀로그램. 레벨 7 이상은 암전 + 컷인 */
  private async presentSummon(card: CardInst, side: Side, zone: number, level: number): Promise<void> {
    const x = ZX[zone];
    const y = side === 'player' ? ROW.playerMon : ROW.enemyMon;
    const big = level >= 7;
    const col = ATTRIBUTES[card.def.attribute ?? 'light'].color;
    let dim: Graphics | null = null;
    if (big) {
      dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x000000 });
      dim.alpha = 0;
      this.previewLayer.addChild(dim);
      gsap.to(dim, { alpha: 0.72, duration: 0.3 });
      sound.play('bigSummon');
      const lines = side === 'player' ? PLAYER_LINES.bigSummon : (ENEMY_LINES[this.battle.enemyDef.id]?.summon ?? ['소환!']);
      const line = lines[Math.floor(Math.random() * lines.length)];
      await this.cutIn(card.def.name, `「${line}」`, side === 'player' ? COLORS.gold : COLORS.magenta);
    } else sound.play('summon');

    // 1) 마법진: 원근감 있게 눕힌 이중 룬 원
    const circle = new Container();
    circle.position.set(x, y + 34);
    circle.scale.set(0.2, 0.08);
    const outer = new Graphics();
    outer.circle(0, 0, 118).stroke({ width: 3, color: col, alpha: 0.95 });
    outer.circle(0, 0, 104).stroke({ width: 1.5, color: col, alpha: 0.6 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r1 = i % 2 ? 106 : 100;
      outer.moveTo(Math.cos(a) * r1, Math.sin(a) * r1).lineTo(Math.cos(a) * 116, Math.sin(a) * 116).stroke({ width: 2, color: col, alpha: 0.8 });
    }
    const inner = new Container();
    const innerG = new Graphics();
    innerG.poly([0, -92, 80, 46, -80, 46]).stroke({ width: 2.5, color: col, alpha: 0.85 });
    innerG.poly([0, 92, 80, -46, -80, -46]).stroke({ width: 2.5, color: col, alpha: 0.85 });
    innerG.circle(0, 0, 40).stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
    inner.addChild(innerG);
    const glyph = new Text({ text: ATTRIBUTES[card.def.attribute ?? 'light'].glyph, style: { fontFamily: FONT_TITLE, fontSize: 44, fill: 0xffffff }, resolution: TEXT_RES });
    glyph.anchor.set(0.5);
    inner.addChild(glyph);
    circle.addChild(outer, inner);
    circle.blendMode = 'add';
    this.fxLayer.addChild(circle);
    const spin = gsap.to(outer, { rotation: Math.PI * 2, duration: 3, ease: 'none', repeat: -1 });
    const spin2 = gsap.to(inner, { rotation: -Math.PI * 2, duration: 4, ease: 'none', repeat: -1 });
    gsap.to(circle.scale, { x: big ? 1.25 : 1, y: big ? 0.5 : 0.4, duration: 0.3, ease: 'back.out(1.6)' });
    await this.wait(0.22);

    // 2) 빛기둥 (셰이더)
    const pillar = new Sprite(Texture.WHITE);
    const ph = big ? 1100 : 760;
    const pw = big ? 360 : 260;
    pillar.width = pw;
    pillar.height = ph;
    pillar.anchor.set(0.5, 1);
    pillar.position.set(x, y + 44);
    const pf = new PillarFilter(col);
    pf.width = 0.08;
    pillar.filters = [pf.filter];
    pillar.blendMode = 'add';
    this.fxLayer.addChild(pillar);
    const clock = { t: 0 };
    const pillarTl = gsap.to(clock, { t: 10, duration: 10, ease: 'none', onUpdate: () => (pf.time = clock.t) });
    gsap.to(pf, { intensity: big ? 1.25 : 0.95, width: big ? 0.42 : 0.34, duration: 0.18, ease: 'power2.out' });
    burst(this.fxLayer, x, y + 30, col, big ? 40 : 24, big ? 340 : 240, 6);
    if (big) this.shockwave(x, y, 1.1);
    await this.wait(0.16);

    // 3) 홀로그램 스캔: 위에서 아래로 몬스터가 그려진다
    const v = this.ensureView(card, { x, y }, true);
    gsap.killTweensOf(v);
    gsap.killTweensOf(v.scale);
    v.setMode('field');
    v.position.set(x, y);
    v.rotation = 0;
    v.scale.set(FIELD_SCALE);
    v.alpha = 1;
    v.target = { x, y, scale: FIELD_SCALE, rotation: 0, z: 20 };
    const holo = new HoloScanFilter(col);
    v.filters = [holo.filter];
    await new Promise<void>((r) => {
      gsap.to(holo, {
        progress: 1,
        duration: big ? 0.7 : 0.48,
        ease: 'power1.inOut',
        onUpdate: () => (holo.time = clock.t),
        onComplete: r,
      });
    });
    if (!v.destroyed) v.filters = [];
    holo.filter.destroy();
    ring(this.fxLayer, x, y, col, 30, 220, 0.5);
    if (!v.destroyed) gsap.fromTo(v.scale, { x: FIELD_SCALE * 1.08, y: FIELD_SCALE * 1.08 }, { x: FIELD_SCALE, y: FIELD_SCALE, duration: 0.3, ease: 'back.out(2)' });
    if (big) this.shake(14, 0.5);
    // 정리
    gsap.to(pf, { intensity: 0, duration: 0.35, ease: 'power1.in' });
    gsap.to(circle, {
      alpha: 0,
      duration: 0.4,
      onComplete: () => {
        spin.kill();
        spin2.kill();
        pillarTl.kill();
        circle.destroy({ children: true });
        pillar.destroy();
        pf.filter.destroy();
      },
    });
    if (dim) {
      const d = dim;
      gsap.to(d, { alpha: 0, duration: 0.45, onComplete: () => d.destroy() });
    }
    await this.wait(big ? 0.4 : 0.22);
  }

  /** 파괴: 디졸브 셰이더로 데이터 조각이 되어 흩어지고, 카드는 묘지로 날아간다 */
  private async presentDestroy(v: CardView, side: Side): Promise<void> {
    sound.play('destroy');
    v.eventMode = 'none';
    gsap.killTweensOf(v);
    gsap.killTweensOf(v.scale);
    const col = v.def.kind === 'monster' ? ATTRIBUTES[v.def.attribute ?? 'light'].color : v.def.kind === 'spell' ? COLORS.spell : COLORS.trap;
    const df = new DissolveFilter(col);
    v.filters = [df.filter];
    ring(this.fxLayer, v.x, v.y, col, 20, 200, 0.45);
    burst(this.fxLayer, v.x, v.y, 0xffffff, 12, 180, 4);
    this.spawnFragments(v, col);
    this.shake(7, 0.22);
    const startX = v.x;
    const startY = v.y;
    const def = v.def;
    await new Promise<void>((r) => {
      gsap.to(df, { progress: 1, duration: 0.65, ease: 'power1.in', onComplete: r });
      gsap.to(v, { y: v.y - 14, duration: 0.65, ease: 'power1.out' });
    });
    v.filters = [];
    df.filter.destroy();
    v.destroy({ children: true });
    // 묘지로 날아가는 카드
    const ghost = new CardView(-1, def);
    ghost.setMode('full');
    ghost.eventMode = 'none';
    ghost.scale.set(ST_SCALE * 0.6);
    ghost.alpha = 0;
    ghost.position.set(startX, startY);
    this.fxLayer.addChild(ghost);
    const dest = this.pilePos(side, 'grave');
    gsap.to(ghost, { alpha: 1, duration: 0.1 });
    gsap.to(ghost.scale, { x: ST_SCALE, y: ST_SCALE, duration: 0.35, ease: 'power2.out' });
    gsap.to(ghost, {
      x: dest.x,
      y: dest.y,
      rotation: side === 'player' ? 0.5 : -0.5,
      duration: 0.38,
      ease: 'power2.in',
      onComplete: () => {
        ghost.destroy({ children: true });
        this.refreshPiles();
        ring(this.fxLayer, dest.x, dest.y, col, 10, 70, 0.3, 3);
      },
    });
    await this.wait(0.2);
  }

  /** 디졸브와 함께 흩어지는 사각형 데이터 조각 */
  private spawnFragments(v: CardView, col: number): void {
    const w = CARD_W * v.scale.x;
    const h = CARD_H * v.scale.y;
    const n = 34;
    for (let i = 0; i < n; i++) {
      const g = new Graphics();
      const s = 4 + Math.random() * 9;
      g.rect(-s / 2, -s / 2, s, s).fill({ color: Math.random() < 0.3 ? 0xffffff : col });
      g.position.set(v.x + (Math.random() - 0.5) * w, v.y + (Math.random() - 0.5) * h);
      g.blendMode = 'add';
      this.fxLayer.addChild(g);
      const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const dist = 60 + Math.random() * 180;
      gsap.to(g, {
        x: g.x + Math.cos(ang) * dist,
        y: g.y + Math.sin(ang) * dist,
        rotation: (Math.random() - 0.5) * 6,
        alpha: 0,
        duration: 0.6 + Math.random() * 0.5,
        delay: Math.random() * 0.25,
        ease: 'power2.out',
        onComplete: () => g.destroy(),
      });
    }
  }

  private async presentBattle(ev: Extract<VisualEvent, { v: 'battle' }>): Promise<void> {
    const av = this.views.get(ev.attacker);
    if (!av) return;
    const home = { x: av.target.x, y: av.target.y };
    const tpos = ev.target.kind === 'direct' ? (ev.side === 'player' ? ENEMY_LP_TARGET : PLAYER_LP_TARGET) : this.viewPos(ev.target.uid);
    av.zIndex = 500;
    // 돌진
    const dx = tpos.x - home.x;
    const dy = tpos.y - home.y;
    const hitX = home.x + dx * 0.78;
    const hitY = home.y + dy * 0.78;
    await new Promise<void>((r) => {
      gsap
        .timeline({ onComplete: r })
        .to(av, { x: home.x - dx * 0.06, y: home.y - dy * 0.06, duration: 0.12, ease: 'power2.out' })
        .to(av, { x: hitX, y: hitY, duration: 0.14, ease: 'power4.in' });
    });
    // 충돌: 히트스톱(0.1초) → 충격파 → 흔들림
    sound.play('hit');
    const impactX = ev.target.kind === 'direct' ? tpos.x : (hitX + tpos.x) / 2;
    const impactY = ev.target.kind === 'direct' ? tpos.y : (hitY + tpos.y) / 2;
    const heavy = ev.target.kind === 'direct' || ev.atkVal >= 2000;
    this.flashScreen(0xffffff, 0.35, 0.08);
    await hitStop(heavy ? 120 : 90);
    this.shockwave(impactX, impactY, heavy ? 1.2 : 0.85);
    ring(this.fxLayer, impactX, impactY, 0xffffff, 10, 260, 0.45, 10);
    burst(this.fxLayer, impactX, impactY, ev.side === 'player' ? COLORS.cyan : COLORS.magenta, 30, 300, 7);
    this.shake(ev.target.kind === 'direct' ? 16 : 12, 0.35);
    // 전투 수치
    if (ev.target.kind === 'monster') {
      const tv = this.views.get(ev.target.uid);
      if (tv) gsap.fromTo(tv, { x: tv.target.x + dx * 0.05 }, { x: tv.target.x, duration: 0.35, ease: 'elastic.out(1,0.3)' });
      const lbl = new Text({
        text: `${ev.atkVal}  VS  ${ev.defVal}`,
        style: { fontFamily: FONT_NUM, fontSize: 34, fontWeight: '900', fill: COLORS.white, stroke: { color: 0x000000, width: 6 } },
        resolution: TEXT_RES,
      });
      lbl.anchor.set(0.5);
      lbl.position.set(960, 453);
      this.fxLayer.addChild(lbl);
      gsap.fromTo(lbl.scale, { x: 1.6, y: 1.6 }, { x: 1, y: 1, duration: 0.2 });
      gsap.to(lbl, { alpha: 0, duration: 0.3, delay: 0.7, onComplete: () => lbl.destroy() });
    }
    await this.wait(0.1);
    await new Promise<void>((r) => gsap.to(av, { x: home.x, y: home.y, duration: 0.28, ease: 'power2.out', onComplete: r }));
    av.zIndex = av.target.z;
    await this.wait(0.15);
  }

  private async showGameOver(winner: Side): Promise<void> {
    if (this.gameOverShown) return;
    this.gameOverShown = true;
    const win = winner === 'player';
    music.stop(0.8);
    sound.play(win ? 'victory' : 'defeat');
    const st = this.battle.state;
    const c = new Container();
    const dim = new Graphics().rect(0, 0, W, H).fill({ color: 0x01020a, alpha: 0.82 });
    dim.eventMode = 'static';
    c.addChild(dim);
    const col = win ? COLORS.gold : COLORS.red;
    const t = new Text({
      text: win ? 'VICTORY' : 'DEFEAT',
      style: { fontFamily: FONT_NUM, fontSize: 140, fontWeight: '900', fill: col, letterSpacing: 18, dropShadow: { color: col, blur: 30, distance: 0, alpha: 0.9 } },
      resolution: TEXT_RES,
    });
    t.anchor.set(0.5);
    t.position.set(W / 2, win ? 150 : 330);
    const sub = new Text({
      text: win ? `${josa(this.battle.enemyDef.name, '을/를')} 쓰러뜨렸다!` : '듀얼에서 패배했다…',
      style: { fontFamily: FONT_TITLE, fontSize: 44, fill: COLORS.white },
      resolution: TEXT_RES,
    });
    sub.anchor.set(0.5);
    sub.position.set(W / 2, win ? 250 : 450);
    const info = new Text({
      text: `층 ${st.floor}  ·  ${st.turn}턴  ·  남은 LP ${st.player.lp}`,
      style: { fontFamily: FONT_BODY, fontSize: 24, fill: COLORS.dim },
      resolution: TEXT_RES,
    });
    info.anchor.set(0.5);
    info.position.set(W / 2, win ? 300 : 515);
    c.addChild(t, sub, info);
    let reveal: (() => Promise<void>) | null = null;
    if (win) {
      let picked: string | undefined;
      const b1 = new HoloButton(`보상 없이 다음 듀얼 (층 ${st.floor + 1})`, 520, 76, COLORS.gold, () => this.cb.onGameOverAction('next', picked), 26);
      b1.position.set(W / 2 + 280, 970);
      b1.setEnabled(false);
      const b2 = new HoloButton('각인소에 들른다', 420, 76, COLORS.cyan, () => this.cb.onGameOverAction('workshop', picked), 26);
      b2.position.set(W / 2 - 260, 970);
      b2.setEnabled(false);
      c.addChild(b1, b2);
      const loot = this.cb.loot();
      const parts: string[] = [];
      if (loot.blanks) parts.push(`백지 카드 +${loot.blanks}`);
      if (loot.shards) parts.push(`각인 파편 +${loot.shards}`);
      const lootText = new Text({
        text: `전리품  ${parts.join('  ·  ') || '없음'}     (보유: 백지 ${loot.haveBlanks + loot.blanks} · 파편 ${loot.haveShards + loot.shards})`,
        style: { fontFamily: FONT_BODY, fontSize: 22, fontWeight: '700', fill: loot.blanks ? COLORS.cyan : COLORS.white },
        resolution: TEXT_RES,
      });
      lootText.anchor.set(0.5);
      lootText.position.set(W / 2, 890);
      c.addChild(lootText);
      const choices = this.cb.rewardChoices();
      const label = new Text({ text: '보상 — 카드 1장을 골라 덱에 추가한다', style: { fontFamily: FONT_BODY, fontSize: 26, fontWeight: '900', fill: COLORS.gold, letterSpacing: 2 }, resolution: TEXT_RES });
      label.anchor.set(0.5);
      label.position.set(W / 2, 372);
      label.alpha = 0;
      c.addChild(label);
      const fx = new Container();
      const cards: CardView[] = [];
      choices.forEach((def, i) => {
        const v = new CardView(1_000_000 + i, def);
        v.setMode('full');
        v.setFaceUp(false);
        v.position.set(W / 2, 640);
        v.scale.set(0.4);
        v.alpha = 0;
        v.eventMode = 'static';
        v.cursor = 'pointer';
        v.on('pointerover', () => {
          if (!v.faceUp) return;
          v.hovered = true;
          gsap.to(v.scale, { x: 1.06, y: 1.06, duration: 0.15 });
          sound.play('hover', { volume: 0.4 });
        });
        v.on('pointerout', () => {
          v.hovered = false;
          v.setTiltTarget(0, 0);
          gsap.to(v.scale, { x: 1, y: 1, duration: 0.15 });
        });
        v.on('pointertap', (e: FederatedPointerEvent) => {
          if (e.button !== 0 || !v.faceUp) return;
          picked = def.id;
          sound.play('cardPlace');
          for (const o of cards) {
            o.setHighlight(o === v ? 'selected' : null);
            gsap.to(o, { alpha: o === v ? 1 : 0.55, duration: 0.2 });
          }
          b1.setText(`「${def.name}」 받고 다음 듀얼`);
        });
        cards.push(v);
        this.rewardViews.push(v);
        c.addChild(v);
      });
      c.addChild(fx);
      // 한 장씩 뒤집히는 보상 연출 (레어 이상은 빛이 터진다)
      reveal = async () => {
        await new Promise<void>((r) => gsap.to(label, { alpha: 1, duration: 0.3, onComplete: r }));
        cards.forEach((v, i) => {
          const x = W / 2 + (i - (cards.length - 1) / 2) * 310;
          gsap.to(v, { alpha: 1, x, duration: 0.4, delay: i * 0.1, ease: 'power3.out' });
          gsap.to(v.scale, { x: 1, y: 1, duration: 0.4, delay: i * 0.1, ease: 'back.out(1.4)' });
        });
        sound.play('draw');
        await this.wait(0.6);
        for (const v of cards) {
          if (v.destroyed) return;
          const r = v.def.rarity;
          await new Promise<void>((res) => {
            gsap
              .timeline({ onComplete: res })
              .to(v.scale, { x: 0, duration: 0.12, ease: 'power2.in' })
              .add(() => v.setFaceUp(true))
              .to(v.scale, { x: 1, duration: 0.16, ease: 'back.out(2)' });
          });
          if (r !== 'common') {
            const rc = RARITY_COLORS[r] ?? COLORS.gold;
            const big = r === 'ultra' || r === 'secret';
            ring(fx, v.x, v.y, rc, 40, big ? 420 : 300, 0.6, big ? 10 : 7);
            burst(fx, v.x, v.y, rc, big ? 60 : 34, big ? 520 : 360, big ? 9 : 7);
            burst(fx, v.x, v.y, 0xffffff, 16, 260, 4);
            const glow = new Graphics().roundRect(-CARD_W / 2 - 16, -CARD_H / 2 - 16, CARD_W + 32, CARD_H + 32, 24).fill({ color: rc });
            glow.position.set(v.x, v.y);
            glow.blendMode = 'add';
            fx.addChildAt(glow, 0);
            gsap.fromTo(glow, { alpha: 0.9 }, { alpha: 0, duration: 0.7, onComplete: () => glow.destroy() });
            sound.play(r === 'rare' ? 'spell' : 'bigSummon', { volume: 0.8 });
            if (big) {
              this.shake(10, 0.35);
              await slowMo(0.35, 250, 250);
            }
            await this.wait(r === 'rare' ? 0.25 : 0.45);
          } else {
            sound.play('cardPlace', { volume: 0.6 });
            await this.wait(0.22);
          }
        }
        b1.setEnabled(true);
        b2.setEnabled(true);
      };
    } else {
      const b1 = new HoloButton('같은 층 재도전', 340, 80, COLORS.cyan, () => this.cb.onGameOverAction('retry'), 28);
      b1.position.set(W / 2 - 190, 650);
      const b2 = new HoloButton('새 시드로 시작', 340, 80, COLORS.magenta, () => this.cb.onGameOverAction('newRun'), 28);
      b2.position.set(W / 2 + 190, 650);
      c.addChild(b1, b2);
    }
    c.alpha = 0;
    this.overlayLayer.addChild(c);
    gsap.to(c, { alpha: 1, duration: 0.5 });
    gsap.fromTo(t.scale, { x: 2.2, y: 2.2 }, { x: 1, y: 1, duration: 0.6, ease: 'power4.out' });
    if (win) for (let i = 0; i < 4; i++) gsap.delayedCall(i * 0.15, () => burst(this.fxLayer, W / 2 + (Math.random() - 0.5) * 600, 150 + (Math.random() - 0.5) * 100, COLORS.gold, 40, 400, 8));
    await this.wait(0.5);
    if (reveal) await reveal();
  }
}

