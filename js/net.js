// Multiplayer: private rooms, star topology (host browser is the authority for lobby, start, bots and relaying).
// Lobby/start/events travel on a reliable channel, ship states on an unreliable one. Everything received is sanitised.
import { CLASSES, PILOTS, DEFAULT_LOOK } from './config.js';

const VERSION = 1, ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', PREFIX = 'frng-';
const HARD_MAX = 10, SLOT_MS = 45000, SILENCE_MS = 12000, START_MS = 5000, GO_MS = 4000, BARRIER_MS = 12000, LOG_MAX = 60;
const TEXT = {
  nohost: 'Sala não encontrada. Confira o código com o anfitrião.', full: 'A sala está cheia.',
  racing: 'Corrida em andamento nesta sala. Tente de novo quando ela terminar.', banned: 'O anfitrião removeu você desta sala.',
  version: 'Versões diferentes do jogo. Recarregue a página nos dois aparelhos.', replaced: 'Esta sala foi aberta em outra aba.',
  taken: 'Este código já está em uso. Tente criar a sala de novo.', timeout: 'A conexão não respondeu. A rede pode estar bloqueando partidas online.',
  p2p: 'Achamos a sala, mas a conexão direta falhou. A rede pode bloquear WebRTC; tente outra rede ou use um relay.',
  artifact: 'O multiplayer não está disponível nesta página do claude.ai. Use a versão hospedada do jogo.', signal: 'Sem acesso ao servidor de salas. Verifique sua internet.', nolib: 'Este navegador não oferece conexão para multiplayer.',
  badurl: 'Endereço de relay inválido.', busy: 'O servidor de salas está lotado. Tente mais tarde.', badcode: 'Código inválido. São 6 letras e números.',
  end: 'O anfitrião encerrou a sala.', lost: 'A conexão com o anfitrião foi perdida.', cancel: 'Conexão cancelada.',
};
const fail = code => Object.assign(new Error(TEXT[code] || TEXT.lost), { code });
const wait = ms => new Promise(r => setTimeout(r, ms));
const rnd = (n, abc = ALPHA) => { const b = crypto.getRandomValues(new Uint32Array(n)); let s = ''; for (const v of b) s += abc[v % abc.length]; return s; };
const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { /* storage blocked */ } return null; };
const lstore = k => { try { return localStorage.getItem(k); } catch { return null; } };

/* ---------- sanitising ---------- */
const num = (v, lo, hi, d = 0) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const int = (v, lo, hi, d = 0) => Math.round(num(v, lo, hi, d));
const cleanText = (v, max, d = '') => { const s = typeof v === 'string' ? v.slice(0, 200).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim() : ''; return [...s].slice(0, max).join('') || d; };
const color = (v, d) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d;
const isId = v => typeof v === 'string' && /^[\w-]{1,16}$/.test(v);
export function cleanLook(l) {
  const D = DEFAULT_LOOK; l = l && typeof l === 'object' ? l : {};
  return { cls: Object.hasOwn(CLASSES, l.cls) ? l.cls : D.cls, color: color(l.color, D.color), color2: color(l.color2, D.color2), glow: color(l.glow, D.glow),
    livery: int(l.livery, 0, 4, D.livery), trail: int(l.trail, 0, 4), nitroFx: int(l.nitroFx, 0, 3), plate: cleanText(l.plate, 14, D.plate), number: int(l.number, 0, 99, D.number), pilot: int(l.pilot, 0, PILOTS.length - 1) };
}
const prim = v => typeof v === 'boolean' ? v : typeof v === 'number' ? (Number.isFinite(v) ? v : undefined) : typeof v === 'string' ? cleanText(v, 32) : undefined;
function cleanConfig(c, base = { trackId: '', laps: 3, mode: 'race', total: 8, bots: 0, level: 2 }) {
  const o = { ...base }; if (!c || typeof c !== 'object') return o;
  for (const k of Object.keys(c).slice(0, 20)) {
    if (!/^[a-zA-Z]\w{0,15}$/.test(k) || k === 'constructor') continue;
    if (k === 'trackId' || k === 'mode') { if (isId(c[k])) o[k] = c[k]; }
    else if (k === 'laps') o.laps = int(c.laps, 1, 20, o.laps); else if (k === 'total') o.total = int(c.total, 1, HARD_MAX, o.total);
    else if (k === 'bots') o.bots = int(c.bots, 0, HARD_MAX - 1, o.bots); else if (k === 'level') o.level = int(c.level, 0, 4, o.level);
    else { const v = prim(c[k]); if (v !== undefined && (k in o || Object.keys(o).length < 16)) o[k] = v; }
  }
  return o;
}
function cleanData(v, depth = 0) { // event payloads: plain JSON, shallow, bounded
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return v.slice(0, 200);
  if (typeof v !== 'object' || depth > 8) return null;
  if (Array.isArray(v)) return v.slice(0, 128).map(x => cleanData(x, depth + 1));
  const o = {}; for (const k of Object.keys(v).slice(0, 48)) if (k !== '__proto__' && k.length <= 32) o[k] = cleanData(v[k], depth + 1); return o;
}
const cleanPlayer = p => ({ id: p.id, name: cleanText(p.name, 16, 'PILOTO'), look: cleanLook(p.look), ready: !!p.ready, isHost: !!p.isHost, ping: int(p.ping, 0, 9999), connected: !!p.connected });

/* ---------- ship state codec: 43 bytes per ship ---------- */
const HEAD = 12, SHIP = 43;
const at3 = (p, i) => (Array.isArray(p) || ArrayBuffer.isView(p) ? p[i] : p && (i === 0 ? p.x : i === 1 ? p.y : i === 2 ? p.z : p.w)) || 0;
const i16 = v => Math.max(-32767, Math.min(32767, Math.round(v) || 0));
function encode(list, idx, rid, pid, t) {
  const n = Math.min(list.length, 32), b = new Uint8Array(HEAD + SHIP * n), d = new DataView(b.buffer);
  b[0] = 1; b[1] = rid; b[2] = pid; b[3] = n; d.setFloat64(4, t);
  for (let k = 0, o = HEAD; k < n; k++, o += SHIP) {
    const s = list[k]; b[o] = idx.get(s.id); d.setUint32(o + 1, s.flags >>> 0);
    for (let i = 0; i < 3; i++) { d.setFloat32(o + 5 + i * 4, at3(s.pos, i)); d.setInt16(o + 25 + i * 2, i16(at3(s.vel, i) * 100)); }
    for (let i = 0; i < 4; i++) d.setInt16(o + 17 + i * 2, i16(at3(s.quat, i) * 32767));
    d.setFloat32(o + 31, s.s || 0); d.setInt16(o + 35, i16((s.x || 0) * 100)); d.setInt8(o + 37, Math.max(-128, Math.min(127, s.lap | 0)));
    b[o + 38] = Math.round(num(s.energy, 0, 100) * 2.5); d.setUint32(o + 39, num(s.score, 0, 4294967295) >>> 0);
  }
  return b;
}
function decode(b, ids, rid, rx) { // -> null on anything malformed
  if (b.length < HEAD || b[0] !== 1 || b[1] !== rid || b.length !== HEAD + SHIP * b[3]) return null;
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), t = d.getFloat64(4), ships = [];
  if (!Number.isFinite(t)) return null;
  for (let k = 0, o = HEAD; k < b[3]; k++, o += SHIP) {
    const id = ids[b[o]]; if (id === undefined) return null;
    const s = { id, t, rx, pos: [0, 0, 0], quat: [0, 0, 0, 1], vel: [0, 0, 0], s: 0, x: 0, lap: 0, flags: d.getUint32(o + 1), energy: 0, score: 0 };
    for (let i = 0; i < 3; i++) { const v = d.getFloat32(o + 5 + i * 4); if (!(Math.abs(v) < 1e5)) return null; s.pos[i] = v; s.vel[i] = d.getInt16(o + 25 + i * 2) / 100; }
    let l = 0; for (let i = 0; i < 4; i++) { s.quat[i] = d.getInt16(o + 17 + i * 2) / 32767; l += s.quat[i] ** 2; }
    if (l < .5) return null; l = 1 / Math.sqrt(l); for (let i = 0; i < 4; i++) s.quat[i] *= l;
    s.s = d.getFloat32(o + 31); if (!(Math.abs(s.s) < 1e6)) return null;
    s.x = d.getInt16(o + 35) / 100; s.lap = d.getInt8(o + 37); s.energy = Math.min(100, b[o + 38] / 2.5); s.score = d.getUint32(o + 39); ships.push(s);
  }
  return { t, ships };
}

