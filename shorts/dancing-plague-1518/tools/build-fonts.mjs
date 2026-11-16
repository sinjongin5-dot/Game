// 영상에 쓰는 폰트(woff2, OFL 라이선스)를 fonts/ 로 복사하고 fonts.css 를 만든다.
// 사용법: node tools/build-fonts.mjs <@fontsource가 설치된 node_modules 경로>
//   (npm i @fontsource/black-han-sans @fontsource/noto-sans-kr)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nm = process.argv[2];
if (!nm) { console.error('usage: node tools/build-fonts.mjs <node_modules>'); process.exit(1); }

const faces = [
  { pkg: 'black-han-sans', family: 'Black Han Sans', weight: 400 },
  { pkg: 'noto-sans-kr', family: 'Noto Sans KR', weight: 900 },
];
const LATIN = 'U+0000-00FF,U+2000-206F,U+20AC,U+2122';
const outDir = path.join(root, 'fonts');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

let css = '';
for (const f of faces) {
  const dir = path.join(nm, '@fontsource', f.pkg);
  for (const subset of ['korean', 'latin']) {
    const file = `${f.pkg}-${subset}-${f.weight}-normal.woff2`;
    fs.copyFileSync(path.join(dir, 'files', file), path.join(outDir, file));
    css += `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:block;` +
      `src:url(./${file}) format('woff2');${subset === 'latin' ? `unicode-range:${LATIN};` : ''}}\n`;
  }
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(outDir, `LICENSE-${f.pkg}.txt`));
}
fs.writeFileSync(path.join(outDir, 'fonts.css'), css);
console.log('fonts ready:', fs.readdirSync(outDir).join(', '));
