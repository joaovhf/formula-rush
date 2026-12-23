// Real multiplayer test: independent Chromium processes. node tests/net-e2e.cjs [relay] [webrtc] [local] [claude]   (default: relay webrtc)
//  relay  = server/relay.js on this machine. webrtc = PeerJS with signalling over the internet (0.peerjs.com).
//  local  = BroadcastChannel tabs, 15 % simulated loss. claude = artifact `room` transport against a MOCK of the documented API.
const { spawn } = require('child_process'), path = require('path'), { open } = require('./lib.cjs'), { chromium } = require('playwright');
const root = path.join(__dirname, '..'), PORT = 8471, RPORT = 8472, sleep = ms => new Promise(r => setTimeout(r, ms));
let bad = 0, good = 0; const ok = (c, t, x = '') => { c ? good++ : bad++; console.log((c ? '  ok    ' : '  FALHA ') + t + (x !== '' ? '  [' + x + ']' : '')); return c; };
const procs = []; const run = (f, env) => { const p = spawn(process.execPath, [path.join(root, f)], { env: { ...process.env, ...env }, stdio: 'ignore' }); procs.push(p); return p; };
const until = async (page, fn, arg, ms = 25000) => { const t = Date.now(); for (;;) { const v = await page.evaluate(fn, arg).catch(() => null); if (v) return v; if (Date.now() - t > ms) return null; await sleep(60); } };
const seen = (page, e, ms) => until(page, e => log.find(x => x.e === e), e, ms);

const mockClaude = () => { // same calls as the documented room capability, over BroadcastChannel; 4 KiB limit, name/topic grammar, 5 % drops
  const peer = Math.random().toString(36).slice(2, 14).padEnd(12, 'x');
  window.claude = { use: async n => n !== 'room' ? null : ({ join: async name => {
    if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(name)) throw { code: 'invalid_argument' };
    const c = new BroadcastChannel('mock-' + name), hs = [], ps = [], who = new Map(), S = { peer, by: null, kind: 'viewer', guest: false };
    const size = d => { if (new Blob([JSON.stringify(d)]).size > 4096) { window.mockTooBig = 1; throw { code: 'invalid_argument' }; } };
    c.onmessage = e => { const m = e.data, s = { ...S, peer: m.p, isMe: false, sameTab: false };
      if (m.left) { who.delete(m.p); ps.forEach(f => f({ peers: [], joined: [], updated: [], left: [s] })); }
      else if (m.pr) { const j = !who.has(m.p); who.set(m.p, m.pr); const x = [{ ...s, presence: m.pr, updatedAt: Date.now() }]; ps.forEach(f => f({ peers: x, joined: j ? x : [], updated: j ? [] : x, left: [] })); }
      else hs.forEach(([t, f]) => t === m.t && f({ ...s, topic: t, data: m.d })); };
    let mine = {};
    return { name, emit: async (t, d) => { size(d); window.mockEmits = (window.mockEmits || 0) + 1; hs.forEach(([k, f]) => k === t && f({ ...S, isMe: true, sameTab: true, topic: t, data: d })); if (Math.random() > .05) c.postMessage({ p: peer, t, d: JSON.parse(JSON.stringify(d)) }); },
      on: (t, f) => { hs.push([t, f]); return () => {}; }, onPeers: f => { ps.push(f); return () => {}; }, presence: async p => { mine = { ...mine, ...p }; size(mine); c.postMessage({ p: peer, pr: mine }); },
      peers: () => [], connected: () => true, leave: async () => { c.postMessage({ p: peer, left: 1 }); c.close(); } };
  } }) };
};

