/** 엔트리: 폰트 → Pixi → 에셋 매니페스트 → 사운드 → 타이틀 */
import { GameApp } from './render/app';
import { initCardArt } from './render/cardArt';
import { loadManifest } from './core/assets';
import { sound } from './audio/sound';
import { Game } from './game';
import { DebugPanel } from './ui/debugPanel';
import { loadFonts, watchLateFonts } from './core/fonts';

async function boot(): Promise<void> {
  const boot = document.getElementById('boot-screen')!;
  try {
    await loadFonts();
    const app = new GameApp();
    await app.init(document.getElementById('game-root')!);
    watchLateFonts(app.app.stage);
    initCardArt(app.app.renderer);
    await loadManifest();
    sound.init();
    const game = new Game(app);
    new DebugPanel(game);
    game.showTitle();
    (window as unknown as { __game: Game }).__game = game;
    boot.classList.add('hidden');
    setTimeout(() => boot.remove(), 800);
  } catch (e) {
    console.error(e);
    const msg = document.createElement('div');
    msg.className = 'boot-error';
    msg.textContent = `초기화 실패: ${(e as Error).message}\nWebGL을 지원하는 브라우저인지 확인해 주세요.`;
    boot.appendChild(msg);
  }
}

void boot();
