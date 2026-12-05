/**
 * 전투 씬 컨트롤러: 로직(Battle) ↔ 화면(BattleView) 연결.
 * 명령 → 큐 적재 → drain(): step() 한 번마다 연출을 await → 큐가 빌 때까지 반복.
 * 연출이 끝나기 전엔 다음 액션이 절대 실행되지 않으므로 로직과 화면이 어긋나지 않는다.
 */
import { Battle, type PlayCommand } from '../engine/battle';
import type { Action } from '../engine/actions';
import type { AttackTarget, Side } from '../engine/types';
import { getCardDef } from '../data/cards';
import { getEnemyDef, scaledEnemyLp } from '../data/enemies';
import { getCharacter } from '../data/characters';
import { autoPlaySteps } from '../sim/autoPlayer';
import { BattleView } from '../render/battleView';
import type { GameApp } from '../render/app';
import { sound } from '../audio/sound';
import { rollCardRewards, rollLoot } from '../data/rewards';
import { recordDuel } from '../inscription/codex';

export interface RunContext {
  seed: string;
  floor: number;
  characterId: string;
  deck: string[];
  enemyId: string;
  /** 각인 재료: 백지 카드 */
  blanks: number;
  /** 개조·융합·대가 제거 비용 */
  shards: number;
}

export type GameOverAction = 'next' | 'workshop' | 'retry' | 'newRun';

export class BattleScene {
  readonly battle: Battle;
  readonly view: BattleView;
  private draining = false;
  private pendingDrain = false;
  private destroyed = false;
  private autoPlaying = false;
  private duelRecorded = false;

  constructor(
    app: GameApp,
    readonly run: RunContext,
    private onEnd: (action: GameOverAction, picked?: string) => void,
  ) {
    const ch = getCharacter(run.characterId);
    const enemy = getEnemyDef(run.enemyId);
    this.battle = new Battle({
      seed: run.seed,
      floor: run.floor,
      enemyId: run.enemyId,
      enemyLp: scaledEnemyLp(enemy, run.floor),
      player: { name: ch.name, lp: ch.lp, maxLp: ch.lp, energy: ch.energy, draw: ch.draw, deck: run.deck.map(getCardDef) },
    });
    this.view = new BattleView(app, this.battle, {
      play: (cmd) => this.play(cmd),
      endTurn: () => this.endTurn(),
      changePosition: (uid) => this.changePosition(uid),
      setAttackTarget: (uid, t) => this.setAttackTarget(uid, t),
      onGameOverAction: (a, picked) => this.onEnd(a, picked),
      rewardChoices: () => rollCardRewards(run.seed, run.floor, ch.pool, enemy.tier),
      loot: () => ({ ...rollLoot(run.seed, run.floor, enemy.tier), haveBlanks: run.blanks, haveShards: run.shards }),
    });
    app.world.addChild(this.view);
  }

  /** 보스전은 등장 컷씬을 먼저 재생한 뒤 진행 */
  start(): void {
    void this.view.playIntro().then(() => {
      if (!this.destroyed) void this.drain();
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.view.destroy();
  }

  /** 큐가 빌 때까지 액션을 하나씩 해결하며 연출을 기다린다 */
  async drain(): Promise<void> {
    if (this.draining) {
      this.pendingDrain = true;
      return;
    }
    this.draining = true;
    this.view.setBusy(true);
    try {
      do {
        this.pendingDrain = false;
        while (!this.battle.idle() && !this.destroyed) {
          const events = this.battle.step();
          if (events.length) await this.view.present(events);
        }
      } while (this.pendingDrain && !this.destroyed);
      this.recordDuelOnce();
    } catch (e) {
      console.error('[BattleScene] drain 오류', e);
      this.view.toast('내부 오류가 발생했습니다. 콘솔을 확인하세요.', 'bad');
    } finally {
      this.draining = false;
      if (!this.destroyed) {
        this.view.setBusy(false);
        this.view.reconcile(true);
      }
    }
  }

  /** 듀얼이 끝나면 덱의 각인 카드 통계를 도감에 남긴다 (한 번만) */
  private recordDuelOnce(): void {
    if (this.duelRecorded || !this.battle.isOver()) return;
    this.duelRecorded = true;
    recordDuel(this.run.deck, this.battle.state.stats.playsByCard, this.battle.state.winner === 'player');
  }

  private play(cmd: PlayCommand): boolean {
    const res = this.battle.playCard(cmd);
    if (!res.ok) {
      sound.play('error');
      this.view.toast(res.reason ?? '사용할 수 없습니다.', 'warn');
      return false;
    }
    void this.drain();
    return true;
  }

  private endTurn(): void {
    const res = this.battle.endTurn();
    if (!res.ok) {
      this.view.toast(res.reason ?? '', 'warn');
      return;
    }
    void this.drain();
  }

  private changePosition(uid: number): void {
    const res = this.battle.changePosition(uid);
    if (!res.ok) {
      sound.play('error');
      this.view.toast(res.reason ?? '', 'warn');
      return;
    }
    void this.drain();
  }

  private setAttackTarget(uid: number, t: AttackTarget | null): boolean {
    const res = this.battle.setAttackTarget(uid, t);
    if (!res.ok) {
      sound.play('error');
      this.view.toast(res.reason ?? '', 'warn');
      return false;
    }
    this.view.refreshInteractivity();
    return true;
  }

  // ───────────────────────── 디버그 ─────────────────────────

  debug(action: Action): void {
    this.battle.debug(action);
    void this.drain();
  }

  debugSetLp(side: Side, lp: number): void {
    this.debug({ t: 'debugSetLp', side, lp });
  }

  debugReveal(on: boolean): void {
    this.battle.state.revealEnemySets = on;
    this.view.reconcile(true);
  }

  isBusy(): boolean {
    return this.draining || !this.battle.acceptingInput();
  }

  /** 현재 턴을 자동 플레이 */
  async autoPlay(): Promise<void> {
    if (this.autoPlaying || !this.battle.acceptingInput()) return;
    this.autoPlaying = true;
    try {
      for (const _ of autoPlaySteps(this.battle)) await this.drain();
    } finally {
      this.autoPlaying = false;
    }
  }
}
