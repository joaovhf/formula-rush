// Shared toolkit for every environment theme: seeded random, noise, clearance queries,
// GLSL library (fog that fades into the real sky, lighting), instancing and terrain helpers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const rngOf = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// ---------- CPU noise ----------
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function vnoise(x, y, per = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), m = per ? k => ((k % per) + per) % per : k => k;
  const x0 = m(xi), x1 = m(xi + 1), y0 = m(yi), y1 = m(yi + 1);
  return lerp(lerp(hash(x0, y0), hash(x1, y0), a), lerp(hash(x0, y1), hash(x1, y1), a), b);
}
export function fbm(x, y, o = 5) { let s = 0, a = .5, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); n += a; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= .5; } return s / n; }
export function ridged(x, y, o = 5) { let s = 0, a = .5, n = 0, w = 1; for (let i = 0; i < o; i++) { let r = 1 - Math.abs(vnoise(x, y) * 2 - 1); r *= r; s += a * r * w; w = clamp(r * 1.6, 0, 1); n += a; x = x * 2.07 + 31.3; y = y * 2.07 + 11.9; a *= .5; } return s / n; }

// Tileable texture: R,G = two fbm fields, B = cell edges (cracks), A = cell id value
let noiseTex = null, noiseUsers = 0;
export function getNoise() {
  noiseUsers++; if (noiseTex) return noiseTex;
  const S = 256, d = new Uint8Array(S * S * 4), C = 12, pts = [];
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) pts.push([(i + .1 + .8 * hash(i + 91, j + 7)), (j + .1 + .8 * hash(i + 13, j + 57)), hash(i + 5, j + 77)]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let a = 0, b = 0, w = .5, f = 4; for (let o = 0; o < 6; o++) { a += w * vnoise(x / S * f, y / S * f, f); b += w * vnoise(x / S * f + f * 40, y / S * f + f * 23, f); f *= 2; w *= .5; }
    const cx = x / S * C, cy = y / S * C, ix = Math.floor(cx), iy = Math.floor(cy); let d1 = 9, d2 = 9, id = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const qx = ix + i, qy = iy + j, p = pts[((qy + C) % C) * C + (qx + C) % C], dx = p[0] + (qx < 0 ? -C : qx >= C ? C : 0) - cx, dy = p[1] + (qy < 0 ? -C : qy >= C ? C : 0) - cy, q = Math.hypot(dx, dy); if (q < d1) { d2 = d1; d1 = q; id = p[2]; } else if (q < d2) d2 = q; }
    d.set([clamp((a - .5) * 1.7 + .5, 0, 1) * 255, clamp((b - .5) * 1.7 + .5, 0, 1) * 255, clamp((d2 - d1) * 1.6, 0, 1) * 255, id * 255], (y * S + x) * 4);
  }
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return noiseTex = t;
}
export function releaseNoise() { if (--noiseUsers <= 0) { noiseTex?.dispose(); noiseTex = null; noiseUsers = 0; } }

// ---------- GLSL ----------
export const GLSL_NOISE3 = `
float h31(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm3(vec3 p){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n3(p); p=p*2.03+vec3(7.1,3.3,5.7); a*=.5; } return s; }
float rid3(vec3 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ float r=1.-abs(n3(p)*2.-1.); s+=a*r*r; p=p*2.05+vec3(2.1,9.3,4.7); a*=.5; } return s; }
`;
export const GLSL = `
uniform float uTime; uniform sampler2D uN; uniform samplerCube uSky; uniform vec3 uSun,uSunC,uAmbT,uAmbB,uFogC,uC1,uC2; uniform vec4 uFog;
float h11(float p){ p=fract(p*.1031); p*=p+33.33; return fract(p*(p+p)); }
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 skyAt(vec3 d,float lod){ return textureLod(uSky,d,lod).rgb; }
vec3 applyFog(vec3 c, vec3 w){
  vec3 v=w-cameraPosition; float l=length(v); v/=max(l,.01);
  float k=1./uFog.z, a=exp(-clamp((cameraPosition.y-uFog.y)*k,-1.5,9.)), t=v.y*k*l;
  float I=a*l*(abs(t)<.002?1.:(1.-exp(-t))/t);
  c=mix(c,uFogC,(1.-exp(-I*uFog.w))*.96);
  float f=1.-exp(-pow(l*uFog.x,1.6));
  return mix(c,skyAt(normalize(vec3(v.x,max(v.y,0.)+.04,v.z)),3.),f);
}
vec3 lit(vec3 alb, vec3 n, float wrap){ float d=max(0.,(dot(n,uSun)+wrap)/(1.+wrap)); return alb*(mix(uAmbB,uAmbT,n.y*.5+.5)+uSunC*d); }
vec3 triN(vec3 p, vec3 n){ vec3 b=abs(n)+1e-3; b=b*b*b; b/=b.x+b.y+b.z; return texture2D(uN,p.zy).rgb*b.x+texture2D(uN,p.xz).rgb*b.y+texture2D(uN,p.xy).rgb*b.z; }
vec3 bump(vec3 n, vec3 wp, float h){ vec3 dx=dFdx(wp),dy=dFdy(wp); vec3 r1=cross(dy,n),r2=cross(n,dx); float dt=dot(dx,r1); vec3 g=sign(dt)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(dt)*n-g); }
`;
const OUT = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

