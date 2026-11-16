// 월드 생성 미리보기 (ASCII): node tools/preview.js [seed] [x0] [x1] [step]
const AF = require('../shared/core.js'); require('../shared/content.js'); require('../shared/world.js');
const seed = +(process.argv[2] || 12345), x0 = +(process.argv[3] || -60), x1 = +(process.argv[4] || 60), step = +(process.argv[5] || 1);
const w = new AF.World(seed);
const ch = { air: ' ', grass: '"', dirt: ':', stone: '#', deepslate: '%', log: '|', leaves: '*', coal_ore: 'c', iron_ore: 'i', ember_ore: 'E', bedrock: '=', ruin_brick: 'B', torch: 't', old_shrine: 'S', sand: '.' };
const cnt = {};
for (let y = 30; y < AF.WH; y += step) {
  let s = '';
  for (let x = x0; x < x1; x += step) { const b = AF.blocks[w.get(x, y)]; cnt[b.name] = (cnt[b.name] || 0) + 1; s += ch[b.name] || '?'; }
  console.log(s);
}
console.log(cnt);
