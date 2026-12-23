// Bot drivers. They only fill ship.input, so they obey exactly the same physics as a human.
import * as THREE from 'three';
import { BOT_LEVELS } from './config.js';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const _p = new THREE.Vector3(), _r = new THREE.Vector3();

// Minimum-curvature line: an elastic band relaxed inside the ribbon. Cached on the track.
export function racingLine(tr) {
  if (tr._line) return tr._line;
  const st = 12, n = Math.round(tr.length / st), h = tr.length / n, F = [], x = new Float32Array(n), P = [];
  for (let i = 0; i < n; i++) { F.push(tr.frame(i * h)); P.push(F[i].p.clone()); }
  for (let k = 0; k < 500; k++) for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[(i + 1) % n], f = F[i]; _p.addVectors(a, b).multiplyScalar(.5).sub(f.p);
    const m = f.w / 2 - 5; x[i] = clamp(x[i] + (_p.dot(f.R) - x[i]) * .9, -m, m) * .9995; P[i].copy(f.p).addScaledVector(f.R, x[i]);
  }
  const kap = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = P[(i + n - 2) % n], c = P[i], b = P[(i + 2) % n]; _p.addVectors(a, b).multiplyScalar(.5).sub(c); kap[i] = _p.dot(F[i].R) * 2 / (4 * h * h); }
  const get = (arr, s) => { const f = tr.wrap(s) / h, i = Math.floor(f) % n, t = f - Math.floor(f); return arr[i] + (arr[(i + 1) % n] - arr[i]) * t; };
  return tr._line = { x: s => get(x, s), k: s => get(kap, s) };
}

