// Anti-gravity ship dynamics. Fixed-step (120 Hz) integration in world space: magnetic spring + damping along the
// surface normal, thrust/drag along the heading, lateral grip, free ballistic flight when there is no surface.
import * as THREE from 'three';
import { GRAVITY } from './track.js';
import { CLASSES, pilotOf } from './config.js';

export const STEP = 1 / 120, HOVER = 1.1, MAG = 5.5;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _r = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const nf = () => ({ p: new THREE.Vector3(), T: new THREE.Vector3(0, 0, 1), N: new THREE.Vector3(0, 1, 0), R: new THREE.Vector3(-1, 0, 0) });

export function createShip(o) {
  const C = CLASSES[o.look?.cls || o.cls] || CLASSES.balanced;
  return {
    id: o.id, name: o.name, isBot: !!o.isBot, isLocal: !!o.isLocal, isRemote: !!o.isRemote, owner: o.owner, level: o.level, cls: C.id, C, look: o.look, color: o.look?.color || '#fff',
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), quat: new THREE.Quaternion(),
    ppos: new THREE.Vector3(), pquat: new THREE.Quaternion(), rpos: new THREE.Vector3(), rquat: new THREE.Quaternion(), f: nf(), pN: new THREE.Vector3(0, 1, 0),
    input: { steer: 0, throttle: 0, brake: 0, drift: false, nitro: false, pitch: 0, roll: 0 },
    s: 0, x: 0, y: HOVER, lane: 0, prog: 0, lap: 0, place: 1, speed: 0, vs: 0, throttle: 0, brake: 0, steer: 0, yawV: 0, rpm: 0, nitro: false, boost: 0, drift: 0, driftT: 0, airborne: false, grounded: true, airT: 0, energy: 50,
    lean: 0, leanP: 0, spin: 0, air: null, draft: 0, fx: { shield: 0, phase: 0, stabil: 0, gravity: 0, overdrive: 0, slow: 0 }, powers: pilotOf(o.look).powers, abilityIndex: pilotOf(o.look).powers[0], charges: [0, 0, 0, 0, 0, 0], abilityLock: 0, score: 0, combo: 0, comboT: 0,
    finished: false, eliminated: false, finishTime: null, bestLap: null, lapTimes: [], lapStart: 0, hitCd: 0, padCd: 0, jumpT: 0, assist: .38, respawnT: 0, stuckT: 0, padsHit: 0, topSpeed: 0, maxAir: 0, hits: 0, tricks: 0,
  };
}

export function placeShip(sh, track, s, x, speed = 0) {
  track.frame(s, sh.f); const f = sh.f;
  sh.s = f.s; sh.x = x; sh.y = HOVER; sh.pos.copy(f.p).addScaledVector(f.R, x).addScaledVector(f.N, HOVER);
  sh.fwd.copy(f.T); sh.up.copy(f.N); sh.pN.copy(f.N); sh.vel.copy(f.T).multiplyScalar(speed); sh.vs = sh.speed = speed; sh.lane = 0;
  sh.airborne = false; sh.grounded = true; sh.airT = 0; sh.air = null; sh.yawV = 0; sh.spin = 0; sh.lean = sh.leanP = 0; sh.drift = sh.driftT = 0; sh.stuckT = 0;
  orient(sh); sh.ppos.copy(sh.pos); sh.pquat.copy(sh.quat); sh.rpos.copy(sh.pos); sh.rquat.copy(sh.quat);
}

function orient(sh) { // quaternion from fwd/up plus visual lean (weight transfer)
  _a.crossVectors(sh.up, sh.fwd).normalize(); _b.crossVectors(sh.fwd, _a);
  _m.makeBasis(_a, _b, sh.fwd); sh.quat.setFromRotationMatrix(_m);
  if (sh.lean) sh.quat.multiply(_q.setFromAxisAngle(_c.set(0, 0, 1), sh.lean)); if (sh.leanP) sh.quat.multiply(_q.setFromAxisAngle(_c.set(1, 0, 0), sh.leanP));
}

