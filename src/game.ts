/**
 * 최상위 게임 컨트롤러: 화면 전환과 런 진행.
 * 런의 현재 화면은 run.pending 하나로 결정된다 (advance). 상태를 바꿀 때마다 commit 으로 자동 저장한다.
 */
import type { Container } from 'pixi.js';
import gsap from 'gsap';
import { generateSeedCode } from './core/rng';
import { Emitter } from './core/emitter';
import type { GameApp } from './render/app';
import { resetTimeScale } from './render/fx/timeScale';
import { BattleScene, type BattleResult } from './scenes/battleScene';
import { TitleScreen } from './scenes/titleScreen';
import { InscriptionScreen } from './scenes/inscriptionScreen';
import { WorkshopHub } from './scenes/workshopHub';
import { CodexScreen } from './scenes/codexScreen';
import { MapScreen } from './scenes/mapScreen';
import { RewardScreen } from './scenes/rewardScreen';
import { ShopScreen } from './scenes/shopScreen';
import { RestScreen } from './scenes/restScreen';
import { EventScreen } from './scenes/eventScreen';
import { TreasureScreen } from './scenes/treasureScreen';
import { RunResultScreen } from './scenes/runResultScreen';
import type { RunCtl, RunScreen } from './scenes/runScreen';
import { recordInCodex } from './inscription/codex';
import type { Recipe } from './inscription/recipe';
import { getEnemyDef, type EncounterKind } from './data/enemies';
import { leaveNode, loseBattle, newRun, runScore, winBattle, workshopCosts, enemyLpFor, floorKeyOf, type RunState } from './run/runState';
import { clearRunSave, loadRun, peekRunSave, recordRunEnd, saveRun, type LoadResult } from './run/save';

export type SceneName = 'title' | 'map' | 'battle' | 'reward' | 'shop' | 'rest' | 'event' | 'treasure' | 'workshop' | 'result' | 'sandbox' | 'codex';

export class Game {
  run: RunState | null = null;
  battleScene: BattleScene | null = null;
  workshop: WorkshopHub | null = null;
  runScreen: RunScreen | null = null;
  sceneName: SceneName = 'title';
  private scene: Container | null = null;
  private clock = 0;
  readonly events = new Emitter<{ sceneChanged: void }>();

  constructor(readonly app: GameApp) {}

  private setScene(name: SceneName, c: Container): void {
    this.scene = c;
    this.sceneName = name;
    this.app.world.addChild(c);
    this.events.emit('sceneChanged', undefined);
  }

  /**
   * 씬 정리. 진행 중이던 모든 트윈·지연 호출을 끊는다 — 그 완료를 기다리던 연출 코루틴은
   * 다시 깨어나지 않으므로, 연출 도중 씬을 바꿔도 파괴된 객체를 건드리지 않는다.
   */
  private clear(): void {
    gsap.globalTimeline.clear();
    resetTimeScale();
    this.battleScene?.destroy();
    this.battleScene = null;
    if (this.scene && !this.scene.destroyed) this.scene.destroy({ children: true });
    this.scene = null;
    this.workshop = null;
    this.runScreen = null;
  }

  // ───────────────────────── 타이틀 · 공방 · 도감 ─────────────────────────

  showTitle(message?: string): void {
    this.clear();
    this.run = null;
    const seed = generateSeedCode();
    const save = peekRunSave();
    this.setScene(
      'title',
      new TitleScreen(this.app, seed, {
        start: () => this.startRun(seed),
        continue: save ? () => this.continueRun() : null,
        continueInfo: save,
        workshop: () => this.showSandbox(),
        codex: () => this.showCodex(),
        message,
      }),
    );
  }

  /** 타이틀의 각인 공방: 재료 없이 자유롭게 새기고 도감에 기록 */
  showSandbox(base?: Recipe): void {
    this.clear();
    this.setScene(
      'sandbox',
      new InscriptionScreen(this.app, {
        mode: 'sandbox',
        base,
        title: '각인 공방',
        subtitle: '재료 없이 자유롭게 새긴다 · 완성한 카드는 도감에 기록된다',
        confirmLabel: '각인하기',
        onDone: (r) => {
          const e = recordInCodex(r, 'workshop');
          this.showCodex(e.id);
        },
        onCancel: () => (base ? this.showCodex() : this.showTitle()),
      }),
    );
  }

  showCodex(selectId?: string): void {
    this.clear();
    this.setScene(
      'codex',
      new CodexScreen(this.app, {
        mode: 'browse',
        selectId,
        onClose: () => this.showTitle(),
        onEdit: (r) => this.showSandbox(r),
      }),
    );
  }

  // ───────────────────────── 런 ─────────────────────────

  /** 새 런 시작. 진행 중이던 런 세이브는 덮어쓴다 */
  startRun(seed: string = generateSeedCode(), characterId = 'inscriber'): void {
    this.run = newRun(seed, characterId);
    this.clock = performance.now();
    this.commit();
    this.advance();
  }

