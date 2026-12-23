// Invite link, exactly as a friend uses it: opens the link and touches nothing. Two browser processes, real WebRTC signalling.
// node tests/invite.cjs [outPrefix] [baseUrl]
const { open } = require('./lib.cjs'), { chromium } = require('playwright'), [out, base = 'http://localhost:8100/'] = process.argv.slice(2);
(async () => {
  let bad = 0; const ok = (c, t, x = '') => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + t + (x ? ' [' + x + ']' : '')); }, W = ms => new Promise(r => setTimeout(r, ms)), all = [];
  const boot = async (url, o) => { const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-features=WebRtcHideLocalIpsWithMdns'] }), q = await open(url, { ...o, browser }); all.push(q); await q.page.waitForFunction(() => window.__fr?.world?.attract, null, { timeout: 45000 }); return q.page; }, txt = p => p.evaluate(() => document.getElementById('ui').innerText);
  try {
    const A = await boot(base + '?q=low&fixed=1', { width: 960, height: 540 }), hit = (p, t) => p.locator('#ui button:visible', { hasText: t }).first().click();
    await hit(A, 'MULTIPLAYER'); await W(500); await hit(A, 'CRIAR SALA'); await A.waitForFunction(() => __fr.net.room, null, { timeout: 20000 }); const link = await A.evaluate(() => __fr.net.room.link) + '&q=low&fixed=1'; ok(/Ninguém entrou ainda/.test(await txt(A)), 'host alone is told nobody joined');
    // host's phone froze while sending the link: gone from signalling, timers stopped
    await A.evaluate(() => { const p = __fr.net.t.peer; Object.defineProperty(document, 'hidden', { value: true, configurable: true }); p._re = p.reconnect; p.reconnect = () => {}; p.disconnect(); }); await W(1200);
    const B = await boot(link, { width: 844, height: 390, mobile: true }); await B.waitForFunction(() => /Procurando o anfitri/.test(document.getElementById('ui').innerText), null, { timeout: 25000 }); ok(true, 'guest waits while the host is away'); const t = await txt(B); ok(!/CRIAR SALA|INICIAR CORRIDA/.test(t), 'guest is offered no other way to start'); if (out) await B.screenshot({ path: out + '-wait.png' });
    await A.evaluate(() => { const p = __fr.net.t.peer; p.reconnect = p._re; delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
    await B.waitForFunction(() => __fr.net.room, null, { timeout: 30000 }); ok(true, 'guest enters by itself when the host is back');
    await A.waitForFunction(() => __fr.net.room.players.length === 2, null, { timeout: 5000 }); const name = await B.evaluate(() => __fr.net.room.players.find(p => p.id === __fr.net.room.myId).name); await W(300); const a = await txt(A); ok(a.split(name).length > 2 && /entrou na sala/.test(a), 'host sees the guest in the list and in a notice', name); if (out) { await A.screenshot({ path: out + '-host.png' }); await B.screenshot({ path: out + '-guest.png' }); }
    ok(!/INICIAR CORRIDA/.test(await txt(B)) && /Só o anfitrião inicia/.test(await txt(B)), 'guest has no start button');
    await B.evaluate(() => { __fr.handlers.startOnline(); __fr.handlers.startRace({ mode: 'race', trackId: 'neon', laps: 1, bots: 3, level: 2 }); }); await W(1500); ok(await B.evaluate(() => __fr.state === 'menu' && __fr.ui.screen === 'online') && await A.evaluate(() => __fr.state === 'menu'), 'guest cannot start any race while in the room');
    await B.locator('.lobname input').fill('BIA'); await A.waitForFunction(() => /BIA/.test(document.getElementById('ui').innerText), null, { timeout: 6000 }); ok(true, 'new guest name reaches the host');
    await B.evaluate(() => document.activeElement.blur()); await hit(B, 'ESTOU PRONTO'); await A.waitForFunction(() => /Todos prontos/.test(document.getElementById('ui').innerText), null, { timeout: 5000 }); ok(true, 'host sees the guest ready');
    await hit(A, 'INICIAR CORRIDA'); await Promise.all([A, B].map(p => p.waitForFunction(() => __fr.world?.online && __fr.world.race.running, null, { timeout: 45000 }))); ok((await B.evaluate(() => __fr.world.race.ships.map(s => s.name).join())).includes('BIA'), 'host starts, both race together');
    const e = all.flatMap(q => q.errors).filter(x => !/GPU stall|peer/i.test(x)); ok(!e.length, 'no page errors', e.slice(0, 2).join(' / '));
  } catch (e) { bad++; console.log('FAIL', e.message.slice(0, 300)); for (const [i, q] of all.entries()) { console.log((await txt(q.page).catch(() => '')).slice(0, 200).replace(/\n/g, ' '), q.errors.slice(0, 2)); if (out) await q.page.screenshot({ path: `${out}-fail${i}.png` }).catch(() => 0); } }
  for (const q of all) await q.browser.close(); console.log(bad ? 'FAIL ' + bad : 'INVITE OK'); process.exit(bad ? 1 : 0);
})();