// world: { track, time, grip, emit(kind, ship, data) }
export function stepShip(sh, dt, W) {
  const tr = W.track, C = sh.C, I = sh.input, fx = sh.fx;
  sh.ppos.copy(sh.pos); sh.pquat.copy(sh.quat);
  for (const k in fx) if (fx[k] > 0) fx[k] = Math.max(0, fx[k] - dt);
  sh.hitCd -= dt; sh.padCd -= dt; if (sh.boost > 0) sh.boost = Math.max(0, sh.boost - dt / 1.15);
  if (sh.respawnT > 0) { sh.respawnT -= dt; sh.vel.copy(sh.f.T).multiplyScalar(sh.respawnT > .5 ? 0 : 62); if (sh.respawnT > .5) { sh.speed = 0; return; } }

  // --- locate on the ribbon
  const s0 = sh.s; sh.s = tr.project(sh.pos, sh.s, sh.f); const f = sh.f, ds = tr.delta(sh.s, s0); sh.prog += ds;
  _a.subVectors(sh.pos, f.p); let x = _a.dot(f.R), y = _a.dot(f.N);
  // --- choose lane (main ribbon or a branch) and its lateral limits
  let cx = 0, hw = f.w / 2, h0 = 0, lo = -hw, hi = hw, lane = 0, dh = 0;
  for (let i = 0; i < tr.branches.length; i++) {
    const br = tr.branches[i]; if (!tr.inRange(sh.s, br.s0, br.s1)) continue;
    const b = tr.branchAt(br, sh.s), side = br.side, inner = b.x * side - b.w / 2, xs = x * side,
      // while the ribbons overlap, leaning into the fork commits to it; once apart the lane is fixed
      onB = inner < hw ? xs > hw || (xs > inner + .8 && (sh.lane === i + 1 || sh.steer * side > .2 || sh.vel.dot(f.R) * side > 7)) : sh.lane === i + 1;
    if (onB) { lane = i + 1; cx = b.x; const b2 = tr.branchAt(br, sh.s + 1) || b; dh = b2.y - b.y; h0 = b.y; lo = b.x - b.w / 2; hi = b.x + b.w / 2; }
    if (inner < hw) { if (side > 0) { lo = -hw; hi = Math.max(hw, b.x + b.w / 2); } else { hi = hw; lo = Math.min(-hw, b.x - b.w / 2); } }
  }
  sh.lane = lane;
  const gap = lane === 0 && tr.inGap(sh.s), d = y - h0; sh.d = d;
  if (sh.jumpT > 0) sh.jumpT -= dt;
  const sup = !(sh.jumpT > 0) && !gap && d < MAG && d > -3.2 && x > lo - 1.5 && x < hi + 1.5;
  const wasG = sh.grounded;

  // --- carry orientation with the surface so loops and twists feel natural
  if (sup && wasG) { _q.setFromUnitVectors(sh.pN, f.N); sh.fwd.applyQuaternion(_q); sh.up.applyQuaternion(_q); }
  sh.pN.copy(f.N);
  const v = sh.vel; let speed = v.length(); const stab = fx.stabil > 0, slow = fx.slow > 0;

  // --- throttle spool, nitro
  const wantN = I.nitro && !sh.finished && (sh.energy > (sh.nitro ? 0 : 6) || fx.overdrive > 0); sh.nitro = wantN || fx.overdrive > 0;
  if (sh.nitro && fx.overdrive <= 0) sh.energy = Math.max(0, sh.energy - 27 * dt); else sh.energy = Math.min(100, sh.energy + 2.6 * dt);
  sh.rpm += ((sh.nitro ? 1 : I.throttle) - sh.rpm) * Math.min(1, dt * 5); sh.throttle = sh.rpm; sh.brake = I.brake; sh.steer += (I.steer - sh.steer) * Math.min(1, dt * 14);
  let top = C.top * (sh.nitro ? 1.2 : 1) * (1 + .3 * Math.min(1, sh.boost * 1.6)) * (1 + sh.draft * .045) * (slow ? .72 : 1), acc = C.accel * (sh.nitro ? 1.65 : 1) * (sh.boost > 0 ? 1.9 : 1);
  _r.crossVectors(sh.fwd, sh.up).normalize();

  if (sup) {
    if (!wasG) land(sh, W, v.dot(f.N), d);
    sh.grounded = true;
    const k = clamp(1 - (d - HOVER) / (MAG - HOVER), 0, 1), vs = v.dot(f.T), vn = v.dot(f.N) - dh * vs;
    // magnetic suspension: centripetal feed-forward + spring + damper, strength fades with height
    let an = vs * vs * f.kN * k / Math.max(.5, 1 - x * f.kR), e = d - HOVER;
    an += (e < 0 ? -e * 420 : -e * 95 * k) - vn * (e < 0 ? 30 : 15 * k + 2); if (k < 1) an -= GRAVITY * (1 - k) * Math.max(0, f.N.y);
    v.addScaledVector(f.N, an * dt);
    v.addScaledVector(f.T, -GRAVITY * .5 * f.T.y * dt);
    sh.up.lerp(f.N, 1 - Math.exp(-(C.stab + (stab ? 14 : 0)) * dt)).normalize();
    // --- yaw
    const vf = v.dot(sh.fwd), sp = Math.abs(vf), dr = I.drift && Math.abs(sh.steer) > .15 && sp > 45;
    sh.drift += ((dr ? 1 : 0) - sh.drift) * Math.min(1, dt * (dr ? 5 : 3.2));
    const grip = C.grip * (stab ? 1.9 : W.grip) * (1 - sh.drift * .74) * (sh.spin ? .5 : 1);
    const want = sh.steer * C.turn * clamp(sp / 28, 0, 1) * (1 - .46 * clamp(sp / 140, 0, 1)) * (1 + sh.drift * .6) * (1 + (I.brake > 0 ? .22 : 0)) * Math.sign(vf || 1);
    sh.yawV += (want - sh.yawV) * Math.min(1, dt * (6 + C.stab * .6));
    const follow = sh.assist * vs * f.kR / Math.max(.4, 1 - x * f.kR);
    sh.fwd.addScaledVector(_r, (sh.yawV + follow + sh.spin) * dt); sh.fwd.addScaledVector(sh.up, -sh.fwd.dot(sh.up)).normalize(); _r.crossVectors(sh.fwd, sh.up).normalize();
    if (sh.spin) { sh.spin *= Math.exp(-dt * (2.2 + C.stab * .25 + (stab ? 6 : 0))); if (Math.abs(sh.spin) < .03) sh.spin = 0; }
    // magnetic self-alignment: hands off the stick, the nose settles along the track
    if (sh.assist && vf > 25) { const a = sh.assist * (1.5 - 1.25 * Math.min(1, Math.abs(I.steer) * 1.6)) * (1 - sh.drift) * dt; sh.fwd.addScaledVector(f.R, -sh.fwd.dot(f.R) * a).normalize(); }
    // --- drive
    const q = vf / top; let af = sh.rpm * acc - acc * q * Math.abs(q); if (vf > top) af = -acc * .9 * (q - 1) - (sh.boost > 0 || sh.nitro ? 0 : 9);
    if (I.brake > 0) af -= vf > 3 ? 78 * I.brake : (vf > -16 ? 26 * I.brake : 0);
    if (I.throttle < .1 && !sh.nitro && I.brake <= 0) af -= clamp(vf, -1, 1) * 5;
    v.addScaledVector(sh.fwd, af * dt);
    // --- lateral grip: slip bleeds off, most of the energy is redirected forward
    const vl = v.dot(_r), b4 = v.length(), dv = vl * (1 - Math.exp(-grip * dt)); sh.slip = vl; v.addScaledVector(_r, -dv);
    const af2 = v.length(), keep = I.brake > 0 ? .3 : .8 + (sh.drift > .3 ? .06 : 0); if (af2 > 1 && vf > 0) v.multiplyScalar(1 + (b4 / af2 - 1) * keep);
    // drift reward
    if (dr && Math.abs(vl) > 7) { sh.driftT += dt; sh.energy = Math.min(100, sh.energy + 13 * dt); } else if (sh.driftT > 0) { if (sh.driftT > .7) { sh.boost = Math.max(sh.boost, clamp(sh.driftT * .32, .25, .6)); W.emit('drift', sh, { t: sh.driftT }); } sh.driftT = 0; }
    // hard floor
    if (d < .32) { sh.pos.addScaledVector(f.N, .32 - d); const n = v.dot(f.N) - dh * vs; if (n < 0) v.addScaledVector(f.N, -n); }
    // boost pads
    if (sh.padCd <= 0 && lane === 0) for (const p of tr.boosts) { const u = tr.delta(sh.s, p.s); if (u > -8 && u < 13 && Math.abs(x - p.x) < p.w / 2 + 1.1 && d < 3) { sh.boost = 1; sh.padCd = .5; sh.energy = Math.min(100, sh.energy + 10); sh.padsHit++; v.addScaledVector(sh.fwd, 9); W.emit('boost', sh, {}); break; } }
    sh.airT = 0; sh.airborne = false;
  } else {
    // --- free flight
    if (wasG) { sh.grounded = false; sh.air = { roll: 0, pitch: 0, dist: 0, v0: speed, rings: 0, rolls: 0, flips: 0 }; }
    sh.airT += dt; if (sh.airT > .14 && !sh.airborne) { sh.airborne = true; W.emit('takeoff', sh, {}); }
    { // over steep or inverted ribbon the track field replaces world gravity
      const g = GRAVITY * dt * (fx.gravity > 0 ? .62 : 1), m = gap ? 0 : clamp((.75 - f.N.y) * 3, 0, 1); v.y -= g * (1 - m); if (m) v.addScaledVector(f.N, -g * m); }
    v.addScaledVector(sh.fwd, sh.rpm * acc * .22 * Math.max(0, 1 - speed / (top * 1.02)) * dt); v.multiplyScalar(1 - .012 * dt); if (I.brake) v.multiplyScalar(1 - .25 * dt * I.brake);
    const A = sh.air; A.dist += speed * dt; const ro = I.roll * 7.4, pi = I.pitch * 6.4;
    if (ro) { sh.up.applyAxisAngle(sh.fwd, ro * dt); A.roll += ro * dt; } if (pi) { sh.fwd.applyAxisAngle(_r, pi * dt); sh.up.applyAxisAngle(_r, pi * dt); A.pitch += pi * dt; }
    if (!ro && !pi) { // auto-level toward the velocity direction and the surface ahead
      const r = 1 - Math.exp(-dt * (2.6 + C.stab * .22 + (stab ? 6 : 0)));
      if (A.roll) A.roll += (Math.round(A.roll / 6.2832) * 6.2832 - A.roll) * r; if (A.pitch) A.pitch += (Math.round(A.pitch / 6.2832) * 6.2832 - A.pitch) * r;
      _b.copy(f.T).multiplyScalar(.6).addScaledVector(v, .4 / Math.max(1, speed)).normalize(); if (sh.fwd.dot(_b) < -.97) sh.fwd.addScaledVector(_r, .1); sh.fwd.lerp(_b, r).normalize();
      _c.copy(f.N); if (sh.up.dot(_c) < -.95) _c.addScaledVector(_r, .6); sh.up.lerp(_c, r).normalize();
    }
    sh.up.addScaledVector(sh.fwd, -sh.up.dot(sh.fwd)).normalize(); _r.crossVectors(sh.fwd, sh.up).normalize();
    v.addScaledVector(f.R, sh.steer * 17 * dt); sh.fwd.addScaledVector(f.R, sh.steer * .35 * dt).normalize(); sh.drift *= 1 - dt * 3; sh.yawV *= 1 - dt * 3;
    // containment field: keeps jumps over the ribbon without a hard wall
    const over = x > hw - 2 ? x - hw + 2 : x < -hw + 2 ? x + hw - 2 : 0; if (over) v.addScaledVector(f.R, (-clamp(over, -12, 12) * 26 - v.dot(f.R) * 3.2) * dt);
    for (const g of tr.rings) if (ds > 0 && ds < 20) { const u = tr.delta(sh.s, g.s); if (u >= 0 && u < ds && Math.hypot(x - g.x, y - g.y) < g.r + .6) { A.rings++; W.emit('ring', sh, { ring: g }); } }
    if (d < -28 || d > 70 || Math.abs(x) > 60 || sh.airT > 6) { respawn(sh, tr, W); return; }
  }
  // --- side barriers
  if (d < 3.6 && d > -3.2 && !gap) {
    const L = lo + 1.9, H = hi - 1.9, ov = x > H ? x - H : x < L ? x - L : 0;
    if (ov) {
      sh.pos.addScaledVector(f.R, -ov); const vr = v.dot(f.R), out = vr * Math.sign(ov);
      if (out > 0) {
        const soft = fx.shield > 0 ? .3 : 1; v.addScaledVector(f.R, -vr * 1.32);
        v.addScaledVector(f.T, -v.dot(f.T) * clamp(out / 90, 0, .42) * soft / Math.sqrt(C.mass)); v.multiplyScalar(1 - .22 * dt * soft);
        const fr = sh.fwd.dot(f.R) * Math.sign(ov); if (fr > 0) sh.fwd.addScaledVector(f.R, -fr * Math.sign(ov) * .55).normalize();
        if (out > 6 && sh.hitCd <= 0) { sh.hitCd = .25; if (out > 14) sh.hits++; W.emit('wall', sh, { power: clamp(out / 45, .1, 1), side: Math.sign(ov) }); }
        else W.emit('scrape', sh, { side: Math.sign(ov) });
      }
      x -= ov;
    }
  }
  // --- moving obstacles
  if (fx.phase <= 0) for (const o of tr.obstacles) {
    const u = tr.delta(sh.s, o.s); if (Math.abs(u) > o.hl + 3.4) continue;
    const ox = tr.obstacleX(o, W.time), oy = tr.obstacleY(o, W.time), dx = x - ox, px = o.hw + 1.7 - Math.abs(dx);
    if (px <= 0 || y - .6 > oy + o.h || y + .9 < oy) continue;
    const pu = o.hl + 3.4 - Math.abs(u), sd = Math.sign(dx) || 1, sf = fx.shield > 0 ? .45 : 1;
    const vr = v.dot(f.R), vt = v.dot(f.T);
    if (px < pu * .8 && px < 2.2) { sh.pos.addScaledVector(f.R, sd * px); if (vr * sd < 8) v.addScaledVector(f.R, sd * 12 - vr); v.addScaledVector(f.T, -vt * .1 * sf); }
    else { v.addScaledVector(f.T, -vt * (vt > 0 ? .82 : 1) * sf / Math.max(1, C.mass * .8)); v.addScaledVector(f.R, sd * 24); if (sf === 1) sh.pos.addScaledVector(f.T, -Math.sign(vt || 1) * Math.min(pu, 1.2)); }
    if (sh.hitCd <= 0) { sh.hitCd = .5; sh.hits++; sh.spin = sf === 1 ? sd * 1.5 / C.mass : 0; W.emit('obstacle', sh, { power: 1 }); }
  }
  if (!Number.isFinite(v.x + v.y + v.z + sh.pos.x)) { v.set(0, 0, 0); sh.pos.copy(f.p).addScaledVector(f.N, HOVER); }
  sh.pos.addScaledVector(v, dt);
  sh.x = x; sh.y = y; sh.vs = v.dot(f.T); speed = v.length(); sh.speed = speed; if (speed > sh.topSpeed) sh.topSpeed = speed; if (sh.airT > sh.maxAir) sh.maxAir = sh.airT;
  // --- visual weight transfer
  const lt = sup ? clamp(sh.yawV * .42 + (sh.slip || 0) * -.004, -.75, .75) + sh.drift * sh.steer * .16 : sh.steer * .2, lp = sup ? clamp(I.brake * .06 - (sh.rpm - .5) * .035 - (sh.nitro ? .05 : 0), -.12, .12) : 0;
  sh.lean += (lt - sh.lean) * Math.min(1, dt * 7); sh.leanP += (lp - sh.leanP) * Math.min(1, dt * 5);
  orient(sh);
  if (!sh.finished && speed < 6 && I.throttle > .5) { sh.stuckT += dt; if (sh.stuckT > 3) respawn(sh, tr, W); } else sh.stuckT = 0;
}

