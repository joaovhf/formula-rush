// Formula Rush — garage showroom: dark hangar, glossy floor, hex turntable, light cones.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildShip, glowUniforms } from './vehicles.js';
import { DEFAULT_LOOK } from './config.js';

const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const WHITE = new THREE.Color('#9fc4ff');
const FLOOR_FN = /* glsl */`
uniform vec3 uGlow; uniform float uTime; varying vec3 vW;
float hexEdge(vec2 p){ p=abs(p); return max(dot(p,vec2(.5,.8660254)),p.x); }
vec2 hexUv(vec2 p, out vec2 id){ vec2 r=vec2(1.,1.7320508), h=r*.5, a=mod(p,r)-h, b=mod(p-h,r)-h, g=dot(a,a)<dot(b,b)?a:b; id=p-g; return g; }
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
vec3 floorBase(out float gloss){ vec2 id; vec2 h=hexUv(vW.xz/1.7,id); float e=.5-hexEdge(h), n=hash(id), r=length(vW.xz); float w=fwidth(e)*1.2;
  float seam=1.-smoothstep(.008,.02+w,e); gloss=mix(.55+.45*n,.12,seam);
  vec3 c=vec3(.010,.012,.017)*(.7+.6*n)*(1.-seam*.7);
  float pulse=exp(-pow((r-mod(uTime*3.2,26.))*.5,2.)); c+=uGlow*seam*(.04+pulse*.32)*exp(-r*.075);
  c+=uGlow*.045*exp(-pow(max(0.,r-4.4)*.55,1.3)); return c; }`;
const FLOOR_VS = 'uniform mat4 textureMatrix; varying vec4 vUv4; varying vec3 vW; void main(){ vUv4=textureMatrix*vec4(position,1.); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }';