/* ---------- transports: open(code, asHost) / send(peer|null, string|Uint8Array, reliable, except) / drop(peer) / close() ----------
   callbacks: onPeer(peer, on), onMessage(peer, data), onDown(code), onInfo(code). On a guest the only peer is 'h'. `mesh`: states reach everybody directly. */
class PeerTransport { // WebRTC through PeerJS; signalling by the free public 0.peerjs.com (or ?peer=host:port, a PeerServer of yours)
  constructor(o) { this.name = 'webrtc'; this.o = o; this.links = new Map(); this.n = 0; }
  options() { const m = /^([\w.-]+)(?::(\d+))?$/.exec(this.o.peerServer || ''); return m ? { debug: 0, host: m[1], port: +(m[2] || 443), path: '/', secure: !m[2] || m[2] === '443' } : { debug: 0 }; }
  open(code, asHost) {
    const Peer = globalThis.Peer; if (!Peer || !globalThis.RTCPeerConnection) return Promise.reject(fail('nolib'));
    return new Promise((ok, no) => {
      let done = false, found = false; const id = PREFIX + code;
      const end = e => { if (done) return; done = true; clearTimeout(tm); if (e) { this.close(); no(fail(e)); } else ok(); };
      const tm = setTimeout(() => end(found ? 'p2p' : 'signal'), 20000); setTimeout(() => { if (!found) end('signal'); }, 9000);
      const peer = this.peer = asHost ? new Peer(id, this.options()) : new Peer(this.options());
      peer.on('open', () => {
        this.back = 0; if (asHost) return end(); if (done || this.conn) return;
        found = true; this.conn = peer.connect(id, { reliable: true, serialization: 'raw' }); this.wire('h', this.conn, () => end(), () => end('p2p'));
      });
      if (asHost) peer.on('connection', c => { if (this.links.size > HARD_MAX + 4) { c.close(); return; } this.wire(++this.n, c); });
      peer.on('error', e => {
        const m = { 'unavailable-id': 'taken', 'peer-unavailable': 'nohost', 'browser-incompatible': 'nolib', webrtc: 'p2p' };
        if (!done) end(m[e.type] || 'signal');
      });
      // a phone freezes the page while the host is in another app sending the link: get back on the signalling server at once
      if (asHost && globalThis.document) {
        const back = () => { if (document.hidden || this.closed || !done || peer.destroyed) return; try { if (!peer.disconnected && peer.socket?._socket?.readyState !== 1) peer.disconnect(); if (peer.disconnected) { this.back = 0; peer.reconnect(); } } catch { /* the backoff below retries */ } };
        for (const [t, n] of [[document, 'visibilitychange'], [globalThis, 'pageshow'], [globalThis, 'online']]) t.addEventListener(n, () => setTimeout(back, 60));
      }
      peer.on('disconnected', () => { // signalling lost: live data channels are unaffected, the host just needs to be findable again
        if (this.closed || !asHost || !done) return;
        this.back = Math.min(15000, (this.back || 500) * 2); setTimeout(() => { if (!this.closed && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch { /* retried by next event */ } }, this.back);
      });
    });
  }
  wire(key, conn, up, dead) {
    const L = { conn, fast: null, on: false };
    conn.on('open', () => {
      if (this.closed) return; L.on = true; this.links.set(key, L);
      try { // PeerJS "unreliable" is only unordered, so states get their own no-retransmit channel (negotiated: no extra signalling)
        const f = conn.peerConnection.createDataChannel('fr-state', { negotiated: true, id: 777, ordered: false, maxRetransmits: 0 });
        f.binaryType = 'arraybuffer'; f.onmessage = e => { if (L.on) this.onMessage(key, typeof e.data === 'string' ? e.data : new Uint8Array(e.data)); }; L.fast = f;
      } catch { L.fast = null; }
      this.onPeer(key, true); up && up();
    });
    conn.on('data', d => { if (L.on) this.onMessage(key, typeof d === 'string' ? d : d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : ''); });
    const gone = () => { dead && dead(); if (!L.on) return; L.on = false; if (this.links.get(key) === L) this.links.delete(key); if (!this.closed) { this.onPeer(key, false); if (key === 'h') this.onDown('lost'); } };
    conn.on('close', gone); conn.on('error', gone);
  }
  send(to, data, reliable, except) {
    for (const [k, L] of to === null ? this.links : [[to, this.links.get(to)]]) {
      if (!L || k === except) continue;
      const f = L.fast; try {
        if (!reliable && f && f.readyState === 'open') { if (f.bufferedAmount < 16384) f.send(data); }
        else if (L.conn.dataChannel?.readyState === 'open' && (reliable || L.conn.dataChannel.bufferedAmount < 16384)) L.conn.dataChannel.send(data);
      } catch { /* channel closing */ }
    }
  }
  drop(k) { const L = this.links.get(k); if (L) { L.on = false; this.links.delete(k); setTimeout(() => L.conn.close(), 200); } }
  close() { this.closed = true; try { this.peer && this.peer.destroy(); } catch { /* already gone */ } this.links.clear(); }
}

class RelayTransport { // server/relay.js
  constructor(o) { this.name = 'relay'; this.url = o.relay; this.key = rnd(24); this.peers = new Set(); }
  open(code, asHost) {
    this.code = code; this.host = asHost;
    let base; try { base = new URL(this.url); if (!/^wss?:$/.test(base.protocol)) throw 0; } catch { return Promise.reject(fail('badurl')); }
    const url = base.origin + base.pathname.replace(/\/$/, '') + '/r/' + code + (asHost ? '?role=host&key=' + this.key : '?role=guest');
    return new Promise((ok, no) => {
      let up = false, err = ''; let ws; try { ws = new WebSocket(url); } catch { return no(fail('badurl')); }
      this.ws = ws; ws.binaryType = 'arraybuffer';
      const tm = setTimeout(() => { err = 'signal'; ws.close(); no(fail(err)); }, 20000);
      ws.onmessage = e => {
        if (this.ws !== ws || this.closed) return; const d = e.data;
        if (typeof d !== 'string') { const b = new Uint8Array(d); if (asHost) this.onMessage(b[0], b.subarray(1)); else this.onMessage('h', b); return; }
        if (d[0] === '!') {
          let m; try { m = JSON.parse(d.slice(1)); } catch { return; }
          if (m.t === 'open') { up = true; clearTimeout(tm); ok(); if (asHost) { for (const p of [...this.peers]) if (!m.peers.includes(p)) this.gone(p); } }
          else if (m.t === 'err') { err = m.code; }
          else if (m.t === 'peer') { if (m.on) { this.peers.add(m.p); this.onPeer(m.p, true); } else this.gone(m.p); }
          return;
        }
        if (asHost) { const i = d.indexOf('|'); this.onMessage(+d.slice(0, i), d.slice(i + 1)); } else this.onMessage('h', d);
      };
      ws.onclose = () => {
        clearTimeout(tm); if (this.closed || this.ws !== ws) return;
        if (!up) return no(fail(err || 'signal'));
        if (asHost) this.revive(); else this.onDown(err || 'lost');
      };
    });
  }
  gone(p) { if (this.peers.delete(p)) this.onPeer(p, false); }
  async revive() { // the relay keeps the room for 20 s
    this.onInfo('host-retry');
    for (let i = 0; i < 8 && !this.closed; i++) { await wait(400 + i * 600); if (this.closed) return; try { await this.open(this.code, true); this.onInfo('host-back'); return; } catch { /* next try */ } }
    if (!this.closed) this.onDown('lost');
  }
  send(to, data, reliable, except) {
    const ws = this.ws; if (!ws || ws.readyState !== 1 || (!reliable && ws.bufferedAmount > 16384)) return;
    if (!this.host) { ws.send(data); return; }
    if (typeof data === 'string') { ws.send((to === null ? '*' : to) + '|' + data); return; }
    const b = new Uint8Array(data.length + 2); b[0] = to === null ? 255 : to; b[1] = except || 0; b.set(data, 2); ws.send(b);
  }
  drop(p) { if (this.peers.delete(p)) setTimeout(() => { if (this.ws?.readyState === 1) this.ws.send('!|' + p); }, 200); }
  close() { this.closed = true; if (this.ws) this.ws.close(); }
}

// Shared-medium transports (everybody hears everything, messages may vanish): adds addressing, acks, ordering, resends and chunking.
class BusTransport {
  constructor(name, bus, o = {}) { this.name = name; this.bus = bus; this.mesh = !!bus.sendState; this.me = rnd(10); this.links = new Map(); this.loss = o.loss || 0; }
  emit(m) { m.f = this.me; if (this.loss && Math.random() < this.loss) return; this.bus.emit(m); }
  async open(code, asHost) {
    this.host = asHost; await this.bus.open(code);
    if (this.closed) { this.bus.close(); throw fail('cancel'); }
    this.bus.onObj = (m, label) => this.recv(m, label);
    this.bus.onState = (bytes, label) => { if (this.closed) return; for (const [k, L] of this.links) if (L.label === label) return this.onMessage(k, bytes); if (!asHost && this.links.size) this.onMessage('h', bytes); };
    this.bus.onGone = label => { for (const [k, L] of this.links) if (L.label === label) this.lose(k); };
    this.timer = setInterval(() => this.tick(), 100);
    if (asHost) return;
    await new Promise((ok, no) => {
      let n = 0; const iv = setInterval(() => { if (this.closed || ++n > (this.bus.tries || 6)) { clearInterval(iv); this.close(); no(fail('nohost')); } else this.emit({ to: 'h', j: 1 }); }, 500);
      this.joined = () => { clearInterval(iv); ok(); }; this.emit({ to: 'h', j: 1 });
    });
  }
  link(id, label) { return { id, label, out: 0, sent: new Map(), exp: 1, buf: new Map(), part: '', ack: false }; }
  recv(m, label) {
    if (this.closed || !m || typeof m !== 'object' || typeof m.f !== 'string' || m.f === this.me || m.f.length > 16) return;
    if (m.to !== this.me && m.to !== '*' && !(m.to === 'h' && this.host)) return;
    if (this.host && m.j) {
      let L = this.links.get(m.f);
      if (!L) { if (this.links.size > HARD_MAX + 4) return; this.links.set(m.f, L = this.link(m.f, label)); this.onPeer(m.f, true); }
      if (L.label === label) this.emit({ to: m.f, w: 1 }); return;
    }
    if (!this.host && m.w && this.joined) { if (!this.links.size) { this.links.set('h', this.link(m.f, label)); this.onPeer('h', true); this.joined(); } return; }
    const k = this.host ? m.f : 'h', L = this.links.get(k); if (!L || L.id !== m.f || L.label !== label) return;
    if (m.x) return this.lose(k, m.to === '*' ? 'end' : 'lost');
    if (m.b instanceof Uint8Array) return this.onMessage(k, m.b);
    if (typeof m.u === 'string') return this.onMessage(k, m.u);
    if (Number.isInteger(m.a)) { for (const q of L.sent.keys()) if (q <= m.a) L.sent.delete(q); return; }
    if (Number.isInteger(m.q) && typeof m.d === 'string') {
      L.ack = true; if (m.q < L.exp || m.q > L.exp + 256) return; L.buf.set(m.q, m);
      for (let n; (n = L.buf.get(L.exp));) { L.buf.delete(L.exp++); L.part += n.d; if (L.part.length > 65536) L.part = ''; if (!n.m) { const s = L.part; L.part = ''; this.onMessage(k, s); } }
    }
  }
  lose(k, code = 'lost') { if (!this.links.delete(k) || this.closed) return; this.onPeer(k, false); if (!this.host) this.onDown(code); }
  tick() {
    const now = performance.now();
    for (const [k, L] of this.links) {
      if (L.ack) { L.ack = false; this.emit({ to: L.id, a: L.exp - 1 }); }
      let n = 0; for (const e of L.sent.values()) { if (now - e.at > 20000 && e.tries > 8) { this.lose(k); break; } if (now - e.last > 500 + e.tries * 100) { e.last = now; e.tries++; this.emit({ ...e.m }); if (++n > 3) break; } }
    }
  }
  send(to, data, reliable, except) {
    if (typeof data !== 'string' && this.mesh) { this.bus.sendState(data); return; }
    for (const [k, L] of to === null ? this.links : [[to, this.links.get(to)]]) {
      if (!L || k === except) continue;
      if (typeof data !== 'string') this.emit({ to: L.id, b: data }); else if (!reliable) this.emit({ to: L.id, u: data });
      else for (let i = 0; i < data.length || i === 0; i += 1200) {
        const m = { to: L.id, q: ++L.out, d: data.slice(i, i + 1200) }; if (i + 1200 < data.length) m.m = 1;
        const now = performance.now(); L.sent.set(m.q, { m, at: now, last: now, tries: 0 }); this.emit({ ...m });
      }
    }
  }
  drop(k) { const L = this.links.get(k); if (!L) return; setTimeout(() => { this.emit({ to: L.id, x: 1 }); this.links.delete(k); }, 1500); } // time for resends of the last message
  close() { // the medium may drop the goodbye, so repeat it a little
    if (this.closed) return; this.closed = true; clearInterval(this.timer); if (!this.bus.onObj) { this.bus.close(); return; }
    let n = 0; const bye = () => { if (this.links.size) this.emit({ to: this.host ? '*' : 'h', x: 1 }); if (++n < 4 && this.links.size) setTimeout(bye, 120); else this.bus.close(); }; bye();
  }
}
const localBus = () => ({ // tabs of the same browser (?net=local), used by tests; ?loss=0.2 simulates drops
  tries: 4, async open(code) { if (!globalThis.BroadcastChannel) throw fail('nolib'); this.c = new BroadcastChannel(PREFIX + code); this.c.onmessage = e => this.onObj && this.onObj(e.data, 'bc'); },
  emit(m) { this.c.postMessage(m); }, close() { const c = this.c; setTimeout(() => c && c.close(), 50); },
});
// EXPERIMENTAL: page published as a claude.ai artifact, where WebRTC/WebSocket are blocked. Written from the documented `room` capability
// (contract 0.2.x); exercised only against a mock. The artifact must declare {room:{topics:{fr:"interact"}}} or only editors can send.
// Moments (4 KiB, ~40/s, may drop) carry lobby/events; ship states use presence, which is latest-value-wins and meant for high rates.
const claudeBus = room => ({
  tries: 12,
  async open(code) {
    try { this.r = await room.join(PREFIX + code.toLowerCase()); } catch (e) { throw fail(e && e.code === 'not_permitted' ? 'nolib' : 'signal'); }
    const r = this.r, seen = new Map();
    r.on('fr', m => { if (m && !m.sameTab) this.onObj && this.onObj(m.data !== undefined ? m.data : m, m.peer || 'room'); }, () => this.dead());
    r.onPeers(c => {
      for (const p of [...(c.joined || []), ...(c.updated || [])]) {
        const s = p.presence && p.presence.s; if (p.sameTab || typeof s !== 'string' || s.length > 3000 || seen.get(p.peer) === s) continue; seen.set(p.peer, s);
        let b; try { const t = atob(s); b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); } catch { continue; }
        this.onState && this.onState(b, p.peer);
      }
      for (const p of c.left || []) { seen.delete(p.peer); this.onGone && this.onGone(p.peer); }
    }, () => this.dead());
  },
  dead() { if (this.onDead) this.onDead(); },
  emit(m) { this.r.emit('fr', m).catch(() => {}); },
  sendState(b) { const n = performance.now(); if (n - (this.last || 0) < 75) return; this.last = n; let s = ''; for (const v of b) s += String.fromCharCode(v); this.r.presence({ s: btoa(s) }).catch(() => {}); },
  close() { if (this.r) { const r = this.r; setTimeout(() => r.leave().catch(() => {}), 100); } },
});