function land(sh, W, vn, d) {
  const A = sh.air, f = sh.f; if (!A) return; sh.air = null;
  if (sh.airT > .3) {
    const align = sh.up.dot(f.N), head = sh.fwd.dot(f.T), hard = -vn, good = align > .93 && head > .9;
    if (align < .35 || head < .2) { sh.vel.multiplyScalar(sh.fx.shield > 0 ? .85 : .55); sh.spin = (Math.random() - .5) * 3 / sh.C.mass; sh.hits++; W.emit('crashland', sh, { air: A, t: sh.airT }); }
    else W.emit('land', sh, { air: A, t: sh.airT, hard, perfect: good && sh.airT > .55 });
    if (align < .35) { sh.up.copy(f.N); sh.fwd.copy(f.T); }
  }
  sh.airborne = false;
}

export function respawn(sh, tr, W) {
  let s = sh.s; for (const g of tr.gaps) if (tr.inRange(s, g.s0 - 8, g.s1 + 30)) s = g.s1 + 45;
  const p = sh.prog, d = tr.delta(s, sh.s); placeShip(sh, tr, s, clamp(sh.x, -6, 6), 0); sh.prog = p + d;
  sh.respawnT = 1.5; sh.fx.phase = Math.max(sh.fx.phase, 2.6); sh.nitro = false; sh.boost = 0; W.emit('respawn', sh, {});
}

