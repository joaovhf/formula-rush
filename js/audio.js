// Fully procedural audio. Drums, SFX and ambience are rendered once into buffers; engine and melodic parts are live synths.
// `new GameAudio(offlineCtx)` accepts any BaseAudioContext, which is how tests/preview-fx.html measures the mix.
const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v, mtof = m => 440 * 2 ** ((m - 69) / 12);

// ---------- sample-level DSP helpers -------------------------------------------------------------------------------------
class SVF { constructor() { this.l = this.b = 0; } run(x, f, q, sr) { const g = 2 * Math.sin(Math.PI * Math.min(f, sr * .16) / sr); this.l += g * this.b; this.h = x - this.l - q * this.b; this.b += g * this.h; return this; } }
const noise = () => Math.random() * 2 - 1, ex = (t, k) => Math.exp(-t * k), saw = p => 2 * (p - Math.floor(p + .5)), att = (t, a) => t < a ? t / a : 1, sq = p => Math.sin(p * TAU) > 0 ? 1 : -1;
function render(ctx, dur, peak, make, stereo = false) {
  const sr = ctx.sampleRate, n = Math.ceil(dur * sr), ch = stereo ? 2 : 1, b = ctx.createBuffer(ch, n, sr);
  for (let c = 0; c < ch; c++) {
    const d = b.getChannelData(c), f = make(sr, c); let m = 1e-6; for (let i = 0; i < n; i++) { const v = f(i / sr); d[i] = v === v ? v : 0; const a = Math.abs(d[i]); if (a > m) m = a; }
    const g = peak / m, fo = Math.min(n, sr * .012 | 0); for (let i = 0; i < n; i++) d[i] *= g * (i > n - fo ? (n - i) / fo : 1);
  }
  return b;
}
// oscillator with its own phase so that pitch sweeps never click
const osc = (sr, w = 0) => { let p = 0; return f => { p += f / sr; const q = p - Math.floor(p); return w === 0 ? Math.sin(q * TAU) : w === 1 ? 2 * q - 1 : w === 2 ? (q < .5 ? 1 : -1) : 4 * Math.abs(q - .5) - 1; }; };