export class BotDriver {
  constructor(ship, track, level, rng = Math.random) {
    this.sh = ship; this.tr = track; this.L = BOT_LEVELS[clamp(level | 0, 0, 4)]; this.rng = rng; this.line = racingLine(track);
    const v = () => rng() * 2 - 1; // personality
    this.P = { off: v() * 2.4, brave: 1 + v() * .025, aggro: clamp(this.L.aggression + v() * .2, 0, 1), wob: rng() * 9, wobF: .5 + rng() * .8, nitro: .8 + rng() * .5, rolls: rng(), side: rng() < .5 ? -1 : 1 };
    this.t = 0; this.next = 0; this.tx = ship.x; this.pass = 0; this.err = 0; this.errT = 0; this.wantN = false; this.branch = {}; this.steer = 0; this.vT = 200; this.air = null; ship.assist = .38;
  }
  update(dt, ships, time, W) {
    const { sh, tr, L, P, line } = this, I = sh.input; this.t += dt; const v = Math.max(20, sh.speed);
    if (sh.airborne) { // stunt only if it can finish before the landing
      if (!this.air) { this.air = { go: this.rng() < L.precision * .55 * (P.rolls + .4) && sh.speed > 95, dir: this.rng() < .5 ? -1 : 1 }; }
      const A = sh.air; I.roll = this.air.go && A && Math.abs(A.roll) < 5.9 && sh.airT < 1.05 ? this.air.dir : 0; I.pitch = 0; I.throttle = 1; I.brake = 0; I.drift = false;
      I.steer = clamp((this.tx - sh.x) * .12, -1, 1); I.nitro = false; return;
    }
    this.air = null; I.roll = I.pitch = 0;
    if (this.t >= this.next) { this.next = this.t + L.react * (.7 + this.rng() * .6); this.think(ships, time, W, v); }
    // occasional human error: late, wide or lifted throttle
    if (this.errT > 0) this.errT -= dt; else if (this.rng() < L.mistakes * dt) { this.errT = .4 + this.rng() * .9; this.err = (this.rng() - .5) * 1.1; }
    const look = 16 + v * .34, wob = Math.sin(this.t * P.wobF + P.wob) * (1 - L.precision) * 3.4;
    const s2 = sh.s + look, w2 = tr.widthAt(s2) / 2 - 3; let x = this.branchX(s2); if (x === null) x = clamp(this.tx + wob, -w2, w2);
    tr.point(s2, x, sh.y, _p).sub(sh.pos); _r.crossVectors(sh.fwd, sh.up);
    const e = Math.atan2(_p.dot(_r), _p.dot(sh.fwd)); let st = clamp(e * 3.4 - sh.yawV * .22, -1, 1); if (this.errT > 0) st = clamp(st * .45 + this.err, -1, 1);
    this.steer += (st - this.steer) * Math.min(1, dt / (.03 + L.react * .35)); I.steer = this.steer;
    I.throttle = this.errT > 0 && this.err > .25 ? .4 : sh.speed < this.vT ? 1 : sh.speed < this.vT + 5 ? .55 : 0; I.brake = sh.speed > this.vT + 12 ? .8 : 0;
    I.drift = this.drifting && Math.abs(st) > .3; I.nitro = this.wantN && this.errT <= 0 && sh.speed < this.vT + 4;
  }
  branchX(s) { // commit to a fork before it opens
    const { tr, L } = this;
    for (let i = 0; i < tr.branches.length; i++) {
      const b = tr.branches[i], u = tr.wrap(s - b.s0 + 60);
      if (u > b.s1 - b.s0 + 60) { this.branch[i] = undefined; continue; }
      if (this.branch[i] === undefined) this.branch[i] = this.rng() < .15 + L.precision * .4;
      if (this.sh.lane === i + 1) this.branch[i] = true; else if (this.sh.lane === 0 && u > 160) this.branch[i] = false;
      if (this.branch[i]) { const q = tr.branchAt(b, s); return q ? q.x : b.side * (tr.widthAt(s) / 2 - b.w / 2); }
    }
    return null;
  }
  think(ships, time, W, v) {
    const { sh, tr, L, P, line } = this; const s = sh.s;
    // --- pace from the curvature ahead on the racing line
    let vt = 400, kmax = 0; const grip = sh.C.grip * W.grip * (sh.fx.stabil > 0 ? 1.8 : 1);
    for (let d = 10; d < 40 + v * 1.25; d += 14) {
      const k = Math.abs(line.k(s + d)); kmax = Math.max(kmax, k); if (k < 5e-4) continue;
      const vc = Math.sqrt(grip * 30 / k) * (.86 + .14 * L.precision) * P.brave; vt = Math.min(vt, Math.sqrt(vc * vc + 2 * 62 * Math.max(0, d - v * L.react)));
    }
    this.vT = Math.min(vt, sh.C.top * L.pace * P.brave * (1 + (L.pace > .95 ? .6 : .12) * (sh.boost > 0 || sh.nitro || sh.draft > .3 ? 1 : 0)) * (L.pace >= .97 ? 1.03 : 1));
    // --- lateral target
    const la = s + v * .45; let x = line.x(la) * (.35 + .65 * L.precision) + P.off;
    for (const p of tr.boosts) { const u = tr.delta(p.s, s); if (u > 5 && u < 150 && Math.abs(p.x - sh.x) < u * .22 && (p.s * 7.3 + sh.lap * 3 + P.wob * 10) % 1 < L.precision) { x = p.x; break; } }
    if (W.abilities) for (const p of tr.powers) { const u = tr.delta(p.s, s); if (u > 8 && u < 190 && sh.powers.includes(p.ability) && !sh.charges[p.ability] && Math.abs(p.x - sh.x) < u * .2 && (p.s * 3.7 + sh.lap * 5 + P.wob * 10) % 1 < .25 + L.ability * .7) { x = p.x; break; } }
    // --- traffic
    this.pass *= .8; let near = 0, rivals = 0;
    for (const o of ships) {
      if (o === sh || o.eliminated || o.fx.phase > 0) continue; const u = tr.delta(o.s, s), dx = o.x - sh.x; if (Math.abs(u) > 60 || o.lane !== sh.lane) continue;
      if (Math.abs(u) < 26) rivals++;
      if (u > 3 && u < 12 + Math.max(0, sh.vs - o.vs) * 1.6 && Math.abs(dx) < 5 && sh.vs > o.vs - 6) { if (this.rng() < L.overtake) { const w = tr.widthAt(s) / 2; const side = o.x > w * .35 ? -1 : o.x < -w * .35 ? 1 : (dx > 0 ? -1 : 1); this.pass = o.x + side * 5.6 - x; } else this.vT = Math.min(this.vT, o.vs + 2); }
      else if (Math.abs(u) < 7 && Math.abs(dx) < 7) { near = 1; if (P.aggro > .5 && sh.C.mass >= o.C.mass && this.rng() < P.aggro * .5) x = o.x; else x = sh.x - Math.sign(dx || 1) * 2.5; }
      else if (u < -5 && u > -22 && Math.abs(dx) < 6 && P.aggro > .6 && kmax < .003) x = x * .6 + o.x * .4; // defend
    }
    x += this.pass;
    // --- obstacles: predict where they will be on arrival
    let danger = false;
    for (const o of tr.obstacles) {
      const u = tr.delta(o.s, s); if (u < -4 || u > 30 + v * (1.5 - L.react)) continue; const ta = time + Math.max(0, u) / v, ox = tr.obstacleX(o, ta) + (this.rng() - .5) * (1 - L.precision) * 5, m = o.hw + 3.4, w = tr.widthAt(o.s) / 2 - 2.5;
      if (o.kind === 'crusher' && tr.obstacleY(o, ta) > 3.5 && L.precision > .8 && sh.x > ox - m && sh.x < ox + m && u < 30) continue;
      if (Math.abs(x - ox) < m) { const l = ox - m, r = ox + m; x = l < -w ? r : r > w ? l : Math.abs(sh.x - l) < Math.abs(sh.x - r) ? l : r; }
      if (Math.abs(sh.x - ox) < o.hw + 1.8 && u > 0 && u < v * .35) danger = true;
    }
    { const w = tr.widthAt(la) / 2 - 4.2; this.tx = clamp(x, -w, w); }
    // --- energy and drift
    const straight = kmax < .0035, last = sh.lap >= W.laps - 1, spare = sh.energy > (last ? 25 : 48 / P.nitro); let jump = false; for (const g of tr.gaps) { const u = tr.delta(g.s0, s); if (u > 0 && u < 70) jump = true; }
    if (this.wantN) this.wantN = sh.energy > 3 && kmax < .0055; else this.wantN = straight && spare && !jump && this.rng() < L.nitro * .5;
    this.drifting = kmax > .0052 && L.precision > .7 && sh.energy < 70 && !near && this.rng() < .7;
    // --- ability
    const a = W.abilities; if (!a || W.time < 4 || this.rng() > L.ability * .55) return; const rdy = i => sh.charges[i] > 0;
    if (danger && rdy(3)) return W.useAbility(sh, 3); if (danger && rdy(1)) return W.useAbility(sh, 1);
    if (rivals >= (P.aggro > .6 ? 1 : 2) && rdy(2) && this.rng() < .3 + P.aggro * .5) return W.useAbility(sh, 2);
    if (straight && !jump && rdy(0) && !sh.nitro && this.rng() < .3) return W.useAbility(sh, 0);
    if ((Math.abs(sh.spin) > .5 || (kmax > .006 && W.grip < .9)) && rdy(5)) return W.useAbility(sh, 5);
    if (rivals >= 2 && rdy(1) && this.rng() < .15) return W.useAbility(sh, 1);
    if (Math.abs(sh.f.T.y) > .5 && sh.f.T.y > 0 && rdy(4)) return W.useAbility(sh, 4);
  }
}