async function suite(kind) {
  console.log('\n== ' + kind + ' ==');
  const q = { relay: '?relay=ws://127.0.0.1:' + RPORT, webrtc: '', local: '?net=local&loss=0.15', claude: '' }[kind], url = 'http://127.0.0.1:' + PORT + '/tests/net-preview.html';
  const shared = kind === 'local' || kind === 'claude'; let one = null; const all = [];
  const launch = async (init, extra = '') => {
    if (shared) { if (!one) { const b = await chromium.launch(); one = { browser: b, ctx: await b.newContext() }; } const page = await one.ctx.newPage(); if (kind === 'claude') await page.addInitScript(mockClaude); if (init) await page.addInitScript(init.f, init.a); await page.goto(url + q); await until(page, () => window.ready); return { page, browser: one.browser, ctx: one.ctx }; }
    const args = ['--disable-features=WebRtcHideLocalIpsWithMdns'];
    const browser = await chromium.launch({ args, ...(kind === 'webrtc' && process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } } : {}) });
    const o = await open('about:blank', { browser }); if (init) await o.page.addInitScript(init.f, init.a); await o.page.goto(url + q + extra); await until(o.page, () => window.ready); all.push(o); return o;
  };
  try {
    const A = await launch(), B = await launch();
    const t0 = Date.now(), code = await A.page.evaluate(() => net.createRoom({ name: 'Ana\u202e<b>', look: { cls: 'agile', color: 'javascript:1', number: 7 }, config: { trackId: 'neon', laps: 3, mode: 'race', total: 3, bots: 1, level: 2 } }).catch(e => 'ERRO ' + e.message));
    if (!ok(/^[A-Z2-9]{6}$/.test(code), 'sala criada', code + ' em ' + (Date.now() - t0) + ' ms')) return;
    const link = await A.page.evaluate(() => net.room.link + ' ' + net.room.transport + ' ' + net.room.players[0].name + ' ' + net.room.players[0].look.color); ok(link.includes('sala=' + code) || kind === 'claude', 'link e dados higienizados', link);
    const inv = await B.page.evaluate(() => net.joinRoom('ZZZZZ9', { name: 'x' }).then(() => 'entrou', e => e.code + ': ' + e.message)); ok(inv.startsWith('nohost'), 'código inexistente recusado', inv);
    ok(await B.page.evaluate(() => net.joinRoom('abc', {}).catch(e => e.code)) === 'badcode', 'código malformado recusado');
    const t1 = Date.now(), j = await B.page.evaluate(c => net.joinRoom(c, { name: 'Beto', look: { cls: 'heavy' } }).then(() => 'ok', e => e.message), code); if (!ok(j === 'ok', 'segundo jogador entrou', j + ' em ' + (Date.now() - t1) + ' ms')) return;
    ok(await until(A.page, () => net.room.players.length === 2 && net.room.players[1].name === 'Beto'), 'anfitrião vê o convidado');
    if (kind === 'webrtc') console.log('        rota ICE: ' + await B.page.evaluate(async () => { const pc = net.t.conn.peerConnection, s = await pc.getStats(), m = {}; s.forEach(x => m[x.id] = x); let r = ''; s.forEach(x => { if (x.type === 'candidate-pair' && x.nominated) r = m[x.localCandidateId]?.candidateType + ' <-> ' + m[x.remoteCandidateId]?.candidateType + ' ' + m[x.localCandidateId]?.protocol + ' ' + m[x.remoteCandidateId]?.address; }); return r + ', canal de estados ' + net.t.links.get('h').fast?.readyState; }));
    await A.page.evaluate(() => net.setConfig({ laps: 5, trackId: 'ice', level: 99, constructor: 1 })); ok(await until(B.page, () => net.room.config.laps === 5 && net.room.config.trackId === 'ice' && net.room.config.level === 4), 'configuração sincronizada e limitada');
    await B.page.evaluate(() => { net.setConfig({ laps: 9 }); net.setReady(true); }); ok(await until(A.page, () => net.room.players[1].ready) && await A.page.evaluate(() => net.room.config.laps === 5), 'pronto chega; convidado não altera a configuração');
    const C = await launch(); const jc = await C.page.evaluate(c => net.joinRoom(c, { name: 'Caio' }).then(() => 'ok', e => e.message), code); ok(jc === 'ok', 'terceiro jogador entrou', jc);
    await A.page.evaluate(() => net.setConfig({ total: 3 })); const D = await launch(); const jd = await D.page.evaluate(c => net.joinRoom(c, { name: 'Dora' }).then(() => 'entrou', e => e.code + ': ' + e.message), code); ok(jd.startsWith('full'), 'sala cheia recusa o quarto', jd);
    await sleep(1500);
    const P = { A: A.page, B: B.page, C: C.page };
    await A.page.evaluate(() => { net.start({ participants: [...net.room.players.map(p => ({ id: p.id, name: p.name, look: p.look, isBot: false })), { id: 'b1', name: 'VEGA', look: {}, isBot: false, level: 3 }], config: net.room.config, seed: 42 }); });
    const starts = await Promise.all(Object.values(P).map(p => seen(p, 'start'))); ok(starts.every(s => s && s.d.seed === 42 && s.d.participants.length === 4 && s.d.participants[3].isBot && s.d.participants[3].owner === 'p0' && !s.d.participants[1].isBot), 'largada recebida por todos; bot sempre marcado');
    ok(new Set(starts.map(s => s.d.startAt)).size === 1, 'startAt idêntico');
    const jr = await D.page.evaluate(c => net.joinRoom(c, { name: 'Dora' }).then(() => 'entrou', e => e.code), code); ok(jr === 'racing', 'entrar durante a corrida recusado', jr);
    await A.page.evaluate(() => net.loaded()); await B.page.evaluate(() => net.loaded()); await sleep(500); ok(!(await A.page.evaluate(() => log.some(x => x.e === 'go'))), 'barreira espera o último carregar');
    await C.page.evaluate(() => net.loaded()); const gos = await Promise.all(Object.values(P).map(p => seen(p, 'go'))); ok(gos.every(g => g && g.d.startAt === gos[0].d.startAt), 'go em todos', 'antecedência mínima ' + Math.round(Math.min(...gos.map(g => g.d.startAt - g.t))) + ' ms');
    // clocks: same machine, so Date.now() is common truth
    const clk = []; for (const p of Object.values(P)) clk.push(await p.evaluate(() => net.now() - (performance.timeOrigin + performance.now()))); ok(Math.max(...clk.map(x => Math.abs(x - clk[0]))) < 15, 'relógio sincronizado', clk.map(x => x.toFixed(1) + ' ms').join(', '));
    const drive = () => { // ship k moves on a known curve so that any receiver can check the interpolation
      window.truth = (id, t) => { const k = { p0: 0, p1: 1, p2: 2, b1: 3 }[id], u = (t % 100000) / 1000; return [Math.sin(u * .8 + k) * 150, k * 10, Math.cos(u * .8 + k) * 150, Math.cos(u * .8 + k) * 120, -Math.sin(u * .8 + k) * 120]; };
      rx.length = 0; window.sent = 0; window.errs = []; window.extra = 0; window.smp = 0;
      window.drv = setInterval(() => { const t = net.now(); sent++; const mk = id => { const [x, y, z, vx, vz] = truth(id, t); return { id, t, pos: [x, y, z], quat: [0, .6, 0, .8], vel: [vx, 0, vz], s: 5, x: 1.5, lap: 1, flags: 5, energy: 80, score: sent }; }; net.sendStates(net.room.isHost ? [mk('p0'), mk('b1')] : [mk(net.room.myId)]); }, 50);
      window.smpl = setInterval(() => { const n = net.now(), o = { pos: [0, 0, 0], quat: [0, 0, 0, 1], vel: [0, 0, 0] }; for (const id in interps) { const I = interps[id]; if (I.buf.length < 5 || !I.sample(n, o)) continue; smp++; if (I.extrapolating) { extra++; continue; } const T = truth(id, n - I.delay); errs.push(Math.hypot(o.pos[0] - T[0], o.pos[2] - T[2])); } }, 16);
    };
    for (const p of Object.values(P)) await p.evaluate(drive); await sleep(6000);
    const sent = {}; for (const [k, p] of Object.entries(P)) sent[k] = await p.evaluate(() => { clearInterval(drv); return sent; }); await sleep(500);
    const ids = { p0: 'A', p1: 'B', p2: 'C', b1: 'A' };
    for (const [k, p] of Object.entries(P)) {
      const r = await p.evaluate(() => { clearInterval(smpl); const by = {}; for (const x of rx) { const b = by[x.id] ||= { n: 0, l: [], bad: 0, last: 0 }; b.n++; b.l.push(x.rx - x.t); if (x.t <= b.last) b.bad++; b.last = x.t; } for (const b of Object.values(by)) { b.l.sort((a, c) => a - c); b.p50 = b.l[b.l.length >> 1]; b.p95 = b.l[Math.floor(b.l.length * .95)]; delete b.l; } errs.sort((a, b) => a - b); return { by, e95: errs[Math.floor(errs.length * .95)], extra: extra / smp, ping: net.room.players.map(x => x.ping), delay: Object.values(interps).map(i => Math.round(i.delay)) }; });
      const want = Object.keys(ids).filter(i => ids[i] !== k), thr = kind === 'claude' ? .4 : kind === 'local' ? .6 : .95, rate = want.map(i => (r.by[i]?.n || 0) / sent[ids[i]]);
      ok(rate.every(x => x > thr) && want.every(i => !r.by[i]?.bad) && !r.by[k], k + ' recebe estados em ordem', want.map((i, n) => i + ' ' + (rate[n] * 100).toFixed(1) + '% p50 ' + r.by[i]?.p50.toFixed(1) + ' p95 ' + r.by[i]?.p95.toFixed(1) + ' ms').join('; '));
      ok(r.e95 < 1, k + ' interpolação', 'erro p95 ' + r.e95?.toFixed(3) + ' m, extrapolando ' + (r.extra * 100).toFixed(1) + '%, atraso ' + r.delay + ' ms, ping ' + r.ping);
    }
    // events, spoofing
    await B.page.evaluate(() => net.sendEvent('hit', { target: 'p2', power: 3 })); const ev = await seen(C.page, 'event'), ea = await seen(A.page, 'event'); ok(ev?.d.from === 'p1' && ev.d.data.target === 'p2' && ea?.d.from === 'p1' && !(await B.page.evaluate(() => log.some(x => x.e === 'event'))), 'evento repassado com autor certo');
    if (kind !== 'claude') {
      await A.page.evaluate(() => { rx.length = 0; }); await C.page.evaluate(() => { rx.length = 0; });
      await B.page.evaluate(async () => { const r = net.race; net.room.isHost = true; const real = net.isHost; net.isHost = true; net.lastShip = new Map(); net.sendStates([{ id: 'b1', pos: [1, 1, 1], quat: [0, 0, 0, 1], vel: [0, 0, 0] }]); net.isHost = real; net.room.isHost = false; net.t.send('h', new Uint8Array([1, 2, 3]), false); net.t.send('h', '{"k":"start"}', true); net.t.send('h', 'lixo{', true); net.t.send('h', JSON.stringify({ k: 'room', r: { players: [] } }), true); }); await sleep(700);
      ok(await A.page.evaluate(() => rx.length === 0 && net.room.players.length === 3) && await C.page.evaluate(() => rx.length === 0), 'convidado não consegue falar por bot nem mandar lixo');
    }
    // drop: hard close of the browser page, back with the same sessionStorage
    const ss = await B.page.evaluate(() => ({ ...sessionStorage })); await B.page.close(); const t2 = Date.now();
    const lost = await until(A.page, () => log.find(x => x.e === 'peerLeft') && net.room.players[1].connected === false, null, 20000); ok(lost, 'queda detectada, vaga mantida', (Date.now() - t2) + ' ms');
    const take = id => { const s = { id, pos: [777, 1, 2], quat: [0, 0, 0, 1], vel: [1, 0, 0], s: 99, x: 0, lap: 2, flags: 0, energy: 50, score: 7 }; net.sendStates([{ ...s }]); };
    await C.page.evaluate(() => { rx.length = 0; }); for (let i = 0; i < 5; i++) { await A.page.evaluate(take, 'p1'); await A.page.evaluate(take, 'p2'); await sleep(90); }
    ok(await until(C.page, () => rx.some(x => x.from === 'p0' && x.id === 'p1' && x.x === 777) && !rx.some(x => x.id === 'p2'), null, 3000), 'anfitrião assume a nave de quem caiu (e só dela)');
    const B2 = await launch({ f: s => { for (const k in s) sessionStorage.setItem(k, s[k]); }, a: ss }); const t3 = Date.now();
    const back = await B2.page.evaluate(() => net.joinRoom(net.lastRoom().code, { name: 'Beto' }).then(() => net.room.myId, e => e.message)); ok(back === 'p1', 'volta com a mesma identidade', back + ' em ' + (Date.now() - t3) + ' ms');
    const rs = await seen(B2.page, 'resync'); ok(rs && rs.d.seed === 42 && rs.d.startAt === gos[0].d.startAt && rs.d.started && rs.d.events.length === 1 && rs.d.ships.some(s => s.id === 'p1' && s.pos[0] === 777 && s.lap === 2), 'resync com largada, eventos e última posição'); ok(await seen(A.page, 'peerBack') && await seen(C.page, 'peerBack'), 'peerBack em todos');
    await sleep(300); await C.page.evaluate(() => { rx.length = 0; }); await A.page.evaluate(take, 'p1'); await sleep(300); ok(await C.page.evaluate(() => rx.length === 0), 'depois da volta o anfitrião larga a nave');
    // link cut without reloading the page: automatic retry
    if (kind === 'relay' || kind === 'webrtc') {
      const t4 = Date.now(); await C.page.evaluate(() => { log.length = 0; if (net.t.ws) net.t.ws.close(); else net.t.conn.close(); net.sendEvent('late', 1); }); await A.page.evaluate(() => net.sendEvent('missed', 2));
      const auto = await seen(C.page, 'resync', 25000); ok(auto && auto.d.samePage && await C.page.evaluate(() => !net.room.reconnecting), 'reconexão automática sem recarregar', (Date.now() - t4) + ' ms, id ' + await C.page.evaluate(() => net.room.myId));
      ok(await until(A.page, () => log.some(x => x.e === 'event' && x.d.type === 'late')), 'evento enviado durante a queda entregue depois'); ok(await until(C.page, () => log.filter(x => x.e === 'event' && x.d.type === 'missed').length === 1), 'evento perdido na queda recuperado, sem duplicar'); await sleep(1500); ok(await A.page.evaluate(() => log.filter(x => x.e === 'event' && x.d.type === 'late').length === 1), 'sem evento duplicado');
    }
    if (kind === 'relay') { await A.page.evaluate(() => net.t.ws.close()); ok(await until(A.page, () => log.some(x => x.e === 'status' && /restabelecida/.test(x.d)), null, 9000) && await C.page.evaluate(() => net.room && !net.room.reconnecting), 'anfitrião religa no relay sem derrubar a sala'); }
    await A.page.evaluate(() => net.endRace()); ok(await until(C.page, () => net.room.racing === false), 'fim da corrida volta ao lobby');
    await A.page.evaluate(() => net.kick('p1')); const k = await seen(B2.page, 'closed'); ok(k && /removeu/.test(k.d), 'expulsão', k?.d); ok(/removeu/.test(await B2.page.evaluate(c => net.joinRoom(c, {}).then(() => 'entrou', e => e.message), code)), 'expulso não volta');
    if (kind === 'webrtc' || kind === 'relay') { const t5 = Date.now(); await A.browser.close(); const e = await seen(C.page, 'closed', 60000); ok(e, 'anfitrião sumiu: aviso', e?.d + ' em ' + (Date.now() - t5) + ' ms'); } else { await A.page.evaluate(() => net.leave()); const e = await seen(C.page, 'closed'); ok(e && /encerrou/.test(e.d), 'anfitrião encerrou a sala', e?.d); }
    if (kind === 'claude') ok(!(await A.page.evaluate(() => window.mockTooBig)), 'mensagens dentro de 4 KiB', await A.page.evaluate(() => mockEmits) + ' emits');
  } catch (e) { ok(false, 'exceção', e.stack.slice(0, 600)); }
  finally { for (const o of all) await o.browser.close().catch(() => {}); if (one) await one.browser.close(); }
}
(async () => {
  run('server/static.js', { PORT: String(PORT) }); run('server/relay.js', { PORT: String(RPORT) }); await sleep(900);
  try { const h = await fetch('http://127.0.0.1:' + RPORT + '/health').then(r => r.json()); ok(h.ok, 'relay /health', JSON.stringify(h)); const k = process.argv.slice(2); for (const s of k.length ? k : ['relay', 'webrtc']) await suite(s); }
  finally { procs.forEach(p => p.kill()); console.log(`\n${good} ok, ${bad} falhas`); process.exit(bad ? 1 : 0); }
})();