const SFX = { // name: [seconds, peak, factory]
  ui: [.09, .8, sr => { const a = osc(sr), b = osc(sr, 3); return t => (a(1500 + 700 * ex(t, 90)) + .4 * b(3000)) * ex(t, 55) * att(t, .001); }],
  uiBack: [.16, .42, sr => { const a = osc(sr, 3); return t => a(t < .05 ? 880 : 587) * ex(t % .05, 22) * att(t, .001); }],
  count: [.42, .85, sr => { const a = osc(sr), b = osc(sr, 2), c = osc(sr), f = new SVF(); return t => f.run((a(523) * .8 + b(523) * .25) * ex(t, 7), 3200, .9, sr).l + c(131) * ex(t, 16) * .6 + noise() * ex(t, 200) * .3; }],
  go: [1.3, .75, sr => { const o = [523, 784, 1047, 1568].map(f => [f, osc(sr, 1), osc(sr, 1)]), f = new SVF(), s = osc(sr); return t => { let v = 0; for (const [h, a, b] of o) v += a(h) + b(h * 1.007); return f.run(v * .25, 700 + 6500 * ex(t, 3.2), .7, sr).l * ex(t, 2.6) * att(t, .003) + s(40 + 120 * ex(t, 22)) * ex(t, 6) * .9 + noise() * ex(t, 26) * .3; }; }],
  nitro: [1.5, .8, sr => { const f = new SVF(), g = new SVF(), a = osc(sr, 1), s = osc(sr); return t => { const e = att(t, .05) * ex(t, 1.9), n = noise(); return Math.tanh(f.run(n, 260 + 4200 * (1 - ex(t, 5)) * ex(t, .9), .35, sr).b * 1.6 * e + g.run(n, 6500, .7, sr).h * .16 * e + a(70 + 260 * (1 - ex(t, 3.5))) * .22 * e + s(38 + 150 * ex(t, 18)) * ex(t, 5) * 1.2); }; }],
  boost: [.8, .7, sr => { const a = osc(sr, 1), b = osc(sr, 1), f = new SVF(), n = new SVF(); return t => { const p = 180 * 2 ** (Math.min(t, .28) * 9), e = att(t, .004) * ex(t, 4.6); return f.run(a(p) + b(p * 1.5), 800 + p * 3, .45, sr).l * .5 * e + n.run(noise(), 1500 + 6000 * t, .5, sr).b * .6 * e; }; }],
  collision: [.75, .9, sr => { const s = osc(sr), f = new SVF(), m = [317, 523, 811, 1289, 1973].map(h => [h, osc(sr), 9 + h / 160]); return t => { let v = 0; for (const [h, o, k] of m) v += o(h * (1 + .02 * ex(t, 40))) * ex(t, k); return Math.tanh((s(42 + 170 * ex(t, 34)) * ex(t, 9) * 1.5 + f.run(noise(), 400 + 5200 * ex(t, 24), .6, sr).l * ex(t, 11) * 1.7 + v * .22) * 1.5); }; }],
  scrape: [.34, .5, sr => { const f = new SVF(), g = new SVF(), a = osc(sr, 1); return t => { const n = noise() * (Math.random() < .35 ? 1.6 : .5), e = att(t, .02) * ex(t, 6); return Math.tanh((f.run(n, 2700 + 500 * Math.sin(t * 90), .16, sr).b + g.run(n, 4900, .2, sr).b * .6 + a(143 + 30 * noise()) * .2) * e * 1.4); }; }],
  land: [.6, .85, sr => { const s = osc(sr), f = new SVF(), h = osc(sr); return t => Math.tanh(s(38 + 95 * ex(t, 20)) * ex(t, 7.5) * 1.7) + f.run(noise(), 900 * ex(t, 5) + 120, .8, sr).l * ex(t, 9) * .9 + h(220 + 160 * t) * ex(t, 8) * .1; }],
  perfect: [1.1, .65, sr => { const o = [659, 988, 1319, 1976].map(f => [f, osc(sr), osc(sr)]), s = osc(sr); return t => { let v = 0; o.forEach(([f, c, m], i) => { const u = t - i * .055; if (u > 0) v += Math.sin(TAU * f * u + 2.2 * ex(u, 9) * Math.sin(TAU * f * 3.01 * u)) * ex(u, 4.4); }); return v * .4 + s(45 + 90 * ex(t, 22)) * ex(t, 9) * .7; }; }],
  shield: [1.1, .6, sr => { const a = osc(sr), m = osc(sr), b = osc(sr, 1), f = new SVF(), l = osc(sr); return t => { const p = 110 + 330 * (1 - ex(t, 9)), e = att(t, .03) * ex(t, 2.8); return (Math.sin(m(p * 2.01) * 3 * ex(t, 3) + t * TAU * p) * .7 + f.run(b(p / 2) + b(p * .7527), 500 + 2600 * (1 - ex(t, 8)), .35, sr).l * .4) * e * (.8 + .2 * l(17)) + noise() * ex(t, 30) * .15; }; }],
  shockwave: [1.7, .92, sr => { const s = osc(sr), s2 = osc(sr, 1), f = new SVF(), g = new SVF(); return t => Math.tanh((s(28 + 190 * ex(t, 11)) * ex(t, 2.7) * 1.7 + f.run(noise(), 120 + 5200 * ex(t, 5.5), .5, sr).l * ex(t, 3.4) * 1.3 + g.run(s2(55 * (1 + 3 * ex(t, 9))), 300 + 2600 * ex(t, 6), .25, sr).b * ex(t, 4) * .5) * 1.5); }],
  phase: [1.2, .55, sr => { const o = [osc(sr, 3), osc(sr), osc(sr, 1)], f = new SVF(); return t => { const st = Math.floor(t * 34), j = (Math.sin(st * 12.9898) * 43758.5) % 1, e = att(t, .12) * ex(t, 2.6), p = 420 + 900 * t + j * 260; return f.run((o[0](p) + o[1](p * 1.503) + o[2](p * .5) * .5) * (.55 + .45 * Math.sin(t * 160)), 900 + 1700 * (1 + Math.sin(t * 23)), .3, sr).b * e; }; }],
  gravity: [1.1, .8, sr => { const a = osc(sr), b = osc(sr, 1), f = new SVF(), n = new SVF(); return t => { const p = 45 * 2 ** (Math.min(1, t * 2.1) * 3), e = att(t, .01) * ex(t, 3.1); return Math.tanh((a(p) * 1.2 + f.run(b(p * 2), 300 + p * 5, .35, sr).l * .5) * e * 1.4 + n.run(noise(), 500 + 5000 * t, .3, sr).b * e * .4); }; }],
  stabil: [.75, .85, sr => { const a = osc(sr, 2), b = osc(sr), f = new SVF(), c = osc(sr); return t => { const w = Math.sin(t * TAU * (26 - 22 * Math.min(1, t * 2))), k = ex(Math.abs(t - .42), 40); return f.run(a(196 + w * 60 * ex(t, 5)), 1500, .4, sr).l * .35 * ex(t, 3.6) + b(784) * ex(Math.max(0, t - .4), 12) * (t > .4 ? .7 : 0) + c(90) * k * .9 + noise() * k * .12; }; }],
  ring: [.7, .5, () => t => { let v = 0; [1319, 1760, 2637].forEach((f, i) => { const u = t - i * .045; if (u > 0) v += Math.sin(TAU * f * u + 1.4 * ex(u, 14) * Math.sin(TAU * f * 2 * u)) * ex(u, 8) * (1 - i * .15); }); return v; }],
  lap: [1.1, .55, sr => { const f = new SVF(); return t => { let v = 0; [587, 880, 1175].forEach((h, i) => { const u = t - i * .1; if (u > 0) v += (saw(h * u) + saw(h * 1.006 * u)) * ex(u, 5) * att(u, .003); }); return f.run(v * .4, 4200 * ex(t, 1.5) + 500, .7, sr).l; }; }],
  finish: [3, .75, sr => { const f = new SVF(), s = osc(sr), N = [[0, 57], [0, 64], [0, 69], [.17, 72], [.34, 76], [.51, 81], [.51, 57], [.51, 72], [.51, 76], [.51, 64]].map(([a, m]) => [a, mtof(m)]); return t => { let v = 0; for (const [a, h] of N) { const u = t - a; if (u > 0) v += (saw(h * u) + saw(h * 1.005 * u) + saw(h * .996 * u)) * ex(u, a === .51 ? 1.2 : 5) * att(u, .004); } const u = t - .51; return Math.tanh(f.run(v * .16, 1200 + 5500 * ex(Math.abs(t - .55), 1.7), .7, sr).l + (u > 0 ? s(42 + 130 * ex(u, 18)) * ex(u, 3.5) + noise() * ex(u, 3) * .12 : 0)); }; }],
  trick: [.65, .5, sr => { const n = new SVF(), a = osc(sr, 3), b = osc(sr); return t => n.run(noise(), 700 + 5200 * Math.sin(Math.min(1, t * 3) * Math.PI), .3, sr).b * Math.sin(Math.min(1, t * 2.6) * Math.PI) * .7 + (t > .2 ? (a(988) + b(1480)) * ex(t - .2, 9) * .45 : 0); }],
  eliminate: [1.8, .8, sr => { const a = osc(sr, 1), b = osc(sr, 1), f = new SVF(), s = osc(sr); return t => { const p = 330 * 2 ** (-t * 2.1); return Math.tanh(f.run(a(p) + b(p * .944), 2600 * ex(t, 1.7) + 90, .3, sr).l * ex(t, 1.7) * .8 + s(32 + 110 * ex(t, 9)) * ex(t, 3.2) * 1.1 + noise() * ex(t, 9) * .3); }; }],
  warning: [.5, .45, sr => { const a = osc(sr, 2), f = new SVF(); return t => f.run(a(t % .25 < .11 ? 932 : 698), 2600, .7, sr).l * (t % .25 < .22 ? 1 : 0) * ex(t, 2); }],
};
SFX.spark = SFX.scrape; SFX.explosion = SFX.shockwave; SFX.respawn = SFX.shield; SFX.overdrive = SFX.nitro;