/* ---------- the net object ---------- */
class Net {
  constructor(opts = {}) {
    const q = new URLSearchParams(globalThis.location ? location.search : '');
    this.h = {}; this.room = null; this.race = null; this.rid = 0; this.opts = { mode: q.get('net') || '', relay: q.get('relay') || lstore('fr.relay') || '', peerServer: q.get('peer') || '', loss: num(+q.get('loss'), 0, .9), ...opts };
    this.urlRelay = q.get('relay'); this.gen = 0; this.off = 0; this.samples = []; this.token = store('fr.token'); if (!this.token || !/^\w{20}$/.test(this.token)) store('fr.token', this.token = rnd(20));
    if (globalThis.addEventListener) {
      addEventListener('pagehide', e => { if (!this.t || !this.room) return; if (!this.room.isHost) this.tx(null, { k: 'away' }); else if (!e.persisted) this.tx(null, { k: 'end' }); });
      addEventListener('pageshow', e => { if (e.persisted && this.room && !this.room.isHost && !this.retrying) this.down('lost'); });
      addEventListener('online', () => { if (this.wake) this.wake(); });
    }
  }
  on(name, fn) { (this.h[name] ||= new Set()).add(fn); return () => this.h[name].delete(fn); }
  fire(name, d) { for (const f of [...(this.h[name] || [])]) try { f(d); } catch (e) { console.error('[net:' + name + ']', e); } }
  now() { return performance.timeOrigin + performance.now() + this.off; }
  setRelay(url) { this.opts.relay = url || ''; this.urlRelay = null; try { url ? localStorage.setItem('fr.relay', url) : localStorage.removeItem('fr.relay'); } catch { /* storage blocked */ } }
  /** Room this tab was in before a reload ({code} | null): joinRoom(code) gets the same slot back within 45 s. */
  lastRoom() { try { const l = JSON.parse(store('fr.last')); return l && Date.now() - l.at < 600000 && /^[A-Z0-9]{6}$/.test(l.code) ? { code: l.code } : null; } catch { return null; } }

