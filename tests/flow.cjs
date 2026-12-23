// UI flow through the real game: menu -> garage -> race setup -> race with keyboard -> results. node tests/flow.cjs out [w h mobile]
const { open } = require('./lib.cjs'); (async () => {
  const [out, w, h, m] = process.argv.slice(2), { page, browser, errors } = await open('http://localhost:8100/?fixed=1&q=' + (m ? 'low' : 'medium'), { width: +(w || 1280), height: +(h || 720), mobile: !!m }); const shot = n => page.screenshot({ path: `${out}-${n}.png` });
  try {
    await page.waitForFunction(() => window.__fr?.world?.attract, null, { timeout: 40000 }); await page.waitForTimeout(2500); await shot('menu');
    for (const s of ['garage', 'tracks', 'online', 'settings']) { await page.evaluate(s => __fr.ui.show(s), s); await page.waitForTimeout(s === 'garage' ? 2500 : 900); await shot(s); }
    await page.evaluate(() => __fr.handlers.startRace({ mode: 'race', trackId: 'neon', laps: 1, bots: 7, level: 2, ability: 1 })); await page.waitForFunction(() => __fr.state === 'race', null, { timeout: 40000 }); await page.waitForTimeout(600); await shot('grid');
    await page.evaluate(() => { const w = __fr.world; w.count.at = performance.now(); }); if (!m) await page.keyboard.down('KeyW'); await page.waitForFunction(() => __fr.world.race.time > 1.2, null, { timeout: 30000 }); const sp = await page.evaluate(() => __fr.world.focus.speed); await shot('race');
    if (!m) { await page.keyboard.down('KeyA'); await page.waitForTimeout(400); console.log('steer', await page.evaluate(() => __fr.world.focus.steer.toFixed(2))); await page.keyboard.up('KeyA'); await page.keyboard.press('KeyE'); await page.waitForTimeout(300); console.log('shield', await page.evaluate(() => __fr.world.focus.fx.shield)); await page.keyboard.press('KeyC'); await page.waitForTimeout(500); await shot('cockpit'); await page.keyboard.press('Escape'); await page.waitForTimeout(400); await shot('pause'); await page.keyboard.press('Escape'); }
    console.log('speed after launch', sp); await page.evaluate(() => { const w = __fr.world, s = w.focus; __fr.renderer.setAnimationLoop(null); s.input.throttle = 1; while (!s.finished && w.race.time < 200) w.race.step(); __fr.renderer.setAnimationLoop(() => __fr.frame(performance.now())); });
    await page.waitForFunction(() => __fr.state === 'results', null, { timeout: 30000 }); await page.waitForTimeout(1500); await shot('results');
    await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('REVANCHE')); b.click(); }); await page.waitForFunction(() => __fr.state === 'race' && __fr.world.race.time < 5, null, { timeout: 40000 }); console.log('rematch ok');
  } catch (e) { console.log('FAIL', e.message.slice(0, 200), await page.evaluate(() => window.__fr?.state).catch(() => 0)); await shot('fail').catch(() => 0); process.exitCode = 1; }
  console.log([...new Set(errors)].filter(e => !/GPU stall/.test(e)).slice(0, 10).join('\n')); await browser.close();
})();