const DRUM = {
  kick: [.42, .95, sr => { const s = osc(sr); return t => Math.tanh(s(45 + 165 * ex(t, 38) + 700 * ex(t, 300)) * ex(t, 8.5) * 1.9) + noise() * ex(t, 420) * .25; }],
  hardkick: [.4, .95, sr => { const s = osc(sr), f = new SVF(); return t => f.run(Math.tanh(s(48 + 230 * ex(t, 34)) * ex(t, 7.5) * 6) * ex(t, 5), 2600 * ex(t, 9) + 220, .9, sr).l; }],
  snare: [.28, .8, sr => { const a = osc(sr), b = osc(sr), f = new SVF(); return t => (a(190 + 60 * ex(t, 50)) + b(331) * .5) * ex(t, 24) * .7 + f.run(noise(), 1900, .8, sr).h * ex(t, 17) * .8; }],
  clap: [.35, .7, sr => { const f = new SVF(); return t => { const e = t < .03 ? ex(t % .01, 260) : ex(t - .03, 17); return f.run(noise(), 1500, .45, sr).b * e; }; }],
  hat: [.07, .5, sr => { const f = new SVF(); return t => f.run(noise(), 7500, 1, sr).h * ex(t, 75); }],
  open: [.3, .45, sr => { const f = new SVF(); return t => f.run(noise() + .4 * sq(t * 5400) + .3 * sq(t * 8130), 7500, .9, sr).h * ex(t, 13) * att(t, .003); }],
  tom: [.4, .7, sr => { const s = osc(sr); return t => s(85 + 130 * ex(t, 18)) * ex(t, 9) + noise() * ex(t, 110) * .2; }],
  metal: [.25, .5, sr => { const o = [443, 709, 1151, 1723].map(h => [h, osc(sr, 2)]), f = new SVF(); return t => { let v = 0; for (const [h, q] of o) v += q(h); return f.run(v, 2300, .4, sr).b * ex(t, 19); }; }],
  crash: [2.2, .5, sr => { const f = new SVF(); return t => f.run(noise(), 4200, .9, sr).h * ex(t, 2.3) * att(t, .002); }],
  rise: [1, .5, sr => { const f = new SVF(); return t => f.run(noise(), 300 + 7000 * t * t, .3, sr).b * t * t; }],
};

