// Race rules: grid, fixed-step loop, ranking, laps, abilities, stunts/combos, elimination. No rendering, runs headless in Node.
import * as THREE from 'three';
import { createShip, placeShip, stepShip, collideShips, respawn, STEP } from './physics.js';
import { BotDriver } from './ai.js';
import { ABILITIES, GP_POINTS } from './config.js';
const _v = new THREE.Vector3();
export const BOT_NAMES = ['VEGA', 'KAIROS', 'NYX-7', 'ORION', 'HELIX', 'ZERO', 'TALOS', 'MIRA', 'RAZOR', 'ECHO', 'ONYX', 'LYRA', 'DRAX', 'SOLAR', 'KODA'];
const BC = ['#ff3b3b', '#ffb020', '#38e07b', '#3aa0ff', '#b45cff', '#ff5cc0', '#f2f4f8', '#10d6c6', '#ff7a1a', '#d8ff3a'], CL = ['speedster', 'agile', 'heavy', 'balanced'];
export function rngFrom(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function makeBots(n, level, seed = Date.now()) {
  const r = rngFrom(seed), names = [...BOT_NAMES].sort(() => r() - .5), cols = [...BC].sort(() => r() - .5), o = r() * 4 | 0;
  return Array.from({ length: n }, (_, i) => ({ id: 'b' + i, name: names[i % names.length], isBot: true, level, look: { cls: CL[(i + o) % 4], color: cols[i % 10], color2: r() < .6 ? '#14171f' : '#e8ecf2', glow: cols[(i + 3) % 10], livery: r() * 5 | 0, trail: r() * 5 | 0, nitroFx: r() * 4 | 0, plate: names[i % names.length], number: 10 + (r() * 89 | 0), pilot: (i + o) % 6 } }));
}

export class Race {
  // cfg: { track, mode, laps, participants:[{id,name,look,isBot,isLocal,isRemote,level}], seed }
  constructor(cfg) {
    Object.assign(this, { track: cfg.track, mode: cfg.mode || 'race', laps: cfg.mode === 'free' ? 999 : cfg.laps || 3 });
    this.rng = rngFrom(cfg.seed || 1); this.time = 0; this.clock = -999; this.running = false; this.over = false; this.acc = 0; this.listeners = []; this.finishers = 0; this.elimIn = this.mode === 'elim' ? 30 : null; this.ringTaken = new Set();
    this.ships = cfg.participants.map((p, i) => { const s = createShip(p), row = i; placeShip(s, this.track, -12 - row * 11 + (0), i % 2 ? 6 : -6); s.prog = -12 - row * 11; s.place = i + 1; if (p.isBot && !p.isRemote) s.driver = new BotDriver(s, this.track, p.level ?? 2, this.rng); return s; });
    this.local = this.ships.find(s => s.isLocal) || null; this.order = [...this.ships];
    const R = this; this.W = { track: this.track, grip: this.track.def.grip ?? 1, laps: this.laps, abilities: this.mode !== 'time', get time() { return R.time; }, emit: (k, s, d) => R.onPhys(k, s, d), useAbility: (s, i) => R.useAbility(s, i) };
    this.ringSide = 0;
  }
  on(fn) { this.listeners.push(fn); } emit(type, ship, data = {}) { for (const f of this.listeners) f(type, ship, data); }
  start() { this.running = true; for (const s of this.ships) { s.lapStart = 0; } this.emit('go', null); }
  // advance by real dt with fixed steps, then interpolate the render pose
  update(dt) {
    this.acc += Math.min(dt, .1); let n = 0; while (this.acc >= STEP && n < 14) { this.step(); this.acc -= STEP; n++; } if (n === 14) this.acc = 0;
    const a = this.acc / STEP; for (const s of this.ships) if (!s.isRemote) { s.rpos.lerpVectors(s.ppos, s.pos, a); s.rquat.slerpQuaternions(s.pquat, s.quat, a); }
  }
  step() {
    const dt = STEP; if (this.running) this.time += dt; this.tick = (this.tick || 0) + 1;
    for (const s of this.ships) {
      if (s.eliminated) continue;
      if (!this.running) { s.rpm += ((s.driver ? .6 : s.input.throttle) - s.rpm) * .03; s.throttle = s.rpm; s.ppos.copy(s.pos); s.pquat.copy(s.quat); continue; }
      if (s.abilityLock > 0) s.abilityLock -= dt;
      if (s.comboT > 0 && !s.airborne && (s.comboT -= dt) <= 0) { s.combo = 0; }
      if (s.isRemote) continue;
      if (s.driver) s.driver.update(dt, this.ships, this.time, this.W);
      if (s.finished) { const I = s.input; if (!s.driver) s.driver = new BotDriver(s, this.track, 1, this.rng); I.nitro = false; I.throttle = Math.min(I.throttle, .7); }
      const pl = Math.floor(s.prog / this.track.length), s0 = s.s; stepShip(s, dt, this.W); if (this.mode !== 'time' && !s.finished) this.collect(s, s0); this.laps_(s, pl);
    }
    if (!this.running) return;
    collideShips(this.ships, this.W); if (this.tick % 12 === 0) this.rank();
    if (this.elimIn !== null && !this.over && !this.remoteRules) { this.elimIn -= dt; if (this.elimIn <= 0) { this.elimIn = 20; this.rank(); const alive = this.order.filter(s => !s.eliminated && !s.finished); if (alive.length > 1) this.eliminate(alive[alive.length - 1]); } }
  }
  laps_(s, was) {
    const L = this.track.length, now = Math.floor(s.prog / L); s.lap = Math.max(0, now); if (s.maxLap === undefined) s.maxLap = 0;
    if (now > s.maxLap && !s.finished) {
      s.maxLap = now; const t = this.time - (s.prog - now * L) / Math.max(20, s.vs), lt = t - s.lapStart; s.lapStart = t; s.lapTimes.push(lt); const best = s.bestLap === null || lt < s.bestLap; if (best) s.bestLap = lt;
      if (now >= this.laps && this.mode !== 'elim') this.finish(s, t); else { this.emit('lap', s, { n: now, time: lt, best }); if (now === this.laps - 1 && this.mode !== 'elim') this.emit('finalLap', s); if (s.isLocal) { this.ringTaken.clear(); this.emit('ringsReset', s); } }
    }
  }
  finish(s, t = this.time) { if (s.finished) return; s.finished = true; s.finishTime = t; this.finishers++; this.rank(); this.emit('finish', s, { time: t }); }
  eliminate(s) {
    if (s.eliminated) return; s.eliminated = true; s.elimTime = this.time; s.elimRank = this.ships.filter(q => !q.eliminated).length + 1; this.rank(); this.emit('eliminated', s);
    const alive = this.ships.filter(q => !q.eliminated); if (alive.length === 1) { this.finish(alive[0]); this.over = true; }
  }
  rank() {
    this.order.sort((a, b) => (a.eliminated - b.eliminated) || (a.eliminated ? a.elimRank - b.elimRank : (b.finished - a.finished) || (a.finished ? a.finishTime - b.finishTime : b.prog - a.prog)));
    this.order.forEach((s, i) => { if (s.place !== i + 1) { const up = i + 1 < s.place; s.place = i + 1; if (s.isLocal && this.running && this.time > 3) this.emit('place', s, { up }); } });
    for (const s of this.ships) { // slipstream
      let d = 0; if (!s.airborne && s.speed > 60) for (const o of this.ships) if (o !== s && !o.eliminated && o.lane === s.lane) { const u = this.track.delta(o.s, s.s); if (u > 7 && u < 48 && Math.abs(o.x - s.x) < 3.2) d = Math.max(d, 1 - u / 60); }
      s.draft += (d - s.draft) * .3; if (d > .2) s.energy = Math.min(100, s.energy + .5);
    }
  }
  // --- powers: an item charges only the pilots who own that power, and never disappears for the others
  collect(s, s0) {
    const T = this.track, ds = T.delta(s.s, s0); if (ds <= 0 || ds > 20 || s.lane || s.y > 6) return;
    for (const p of T.powers) {
      const u = T.delta(s.s, p.s); if (u < 0 || u >= ds || Math.abs(s.x - p.x) > 3.1 || !s.powers.includes(p.ability) || s.charges[p.ability]) continue;
      s.charges[p.ability] = this.mode === 'battle' ? 2 : 1; if (!s.charges[s.abilityIndex]) s.abilityIndex = p.ability; this.emit('power', s, { item: p });
    }
  }
  useAbility(s, i = s.abilityIndex, remote = false) {
    if (!remote && (!(s.charges[i] > 0) || s.abilityLock > 0 || s.eliminated || s.finished || !this.running || s.respawnT > 0 || this.mode === 'time')) return false; const A = ABILITIES[i]; if (!A) return false; if (!remote) { s.charges[i]--; s.abilityLock = .6; if (!s.charges[i]) s.abilityIndex = s.powers.find(q => s.charges[q] > 0) ?? i; } const fx = s.fx, f = s.f;
    if (A.id === 'overdrive') fx.overdrive = 2.5; else if (A.id === 'shield') { fx.shield = 5; fx.slow = 0; } else if (A.id === 'phase') fx.phase = 3; else if (A.id === 'stabil') { fx.stabil = 4; s.spin = 0; fx.slow = 0; }
    else if (A.id === 'gravity') { fx.gravity = 1.6; if (!s.isRemote) { if (Math.abs(f.T.y) > .35 || f.N.y < .4) { s.vel.addScaledVector(s.fwd, 14); s.boost = Math.max(s.boost, .7); } else if (!s.airborne) { s.vel.addScaledVector(f.N, 24); s.jumpT = .4; } else s.vel.y += 15; } }
    else if (A.id === 'shockwave') for (const o of this.ships) {
      if (o === s || o.isRemote || o.eliminated || o.finished) continue; _v.subVectors(o.pos, s.isRemote ? s.rpos : s.pos); const d = _v.length(); if (d > 34) continue;
      if (o.fx.shield > 0 || o.fx.phase > 0) { this.emit('blocked', o, { by: s }); continue; }
      const p = 1 - d / 48; _v.addScaledVector(o.f.N, -_v.dot(o.f.N)).normalize(); o.vel.addScaledVector(_v, 17 * p / Math.sqrt(o.C.mass)); o.spin += (_v.dot(o.f.R) > 0 ? 1 : -1) * .9 * p / o.C.mass; o.fx.slow = 1.1 * p + .3; o.nitro = false; this.emit('shocked', o, { by: s });
    }
    this.emit('ability', s, { index: i, id: A.id, remote }); return true;
  }
  award(s, name, pts, e = pts / 45) { if (s.finished) return; s.combo = Math.min(5, s.combo + 1); s.comboT = 7; const p = Math.round(pts * s.combo); s.score += p; s.energy = Math.min(100, s.energy + e); s.tricks++; if (p > (s.bestTrick?.points || 0)) s.bestTrick = { name, points: p }; this.emit('trick', s, { name, points: p, combo: s.combo }); }
  onPhys(k, s, d = {}) {
    if (k === 'land' || k === 'crashland') {
      const A = d.air, rolls = Math.round(Math.abs(A.roll) / 6.2832), flips = Math.round(Math.abs(A.pitch) / 6.2832);
      if (k === 'land') {
        const sp = 1 + Math.max(0, s.speed - 90) / 100;
        if (rolls && flips) this.award(s, 'COMBO AÉREO 720', (rolls * 500 + flips * 700) * 1.3 * sp); else if (rolls) this.award(s, rolls > 1 ? `BARREL ROLL x${rolls}` : 'BARREL ROLL', rolls * 500 * sp); else if (flips) this.award(s, flips > 1 ? `FLIP 360 x${flips}` : 'FLIP 360', flips * 700 * sp);
        if (A.dist > 130) this.award(s, `SALTO ${Math.round(A.dist)} m`, A.dist); if (d.perfect) { this.award(s, 'ATERRISSAGEM PERFEITA', 250); s.boost = Math.max(s.boost, .45); }
      } else { s.combo = 0; s.comboT = 0; }
    } else if (k === 'drift') this.award(s, 'DRIFT', 110 * d.t, 2);
    else if (k === 'ring') { if (s.isLocal) this.ringTaken.add(d.ring.id); this.award(s, 'ARGOLA', 300, 22); }
    this.emit(k, s, d);
  }
  humansDone() { return this.ships.every(s => s.isBot || s.finished || s.eliminated); }
  // run the remaining bots to the flag without rendering, so the results hold real simulated times
  fastForward(maxSim = 120, budgetMs = 1e9) { const t0 = performance.now(), end = this.time + maxSim; while (this.time < end && !this.over && this.ships.some(s => !s.finished && !s.eliminated)) { for (let i = 0; i < 60; i++) this.step(); if (performance.now() - t0 > budgetMs) return false; } return true; }
  results() { this.rank(); return this.order.map((s, i) => ({ id: s.id, place: i + 1, name: s.name, isBot: s.isBot, isLocal: s.isLocal, isRemote: s.isRemote, time: s.finishTime, best: s.bestLap, score: Math.round(s.score), points: GP_POINTS[i] || 0, eliminated: s.eliminated, color: s.color })); }
}
export { respawn };