  async makeTransport() {
    const o = this.opts;
    if (o.mode === 'local') return new BusTransport('local', localBus(), o);
    if (o.relay) return new RelayTransport(o);
    if (globalThis.claude && typeof globalThis.claude.use === 'function') {
      this.fire('status', 'Procurando o canal da página…');
      const room = await Promise.race([Promise.resolve(globalThis.claude.use('room')).catch(() => null), wait(8000)]);
      if (room) { const b = claudeBus(room), t = new BusTransport('claude', b, o); b.onDead = () => { if (!t.closed) t.onDown('lost'); }; return t; }
      throw fail('artifact');
    }
    return new PeerTransport(o);
  }
  bind(t) {
    const live = () => this.t === t && !t.closed;
    t.onMessage = (p, d) => { if (live()) this.recv(p, d); };
    t.onPeer = (p, on) => { if (live() && !on && this.isHost) this.peerDown(p); };
    t.onDown = code => { if (live()) this.down(code); };
    t.onInfo = c => { if (live()) this.fire('status', c === 'host-back' ? 'Conexão com o relay restabelecida.' : 'Conexão com o relay perdida. Reconectando…'); };
    return t;
  }
  tx(peer, m, reliable = true) { if (this.t) this.t.send(peer, JSON.stringify(m), reliable); }
  fault(e) { const x = e && e.code && TEXT[e.code] ? e : fail('lost'); this.fire('error', x.message); return x; }
  link(code) {
    if (!globalThis.location) return code;
    let framed = false; try { framed = top !== self; } catch { framed = true; }
    if (this.room?.transport === 'claude' || (framed && globalThis.claude)) return location.origin + location.pathname;
    const p = new URLSearchParams({ sala: code }); if (this.opts.relay && this.opts.mode !== 'local') p.set('relay', this.opts.relay);
    if (this.opts.mode) p.set('net', this.opts.mode); if (this.opts.peerServer) p.set('peer', this.opts.peerServer);
    return location.origin + location.pathname + '?' + p;
  }