// ---------- songs --------------------------------------------------------------------------------------------------------
// Patterns are 16 steps per bar, x = hit, o = soft. `prog` = scale degree of the chord in each bar. `lead` = [step, degree, length]
// over a 4-bar phrase (degrees relative to the song root, so motifs keep their identity while harmony moves).
const MIN = [0, 2, 3, 5, 7, 8, 10], DOR = [0, 2, 3, 5, 7, 9, 10], PHR = [0, 1, 3, 5, 7, 8, 10], LYD = [0, 2, 4, 6, 7, 9, 11], HMIN = [0, 2, 3, 5, 7, 8, 11];
const FORM = 'i i b b A A A A B B B B v v v v b b B B C C C C'.split(' ').flatMap(c => [c, c]); // 48 bars: intro, build, drops, breakdown, finale
const SONGS = {
  menu: { bpm: 92, root: 38, scale: DOR, prog: [0, 5, 3, 4, 0, 2, 3, 6], gain: .8, calm: true, form: 'v v v v i i A A A A v v B B B B'.split(' ').flatMap(c => [c, c]),
    kick: ['x.....x...x.....'], snare: ['........o.......'], hat: ['..o...o...o..oo.'], open: ['................'], bass: ['x.......x..x....'], bassP: { w: 'triangle', f: 500, q: 1, env: 300, d: .5, g: .55 },
    arp: [0, 2, 4, 7, 4, 2, 4, 9], arpS: ['x.x.x.x.x.x.x.x.'], arpP: { w: 'sine', fm: 2, fi: 1.6, d: .5, g: .16, oct: 24 }, pad: { w: 'sawtooth', f: 900, g: .13 },
    lead: [[0, 7, 6], [8, 9, 3], [12, 8, 4], [16, 7, 10], [32, 4, 6], [40, 6, 6], [48, 7, 12]], lead2: [[0, 11, 8], [12, 9, 4], [16, 8, 12], [32, 9, 6], [40, 7, 4], [48, 4, 14]], leadP: { w: 'triangle', f: 2400, d: .7, g: .16, oct: 12, glide: .06 } },
  neon: { bpm: 128, root: 41, scale: MIN, prog: [0, 0, 5, 6, 0, 2, 5, 4], gain: 1, drum: 'kick',
    kick: ['x...x...x...x...', 'x...x...x...x.x.'], snare: ['....x.......x...'], sn: 'clap', hat: ['o.x.o.x.o.x.o.xo'], open: ['..x...x...x...x.'], perc: ['...o..o....o..o.'],
    bass: ['..xx..xx..xx..xx', '.xxx.xxx.xxx.xxx'], bassP: { w: 'sawtooth', f: 320, q: 7, env: 1500, d: .16, g: .5, sub: .5 },
    arp: [0, 4, 7, 9, 7, 4, 11, 9], arpS: ['x.xx.xx.x.xx.xx.'], arpP: { w: 'square', f: 2200, d: .16, g: .1, oct: 24 }, pad: { w: 'sawtooth', f: 1500, g: .12 }, stab: ['x..x..x.........', 'x..x..x...x..x..'],
    lead: [[0, 7, 3], [3, 7, 3], [6, 9, 4], [10, 8, 2], [12, 7, 4], [16, 4, 6], [24, 6, 4], [28, 7, 4], [32, 9, 3], [35, 9, 3], [38, 11, 4], [44, 9, 4], [48, 8, 6], [56, 6, 6]], lead2: [[0, 14, 4], [4, 12, 2], [6, 11, 4], [12, 9, 4], [16, 11, 8], [26, 9, 2], [28, 8, 4], [32, 9, 4], [36, 7, 2], [38, 9, 6], [48, 11, 4], [52, 12, 4], [56, 13, 8]], leadP: { w: 'sawtooth', f: 3200, d: .3, g: .17, oct: 12, glide: .03, uni: 3 } },
  ice: { bpm: 138, root: 45, scale: DOR, prog: [0, 6, 3, 5, 0, 4, 5, 6], gain: 1, drum: 'kick',
    kick: ['x...x...x...x...', 'x...x...x..xx...'], snare: ['....x.......x...', '....x..o....x..o'], sn: 'snare', hat: ['xoxoxoxoxoxoxoxo'], open: ['..x...x...x...x.'],
    bass: ['..x...x...x...x.', '..x.x.x...x.x.xx'], bassP: { w: 'sawtooth', f: 260, q: 3, env: 900, d: .2, g: .5, sub: .6 },
    arp: [0, 7, 4, 9, 11, 7, 14, 9, 4, 11, 7, 2], arpS: ['xxxxxxxxxxxxxxxx'], arpP: { w: 'sine', fm: 3.5, fi: 2.4, d: .28, g: .12, oct: 24 }, pad: { w: 'sawtooth', f: 2100, g: .13 }, stab: ['................'],
    lead: [[0, 11, 8], [8, 9, 4], [12, 8, 4], [16, 9, 12], [32, 7, 8], [40, 8, 4], [44, 9, 4], [48, 4, 14]], lead2: [[0, 14, 6], [6, 13, 6], [12, 11, 4], [16, 13, 6], [22, 11, 6], [28, 9, 4], [32, 11, 6], [38, 9, 6], [44, 8, 4], [48, 9, 6], [54, 11, 10]], leadP: { w: 'sine', fm: 1, fi: 1.8, d: .8, g: .19, oct: 12, glide: .02 } },
  volcano: { bpm: 150, root: 40, scale: PHR, prog: [0, 0, 0, 1, 0, 0, 5, 1], gain: .78, drum: 'hardkick',
    kick: ['x...x...x...x...', 'x...x...x...x.xx', 'x..xx...x..xx...'], snare: ['....x.......x...', '....x.......x.oo'], sn: 'snare', hat: ['..x...x...x...x.', '..xo..xo..xo..xo'], open: ['..x...x...x...x.'], perc: ['x..x..x..x..x.x.', '......x..x....x.'], pc: 'metal',
    bass: ['.xxx.xxx.xxx.xxx', '.xx.xx.xx.xx.xxx'], bassP: { w: 'sawtooth', f: 420, q: 9, env: 1300, d: .13, g: .5, sub: .5, dist: 1 },
    arp: [0, 0, 1, 0, 7, 0, 8, 7], arpS: ['x..x..x.x..x..x.'], arpP: { w: 'square', f: 1200, d: .12, g: .11, oct: 12 }, pad: { w: 'sawtooth', f: 800, g: .12 }, stab: ['x.....x.........', 'x..x..x..x..x...'],
    lead: [[0, 7, 2], [3, 7, 2], [6, 8, 6], [14, 7, 2], [16, 5, 2], [19, 5, 2], [22, 4, 8], [32, 7, 2], [35, 7, 2], [38, 10, 6], [46, 8, 2], [48, 7, 10]], lead2: [[0, 14, 3], [3, 12, 3], [6, 11, 4], [12, 8, 4], [16, 7, 12], [32, 11, 3], [35, 12, 3], [38, 14, 4], [44, 15, 4], [48, 14, 14]], leadP: { w: 'square', f: 2300, d: .24, g: .14, oct: 0, glide: .05, uni: 2 } },
  alien: { bpm: 132, root: 37, scale: HMIN, prog: [0, 0, 3, 5, 0, 5, 3, 4], gain: 1, drum: 'kick',
    kick: ['x.....x...x.....', 'x..x..x...x..x..'], snare: ['....x.......x...', '....x..o.o..x...'], sn: 'snare', hat: ['x.xxx.x.x.xxx.xx'], open: ['......x.......x.'], perc: ['..x..x....x..x.x'], pc: 'tom',
    bass: ['x.xx.x.xx.x.xx.x', 'xx.x.xx.x.xx.x.x'], bassP: { w: 'sawtooth', f: 380, q: 16, env: 2100, d: .17, g: .4, acid: 1, sub: .35 },
    arp: [0, 3, 6, 7, 10, 7, 13, 4], arpS: ['x..x..x..x..x.x.'], arpP: { w: 'sine', fm: 1.41, fi: 3.5, d: .3, g: .13, oct: 24 }, pad: { w: 'triangle', f: 1800, g: .22 }, stab: ['................', '...x......x.....'],
    lead: [[0, 7, 5], [6, 8, 2], [8, 6, 6], [16, 7, 10], [28, 4, 4], [32, 9, 5], [38, 8, 2], [40, 6, 6], [48, 4, 12]], lead2: [[0, 11, 4], [4, 13, 4], [8, 14, 6], [16, 13, 4], [20, 11, 8], [32, 9, 4], [36, 8, 4], [40, 6, 8], [52, 7, 10]], leadP: { w: 'sine', fm: .5, fi: 2.2, d: .5, g: .2, oct: 12, glide: .12 } },
  orbital: { bpm: 174, root: 43, scale: MIN, prog: [0, 0, 5, 5, 3, 3, 6, 4], gain: 1, drum: 'kick',
    kick: ['x.........x.....', 'x.x.......x..x..'], snare: ['....x.......x...', '....x..o.o..x..o'], sn: 'snare', hat: ['x.x.x.x.x.x.x.x.', 'x.xxx.xxx.xxx.xx'], open: ['..............x.'], perc: ['..o...oo..o...o.'],
    bass: ['x.....x...x.....', 'x..x..x...x.x...'], bassP: { w: 'sawtooth', f: 420, q: 4, env: 500, d: .42, g: .42, reese: 1, sub: .7 },
    arp: [0, 4, 7, 11, 14, 11, 7, 4], arpS: ['x.x.x.x.x.x.x.x.', 'x.xxx.xxx.xxx.xx'], arpP: { w: 'triangle', f: 5000, d: .2, g: .15, oct: 24 }, pad: { w: 'sawtooth', f: 1700, g: .13 }, stab: ['................', 'x.....x.........'],
    lead: [[0, 7, 12], [12, 9, 4], [16, 11, 14], [32, 9, 12], [44, 8, 4], [48, 7, 8], [56, 6, 8]], lead2: [[0, 14, 8], [8, 13, 4], [12, 11, 4], [16, 9, 8], [24, 11, 8], [32, 12, 8], [40, 11, 4], [44, 9, 4], [48, 8, 8], [56, 9, 8]], leadP: { w: 'sawtooth', f: 2900, d: .55, g: .16, oct: 12, glide: .05, uni: 3 } },
};
// which layers play in each section
const LAYERS = { i: { k: 1, h: 1, a: 1, p: 0 }, b: { k: 1, s: 1, h: 1, b: 1, a: 1, p: 1 }, A: { k: 1, s: 1, h: 1, o: 1, b: 1, a: 1, l: 1, t: 1, c: 1 }, B: { k: 1, s: 1, h: 1, o: 1, b: 1, a: 1, p: 1, l: 2, c: 1, t: 1 }, C: { k: 1, s: 1, h: 1, o: 1, b: 1, a: 1, p: 1, l: 3, c: 1, t: 1 }, v: { a: 1, p: 1, l: 1, soft: 1 } };

