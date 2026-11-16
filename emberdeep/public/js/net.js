// 잿불 심연 — 네트워크 (WebSocket, JSON 메시지)
'use strict';
const Net = {
  ws: null,
  handlers: {},
  on(t, fn) { this.handlers[t] = fn; },
  connect(name, token) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    const ws = (this.ws = new WebSocket(url));
    ws.onopen = () => this.send({ t: 'join', name, token });
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      const h = this.handlers[m.t];
      if (h) h(m);
    };
    ws.onclose = () => { if (this.ws === ws) UI.disconnected(); };
    ws.onerror = () => {};
  },
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); },
};
