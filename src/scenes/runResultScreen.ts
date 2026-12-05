/** 런 결과 화면: 승패, 통계, 점수, 최고 기록, 최근 런 기록 */
import { Container, Graphics, Text } from 'pixi.js';
import gsap from 'gsap';
import { music } from '../audio/music';
import { sound } from '../audio/sound';
import { getEnemyDef } from '../data/enemies';
import { getRelic } from '../data/relics';
import { ACT_NAMES } from '../run/map';
import type { RunState } from '../run/runState';
import type { Profile } from '../run/save';
import type { GameApp } from '../render/app';
import { COLORS, FONT_NUM, FONT_TITLE, H, TEXT_RES, W } from '../render/theme';
import { HoloButton, burst, holoPanel } from '../render/widgets';
import { WorkbenchBackground, addTicker, label } from '../render/uiKit';
import { RelicIcon, RelicTooltip } from '../render/runWidgets';

export interface RunResultActions {
  title(): void;
  newRun(): void;
  sameSeed(): void;
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}시간 ${m}분` : `${m}분 ${s % 60}초`;
}

export class RunResultScreen extends Container {
  private bg: WorkbenchBackground;
  private stopTick: () => void;

  constructor(app: GameApp, run: RunState, victory: boolean, score: number, profile: Profile, killedBy: string | null, actions: RunResultActions) {
    super();
    const col = victory ? COLORS.gold : COLORS.red;
    this.bg = new WorkbenchBackground(W / 2, H * 0.3, col);
    this.addChild(this.bg);
    music.play(victory ? 'workshop' : 'title', 1.5);
    const head = new Text({
      text: victory ? 'RUN CLEAR' : 'RUN OVER',
      style: { fontFamily: FONT_NUM, fontSize: 110, fontWeight: '900', fill: col, letterSpacing: 16, dropShadow: { color: col, blur: 30, distance: 0, alpha: 0.9 } },
      resolution: TEXT_RES,
    });
    head.anchor.set(0.5);
    head.position.set(W / 2, 130);
    const where = victory ? `${ACT_NAMES[run.act]}의 정상에 섰다` : killedBy ? `${run.act}막 ${ACT_NAMES[run.act]} — ${getEnemyDef(killedBy).name}에게 패배` : `${run.act}막에서 런을 마쳤다`;
    const sub = label(where, 32, COLORS.white, '400', FONT_TITLE);
    sub.anchor.set(0.5);
    sub.position.set(W / 2, 228);
    this.addChild(head, sub);
    // 왼쪽: 통계
    const s = run.stats;
    const rows: [string, string][] = [
      ['시드', run.seed],
      ['지나온 노드', `${run.floor}`],
      ['승리한 듀얼', `${s.battles}  (엘리트 ${s.elites} · 라이벌 ${s.rivals} · 보스 ${s.bosses})`],
      ['총 턴 수', `${s.turns}`],
      ['받은 피해', `${s.damageTaken}`],
      ['얻은 골드 / 쓴 골드', `${s.goldEarned} / ${s.goldSpent}`],
      ['카드 추가 / 제거', `${s.cardsAdded} / ${s.cardsRemoved}`],
      ['이벤트', `${s.events}`],
      ['최종 덱', `${run.deck.length}장`],
      ['플레이 시간', fmtTime(run.playMs)],
    ];
    const lp = holoPanel(820, 600, COLORS.panelEdge, 0.92);
    lp.position.set(90, 300);
    this.addChild(lp);
    rows.forEach(([k, v], i) => {
      const kt = label(k, 20, COLORS.dim, '700');
      kt.position.set(130, 336 + i * 52);
      const vt = label(v, 22, COLORS.white, '900');
      vt.position.set(420, 334 + i * 52);
      this.addChild(kt, vt);
    });
    // 오른쪽: 점수 · 기록 · 유물
    const rp = holoPanel(820, 600, col, 0.92);
    rp.position.set(W - 910, 300);
    this.addChild(rp);
    const scL = label('점수', 22, COLORS.dim, '700');
    scL.position.set(W - 870, 330);
    const sc = new Text({ text: '0', style: { fontFamily: FONT_NUM, fontSize: 86, fontWeight: '900', fill: col }, resolution: TEXT_RES });
    sc.position.set(W - 874, 356);
    const best = score >= profile.bestScore;
    const bestT = label(best ? '★ 최고 기록 갱신!' : `최고 기록 ${profile.bestScore}`, 22, best ? COLORS.gold : COLORS.dim, '900');
    bestT.position.set(W - 870, 470);
    const prof = label(`통산 ${profile.runs}런 · ${profile.wins}승 · 최고 ${profile.bestAct}막 ${profile.bestFloor}노드 · 보스 격파 ${profile.bossesDefeated}`, 18, COLORS.dim, '700');
    prof.position.set(W - 870, 510);
    this.addChild(scL, sc, bestT, prof);
    const counter = { v: 0 };
    gsap.to(counter, { v: score, duration: 1.4, delay: 0.5, ease: 'power2.out', onUpdate: () => (sc.text = String(Math.round(counter.v))) });
    // 유물
    const relL = label(`유물 ${run.relics.length}개`, 20, COLORS.cyan, '900');
    relL.position.set(W - 870, 560);
    this.addChild(relL);
    const tip = new RelicTooltip();
    run.relics.slice(0, 14).forEach((id, i) => {
      const ic = new RelicIcon(getRelic(id), 46);
      ic.position.set(W - 846 + (i % 14) * 54, 620);
      ic.on('pointerover', () => tip.show(ic.def, ic.x, 650));
      ic.on('pointerout', () => tip.hide());
      this.addChild(ic);
    });
    // 최근 런
    const hl = label('최근 기록', 20, COLORS.cyan, '900');
    hl.position.set(W - 870, 680);
    this.addChild(hl);
    profile.history.slice(0, 4).forEach((r, i) => {
      const t = label(`${r.victory ? '승리' : '패배'}  ${r.act}막 ${r.floor}노드  ·  ${r.score}점  ·  ${r.seed}`, 17, r.victory ? COLORS.gold : 0xb8c6ec, '700');
      t.position.set(W - 870, 716 + i * 40);
      this.addChild(t);
    });
    // 버튼
    const b1 = new HoloButton('타이틀로', 280, 76, COLORS.cyan, () => actions.title(), 26);
    b1.position.set(W / 2 - 330, 980);
    const b2 = new HoloButton('새 런 시작', 300, 76, COLORS.gold, () => actions.newRun(), 26);
    b2.position.set(W / 2, 980);
    const b3 = new HoloButton('같은 시드로 다시', 320, 76, COLORS.magenta, () => actions.sameSeed(), 24);
    b3.position.set(W / 2 + 350, 980);
    this.addChild(b1, b2, b3, tip);
    sound.play(victory ? 'victory' : 'defeat');
    gsap.fromTo(head.scale, { x: 2, y: 2 }, { x: 1, y: 1, duration: 0.6, ease: 'power4.out' });
    if (victory) for (let i = 0; i < 5; i++) gsap.delayedCall(0.2 + i * 0.18, () => burst(this, W / 2 + (Math.random() - 0.5) * 800, 140 + (Math.random() - 0.5) * 80, COLORS.gold, 40, 400, 8));
    const shade = new Graphics().rect(0, 0, W, H).fill({ color: 0x000000 });
    this.addChild(shade);
    gsap.to(shade, { alpha: 0, duration: 0.6, onComplete: () => shade.destroy() });
    this.stopTick = addTicker(app.app, (dt) => this.bg.tick(dt));
  }

  override destroy(): void {
    this.stopTick();
    super.destroy({ children: true });
  }
}