class Song {
  constructor(A, name, at) {
    this.A = A; this.name = name; this.d = SONGS[name]; const c = this.c = A.ctx; this.step = 0; this.next = at; this.s16 = 60 / this.d.bpm / 4; this.form = this.d.form || FORM;
    this.out = c.createGain(); this.out.gain.value = this.d.gain; this.out.connect(A.musicIn); this.pump = c.createGain(); this.pump.connect(this.out);
    this.dry = c.createGain(); this.dry.gain.value = 1; this.dry.connect(this.out); this.last = 0;
    this.del = c.createDelay(1.5); this.del.delayTime.value = Math.min(1.4, this.s16 * 3); const fb = c.createGain(), lp = c.createBiquadFilter(); fb.gain.value = .38; lp.type = 'lowpass'; lp.frequency.value = 3200; this.send = c.createGain(); this.send.gain.value = .32;
    this.send.connect(this.del); this.del.connect(lp); lp.connect(fb); fb.connect(this.del); lp.connect(this.pump); this.rv = c.createGain(); this.rv.gain.value = .3; this.rv.connect(A.reverbIn); this.pump.gain.value = 1;
    this.dist = c.createWaveShaper(); const cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh((i / 128 - 1) * 3.2) * .8; this.dist.curve = cv; this.dist.connect(this.pump);
  }
  note(deg, oct = 0) { const s = this.d.scale, n = s.length, o = Math.floor(deg / n); return this.d.root + s[deg - o * n] + 12 * o + oct; }
  hit(name, t, g = 1, pan = 0) { const c = this.c, s = c.createBufferSource(), v = c.createGain(); s.buffer = this.A.buf(name, DRUM); v.gain.value = g; s.connect(v); if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; v.connect(p); p.connect(this.dry); } else v.connect(this.dry); s.start(t); return s; }
  // one voice: up to 3 detuned oscillators (or an FM pair) -> resonant lowpass -> amp
  voice(P, m, t, len, g, dest, { from = 0, cut = 1, send = 0, rv = 0, pan = 0 } = {}) {
    const c = this.c, f = mtof(m), a = c.createGain(), d = Math.max(len, .05), end = t + d + (P.r || .08), hold = P.d ? Math.min(d, P.d * 3) : d; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + (P.a || .004));
    if (P.d) a.gain.setTargetAtTime(g * .25, t + (P.a || .004), P.d); a.gain.setTargetAtTime(0, t + hold, (P.r || .08) / 3); let head = a;
    if (P.f) { const q = c.createBiquadFilter(); q.type = 'lowpass'; q.Q.value = P.q || .8; const b = Math.min(9000, P.f * cut); q.frequency.setValueAtTime(Math.min(12000, b + (P.env || 0) * cut), t); q.frequency.setTargetAtTime(b, t, (P.d || .3) * .6); q.connect(a); head = q; }
    const n = P.uni || 1, stop = end + .1; 
    for (let i = 0; i < n; i++) { const o = c.createOscillator(); o.type = P.w; if (from) { o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(f, t + (P.glide || .03)); } else o.frequency.setValueAtTime(f, t); o.detune.value = n > 1 ? (i / (n - 1) - .5) * (P.det || 22) : 0;
      if (P.fm) { const mo = c.createOscillator(), mg = c.createGain(); mo.frequency.value = f * P.fm; mg.gain.setValueAtTime(f * P.fm * P.fi, t); mg.gain.setTargetAtTime(f * P.fm * P.fi * .15, t, (P.d || .3) * .7); mo.connect(mg); mg.connect(o.frequency); mo.start(t); mo.stop(stop); }
      if (n > 1) { const k = c.createGain(); k.gain.value = 1 / Math.sqrt(n); o.connect(k); k.connect(head); } else o.connect(head); o.start(t); o.stop(stop); }
    let out = a; if (pan && c.createStereoPanner) { out = c.createStereoPanner(); out.pan.value = pan; a.connect(out); }
    out.connect(dest); if (send) out.connect(this.send); if (rv) out.connect(this.rv); return f;
  }
  tick(step, t) {
    const d = this.d, s = step % 16, bar = Math.floor(step / 16), B = bar % this.form.length, sec = this.form[B], L = LAYERS[sec], cyc = Math.floor(bar / this.form.length), T = this.s16, pat = (a, k = 0) => a && a[(k + (sec === 'B' || sec === 'C' ? 1 : 0) + (bar >> 3)) % a.length];
    let b0 = B; while (b0 > 0 && this.form[b0 - 1] === sec) b0--; let b1 = B; while (b1 < this.form.length - 1 && this.form[b1 + 1] === sec) b1++; // section bounds
    const q = (B - b0 + s / 16) / (b1 - b0 + 1), lastBar = B === b1 && !d.calm, nextS = this.form[(b1 + 1) % this.form.length], rise = sec === 'b' || (sec === 'v' && !d.calm && q > .5), fill = lastBar && s >= 12, chord = d.prog[bar % d.prog.length];
    const drop = lastBar && sec === 'b' && s >= 14, h = (p, i = s) => p && (p[i] === 'x' ? 1 : p[i] === 'o' ? .45 : 0), swing = d.calm && s % 2 ? T * .12 : 0; t += swing;
    // drums
    if (L.k && !drop) { const v = h(pat(d.kick)); if (v && !(sec === 'b' && lastBar && s >= 8)) { this.hit(d.drum || 'kick', t, v * (d.calm ? .5 : .82)); const g = this.pump.gain; g.setValueAtTime(d.calm ? .7 : .32, t); g.linearRampToValueAtTime(1, t + Math.min(.24, T * 3.4)); } }
    if (L.s) { const v = h(pat(d.snare)); if (v && !(sec === 'b' && q > .5)) this.hit(d.sn || 'snare', t, v * .62); }
    if (sec === 'b' && q >= .5 && !drop && !d.calm) { const r = q < .75 ? s % 4 === 0 : q < .88 ? s % 2 === 0 : 1; if (r) this.hit(d.sn || 'snare', t, .12 + .34 * (q - .5) * 2); }
    if (fill && sec !== 'b' && sec !== 'v') this.hit(s === 15 ? 'snare' : 'tom', t, .42, (s - 13.5) * .25);
    if (L.h) { const v = h(pat(d.hat)); if (v) this.hit('hat', t, v * (sec === 'i' ? .26 : .46) * (.85 + .3 * ((step * 7) % 5) / 5), .18); } if (L.o && h(pat(d.open))) this.hit('open', t, .34, -.12);
    if (d.perc && (L.t || sec === 'b')) { const v = h(pat(d.perc)); if (v) this.hit(d.pc || 'metal', t, v * .24, s % 3 ? .45 : -.45); }
    if (!d.calm && B === b0 && s === 0 && (L.c || sec === 'v')) this.hit('crash', t, .34); if (!d.calm && lastBar && s === 0 && (rise || nextS !== sec)) { const r = this.hit('rise', t, .3); r.playbackRate.value = 1 / (T * 16); }
    // bass: cutoff opens during builds and drifts inside drops
    if (L.b && !drop) { const p = pat(d.bass), v = h(p); if (v) { let len = 1; while (len < 6 && s + len < 16 && p[s + len] === '.') len++; const P = d.bassP, jump = P.acid ? [0, 12, 0, 0, 7, 0, 12, 0][(step * 5 + (bar >> 1)) % 8] : (s === 14 && bar % 2 ? 12 : 0), m = this.note(chord, m0(d.root + d.scale[chord % 7]) + jump), cut = sec === 'b' ? .35 + q : P.acid ? .5 + 1.1 * (.5 - .5 * Math.cos(bar * .785 + s * .05)) : .85 + .5 * Math.sin(bar * .6 + s * .1), D = P.dist ? this.dist : this.pump;
      if (P.reese) this.voice({ w: 'sawtooth', uni: 2, det: 38, f: P.f, q: P.q, env: P.env, d: P.d }, m + 12, t, T * len * .95, P.g, D, { cut }); else this.voice(P, m + 12, t, T * Math.min(len, 1.6) * .9, P.g * v, D, { cut, from: P.acid && this.lb && s % 4 === 3 ? this.lb : 0 });
      this.lb = mtof(m + 12); if (P.sub) this.voice({ w: 'sine', a: .006, r: .05 }, m < 34 ? m + 12 : m, t, T * Math.min(len, 3) * .9, P.sub * .5, this.pump); } }
    // arpeggio
    if (L.a && h(pat(d.arpS))) { const n = this.an = ((this.an || 0) + 1), deg = chord + d.arp[(n + (cyc && bar % 8 > 3 ? 3 : 0)) % d.arp.length], quiet = sec === 'i' ? .35 + .65 * q : sec === 'v' ? .8 : L.l > 1 ? .7 : .9; this.voice(d.arpP, this.note(deg, d.arpP.oct), t, T * 1.4, d.arpP.g * 1.35 * quiet, this.pump, { cut: sec === 'i' || rise ? .35 + 1.1 * q : 1, send: 1, rv: 1, pan: n % 2 ? .35 : -.35 }); }
    // pads: one chord per bar
    if (L.p && s === 0) { const P = { w: d.pad.w, f: d.pad.f, a: T * 3, r: T * 5, uni: 2, det: 16 }; [0, 2, 4, 6].forEach((k, i) => this.voice(P, fold(this.note(chord + k, 12)), t, T * 15, d.pad.g * (L.soft ? .95 : .75), this.pump, { cut: rise ? .5 + 1.6 * q : .9 + .3 * Math.sin(bar * .5), rv: 1, pan: (i - 1.5) * .4 })); }
    if (L.t && d.stab && h(pat(d.stab))) [0, 2, 4].forEach(k => this.voice({ w: 'sawtooth', f: 1300, q: 2, env: 2600, d: .1, uni: 2, det: 24 }, fold(this.note(chord + k, 24)), t, T * 1.2, .085, this.pump, { send: 1, rv: 1 }));
    // lead: A = motif one, B = motif two, C = both in dialogue; breakdown plays it sparsely, transposed on later cycles
    if (L.l) { const ph = (bar - (this.form.length * cyc + b0)) % 4 * 16 + s, two = L.l === 2 || (L.l === 3 && (B - b0) % 8 >= 4), src = two ? d.lead2 : d.lead; for (const [st, deg, len] of src) if (st === ph) { const m = this.note(deg, d.root > 41 ? d.leadP.oct : d.leadP.oct + 12), f = this.voice(d.leadP, m, t, T * len * .92, d.leadP.g * 1.35 * (L.soft ? .7 : 1), this.pump, { from: this.ll || 0, send: 1, rv: 1, cut: L.soft ? .55 : 1 }); if (L.l === 3) this.voice(d.leadP, this.note(deg - 2, d.root > 41 ? d.leadP.oct : d.leadP.oct + 12), t, T * len * .92, d.leadP.g * .45, this.pump, { rv: 1, pan: .3 }); this.ll = f; } }
  }
  pumpTo(until) { const now = this.c.currentTime; if (this.next < now - .3) this.next = now + .04; while (this.next < until) { this.tick(this.step++, this.next); this.next += this.s16; } }
  stop(at, fade = .7) { this.dead = true; const g = this.out.gain; g.cancelScheduledValues(at); g.setTargetAtTime(0, at, fade / 4); this.rv.gain.setTargetAtTime(0, at, fade / 4); setTimeout(() => { try { this.out.disconnect(); this.rv.disconnect(); this.send.disconnect(); this.del.disconnect(); } catch { } }, (fade + 1) * 1000); }
}
const m0 = m => m >= 45 ? -24 : -12, fold = m => { while (m > 74) m -= 12; while (m < 53) m += 12; return m; };

