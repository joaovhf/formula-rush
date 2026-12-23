// Headless race simulation: node tests/sim.js [track|all] [laps]
import './loader.mjs'; const { Track } = await import('../js/track.js'); const { TRACKS } = await import('../js/tracks.js'); const { Race, makeBots } = await import('../js/race.js'); const { BOT_LEVELS } = await import('../js/config.js');
const arg = process.argv[2] || 'all', laps = +process.argv[3] || 2; let fail = 0;
for (const d of TRACKS) if (arg === 'all' || arg === d.id) {
  const tr = new Track(d), out = [];
  for (let lv = 0; lv < 5; lv++) {
    const r = new Race({ track: tr, laps, mode: 'race', participants: makeBots(8, lv, 5 + lv), seed: 9 }); const ev = {}, where = {}; r.on((k, s, x) => { ev[k] = (ev[k] || 0) + 1; if (['wall', 'respawn', 'obstacle', 'crashland'].includes(k)) { const q = k[0] + ':' + Math.round(s.s / 100) * 100; where[q] = (where[q] || 0) + 1; } });
    r.start(); const t0 = performance.now(); r.fastForward(400); const R = r.results(), ts = R.map(x => x.time).filter(Boolean), ms = performance.now() - t0;
    if (R.some(x => !x.time)) fail++;
    out.push(ts.reduce((a, b) => a + b, 0) / ts.length);
    console.log(d.id, BOT_LEVELS[lv].name.padEnd(13), 'win', ts[0]?.toFixed(1), 'last', ts.at(-1)?.toFixed(1), 'fin', ts.length, 'best', Math.min(...R.map(x => x.best || 999)).toFixed(1), 'top', Math.max(...r.ships.map(s => s.topSpeed)).toFixed(0), JSON.stringify(ev), Object.entries(where).sort((a, b) => b[1] - a[1]).slice(0, 6).join(' '), (ms | 0) + 'ms');
  }
  for (let i = 1; i < 5; i++) if (out[i] >= out[i - 1]) { console.log('  ! level order', i, out[i - 1].toFixed(1), out[i].toFixed(1)); fail++; }
}
console.log(fail ? 'FAIL ' + fail : 'OK'); process.exitCode = fail ? 1 : 0;
