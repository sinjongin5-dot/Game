/**
 * 웹폰트 로딩. 소스에서 수집한 글자(virtual:glyphs)로 필요한 한글 조각을 미리 받고,
 * 나중에 추가로 받은 조각이 생기면 화면의 모든 텍스트를 다시 그린다.
 */
import glyphs from 'virtual:glyphs';
import { Text, type Container } from 'pixi.js';

const ASCII = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~';

export const FONT_FACES = [
  { css: '400 16px "Black Han Sans"', korean: true },
  { css: '400 16px "Noto Sans KR"', korean: true },
  { css: '500 16px "Noto Sans KR"', korean: true },
  { css: '700 16px "Noto Sans KR"', korean: true },
  { css: '900 16px "Noto Sans KR"', korean: true },
  { css: '500 16px Orbitron', korean: false },
  { css: '700 16px Orbitron', korean: false },
  { css: '900 16px Orbitron', korean: false },
];

export async function loadFonts(timeoutMs = 8000): Promise<void> {
  const sample = ASCII + glyphs;
  const jobs = FONT_FACES.map((f) => document.fonts.load(f.css, f.korean ? sample : ASCII).catch(() => []));
  const timeout = new Promise<void>((r) => setTimeout(r, timeoutMs));
  await Promise.race([Promise.all(jobs).then(() => undefined), timeout]);
}

/** 동적으로 생긴 문자열(플레이어가 입력한 카드 이름 등)에 필요한 글자 조각 로드 */
export function ensureGlyphs(text: string): Promise<void> {
  return Promise.all(FONT_FACES.filter((f) => f.korean).map((f) => document.fonts.load(f.css, text).catch(() => []))).then(() => undefined);
}

/** 폰트 조각이 늦게 도착하면 스테이지의 모든 텍스트를 다시 렌더링 */
export function watchLateFonts(stage: Container): void {
  document.fonts.addEventListener('loadingdone', () => {
    const visit = (c: Container) => {
      if (c instanceof Text) c.style.update();
      for (const ch of c.children) visit(ch as Container);
    };
    visit(stage);
  });
}
