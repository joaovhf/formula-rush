// Formula Rush — ship models: lofted hulls, PBR paint with procedural liveries, moving neon reflections.
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_LOOK } from './config.js';

export const glowUniforms = {
  uC1: { value: new THREE.Color('#19e3ff') }, uC2: { value: new THREE.Color('#ff2bd6') }, uS: { value: 0 }, uAmt: { value: 0 },
  uRight: { value: new THREE.Vector3(-1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uFwd: { value: new THREE.Vector3(0, 0, 1) },
};
/** Copies values into the shared uniforms. Accepts {uC1:{value}|raw, ...}. */
export function setTrackGlow(u) {
  for (const k in u) {
    const dst = glowUniforms[k]; if (!dst) continue;
    const v = u[k] && u[k].value !== undefined ? u[k].value : u[k];
    if (typeof v === 'number') dst.value = v; else if (dst.value.isColor) dst.value.set(v); else dst.value.copy(v);
  }
}
const NITRO = ['#3aa8ff', '#ff9a1f', '#ff2fd0', '#7dff2f'];

/* ------------------------------------------------------------------ geometry kernel */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;

/** Monotone cubic (Fritsch-Carlson) over uniformly spaced keys: smooth but never overshoots. */
function sample(keys, t) {
  const n = keys.length - 1; t = clamp(t, 0, n); const i = Math.min(n - 1, Math.floor(t)), f = t - i, out = [];
  const h00 = (1 + 2 * f) * (1 - f) * (1 - f), h10 = f * (1 - f) * (1 - f), h01 = f * f * (3 - 2 * f), h11 = f * f * (f - 1);
  for (let c = 0; c < keys[0].length; c++) {
    const d = keys[i + 1][c] - keys[i][c], dp = i > 0 ? keys[i][c] - keys[i - 1][c] : d, dn = i < n - 1 ? keys[i + 2][c] - keys[i + 1][c] : d;
    const m = (a, b) => a * b <= 0 ? 0 : 2 * a * b / (a + b);
    out.push(h00 * keys[i][c] + h10 * m(dp, d) + h01 * keys[i + 1][c] + h11 * m(d, dn));
  }
  return out;
}
/** Rings of points -> non-indexed skin. orient: 'auto' (closed volume) or boolean flip. */
function skin(rings, { flip = 'auto', capA = true, capB = true, crease = .6 } = {}) {
  const p = [], tri = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (x * x + y * y + z * z > 1e-14) p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  const R = rings[0].length;
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < R; j++) {
    const k = (j + 1) % R, a = rings[i][j], b = rings[i][k], c = rings[i + 1][j], d = rings[i + 1][k];
    tri(a, b, c); tri(b, d, c);
  }
  const cap = (r, s) => {
    const c = [0, 0, 0]; for (const q of r) { c[0] += q[0] / R; c[1] += q[1] / R; c[2] += q[2] / R; }
    for (let j = 0; j < R; j++) { const k = (j + 1) % R; s ? tri(c, r[j], r[k]) : tri(c, r[k], r[j]); }
  };
  if (capA) cap(rings[0], false); if (capB) cap(rings[rings.length - 1], true);
  let f = flip;
  if (f === 'auto') {
    let v = 0; for (let i = 0; i < p.length; i += 9) v += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) + p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
    f = v < 0;
  }
  if (f) for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return toCreasedNormals(g, crease);
}
const se = (c, e) => Math.sign(c) * Math.pow(Math.abs(c), 2 / e);
function secPoint(k, a) { const c = Math.cos(a), s = Math.sin(a), up = s >= 0, e = up ? k[6] : k[7]; return [k[1] + k[3] * se(c, e), k[2] + (up ? k[4] : k[5]) * se(s, e), k[0]]; }
/** Hull: keys nose->tail [z, cx, cy, halfW, hTop, hBottom, expTop, expBottom]; exp<2 = sharp chine, >3 = boxy. */
class Hull {
  constructor(keys) { this.keys = keys; }
  geo(R, N, o = {}) {
    const rings = [], total = (this.keys.length - 1) * N;
    for (let i = 0; i <= total; i++) { const k = sample(this.keys, i / N), r = []; for (let j = 0; j < R; j++) r.push(secPoint(k, j / R * Math.PI * 2)); rings.push(r); }
    return skin(rings, { flip: true, ...o });
  }
  at(z, deg, off = 0) { // surface point at z (monotone hulls only)
    let a = 0, b = this.keys.length - 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; sample(this.keys, m)[0] > z ? a = m : b = m; }
    const k = sample(this.keys, a), r = deg * Math.PI / 180, p = secPoint(k, r), q = secPoint(k, r + .02), q0 = secPoint(k, r - .02);
    const dx = q[0] - q0[0], dy = q[1] - q0[1], l = Math.hypot(dx, dy) || 1, n = [dy / l, -dx / l, 0];
    return { p: [p[0] + n[0] * off, p[1] + n[1] * off, z], n };
  }
}
const AF = [0, .025, .1, .28, .55, .82, 1];
/** Aerofoil blade: keys [x, y, zLeadingEdge, chord, thickness, camber]. */
function blade(keys, N = 1, st = AF) {
  const rings = [], total = (keys.length - 1) * N;
  for (let i = 0; i <= total; i++) {
    const t = i / N, k = N === 1 ? keys[i] : sample(keys, t), a = sample(keys, t - .05), b = sample(keys, t + .05);
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; // thickness dir = z x span
    const nx = -dy, ny = dx, ring = [], pt = (u, s) => {
      const th = 5 * k[4] * (.2969 * Math.sqrt(u) - .126 * u - .3516 * u * u + .2843 * u ** 3 - .1015 * u ** 4), c = k[5] * 4 * u * (1 - u), o = c + s * th;
      return [k[0] + nx * o, k[1] + ny * o, k[2] - u * k[3]];
    };
    for (const u of st) ring.push(pt(u, 1)); for (let j = st.length - 2; j > 0; j--) ring.push(pt(st[j], -1));
    rings.push(ring);
  }
  return skin(rings, { crease: .7 });
}
/** Flat tube along path [{p,n}], width w across, height h along normal. */
function strip(path, w, h, taper = false) {
  const V = a => new THREE.Vector3(...a), rings = path.map((q, i) => {
    const A = V(path[Math.max(0, i - 1)].p), T = V(path[Math.min(path.length - 1, i + 1)].p).sub(A).normalize(), n = V(q.n), S = new THREE.Vector3().crossVectors(T, n).normalize();
    n.crossVectors(S, T); const f = taper ? Math.sin(Math.PI * clamp(i / (path.length - 1), .06, .94)) * .8 + .2 : 1, P = V(q.p);
    return [[-1, -1], [1, -1], [1, .4], [.6, 1], [-.6, 1], [-1, .4]].map(([a, b]) => [P.x + S.x * a * w * f / 2 + n.x * b * h / 2, P.y + S.y * a * w * f / 2 + n.y * b * h / 2, P.z + S.z * a * w * f / 2 + n.z * b * h / 2]);
  });
  return skin(rings);
}
/** Chamfered block, optionally tapered to the front/back and rotated. */
function block(x, y, z, w, h, d, { b = .03, ry = 0, rx = 0, rz = 0, tf = 1, tb = 1 } = {}) {
  const ring = (zz, s, k) => [[-1, -1, 1, 0], [1, -1, -1, 0], [1, -1, 0, 1], [1, 1, 0, -1], [1, 1, -1, 0], [-1, 1, 1, 0], [-1, 1, 0, -1], [-1, -1, 0, 1]].map(([a, c, i, j]) => [(a * w / 2 + i * b) * s * k, (c * h / 2 + j * b) * k, zz]);
  const g = skin([ring(-d / 2, tb, 1 - b * 2 / Math.max(w, h)), ring(-d / 2 + b, tb, 1), ring(d / 2 - b, tf, 1), ring(d / 2, tf, 1 - b * 2 / Math.max(w, h))], { crease: .3 });
  if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return g.translate(x, y, z);
}
function mirrorX(g) {
  g = g.clone(); for (const n of ['position', 'normal']) { const a = g.attributes[n]; for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i)); }
  for (const n in g.attributes) { const a = g.attributes[n], s = a.itemSize, r = a.array; for (let i = 0; i < a.count; i += 3) for (let k = 0; k < s; k++) { const t = r[(i + 1) * s + k]; r[(i + 1) * s + k] = r[(i + 2) * s + k]; r[(i + 2) * s + k] = t; } }
  return g;
}