// ship vs ship: two spheres per hull, impulse split by mass
const A1 = new THREE.Vector3(), B1 = new THREE.Vector3(), Dn = new THREE.Vector3();
export function collideShips(list, W) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; if (a.isRemote && b.isRemote || a.eliminated || b.eliminated || a.fx.phase > 0 || b.fx.phase > 0) continue;
    if (Math.abs(a.pos.x - b.pos.x) > 9 || a.pos.distanceToSquared(b.pos) > 70) continue;
    for (const p of [1.9, -1.9]) for (const q of [1.9, -1.9]) {
      A1.copy(a.pos).addScaledVector(a.fwd, p); B1.copy(b.pos).addScaledVector(b.fwd, q); Dn.subVectors(B1, A1); const L = Dn.length(); if (L > 3.7 || L < 1e-4) continue;
      Dn.addScaledVector(a.f.N, -Dn.dot(a.f.N) * .85).normalize();
      const ma = a.isRemote ? 6 : a.C.mass * (a.fx.shield > 0 ? 3 : 1), mb = b.isRemote ? 6 : b.C.mass * (b.fx.shield > 0 ? 3 : 1), t = ma + mb, pen = (3.7 - L) * .5;
      if (!a.isRemote) a.pos.addScaledVector(Dn, -pen * mb / t); if (!b.isRemote) b.pos.addScaledVector(Dn, pen * ma / t);
      const rv = (a.vel.x - b.vel.x) * Dn.x + (a.vel.y - b.vel.y) * Dn.y + (a.vel.z - b.vel.z) * Dn.z;
      if (rv > 0) {
        const J = Math.min(rv * 1.35 * ma * mb / t, 22 * Math.min(ma, mb)); if (!a.isRemote) a.vel.addScaledVector(Dn, -J / ma); if (!b.isRemote) b.vel.addScaledVector(Dn, J / mb);
        if (rv > 5 && (a.hitCd <= 0 || b.hitCd <= 0)) { a.hitCd = b.hitCd = .3; const s = Math.sign(Dn.dot(a.f.R)) || 1; if (rv > 16) { if (!a.isRemote) a.spin -= s * .6 / ma; if (!b.isRemote) b.spin += s * .6 / mb; } W.emit('bump', a, { other: b, power: clamp(rv / 35, .1, 1), pos: A1.lerp(B1, .5) }); }
      }
      break;
    }
  }
}