export class Garage {
  constructor(renderer, Q) {
    this.renderer = renderer; this.Q = Q; this.time = 0; this.yaw = -.62; this.pitch = .0; this.vel = 0; this.idle = 9; this.trans = 1; this.pending = null; this.look = { ...DEFAULT_LOOK };
    const low = this.low = Q.level === 'low', scene = this.scene = new THREE.Scene(); this.bin = [];
    scene.background = new THREE.Color('#04060b'); scene.fog = new THREE.FogExp2('#060a12', .022);
    this.camera = new THREE.PerspectiveCamera(33, 16 / 9, .1, 160);
    this.U = { uGlow: { value: new THREE.Color(this.look.glow) }, uTime: { value: 0 } }; this.accent = new THREE.Color(this.look.glow);
    this._env(); this._lights(); this._room(); this._floor(); this._platform(); this._cones();
    this.rig = new THREE.Group(); scene.add(this.rig);
    this.ship = buildShip(this.look, { ...Q, texture: low ? 512 : 2048 }); this.rig.add(this.ship.group);
    if (low) { this.mirror = new THREE.Group(); this.mirror.scale.y = -1; this.ghost = buildShip(this.look, Q); this.mirror.add(this.ghost.group); scene.add(this.mirror); }
    this.fake = { throttle: .1, speed: 0, brake: 0, steer: 0, nitro: false, boost: 0, drift: 0 };
    this.resize(renderer.domElement.clientWidth || 960, renderer.domElement.clientHeight || 540); this.update(0);
  }
  _keep(...a) { this.bin.push(...a); return a[0]; }
  /** Studio environment: soft boxes and coloured strips baked to PMREM so metal and clearcoat have something to reflect. */
  _env() {
    const s = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1), mats = [];
    const add = (c, i, x, y, z, w, h, d) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }); mats.push(m); const o = new THREE.Mesh(box, m); o.position.set(x, y, z); o.scale.set(w, h, d); s.add(o); };
    add('#0a0f1a', 1, 0, 0, 0, 60, 30, 60); add('#05070b', 1, 0, -6, 0, 58, .2, 58);
    for (const x of [-7, 0, 7]) add('#eaf3ff', x ? 5.5 : 9, x, 11, 0, x ? 1.1 : 2.2, .2, 26);
    for (const z of [-13, 13]) add('#cfe2ff', 5, 0, 8, z, 18, .8, .3);
    add('#19c8ff', 9, -22, 2, 4, .3, 1.1, 34); add('#ff3fb0', 8, 22, 2, -4, .3, 1.1, 34); add('#ff8a3c', 5, 10, -1, -24, 14, .6, .3); add('#4f8cff', 5, -10, 5, -24, 1, 12, .3); add('#ffffff', 5, 16, 6, 18, 5, 5, .3); add('#7fc4ff', 3, -16, 5, 20, 4, 7, .3);
    const g = new THREE.PMREMGenerator(this.renderer); this.envRT = g.fromScene(s, .015, .1, 100); g.dispose(); box.dispose(); mats.forEach(m => m.dispose()); this.scene.environment = this.envRT.texture; this.scene.environmentIntensity = .8;
  }
  _lights() {
    const s = this.scene, key = this.key = new THREE.SpotLight('#eaf2ff', 95, 40, .5, .7, 1.8); key.position.set(4.5, 11, 6); key.target.position.set(0, 0, 0);
    if (this.Q.shadows) { key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0004; key.shadow.normalBias = .02; key.shadow.radius = 4; key.shadow.camera.near = 4; key.shadow.camera.far = 22; }
    const rim = new THREE.SpotLight('#2fb4ff', 95, 40, .6, .8, 1.8); rim.position.set(-8, 5, -8); const rim2 = new THREE.SpotLight('#ff4fa0', 48, 40, .6, .8, 1.8); rim2.position.set(9, 4, -7);
    s.add(key, key.target, rim, rim.target, rim2, rim2.target, new THREE.HemisphereLight('#5a78a8', '#0a0c12', .35)); this.lights = [key, rim, rim2]; this.wall = []; for (const x of [-15, 0, 15]) { const p = new THREE.PointLight('#fff', 90, 11.5, 1.5); p.position.set(x, 2.5, x ? -13 : -19); s.add(p); this.wall.push(p); }
  }
  _room() {
    const dark = [], neon = [], warm = [], B = (w, h, d, x, y, z, ry = 0, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); return g.translate(x, y, z); };
    const ring = (n, r, f) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; f(Math.sin(a) * r, Math.cos(a) * r, a, i); } };
    // ribbed octagonal hangar wall: leaning columns, panels, catwalk, ducts
    ring(24, 24, (x, z, a, i) => {
      dark.push(B(1.1, 15, 1.6, x, 6, z, a), B(4.6, 5.2, .5, x * 1.05 + Math.cos(a) * 3.1, 1.6, z * 1.05 - Math.sin(a) * 3.1, a), B(5.2, 7, .4, x * 1.09 + Math.cos(a) * 3.1, 9, z * 1.09 - Math.sin(a) * 3.1, a), B(6.6, .35, 2.4, x * .97, 5.3, z * .97, a), B(6.6, .08, .08, x * .92, 6.3, z * .92, a));
      neon.push(B(.1, 6.4, .1, x * .962, 2.2, z * .962, a)); if (i % 2) neon.push(B(5.6, .08, .08, x * .921, 5.12, z * .921, a)); else warm.push(B(1.6, .16, .1, x * 1.03 + Math.cos(a) * 3.1, 3.4, z * 1.03 - Math.sin(a) * 3.1, a));
      if (i % 3 === 0) dark.push(B(1.6, 1.3, 1.4, x * .86, -.45, z * .86, a + .3), B(1.1, .8, 1, x * .85, .6, z * .85, a - .2));
    });
    for (let i = -3; i <= 3; i++) dark.push(B(48, .7, .6, 0, 13.5, i * 6), B(.5, .5, 48, i * 6, 12.8, 0));
    ring(6, 6.6, (x, z, a) => { neon.push(B(6.3, .1, .3, x * .87, 4.75, z * .87, a)); dark.push(B(6.8, .34, .7, x * .88, 4.98, z * .88, a), B(.16, 9, .16, x, 9.6, z, a)); }); // hexagonal light frame above
    const dm = new THREE.MeshStandardMaterial({ color: '#1a2130', roughness: .5, metalness: .75, envMapIntensity: 1.5 });
    this.neonM = new THREE.MeshBasicMaterial({ color: '#ffffff' }); const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff8a2e').multiplyScalar(1.6) });
    for (const [g, m] of [[dark, dm], [neon, this.neonM], [warm, wm]]) { const q = mergeGeometries(g); g.forEach(e => e.dispose()); this._keep(q, m); this.scene.add(new THREE.Mesh(q, m)); }
  }
  _floor() {
    const geo = this._keep(new THREE.CircleGeometry(27, 48)); let f;
    if (this.low) {
      f = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, uniforms: { ...this.U, textureMatrix: { value: new THREE.Matrix4() } }, vertexShader: FLOOR_VS, fragmentShader: FLOOR_FN + `void main(){ float g; vec3 c=floorBase(g); float v=normalize(cameraPosition-vW).y; gl_FragColor=vec4(c,mix(.72,.93,v)); ${OUT} }` }));
      this.floorM = f.material; f.renderOrder = -1;
    } else {
      const S = this.Q.level === 'medium' ? 512 : 1024;
      f = new Reflector(geo, { textureWidth: S, textureHeight: S * .5625 | 0, clipBias: .003, multisample: 0, shader: { name: 'GarageFloor', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uGlow: { value: null }, uTime: { value: 0 } }, vertexShader: FLOOR_VS,
        fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv4;` + FLOOR_FN + /* glsl */`
        void main(){ float g; vec3 c=floorBase(g); vec2 uv=vUv4.xy/vUv4.w; vec3 V=cameraPosition-vW; float d=length(V); V/=d; float fr=.16+.84*pow(1.-V.y,3.5);
          float rot=hash(gl_FragCoord.xy)*6.283, bl=(1.35-g)*.011; vec3 r=vec3(0.); float ws=0.;
          for(int i=0;i<12;i++){ float a=rot+float(i)*2.39996, q=sqrt((float(i)+.5)/12.); vec2 o=vec2(cos(a),sin(a)*2.2)*q*bl; float w=1.-q*.6; r+=min(texture2D(tDiffuse,uv+o).rgb,vec3(6.))*w; ws+=w; }
          c+=r/ws*fr*(.5+.8*g); gl_FragColor=vec4(c,1.); ${OUT} }` } });
      this.floorM = f.material; this.reflector = f; f.material.uniforms.uGlow = this.U.uGlow; f.material.uniforms.uTime = this.U.uTime;
    }
    f.rotation.x = -Math.PI / 2; f.position.y = -1.5; this.scene.add(f);
  }
  _platform() {
    const hex = (r0, r1, h, y) => new THREE.CylinderGeometry(r0, r1, h, 6, 1).toNonIndexed().translate(0, y, 0), hx = (r, w, y) => { const s = new THREE.RingGeometry(r - w, r, 6, 1).toNonIndexed(); return s.rotateX(-Math.PI / 2).rotateY(Math.PI / 6 * 0).translate(0, y, 0); };
    const p = this.plat = new THREE.Group(), base = mergeGeometries([hex(4.75, 4.9, .2, -1.4), hex(4.35, 4.42, .16, -1.22)]); base.computeVertexNormals();
    const m = this._keep(new THREE.MeshStandardMaterial({ color: '#12161e', roughness: .34, metalness: .9 })), b = new THREE.Mesh(base, m); b.receiveShadow = true; p.add(b);
    // RingGeometry starts at +x, CylinderGeometry at +z: rotate rings 90 degrees to align hexagons
    const rings = mergeGeometries([hx(4.7, .07, -1.292), hx(4.22, .05, -1.133), hx(3.1, .03, -1.133), hx(1.6, .025, -1.133)]).rotateY(Math.PI / 2); this.ringM = this._keep(new THREE.MeshBasicMaterial({ color: '#fff' })); p.add(new THREE.Mesh(rings, this.ringM)); this._keep(base, rings);
    const sg = this._keep(new THREE.RingGeometry(3.3, 4.0, 96, 1).rotateX(-Math.PI / 2).translate(0, -1.13, 0)); this.scanM = this._keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.U, vertexShader: 'varying vec2 vP; void main(){ vP=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 uGlow; uniform float uTime; varying vec2 vP; void main(){ float a=atan(vP.y,vP.x)/6.28318+.5, r=(length(vP)-3.3)/.7; float tick=step(.45,fract(a*120.))*step(r,.32)+step(.88,fract(a*24.))*step(r,.7); float sw=pow(fract(a*2.-uTime*.09),5.); float bar=step(.4,r)*step(r,.62)*step(.08,fract(a*12.))*sw; gl_FragColor=vec4(uGlow*(tick*(.14+sw*.8)+bar*1.4),1.); ${OUT} }` })); p.add(new THREE.Mesh(sg, this.scanM));
    this.scene.add(p);
  }
  _cones() {
    const g = this._keep(new THREE.CylinderGeometry(.35, 3.6, 13, 40, 1, true)), v = 'varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ vU=uv; vec4 p=modelViewMatrix*vec4(position,1.); vV=-p.xyz; vN=normalMatrix*normal; gl_Position=projectionMatrix*p; }';
    this.coneM = []; const mk = (c, k, x, z, y = 5.2) => { const m = this._keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uC: { value: c }, uK: { value: k }, uTime: this.U.uTime }, vertexShader: v, fragmentShader: `uniform vec3 uC; uniform float uK; uniform float uTime; varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(abs(dot(normalize(vN),normalize(vV))),2.4); float h=smoothstep(0.,.55,vU.y)*(.35+.65*vU.y*vU.y); float d=.86+.14*sin(vU.x*50.+uTime*.5+vU.y*7.); gl_FragColor=vec4(uC*f*h*d*uK,1.); ${OUT} }` })), o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.renderOrder = 5; o.lookAt(x * .35, y - 100, z * .35); o.rotateX(-Math.PI / 2); this.scene.add(o); return o; };
    const W = new THREE.Color('#a9ccff'); mk(W, .1, 0, 0); if (this.low) return; mk(this.U.uGlow.value, .13, -8, -8); mk(this.U.uGlow.value, .13, 8, -8); mk(new THREE.Color('#ff4fa0'), .1, 13, -3); mk(new THREE.Color('#4f8cff'), .12, -13, -3);
  }
  setLook(look) {
    const n = { ...this.look, ...look }, cls = n.cls !== this.look.cls; this.look = n; this.accent.set(n.glow);
    if (cls) { this.pending = { ...n }; if (this.trans >= .5) this.trans = this.trans >= 1 ? 0 : 1 - this.trans; } else if (this.pending) this.pending = { ...n }; else this.dirty = true; // applied once per frame, so dragging a colour picker stays smooth
  }
  _apply(n) { this.ship.setLook(n); this.ghost && this.ghost.setLook(n); }
  drag(dx, dy = 0) { this.vel = dx * .008; this.yaw += dx * .008; this.pitch = Math.max(-.12, Math.min(.5, this.pitch + dy * .004)); this.idle = 0; }
  update(dt) {
    dt = Math.min(dt, .05); this.time += dt; this.idle += dt; this.U.uTime.value = this.time; glowUniforms.uAmt.value = 0; if (this.dirty) { this.dirty = false; this._apply(this.look); }
    this.vel *= Math.exp(-dt * 4); if (this.idle > .02) this.yaw += this.vel * dt * 30 + dt * .16 * Math.min(1, Math.max(0, this.idle - 1.2));
    this.U.uGlow.value.lerp(this.accent, 1 - Math.exp(-dt * 6)); for (const p of this.wall) p.color.copy(this.U.uGlow.value).lerp(WHITE, .25); this.neonM.color.copy(this.U.uGlow.value).multiplyScalar(1.5); this.ringM.color.copy(this.U.uGlow.value).multiplyScalar(1.9 + .3 * Math.sin(this.time * 2));
    // class swap: ship drops into the platform light, spins, and the new one rises
    if (this.trans < 1) { this.trans = Math.min(1, this.trans + dt * 1.9); if (this.trans >= .5 && this.pending) { this._apply(this.pending); this.pending = null; } }
    const e = this.trans < 1 ? Math.sin(this.trans * Math.PI) : 0, q = e * e, sc = 1 - q * .92; this.fake.throttle = .12 + q * .9 + .04 * Math.sin(this.time * 1.7);
    this.fake.steer = Math.sin(this.time * .7) > .86 ? Math.sin(this.time * 1.4) : 0;
    const r = this.rig, y = -.12 + Math.sin(this.time * 1.25) * .045 + q * .5; r.position.y = y; r.scale.set(sc, sc, sc * (1 + q * .6)); r.rotation.set(Math.sin(this.time * .9) * .006, this.yaw + (this.trans < .5 ? q : -q) * 1.5, Math.sin(this.time * 1.05) * .01); this.plat.rotation.y = this.yaw * .5; this.ship.update(this.fake, dt, this.time);
    if (this.mirror) { this.mirror.position.y = -3 - y + .3; this.mirror.rotation.y = r.rotation.y; this.mirror.scale.set(sc, -sc, sc); this.ghost.update(this.fake, dt, this.time); }
    const a = .12 * Math.sin(this.time * .13), D = this.dist || 12, h = 1.75 + this.pitch * 8; this.camera.position.set(Math.sin(a) * D, h, Math.cos(a) * D); this.camera.lookAt(0, -.28, 0);
  }
  resize(w, h) {
    const c = this.camera, land = w > h * 1.05; c.aspect = w / h; c.fov = land ? 33 : 46; this.dist = land ? 11.2 * Math.max(1, 1.62 / c.aspect) : 13.5 * Math.min(1.5, Math.max(1, .62 / c.aspect));
    if (land) c.setViewOffset(w, h, -w * .155, h * .015, w, h); else c.setViewOffset(w, h, 0, h * .16, w, h); c.updateProjectionMatrix();
  }
  dispose() { this.ship.dispose(); this.ghost && this.ghost.dispose(); this.reflector && this.reflector.dispose(); this.floorM.dispose(); this.bin.forEach(o => o.dispose()); this.envRT.dispose(); this.lights.forEach(l => l.dispose()); }
}
