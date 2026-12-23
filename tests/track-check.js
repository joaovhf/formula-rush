import './loader.mjs'; const { Track } = await import('../js/track.js'); const { TRACKS } = await import('../js/tracks.js'); import fs from 'fs';
let bad = 0, svg = '';
TRACKS.forEach((d, k) => {
  const t = new Track(d); let mr = 1e9, mrs, mn = 1e9, mns, tw = 0, tws;
  for (let i = 0; i < t.n; i++) { const r = 1 / Math.abs(t.kR[i] || 1e-9), q = 1 / Math.abs(t.kN[i] || 1e-9); if (r < mr) { mr = r; mrs = i * 2; } if (q < mn) { mn = q; mns = i * 2; }
    const a = i * 3, b = ((i + 1) % t.n) * 3, dt = Math.acos(Math.min(1, t.N[a] * t.N[b] + t.N[a + 1] * t.N[b + 1] + t.N[a + 2] * t.N[b + 2])) / t.ds; if (dt > tw) { tw = dt; tws = i * 2; } }
  let clr = 1e9, cs; for (let i = 0; i < t.n; i += 3) for (let j = i + 60; j < t.n; j += 3) { if (t.n - j + i < 60) continue; const dx = Math.hypot(t.pos[i * 3] - t.pos[j * 3], t.pos[i * 3 + 2] - t.pos[j * 3 + 2]), dy = Math.abs(t.pos[i * 3 + 1] - t.pos[j * 3 + 1]); const c = Math.max(dx - 34, dy - 13); if (c < clr) { clr = c; cs = [i * 2, j * 2, dx | 0, dy | 0]; } }
  console.log(d.id, 'len', t.length | 0, 'minR lat', mr | 0, '@', mrs, 'vert', mn | 0, '@', mns, 'twist', tw.toFixed(4), '@', tws, 'clear', clr.toFixed(1), cs, 'y', t.bounds.min.y | 0, t.bounds.max.y | 0, 'gaps', t.gaps.map(g => [g.s0 | 0, g.s1 | 0]).join('|'));
  if (clr < 0 || mr < 70) bad++;
  const c = t.bounds.getCenter(t.bounds.min.clone()), s = 380 / Math.max(t.bounds.max.x - t.bounds.min.x, t.bounds.max.z - t.bounds.min.z); let p = ''; for (let i = 0; i < t.n; i += 5) p += `${((t.pos[i * 3] - c.x) * s + 200 + k * 400).toFixed(1)},${(200 - (t.pos[i * 3 + 2] - c.z) * s).toFixed(1)} `;
  svg += `<polyline points="${p}" fill="none" stroke="#000"/>` + [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000].filter(q => q < t.length).map(q => { const v = t.point(q, 0, 0); return `<text font-size="11" fill="red" x="${(v.x - c.x) * s + 200 + k * 400}" y="${200 - (v.z - c.z) * s}">${q}</text>`; }).join('');
});
if (process.argv[2]) fs.writeFileSync(process.argv[2], `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="400"><rect width="2000" height="400" fill="#fff"/>${svg}</svg>`);
process.exitCode = bad ? 1 : 0;
