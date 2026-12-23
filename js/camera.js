// Race cameras: chase, cockpit, dynamic; plus the cinematic rig used behind the menus.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export class RaceCamera {
  constructor(track) { this.cam = new THREE.PerspectiveCamera(68, 1, .3, 9000); this.track = track; this.mode = 0; this.dir = V(); this.up = V(); this.pos = V(); this.a = V(); this.b = V(); this.r = V(); this.f = track.frame(0); this.fov = 68; this.shake = 0; this.init = false; this.back = false; this.t = 0; this.shot = 0; this.shotT = 0; this.dist = 10; }
  resize(w, h) { this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  hit(p) { this.shake = Math.min(1, this.shake + p); }
  reset() { this.init = false; }
  update(sh, dt, eye, allowShake = true) {
    const c = this.cam; this.t += dt; const sp = clamp(sh.speed / 150, 0, 1.3), k = r => 1 - Math.exp(-r * dt);
    const vd = this.a.copy(sh.vel); if (sh.speed > 15) vd.divideScalar(sh.speed); else vd.copy(sh.fwd);
    // blend heading and travel direction: drifts read clearly, the road stays centred
    this.track.frame(sh.s + 14 * sp, this.f); const air = sh.airborne;
    const tgt = this.b.copy(air ? this.f.T : sh.fwd).multiplyScalar(air ? .5 : .55).addScaledVector(vd, .45).addScaledVector(this.f.T, .25).normalize();
    const up = this.r.copy(sh.f?.N || sh.up); if (!air) up.lerp(sh.up, .35).normalize();
    if (!this.init) { this.dir.copy(tgt); this.up.copy(up); this.init = true; this.dist = 10; }
    this.dir.lerp(tgt, k(this.mode === 2 ? 6 : 9)).normalize(); this.up.lerp(up, k(8)); this.up.addScaledVector(this.dir, -this.up.dot(this.dir)).normalize();
    const nit = sh.nitro ? 1 : 0, boost = Math.min(1, (sh.boost || 0) * 1.5); let fov = 66 + sp * 17 + nit * 7 + boost * 5;
    if (this.mode === 1) {
      c.position.copy(eye || sh.rpos); c.quaternion.copy(sh.rquat); c.rotateY(Math.PI); if (this.back) c.rotateY(Math.PI); fov += 6;
    } else {
      const dyn = this.mode === 2, want = (dyn ? 7.6 : 9.6) + sp * (dyn ? 2.6 : 1.4) + nit * 1.3 + (air ? 3 : 0), h = (dyn ? 2.3 : 3.7) + (air ? 1.4 : 0);
      this.dist += (want - this.dist) * k(3.5); const back = this.back ? -1 : 1;
      this.pos.copy(sh.rpos).addScaledVector(this.dir, -this.dist * back).addScaledVector(this.up, h);
      if (dyn) this.pos.addScaledVector(this.r.crossVectors(this.dir, this.up), -sh.steer * 1.5);
      this.confine(sh);
      c.position.copy(this.pos); c.up.copy(this.up); this.a.copy(sh.rpos).addScaledVector(this.dir, 14 * back).addScaledVector(this.up, dyn ? 1.4 : 1.7); c.lookAt(this.a);
      if (dyn) c.rotateZ(-sh.steer * .06);
    }
    this.shake = Math.max(0, this.shake - dt * 2.4); const s = (this.shake * this.shake * .5 + nit * .025 + Math.max(0, sp - .85) * .035) * (allowShake ? 1 : 0);
    if (s > 0) { const t = this.t * 38; c.position.addScaledVector(this.up, Math.sin(t * 1.3) * s * .5); c.rotateZ(Math.sin(t * .9) * s * .045); c.rotateX(Math.sin(t * 1.7) * s * .03); }
    this.fov += (fov - this.fov) * k(4); if (Math.abs(c.fov - this.fov) > .01) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }
  // keep the camera between the barriers (and under the roof in tunnels) so it never cuts through structures
  confine(sh) {
    const tr = this.track, f = this.cf ||= tr.frame(0); if (sh.airborne && sh.y > 5) return;
    const s = tr.project(this.pos, sh.s - this.dist * (this.back ? -1 : 1), f), tun = tr.inTunnel(s) || tr.inTunnel(sh.s); let cx = 0, hw = f.w / 2 - (tun ? 1.4 : .4);
    if (sh.lane) { const b = tr.branches[sh.lane - 1], q = b && tr.branchAt(b, s); if (q) { cx = q.x; hw = Math.max(b.w / 2 + 1.5, 0); if (Math.abs(q.x) - b.w / 2 < f.w / 2) return; } }
    this.a.subVectors(this.pos, f.p); const x = this.a.dot(f.R), y = this.a.dot(f.N), nx = clamp(x, cx - hw, cx + hw), top = tun ? 6.2 : 1e3, ny = clamp(y, sh.lane ? -1e3 : .9, top);
    this.pos.addScaledVector(f.R, nx - x).addScaledVector(f.N, ny - y);
  }
  // attract mode: alternates trackside, orbit and low chase shots
  cinematic(sh, dt) {
    const c = this.cam; this.shotT -= dt; this.t += dt;
    if (this.shotT <= 0) { this.shot = (this.shot + 1) % 3; this.shotT = this.shot === 0 ? 5 : 7; this.init = false; const f = this.track.frame(sh.s + 210); this.pos.copy(f.p).addScaledVector(f.R, (this.shotN = -(this.shotN || 1)) * (f.w / 2 + 7)).addScaledVector(f.N, 7); this.up.copy(f.N); }
    if (this.shot === 0) { c.position.copy(this.pos); c.up.copy(this.up); c.lookAt(sh.rpos); const d = c.position.distanceTo(sh.rpos); this.fov = clamp(4200 / d, 22, 62); if (d > 420) this.shotT = 0; }
    else if (this.shot === 1) { const a = this.t * .35, f = sh.f; this.a.copy(f.T).multiplyScalar(Math.cos(a) * 13).addScaledVector(f.R, Math.sin(a) * 11).addScaledVector(f.N, 3.4); c.position.copy(sh.rpos).add(this.a); c.up.copy(f.N); this.b.copy(sh.rpos).addScaledVector(f.R, 0); c.lookAt(this.b); this.fov = 58; }
    else { const f = sh.f; c.position.copy(sh.rpos).addScaledVector(f.T, -12).addScaledVector(f.N, 2.4).addScaledVector(f.R, 3.5); c.up.copy(f.N); c.lookAt(this.b.copy(sh.rpos).addScaledVector(f.T, 20)); this.fov = 72; }
    c.fov = this.fov; c.updateProjectionMatrix();
  }
}