/* ------------------------------------------------------------------ parts builder */
// finish = [r,g,b, roughness, metalness, weave]
const F = {
  carbon: [.055, .06, .07, .38, .25, 1], matte: [.035, .038, .045, .72, .1, 0], dark: [.012, .013, .016, .85, .1, 0], steel: [.42, .44, .48, .3, 1, 0],
  chrome: [.86, .88, .92, .08, 1, 0], gun: [.16, .17, .2, .34, .95, 0], ti: [.5, .36, .28, .3, 1, 0], gold: [.9, .58, .2, .22, 1, 0], white: [.8, .82, .85, .3, .1, 0], suit: [.16, .02, .02, .7, 0, 0],
};
class Parts {
  constructor(d) { this.d = d; this.hi = d > .9; this.lo = d < .5; this.b = { paint: [], mech: [], glass: [], glow: [], halo: [], flap: [], flapP: [] }; this.thr = []; this.R = this.lo ? 12 : this.hi ? 24 : 16; this.N = this.lo ? 1 : this.hi ? 4 : 2; }
  put(k, g, both) { this.b[k].push(g); if (both) this.b[k].push(mirrorX(g)); return this; }
  paint(g, both) { return this.put('paint', atlasUV(g), both && false) && (both ? this.put('paint', atlasUV(stripUV(mirrorX(g)))) : this); }
  mech(g, f, both, bin = 'mech') {
    const n = g.attributes.position.count, c = new Float32Array(n * 3), m = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c.set(f.slice(0, 3), i * 3); m.set(f.slice(3), i * 3); }
    boxUV(g, 8); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aMR', new THREE.BufferAttribute(m, 3)); return this.put(bin, g, both);
  }
  glow(g, kind, both, keepUV) { const n = g.attributes.position.count; if (!keepUV) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1)); return this.put('glow', g, both); }
  halo(g, kind) { if (g.index) g = g.toNonIndexed(); const n = g.attributes.position.count; g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(n).fill(kind), 1)); return this.put('halo', g); }
  hull(keys, mat, both, o) { const h = new Hull(keys), g = h.geo(o?.R || this.R, o?.N || this.N, o); mat === 'paint' ? this.paint(g, both) : mat === 'glass' ? (boxUV(g, 1), this.put('glass', g, both)) : this.mech(g, mat, both); return h; }
  line(h, z0, z1, deg, w, kind = 0, both = true, n = 9, off = .008) { const p = []; if (this.lo) n = 6; for (let i = 0; i <= n; i++) p.push(h.at(lerp(z0, z1, i / n), deg, off)); return this.glow(strip(p, w, .03, true), kind, both); }
  rail(h, z0, z1, deg, w, t, f, both = true, n = 9) { const p = []; for (let i = 0; i <= n; i++) p.push(h.at(lerp(z0, z1, i / n), deg, 0)); return this.mech(strip(p, w, t, true), f, both); }
  vents(h, z0, z1, deg, w, n, both = true) { if (this.lo) return; for (let i = 0; i < n; i++) { const z = lerp(z0, z1, i / (n - 1)), a = h.at(z, deg - w, .004), b = h.at(z - .05, deg, .012), c = h.at(z, deg + w, .004); this.mech(strip([a, b, c], .055, .035), i % 2 ? F.matte : F.dark, both); } }
  /** Turbine nozzle: hollow bell, petals, stator blades, glowing core, exhaust plume. */
  engine(x, y, z, r, f = F.gun, len = .7) {
    const R = this.lo ? 10 : this.hi ? 24 : 16, k = (zz, rr) => [zz, x, y, rr, rr, rr, 2, 2];
    this.mech(new Hull([k(z + len, r * 1.12), k(z + len * .55, r * 1.2), k(z + len * .3, r * 1.13), k(z + .02, r * 1.0), k(z - .02, r * .95), k(z + .06, r * .88), k(z + len * .62, r * .8)]).geo(R, this.lo ? 1 : 2, { capA: false, capB: false }), f);
    if (!this.lo) for (const [zz, s] of [[len * .62, 1.225], [len * .4, 1.19]]) this.mech(new THREE.TorusGeometry(r * s, r * .045, 5, R).toNonIndexed().translate(x, y, z + zz), F.chrome);
    if (this.hi) for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, g = block(0, r * 1.06, z + .13, r * .5, .022, .3, { b: .007, tb: .72, rx: -.12 }); this.mech(g.rotateZ(a).translate(x, y, 0), i % 2 ? F.ti : F.steel); }
    const disc = new THREE.CircleGeometry(r * .82, R).toNonIndexed(); { const u = disc.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2 - 1, u.getY(i) * 2 - 1); }
    this.glow(disc.rotateY(Math.PI).translate(x, y, z + len * .5), 1, false, true);
    this.glow(new THREE.TorusGeometry(r * .9, r * .035, 5, R).toNonIndexed().translate(x, y, z + .03), 5);
    if (!this.lo) {
      const n = this.hi ? 9 : 6; for (let i = 0; i < n; i++) this.mech(blade([[-.02, r * .2, z + len * .36 + .05, .1, .025, 0], [.05, r * .84, z + len * .36 + .05, .13, .02, 0]], 1, [0, .4, 1]).rotateZ(i / n * Math.PI * 2).translate(x, y, 0), F.gun);
      this.mech(new THREE.ConeGeometry(r * .24, r * .8, 14).toNonIndexed().rotateX(-Math.PI / 2).translate(x, y, z + len * .22), F.chrome);
    }
    const plume = new THREE.CylinderGeometry(1, 1, 1, this.lo ? 10 : 18, 4, true).toNonIndexed().rotateX(Math.PI / 2); // +z = uv.y 1 (root)
    const pa = plume.attributes.position, uu = plume.attributes.uv; for (let i = 0; i < pa.count; i++) { const v = 1 - uu.getY(i), rr = r * .8 * (1 - v * .72); pa.setXYZ(i, x + pa.getX(i) * rr, y + pa.getY(i) * rr, z + .12); uu.setXY(i, uu.getX(i), v); }
    this.halo(plume, 2);
    const c = new THREE.PlaneGeometry(r * 5.5, r * 5.5).rotateY(Math.PI).translate(x, y, z - .06); this.halo(c, 0);
    this.thr.push({ pos: new THREE.Vector3(x, y, z - .05), radius: r });
  }
  pad(x, y, z, r, both = true) {
    const d = new THREE.CircleGeometry(r, this.lo ? 12 : 24).toNonIndexed(), u = d.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2 - 1, u.getY(i) * 2 - 1);
    this.glow(d.rotateX(Math.PI / 2).translate(x, y - .03, z), 2, both, true);
    this.mech(new THREE.TorusGeometry(r * 1.08, r * .14, 5, this.lo ? 10 : 18).toNonIndexed().rotateX(Math.PI / 2).translate(x, y, z), F.steel, both);
  }
  pilot(y, z, s = 1) { // seat, shoulders, helmet, visor
    const S = (r, a, b, c) => new THREE.SphereGeometry(r, this.lo ? 8 : 16, this.lo ? 6 : 10).toNonIndexed().scale(a, b, c);
    this.mech(S(.15 * s, 1, 1.08, 1.18).translate(0, y + .17 * s, z), F.white); this.mech(S(.153 * s, .93, .5, 1.12).translate(0, y + .165 * s, z + .022 * s), F.chrome);
    this.glow(block(0, y + .31 * s, z + .02, .03, .02, .22, { b: .005 }), 4);
    if (this.lo) return;
    this.mech(S(.2 * s, 1.25, .55, .8).translate(0, y - .03, z - .04), F.suit); this.mech(block(0, y + .1, z - .27 * s, .34 * s, .5 * s, .1, { rx: -.2 }), F.matte); this.mech(block(0, y + .02, z + .42 * s, .4 * s, .09, .12), F.dark);
    this.glow(block(0, y + .075, z + .4 * s, .28 * s, .012, .05, { b: .003, rx: -.5 }), 4);
  }
  /** Dark cockpit deck hugging the hull under the canopy. */
  deck(h, z0, z1, half, f = F.matte) { const rings = [], n = this.lo ? 5 : 10; for (let i = 0; i <= n; i++) { const z = lerp(z0, z1, i / n), w = half * Math.sqrt(Math.max(.02, Math.sin(Math.PI * clamp(i / n, .02, .98)))), a = [], b = []; for (let j = 0; j <= 6; j++) { const d = 90 - w + w * j / 3; a.push(h.at(z, d, .012).p); b.unshift(h.at(z, d, -.03).p); } rings.push(a.concat(b)); } return this.mech(skin(rings), f); }
  antenna(x, y, z, h = .4) { if (this.lo) return; this.mech(blade([[x, y, z, .09, .02, 0], [x, y + h, z - .16, .015, .006, 0]]), F.gun); this.glow(block(x, y + h, z - .165, .022, .022, .03, { b: .004 }), 3); }
}
const stripUV = g => { g.deleteAttribute('uv'); return g; };
const NV = new THREE.Vector3(), NU = new THREE.Vector3(), NW = new THREE.Vector3();
function faceN(a, i) { NV.fromBufferAttribute(a, i); NU.fromBufferAttribute(a, i + 1).sub(NV); NW.fromBufferAttribute(a, i + 2).sub(NV); return NU.cross(NW).normalize(); }
function boxUV(g, s) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) { const n = faceN(p, i), ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z); for (let k = i; k < i + 3; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); uv[k * 2] = (ay >= ax && ay >= az || az > ax ? x : z) * s; uv[k * 2 + 1] = (ay >= ax && ay >= az ? z : y) * s; } }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
// Atlas (v down): top/bottom planar in v 0-.5, right side (-X) .5-.75, left side .75-1; u = z.
const uZ = z => (z + 4.2) / 8.4, vTop = x => (x + 2.4) / 4.8 * .5, vSide = (y, left) => (left ? .75 : .5) + clamp((1.5 - y) / 2.4, .004, .996) * .25;
function atlasUV(g) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) { const n = faceN(p, i), top = Math.abs(n.y) > .58 || Math.abs(n.y) > Math.abs(n.x) * 1.0, left = n.x > 0; for (let k = i; k < i + 3; k++) { uv[k * 2] = uZ(p.getZ(k)); uv[k * 2 + 1] = top ? vTop(p.getX(k)) : vSide(p.getY(k), left); } }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