  /* --- entering and leaving --- */
  async createRoom({ name, look, config } = {}) {
    this.reset(); const gen = this.gen; this.fire('status', 'Criando sala…');
    for (let i = 0; ; i++) {
      const code = rnd(6); let t;
      try { t = await this.makeTransport(); if (gen !== this.gen) throw fail('cancel'); this.t = this.bind(t); await t.open(code, true); if (gen !== this.gen) throw fail('cancel'); }
      catch (e) { if (t) t.close(); if (gen !== this.gen) throw fail('cancel'); this.t = null; if (e.code === 'taken' && i < 4) continue; throw this.fault(e); }
      this.isHost = true; this.off = 0; this.myId = 'p0'; this.nextPid = 1; this.byPeer = new Map(); this.slots = new Map(); this.bans = new Set();
      this.room = { code, link: '', isHost: true, transport: t.name, myId: 'p0', hostId: 'p0', racing: false, reconnecting: false, config: cleanConfig(config), players: [{ ...cleanPlayer({ name, look }), id: 'p0', ready: true, isHost: true, connected: true }] };
      this.room.link = this.link(code); this.lastTick = performance.now(); this.timer = setInterval(() => this.tick(), 1000);
      this.fire('status', 'Sala criada. Convide seus amigos.'); this.fire('room', this.room); return code;
    }
  }
  async joinRoom(code, { name, look } = {}) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{6}$/.test(code)) throw this.fault(fail('badcode'));
    this.reset(); const gen = this.gen; this.profile = { name: cleanText(name, 16, 'PILOTO'), look: cleanLook(look) }; this.isHost = false; this.code = code; this.fire('status', 'Entrando na sala…');
    try { await this.attach(gen); } catch (e) { if (gen !== this.gen) throw fail('cancel'); this.dropTransport(); throw this.fault(e); }
    this.fire('status', 'Você entrou na sala.');
  }
  async attach(gen) {
    this.dropTransport(); const t = await this.makeTransport(); if (gen !== this.gen) throw fail('cancel');
    this.t = this.bind(t);
    try {
      await t.open(this.code, false); if (gen !== this.gen) throw fail('cancel');
      await new Promise((ok, no) => {
        const tm = setTimeout(() => no(fail('timeout')), 9000); this.pending = { ok: () => { clearTimeout(tm); this.pending = null; ok(); }, no: c => { clearTimeout(tm); this.pending = null; no(fail(c)); } };
        this.tx('h', { k: 'hello', v: VERSION, token: this.token, ...this.profile });
      });
    } catch (e) { t.close(); throw e; }
    this.samples = []; this.lastSeen = this.lastTick = performance.now(); clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 1000);
    for (let i = 0; i < 5; i++) setTimeout(() => { if (this.t === t && !t.closed) this.ping(); }, i * 120);
    for (const m of this.queue) this.tx('h', m);
    await wait(300); // first clock samples
  }
  dropTransport() { if (this.t) { const t = this.t; this.t = null; t.close(); } }
  reset() {
    this.gen++; clearInterval(this.timer); clearTimeout(this.goTimer); if (this.pending) this.pending.no('cancel'); if (this.wake) this.wake(); this.dropTransport();
    this.room = null; this.race = null; this.retrying = false; this.queue = []; this.evN = 0; this.logN = 0; this.seenN = 0; this.lastT = new Map(); this.off = 0; this.lastShip = new Map(); this.log = [];
  }
  leave() {
    if (!this.room && !this.t) return; const t = this.t; if (t && this.room) { this.tx(null, { k: this.isHost ? 'end' : 'bye' }); this.t = null; setTimeout(() => t.close(), 250); }
    store('fr.last', 'null'); this.reset(); this.fire('room', null);
  }
  shut(code) { store('fr.last', 'null'); this.reset(); this.fire('room', null); this.fire('closed', TEXT[code] || TEXT.lost); }

  async down(code) { // guest: connection lost -> retry with backoff; host: transport is gone for good
    if (this.retrying || !this.room) return; if (this.isHost) return this.shut('lost');
    if (['banned', 'replaced', 'end', 'full'].includes(code)) return this.shut(code);
    this.retrying = true; const gen = this.gen, t0 = performance.now(); let missing = 0; this.room.reconnecting = true; this.dropTransport(); this.fire('room', this.room);
    for (let i = 0; performance.now() - t0 < SLOT_MS - 3000; i++) {
      this.fire('status', 'Conexão perdida. Reconectando… (tentativa ' + (i + 1) + ')');
      const pause = Math.min(5000, 500 * 2 ** i); await Promise.race([wait(pause), new Promise(r => { this.wake = r; })]); this.wake = null; if (gen !== this.gen) return;
      try { await this.attach(gen); this.retrying = false; if (this.room) { this.room.reconnecting = false; this.fire('room', this.room); } this.fire('status', 'Reconectado.'); return; }
      catch (e) {
        if (gen !== this.gen) return; if (['banned', 'racing', 'full', 'version', 'replaced', 'end'].includes(e.code)) return this.shut(e.code);
        missing = e.code === 'nohost' ? missing || performance.now() : 0; if (missing && performance.now() - missing > 14000) break;
      }
    }
    this.shut('lost');
  }

  /* --- periodic work --- */
  ping() { this.tx('h', { k: 'ping', c: performance.timeOrigin + performance.now(), r: Math.round(this.rtt || 0) }, false); }
  tick() {
    const n = performance.now(), gap = n - this.lastTick; this.lastTick = n;
    if (!this.isHost) { if (this.retrying || !this.t) return; if (gap > 3000) this.lastSeen = n; if (n - this.lastSeen > SILENCE_MS) return this.down('lost'); this.ping(); return; }
    this.beat = (this.beat || 0) + 1;
    for (const [id, S] of [...this.slots]) {
      if (gap > 3000) S.seen = n;
      if (S.peer !== null && n - S.seen > SILENCE_MS) { const p = S.peer; this.peerDown(p); this.t.drop(p); }
      else if (S.peer === null && n - S.lost > SLOT_MS) this.remove(id);
    }
    if (this.beat % 2 === 0 && this.slots.size) { const p = {}; for (const x of this.room.players) p[x.id] = x.ping; this.tx(null, { k: 'pings', p }, false); this.fire('room', this.room); }
  }
  player(id) { return this.room && this.room.players.find(p => p.id === id); }
  sync() { // host: tell everybody about the lobby (coalesced)
    if (this.syncing) return; this.syncing = true; const gen = this.gen;
    queueMicrotask(() => { this.syncing = false; if (gen !== this.gen || !this.room) return; const { config, players, hostId, racing } = this.room; this.tx(null, { k: 'room', r: { config, players, hostId, racing } }); this.fire('room', this.room); });
  }
  peerDown(peer) {
    const id = this.byPeer.get(peer); this.byPeer.delete(peer); if (!id) return; const S = this.slots.get(id), p = this.player(id); if (!S || S.peer !== peer) return;
    S.peer = null; S.lost = performance.now(); p.connected = false; p.ready = false; this.fire('peerLeft', { id, name: p.name, final: false }); this.tx(null, { k: 'left', id, final: false }); this.checkGo(); this.sync();
  }
  remove(id) {
    const p = this.player(id); if (!p || id === 'p0') return; const S = this.slots.get(id); if (S && S.peer !== null) this.byPeer.delete(S.peer); this.slots.delete(id);
    this.room.players = this.room.players.filter(x => x !== p); this.fire('peerLeft', { id, name: p.name, final: true }); this.tx(null, { k: 'left', id, final: true }); this.checkGo(); this.sync();
  }
  kick(id) { const S = this.isHost && this.slots.get(id); if (!S) return; this.bans.add(S.token); if (S.peer !== null) { this.tx(S.peer, { k: 'no', code: 'banned' }); const p = S.peer; this.remove(id); this.t.drop(p); } else this.remove(id); }

  /* --- lobby API --- */
  setConfig(patch) { if (!this.isHost || !this.room) return; const c = cleanConfig(patch, this.room.config); c.total = Math.max(c.total, this.room.players.length); this.room.config = c; this.sync(); }
  setReady(b) { const p = this.room && this.player(this.room.myId); if (!p) return; p.ready = !!b; if (this.isHost) this.sync(); else { this.tx('h', { k: 'ready', v: !!b }); this.fire('room', this.room); } }
  setProfile({ name, look } = {}) {
    const p = this.room && this.player(this.room.myId); if (!p) return; if (name !== undefined) p.name = cleanText(name, 16, 'PILOTO'); if (look !== undefined) p.look = cleanLook(look);
    if (this.isHost) this.sync(); else { this.profile = { name: p.name, look: p.look }; this.tx('h', { k: 'prof', ...this.profile }); this.fire('room', this.room); }
  }

  /* --- race --- */
  cleanStart(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.participants)) return null; const ids = new Set(), parts = [];
    for (const x of p.participants.slice(0, 32)) {
      if (!x || !isId(x.id) || ids.has(x.id)) continue; ids.add(x.id); const look = cleanLook(x.look), human = this.isHost ? !!this.player(x.id) : x.isBot === false;
      const o = { id: x.id, name: cleanText(x.name, 16, 'PILOTO'), look, isBot: !human, owner: human ? x.id : this.room.hostId, level: int(x.level, 0, 4, 2), cls: Object.hasOwn(CLASSES, x.cls) ? x.cls : look.cls };
      for (const k of ['grid', 'points', 'lane']) if (Number.isFinite(x[k])) o[k] = x[k]; parts.push(o);
    }
    return parts.length ? { participants: parts, config: cleanConfig(p.config, this.room.config), seed: num(p.seed, -4294967296, 4294967296, 1) } : null;
  }
  setRace(payload, startAt, rid, went) {
    const ids = payload.participants.map(p => p.id); this.race = { payload, startAt, rid, went, ids, idx: new Map(ids.map((x, i) => [x, i])), loaded: new Set() };
    this.lastT = new Map(); this.lastShip = new Map(); this.log = []; this.room.racing = true;
  }
  start(payload) {
    if (!this.isHost || !this.room) return false; const p = this.cleanStart(payload); if (!p) return false;
    clearTimeout(this.goTimer); this.rid = this.rid % 255 + 1; const startAt = this.now() + START_MS; this.setRace(p, startAt, this.rid, false);
    for (const x of this.room.players) if (x.id !== 'p0') x.ready = false;
    this.tx(null, { k: 'start', p, startAt, rid: this.rid }); this.goTimer = setTimeout(() => this.go(), BARRIER_MS); this.fire('start', { ...p, startAt }); this.sync(); return true;
  }
  loaded() { const r = this.race; if (!r) return; if (!this.isHost) { r.ready = true; this.tx('h', { k: 'loaded', rid: r.rid }); return; } r.loaded.add('p0'); this.checkGo(); }
  checkGo() { const r = this.race; if (!this.isHost || !r || r.went) return; if (this.room.players.every(p => !p.connected || !r.idx.has(p.id) || r.loaded.has(p.id))) this.go(); }
  go() { const r = this.race; if (!r || r.went) return; clearTimeout(this.goTimer); r.went = true; r.startAt = Math.max(r.startAt, this.now() + GO_MS); this.tx(null, { k: 'go', startAt: r.startAt, rid: r.rid }); this.fire('go', { startAt: r.startAt }); }
  /** Host: race over, back to the lobby (newcomers may join again). */
  endRace() { if (!this.isHost || !this.room) return; clearTimeout(this.goTimer); this.race = null; this.room.racing = false; this.sync(); }

  sendStates(list) {
    const r = this.race; if (!r || !this.t || this.retrying || !list || !list.length) return; const me = this.room.myId;
    // the host also drives humans whose slot is disconnected (takeover) until they are back
    const own = list.filter(s => s && r.idx.has(s.id) && (this.isHost ? s.id === me || r.payload.participants[r.idx.get(s.id)].isBot || !this.player(s.id)?.connected : s.id === me)); if (!own.length) return;
    const t = num(own[0].t, 0, 1e15, 0) || this.now(), b = encode(own, r.idx, r.rid, +me.slice(1), t);
    if (this.isHost) for (const s of decode(b, r.ids, r.rid, t)?.ships || []) this.lastShip.set(s.id, s);
    this.t.send(null, b, false);
  }
  sendEvent(type, data) {
    if (!this.room || typeof type !== 'string' || !/^[\w:.-]{1,24}$/.test(type)) return false; const m = { k: 'ev', type, data: cleanData(data === undefined ? null : data) };
    if (JSON.stringify(m).length > 16000) return false;
    if (this.isHost) { const e = { from: 'p0', type, data: m.data }; this.note(e); this.tx(null, { k: 'ev', ...e }); } else { m.n = ++this.evN; if (this.queue.length < 100) this.queue.push(m); if (!this.retrying && this.t) this.tx('h', m); } // kept until acknowledged, resent after a reconnect
    return true;
  }
  note(e) { e.n = ++this.logN; if (!this.race) return; this.log.push(e); if (this.log.length > LOG_MAX) this.log.shift(); }

  /* --- receiving --- */
  recv(peer, d) {
    if (typeof d !== 'string') return this.recvStates(peer, d);
    if (d.length > 65536) return; let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object' || typeof m.k !== 'string') return;
    if (this.isHost) this.fromGuest(peer, m); else this.fromHost(m);
  }
  budget(S, key, rate, burst) { const n = performance.now(), b = S[key] ||= { v: burst, t: n }; b.v = Math.min(burst, b.v + (n - b.t) / 1000 * rate); b.t = n; if (b.v < 1) return false; b.v--; return true; }
  recvStates(peer, b) {
    const r = this.race; if (!r || !(b instanceof Uint8Array)) return; let id = null, S = null;
    if (this.isHost) { id = this.byPeer.get(peer); S = id && this.slots.get(id); if (!S) return; S.seen = performance.now(); if (!this.budget(S, 'bs', 40, 60)) return; } else this.lastSeen = performance.now();
    const now = this.now(), p = decode(b, r.ids, r.rid, now); if (!p) return; const from = 'p' + b[2];
    if (this.isHost ? id !== from : from === this.room.myId) return;
    if (from !== 'p0' && (p.ships.length !== 1 || p.ships[0].id !== from)) return;                     // guests only speak for their own ship
    if (p.t > now + 1500 || p.t < now - 8000 || p.t <= (this.lastT.get(from) || 0)) return; this.lastT.set(from, p.t); // stale, duplicated or out of order
    if (this.isHost) { this.lastShip.set(from, p.ships[0]); if (!this.t.mesh && this.slots.size > 1) this.t.send(null, b, false, peer); }
    if (!this.isHost && from === 'p0') p.ships = p.ships.filter(s => s.id !== this.room.myId); // takeover leftovers of our own ship
    this.fire('states', { from, t: p.t, ships: p.ships });
  }
  hello(peer, m) {
    const no = code => { this.tx(peer, { k: 'no', code }); this.t.drop(peer); };
    if (m.v !== VERSION) return no('version'); if (typeof m.token !== 'string' || !/^\w{20}$/.test(m.token)) return no('version'); if (this.bans.has(m.token)) return no('banned');
    let id = null; for (const [k, S] of this.slots) if (S.token === m.token) id = k;
    const back = !!id;
    if (back) { const S = this.slots.get(id); if (S.peer !== null && S.peer !== peer) { const old = S.peer; this.byPeer.delete(old); this.tx(old, { k: 'no', code: 'replaced' }); this.t.drop(old); } S.peer = peer; S.seen = performance.now(); }
    else {
      if (this.race) return no('racing'); if (this.room.players.length >= Math.min(HARD_MAX, this.room.config.total)) return no('full');
      for (let i = 0; i < 255; i++) { id = 'p' + this.nextPid; this.nextPid = this.nextPid % 254 + 1; if (!this.player(id)) break; }
      this.slots.set(id, { token: m.token, peer, seen: performance.now(), lost: 0 }); this.room.players.push({ ...cleanPlayer(m), id, ready: false, isHost: false, ping: 0, connected: true });
    }
    this.byPeer.set(peer, id); const p = this.player(id), was = p.connected; p.connected = true; if (back && !this.race) { p.name = cleanText(m.name, 16, 'PILOTO'); p.look = cleanLook(m.look); }
    this.lastT.delete(id); const { config, players, hostId, racing } = this.room, r = this.race;
    this.tx(peer, { k: 'welcome', id, e: this.slots.get(id).ev || 0, room: { config, players, hostId, racing }, race: r && { p: r.payload, startAt: r.startAt, rid: r.rid, went: r.went, log: this.log, ships: [...this.lastShip.values()] } });
    if (back && !was) { this.fire('peerBack', { id, name: p.name }); for (const k of this.byPeer.keys()) if (k !== peer) this.tx(k, { k: 'back', id }); }
    this.sync();
  }
  fromGuest(peer, m) {
    const id = this.byPeer.get(peer); if (!id) { if (m.k === 'hello') this.hello(peer, m); return; }
    const S = this.slots.get(id), p = this.player(id); S.seen = performance.now(); if (!this.budget(S, 'bm', 30, 80)) return;
    switch (m.k) {
      case 'ping': if (Number.isFinite(m.c)) this.tx(peer, { k: 'pong', c: m.c, h: this.now(), e: S.ev || 0 }, false); p.ping = int(m.r, 0, 9999); break;
      case 'ready': p.ready = m.v === true; this.sync(); break;
      case 'prof': if (this.budget(S, 'bp', 4, 10)) { p.name = cleanText(m.name, 16, 'PILOTO'); p.look = cleanLook(m.look); this.sync(); } break;
      case 'loaded': if (this.race && m.rid === this.race.rid) { this.race.loaded.add(id); this.checkGo(); } break;
      case 'ev': { if (typeof m.type !== 'string' || !/^[\w:.-]{1,24}$/.test(m.type)) return; if (Number.isInteger(m.n)) { if (m.n <= (S.ev || 0)) return; S.ev = m.n; } const e = { from: id, type: m.type, data: cleanData(m.data) }; this.note(e); for (const k of this.byPeer.keys()) if (k !== peer) this.tx(k, { k: 'ev', ...e }); this.fire('event', { from: id, type: e.type, data: e.data }); break; }
      case 'away': this.peerDown(peer); this.t.drop(peer); break;
      case 'bye': this.remove(id); this.t.drop(peer); break;
    }
  }
  takeRoom(r) {
    if (!r || typeof r !== 'object' || !Array.isArray(r.players)) return; const R = this.room; R.config = cleanConfig(r.config, R.config);
    R.players = r.players.slice(0, 16).filter(p => p && isId(p.id)).map(cleanPlayer); R.hostId = isId(r.hostId) ? r.hostId : 'p0'; R.racing = !!r.racing; if (!R.racing) this.race = null;
  }
  fromHost(m) {
    this.lastSeen = performance.now();
    if (m.k === 'no') { const c = Object.hasOwn(TEXT, m.code) ? m.code : 'lost'; if (this.pending) this.pending.no(c); else this.down(c); return; }
    if (m.k === 'welcome') {
      if (!this.pending || typeof m.id !== 'string' || !/^p\d{1,3}$/.test(m.id)) return; const again = !!this.room;
      if (!again) this.room = { code: this.code, link: '', isHost: false, transport: this.t.name, myId: m.id, hostId: 'p0', racing: false, reconnecting: false, config: cleanConfig(null), players: [] };
      const acked = int(m.e, 0, 1e9); this.queue = this.queue.filter(x => x.n > acked); this.evN = Math.max(this.evN, acked);
      this.room.myId = m.id; this.room.transport = this.t.name; this.room.link = this.link(this.code); this.takeRoom(m.room); store('fr.last', JSON.stringify({ code: this.code, at: Date.now() })); const ok = this.pending.ok;
      const R = m.race, p = R && typeof R === 'object' && Number.isInteger(R.rid) ? this.cleanStart(R.p) : null; let res = null, lateGo = false;
      if (p && Number.isFinite(R.startAt)) {
        const same = !!(again && this.race && this.race.rid === R.rid), wentBefore = same && this.race.went, ready = same && this.race.ready;
        this.setRace(p, R.startAt, R.rid, !!R.went); this.race.ready = ready; if (ready && !R.went) this.loaded(); lateGo = same && !wentBefore && !!R.went;
        res = { ...p, startAt: R.startAt, started: !!R.went, samePage: same, inRace: this.race.idx.has(m.id), events: Array.isArray(R.log) ? cleanData(R.log) : [], ships: Array.isArray(R.ships) ? cleanData(R.ships) : [] };
      }
      let missed = []; // same page: events lost in the gap are delivered as ordinary 'event's; reloaded page: the whole log goes in resync.events
      if (res) { const top = res.events.reduce((a, e) => Math.max(a, e && e.n || 0), 0); if (res.samePage) { missed = res.events.filter(e => e && isId(e.from) && e.from !== m.id && e.n > this.seenN); res.events = []; } this.seenN = Math.max(this.seenN, top); }
      ok(); this.fire('room', this.room);
      if (res) setTimeout(() => { if (!this.race || this.race.rid !== R.rid) return; this.fire('resync', res); for (const e of missed) this.fire('event', { from: e.from, type: e.type, data: e.data }); if (lateGo) this.fire('go', { startAt: R.startAt }); }, 700); // once the clock is synced
      return;
    }
    if (!this.room) return;
    switch (m.k) {
      case 'pong': {
        if (Number.isInteger(m.e) && this.queue.length) this.queue = this.queue.filter(x => x.n > m.e);
        if (!Number.isFinite(m.c) || !Number.isFinite(m.h)) return; const n = performance.timeOrigin + performance.now(), rtt = n - m.c; if (rtt < 0 || rtt > 10000) return;
        const S = this.samples; S.push({ rtt, o: m.h - (m.c + n) / 2 }); if (S.length > 12) S.shift();
        const best = [...S].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(1, Math.ceil(S.length / 2))); this.rtt = [...S].sort((a, b) => a.rtt - b.rtt)[S.length >> 1].rtt;
        const o = best.map(x => x.o).sort((a, b) => a - b)[best.length >> 1], e = o - this.off; this.off += S.length < 6 || Math.abs(e) > 80 ? e : e * .15; const me = this.player(this.room.myId); if (me) me.ping = Math.round(this.rtt); break;
      }
      case 'room': this.takeRoom(m.r); this.fire('room', this.room); break;
      case 'pings': if (m.p && typeof m.p === 'object') { for (const p of this.room.players) if (Object.hasOwn(m.p, p.id)) p.ping = int(m.p[p.id], 0, 9999); this.fire('room', this.room); } break;
      case 'left': case 'back': { const p = isId(m.id) && this.player(m.id); if (p) { p.connected = m.k === 'back'; this.fire(m.k === 'back' ? 'peerBack' : 'peerLeft', { id: p.id, name: p.name, final: !!m.final }); } break; }
      case 'start': { const p = this.cleanStart(m.p); if (!p || !Number.isFinite(m.startAt) || !Number.isInteger(m.rid)) return; this.setRace(p, m.startAt, m.rid, false); this.fire('start', { ...p, startAt: m.startAt }); this.fire('room', this.room); break; }
      case 'go': if (this.race && m.rid === this.race.rid && Number.isFinite(m.startAt)) { this.race.went = true; this.race.startAt = m.startAt; this.fire('go', { startAt: m.startAt }); } break;
      case 'ev': if (isId(m.from) && m.from !== this.room.myId && typeof m.type === 'string' && m.type.length <= 24) { if (Number.isInteger(m.n)) this.seenN = Math.max(this.seenN, m.n); this.fire('event', { from: m.from, type: m.type, data: cleanData(m.data) }); } break;
      case 'end': this.shut('end'); break;
    }
  }
}
export const createNet = opts => new Net(opts);

