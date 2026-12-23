// Post-processing: HDR scene -> (GTAO) -> soft bloom -> one "grade" pass that does tone mapping, radial speed blur,
// chromatic aberration, shock distortion, hit flash, vignette and grain. Falls back to a direct render when it can't run.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

// UnrealBloomPass with a soft knee and highlight clamp. The result stays in its own target (never blended back into
// the MSAA buffer, which would force a second resolve) and is added by the grade pass.
class Bloom extends UnrealBloomPass {
  constructor(size, strength, radius, threshold) {
    super(size, strength, radius, threshold);
    this.bright = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, th: { value: threshold } }, depthTest: false, depthWrite: false, vertexShader: VS,
      fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform float th;
        void main(){ vec3 c=clamp(texture2D(t,vUv).rgb,0.,14.); if(!(c.r+c.g+c.b>=0.)) c=vec3(0.);
          float b=max(c.r,max(c.g,c.b)), k=th*.35, s=clamp(b-th+k,0.,2.*k); s=s*s/(4.*k+1e-4);
          gl_FragColor=vec4(c*max(s,b-th)/max(b,1e-4),1.); }`,
    });
  }
  get output() { return this.renderTargetsHorizontal[0].texture; }
  run(r, tex) {
    const q = this._fsQuad, H = this.renderTargetsHorizontal, V = this.renderTargetsVertical;
    this.bright.uniforms.t.value = tex; this.bright.uniforms.th.value = this.threshold; q.material = this.bright;
    r.setRenderTarget(this.renderTargetBright); q.render(r);
    let src = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = this.separableBlurMaterials[i]; q.material = m;
      m.uniforms.colorTexture.value = src.texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX; r.setRenderTarget(H[i]); q.render(r);
      m.uniforms.colorTexture.value = H[i].texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY; r.setRenderTarget(V[i]); q.render(r);
      src = V[i];
    }
    const c = this.compositeMaterial; q.material = c; c.uniforms.bloomStrength.value = this.strength; c.uniforms.bloomRadius.value = this.radius;
    r.setRenderTarget(H[0]); q.render(r);
  }
  dispose() { super.dispose(); this.bright.dispose(); }
}

const GRADE = `
varying vec2 vUv; uniform sampler2D tScene,tBloom; uniform vec2 uRes; uniform float uBloom,uSpeed,uNitro,uHit,uTime,uExp,uFlash; uniform vec4 uShock;
vec3 aces(vec3 c){ // Stephen Hill fit, same curve as three's ACESFilmicToneMapping
  const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777);
  const mat3 B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
  c=A*(c*uExp/.6); c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(B*c,0.,1.); }
vec3 srgb(vec3 c){ return mix(pow(c,vec3(.41666))*1.055-.055,c*12.92,vec3(lessThanEqual(c,vec3(.0031308)))); }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 S(vec2 u){ return min(texture2D(tScene,u).rgb,vec3(40.)); }
#ifdef FXAA
float L(vec3 c){ c=c/(1.+c); return dot(c,vec3(.299,.587,.114)); }
vec3 base(vec2 u){ vec2 p=1./uRes; vec3 m=S(u); float a=L(S(u+vec2(-p.x,-p.y))),b=L(S(u+vec2(p.x,-p.y))),c=L(S(u+vec2(-p.x,p.y))),d=L(S(u+p)),e=L(m);
  float lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d))); if(hi-lo<max(.03,hi*.12)) return m;
  vec2 g=vec2(-((a+b)-(c+d)),(a+c)-(b+d)); float r=max((a+b+c+d)*.03125,.0078); g=clamp(g/(min(abs(g.x),abs(g.y))+r),-6.,6.)*p;
  vec3 x=.5*(S(u+g*-.1667)+S(u+g*.1667)), y=x*.5+.25*(S(u-g*.5)+S(u+g*.5)); float l=L(y); return (l<lo||l>hi)?x:y; }