/* ------------------------------------------------------------------ the four ships */
const SHIPS = {
  balanced(P) {
    const body = P.hull([[3.85, 0, -.33, .09, .05, .05, 2, 2], [3.3, 0, -.27, .2, .1, .09, 2.3, 3], [2.3, 0, -.12, .3, .19, .17, 2.3, 3], [1.2, 0, 0, .44, .28, .27, 2.6, 3.4], [.2, 0, .04, .58, .34, .36, 2.6, 3.4], [-1, 0, .08, .66, .5, .4, 2.1, 3], [-2.2, 0, .1, .58, .47, .38, 2, 2.6], [-3, 0, .12, .5, .4, .4, 2, 2]], 'paint');
    // hollow side pods with coke-bottle waist
    const pods = [[1.28, 1.1, -.02, .4, .25, .27, 3.2, 3.6], [1.18, 1.12, -.02, .46, .3, .32, 3.2, 3.8], [.6, 1.14, -.01, .53, .35, .36, 3, 4], [-.4, 1.12, 0, .54, .36, .37, 2.6, 4], [-1.6, .98, .02, .44, .3, .34, 2.3, 3.4], [-2.75, .84, .04, .29, .27, .28, 2, 2]];
    const pod = P.hull(pods, 'paint', true, { capA: false });
    P.hull([[.35, 1.06, -.02, .3, .18, .2, 3, 3], [1.2, 1.1, -.02, .39, .24, .26, 3.2, 3.6], [1.3, 1.1, -.02, .405, .255, .275, 3.2, 3.6], [1.24, 1.1, -.02, .43, .28, .3, 3.2, 3.6]], F.dark, true, { capB: false, N: 2 });
    for (const y of [-.13, .01, .14]) if (!P.lo) P.mech(blade([[.76, y, 1.2, .3, .03, 0], [1.44, y, 1.12, .3, .03, 0]]), F.gun, true);
    P.line(pod, 1.05, -2.3, 14, .055); P.line(pod, .9, -1.2, -28, .03, 0); P.rail(pod, 1.1, -2.6, 62, .05, .03, F.chrome);
    P.vents(pod, -.5, -1.5, 80, 24, 6);
    // canopy + airbox spine
    P.hull([[1.45, 0, .2, .05, .03, .05, 2, 2], [1, 0, .22, .24, .19, .1, 2.2, 2], [.35, 0, .26, .34, .4, .1, 2.1, 2], [-.3, 0, .3, .34, .47, .1, 2.1, 2], [-.85, 0, .36, .27, .38, .1, 2, 2], [-1.1, 0, .4, .2, .28, .1, 2, 2]], 'glass');
    P.deck(body, 1.2, -.75, 40); P.pilot(.36, -.1); P.mech(blade([[-.36, .33, .95, .1, .05, 0], [-.3, .62, .5, .1, .05, 0], [0, .79, .2, .12, .05, 0], [.3, .62, .5, .1, .05, 0], [.36, .33, .95, .1, .05, 0]], P.lo ? 1 : 3), F.ti);
    const spine = P.hull([[-.62, 0, .74, .16, .13, .12, 2.4, 2.4], [-.8, 0, .74, .2, .17, .2, 2.4, 2], [-1.5, 0, .62, .17, .2, .3, 2, 2], [-2.4, 0, .5, .09, .16, .3, 2, 2], [-3.1, 0, .42, .03, .1, .2, 2, 2]], 'paint', false, { capA: false });
    P.hull([[-1, 0, .73, .1, .08, .08, 2.4, 2.4], [-.6, 0, .74, .155, .125, .12, 2.4, 2.4], [-.64, 0, .74, .175, .145, .14, 2.4, 2.4]], F.dark, false, { capB: false, N: 2 });
    P.line(spine, -.95, -2.9, 90, .03, 0, false);
    // front wing: three-element cascade with endplates, twin pylons
    P.paint(blade([[0, -.42, 3.62, .5, .06, -.02], [.7, -.44, 3.5, .52, .06, -.02], [1.55, -.36, 3.02, .4, .04, -.02]], 1), true);
    P.mech(blade([[.24, -.35, 3.18, .28, .035, -.03], [.8, -.35, 3.06, .3, .035, -.03], [1.55, -.27, 2.7, .24, .03, -.03]]), F.carbon, true);
    P.mech(blade([[.42, -.24, 2.96, .2, .03, -.02], [1.55, -.17, 2.52, .18, .025, -.02]]), F.carbon, true);
    P.paint(blade([[1.56, -.5, 3.16, .95, .035, 0], [1.64, -.2, 2.98, .84, .035, 0], [1.6, .06, 2.6, .46, .025, 0]]), true); P.glow(blade([[1.61, .05, 2.66, .56, .028, 0], [1.61, .09, 2.64, .54, .022, 0]]), 0, true);
    P.mech(blade([[.15, -.38, 3.44, .3, .04, 0], [.17, -.2, 3.3, .3, .04, 0]]), F.gun, true);
    // floor, bargeboards, diffuser
    P.hull([[1.7, 0, -.44, .5, .03, .04, 5, 5], [1.1, 0, -.44, 1.55, .035, .05, 6, 6], [-1.6, 0, -.44, 1.72, .035, .05, 7, 7], [-3, 0, -.4, 1.3, .035, .05, 7, 7], [-3.4, 0, -.28, 1.2, .03, .04, 7, 7]], F.carbon, false, { R: 16, N: 2 });
    P.glow(strip([{ p: [1.56, -.44, .95], n: [0, 1, 0] }, { p: [1.72, -.44, -.4], n: [0, 1, 0] }, { p: [1.735, -.44, -1.6], n: [0, 1, 0] }, { p: [1.4, -.41, -2.8], n: [0, 1, 0] }], .03, .035), 0, true);
    if (!P.lo) { for (const x of [.3, .6, .9, 1.18]) P.mech(blade([[x, -.5, -2.5, .95, .03, 0], [x, -.2, -2.75, .72, .03, 0]]), F.carbon, true); for (const x of [.62, .72]) P.mech(blade([[x, -.42, 1.95 - x * .3, .7, .03, 0], [x + .06, .02, 1.7 - x * .3, .4, .02, 0]]), F.carbon, true); }
    // rear wing
    P.paint(blade([[0, 1.02, -2.7, .56, .07, .03], [.9, 1.03, -2.78, .56, .07, .03], [1.5, .94, -2.95, .5, .05, .02]], P.lo ? 1 : 2), true);
    P.paint(blade([[1.5, 1.14, -2.74, .86, .035, 0], [1.56, .66, -2.62, .98, .04, 0], [1.4, .1, -2.3, .9, .04, 0], [1.28, -.4, -2.3, .7, .03, 0]], P.lo ? 1 : 2), true);
    P.glow(blade([[1.505, 1.13, -2.8, .78, .04, 0], [1.503, 1.165, -2.8, .74, .03, 0]]), 0, true); P.glow(blade([[0, .985, -3.27, .03, .03, 0], [1.4, .925, -3.4, .03, .03, 0]]), 3, true);
    P.mech(blade([[.26, .4, -2.3, .5, .05, 0], [.3, .8, -2.55, .36, .04, 0], [.3, 1.02, -2.78, .3, .04, 0]], 2), F.gun, true);
    P.engine(0, .12, -3.5, .42); P.engine(.84, .03, -3.15, .245, F.gun, .5); P.engine(-.84, .03, -3.15, .245, F.gun, .5);
    P.pad(.95, -.5, .7, .34); P.pad(1.05, -.5, -1.7, .4); P.antenna(.24, .3, 1.15, .22); P.antenna(0, .8, -1.5, .32);
    P.vents(body, 1.9, 1.5, 90, 20, 4, false); P.line(body, 3.3, 1.9, 38, .03);
    P.flapAt = { x: .98, y: 1.075, z: -3.2, rx: 0, ax: -1, g: () => blade([[-.52, 0, 0, .3, .035, .015], [.5, -.05, -.05, .27, .03, .015]]) };
    P.eye = [0, .62, .15];
  },
  speedster(P) {
    const body = P.hull([[2.75, 0, -.2, .03, .03, .03, 1.7, 1.7], [2, 0, -.16, .16, .11, .09, 1.7, 2], [1, 0, -.06, .3, .2, .19, 1.8, 2.2], [0, 0, .02, .42, .3, .3, 1.9, 2.4], [-1.2, 0, .1, .5, .44, .38, 1.9, 2.4], [-2.4, 0, .12, .47, .42, .38, 2, 2.2], [-3.05, 0, .12, .43, .4, .4, 2, 2]], 'paint');
    const bk = [[4.15, .98, -.3, .02, .02, .02, 1.6, 1.6], [3.4, .98, -.28, .085, .07, .08, 1.6, 1.8], [2.2, .99, -.22, .15, .13, .14, 1.6, 2], [.8, 1.02, -.12, .24, .21, .22, 1.7, 2.4], [-.6, 1.05, -.05, .33, .3, .3, 1.8, 2.6], [-1.8, 1.05, -.02, .36, .34, .34, 2, 2.2], [-2.85, 1.05, 0, .36, .36, .36, 2, 2]];
    const boom = P.hull(bk, 'paint', true, { N: P.N });
    P.line(boom, 3.5, -.9, 4, .035); P.line(boom, 3.1, -1.6, 178, .028); P.rail(boom, 2.6, -2.6, 90, .05, .035, F.chrome); P.vents(boom, -1.2, -2.2, 50, 26, 7); P.vents(boom, -1.2, -2.2, 130, 26, 7);
    if (!P.lo) for (const z of [2.9, 1.5]) P.mech(new Hull([[z + .1, .985, lerp(-.3, -.24, (3.4 - z) / 1.6), z > 2 ? .118 : .2, z > 2 ? .1 : .175, z > 2 ? .11 : .185, 1.6, 1.9], [z - .1, .985, lerp(-.3, -.24, (3.4 - z) / 1.6), z > 2 ? .13 : .215, z > 2 ? .115 : .185, z > 2 ? .125 : .195, 1.6, 1.9]]).geo(P.R, 1), F.gold, true);
    // needle probes
    P.mech(new Hull([[4.5, .98, -.3, .004, .004, .004, 2, 2], [4.05, .98, -.3, .022, .022, .022, 2, 2]]).geo(8, 1), F.chrome, true);
    // prow blades linking the booms
    P.mech(blade([[0, -.22, 2.5, .55, .05, .02], [.5, -.25, 2.82, .42, .045, .02], [.95, -.27, 3.2, .34, .04, .01]], P.lo ? 1 : 2), F.carbon, true); P.glow(blade([[.06, -.222, 2.525, .03, .03, 0], [.5, -.25, 2.835, .03, .03, 0], [.88, -.268, 3.15, .03, .03, 0]]), 0, true);
    // blended shoulders + intakes between hull and booms
    P.paint(blade([[.2, .03, .75, 3.4, .28, .04], [.62, -.04, .45, 3, .2, .05], [1, -.06, .3, 2.8, .22, .02]], P.lo ? 1 : 2), true);
    P.hull([[-.2, .6, .2, .1, .06, .05, 3, 3], [.38, .6, .15, .2, .1, .09, 3, 3], [.46, .6, .145, .215, .115, .1, 3, 3], [.4, .6, .15, .235, .13, .11, 3, 3], [-.6, .6, .15, .22, .16, .15, 2.5, 3], [-1.6, .6, .1, .12, .08, .1, 2, 2]], F.carbon, true);
    P.canopy = P.hull([[1.25, 0, .08, .04, .03, .05, 2, 2], [.7, 0, .12, .19, .17, .1, 2, 2], [0, 0, .2, .28, .34, .1, 2, 2], [-.7, 0, .28, .28, .4, .1, 2, 2], [-1.4, 0, .38, .2, .27, .1, 2, 2], [-1.9, 0, .44, .06, .12, .05, 2, 2]], 'glass');
    P.deck(body, 1, -1.4, 42); P.pilot(.24, -.42, .95); P.rail(P.canopy, 1.05, -1.7, 90, .035, .03, F.ti, false);
    // razor outriggers
    P.paint(blade([[1.25, -.12, -.2, 2.5, .12, 0], [1.65, -.2, -1.2, 1.6, .07, 0], [2, -.3, -2.1, .95, .04, 0]], P.lo ? 1 : 2), true); P.mech(blade([[1.99, -.52, -2.02, 1.1, .035, 0], [2.02, -.28, -2.0, 1.25, .04, 0], [2.0, .16, -2.75, .62, .025, 0]], 2), F.carbon, true);
    P.glow(blade([[1.36, -.13, -.43, .035, .035, 0], [1.66, -.2, -1.19, .035, .035, 0], [1.96, -.29, -1.98, .035, .03, 0]]), 0, true); P.glow(blade([[2.0, .15, -2.76, .6, .03, 0], [2.0, .185, -2.8, .56, .02, 0]]), 0, true);
    // tall razor fin + low tail plane
    P.paint(blade([[0, .4, -1.35, 1.75, .1, 0], [0, .72, -2.1, 1.15, .07, 0], [0, 1.2, -2.95, .55, .03, 0]], P.lo ? 1 : 2)); P.glow(blade([[0, 1.18, -2.95, .54, .035, 0], [0, 1.215, -2.98, .5, .025, 0]]), 0);
    P.paint(blade([[0, .82, -2.62, .5, .05, .02], [.6, .8, -2.72, .44, .05, .02], [1.22, .68, -2.95, .36, .03, .01]], P.lo ? 1 : 2), true); P.mech(blade([[1.08, .3, -2.35, .7, .05, 0], [1.22, .7, -2.9, .42, .035, 0]]), F.carbon, true); P.glow(blade([[.1, .79, -3.12, .025, .025, 0], [1.15, .67, -3.31, .025, .025, 0]]), 3, true);
    P.hull([[1.2, 0, -.34, .3, .03, .05, 5, 5], [0, 0, -.38, .9, .03, .05, 6, 6], [-2.4, 0, -.38, 1.15, .03, .05, 7, 7], [-3.2, 0, -.26, 1, .03, .04, 7, 7]], F.carbon, false, { R: 16, N: 2 });
    if (!P.lo) for (const x of [.25, .5, .74]) P.mech(blade([[x, -.46, -2.3, 1, .025, 0], [x, -.15, -2.6, .6, .025, 0]]), F.carbon, true);
    P.engine(0, .12, -3.55, .4); P.engine(1.05, 0, -3.3, .33, F.ti); P.engine(-1.05, 0, -3.3, .33, F.ti);
    P.pad(1.02, -.4, 1, .22); P.pad(.95, -.48, -1.6, .38); P.line(body, 1.9, .4, 60, .022); P.antenna(.3, .3, -.9, .3);
    P.flapAt = { x: 1.05, y: .35, z: -1.35, ax: 1, g: () => blade([[-.17, 0, 0, .75, .045, 0], [.17, 0, 0, .75, .045, 0]]) };
    P.eye = [0, .5, -.15];
  },
  agile(P) {
    const body = P.hull([[3.6, 0, -.26, .03, .02, .03, 1.4, 1.5], [2.9, 0, -.2, .22, .09, .08, 1.35, 1.6], [1.9, 0, -.1, .42, .19, .15, 1.35, 1.7], [.8, 0, 0, .6, .29, .24, 1.4, 1.9], [-.4, 0, .05, .84, .36, .3, 1.5, 2.2], [-1.6, 0, .08, .92, .38, .32, 1.7, 2.6], [-2.6, 0, .08, .82, .34, .32, 2.2, 3], [-2.95, 0, .08, .78, .32, .32, 2.6, 3]], 'paint');
    P.line(body, 3.2, -.2, 2, .04); P.line(body, 2.6, .8, 118, .022); P.vents(body, 1.75, 1.35, 90, 28, 4, false); P.vents(body, -1.5, -2.3, 62, 13, 7);
    P.hull([[1.55, 0, .1, .04, .03, .05, 2, 2], [1.05, 0, .13, .22, .2, .1, 2, 2], [.4, 0, .18, .34, .42, .1, 2, 2], [-.2, 0, .24, .34, .45, .1, 2, 2], [-.8, 0, .3, .24, .32, .1, 2, 2], [-1.2, 0, .36, .08, .12, .05, 2, 2]], 'glass'); P.deck(body, 1.3, -.85, 30); P.pilot(.28, .05);
    P.mech(blade([[-.35, .24, .3, .09, .05, 0], [-.27, .54, .2, .09, .05, 0], [0, .68, .15, .09, .05, 0], [.27, .54, .2, .09, .05, 0], [.35, .24, .3, .09, .05, 0]], P.lo ? 1 : 3), F.gun);
    // twin dorsal humps feeding engines, hollow scoops
    const hump = P.hull([[.12, .56, .32, .19, .14, .12, 2.6, 2.6], [0, .56, .32, .235, .18, .16, 2.6, 2.6], [-.9, .53, .32, .27, .24, .28, 2.2, 2.4], [-2, .46, .2, .35, .3, .3, 2, 2], [-3, .45, .1, .4, .4, .4, 2, 2]], 'paint', true, { capA: false });
    P.hull([[-.6, .56, .31, .13, .08, .08, 2.6, 2.6], [.1, .56, .32, .185, .135, .115, 2.6, 2.6], [.17, .56, .32, .2, .15, .13, 2.6, 2.6], [.1, .56, .32, .215, .165, .145, 2.6, 2.6]], F.dark, true, { capB: false, N: 2 }); P.line(hump, -.1, -2.5, 74, .03); P.rail(hump, -.2, -2.7, 35, .04, .03, F.chrome);
    if (!P.lo) P.mech(blade([[.38, .32, .1, .3, .03, 0], [.74, .32, .1, .3, .03, 0]]), F.gun, true);
    // forward-swept main wings with drooped fighting tips
    P.paint(blade([[.7, .06, -1.0, 1.9, .2, .03], [1.2, .1, -.35, 1.35, .12, .03], [1.75, .02, .55, .85, .07, .02], [2.08, -.1, 1.15, .5, .045, 0]], P.lo ? 1 : 3), true);
    P.glow(blade([[.9, .08, -.76, .035, .04, 0], [1.2, .1, -.33, .035, .04, 0], [1.75, .02, .57, .035, .035, 0], [2.04, -.09, 1.1, .035, .03, 0]], P.lo ? 1 : 2), 0, true);
    P.mech(blade([[2.02, -.5, 1.0, .75, .035, 0], [2.12, -.12, 1.42, 1.15, .05, 0], [2.02, .28, .6, .55, .03, 0]], P.lo ? 1 : 2), F.carbon, true); P.glow(blade([[2.02, .27, .6, .54, .034, 0], [2.02, .31, .55, .46, .02, 0]]), 0, true);
    P.mech(blade([[.75, -.02, -2.1, .7, .05, 0], [1.3, .02, -1.5, .4, .035, 0], [1.9, -.03, -.25, .22, .02, 0]]), F.carbon, true);
    // canards
    P.paint(blade([[.24, -.12, 2.75, .8, .05, .01], [.8, -.16, 2.3, .5, .035, .01], [1.22, -.1, 1.9, .28, .02, 0]], P.lo ? 1 : 2), true); P.mech(blade([[1.22, -.3, 2.02, .5, .025, 0], [1.24, .06, 1.8, .24, .02, 0]]), F.carbon, true); P.glow(blade([[.4, -.13, 2.64, .025, .03, 0], [.8, -.16, 2.32, .025, .03, 0], [1.18, -.11, 1.96, .025, .02, 0]]), 0, true);
    // canted twin tails
    P.paint(blade([[.72, .3, -1.7, 1.45, .09, 0], [.95, .7, -2.25, 1.0, .06, 0], [1.2, 1.12, -2.85, .55, .03, 0]], P.lo ? 1 : 2), true); P.glow(blade([[1.19, 1.1, -2.85, .55, .036, 0], [1.215, 1.14, -2.9, .5, .025, 0]]), 0, true); P.glow(blade([[.98, .72, -3.24, .03, .03, 0], [1.18, 1.08, -3.37, .03, .03, 0]]), 3, true);
    P.hull([[1.6, 0, -.3, .25, .03, .05, 4, 5], [.4, 0, -.34, .8, .03, .05, 5, 6], [-2.3, 0, -.36, 1.05, .03, .05, 6, 7], [-3.1, 0, -.24, .9, .03, .04, 7, 7]], F.carbon, false, { R: 16, N: 2 });
    if (!P.lo) for (const x of [.18, .45, .72]) P.mech(blade([[x, -.44, -2.2, 1, .025, 0], [x, -.12, -2.5, .6, .025, 0]]), F.carbon, true);
    P.engine(.45, .1, -3.45, .37); P.engine(-.45, .1, -3.45, .37); P.pad(.62, -.42, .5, .28); P.pad(.75, -.46, -1.8, .36); P.antenna(0, .38, -1.35, .34);
    if (!P.lo) P.mech(block(0, .16, -3.05, .2, .3, .4), F.gun);
    P.flapAt = { x: 1.18, y: .17, z: -1.12, ax: 1, g: () => blade([[-.24, 0, -.2, .5, .04, 0], [.24, 0, .22, .42, .035, 0]]) };
    P.eye = [0, .52, .25];
  },
  heavy(P) {
    // armoured catamaran hulls
    const hk = [[3.5, 1.32, -.22, .2, .1, .16, 5, 4], [3.25, 1.32, -.2, .34, .17, .24, 5, 4.5], [2.2, 1.33, -.1, .46, .3, .36, 5, 5], [1, 1.35, -.02, .56, .42, .44, 5, 5], [-.4, 1.36, .02, .6, .5, .48, 5, 5], [-2, 1.34, .02, .58, .5, .48, 5, 5], [-2.95, 1.32, 0, .5, .42, .42, 4.5, 4.5]];
    const h = P.hull(hk, 'paint', true);
    P.line(h, 3, -2.4, 2, .06); P.vents(h, -1.5, -2.5, 90, 26, 8); P.vents(h, .6, .1, -4, 6, 4);
    // stacked armour plates with gaps
    const plate = (z, w, hh, d, y, o) => P.paint(block(1.36, y, z, w, hh, d, { b: .045, ...o }), true);
    plate(1.75, .8, .12, 1.25, .33, { rx: .085, tf: .8 }); plate(.35, .98, .14, 1.35, .49, { rx: .03 }); if (!P.lo) { plate(-1.0, 1.02, .1, .7, .555, {}); P.mech(block(1.93, .1, -.3, .1, .5, 2.1, { b: .04 }), F.gun, true); P.mech(block(1.96, -.02, 1.35, .08, .36, .9, { b: .03, ry: -.09 }), F.gun, true); }
    P.paint(block(1.98, .02, -1.85, .12, .62, 1.0, { b: .05 }), true);
    P.glow(block(1.9, .02, .98, .06, .5, .05, { b: .01 }), 0, true); P.glow(block(1.99, .36, -.3, .02, .035, 2.0, { b: .008 }), 0, true);
    if (P.hi) for (const z of [2.2, 1.35, .85, -.1]) for (const x of [1.08, 1.64]) P.mech(new THREE.CylinderGeometry(.03, .034, .04, 8).toNonIndexed().translate(x, z > 1 ? lerp(.45, .34, (z - 1.2) / 1.1) : .57, z), F.chrome, true);
    // ram prongs + chin intakes
    P.mech(block(1.32, -.24, 3.42, .5, .16, .5, { b: .05, tf: .45 }), F.steel, true); P.mech(block(1.32, -.05, 3.05, .5, .08, .7, { b: .03, tf: .6, rx: .16 }), F.chrome, true);
    P.glow(block(1.32, -.13, 3.42, .34, .03, .3, { b: .008, tf: .7 }), 0, true);
    // central command pod
    const body = P.hull([[2.3, 0, -.18, .1, .06, .07, 3, 3], [1.9, 0, -.14, .3, .17, .17, 3.4, 3.4], [.9, 0, -.02, .46, .3, .3, 3.2, 4], [-.4, 0, .1, .56, .42, .42, 3, 4], [-1.8, 0, .14, .6, .5, .42, 3, 4], [-2.9, 0, .12, .5, .42, .4, 2.6, 3]], 'paint');
    P.line(body, 1.8, .5, 40, .035);
    P.hull([[1.35, 0, .15, .06, .04, .05, 3, 2], [1, 0, .2, .27, .2, .1, 3, 2], [.4, 0, .28, .36, .38, .1, 2.8, 2], [-.2, 0, .36, .37, .42, .1, 2.8, 2], [-.75, 0, .42, .33, .36, .1, 2.8, 2], [-.95, 0, .44, .28, .26, .1, 2.8, 2]], 'glass'); P.deck(body, 1.15, -.7, 42); P.pilot(.38, .02, 1.02);
    for (const z of [.72, -.12]) P.mech(blade([[-.39, .28, z, .12, .06, 0], [-.34, .62, z - .1, .12, .06, 0], [0, .73 + (z < 0 ? .05 : -.05), z - .12, .12, .06, 0], [.34, .62, z - .1, .12, .06, 0], [.39, .28, z, .12, .06, 0]], P.lo ? 1 : 2), F.gun);
    P.paint(block(0, .7, -1.55, .62, .34, 1.2, { b: .07, tb: .7 }), false); P.glow(block(0, .87, -1.6, .1, .03, .9, { b: .008, tb: .6 }), 0);
    P.hull([[-1.2, 0, .7, .14, .07, .07, 4, 4], [-.9, 0, .7, .25, .13, .13, 4, 4], [-.86, 0, .7, .27, .145, .145, 4, 4], [-.98, 0, .7, .29, .16, .16, 4, 4]], F.dark, false, { capB: false, N: 2 });
    // bridges between hulls
    P.mech(blade([[.3, -.08, 1.65, 1.5, .26, .03], [1, -.1, 1.75, 1.5, .24, .03]]), F.carbon, true); P.paint(blade([[.4, .24, -1.1, 1.7, .22, .05], [1, .2, -1.1, 1.7, .22, .05]]), true); P.glow(blade([[.4, -.08, 1.67, .05, .05, 0], [.92, -.1, 1.76, .05, .05, 0]]), 0, true);
    if (!P.lo) for (const y of [.05, .16]) P.mech(new THREE.CylinderGeometry(.035, .035, .62, 10).toNonIndexed().rotateZ(Math.PI / 2).translate(.72, y, .05), F.gold, true);
    // rear armoured spoiler + thick endplates
    P.paint(blade([[0, .98, -2.35, .75, .13, .03], [1.3, .98, -2.35, .75, .13, .03], [1.8, .86, -2.45, .66, .09, .02]], 1), true); P.mech(blade([[1.2, .4, -1.9, .85, .1, 0], [1.24, .98, -2.35, .6, .08, 0]]), F.gun, true); P.paint(blade([[1.86, .3, -2.1, 1.0, .07, 0], [1.88, 1.02, -2.3, .85, .06, 0]]), true); P.glow(blade([[1.88, 1.0, -2.32, .82, .066, 0], [1.88, 1.05, -2.34, .78, .05, 0]]), 0, true); P.glow(blade([[.1, .955, -3.09, .035, .045, 0], [1.3, .955, -3.09, .035, .045, 0]]), 3, true);
    P.hull([[1.4, 0, -.38, .5, .03, .05, 6, 6], [-2.2, 0, -.4, 1.1, .03, .05, 7, 7], [-3.1, 0, -.3, 1.1, .03, .05, 7, 7]], F.carbon, false, { R: 16, N: 2 });
    for (const sx of [1, -1]) { P.engine(1.32 * sx, .0, -3.5, .37, F.gun, .75); P.engine(.42 * sx, .12, -3.35, .28, F.ti, .55); }
    P.pad(1.34, -.5, 1.4, .38); P.pad(1.34, -.52, -1.6, .46); P.antenna(.42, .5, -1.0, .45); P.antenna(.5, .5, -1.15, .3);
    P.flapAt = { x: 1.34, y: .6, z: -1.35, ax: 1, g: () => block(0, 0, -.38, .8, .06, .76, { b: .02 }) };
    P.eye = [0, .66, .3];
  },
};
const geoCache = new Map();
function shipGeometry(cls, detail) {
  const lod = detail < .5 ? .35 : detail < .9 ? .6 : 1, key = cls + lod; if (geoCache.has(key)) return geoCache.get(key);
  const P = new Parts(lod); SHIPS[cls](P);
  const fa = P.flapAt, fg = fa.g(), rx = fa.rx || 0;
  if (P.lo) P.paint(fg.clone().translate(fa.x, fa.y, fa.z), true); else P.b.flapP.push(fg);
  // soft light spill under the hull
  P.halo(new THREE.PlaneGeometry(5.6, 8.6).rotateX(-Math.PI / 2).translate(0, -.86, -.1), 1);
  const out = { thr: P.thr, eye: P.eye, flapAt: fa, lo: P.lo, tris: 0 };
  for (const k of ['paint', 'mech', 'glass', 'glow', 'halo']) {
    for (const g of P.b[k]) { const keep = { paint: ['position', 'normal', 'uv'], mech: ['position', 'normal', 'uv', 'color', 'aMR'], glass: ['position', 'normal', 'uv'], glow: ['position', 'normal', 'uv', 'aKind'], halo: ['position', 'normal', 'uv', 'aKind'] }[k]; for (const n in g.attributes) if (!keep.includes(n)) g.deleteAttribute(n); }
    out[k] = mergeGeometries(P.b[k]); out.tris += out[k].attributes.position.count / 3;
  }
  if (!P.lo) for (const s of [1, -1]) { // flap uv sampled where the flap rests on the hull
    const g = (s > 0 ? fg.clone() : stripUV(mirrorX(fg))).translate(fa.x * s, fa.y, fa.z); atlasUV(g); g.translate(-fa.x * s, -fa.y, -fa.z); out[s > 0 ? 'flapL' : 'flapR'] = g;
  }
  geoCache.set(key, out); return out;
}

