// 잿불 심연 (Emberdeep) 멀티플레이 서버
// 실행: node server.js   (설치할 패키지 없음, Node.js 18 이상)
// 접속: http://localhost:3000  /  같은 와이파이의 친구는 http://<이 컴퓨터 IP>:3000
// 환경 변수: PORT=3000  SEED=12345(새 월드 시드)  PVP=1(플레이어 간 공격 허용)  DATA_DIR=./data
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');
const AF = require('./shared/core.js');
const { attach } = require('./server/ws.js');
const { Game } = require('./server/game.js');
const Store = require('./server/storage.js');

const PORT = +process.env.PORT || 3000;
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json' };

const game = new Game(new Store(DATA_DIR), { pvp: process.env.PVP === '1', seed: process.env.SEED });

// ── HTTP: 정적 파일 + 상태 ──
const server = http.createServer((req, res) => {
  let u;
  try { u = decodeURIComponent(req.url.split('?')[0]); } catch (e) { res.writeHead(400); return res.end(); }
  if (u === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, players: [...game.players.values()].map((p) => p.name), enemies: game.enemies.size, seed: game.world.seed }));
  }
  let file;
  if (u === '/' || u === '/index.html') file = path.join(ROOT, 'public', 'index.html');
  else if (u.startsWith('/shared/')) file = path.join(ROOT, 'shared', path.basename(u));
  else file = path.join(ROOT, 'public', path.normalize(u));
  if (!file.startsWith(path.join(ROOT, 'public')) && !file.startsWith(path.join(ROOT, 'shared'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ── WebSocket ──
const conns = new Set();
attach(server, '/ws', (conn) => {
  conns.add(conn);
  conn.on('message', (m) => game.onMessage(conn, m));
  conn.on('close', () => { conns.delete(conn); game.leave(conn); });
});
setInterval(() => {
  for (const c of conns) { if (!c.alive) { c.close(); continue; } c.alive = false; c.ping(); }
}, 25000);

// ── 게임 루프 ──
let last = process.hrtime.bigint();
setInterval(() => {
  const now = process.hrtime.bigint();
  const dt = Math.min(0.1, Number(now - last) / 1e9);
  last = now;
  try { game.tick(dt); } catch (e) { console.error('틱 오류:', e); }
}, 1000 / AF.TICK);

server.listen(PORT, () => {
  console.log('══════════════════════════════════════');
  console.log('  잿불 심연 (Emberdeep) 서버 실행 중');
  console.log('══════════════════════════════════════');
  console.log(`  이 컴퓨터:   http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) {
    if (n.family === 'IPv4' && !n.internal) console.log(`  같은 와이파이: http://${n.address}:${PORT}`);
  }
  console.log(`  월드 시드: ${game.world.seed}   PvP: ${game.pvp ? '켜짐' : '꺼짐'}   저장 위치: ${DATA_DIR}`);
  console.log('  명령어: help');
});

// ── 콘솔 명령 ──
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const [cmd, ...rest] = line.trim().split(/\s+/);
  const arg = rest.join(' ');
  const find = (n) => [...game.players.values()].find((p) => p.name === n);
  switch (cmd) {
    case 'help':
      console.log('players | say <메시지> | save | give <이름> <아이템id> [개수] | embers <이름> <양> | time <0~1> | items');
      console.log('tp <이름> <타일x> <타일y> | tp <이름> boss | spawn <적id> <이름> | enemies');
      break;
    case 'players':
      console.log([...game.players.values()].map((p) => `${p.id}:${p.name} (${Math.floor(p.x / 16)},${Math.floor(p.y / 16)}) HP ${p.d.hp}`).join('\n') || '(없음)');
      break;
    case 'say': game.system(`[서버] ${arg}`); break;
    case 'save': game.save(); console.log('저장 완료'); break;
    case 'items': console.log(Object.keys(AF.items).join(', ')); break;
    case 'give': {
      const p = find(rest[0]);
      if (!p || !AF.items[rest[1]]) { console.log('사용법: give <이름> <아이템id> [개수]'); break; }
      AF.invAdd(p.d.inv, rest[1], +rest[2] || 1); p.dirty = true; console.log('지급 완료');
      break;
    }
    case 'embers': {
      const p = find(rest[0]);
      if (!p) { console.log('사용법: embers <이름> <양>'); break; }
      p.d.embers += +rest[1] || 0; p.dirty = true; console.log('지급 완료');
      break;
    }
    case 'enemies': console.log(Object.keys(AF.enemies).join(', ')); break;
    case 'tp': {
      const p = find(rest[0]);
      if (!p) { console.log('사용법: tp <이름> <타일x> <타일y>  또는  tp <이름> boss'); break; }
      let tx = +rest[1], ty = +rest[2];
      if (rest[1] === 'boss') { tx = AF.ARENA.x - 6; ty = game.world.tunnelY(tx); }
      if (!Number.isFinite(tx)) { console.log('좌표가 필요합니다'); break; }
      if (!Number.isFinite(ty)) ty = game.world.surfaceY(tx) - 1;
      p.x = tx * 16 + 3; p.y = (ty + 1) * 16 - 28 - 0.01; // ty = 발이 놓일 타일 행
      game.send(p, { t: 'pos', x: p.x, y: p.y });
      console.log(`${p.name} → (${tx}, ${ty})`);
      break;
    }
    case 'spawn': {
      const p = find(rest[1]);
      if (!p || !AF.enemies[rest[0]]) { console.log('사용법: spawn <적id> <이름>   (적 목록: enemies)'); break; }
      const def = AF.enemies[rest[0]];
      game.spawnEnemy(rest[0], p.x + p.f * 70, p.y + 28 - def.h);
      console.log('소환 완료');
      break;
    }
    case 'time': game.time = AF.clamp(+arg || 0, 0, 0.999); console.log('시간 변경'); break;
    case '': break;
    default: console.log('알 수 없는 명령. help 를 입력하세요.');
  }
});

function shutdown() {
  try { game.save(); console.log('\n월드 저장 완료. 종료합니다.'); } catch (e) { console.error(e); }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
