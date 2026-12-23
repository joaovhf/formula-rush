// Track geometry: a turtle-style builder emits poses, which are resampled into a smooth
// closed ribbon with an orthonormal frame (T forward, N up, R right) every ~2 m.
// Every surface query in the game (physics, AI, rendering) goes through this class.
import * as THREE from 'three';
import { POWER_ROWS } from './config.js';

export const GRAVITY = 40;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export class TrackBuilder {
  constructor({ y = 40, width = 28 } = {}) {
    this.p = V(0, y, 0); this.h = 0; this.w = width; this.roll = 0;
    this.pts = []; this.marks = []; this.emit(this.p, null, 0);
  }
  get dir() { return V(Math.sin(this.h), 0, Math.cos(this.h)); }      // h=0 -> +Z
  get right() { return V(-Math.cos(this.h), 0, Math.sin(this.h)); }   // right = dir x up
  emit(p, up, bank = 0) { this.pts.push({ p: p.clone(), up: up ? up.clone() : null, bank, w: this.w, roll: this.roll }); }
  mark(type, data = {}) { this.marks.push({ type, i: this.pts.length - 1, ...data }); return this; }
  width(w) { this.w = w; return this; }
  // straight, with an eased height change
  fwd(len, climb = 0) {
    const n = Math.max(2, Math.round(len / 4)), p0 = this.p.clone(), d = this.dir;
    for (let i = 1; i <= n; i++) { const t = i / n; this.p = p0.clone().addScaledVector(d, len * t); this.p.y += climb * smooth(t); this.emit(this.p); }
    return this;
  }
  // hill/dip that returns to the same height
  hill(len, height) {
    const n = Math.round(len / 4), p0 = this.p.clone(), d = this.dir;
    for (let i = 1; i <= n; i++) { const t = i / n; this.p = p0.clone().addScaledVector(d, len * t); this.p.y += height * 0.5 * (1 - Math.cos(t * Math.PI * 2)); this.emit(this.p); }
    this.p.y = p0.y; return this;
  }
  // angle in degrees, positive = right
  turn(deg, R, { climb = 0, bank } = {}) {
    const a = deg * Math.PI / 180, len = Math.abs(a) * R, n = Math.max(4, Math.round(len / 4)), s = Math.sign(a);
    const c = this.p.clone().addScaledVector(this.right, s * R), h0 = this.h, y0 = this.p.y;
    if (bank === undefined) bank = clamp(4200 / R, 12, 38);
    for (let i = 1; i <= n; i++) {
      const t = i / n; this.h = h0 - a * t;
      this.p = c.clone().addScaledVector(this.right, -s * R); this.p.y = y0 + climb * smooth(t);
      this.emit(this.p, null, s * bank * Math.PI / 180);
    }
    return this;
  }
  // 360 degree vertical loop, exits shifted sideways so the ribbon never meets itself
  loop(R = 55, shift = 46) {
    this.mark('loop', { R });
    const n = Math.round(2 * Math.PI * R / 4), p0 = this.p.clone(), d = this.dir, r = this.right;
    for (let i = 1; i <= n; i++) {
      const t = i / n, a = t * Math.PI * 2;
      const q = p0.clone().addScaledVector(d, Math.sin(a) * R).addScaledVector(UP, (1 - Math.cos(a)) * R).addScaledVector(r, shift * smooth(t));
      this.emit(q, V().addScaledVector(d, -Math.sin(a)).addScaledVector(UP, Math.cos(a)).normalize());
      this.p = q;
    }
    this.p.y = p0.y; return this.mark('loopEnd');
  }
  // twist about the direction of travel (deg may be 180 to stay inverted)
  twist(len, deg, climb = 0) {
    const n = Math.round(len / 4), p0 = this.p.clone(), d = this.dir, r0 = this.roll;
    for (let i = 1; i <= n; i++) { const t = i / n; this.roll = r0 + deg * Math.PI / 180 * smooth(t); this.p = p0.clone().addScaledVector(d, len * t); this.p.y += climb * smooth(t); this.emit(this.p); }
    return this;
  }
  // ramp, missing surface, landing slope. The gap follows a ballistic arc for `v` m/s.
  jump({ ramp = 60, angle = 12, gap = 90, v = 90, land = 110 } = {}) {
    const d = this.dir, sl = Math.tan(angle * Math.PI / 180), y2 = -GRAVITY / (v * v);
    const run = (len, slopeAt) => { const n = Math.round(len / 4), st = len / n; for (let i = 0; i < n; i++) { this.p = this.p.clone().addScaledVector(d, st); this.p.y += slopeAt((i + .5) / n) * st; this.emit(this.p); } };
    this.mark('ramp'); run(ramp, t => sl * smooth(t * 1.35));
    this.mark('gap'); run(gap, t => sl + y2 * gap * t);
    this.mark('gapEnd'); const s1 = sl + y2 * gap; run(land, t => s1 * (1 - smooth(t)));
    return this.mark('landEnd');
  }
  close(k = 1) { // cubic hermite back to the start pose
    const p0 = this.p.clone(), p1 = this.pts[0].p.clone(), L = p0.distanceTo(p1), d0 = this.dir.multiplyScalar(L * k), d1 = V(0, 0, L * k), n = Math.round(L / 4);
    const at = t => { const a = t * t, b = a * t; return V().addScaledVector(p0, 2 * b - 3 * a + 1).addScaledVector(d0, b - 2 * a + t).addScaledVector(p1, -2 * b + 3 * a).addScaledVector(d1, b - a); };
    for (let i = 1; i < n; i++) {
      const t = i / n, a = at(t - .01), c = at(t), e = at(t + .01), u = c.clone().sub(a), w = e.clone().sub(c);
      const kap = (u.z * w.x - u.x * w.z) / Math.pow(u.length() * w.length(), 1) / ((u.length() + w.length()) / 2); // signed curvature
      this.emit(c, null, clamp(-kap * 4200, -38, 38) * Math.PI / 180);
    }
    return this;
  }
}

