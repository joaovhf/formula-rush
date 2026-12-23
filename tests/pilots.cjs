// Pilot screen, item pickup and power use by real clicks/keys (or taps). node tests/pilots.cjs outPrefix [mobile]
const { open } = require('./lib.cjs'); (async () => {
  const [out, m] = process.argv.slice(2), { page, browser, errors } = await open('http://localhost:8100/?fixed=1&q=' + (m ? 'low' : 'medium'), m ? { width: 844, height: 390, mobile: true } : { width: 1280, height: 720 }); let bad = 0;
  const ok = (c, t) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + t); }, W = ms => page.waitForTimeout(ms), hit = async t => { const b = page.locator('#ui button', { hasText: t }).first(); m ? await b.tap() : await b.click(); await W(500); }, ev = f => page.evaluate(f);
  try {
    await page.waitForFunction(() => window.__fr?.world?.attract, null, { timeout: 40000 }); await W(800);
    await hit('JOGAR'); await hit('CORRIDA RÁPIDA'); await hit('ESCOLHER PILOTO'); await page.screenshot({ path: out + '-pilots.png' }); await hit('ZIRA'); await page.screenshot({ path: out + '-zira.png' }); await hit('CORRER');
    await page.waitForFunction(() => __fr.state === 'race', null, { timeout: 40000 }); await ev(() => { __fr.world.count.at = performance.now(); }); await page.waitForFunction(() => __fr.world.race.time > 1, null, { timeout: 20000 });
    ok((await ev(() => __fr.world.focus.powers.join())) === '3,0,2', 'chosen pilot races with her own three powers'); ok(await ev(() => __fr.world.focus.input.throttle === 0 && __fr.world.focus.throttle < .01), 'no throttle until the player presses it');
    let cdp; const press = async (sel, id) => { const b = await page.locator(sel).boundingBox(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id }] }); };
    if (m) { cdp = await page.context().newCDPSession(page); await press('.t-accel', 1); } else await page.keyboard.down('KeyW'); await W(1500); ok(await ev(() => __fr.world.focus.speed > 5), 'holding accelerate moves it');
    if (m) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else { await page.keyboard.press('KeyE'); ok(await ev(() => __fr.world.focus.charges.every(c => !c) && __fr.world.focus.fx.phase === 0), 'no item, no power'); }
    const place = d => page.evaluate(async d => { const { placeShip } = await import('./js/physics.js'); const w = __fr.world, s = w.race.local, p = w.track.powers.find(p => s.powers.includes(p.ability) && !s.charges[p.ability]); placeShip(s, w.track, p.s - d, p.x, d > 60 ? 0 : 70); return p.ability; }, d);
    if (!m) await page.keyboard.up('KeyW'); await place(65); await W(300); await page.screenshot({ path: out + '-items.png' });
    const a = await place(30); await page.waitForFunction(a => __fr.world.race.local.charges[a] > 0, a, { timeout: 15000 }); ok(true, 'driving over the item charges it'); await W(250); await page.screenshot({ path: out + '-got.png' });
    if (m) { await press('.t-ability', 2); await W(300); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } else await page.keyboard.press('KeyE'); await W(400); ok(await page.evaluate(a => __fr.world.race.local.charges[a] === 0, a), 'using the power spends it');
    ok(!errors.filter(e => !/GPU stall/.test(e)).length, 'no page errors ' + errors.filter(e => !/GPU stall/.test(e)).slice(0, 3));
  } catch (e) { bad++; console.log('FAIL', e.message.slice(0, 300), errors.slice(0, 3)); await page.screenshot({ path: out + '-fail.png' }); } await browser.close(); process.exit(bad ? 1 : 0);
})();
