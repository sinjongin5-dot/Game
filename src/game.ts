/** 최상위 게임 컨트롤러: 화면 전환, 런 컨텍스트 관리 */
import { Rng, formatSeed, generateSeedCode } from './core/rng';
import { encounterForFloor } from './data/enemies';
import { getCharacter } from './data/characters';
import type { GameApp } from './render/app';
import { BattleScene, type RunContext } from './scenes/battleScene';
import { TitleScreen } from './scenes/titleScreen';
import { Emitter } from './core/emitter';
import gsap from 'gsap';
import { resetTimeScale } from './render/fx/timeScale';

export class Game {
  run: RunContext | null = null;
  battleScene: BattleScene | null = null;
  private title: TitleScreen | null = null;
  readonly events = new Emitter<{ sceneChanged: void }>();

  constructor(readonly app: GameApp) {}

  showTitle(): void {
    this.clear();
    const seed = generateSeedCode();
    this.title = new TitleScreen(this.app, seed, () => this.startRun(seed));
    this.app.world.addChild(this.title);
    this.events.emit('sceneChanged', undefined);
  }

  /**
   * 씬 정리. 진행 중이던 모든 트윈·지연 호출을 끊는다 — 그 완료를 기다리던 연출 코루틴은
   * 다시 깨어나지 않으므로, 연출 도중 씬을 바꿔도 파괴된 객체를 건드리지 않는다.
   */
  private clear(): void {
    gsap.globalTimeline.clear();
    resetTimeScale();
    this.title?.destroy();
    this.title = null;
    this.battleScene?.destroy();
    this.battleScene = null;
  }

  /** 새 런 시작 (마일스톤 4에서 맵/노드 구조로 확장) */
  startRun(seed: string = generateSeedCode(), characterId = 'inscriber', floor = 1): void {
    const ch = getCharacter(characterId);
    this.run = { seed: formatSeed(seed), floor, characterId, deck: [...ch.starterDeck], enemyId: '' };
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
    this.events.emit('sceneChanged', undefined);
  }

  private onBattleEnd(action: 'next' | 'retry' | 'newRun', picked?: string): void {
    if (!this.run) return;
    if (action === 'next') {
      if (picked) this.run.deck.push(picked);
      this.startBattle(this.run.floor + 1);
    }
    else if (action === 'retry') this.startBattle(this.run.floor, this.run.enemyId);
    else this.startRun();
  }
}