function gaussClosed(arr, dim, sigma) {
  const n = arr.length / dim, r = Math.ceil(sigma * 2.5), k = []; let sum = 0;
  for (let i = -r; i <= r; i++) { const g = Math.exp(-i * i / (2 * sigma * sigma)); k.push(g); sum += g; }
  const out = new Float32Array(arr.length);
  for (let i = 0; i < n; i++) for (let d = 0; d < dim; d++) { let a = 0; for (let j = -r; j <= r; j++) a += arr[((i + j + n * 4) % n) * dim + d] * k[j + r]; out[i * dim + d] = a / sum; }
  return out;
}

export class Track {
  constructor(def) {
    this.def = def; this.id = def.id;
    const b = new TrackBuilder(def.builder || {}); def.build(b);
    const P = b.pts, m = P.length, cum = [0];
    for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + P[i % m].p.distanceTo(P[i - 1].p));
    const total = cum[m], n = this.n = Math.round(total / 2), ds = total / n;
    let pos = new Float32Array(n * 3), up = new Float32Array(n * 3), wid = new Float32Array(n), bank = new Float32Array(n), roll = new Float32Array(n), expl = new Float32Array(n * 4);
    for (let i = 0, j = 0; i < n; i++) {
      const s = i * ds; while (cum[j + 1] < s) j++;
      const a = P[j], c = P[(j + 1) % m], t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), q = a.p.clone().lerp(c.p, t);
      pos.set([q.x, q.y, q.z], i * 3); wid[i] = a.w + (c.w - a.w) * t; bank[i] = a.bank + (c.bank - a.bank) * t;
      const cr = (j + 1 === m) ? Math.PI * 2 * Math.round(a.roll / (Math.PI * 2)) : c.roll; roll[i] = a.roll + (cr - a.roll) * t;
      const u = a.up || c.up; if (u) expl.set([u.x, u.y, u.z, 1], i * 4);
    }
    pos = gaussClosed(pos, 3, 5); pos = gaussClosed(pos, 3, 4); wid = gaussClosed(wid, 1, 14); bank = gaussClosed(bank, 1, 16);
    // roll is unwrapped, smooth it through sin/cos
    const sc = new Float32Array(n * 2); for (let i = 0; i < n; i++) { sc[i * 2] = Math.sin(roll[i]); sc[i * 2 + 1] = Math.cos(roll[i]); }
    const T = new Float32Array(n * 3), at = (a, i) => { i = ((i % n) + n) % n; return V(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); };
    for (let i = 0; i < n; i++) { const t = at(pos, i + 1).sub(at(pos, i - 1)).normalize(); T.set([t.x, t.y, t.z], i * 3); }
    for (let i = 0; i < n; i++) {
      const t = at(T, i); let u;
      if (expl[i * 4 + 3]) u = V(expl[i * 4], expl[i * 4 + 1], expl[i * 4 + 2]);
      else { u = UP.clone(); u.addScaledVector(t, -u.dot(t)).normalize(); u.applyAxisAngle(t, bank[i] + Math.atan2(sc[i * 2], sc[i * 2 + 1])); }
      up.set([u.x, u.y, u.z], i * 3);
    }
    up = gaussClosed(up, 3, 5);
    const N = new Float32Array(n * 3), R = new Float32Array(n * 3), S = new Float32Array(n + 1);
    for (let i = 0; i < n; i++) {
      const t = at(T, i), u = at(up, i); u.addScaledVector(t, -u.dot(t)).normalize(); const r = t.clone().cross(u).normalize();
      N.set([u.x, u.y, u.z], i * 3); R.set([r.x, r.y, r.z], i * 3);
      S[i + 1] = S[i] + at(pos, i + 1).distanceTo(at(pos, i));
    }
    // re-uniform: smoothing shrinks arcs slightly, keep mean ds and treat it as the arc parameter
    this.length = S[n]; this.ds = this.length / n;
    Object.assign(this, { pos, T, N, R, width: wid });
    // signed curvature in the local frame: kN bends toward N, kR bends toward R
    this.kN = new Float32Array(n); this.kR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const L = at(pos, i + 1).distanceTo(at(pos, i - 1)), dT = at(T, i + 1).sub(at(T, i - 1)).divideScalar(L);
      this.kN[i] = dT.dot(at(N, i)); this.kR[i] = dT.dot(at(R, i));
    }
    this.kN = gaussClosed(this.kN, 1, 3); this.kR = gaussClosed(this.kR, 1, 3);
    const toS = i => (cum[Math.min(i, m)] / total) * this.length;
    this.gaps = []; this.loops = []; this.tunnels = []; this.boosts = []; this.rings = []; this.obstacles = []; this.branches = []; this.gates = []; this.jumps = [];
    let g, l, tn, br, rp, lR;
    for (const k of b.marks) {
      const s = toS(k.i) + (k.ds || 0);
      if (k.type === 'ramp') rp = s;
      else if (k.type === 'gap') g = s;
      else if (k.type === 'gapEnd') { this.gaps.push({ s0: g, s1: s }); this.jumps.push({ ramp: rp, s0: g, s1: s }); }
      else if (k.type === 'loop') { l = s; lR = k.R; } else if (k.type === 'loopEnd') this.loops.push({ s0: l, s1: s, R: lR });
      else if (k.type === 'tunnel') tn = s; else if (k.type === 'tunnelEnd') this.tunnels.push({ s0: tn, s1: s });
      else if (k.type === 'boost') this.boosts.push({ s, x: k.x || 0, w: k.w || 7, len: 14 });
      else if (k.type === 'ring') this.rings.push({ s, x: k.x || 0, y: k.y ?? 8, r: k.r || 6 });
      else if (k.type === 'obst') this.obstacles.push({ s, kind: k.kind, x: k.x || 0, amp: k.kind === 'crusher' ? 0 : k.amp ?? 9, speed: k.speed || 1, phase: k.phase || 0, hw: k.hw || 3, hl: k.hl || 2, h: k.h || 5 });
      else if (k.type === 'gate') this.gates.push({ s });
      else if (k.type === 'branch') br = { s0: s, side: k.side || 1, off: k.off || 34, h: k.h || 0, w: k.w || 13 };
      else if (k.type === 'branchEnd') this.branches.push({ ...br, s1: s });
    }
    this.obstacles.forEach((o, i) => o.id = i); this.rings.forEach((o, i) => o.id = i); this.powers = this._placePowers();
    this.bounds = new THREE.Box3(); for (let i = 0; i < n; i++) this.bounds.expandByPoint(at(pos, i));
    // coarse XZ hash for scenery clearance
    this._grid = new Map(); for (let i = 0; i < n; i += 4) { const p = at(pos, i), k = Math.floor(p.x / 50) + ',' + Math.floor(p.z / 50); (this._grid.get(k) || this._grid.set(k, []).get(k)).push(i); }
  }
  // rows of three power items every ~480 m, kept away from gaps, landings, forks, obstacles and the grid
  _placePowers() {
    const out = [], L = this.length, n = Math.round(L / 480), near = (s, a, b, m0, m1) => { const u = this.wrap(s - a + m0); return u < this.wrap(b - a) + m0 + m1; };
    const bad = s => s < 150 || s > L - 120 || this.gaps.some(g => near(s, g.s0, g.s1, 150, 170)) || this.branches.some(b => near(s, b.s0, b.s1, 60, 40)) || this.obstacles.some(o => near(s, o.s, o.s, 80, 45)) || this.boosts.some(b => near(s, b.s, b.s, 25, 25));
    let last = -1e9; for (let i = 0; i < n; i++) {
      const c = (i + .5) * L / n; let s = null; for (let d = 0; d < 230 && s === null; d += 10) for (const q of [c + d, c - d]) if (!bad(q) && q - last > 200) { s = q; break; }
      if (s === null) continue; last = s; const set = POWER_ROWS[out.length / 3 % 2], x = Math.min(7, this.widthAt(s) / 2 - 4); for (let k = 0; k < 3; k++) out.push({ id: out.length, s, x: (k - 1) * x, ability: set[(k + i) % 3] });
    }
    return out;
  }
  wrap(s) { const L = this.length; s %= L; return s < 0 ? s + L : s; }
  // shortest signed distance a - b along the lap
  delta(a, b) { let d = this.wrap(a - b); return d > this.length / 2 ? d - this.length : d; }
  _v(arr, s, out) { const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.n, j = (i + 1) % this.n, t = f - Math.floor(f), a = i * 3, b = j * 3; return out.set(arr[a] + (arr[b] - arr[a]) * t, arr[a + 1] + (arr[b + 1] - arr[a + 1]) * t, arr[a + 2] + (arr[b + 2] - arr[a + 2]) * t); }
  _f(arr, s) { const f = this.wrap(s) / this.ds, i = Math.floor(f) % this.n, t = f - Math.floor(f); return arr[i] + (arr[(i + 1) % this.n] - arr[i]) * t; }
  widthAt(s) { return this._f(this.width, s); }
  // Frame at s: {p,T,N,R,w,kN,kR}. Pass a previous frame to avoid allocation.
  frame(s, f) {
    f ||= { p: V(), T: V(), N: V(), R: V() };
    this._v(this.pos, s, f.p); this._v(this.T, s, f.T).normalize(); this._v(this.N, s, f.N); f.N.addScaledVector(f.T, -f.N.dot(f.T)).normalize(); f.R.crossVectors(f.T, f.N);
    f.w = this._f(this.width, s); f.kN = this._f(this.kN, s); f.kR = this._f(this.kR, s); f.s = this.wrap(s); return f;
  }
  // world point from track coords (s along, x right, y above the main surface)
  point(s, x, y, out = V()) { const f = this.frame(s, this._tmp ||= this.frame(0)); return out.copy(f.p).addScaledVector(f.R, x).addScaledVector(f.N, y); }
  // refine s for a world position, starting from a previous guess (local search, so overlaps are safe)
  project(pos, s, f) {
    for (let k = 0; k < 4; k++) {
      f = this.frame(s, f); const dx = pos.x - f.p.x, dy = pos.y - f.p.y, dz = pos.z - f.p.z;
      const e = dx * f.T.x + dy * f.T.y + dz * f.T.z, n = dx * f.N.x + dy * f.N.y + dz * f.N.z, r = dx * f.R.x + dy * f.R.y + dz * f.R.z;
      const st = e / Math.max(.35, 1 - n * f.kN - r * f.kR); s += clamp(st, -12, 12); if (Math.abs(st) < .002) break;
    }
    return this.wrap(s);
  }
  projectGlobal(pos) { let b = 0, bd = 1e18; for (let i = 0; i < this.n; i += 3) { const d = (this.pos[i * 3] - pos.x) ** 2 + (this.pos[i * 3 + 1] - pos.y) ** 2 + (this.pos[i * 3 + 2] - pos.z) ** 2; if (d < bd) { bd = d; b = i; } } return this.project(pos, b * this.ds); }
  inRange(s, a, b) { return this.wrap(s - a) <= b - a; }
  inGap(s) { for (const g of this.gaps) if (this.inRange(s, g.s0, g.s1)) return true; return false; }
  inTunnel(s) { for (const g of this.tunnels) if (this.inRange(s, g.s0, g.s1)) return true; return false; }
  // branch lane centre/height at s, or null. A branch peels off the main ribbon, runs beside it and rejoins.
  branchAt(br, s) {
    const u = this.wrap(s - br.s0), L = br.s1 - br.s0; if (u > L) return null;
    const e = Math.min(180, L * .44), k = smooth(u / e) * smooth((L - u) / e), in0 = this.widthAt(s) / 2 - br.w / 2;
    return { x: br.side * (in0 + (br.off - in0) * k), y: br.h * smooth((k - .5) * 2), w: br.w, k };
  }
  // moving obstacle offset at race time t
  obstacleX(o, t) { return o.x + (o.kind === 'gate' ? 0 : Math.sin(t * o.speed + o.phase) * o.amp); }
  // 'crusher' obstacles raise and lower, others stay at the surface
  obstacleY(o, t) { return o.kind === 'crusher' ? Math.max(0, Math.sin(t * o.speed + o.phase)) * 9 : 0; }
  // horizontal distance from (x,z) to the nearest ribbon sample within ~150 m (else 150)
  distXZ(x, z, minY = -1e9, maxY = 1e9) {
    let b = 22500; const gx = Math.floor(x / 50), gz = Math.floor(z / 50);
    for (let i = gx - 3; i <= gx + 3; i++) for (let j = gz - 3; j <= gz + 3; j++) { const c = this._grid.get(i + ',' + j); if (c) for (const q of c) { const y = this.pos[q * 3 + 1]; if (y < minY || y > maxY) continue; const d = (this.pos[q * 3] - x) ** 2 + (this.pos[q * 3 + 2] - z) ** 2; if (d < b) b = d; } }
    return Math.sqrt(b);
  }
}