#else
#define base S
#endif
void main(){
  vec2 uv=vUv, asp=vec2(uRes.x/uRes.y,1.); float glow=0.;
  if(uShock.w>0.){ // expanding lens ring, uShock=(x,y,progress,strength)
    vec2 d=(uv-uShock.xy)*asp; float r=length(d), R=uShock.z*1.15, w=.05+.12*uShock.z, k=exp(-pow((r-R)/w,2.))*(1.-uShock.z)*uShock.w;
    uv-=normalize(d+1e-5)/asp*k*.045; glow=k; }
  // focus sits a little above the centre, where the road vanishes
  vec2 c=uv-vec2(.5,.54); float r=length(c*vec2(asp.x*.62,1.)), edge=smoothstep(.2,.78,r);
  float amt=edge*(uSpeed*.055+uNitro*.05), ca=(.0009+uSpeed*.0022+uNitro*.0028+uHit*.012+glow*.012)*smoothstep(.06,.75,r);
  vec3 col;
  #ifdef BLUR
  if(amt>.0025){
    float j=hash(gl_FragCoord.xy+fract(uTime)*61.); vec3 a=vec3(0.),w=vec3(0.);
    for(int i=0;i<BLUR;i++){ float t=(float(i)+j)/float(BLUR); vec3 k=vec3(.55+.9*t,1.,1.45-.9*t); // spectral weights: CA for free
      a+=S(uv-c*(amt*t+ca*(t-.5)*2.))*k; w+=k; }
    col=a/w;
  } else
  #endif
  { vec3 m=base(uv); 
    #ifdef CA
    if(ca>.0005) m=vec3(S(uv+c*ca).r,m.g,S(uv-c*ca).b);
    #endif
    col=m; }
  #ifdef BLOOM
  col+=texture2D(tBloom,uv-c*amt*.5).rgb*uBloom;
  #endif
  col*=1.+glow*.6;
  float l=dot(col,vec3(.2126,.7152,.0722)); col=mix(col,vec3(l)*vec3(1.25,.86,.8),uHit*.5); col+=vec3(.16,.012,.006)*uHit*uHit*smoothstep(.35,1.05,r);
  col+=uFlash;
  col*=1.-smoothstep(.35,1.15,r)*(.5+.16*uSpeed);
  col=srgb(aces(max(col,0.)));
  col+=(hash(gl_FragCoord.xy+fract(uTime*.37)*vec2(911.,357.))-.5)*(.022+.02*uHit); // grain, also dithers gradients
  gl_FragColor=vec4(col,1.);
}`;

class AO extends GTAOPass {} // visibility rules are patched per instance below

export class PostFX {
  constructor(renderer, Q) {
    this.r = renderer; this.w = 0; this.h = 0; this.pr = 1; this.quad = new FullScreenQuad(null);
    const s = renderer.getSize(new THREE.Vector2()); this._size = [s.x, s.y, renderer.getPixelRatio()];
    const x = renderer.extensions; this.supported = !!(renderer.capabilities.isWebGL2 !== false && (x.has('EXT_color_buffer_float') || x.has('EXT_color_buffer_half_float')));
    this.setQuality(Q);
  }
  get active() { return !!(this.rt && !this.failed); }
  setQuality(Q) {
    this._free(); this.Q = Q; if (!Q.post || !this.supported) return;
    const lv = Q.level, gl = this.r.getContext(), maxS = this.r.capabilities.maxSamples || 0;
    this.samples = Math.min(maxS, lv === 'ultra' ? 4 : lv === 'high' ? 2 : 0);
    const [w, h, pr] = this._size, W = Math.max(8, Math.round(w * pr)), H = Math.max(8, Math.round(h * pr));
    const mk = samples => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
    this.rt = mk(this.samples);
    // some mobile drivers advertise the extension but refuse the attachment
    const probe = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), old = this.r.getRenderTarget();
    this.r.setRenderTarget(probe); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.failed = true; this.r.setRenderTarget(old); probe.dispose();
    this.bscale = lv === 'medium' ? .7 : 1;
    if (Q.bloom) this.bloom = new Bloom(new THREE.Vector2(W * this.bscale, H * this.bscale), .42, .55, 1);
    const defines = {}; if (this.bloom) defines.BLOOM = 1; if (!this.samples) defines.FXAA = 1;
    if (lv !== 'low') defines.BLUR = lv === 'medium' ? 6 : 8; if (lv === 'high' || lv === 'ultra') defines.CA = 1;
    this.grade = new THREE.ShaderMaterial({ defines, vertexShader: VS, fragmentShader: GRADE, depthTest: false, depthWrite: false, toneMapped: false, uniforms: {
      tScene: { value: this.rt.texture }, tBloom: { value: this.bloom ? this.bloom.output : null }, uRes: { value: new THREE.Vector2(W, H) }, uBloom: { value: 1 }, uSpeed: { value: 0 }, uNitro: { value: 0 },
      uHit: { value: 0 }, uTime: { value: 0 }, uExp: { value: 1 }, uFlash: { value: 0 }, uShock: { value: new THREE.Vector4() } } });
  }
  _makeAO(scene, camera) {
    const W = this.rt.width, H = this.rt.height, ao = this.ao = new AO(scene, camera, W, H); this._aoScene = scene;
    this.rt2 = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    ao.updateGtaoMaterial({ radius: 2.2, distanceExponent: 1.4, thickness: 2, scale: 1.1, samples: 8, distanceFallOff: 1, screenSpaceRadius: false });
    ao.blendIntensity = .85; ao._skip = []; ao._n = 0;
    // anything transparent (fx, glass, neon beams, sky) must not write AO normals
    ao._overrideVisibility = () => {
      if (ao._n++ % 45 === 0) { ao._skip.length = 0; scene.traverse(o => { if (o.userData.noAO || o.isPoints || o.isLine || o.isSprite || (o.isMesh && (Array.isArray(o.material) ? o.material.every(m => m.transparent || !m.depthWrite) : (o.material.transparent || !o.material.depthWrite)))) ao._skip.push(o); }); }
      ao._vis = ao._vis || []; ao._vis.length = 0; for (const o of ao._skip) { ao._vis.push(o.visible); o.visible = false; }
    };
    ao._restoreVisibility = () => { for (let i = 0; i < ao._skip.length; i++) ao._skip[i].visible = ao._vis[i]; };
  }
  _direct(scene, camera) {
    const r = this.r, tm = r.toneMapping; if (tm === THREE.NoToneMapping) r.toneMapping = THREE.ACESFilmicToneMapping;
    r.setRenderTarget(null); r.render(scene, camera); r.toneMapping = tm;
  }
  render(scene, camera, p = {}) {
    if (!this.active) { this._direct(scene, camera); return; }
    const r = this.r, tm = r.toneMapping, ac = r.autoClear, u = this.grade.uniforms;
    r.toneMapping = THREE.NoToneMapping; r.autoClear = true;
    r.setRenderTarget(this.rt); r.render(scene, camera);
    let tex = this.rt.texture;
    if (this.Q.ao) {
      if (!this.ao || this._aoScene !== scene) { this.ao?.dispose(); this.rt2?.dispose(); this._makeAO(scene, camera); }
      this.ao.camera = camera; const sm = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
      this.ao.render(r, this.rt2, this.rt, p.dt || 0, false); r.shadowMap.autoUpdate = sm; tex = this.rt2.texture;
    }
    r.autoClear = false;
    if (this.bloom) this.bloom.run(r, tex);
    const n = v => Math.min(1, Math.max(0, +v || 0));
    u.tScene.value = tex; u.uSpeed.value = n(p.speed) ** 2; u.uNitro.value = n(p.nitro); u.uHit.value = n(p.hit); u.uTime.value = (p.time || 0) % 100; u.uExp.value = r.toneMappingExposure; u.uFlash.value = +p.flash || 0;
    const sh = p.shock; if (sh && sh.t >= 0 && sh.t < 1) u.uShock.value.set(sh.x, sh.y, sh.t, sh.k ?? 1); else u.uShock.value.w = 0;
    this.quad.material = this.grade; r.setRenderTarget(null); this.quad.render(r);
    r.toneMapping = tm; r.autoClear = ac;
  }
  resize(w, h, pr = this._size[2]) {
    this._size = [w, h, pr]; if (!this.rt) return;
    const W = Math.max(8, Math.round(w * pr)), H = Math.max(8, Math.round(h * pr));
    this.rt.setSize(W, H); this.rt2?.setSize(W, H); this.ao?.setSize(W, H); this.bloom?.setSize(W * this.bscale, H * this.bscale); this.grade.uniforms.uRes.value.set(W, H);
  }
  _free() { this.rt?.dispose(); this.rt2?.dispose(); this.ao?.dispose(); this.bloom?.dispose(); this.grade?.dispose(); this.rt = this.rt2 = this.ao = this.bloom = this.grade = this._aoScene = null; }
  dispose() { this._free(); this.quad.dispose(); }
}
