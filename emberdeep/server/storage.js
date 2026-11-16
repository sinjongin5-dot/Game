// 저장소: data/ 폴더의 JSON 파일 (월드 변경분 + 플레이어)
'use strict';
const fs = require('fs');
const path = require('path');

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
  }
  read(name, def) {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8')); } catch (e) { return def; }
  }
  write(name, obj) {
    const f = path.join(this.dir, name);
    fs.writeFileSync(f + '.tmp', JSON.stringify(obj));
    fs.renameSync(f + '.tmp', f);
  }
  loadWorld(seed) {
    const w = this.read('world.json', null);
    if (w && typeof w.seed === 'number') return w;
    const s = Number.isFinite(+seed) && seed !== undefined && seed !== '' ? +seed | 0 : (Math.random() * 2147483647) | 0;
    return { seed: s, diffs: {} };
  }
  saveWorld(w) { this.write('world.json', w); }
  loadPlayers() { return this.read('players.json', {}); }
  savePlayers(p) { this.write('players.json', p); }
}

module.exports = Store;
