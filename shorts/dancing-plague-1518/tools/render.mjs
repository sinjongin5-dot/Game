// index.html 을 프레임 단위로 캡처한다.
// 사용법:
//   node tools/render.mjs stills <outDir> 0.3 1.2 5 ...   (지정한 시각의 스틸컷)
//   node tools/render.mjs frames <outDir> [from] [to]     (30fps 프레임, 범위 생략 시 전체)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [mode, outDir, ...rest] = process.argv.slice(2);
const FPS = 30, DUR = 30;
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on('pageerror', e => { console.error('PAGE ERROR', e.message); });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console:', m.text()); });
await page.goto(pathToFileURL(path.join(root, 'index.html')).href + '?render=1');
await page.evaluate(() => window.ready);

const shot = async (t, file) => {
  await page.evaluate(tt => window.renderFrame(tt), t);
  const b64 = await page.evaluate(() => document.getElementById('c').toDataURL('image/png').split(',')[1]);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
};

if (mode === 'stills') {
  for (const s of rest) await shot(parseFloat(s), path.join(outDir, `t${parseFloat(s).toFixed(2).padStart(5, '0')}.png`));
} else {
  const total = FPS * DUR;
  const from = parseInt(rest[0] ?? '0', 10), to = parseInt(rest[1] ?? String(total), 10);
  for (let i = from; i < to; i++) {
    await shot(i / FPS, path.join(outDir, `f${String(i).padStart(4, '0')}.png`));
    if (i % 90 === 0) console.log(`frame ${i}/${total}`);
  }
}
await browser.close();