/* ---------- remote ship smoothing: one instance per remote ship ---------- */
const put3 = (o, x, y, z) => { if (o.set) o.set(x, y, z); else { o[0] = x; o[1] = y; o[2] = z; } };
export class RemoteInterp {
  constructor(delay = 100) { this.base = this.delay = delay; this.buf = []; this.lat = 0; this.dev = 0; this.gap = 50; this.n = 0; this.extrapolating = false; }
  reset() { this.buf.length = 0; this.n = 0; this.delay = this.base; }
  /** Feed a ship object from the 'states' event (its `rx` arrival stamp lets the delay grow on slow links). */
  push(s) {
    const b = this.buf, last = b[b.length - 1]; if (last && s.t <= last.t) return false; b.push(s); if (b.length > 24) b.shift();
    if (Number.isFinite(s.rx)) {
      const l = Math.max(0, s.rx - s.t); if (!this.n++) { this.lat = l; this.dev = 5; } else { this.dev += (Math.abs(l - this.lat) - this.dev) * .1; this.lat += (l - this.lat) * .1; }
      if (last) this.gap += (Math.min(200, s.t - last.t) - this.gap) * .1;
      const want = Math.min(450, Math.max(this.base, this.lat + this.gap + this.dev * 2.5)); this.delay = this.n === 1 ? want : this.delay + (want - this.delay) * .06;
    }
    return true;
  }
  /** Writes pos, quat, vel (Vector3/Quaternion or arrays) and s, x, lap, flags, energy, score into `out`. False until there is data. */
  sample(now, out) {
    const B = this.buf, n = B.length; if (!n) return false; const t = now - this.delay; let i = n - 1; while (i > 0 && B[i].t > t) i--;
    const a = B[i], b = B[i + 1], p = a.pos, v = a.vel; this.extrapolating = !b;
    if (!b || t <= a.t) { // past the newest state (or before the oldest)
      const d = b ? 0 : Math.min(.25, Math.max(0, (t - a.t) / 1000)); put3(out.pos, p[0] + v[0] * d, p[1] + v[1] * d, p[2] + v[2] * d); if (out.vel) put3(out.vel, v[0], v[1], v[2]);
      const q = a.quat; if (out.quat.set) out.quat.set(q[0], q[1], q[2], q[3]); else for (let k = 0; k < 4; k++) out.quat[k] = q[k]; return this.rest(out, a, a, 0);
    }
    const h = (b.t - a.t) / 1000, u = (t - a.t) / (b.t - a.t), P = b.pos, V = b.vel, dist = Math.hypot(P[0] - p[0], P[1] - p[1], P[2] - p[2]), sp = Math.max(Math.hypot(v[0], v[1], v[2]), Math.hypot(V[0], V[1], V[2]));
    if (dist > sp * h * 2.5 + 12) { const c = u < 1 ? a : b; put3(out.pos, c.pos[0], c.pos[1], c.pos[2]); } // teleport (respawn): cut, do not glide
    else {
      const u2 = u * u, u3 = u2 * u, A = 2 * u3 - 3 * u2 + 1, C = (u3 - 2 * u2 + u) * h, D = 3 * u2 - 2 * u3, E = (u3 - u2) * h;
      put3(out.pos, A * p[0] + C * v[0] + D * P[0] + E * V[0], A * p[1] + C * v[1] + D * P[1] + E * V[1], A * p[2] + C * v[2] + D * P[2] + E * V[2]);
    }
    if (out.vel) put3(out.vel, v[0] + (V[0] - v[0]) * u, v[1] + (V[1] - v[1]) * u, v[2] + (V[2] - v[2]) * u);
    const q = a.quat, Q = b.quat; let c = q[0] * Q[0] + q[1] * Q[1] + q[2] * Q[2] + q[3] * Q[3], f = 1; if (c < 0) { c = -c; f = -1; }
    let k0 = 1 - u, k1 = u; if (c < .9995) { const w = Math.acos(c), s = Math.sin(w); k0 = Math.sin(k0 * w) / s; k1 = Math.sin(k1 * w) / s; } k1 *= f;
    const x = q[0] * k0 + Q[0] * k1, y = q[1] * k0 + Q[1] * k1, z = q[2] * k0 + Q[2] * k1, w = q[3] * k0 + Q[3] * k1, l = 1 / Math.hypot(x, y, z, w);
    if (out.quat.set) out.quat.set(x * l, y * l, z * l, w * l); else { out.quat[0] = x * l; out.quat[1] = y * l; out.quat[2] = z * l; out.quat[3] = w * l; }
    return this.rest(out, a, b, u);
  }
  rest(out, a, b, u) {
    const c = u < .5 ? a : b, wrap = Math.abs(b.s - a.s) > 200; out.s = wrap ? c.s : a.s + (b.s - a.s) * u; out.x = a.x + (b.x - a.x) * u; out.lap = wrap ? c.lap : (u < 1 ? a : b).lap;
    out.flags = b.flags; out.energy = a.energy + (b.energy - a.energy) * u; out.score = b.score; return true;
  }
}
