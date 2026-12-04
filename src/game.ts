/** 최상위 게임 컨트롤러: 화면 전환, 런 컨텍스트 관리 */
import { Rng, formatSeed, generateSeedCode } from './core/rng';
import { encounterForFloor } from './data/enemies';
import { getCharacter } from './data/characters';
import type { GameApp } from './render/app';
import { BattleScene, type RunContext } from './scenes/battleScene';
import { TitleScreen } from './scenes/titleScreen';
import { Emitter } from './core/emitter';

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

  private clear(): void {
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
    this.battleScene = new BattleScene(this.app, { ...run, deck: [...run.deck] }, (a) => this.onBattleEnd(a));
    this.battleScene.start();
    this.events.emit('sceneChanged', undefined);
  }

  private onBattleEnd(action: 'next' | 'retry' | 'newRun'): void {
    if (!this.run) return;
    if (action === 'next') this.startBattle(this.run.floor + 1);
    else if (action === 'retry') this.startBattle(this.run.floor, this.run.enemyId);
    else this.startRun();
  }
}
