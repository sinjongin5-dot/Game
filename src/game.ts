/** 최상위 게임 컨트롤러: 화면 전환, 런 컨텍스트 관리 */
import type { Container } from 'pixi.js';
import { Rng, formatSeed, generateSeedCode } from './core/rng';
import { encounterForFloor, getEnemyDef } from './data/enemies';
import { getCharacter } from './data/characters';
import { rollLoot } from './data/rewards';
import type { GameApp } from './render/app';
import { BattleScene, type GameOverAction, type RunContext } from './scenes/battleScene';
import { TitleScreen } from './scenes/titleScreen';
import { InscriptionScreen } from './scenes/inscriptionScreen';
import { WorkshopHub } from './scenes/workshopHub';
import { CodexScreen } from './scenes/codexScreen';
import { recordInCodex } from './inscription/codex';
import type { Recipe } from './inscription/recipe';
import { Emitter } from './core/emitter';
import gsap from 'gsap';
import { resetTimeScale } from './render/fx/timeScale';

export type SceneName = 'title' | 'battle' | 'workshop' | 'sandbox' | 'codex';

/** 런 시작 시 지급하는 백지 카드 */
export const STARTING_BLANKS = 1;

export class Game {
  run: RunContext | null = null;
  battleScene: BattleScene | null = null;
  workshop: WorkshopHub | null = null;
  sceneName: SceneName = 'title';
  private scene: Container | null = null;
  readonly events = new Emitter<{ sceneChanged: void }>();

  constructor(readonly app: GameApp) {}

  private setScene(name: SceneName, c: Container): void {
    this.scene = c;
    this.sceneName = name;
    this.app.world.addChild(c);
    this.events.emit('sceneChanged', undefined);
  }

  showTitle(): void {
    this.clear();
    const seed = generateSeedCode();
    this.setScene(
      'title',
      new TitleScreen(this.app, seed, {
        start: () => this.startRun(seed),
        workshop: () => this.showSandbox(),
        codex: () => this.showCodex(),
      }),
    );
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
  }

  /** 새 런 시작 (마일스톤 4에서 맵/노드 구조로 확장) */
  startRun(seed: string = generateSeedCode(), characterId = 'inscriber', floor = 1): void {
    const ch = getCharacter(characterId);
    this.run = { seed: formatSeed(seed), floor, characterId, deck: [...ch.starterDeck], enemyId: '', blanks: STARTING_BLANKS, shards: 0 };
    this.startBattle(floor);
  }

  startBattle(floor: number, enemyId?: string): void {
    if (!this.run) this.startRun();
    const run = this.run!;
    run.floor = floor;
    const rng = new Rng(`${run.seed}|encounter|${floor}`);
    run.enemyId = enemyId ?? encounterForFloor(floor, (arr) => rng.pick(arr));
    this.clear();
    this.battleScene = new BattleScene(this.app, { ...run, deck: [...run.deck] }, (a, picked) => this.onBattleEnd(a, picked));
    this.battleScene.start();
    this.sceneName = 'battle';
    this.events.emit('sceneChanged', undefined);
  }

  /** 런 중 각인소 */
  showWorkshop(): void {
    if (!this.run) this.startRun();
    const run = this.run!;
    this.clear();
    const hub = new WorkshopHub(this.app, run, () => this.startBattle(run.floor + 1));
    this.workshop = hub;
    this.setScene('workshop', hub);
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

  private onBattleEnd(action: GameOverAction, picked?: string): void {
    const run = this.run;
    if (!run) return;
    if (action === 'next' || action === 'workshop') {
      if (picked) run.deck.push(picked);
      const loot = rollLoot(run.seed, run.floor, getEnemyDef(run.enemyId).tier);
      run.blanks += loot.blanks;
      run.shards += loot.shards;
      if (action === 'next') this.startBattle(run.floor + 1);
      else this.showWorkshop();
    } else if (action === 'retry') this.startBattle(run.floor, run.enemyId);
    else this.startRun();
  }
}