/* ------------------------------------------------------------------ textures */
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const tex = (c, srgb, rep) => { const t = new THREE.CanvasTexture(c); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
function normalFrom(c, k, wrap) {
  const w = c.width, h = c.height, s = c.getContext('2d').getImageData(0, 0, w, h).data, o = canvas(w, h), x = o.getContext('2d'), im = x.createImageData(w, h), d = im.data;
  const H = (i, j) => { if (wrap) { i = (i + w) % w; j = (j + h) % h; } else { i = clamp(i, 0, w - 1); j = clamp(j, 0, h - 1); } return s[(j * w + i) * 4]; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = (H(i - 1, j) - H(i + 1, j)) * k / 255, b = (H(i, j - 1) - H(i, j + 1)) * k / 255, l = 1 / Math.hypot(a, b, 1), q = (j * w + i) * 4; d[q] = (a * l * .5 + .5) * 255; d[q + 1] = (b * l * .5 + .5) * 255; d[q + 2] = (l * .5 + .5) * 255; d[q + 3] = 255; }
  x.putImageData(im, 0, 0); return tex(o, false, wrap);
}
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const S = 1024, h = canvas(S), g = h.getContext('2d'), l = canvas(S), k = l.getContext('2d'), ro = canvas(S), q = ro.getContext('2d'), r = rng(77);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S); q.fillStyle = 'rgb(255,150,255)'; q.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) { q.fillStyle = `rgba(255,${120 + r() * 90 | 0},255,.22)`; const w = 20 + r() * 180; q.fillRect(r() * S, r() * S, w, 2 + r() * 22); }
  for (let i = 0; i < 500; i++) { q.strokeStyle = `rgba(255,${90 + r() * 130 | 0},255,.35)`; q.lineWidth = .7; const x = r() * S, y = r() * S; q.beginPath(); q.moveTo(x, y); q.lineTo(x - 20 - r() * 70, y + r() * 4 - 2); q.stroke(); }
  const line = (pts, w = 2) => { for (const [c, st, lw] of [[g, '#303030', w + 1], [k, 'rgba(0,0,0,.62)', w], [q, 'rgb(255,235,255)', w + 2]]) { c.strokeStyle = st; c.lineWidth = lw; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); } };
  const rivet = (x, y) => { g.fillStyle = '#707070'; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill(); k.fillStyle = 'rgba(0,0,0,.45)'; k.beginPath(); k.arc(x, y, 1.3, 0, 7); k.fill(); };
  const zs = [70, 178, 262, 370, 468, 560, 650, 742, 850, 940];
  const mir = f => { f(y => 256 + y); f(y => 256 - y); };
  for (const z of zs) mir(Y => { const j = 14 + r() * 14; line([[z, Y(0)], [z, Y(40)], [z - j, Y(40 + j)], [z - j, Y(150)], [z - j - 24, Y(174)], [z - j - 24, Y(256)]]); });
  mir(Y => { line([[0, Y(40)], [468, Y(58)], [742, Y(40)], [S, Y(22)]]); line([[0, Y(112)], [370, Y(122)], [650, Y(108)], [940, Y(100)]]); line([[60, Y(196)], [700, Y(196)]]); for (let x = 80; x < 900; x += 14) if ((x / 90 | 0) % 2) rivet(x, Y(118)); for (let x = 100; x < 470; x += 12) rivet(x, Y(50)); });
  mir(Y => { for (const [x, y, w, hh] of [[290, 70, 56, 26], [580, 66, 44, 22], [120, 140, 70, 34], [420, 146, 38, 30]]) line([[x, Y(y)], [x + w, Y(y)], [x + w + 8, Y(y + 8)], [x + w + 8, Y(y + hh)], [x, Y(y + hh)], [x, Y(y)]], 1.5); });
  for (const o of [512, 768]) { for (const z of zs) line([[z, o], [z + 12, o + 110], [z - 10, o + 160], [z - 10, o + 256]]); line([[0, o + 118], [420, o + 128], [S, o + 176]]); line([[0, o + 186], [S, o + 196]]); for (let x = 60; x < 880; x += 13) if ((x / 130 | 0) % 2) rivet(x, o + 136); }
  // 2x2 twill weave
  const W = 64, w = canvas(W), a = w.getContext('2d'), n = 8, c = W / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const warp = ((i + j) % 4) < 2, gr = warp ? a.createLinearGradient(i * c, 0, (i + 1) * c, 0) : a.createLinearGradient(0, j * c, 0, (j + 1) * c); gr.addColorStop(0, warp ? '#666' : '#333'); gr.addColorStop(.5, warp ? '#eee' : '#888'); gr.addColorStop(1, warp ? '#666' : '#333'); a.fillStyle = gr; a.fillRect(i * c, j * c, c, c); }
  return SHARED = { panelN: normalFrom(h, 1.6), panelL: l, rough: tex(ro), weave: tex(w, true, true), weaveN: normalFrom(w, .8, true) };
}
const css = (c, a = 1) => `rgba(${c.r * 255 | 0},${c.g * 255 | 0},${c.b * 255 | 0},${a})`;
function drawLivery(cv, look, lines) {
  const S = cv.width, g = cv.getContext('2d'), raw = s => { const c = new THREE.Color(s), o = { r: 0, g: 0, b: 0 }; c.getRGB(o, THREE.SRGBColorSpace); return o; };
  const A = raw(look.color), B = raw(look.color2), G = raw(look.glow), mix = (a, b, t) => ({ r: lerp(a.r, b.r, t), g: lerp(a.g, b.g, t), b: lerp(a.b, b.b, t) }), W = { r: .93, g: .94, b: .96 }, K = { r: .02, g: .022, b: .03 };
  const lum = A.r * .3 + A.g * .59 + A.b * .11, ink = lum > .55 ? K : W;
  g.setTransform(S / 1024, 0, 0, S / 1024, 0, 0); g.globalAlpha = 1; g.fillStyle = css(A); g.fillRect(0, 0, 1024, 1024);
  const poly = (f, p) => { g.fillStyle = f; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath(); g.fill(); };
  // regions: each is drawn mirrored about its axis: top (y=256±), sides (y grows downwards)
  const top = f => { for (const s of [1, -1]) f(y => 256 + s * y); }, side = f => { for (const o of [512, 768]) { g.save(); g.beginPath(); g.rect(0, o, 1024, 256); g.clip(); f(y => o + y); g.restore(); } };
  const L = look.livery | 0;
  if (L === 0) {
    top(Y => { const q = g.createLinearGradient(0, 0, 1024, 0); q.addColorStop(0, css(mix(A, K, .35))); q.addColorStop(.5, css(A)); q.addColorStop(1, css(mix(A, W, .12))); g.fillStyle = q; g.fillRect(0, Math.min(Y(0), Y(256)), 1024, 256); poly(css(B), [[0, Y(150)], [330, Y(150)], [420, Y(190)], [420, Y(256)], [0, Y(256)]]); poly(css(G, .9), [[0, Y(144)], [334, Y(144)], [426, Y(186)], [420, Y(190)], [330, Y(150)], [0, Y(150)]]); });
    side(Y => { poly(css(B), [[0, Y(182)], [1024, Y(192)], [1024, Y(256)], [0, Y(256)]]); });
  } else if (L === 1) {
    top(Y => { poly(css(W), [[0, Y(16)], [1024, Y(8)], [1024, Y(0)], [0, Y(0)]]); poly(css(W), [[0, Y(26)], [1024, Y(13)], [1024, Y(16)], [0, Y(33)]]); poly(css(B), [[0, Y(92)], [430, Y(92)], [560, Y(150)], [560, Y(256)], [0, Y(256)]]); poly(css(W), [[0, Y(82)], [434, Y(82)], [566, Y(142)], [560, Y(150)], [430, Y(92)], [0, Y(92)]]); });
    poly(css(B), [[880, 0], [930, 0], [930, 512], [880, 512]]); poly(css(W), [[936, 0], [946, 0], [946, 512], [936, 512]]);
    side(Y => { poly(css(B), [[0, Y(170)], [1024, Y(182)], [1024, Y(256)], [0, Y(256)]]); poly(css(W), [[0, Y(158)], [1024, Y(174)], [1024, Y(180)], [0, Y(168)]]); poly(css(B), [[60, Y(0)], [190, Y(0)], [120, Y(160)], [0, Y(160)], [0, Y(100)]]); });
  } else if (L === 2) {
    const r = 17, hex = (x, y, s) => { g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * Math.PI / 3) * s, y + Math.sin(i * Math.PI / 3) * s); g.closePath(); };
    const rnd = rng(9); for (let i = 0; i < 42; i++) for (let j = 0; j < 36; j++) { const x = i * r * 1.5, y = j * r * 1.732 + (i % 2) * r * .866, t = clamp(1.12 - x / 640 + (rnd() - .5) * .5, 0, 1); if (t <= .04) continue; hex(x, y, (r - 1.5) * (.35 + .65 * t)); g.fillStyle = rnd() < .06 ? css(G) : css(mix(B, A, rnd() * .22)); g.fill(); }
    top(Y => { poly(css(B), [[640, Y(0)], [1024, Y(0)], [1024, Y(6)], [640, Y(26)]]); poly(css(G), [[640, Y(26)], [1024, Y(6)], [1024, Y(8)], [640, Y(31)]]); });
  } else if (L === 3) {
    const bolt = [[1000, 20], [760, 62], [790, 84], [520, 116], [556, 146], [250, 170], [300, 204], [0, 226]];
    const band = (Y, w, f, o = 0) => { const p = bolt.map(q => [q[0], Y(q[1] - w + o)]), b = bolt.map(q => [q[0] - 14, Y(q[1] + w * .55 + o)]).reverse(); poly(f, p.concat(b)); };
    top(Y => { poly(css(B), [[0, Y(0)], [600, Y(0)], [430, Y(20)], [470, Y(34)], [200, Y(46)], [240, Y(62)], [0, Y(80)]]); band(Y, 27, css(B)); band(Y, 15, css(G)); band(Y, 6, css(W)); });
    side(Y => { const Q = y => Y(y * .7 + 40); band(Q, 38, css(B)); band(Q, 20, css(G)); band(Q, 8, css(W)); });
  } else {
    top(Y => { poly(css(B), [[0, Y(0)], [560, Y(0)], [420, Y(110)], [300, Y(256)], [0, Y(256)]]); poly(css(W), [[560, Y(0)], [584, Y(0)], [446, Y(110)], [326, Y(256)], [300, Y(256)], [420, Y(110)]]); poly(css(G), [[596, Y(0)], [606, Y(0)], [468, Y(110)], [348, Y(256)], [338, Y(256)], [458, Y(110)]]); });
    side(Y => { poly(css(B), [[0, Y(0)], [520, Y(0)], [380, Y(256)], [0, Y(256)]]); poly(css(W), [[520, Y(0)], [544, Y(0)], [404, Y(256)], [380, Y(256)]]); poly(css(G), [[556, Y(0)], [566, Y(0)], [426, Y(256)], [416, Y(256)]]); });
  }
  const num = String(look.number ?? 7), name = String(look.plate || 'PILOTO').toUpperCase().slice(0, 14), F1 = '"Arial Black","Helvetica Neue",Arial,sans-serif';
  const text = (t, m, size, f, st, maxW) => { g.save(); g.transform(...m); g.font = `italic 900 ${size}px ${F1}`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (st) { g.lineWidth = size * .16; g.strokeStyle = st; g.lineJoin = 'round'; g.strokeText(t, 0, 0, maxW); } g.fillStyle = f; g.fillText(t, 0, 0, maxW); g.restore(); };
  const T = (x, y) => [0, -1, -1, 0, x, y]; // top: readable from the chase camera
  text(num, T(728, 256), 46, css(ink), css(ink === W ? K : W), 60); text(num, T(300, 256 + 118), 52, css(W), css(K), 90); text(num, T(300, 256 - 118), 52, css(W), css(K), 90);
  text('FORMULA RUSH', T(214, 256 + 118), 13, css(W, .9), null, 96); text('NEO GRAVITY', T(214, 256 - 118), 13, css(W, .9), null, 96);
  text('FORMULA RUSH', T(120, 256), 20, css(W), css(K), 180);
  for (const [o, m] of [[512, 1], [768, -1]]) {
    text(name, [m, 0, 0, m === 1 ? 1 : 1, 590, o + 170], 22, css(W), css(K), 190); text(num, [m, 0, 0, 1, 420, o + 164], 44, css(W), css(K), 90); text('NEO GRAVITY', [m, 0, 0, 1, 250, o + 166], 17, css(W, .92), css(K, .6), 130);
    text('FR//' + num.padStart(2, '0'), [m, 0, 0, 1, 800, o + 178], 13, css(ink, .9)); text('NO STEP', [m, 0, 0, 1, 690, o + 178], 8, css(ink, .8));
  }
  g.fillStyle = '#ffb400'; for (let i = 0; i < 7; i++) for (const y of [96, 416]) poly('#ffb400', [[440 + i * 9, y - 3], [445 + i * 9, y - 3], [441 + i * 9, y + 3], [436 + i * 9, y + 3]]);
  g.globalAlpha = .85; g.drawImage(lines, 0, 0, 1024, 1024); g.globalAlpha = 1;
}

