// 최소 WebSocket 서버 구현 (RFC 6455, 텍스트 프레임) — 외부 패키지 없이 동작
'use strict';
const crypto = require('crypto');
const { EventEmitter } = require('events');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG = 1 << 20;

class Conn extends EventEmitter {
  constructor(sock, ip) {
    super();
    this.sock = sock;
    this.ip = ip;
    this.alive = true;
    this.open = true;
    let buf = Buffer.alloc(0), frag = [];
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 2) {
        const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (len > MAX_MSG) return this.close();
        const mOff = off;
        if (masked) off += 4;
        if (buf.length < off + len) return;
        const data = Buffer.from(buf.subarray(off, off + len));
        if (masked) for (let i = 0; i < len; i++) data[i] ^= buf[mOff + (i & 3)];
        buf = buf.subarray(off + len);
        if (op === 8) return this.close();
        if (op === 9) { this.frame(data, 0x0a); continue; }
        if (op === 10) { this.alive = true; continue; }
        if (op === 1 || op === 0) {
          frag.push(data);
          if (fin) {
            const txt = Buffer.concat(frag).toString('utf8');
            frag = [];
            let m;
            try { m = JSON.parse(txt); } catch (e) { continue; }
            this.alive = true;
            try { this.emit('message', m); } catch (e) { console.error('메시지 처리 오류:', e); }
          }
        }
      }
    });
    const bye = () => { if (!this.open) return; this.open = false; this.emit('close'); };
    sock.on('close', bye);
    sock.on('error', bye);
  }
  frame(data, op = 0x01) {
    const sock = this.sock;
    if (sock.destroyed) return;
    // 느린 클라이언트가 메모리를 잡아먹지 않게 끊는다
    if (sock.writableLength > 8 * 1024 * 1024) return this.close();
    const len = data.length;
    let head;
    if (len < 126) head = Buffer.from([0x80 | op, len]);
    else if (len < 65536) head = Buffer.from([0x80 | op, 126, len >> 8, len & 255]);
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    sock.write(Buffer.concat([head, data]));
  }
  send(obj) { if (this.open) this.frame(Buffer.from(JSON.stringify(obj))); }
  sendRaw(str) { if (this.open) this.frame(Buffer.from(str)); }
  ping() { if (this.open) this.frame(Buffer.alloc(0), 0x09); }
  close() {
    if (!this.sock.destroyed) { try { this.frame(Buffer.alloc(0), 0x08); } catch (e) { /* 무시 */ } this.sock.end(); this.sock.destroy(); }
  }
}

function attach(server, path, onConn) {
  server.on('upgrade', (req, sock) => {
    if (req.url.split('?')[0] !== path || !req.headers['sec-websocket-key']) return sock.destroy();
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
    onConn(new Conn(sock, ip), req);
  });
}

module.exports = { attach };
