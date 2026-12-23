// Power items on the track: only the ones the local pilot can use are shown. Each is a billboard badge over a glowing base ring.
import * as THREE from 'three';
import { ABILITIES } from './config.js';

function badge(a) {
  const c = document.createElement('canvas'), n = c.width = c.height = 256, x = c.getContext('2d'); x.translate(n / 2, n / 2); x.lineJoin = x.lineCap = 'round';
  const hex = r => { x.beginPath(); for (let i = 0; i < 6; i++) { const t = Math.PI / 6 + i * Math.PI / 3; x.lineTo(Math.cos(t) * r, Math.sin(t) * r); } x.closePath(); };
  const g = x.createRadialGradient(0, 0, 50, 0, 0, 127); g.addColorStop(0, a.color + '77'); g.addColorStop(1, a.color + '00'); x.fillStyle = g; x.fillRect(-n / 2, -n / 2, n, n);
  hex(92); x.fillStyle = 'rgba(8,10,18,.9)'; x.fill(); x.lineWidth = 13; x.strokeStyle = a.color; x.stroke(); 
  x.scale(4.6, 4.6); x.translate(-12, -12); const p = new Path2D(a.icon); x.lineWidth = 2.7; x.strokeStyle = a.color; x.stroke(p);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export class Pickups {
  constructor(track, ship) {
    this.group = new THREE.Group(); this.ship = ship; this.junk = []; this.items = []; const mats = {}, _m = new THREE.Matrix4(), ringG = new THREE.RingGeometry(1.75, 2.25, 6, 1, Math.PI / 6); this.junk.push(ringG);
    for (const p of track.powers) {
      if (!ship.powers.includes(p.ability)) continue; const a = ABILITIES[p.ability];
      const M = mats[p.ability] ||= (() => { const map = badge(a), s = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, fog: false, color: 0xd0d0d0 }), r = new THREE.MeshBasicMaterial({ color: new THREE.Color(a.color).multiplyScalar(1.4), transparent: true, opacity: .8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); this.junk.push(map, s, r); return { s, r, dim: null }; })();
      const f = track.frame(p.s), up = f.N.clone(), base = track.point(p.s, p.x, .35), sp = new THREE.Sprite(M.s), ring = new THREE.Mesh(ringG, M.r);
      ring.position.copy(base); ring.quaternion.setFromRotationMatrix(_m.makeBasis(f.R.clone(), f.T.clone().negate(), up)); sp.position.copy(base); this.group.add(ring, sp);
      this.items.push({ p, sp, ring, base, up, gone: 0 });
    }
  }
  take(p) { const i = this.items.find(i => i.p === p); if (i) i.gone = 3; }
  // items of a power that is already charged stay small: there is nothing to gain from them
  update(time, dt, cam) {
    for (const i of this.items) {
      i.gone = Math.max(0, i.gone - dt); const vis = !i.gone && i.base.distanceToSquared(cam) < 230400; i.sp.visible = i.ring.visible = vis; if (!vis) continue;
      const full = this.ship.charges[i.p.ability] > 0, k = full ? 2.8 : 6.6 + .25 * Math.sin(time * 4 + i.p.id); i.sp.scale.set(k, k, 1); i.sp.position.copy(i.base).addScaledVector(i.up, full ? 1.4 : 3.2 + .25 * Math.sin(time * 2.4 + i.p.id)); i.ring.scale.setScalar(full ? .5 : 1);
    }
  }
  dispose() { for (const j of this.junk) j.dispose(); this.group.removeFromParent(); this.group.clear(); }
}