  /** 이어하기 */
  continueRun(): LoadResult {
    const res = loadRun();
    if (!res.ok) {
      this.showTitle(`이어하기 실패: ${res.reason}`);
      return res;
    }
    this.run = res.run;
    this.clock = performance.now();
    if (res.notes.length) console.warn('[save] 복원 메모', res.notes);
    this.advance();
    return res;
  }

  /** 자동 저장 (플레이 시간 누적 포함) */
  commit(): void {
    const run = this.run;
    if (!run) return;
    const now = performance.now();
    if (this.clock) run.playMs += Math.max(0, Math.min(now - this.clock, 10 * 60_000));
    this.clock = now;
    if (run.pending.k !== 'over') saveRun(run);
  }

  private ctl(): RunCtl {
    const game = this;
    return {
      app: this.app,
      get run() {
        return game.run!;
      },
      commit: () => this.commit(),
      advance: () => this.advance(),
      quitToTitle: () => {
        this.commit();
        this.showTitle();
      },
    };
  }

  /** run.pending 에 맞는 화면으로 */
  advance(): void {
    const run = this.run;
    if (!run) return this.showTitle();
    const p = run.pending;
    this.clear();
    const ctl = this.ctl();
    switch (p.k) {
      case 'map':
        return this.showRunScreen('map', new MapScreen(ctl));
      case 'reward':
        return this.showRunScreen('reward', new RewardScreen(ctl));
      case 'shop':
        return this.showRunScreen('shop', new ShopScreen(ctl));
      case 'rest':
        return this.showRunScreen('rest', new RestScreen(ctl));
      case 'event':
        return this.showRunScreen('event', new EventScreen(ctl));
      case 'treasure':
        return this.showRunScreen('treasure', new TreasureScreen(ctl));
      case 'workshop': {
        const hub = new WorkshopHub(this.app, run, {
          costs: workshopCosts(run),
          leaveLabel: '떠나기 → 지도',
          onChange: () => this.commit(),
          onLeave: () => {
            leaveNode(run);
            this.commit();
            this.advance();
          },
        });
        this.workshop = hub;
        return this.setScene('workshop', hub);
      }
      case 'battle': {
        this.battleScene = new BattleScene(this.app, run, p, (r) => this.onBattleEnd(r));
        this.battleScene.start();
        this.sceneName = 'battle';
        this.events.emit('sceneChanged', undefined);
        return;
      }
      case 'over':
        return this.finishRun(p.victory, p.killedBy ?? null);
    }
  }

  private showRunScreen(name: SceneName, s: RunScreen): void {
    this.runScreen = s;
    this.setScene(name, s);
  }

  private onBattleEnd(r: BattleResult): void {
    const run = this.run;
    if (!run || run.pending.k !== 'battle') return;
    if (r.won) winBattle(run, r.lpLeft, r.turns);
    else loseBattle(run, r.turns);
    this.commit();
    this.advance();
  }

  /** 런 종료: 프로필 기록 → 세이브 삭제 → 결과 화면 */
  private finishRun(victory: boolean, killedBy: string | null): void {
    const run = this.run!;
    this.commit();
    const score = runScore(run, victory);
    const profile = recordRunEnd(run, victory, score, killedBy);
    clearRunSave();
    const seed = run.seed;
    this.setScene(
      'result',
      new RunResultScreen(this.app, run, victory, score, profile, killedBy, {
        title: () => this.showTitle(),
        newRun: () => this.startRun(),
        sameSeed: () => this.startRun(seed),
      }),
    );
  }

  // ───────────────────────── 디버그 ─────────────────────────

  /** 개발자 패널: 지금 위치에서 지정한 적과 바로 듀얼 (보상은 해당 등급) */
  debugFight(enemyId: string): void {
    if (!this.run) this.startRun();
    const run = this.run!;
    const def = getEnemyDef(enemyId);
    const tier: EncounterKind = def.rival ? 'rival' : def.tier;
    const row = run.pos?.row ?? 0;
    run.pending = { k: 'battle', tier, enemyId, enemyLp: enemyLpFor(def, run.act, row), floorKey: floorKeyOf(run.act, row), key: `${run.seed}|debug|${enemyId}|${run.floor}` };
    this.commit();
    this.advance();
  }

  /** 개발자 패널: 지금 런의 각인소 열기 */
  debugWorkshop(): void {
    if (!this.run) this.startRun();
    this.run!.pending = { k: 'workshop' };
    this.commit();
    this.advance();
  }

  /** 개발자 패널: 화면 다시 그리기 (자원을 바꾼 뒤) */
  refreshScreen(): void {
    if (this.run && this.sceneName !== 'battle') {
      this.commit();
      this.advance();
    }
  }
}
