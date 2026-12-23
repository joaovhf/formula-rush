// node tests/shot.cjs "<query>" outPrefix "t1,t2,.." [w h mobile] : loads the game, waits for the race, saves screenshots at the given race times (simulated fast)
const { open } = require('./lib.cjs'); (async () => {
  const [q, out, ts, w, h, m] = process.argv.slice(2); const { page, browser, errors } = await open('http://localhost:8100/?fixed=1&' + q, { width: +(w || 960), height: +(h || 540), mobile: !!m });
  try {
    await page.waitForFunction(() => window.__fr?.state === 'race' || window.__fail || (window.__fr?.world?.attract && window.__fr.state === 'menu'), null, { timeout: 45000 });
    const race = await page.evaluate(() => __fr.state === 'race'); await page.waitForTimeout(500);
    for (const t of (ts || '0').split(',')) {
      if (race) { await page.evaluate(t => { __fr.renderer.setAnimationLoop(null); const w = __fr.world; if (+t > 0) { if (w.count) { w.count = null; w.race.start(); } while (w.race.time < +t) { w.race.step(); if (w.race.tick % 8 === 0) w.fx.update(8 / 120, w.t += 8 / 120, w.cam.cam); if (w.race.tick % 4 === 0) { for (const s of w.race.ships) { s.rpos.copy(s.pos); s.rquat.copy(s.quat); } w.cam.update(w.focus, 4 / 120, null, true); } } } }, t);
        await page.evaluate(() => { __fr.world.hit = 0; for (let i = 0; i < 7; i++) __fr.frame(performance.now()); }); } else await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}-${t}.png`, timeout: 60000 });
    }
    console.log(JSON.stringify(await page.evaluate(() => { const i = __fr.renderer.info, w = __fr.world; return { calls: i.render.calls, tris: i.render.triangles, geo: i.memory.geometries, tex: i.memory.textures, s: w?.focus.s, sp: w?.focus.speed, place: w?.focus.place }; })));
  } catch (e) { console.log('FAIL', e.message.slice(0, 300), await page.evaluate(() => window.__fr?.state).catch(() => 0)); }
  console.log([...new Set(errors)].slice(0, 12).join('\n')); await browser.close();
})();