// ---------- ambience loops ------------------------------------------------------------------------------------------------
const AMB = {
  neon: sr => { const a = new SVF(), b = new SVF(), h = osc(sr, 1), f = new SVF(); let c = 0; return t => { const n = noise(); c += (n - c) * .01; const pass = Math.exp(-(((t % 5.1) - 2.4) ** 2) * 2.2); return a.run(c * 9, 90, .8, sr).l * 1.1 + b.run(n, 380 + 420 * pass, .5, sr).b * (.05 + .3 * pass) + f.run(h(50), 240, .5, sr).l * .1; }; },
  ice: sr => { const a = new SVF(), b = new SVF(); return t => { const n = noise(), g = .5 + .5 * Math.sin(t * .63) * Math.sin(t * 1.7 + 1); return a.run(n, 420 + 520 * g, .12, sr).b * (.25 + .5 * g) + b.run(n, 1500 + 900 * Math.sin(t * .9), .07, sr).b * .14 * g; }; },
  volcano: sr => { const a = new SVF(), s = osc(sr); let c = 0, bt = 0, bf = 90, bl = 9; return t => { c += (noise() - c) * .012; bl += 1 / sr; if (bl > bt) { bl = 0; bt = .08 + Math.random() * .4; bf = 60 + Math.random() * 170; } return a.run(c * 12, 110, .6, sr).l + s(bf * (1 + bl * 5)) * ex(bl, 17) * att(bl, .008) * .5 + (Math.random() < .0004 ? noise() * .8 : 0); }; },
  alien: sr => { const a = new SVF(), o = osc(sr), m = osc(sr), p = osc(sr), p2 = osc(sr); let w = 0, dl = .5, f = 1500, k = 0, len = .3; return t => { w += 1 / sr; if (w > dl) { w = 0; dl = .35 + Math.random() * 1.3; f = 900 + Math.random() * 2600; k = Math.random() * 2 - 1; len = .08 + Math.random() * .3; } const e = w < len ? Math.sin(w / len * Math.PI) : 0; return o(f * (1 + k * w * 1.6 + .09 * m(24))) * e * .25 + (p(73.4) + p2(110.4)) * (.2 + .1 * Math.sin(t * .8)) + a.run(noise(), 2800 + 900 * Math.sin(t * .7), .1, sr).b * .06 * (.5 + .5 * Math.sin(t * 43)); }; },
  orbital: sr => { const o = [55, 82.6, 110.3, 164.6].map(f => [f, osc(sr)]), a = new SVF(), b = osc(sr); return t => { let v = 0; o.forEach(([f, q], i) => v += q(f) * (.3 - i * .05) * (.7 + .3 * Math.sin(t * (.5 + i * .3)))); const u = t % 3.2; return v + a.run(noise(), 600, .4, sr).b * .08 + (u < .5 ? b(1960) * ex(u, 12) * .06 : 0); }; },
};
AMB.menu = AMB.orbital;