export class Ctx {
  constructor(track, scene, Q, renderer, seed) {
    Object.assign(this, { track, scene, Q, renderer }); this.rng = rngOf(seed); this.low = Q.level === 'low'; this.D = Q.detail;
    this.group = new THREE.Group(); this.group.name = 'environment'; this.upd = []; this.disp = [];
    const c = track.bounds.getCenter(new THREE.Vector3()), z = track.bounds.getSize(new THREE.Vector3());
    this.c = c; this.minY = track.bounds.min.y; this.maxY = track.bounds.max.y; this.rad = Math.hypot(z.x, z.z) / 2;
    const st = 5, m = Math.floor(track.n / st); this.sm = new Float32Array(m * 3); for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) this.sm[i * 3 + k] = track.pos[i * st * 3 + k]; this.sn = m;
    this.U = { uTime: { value: 0 }, uN: { value: getNoise() }, uSky: { value: null }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uAmbT: { value: new THREE.Color() }, uAmbB: { value: new THREE.Color() }, uFogC: { value: new THREE.Color() }, uFog: { value: new THREE.Vector4(.0003, 0, 60, .001) }, uC1: { value: new THREE.Color(track.def.color) }, uC2: { value: new THREE.Color(track.def.color2) } };
  }
  R(a = 1, b) { return b === undefined ? this.rng() * a : a + (b - a) * this.rng(); }
  pick(a) { return a[Math.floor(this.rng() * a.length)]; }
  dist(x, z) { let b = 1e18; const s = this.sm; for (let i = 0; i < s.length; i += 3) { const d = (s[i] - x) ** 2 + (s[i + 2] - z) ** 2; if (d < b) b = d; } return Math.sqrt(b); }
  // highest terrain allowed at (x,z): 30 m under the ribbon, rising with distance (a natural canyon)
  cap(x, z, slope = .75, flat = 75, under = 30) { let c = 1e9; const s = this.sm; for (let i = 0; i < s.length; i += 3) { const d = Math.sqrt((s[i] - x) ** 2 + (s[i + 2] - z) ** 2), h = s[i + 1] - under + (d > flat ? (d - flat) * slope : 0); if (h < c) c = h; } return c; }
  // true when a column of radius r reaching height `top` keeps away from the ribbon and its branches
  clear(x, z, r, top = 1e9, m = 62) { const q = (r + m) ** 2, s = this.sm; for (let i = 0; i < s.length; i += 3) if (s[i + 1] - 32 < top && (s[i] - x) ** 2 + (s[i + 2] - z) ** 2 < q) return false; return true; }
  clear3(x, y, z, r) { const q = r * r, s = this.sm; for (let i = 0; i < s.length; i += 3) if ((s[i] - x) ** 2 + (s[i + 1] - y) ** 2 + (s[i + 2] - z) ** 2 < q) return false; return true; }
  // Material factory. vert may change `p` (local), `n`, `M`; frag must set `col` (and `alpha`).
  mat({ vert = '', head = '', frag, uniforms = {}, defines = {}, transparent = false, add = false, side = THREE.FrontSide, fog = true, post = '', world = '' }) {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...this.U, ...uniforms }, defines: { ...defines, ...(this.low ? { LQ: 1 } : {}) }, transparent: transparent || add, depthWrite: !(transparent || add), side, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `uniform float uTime; attribute float aK; attribute vec4 iA; varying vec3 vW,vN,vL,vS; varying vec2 vUv; flat varying vec4 vA; varying float vK;
        ${head.includes('//V') ? head : ''}
        void main(){ vec3 p=position,n=normal; mat4 M=modelMatrix; vA=vec4(0.); vK=aK; vUv=uv;
        #ifdef USE_INSTANCING
          M=modelMatrix*instanceMatrix; vA=iA;
        #endif
        vS=vec3(length(M[0].xyz),length(M[1].xyz),length(M[2].xyz));
        ${vert}
        vL=p; vec4 w=M*vec4(p,1.); ${world} vW=w.xyz; vN=normalize(mat3(M)*(n/(vS*vS))); gl_Position=projectionMatrix*viewMatrix*w; ${post} }`,
      fragmentShader: `${GLSL} varying vec3 vW,vN,vL,vS; varying vec2 vUv; flat varying vec4 vA; varying float vK; ${head}
        void main(){ vec3 col=vec3(0.); float alpha=1.; vec3 N=normalize(vN); ${side === THREE.DoubleSide ? 'if(!gl_FrontFacing) N=-N;' : ''} vec3 V=normalize(vW-cameraPosition); float dist=distance(vW,cameraPosition);
        ${frag}
        ${fog ? (add ? 'alpha*=exp(-pow(dist*uFog.x,1.6)); col*=alpha; alpha=1.;' : 'col=applyFog(col,vW);') : ''}
        gl_FragColor=vec4(max(col,0.),alpha); ${OUT} }`,
    });
    this.disp.push(m); return m;
  }
  // list: [{m:Matrix4, a:[4]}]
  inst(geo, mat, list, name = '') {
    if (!list.length) return null;
    const g = geo.clone(), a = new Float32Array(list.length * 4), im = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((o, i) => { im.setMatrixAt(i, o.m); a.set(o.a || [this.rng(), this.rng(), this.rng(), this.rng()], i * 4); });
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); im.name = name; im.matrixAutoUpdate = false; im.computeBoundingSphere(); this.group.add(im); this.disp.push(g, im); return im;
  }
  add(geo, mat, name = '') { if (!geo.attributes.aK) kind(geo, 0); const m = new THREE.Mesh(geo, mat); m.name = name; this.group.add(m); this.disp.push(geo); return m; }
  // warped grid: dense near the circuit, coarse at the horizon
  terrain({ R = 3800, n = 190, height, mat, slope = .75, flat = 75, under = 30 }) {
    n = Math.round(n * (this.low ? .5 : lerp(.7, 1, this.D))); const pos = new Float32Array((n + 1) ** 2 * 3), idx = [], w = u => R * (.4 * u + .6 * u * u * u);
    let q = 0; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const x = this.c.x + w(i / n * 2 - 1), z = this.c.z + w(j / n * 2 - 1), d = this.dist(x, z); let y = height(x, z, d);
      if (d < 1400) { const c = this.cap(x, z, slope, flat, under); if (y > c - 12) y = y > c + 12 ? c : c - ((c + 12 - y) ** 2) / 48; } pos[q++] = x; pos[q++] = y; pos[q++] = z;
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; (i + j) & 1 ? idx.push(a, c, b, b, c, d) : idx.push(a, c, d, a, d, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((n + 1) ** 2 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
    const at = (x, z) => { let y = height(x, z, this.dist(x, z)); return Math.min(y, this.cap(x, z, slope, flat, under)); };
    return { mesh: this.add(g, mat, 'terrain'), at };
  }
  plane(size, y, mat, seg = 1) { const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2); g.translate(this.c.x, y, this.c.z); return this.add(g, mat, 'plane'); }
  // Particles in a box that wraps around the camera; fully animated on the GPU.
  motes({ count, box = 140, size = .5, vel = [0, -4, 0], wob = 3, color, hdr = 1, flick = 0, add = true, stretch = 0 }) {
    count = Math.round(count * this.Q.particles); const g = new THREE.BufferGeometry(), a = new Float32Array(count * 3), b = new Float32Array(count * 2); for (let i = 0; i < a.length; i++) a[i] = this.rng(); for (let i = 0; i < b.length; i++) b[i] = this.rng();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('aR', new THREE.BufferAttribute(b, 2)); const pr = { value: 540 };
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uTime: this.U.uTime, uCol: { value: new THREE.Color(color).multiplyScalar(hdr) }, uVel: { value: new THREE.Vector3(...vel) }, uP: { value: new THREE.Vector4(box, size, wob, flick) }, uH: pr },
      vertexShader: `uniform float uTime,uH; uniform vec3 uVel; uniform vec4 uP; attribute vec2 aR; varying float vF;
        void main(){ vec3 q=position*uP.x+uVel*uTime*(.6+.8*aR.x)+uP.z*vec3(sin(uTime*.9+aR.x*40.),sin(uTime*.7+aR.y*37.)*.6,cos(uTime*.8+aR.y*51.)); q=mod(q-cameraPosition,uP.x)-uP.x*.5; float d=length(q); vec4 v=viewMatrix*vec4(q+cameraPosition,1.); gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(uH*uP.y*(.5+aR.y)/max(-v.z,.5),1.2,26.); vF=smoothstep(uP.x*.5,uP.x*.3,d)*smoothstep(2.,8.,d)*mix(1.,.5+.5*sin(uTime*(3.+9.*aR.x)+aR.y*60.),uP.w); }`,
      fragmentShader: `uniform vec3 uCol; varying float vF; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.0,d); a*=a*vF; gl_FragColor=vec4(uCol,a); ${OUT} }` });
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.name = 'motes'; p.renderOrder = 5; const v = new THREE.Vector2(); p.onBeforeRender = r => { r.getDrawingBufferSize(v); pr.value = v.y; }; this.group.add(p); this.disp.push(g, m); return p;
  }
  // Streams of light (vehicles / shuttles) moving along straight lanes, positions on the GPU.
  traffic({ lanes, per, len = 9, w = 1.6, hdr = 3, cols }) {
    const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), list = [], q = new THREE.Quaternion(), F = new THREE.Vector3(0, 0, 1), o = new THREE.Vector3();
    kind(g, 0); const dirs = [];
    for (const L of lanes) { const d = L.b.clone().sub(L.a), l = d.length(); d.normalize(); q.setFromUnitVectors(F, d); const k = Math.max(3, Math.round(l / 1000 * per)), c = this.pick(cols), sd = this.rng() * 100; for (let i = 0; i < k; i++) { o.set(L.a.x, L.a.y, L.a.z); list.push({ m: new THREE.Matrix4().compose(o, q, new THREE.Vector3(w * this.R(.7, 1.3), w * .5, len * this.R(.6, 1.6))), a: [l, L.speed || this.R(35, 70), this.rng() * l + sd, c] }); } }
    const m = this.mat({ frag: `vec3 A=vec3(.35,.9,1.),B=vec3(1.,.2,.75),C=vec3(1.,.62,.25); vec3 c=vA.w<.5?A:vA.w<1.5?B:C; float z=vL.z+.5; col=c*mix(.35,${hdr.toFixed(1)},z*z*z)+vec3(1.5)*smoothstep(.9,1.,z);`, world: 'vec3 D=normalize(M[2].xyz); w.xyz+=D*mod(iA.z+uTime*iA.y,iA.x);' });
    const im = this.inst(g, m, list, 'traffic'); g.dispose(); if (im) im.frustumCulled = false; return im;
  }
  lanes(n, yFn, half = 2200, r = 60) {
    const out = []; for (let t = 0; t < n * 14 && out.length < n; t++) { const ax = this.rng() < .5, y = yFn(), o = this.R(-half, half) * .8, a = new THREE.Vector3(this.c.x + (ax ? -half : o), y, this.c.z + (ax ? o : -half)), b = new THREE.Vector3(this.c.x + (ax ? half : o), y + this.R(-15, 15), this.c.z + (ax ? o : half)); if (this.rng() < .5) { const s = a.clone(); a.copy(b); b.copy(s); }
      let ok = true; for (let i = 0; i <= 110 && ok; i++) { const k = i / 110; ok = this.clear3(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k), r); } if (ok) out.push({ a, b }); } return out;
  }
  // soft volumetric light shafts
  beams(list, color, power = .5) {
    const g = new THREE.CylinderGeometry(1, .12, 1, 20, 1, true).toNonIndexed(); g.translate(0, .5, 0); kind(g, 0);
    const m = this.mat({ add: true, side: THREE.DoubleSide, uniforms: { uCol: { value: new THREE.Color(color) } }, head: 'uniform vec3 uCol;', frag: `float f=abs(dot(N,V)); alpha=pow(f,2.2)*pow(1.-vUv.y,1.6)*smoothstep(0.,.02,vUv.y)*${power.toFixed(2)}; col=mix(uCol,uC1,vA.x*.5)*(.75+.25*sin(uTime*.4+vA.y*6.3));` });
    const im = this.inst(g, m, list, 'beams'); g.dispose(); if (im) im.renderOrder = 3; return im;
  }
}

// ---------- geometry helpers ----------
export function kind(g, k) { g.setAttribute('aK', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); return g; }
export function merge(parts) { // [geometry, kind]
  const L = parts.map(([g, k]) => { const q = g.index ? g.toNonIndexed() : g; if (k !== undefined) kind(q, k); else if (!q.attributes.aK) kind(q, 0); for (const n of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'aK'].includes(n)) q.deleteAttribute(n); return q; });
  const r = mergeGeometries(L); L.forEach(g => g.dispose()); return r;
}
export const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
export const cyl = (r1, r2, h, n = 8, x = 0, y = 0, z = 0) => new THREE.CylinderGeometry(r1, r2, h, n).translate(x, y, z);
export const M4 = (x, y, z, sx = 1, sy = sx, sz = sx, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