/* ------------------------------------------------------------------ materials */
const NEON_PARS = /* glsl */`
uniform vec3 uC1; uniform vec3 uC2; uniform float uS; uniform float uAmt; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd; varying vec3 vRel;
float nBand(float d, float w){ d/=w; return 1./(1.+d*d*d*d) ; }
vec3 neonRefl(vec3 Rv, float rough){
  vec3 R = normalize((vec4(Rv,0.)*viewMatrix).xyz); R = vec3(dot(R,uRight),dot(R,uUp),dot(R,uFwd)); vec3 P = vec3(dot(vRel,uRight),dot(vRel,uUp),dot(vRel,uFwd));
  float ax = max(abs(R.x),.02), sx = R.x<0.?-1.:1.; float t = (9.5-P.x*sx)/ax; float y = P.y+R.y*t, z = P.z+R.z*t; // side walls
  float blur = .22+rough*2.2+t*.018; vec3 c = sx<0.?uC1:uC2; float zz = z+uS;
  float dash = .55+.45*smoothstep(.62,.38,abs(fract(zz/14.)-.5)*1.25);
  float g = nBand(y-1.1,blur+.12)*2.6*dash + nBand(y-3.6,blur*.7)*.8*smoothstep(.36,.3,abs(fract(zz/22.+.3)-.5));
  float post = abs(fract(zz/36.)-.5)*36.; g += nBand(post,blur+.5)*step(-1.,y)*smoothstep(15.,9.,y)*1.3;
  vec3 col = c*g*exp(-t*.012)*smoothstep(150.,60.,abs(z));
  if(R.y>.02){ float tt=(12.-P.y)/R.y; vec3 h=P+R*tt; float gz=abs(fract((h.z+uS)/36.)-.5)*36.; float in1=smoothstep(12.,8.,abs(h.x)); // overhead gates + twin ceiling lines
    col += mix(uC1,uC2,smoothstep(-6.,6.,h.x))*nBand(gz,.8+rough*4.+tt*.02)*in1*2.2*exp(-tt*.014);
    col += mix(vec3(1.),mix(uC1,uC2,.5),.5)*nBand(abs(h.x)-3.4,.35+rough*3.+tt*.01)*.55*exp(-tt*.02); }
  return col;
}`;
function neon(m, key, amt, extra) {
  m.onBeforeCompile = s => {
    for (const k in glowUniforms) s.uniforms[k] = glowUniforms[k];
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRel;' + (key[0] === 'm' ? 'attribute vec3 aMR; varying vec3 vMR;' : '') + 'varying vec3 vLoc;').replace('#include <project_vertex>', '#include <project_vertex>\nvRel=mat3(modelMatrix)*transformed; vLoc=position;' + (key[0] === 'm' ? 'vMR=aMR;' : ''));
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;' + (key[0] === 'm' ? 'varying vec3 vMR;' : '') + NEON_PARS);
    f = f.replace('#include <opaque_fragment>', `{ vec3 nN=normalize(mix(nonPerturbedNormal,${(key[0] === 'p' && key[1] === '2' ? 'cleanN' : 'normal')},.35)), vV=normalize(vViewPosition); float nv=saturate(dot(nN,vV)), fr=${key[0] === 'm' ? 'mix(.12+.88*pow(1.-nv,5.),.75,metalnessFactor)*(1.-roughnessFactor*.75)' : '(.17+.83*pow(1.-nv,4.))'};
      if(uAmt>.001) outgoingLight+=neonRefl(reflect(-vV,nN),${key[0] === 'm' ? 'roughnessFactor*roughnessFactor' : '.03'})*fr*uAmt*${amt.toFixed(2)}; }
      ${key[0] === 'g' ? 'diffuseColor.a=clamp(diffuseColor.a+dot(outgoingLight,vec3(.45)),0.,1.);' : ''}\n#include <opaque_fragment>`);
    s.fragmentShader = extra ? extra(f) : f;
  };
  m.customProgramCacheKey = () => 'fr-' + key; return m;
}
const matCache = {};
const tier = Q => Q.level === 'low' ? 0 : Q.level === 'medium' ? 1 : 2;
function mechMat(t) {
  if (matCache['m' + t]) return matCache['m' + t]; const T = t && shared();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, ...(t ? { map: T.weave, normalMap: T.weaveN } : {}), envMapIntensity: 1.25 });
  return matCache['m' + t] = neon(m, 'm' + t, 1, f => f.replace('#include <map_fragment>', t ? 'diffuseColor.rgb*=mix(vec3(1.),texture2D(map,vMapUv).rgb*1.7,vMR.z*smoothstep(15.,6.,length(vViewPosition)));' : '')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vMR.x;').replace('#include <metalnessmap_fragment>', `float metalnessFactor=vMR.y*${t ? '1.' : '.55'};`)
    .replace('#include <normal_fragment_maps>', t ? THREE.ShaderChunk.normal_fragment_maps.replaceAll('normalScale', '(normalScale*vMR.z*smoothstep(12.,5.,length(vViewPosition)))') : ''));
}
function glassMat(t) {
  if (matCache['g' + t]) return matCache['g' + t];
  const m = new THREE.MeshStandardMaterial({ color: '#03080e', roughness: .03, metalness: .35, transparent: true, opacity: .52, envMapIntensity: 3 }); m.depthWrite = false;
  return matCache['g' + t] = neon(m, 'g' + t, 1.3);
}
function paintMat(t, map) {
  const T = t && shared(), o = { map, metalness: t ? .42 : .2, roughness: t ? .62 : .35, envMapIntensity: 1.1 };
  if (t) Object.assign(o, { normalMap: T.panelN, normalScale: new THREE.Vector2(.7, .7), roughnessMap: T.rough });
  const m = t === 2 ? new THREE.MeshPhysicalMaterial({ ...o, clearcoat: 1, clearcoatRoughness: .045 }) : new THREE.MeshStandardMaterial({ ...o, ...(t ? { roughness: .45 } : {}) });
  return neon(m, 'p' + t, 1, t === 2 ? f => f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    vec3 cleanN=normal; { vec3 q=floor(vLoc*260.); vec3 h=fract(sin(vec3(dot(q,vec3(12.98,78.2,37.7)),dot(q,vec3(39.3,11.1,83.1)),dot(q,vec3(73.1,52.2,9.1))))*43758.5)-.5; normal=normalize(normal+h*.2*smoothstep(7.,2.5,length(vViewPosition))); }`) : null);
}
const VTX = /* glsl */`#include <common>
#include <fog_pars_vertex>
attribute float aKind; varying float vK; varying vec2 vUv; varying vec3 vN; varying vec3 vP; uniform float uThr; uniform float uNitro; uniform float uTime;
void main(){ vK=aKind; vUv=uv; vec3 transformed=position; 
#ifdef HALO
 if(aKind>1.5) transformed.z-=uv.y*(.25+uThr*1.5+uNitro*1.6)*(.93+.07*sin(uTime*47.+position.x*9.));
#endif
 vec4 mvPosition=modelViewMatrix*vec4(transformed,1.); vP=mvPosition.xyz; vN=normalMatrix*normal; gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`;
const FHEAD = `#include <common>\n#include <fog_pars_fragment>\nvarying float vK; varying vec2 vUv; varying vec3 vN; varying vec3 vP; uniform vec3 uGlow; uniform vec3 uNit; uniform float uThr; uniform float uNitro; uniform float uBrake; uniform float uTime; uniform float uGain;`;
const GLOWF = FHEAD + /* glsl */`
void main(){ vec3 g=mix(uGlow,uNit,min(1.,uNitro*1.3)), c; float nv=abs(dot(normalize(vN),normalize(-vP)));
 if(vK<.5) c=uGlow*(1.7+.35*sin(uTime*2.))+pow(nv,3.)*.45;
 else if(vK<1.5){ float r=length(vUv), a=atan(vUv.y,vUv.x); float sw=.72+.28*sin(a*9.+r*14.-uTime*(14.+uThr*22.)); float e=.7+uThr*2.1+uNitro*.9;
   c=(g*(.75+.5*r)*sw+(vec3(1.)*(.8-uNitro*.35)+g*(.4+uNitro*.6))*exp(-r*r*(7.-uThr*3.)))*e*smoothstep(1.05,.8,r)*(.95+.05*sin(uTime*61.)); }
 else if(vK<2.5){ float r=length(vUv); c=uGlow*(.5+1.5*exp(-pow((fract(r*2.-uTime*1.3)-.5)*4.,2.))+1.2*exp(-r*r*8.)); }
 else if(vK<3.5) c=vec3(1.,.05,.03)*(.9+uBrake*5.);
 else if(vK<4.5) c=uGlow*.9;
 else c=g*(.5+uThr*1.5+uNitro*1.5);
 gl_FragColor=vec4(c*uGain,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
#include <fog_fragment>
}`;
const HALOF = FHEAD + /* glsl */`
void main(){ vec3 g=mix(uGlow,uNit,min(1.,uNitro*1.3)), c; float r=length(vUv*2.-1.);
 if(vK<.5){ float f=max(0.,1.-r); c=g*(f*f*f*(.2+uThr*.4+uNitro*.9)); }
 else if(vK<1.5){ float f=smoothstep(1.,.15,r); c=uGlow*f*f*(.2+.02*sin(uTime*9.)); }
 else { float nv=abs(dot(normalize(vN),normalize(-vP))); float l=1.-vUv.y; float dia=.75+.25*sin(vUv.y*26.-uTime*34.); c=mix(g,vec3(1.),pow(l,6.)*(.5-uNitro*.2))*l*l*pow(nv,1.6)*dia*(.12+uThr*.8+uNitro*.75); }
 gl_FragColor=vec4(c*uGain,1.);
#ifdef USE_FOG
 #ifdef FOG_EXP2
  gl_FragColor.rgb*=exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
 #else
  gl_FragColor.rgb*=1.-smoothstep(fogNear,fogFar,vFogDepth);
 #endif
#endif
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

/* ------------------------------------------------------------------ public */
export function buildShip(look, Q = { level: 'high', detail: 1 }) {
  const t = tier(Q), group = new THREE.Group(), thrusters = [], cockpit = new THREE.Vector3(); group.name = 'ship';
  const T = shared(), cv = canvas(Q.texture || (t === 0 ? 512 : 1024)), map = tex(cv, true), paint = paintMat(t, map);
  const U = { uGlow: { value: new THREE.Color() }, uNit: { value: new THREE.Color() }, uThr: { value: 0 }, uNitro: { value: 0 }, uBrake: { value: 0 }, uTime: { value: 0 }, uGain: { value: Q.bloom === false ? 1.15 : 1.35 } };
  const mk = (frag, o, defs) => { const m = new THREE.ShaderMaterial({ vertexShader: VTX, fragmentShader: frag, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, fog: true, defines: defs, ...o }); Object.assign(m.uniforms, U); return m; };
  const glow = mk(GLOWF, {}, {}), halo = mk(HALOF, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }, { HALO: 1 });
  let L = { ...DEFAULT_LOOK }, G = null, flapL = null, flapR = null, fl = 0, fr = 0; const meshes = [];
  const add = (geo, mat, cast, order) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast && !!Q.shadows; m.receiveShadow = cast && !!Q.shadows; if (order) m.renderOrder = order; group.add(m); meshes.push(m); return m; };
  const rebuild = () => {
    for (const m of meshes) group.remove(m); meshes.length = 0; flapL = flapR = null;
    G = shipGeometry(SHIPS[L.cls] ? L.cls : 'balanced', Q.detail ?? 1);
    add(G.paint, paint, true); add(G.mech, mechMat(t), true); add(G.glow, glow, false); add(G.glass, glassMat(t), false, 2); add(G.halo, halo, false, 3);
    if (G.flapL) { flapL = add(G.flapL, paint, false); flapR = add(G.flapR, paint, false); flapL.position.set(G.flapAt.x, G.flapAt.y, G.flapAt.z); flapR.position.set(-G.flapAt.x, G.flapAt.y, G.flapAt.z); }
    thrusters.length = 0; for (const e of G.thr) thrusters.push({ pos: e.pos.clone(), radius: e.radius }); cockpit.set(...G.eye);
    api.triangles = Math.round(G.tris);
  };
  const api = {
    group, thrusters, cockpit, triangles: 0, materials: { paint, glow, halo },
    setLook(n) { const prev = L; L = { ...L, ...n }; if (!G || prev.cls !== L.cls) rebuild(); drawLivery(cv, L, T.panelL); map.needsUpdate = true; U.uGlow.value.set(L.glow); U.uNit.value.set(NITRO[L.nitroFx] || NITRO[0]); },
    update(s, dt, time) {
      const k = 1 - Math.exp(-dt * 9), thr = s ? clamp(s.throttle || 0, 0, 1) * .8 + clamp((s.speed || 0) / 170, 0, 1) * .2 : .15, br = s ? s.brake || 0 : 0, st = s ? s.steer || 0 : 0, bo = s ? Math.max(s.nitro ? 1 : 0, clamp(s.boost || 0, 0, 1) * .7) : 0;
      U.uTime.value = time % 1000; U.uThr.value += (thr - U.uThr.value) * k; U.uNitro.value += (bo - U.uNitro.value) * k; U.uBrake.value += (br - U.uBrake.value) * k;
      const dr = s ? (s.drift || 0) * .4 : 0; // steer>0 = right (-X side opens)
      fl += (clamp(br * .95 + Math.max(0, -st) * (.42 + dr), 0, 1.05) - fl) * k; fr += (clamp(br * .95 + Math.max(0, st) * (.42 + dr), 0, 1.05) - fr) * k;
      if (flapL) { const a = G.flapAt.ax; flapL.rotation.x = fl * a * .95; flapR.rotation.x = fr * a * .95; if (a > 0) { flapL.position.y = G.flapAt.y + fl * .04; flapR.position.y = G.flapAt.y + fr * .04; } }
    },
    dispose() { for (const m of meshes) group.remove(m); group.removeFromParent(); map.dispose(); paint.dispose(); glow.dispose(); halo.dispose(); },
  };
  api.setLook(look || {}); return api;
}
