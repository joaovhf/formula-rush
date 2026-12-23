// One side of a real internet race. Run host and guest on DIFFERENT machines with the same 6-character code:
//   node tests/internet.cjs host ABC234 [baseUrl]      node tests/internet.cjs guest ABC234 [baseUrl]
// Prints the WebRTC route used and the final classification; .github/workflows/internet.yml runs both and compares.
const fs = require('fs'), { chromium } = require('playwright'); const [role, code, base = 'http://localhost:8100/'] = process.argv.slice(2), host = role === 'host', sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let fail = 0; const ok = (c, t, x = '') => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + t + (x !== '' ? ' [' + x + ']' : '')); };
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }), page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage(), errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { const R = window.RTCPeerConnection; window.__pcs = []; window.RTCPeerConnection = class extends R { constructor(...a) { super(...a); window.__pcs.push(this); } }; });
  if (host) await page.route('**/js/net.js', async r => { const q = await r.fetch(), t = await q.text(); if (!t.includes('const code = rnd(6)')) throw Error('room code hook missing'); await r.fulfill({ response: q, body: t.replace('const code = rnd(6)', `const code = '${code}'`) }); }); // both machines must know the code in advance
  try {
    await page.goto(base + '?fixed=1&q=low'); await page.waitForFunction(() => window.__fr?.world?.attract, null, { timeout: 60000 }); const look = await page.evaluate(() => ({ ...__fr.profile.look }));
    if (host) {
      await page.evaluate(l => __fr.net.createRoom({ name: 'ANA', look: { ...l, pilot: 3 }, config: { trackId: 'neon', mode: 'race', laps: 1, total: 6, bots: 4, level: 3 } }), look); console.log('room open', code);
      await page.waitForFunction(() => __fr.net.room.players.filter(p => p.connected).length === 2, null, { timeout: 240000 }); ok(true, 'guest arrived from the other machine'); await page.evaluate(() => __fr.ui.show('online')); await sleep(1500); await page.evaluate(() => __fr.handlers.startOnline());
    } else {
      let err = ''; const end = Date.now() + 200000; while (Date.now() < end) { err = await page.evaluate(([c, l]) => __fr.net.joinRoom(c, { name: 'BIA', look: { ...l, pilot: 2 } }).then(() => '', e => String(e.message || e)), [code, look]); if (!err) break; console.log('retry:', err); await sleep(4000); } ok(!err, 'joined the room of the other machine', err);
    }
    await page.waitForFunction(() => __fr.world?.online && __fr.world.race.running, null, { timeout: 90000 }); ok(true, 'race started');
    await page.evaluate(() => { __fr.renderer.render = () => {}; /* machines without a GPU draw too slowly to race in real time; this test is about the network */ __fr.input.poll = () => ({ throttle: 1, steer: 0, brake: 0, nitro: false, drift: false, ability: false, roll: 0, pitch: 0 }); }); await sleep(9000);
    const s = await page.evaluate(() => __fr.world.race.ships.map(s => ({ b: s.isBot, r: s.isRemote, v: s.speed }))); ok(s.length === 6 && s.filter(x => x.b).length === 4, '2 humans + 4 bots'); ok(s.filter(x => x.r && x.v > 30).length === (host ? 1 : 5), 'remote ships are moving', s.filter(x => x.r).map(x => x.v | 0).join());
    const route = await page.evaluate(async () => { const out = []; for (const pc of window.__pcs) { if (pc.connectionState !== 'connected') continue; const st = await pc.getStats(), m = new Map(); st.forEach(x => m.set(x.id, x)); for (const x of m.values()) if (x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded') out.push(`${m.get(x.localCandidateId)?.candidateType}->${m.get(x.remoteCandidateId)?.candidateType} ${m.get(x.localCandidateId)?.protocol} rtt ${Math.round((x.currentRoundTripTime || 0) * 1000)} ms, ${x.bytesReceived} B in`); } return out; }); ok(route.length > 0, 'WebRTC route', route.join(' ; ')); ok((await page.evaluate(() => __fr.net.room.transport)) === 'webrtc', 'transport is webrtc');
    await page.waitForFunction(() => __fr.state === 'results', null, { timeout: 240000 }); await page.waitForFunction(() => __fr.world.race.results().every(r => r.time), null, { timeout: 60000 }).catch(() => 0);
    const res = await page.evaluate(() => __fr.world.race.results().map(r => [r.place, r.name, r.time && r.time.toFixed(2)].join(' ')).join(' | ')); ok(/ANA/.test(res) && /BIA/.test(res), 'classification', res); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'res=' + res + '\n'); await sleep(6000);
    ok(!errors.length, 'no page errors', errors.slice(0, 2).join(' / '));
  } catch (e) { ok(false, 'exception', e.message.slice(0, 300)); } await browser.close(); console.log(fail ? 'FAIL ' + fail : 'INTERNET OK (' + role + ')'); process.exit(fail ? 1 : 0);
})();