export class GameAudio {
  constructor(ctx = null) { this.ctx = null; this.mv = .7; this.sv = .8; this.cache = new Map(); this.want = null; this.wantAmb = null; this.lastPlay = {}; if (ctx) this._init(ctx); }
  unlock() {
    try {
      if (!this.ctx) { const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; this._init(new C({ latencyHint: 'interactive' })); this.live = true; this._prebuild(); }
      if (this.ctx.state !== 'running' && this.ctx.resume && !this.held) this.ctx.resume()?.catch?.(() => { });
      if (!this.blip) { this.blip = 1; const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(); }
      this._timer(); if (this.want && !this.song) this.music(this.want); if (this.wantAmb && !this.amb) this.ambience(this.wantAmb);
    } catch (e) { console.warn('audio indisponivel', e); }
  }
  _init(c) {
    this.ctx = c; const G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    // master: glue limiter, then a soft clip that can't exceed 0.97
    const clip = c.createWaveShaper(), cv = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1, a = Math.abs(x); cv[i] = Math.sign(x) * (a < .7 ? a : .7 + .27 * Math.tanh((a - .7) / .27)); } clip.curve = cv; clip.connect(c.destination);
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 6; lim.ratio.value = 14; lim.attack.value = .002; lim.release.value = .14; lim.connect(clip); this.master = G(.62, lim);
    this.musicBus = G(this.mv, this.master); const mc = c.createDynamicsCompressor(); mc.threshold.value = -16; mc.knee.value = 10; mc.ratio.value = 3; mc.attack.value = .012; mc.release.value = .16; mc.connect(this.musicBus); const hs = c.createBiquadFilter(), ls = c.createBiquadFilter(); hs.type = 'highshelf'; hs.frequency.value = 2600; hs.gain.value = 5; ls.type = 'lowshelf'; ls.frequency.value = 130; ls.gain.value = -3; ls.connect(hs); hs.connect(mc); this.musicIn = G(.68, ls);
    this.sfxBus = G(this.sv, this.master); this.engBus = G(.55, this.sfxBus); this.ambBus = G(.3, this.sfxBus);
    const ir = render(c, 2, .5, (sr) => { const f = new SVF(); return t => f.run(noise(), 5200 * ex(t, 1.5) + 400, .9, sr).l * ex(t, 3.1) * att(t, .004); }, true), rv = c.createConvolver(); rv.buffer = ir; this.reverbIn = G(.55, rv); rv.connect(this.musicIn);
    const ti = render(c, .9, .5, sr => { const f = new SVF(); return t => f.run(noise(), 2400, .8, sr).l * ex(t, 5.5) + (t % .062 < .0015 ? noise() * 2 * ex(t, 5) : 0); }, true), tr = c.createConvolver(); tr.buffer = ti; this.tunIn = G(0, tr); tr.connect(this.sfxBus); const er = G(.45, this.tunIn); this.engBus.connect(er); this.sfxRv = G(.14, this.reverb2());
  }
  reverb2() { const c = this.ctx, d = c.createDelay(.5), f = c.createGain(), l = c.createBiquadFilter(); d.delayTime.value = .11; f.gain.value = .35; l.type = 'lowpass'; l.frequency.value = 2600; d.connect(l); l.connect(f); f.connect(d); l.connect(this.sfxBus); return d; }
  buf(name, lib) { const k = (lib === DRUM ? 'd:' : 's:') + name; let b = this.cache.get(k); if (!b) { const [d, p, f] = lib[name]; b = render(this.ctx, d, p, f); this.cache.set(k, b); } return b; }
  _prebuild() { const q = [...Object.keys(DRUM).map(n => [n, DRUM]), ...['count', 'go', 'collision', 'boost', 'nitro', 'land', 'scrape', ...Object.keys(SFX)].map(n => [n, SFX])]; const go = () => { const n = q.shift(); if (!n || !this.ctx) return; this.buf(...n); setTimeout(go, 12); }; go(); }
  _timer() { if (this.timer || !this.ctx || !this.ctx.resume) return; this.timer = setInterval(() => { if (this.song && this.ctx.state === 'running') this.song.pumpTo(this.ctx.currentTime + .16); }, 30); }
  setVolumes(music, sfx) { this.mv = clamp(+music || 0, 0, 1); this.sv = clamp(+sfx || 0, 0, 1); if (!this.ctx) return; const t = this.ctx.currentTime; this.musicBus.gain.setTargetAtTime(this.mv, t, .03); this.sfxBus.gain.setTargetAtTime(this.sv, t, .03); }
  music(name) {
    if (name && !SONGS[name]) name = 'menu'; this.want = name || null; if (!this.ctx || (this.song && this.song.name === name)) return; const t = this.ctx.currentTime;
    if (this.song) { this.song.stop(t); this.song = null; } if (name) this.song = new Song(this, name, t + .12);
  }
  play(name, gain = 1, pan = 0) {
    if (!this.ctx || !SFX[name] || (this.live && this.ctx.state !== 'running') || !(gain > .01)) return; const c = this.ctx, t = c.currentTime, gap = name === 'scrape' || name === 'spark' ? .11 : .035; if (this.lastPlay[name] > t - gap) return; this.lastPlay[name] = t;
    try { const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.buf(name, SFX); if (!/^(ui|count|go|lap|finish)/.test(name)) s.playbackRate.value = .94 + Math.random() * .12; g.gain.value = Math.min(1.5, gain); s.connect(g); let o = g; if (pan && c.createStereoPanner) { o = c.createStereoPanner(); o.pan.value = clamp(pan, -1, 1); g.connect(o); } o.connect(this.sfxBus); if (!/^(ui|scrape|spark)/.test(name)) o.connect(this.sfxRv); s.start(t); s.onended = () => { try { o.disconnect(); g.disconnect(); } catch { } }; } catch { }
  }
  _engine() {
    const c = this.ctx, E = this.eng = { t: -1, top: 0 }, G = (v, to) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; }, F = (ty, f, q, to) => { const b = c.createBiquadFilter(); b.type = ty; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }, O = (w, to, det = 0) => { const o = c.createOscillator(); o.type = w; o.detune.value = det; o.connect(to); o.start(); return o; };
    E.out = G(0, this.engBus); E.lp = F('lowpass', 400, 2.2, E.out); const ws = c.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh((i / 128 - 1) * 2.2); ws.curve = cv; ws.connect(E.lp); E.body = G(.3, ws);
    E.o = [O('sawtooth', E.body, -9), O('sawtooth', E.body, 9), O('square', G(.45, E.body), 3)]; E.subG = G(.3, E.out); E.sub = O('sine', E.subG); E.trem = G(.08, E.out.gain); E.lfo = O('sine', E.trem);
    E.whG = G(0, E.out); E.wh = [O('triangle', E.whG), O('sine', G(.5, E.whG))]; // turbine whine
    const nb = render(c, 2.3, .8, () => noise), N = (to) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; s.connect(to); s.start(0, Math.random() * 2); return s; };
    E.tG = G(0, E.out); E.tF = F('bandpass', 1200, 5, E.tG); E.nG = G(0, E.out); E.nF = F('bandpass', 500, .7, E.nG); E.wG = G(0, E.out); E.wF = F('bandpass', 900, .55, E.wG); E.src = [N(E.tF), N(E.nF), N(E.wF)];
  }
  // call every frame; parameters are updated ~30x/s and smoothed on the audio thread
  engine(ship, inTunnel = false) {
    const c = this.ctx; if (!c) return; if (!ship) { if (this.eng && !this.eng.off) { this.eng.off = true; this.eng.out.gain.setTargetAtTime(0, c.currentTime, .12); this.eng.trem.gain.setTargetAtTime(0, c.currentTime, .1); this.tunIn.gain.setTargetAtTime(0, c.currentTime, .2); } return; }
    if (!this.eng) this._engine(); const E = this.eng, t = c.currentTime; if (t - E.t < .03 && !E.off) return; E.t = t; E.off = false;
    const v = clamp((ship.speed || 0) / 150, 0, 1.2), th = clamp(ship.throttle || 0, 0, 1), n = ship.nitro ? 1 : 0, b = clamp(ship.boost || 0, 0, 1), S = (p, x, k = .06) => p.setTargetAtTime(x, t, k), cls = { heavy: .78, agile: 1.18, speedster: 1.07 }[ship.cls] || 1;
    // six virtual "gears" give the pitch some shape instead of one endless sweep
    const gr = v * 5.2, g = gr - Math.floor(gr), f = (44 + 72 * v + 15 * g * (.3 + th) + 12 * th + 16 * n + 9 * b) * cls * (ship.airborne ? 1.09 : 1);
    S(E.o[0].frequency, f); S(E.o[1].frequency, f * 1.004); S(E.o[2].frequency, f * .5); S(E.sub.frequency, f * .5); S(E.lp.frequency, 260 + 900 * v + 1100 * th * (.4 + v) + 1500 * n + 700 * b); S(E.lfo.frequency, 11 + 34 * v);
    S(E.out.gain, .34 + .1 * th + .06 * v); S(E.trem.gain, .05 * (1 - v * .6)); S(E.body.gain, .2 + .16 * th + .08 * n); S(E.subG.gain, .32 - .1 * v); S(E.wh[0].frequency, (f * 7.1 + 260 * v) * (1 + .05 * n), .1); S(E.wh[1].frequency, f * 10.65 + 390 * v, .1); S(E.whG.gain, .012 + .035 * v * (.35 + th));
    S(E.tF.frequency, 700 + 3300 * v + 900 * n); S(E.tG.gain, .1 + .3 * v * (.3 + .7 * th)); S(E.nF.frequency, 380 + 500 * v + 500 * n, .15); S(E.nG.gain, .75 * n + .4 * b + .1 * (ship.brake || 0) * v, n ? .05 : .2); S(E.wF.frequency, 500 + 1900 * v + 300 * (ship.drift || 0)); S(E.wG.gain, .42 * v * v + .22 * (ship.drift || 0) * v + (ship.airborne ? .12 * v : 0), .12); S(this.tunIn.gain, inTunnel ? 1 : 0, .15);
  }
  ambience(theme) {
    this.wantAmb = theme && AMB[theme] ? theme : null; if (!this.ctx || (this.amb && this.amb.name === this.wantAmb)) return; const c = this.ctx, t = c.currentTime;
    if (this.amb) { const a = this.amb; a.g.gain.setTargetAtTime(0, t, .3); a.s.stop(t + 1.5); this.amb = null; } if (!this.wantAmb) return;
    const k = 'a:' + theme; let b = this.cache.get(k);
    if (!b) { // 9 s at low rate, end crossfaded into the start so the loop has no seam
      const sr = 22050, L = sr * 9, X = sr, raw = new Float32Array(L + X), f = AMB[theme](sr); let m = 1e-6; for (let i = 0; i < L + X; i++) raw[i] = f(i / sr); b = c.createBuffer(1, L, sr); const d = b.getChannelData(0);
      for (let i = 0; i < L; i++) { const w = i < X ? i / X : 1; d[i] = raw[i] * Math.sqrt(w) + (i < X ? raw[L + i] * Math.sqrt(1 - w) : 0); if (Math.abs(d[i]) > m) m = Math.abs(d[i]); } for (let i = 0; i < L; i++) d[i] *= .8 / m; this.cache.set(k, b);
    }
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 1.5); s.connect(g); g.connect(this.ambBus); s.start(t); this.amb = { name: theme, s, g };
  }
  suspend() { this.held = true; try { this.ctx?.suspend?.()?.catch?.(() => { }); } catch { } }
  resume() { this.held = false; try { this.ctx?.resume?.()?.catch?.(() => { }); } catch { } }
  dispose() { clearInterval(this.timer); this.timer = null; this.song = null; try { this.ctx?.close?.(); } catch { } this.ctx = null; }
}
export const AUDIO_NAMES = { sfx: Object.keys(SFX), music: Object.keys(SONGS), ambience: Object.keys(AMB) };
