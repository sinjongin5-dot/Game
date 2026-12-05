import { defineConfig, type Plugin } from 'vite';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * virtual:glyphs — 소스 전체에서 사용된 한글/기호 문자를 빌드 타임에 수집한다.
 * 구글 웹폰트는 한글을 unicode-range 조각으로 나눠 제공하므로, 실제로 쓰는 글자만
 * 미리 로드해 두면 Pixi 캔버스 텍스트가 폴백 폰트로 그려지는 일을 막을 수 있다.
 */
function glyphsPlugin(): Plugin {
  const id = 'virtual:glyphs';
  const resolved = '\0' + id;
  const collect = (): string => {
    const chars = new Set<string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|json)$/.test(name)) {
          for (const ch of readFileSync(p, 'utf8')) if (/[ᄀ-ᇿ　-〿ㄱ-㆏가-힣一-鿿「」『』…·—→←⇄★♥]/u.test(ch)) chars.add(ch);
        }
      }
    };
    walk(join(process.cwd(), 'src'));
    return [...chars].sort().join('');
  };
  return {
    name: 'blankduel-glyphs',
    resolveId: (src) => (src === id ? resolved : null),
    load: (lid) => (lid === resolved ? `export default ${JSON.stringify(collect())};` : null),
    handleHotUpdate({ server }) {
      const mod = server.moduleGraph.getModuleById(resolved);
      if (mod) server.moduleGraph.invalidateModule(mod);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [glyphsPlugin()],
  server: { port: 5173, open: false },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          pixi: ['pixi.js'],
          gsap: ['gsap'],
        },
      },
    },
  },
});
