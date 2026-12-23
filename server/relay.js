// FORMULA RUSH relay: room-based WebSocket fan-out. Knows nothing about the game; the host browser is the authority.
//   node server/relay.js            (PORT env, default 8787)   GET /health -> JSON
// Connect: ws(s)://host/r/CODE?role=host&key=SECRET | ws(s)://host/r/CODE?role=guest
// Frames  guest->server: raw payload.              server->guest: raw payload.
//         host->server : text "N|payload" ("*" = everyone) or binary [N, except, ...payload] (N 255 = everyone but `except`).
//         server->host : text "N|payload" or binary [N, ...payload].   Control from server: text "!{json}".
import http from 'http';
import { WebSocketServer } from 'ws';

const PORT = +(process.env.PORT || process.argv[2] || 8787);
const LIM = { perRoom: 10, rooms: 500, sockets: 3000, msg: 64 * 1024, guestRate: 250, hostRate: 1500, hostGrace: 20000, beat: 15000, backlog: 512 * 1024 };
const rooms = new Map(); // code -> { code, key, host, grace, guests: Map<n, ws> }
const started = Date.now();

const server = http.createServer((q, r) => {
  const p = (q.url || '/').split('?')[0];
  if (p === '/health' || p === '/') {
    r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    r.end(JSON.stringify({ ok: true, service: 'formula-rush-relay', rooms: rooms.size, sockets: wss.clients.size, uptime: Math.round((Date.now() - started) / 1000) }));
  } else r.writeHead(404).end();
});
const wss = new WebSocketServer({ server, maxPayload: LIM.msg, perMessageDeflate: false });

const ctl = (ws, o) => { if (ws && ws.readyState === 1) ws.send('!' + JSON.stringify(o)); };
const refuse = (ws, code) => { ctl(ws, { t: 'err', code }); setTimeout(() => ws.close(4000, code), 50); };
const put = (ws, d, bin) => {
  if (!ws || ws.readyState !== 1) return;
  if (ws.bufferedAmount > LIM.backlog) { ws.terminate(); return; }        // hopelessly slow reader
  if (bin && ws.bufferedAmount > 16 * 1024) return;                        // states are disposable
  ws.send(d, { binary: bin });
};
function closeRoom(room, code) {
  clearTimeout(room.grace); rooms.delete(room.code);
  for (const g of room.guests.values()) refuse(g, code);
  room.guests.clear();
}

wss.on('connection', (ws, req) => {
  ws.on('error', () => {});
  ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  let u; try { u = new URL(req.url, 'http://x'); } catch { ws.terminate(); return; }
  const m = /^\/(?:.*\/)?r\/([A-Z0-9]{4,12})$/.exec(u.pathname);
  if (!m) return refuse(ws, 'badurl');
  if (wss.clients.size > LIM.sockets) return refuse(ws, 'busy');
  const code = m[1], isHost = u.searchParams.get('role') === 'host', key = (u.searchParams.get('key') || '').slice(0, 64);
  let room = rooms.get(code), n = 0;

  if (isHost) {
    if (!key) return refuse(ws, 'badurl');
    if (room && room.key !== key) return refuse(ws, 'taken');
    if (!room) {
      if (rooms.size >= LIM.rooms) return refuse(ws, 'busy');
      rooms.set(code, room = { code, key, host: null, grace: 0, guests: new Map() });
    }
    clearTimeout(room.grace);
    const old = room.host; room.host = ws; if (old) old.terminate();
    ctl(ws, { t: 'open', peers: [...room.guests.keys()] });
  } else {
    if (!room || !room.host) return refuse(ws, 'nohost');
    if (room.guests.size >= LIM.perRoom) return refuse(ws, 'full');         // host seat + one spare for reconnects
    n = 1; while (room.guests.has(n)) n++;
    room.guests.set(n, ws);
    ctl(ws, { t: 'open' }); ctl(room.host, { t: 'peer', p: n, on: true });
  }

  let tokens = isHost ? LIM.hostRate * 2 : LIM.guestRate * 2, last = Date.now(), abuse = 0;
  const rate = isHost ? LIM.hostRate : LIM.guestRate;
  ws.on('message', (d, bin) => {
    const now = Date.now(); tokens = Math.min(rate * 2, tokens + (now - last) / 1000 * rate); last = now;
    if (tokens < 1) { if (++abuse > rate * 5) ws.close(4008, 'rate'); return; }
    tokens--;
    if (isHost) {
      if (room.host !== ws) return;
      if (bin) {
        if (d.length < 3) return;
        const to = d[0], ex = d[1], body = d.subarray(2);
        if (to === 255) { for (const [k, g] of room.guests) if (k !== ex) put(g, body, true); } else put(room.guests.get(to), body, true);
      } else {
        const s = d.toString(), i = s.indexOf('|'); if (i < 1 || i > 4) return;
        const to = s.slice(0, i), body = s.slice(i + 1);
        if (to === '!') { const g = room.guests.get(+body); if (g) g.close(4001, 'kick'); return; } // "!|N": drop guest N
        if (to === '*') for (const g of room.guests.values()) put(g, body, false); else put(room.guests.get(+to), body, false);
      }
    } else if (bin) put(room.host, Buffer.concat([Buffer.from([n]), d]), true);
    else put(room.host, n + '|' + d.toString(), false);
  });
  ws.on('close', () => {
    if (isHost) {
      if (room.host !== ws) return;
      room.host = null; room.grace = setTimeout(() => closeRoom(room, 'nohost'), LIM.hostGrace);
    } else if (room.guests.get(n) === ws) { room.guests.delete(n); ctl(room.host, { t: 'peer', p: n, on: false }); }
  });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, LIM.beat);
server.listen(PORT, () => console.log(`FORMULA RUSH relay na porta ${PORT} (/health)`));
