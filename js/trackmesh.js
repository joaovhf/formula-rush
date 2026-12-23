// Track visuals: road ribbon, hull, barriers, tunnels, gates, pads, rings, obstacles.
// All static geometry is merged into ~250 m chunks with three shared materials:
//   road (procedural PBR)  |  struct (panelled metal, per-vertex glow)  |  fx (additive holograms / energy)
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lin = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const O = [0, 0, 0];

const THEMES = {
  neon: { id: 0, metal: '#2a303d', dark: '#10131a', trim: '#5c6880', rough: .36, warn: '#ffb000', pad: '#ffb01f' },
  ice: { id: 1, metal: '#8aa7b8', dark: '#2b3f4e', trim: '#dcefff', rough: .3, warn: '#ff5a3c', pad: '#ff9a2e' },
  volcano: { id: 2, metal: '#3a2f2c', dark: '#171210', trim: '#7a5a48', rough: .5, warn: '#ffd23c', pad: '#19c8ff' },
  alien: { id: 3, metal: '#24383a', dark: '#0f1a1e', trim: '#6b8f7a', rough: .3, warn: '#ffcf3a', pad: '#ffd23c' },
  orbital: { id: 4, metal: '#cfcabd', dark: '#33353c', trim: '#c9973a', rough: .38, warn: '#ff4b2b', pad: '#1fe0ff' },
};
const FX = { FLAT: 0, GLASS: 1, BOOST: 2, ARROW: 3, HAZARD: 4, HOLO: 5, SOFT: 6, PLASMA: 7, BLINK: 8 };

/* ---------- geometry accumulator ---------- */
class Geo {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.g = []; this.i = []; this.k = 0; }
  v(x, y, z, nx, ny, nz, u, v, c, g) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.c.push(c[0], c[1], c[2]); this.g.push(g[0], g[1], g[2]); return this.k++; }
  build() {
    const b = new THREE.BufferGeometry(), f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    b.setAttribute('position', f(this.p, 3)); b.setAttribute('normal', f(this.n, 3)); b.setAttribute('uv', f(this.u, 2));
    b.setAttribute('color', f(this.c, 3)); b.setAttribute('aGlow', f(this.g, 3));
    b.setIndex(new THREE.BufferAttribute(this.k > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1)); b.computeBoundingSphere(); return b;
  }
}
const _a = V(), _b = V(), _c = V(), _d = V(), _e1 = V(), _e2 = V(), _n = V(), _h = V();
const at = (f, x, y, z, o) => o.copy(f.p).addScaledVector(f.R, x).addScaledVector(f.N, y).addScaledVector(f.T, z);
// quad in the local axes (x right, y up, z forward) of frame f; `h` is the outward hint
function quad(G, f, a, b, c, d, h, col, glow = O, uv = null) {
  at(f, ...a, _a); at(f, ...b, _b); at(f, ...c, _c); at(f, ...d, _d);
  _n.crossVectors(_e1.subVectors(_b, _a), _e2.subVectors(_d, _a)); if (_n.lengthSq() < 1e-9) _n.crossVectors(_e1.subVectors(_c, _b), _e2.subVectors(_d, _b)); _n.normalize();
  _h.set(0, 0, 0).addScaledVector(f.R, h[0]).addScaledVector(f.N, h[1]).addScaledVector(f.T, h[2]);
  const flip = _n.dot(_h) < 0; if (flip) _n.negate();
  if (!uv) { const w = _e1.subVectors(_b, _a).length(), l = _e2.subVectors(_d, _a).length(); uv = [0, 0, w, 0, w, l, 0, l]; }
  const i = G.v(_a.x, _a.y, _a.z, _n.x, _n.y, _n.z, uv[0], uv[1], col, glow); G.v(_b.x, _b.y, _b.z, _n.x, _n.y, _n.z, uv[2], uv[3], col, glow);
  G.v(_c.x, _c.y, _c.z, _n.x, _n.y, _n.z, uv[4], uv[5], col, glow); G.v(_d.x, _d.y, _d.z, _n.x, _n.y, _n.z, uv[6], uv[7], col, glow);
  if (flip) G.i.push(i, i + 2, i + 1, i, i + 3, i + 2); else G.i.push(i, i + 1, i + 2, i, i + 2, i + 3);
}
const U01 = [0, 0, 1, 0, 1, 1, 0, 1], U11 = [-1, -1, 1, -1, 1, 1, -1, 1];
// tapered beam between two local points; section is (w across `up` x dir, h along up)
function beam(G, f, p, q, w, h, col, glow = O, w2 = w, h2 = h, up = null, ends = true) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d) || 1; d[0] /= L; d[1] /= L; d[2] /= L;
  up = up || (Math.abs(d[2]) > .9 ? [0, 1, 0] : [0, 0, 1]);
  const r = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]], rl = Math.hypot(...r); r[0] /= rl; r[1] /= rl; r[2] /= rl;
  const t = [r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]];
  const c = (o, a, b, ww, hh) => [o[0] + r[0] * a * ww / 2 + t[0] * b * hh / 2, o[1] + r[1] * a * ww / 2 + t[1] * b * hh / 2, o[2] + r[2] * a * ww / 2 + t[2] * b * hh / 2];
  const P = [c(p, -1, -1, w, h), c(p, 1, -1, w, h), c(p, 1, 1, w, h), c(p, -1, 1, w, h)], Q = [c(q, -1, -1, w2, h2), c(q, 1, -1, w2, h2), c(q, 1, 1, w2, h2), c(q, -1, 1, w2, h2)];
  const neg = a => [-a[0], -a[1], -a[2]];
  quad(G, f, P[0], P[1], Q[1], Q[0], neg(t), col, glow); quad(G, f, P[1], P[2], Q[2], Q[1], r, col, glow);
  quad(G, f, P[2], P[3], Q[3], Q[2], t, col, glow); quad(G, f, P[3], P[0], Q[0], Q[3], neg(r), col, glow);
  if (ends) { quad(G, f, P[0], P[1], P[2], P[3], neg(d), col, glow); quad(G, f, Q[0], Q[1], Q[2], Q[3], d, col, glow); }
}
const box = (G, f, x, y, z, sx, sy, sz, col, glow) => beam(G, f, [x, y, z - sz / 2], [x, y, z + sz / 2], sx, sy, col, glow);
const fxq = (G, f, a, b, c, d, kind, col, p1 = 0, p2 = 0, uv = U01) => quad(G, f, a, b, c, d, [0, 0, -1], col, [kind, p1, p2], uv);

/* ---------- shaders ---------- */
const NOISE = /* glsl */`
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
// anti-aliased periodic line of width w (in periods), fades to its mean at distance
float gl(float v,float w){ float fw=fwidth(v)+1e-5, d=abs(fract(v-.5)-.5), dw=clamp(w,fw,.5); float a=smoothstep(dw+fw,dw-fw,d)*clamp(w/dw,0.,1.); return mix(a,w*2.,clamp(fw*2.-1.,0.,1.)); }
float bf(float v,float a,float b,float f){ float w=max(b-a,1e-4); return smoothstep(a-f,a+f*.3,v)*smoothstep(b+f,b-f*.3,v)*clamp(w/f*1.5,0.,1.); }
// single band a..b
float bd(float v,float a,float b){ float f=fwidth(v)+1e-5, w=max(b-a,1e-4); return smoothstep(a-f,a+f*.3,v)*smoothstep(b+f,b-f*.3,v)*clamp(w/f*1.5,0.,1.); }
`;
const ROAD_FRAG = /* glsl */`
varying vec4 vRd; varying vec4 vRx; varying vec3 vWp; varying vec3 vWr; varying vec3 vWn;
uniform float uTime,uLen; uniform vec3 uC1,uC2,uWarn; 
${NOISE}
vec2 voro(vec2 p){ vec2 n=floor(p),f=fract(p); float a=8.,b=8.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),o=h22(n+g); vec2 r=g+o*.8+.1-f; float d=dot(r,r); if(d<a){b=a;a=d;} else if(d<b) b=d; } return vec2(sqrt(b)-sqrt(a),a); }
`;
const ROAD_MAIN = /* glsl */`
  float rx=vRd.x, s=vRd.y, dL=vRd.z, dR=vRd.w, hwT=(dL+dR)*.5, fs=fwidth(s), fx_=fwidth(rx);
  float ss=s>uLen*.5?s-uLen:s; vec2 P=vec2(rx,s);
  float far1=1.-smoothstep(.12,.7,max(fs*.35,fx_)), far2=1.-smoothstep(.8,4.,fs);
  float cxl=(dL-dR)*.5, ax=abs(cxl);
  float streak=vn(P*vec2(.55,.035)), blot=vn(P*vec2(.16,.05)+7.), fine=mix(.5,vn(P*vec2(3.1,1.7)),far1);
  float rgh=.4, mtl=.2; vec3 alb=vec3(.02), emi=vec3(0.); vec2 tilt=vec2(0.);
  vec2 plate=vec2(floor(rx/3.5+.5),floor(s/7.+.5*mod(floor(rx/3.5+.5),2.))); float ph=h21(plate);
  float seam=max(gl(rx/3.5+.5,.009),gl(s/7.+.5*mod(plate.x,2.),.0055));
  vec2 sk=vec2(1.); 
#if THEME==0
  float wet=smoothstep(.32,.72,blot*.65+streak*.45);
  alb=mix(vec3(.021,.023,.031),vec3(.009,.010,.015),wet)*(.82+.36*ph)*(.8+.4*fine);
  vec2 hp=P*1.15; vec2 hr=vec2(1.,1.732), ha=mod(hp,hr)-hr*.5, hb=mod(hp-hr*.5,hr)-hr*.5; vec2 hg=dot(ha,ha)<dot(hb,hb)?ha:hb; hg=abs(hg);
  float hx=max(dot(hg,vec2(.5,.866)),hg.x); alb*=1.-.45*smoothstep(.42,.48,hx)*far1*(1.-wet*.6);
  rgh=mix(.48,.15,wet)+fine*.06; mtl=.25; tilt=(vec2(ph,h21(plate+9.))-.5)*.018;
  alb*=1.-seam*.75;
#elif THEME==1
  float frost=smoothstep(.45,.85,vn(P*.22)*.6+vn(P*vec2(.9,.4)+3.)*.4+smoothstep(4.,0.,min(dL,dR))*.35);
  vec2 v1=voro(P*vec2(.16,.075)+vn(P*.3)*.35); 
  float ck=(1.-smoothstep(.0,.03+fs*.05,v1.x))*far2;
  float dp=vn(P*.11+20.);
  alb=mix(vec3(.008,.035,.060),vec3(.022,.085,.125),dp); alb=mix(alb,vec3(.26,.37,.44),frost*.5); alb=mix(alb,vec3(.4,.6,.7),ck*.4);
  emi+=vec3(.004,.035,.06)*(1.-frost)*(.3+dp*.8)+vec3(.10,.42,.55)*ck*.16;
  rgh=mix(.13,.6,frost)+fine*.05; mtl=.05; tilt=(h22(floor(P*.3))-.5)*.012; alb*=1.-seam*.35;
#elif THEME==2
  vec2 v1=voro(P*vec2(.27,.17)); float w0=.5+.5*sin(uTime*1.3+vn(P*.05)*12.);
  float hot=smoothstep(.42,.8,vn(P*vec2(.07,.022)+3.)+smoothstep(5.,0.,min(dL,dR))*.16);
  float ck=(1.-smoothstep(.01,.075+fs*.05,v1.x))*far2, halo=(1.-smoothstep(0.,.4,v1.x))*far2;
  alb=vec3(.034,.029,.028)*(.75+.5*blot)*(.8+.4*fine)*(1.-.35*smoothstep(.15,.6,v1.y)); alb*=1.-ck*.8;
  emi+=vec3(1.7,.32,.03)*ck*hot*(.45+.55*w0)+vec3(.35,.05,.006)*halo*hot;
  rgh=.42+.10*fine-.2*smoothstep(.5,.8,streak); mtl=.15; tilt=(h22(floor(P*vec2(.27,.17)))-.5)*.03; 
#elif THEME==3
  float w1=vn(P*vec2(.16,.07)), w2=vn(P*vec2(.34,.15)+w1*3.); float bands=abs(sin((w2*2.4+w1*2.)*6.283));
  float vein=(1.-smoothstep(.0,.16+fs*.1,bands))*far2; float vd=dot(normalize(cameraPosition-vWp),vWn);
  vec3 iri=.5+.5*cos(6.283*(vec3(0.,.33,.6)+w2*.8+vd*1.6)); 
  alb=mix(vec3(.018,.028,.034),iri*vec3(.05,.12,.11),.65)*(.75+.5*fine); emi+=mix(uC1,uC2,w1)*vein*.13*(.6+.4*sin(uTime*1.5+s*.05)); 
  rgh=.16+.28*w2; mtl=.55; tilt=(vec2(w2,w1)-.5)*.05; alb*=1.-seam*.25;
#else
  float lane=bd(ax,-1.,hwT*.56); float gold=bd(ax,hwT*.56,hwT*.56+.35);
  alb=mix(vec3(.25,.248,.24)*(.84+.2*ph),vec3(.028,.031,.040)*(.8+.4*ph),lane); alb*=1.-seam*mix(.55,.8,lane); alb*=.94+.12*fine;
  float riv=max(gl(rx/3.5+.45,.012),gl(rx/3.5+.55,.012))*gl(s/.7,.12)*far1; alb*=1.-riv*.4;
  rgh=mix(.34,.17,lane)+streak*.14; mtl=mix(.15,.35,lane); alb=mix(alb,vec3(.75,.50,.16),gold); mtl=mix(mtl,.95,gold); tilt=(vec2(ph,h21(plate+9.))-.5)*.014;
#endif
  // painted marks: lane dashes, side ticks (speed cue)
  float lm=max(bd(abs(ax-hwT*.36),-1.,.09),0.)*smoothstep(.0,.02+fs/14.,fract(s/14.)-.0)*smoothstep(.45+fs/14.,.45,fract(s/14.)); 
  lm=mix(lm,bd(abs(ax-hwT*.36),-1.,.09)*.45,smoothstep(3.,8.,fs));
  float eMin=min(dL,dR), tick=bd(eMin,1.55,2.7)*mix(step(fract(s/10.),.06),.06,smoothstep(.8,4.,fs));
  vec3 paint=vec3(.75,.8,.85); alb=mix(alb,paint,clamp(lm*.75+tick*.9,0.,1.)); rgh=mix(rgh,.5,lm); emi+=paint*(lm*.10+tick*.35);
  // forward-flowing chevron pulses
  float cv=s+ax*.75, wave=fract((cv-uTime*70.)/90.), ch=gl(cv/6.,.075)*bd(ax,-1.,2.1); float pulse=pow(1.-wave,1.)*step(.55,1.-wave)*0.+exp(-pow((wave-.5)*7.,2.));
  emi+=mix(uC1,vec3(1.),.35)*ch*(.09+pulse*1.15)*mix(1.,.6,smoothstep(1.,5.,fs));
  // chequered line and grid boxes
  float inS=bd(ss,-3.2,3.2); vec2 cq=floor(vec2(rx,ss)/1.6+100.); alb=mix(alb,mix(vec3(.015),vec3(.85),mod(cq.x+cq.y,2.)),inS); rgh=mix(rgh,.4,inS); emi+=inS*mod(cq.x+cq.y,2.)*.22;
  float gz=fract((-ss-6.5)/11.)*11.-5.5, inG=step(ss,-6.5)*step(-94.5,ss)*step(cxl*(1.-2.*mod(floor((-ss-6.5)/11.),2.)),0.); float gx=abs(ax-hwT*.42);
  float bx=max(bd(gx,2.45,2.68)*bf(gz,-4.3,1.,fs+1e-4),bf(gz,-4.45,-4.15,fs+1e-4)*step(gx,2.68)); emi+=inG*bx*vec3(.9,.95,1.)*.8; alb=mix(alb,vec3(.8),inG*bx);
  // edge neon, painted straight on the surface, plus its spill
  vec3 cL=uC1,cR=uC2; float eL=bd(dL,.18,.62)+bd(dL,.95,1.08)*.5, eR=bd(dR,.18,.62)+bd(dR,.95,1.08)*.5;
  vec3 edge=(mix(cL,vec3(1.),.05)*eL*vRx.x+mix(cR,vec3(1.),.05)*eR*vRx.y)*2.7;
  float flow=.75+.25*smoothstep(.6,1.,fract((s-uTime*90.)/60.)); edge*=flow; 
  vec3 spill=cL*vRx.x*(exp(-max(dL,0.)*.62)*.42+.055*exp(-max(dL,0.)*.16))+cR*vRx.y*(exp(-max(dR,0.)*.62)*.42+.055*exp(-max(dR,0.)*.16));
  emi+=spill*(.35+min(alb.g*3.,1.4)*.6+.12*fine)*(1.-seam*.5)+edge;
  // virtual reflections of barrier neon and overhead tunnel rings
  vec3 vd3=normalize(vWp-cameraPosition), nn=normalize(vWn), rr=normalize(vWr), nt=normalize(nn+rr*tilt.x*2.); vec3 rf=reflect(vd3,nt);
  float rX=dot(rf,rr), rY=max(dot(rf,nn),.004), fr=.05+.95*pow(1.-clamp(dot(-vd3,nn),0.,1.),4.); fr*=(1.-rgh)*(1.-rgh);
  float tL=dL/max(-rX,.02), tR=dR/max(rX,.02), hL=tL*rY, hR=tR*rY, bl=.2+rgh*.9;
  vec3 refl=cL*vRx.x*exp(-pow((hL-.75)/(bl*(1.+tL*.05)),2.))*step(rX,-.02)+cR*vRx.y*exp(-pow((hR-.75)/(bl*(1.+tR*.05)),2.))*step(.02,rX);
  refl*=3.6;
  if(vRx.z>.001){ vec3 ff=cross(nn,rr); float tt=9.5/rY, rs=vRx.w+dot(rf,ff)*tt*.98; float q=abs(fract(rs/12.+.5)-.5)*12.; float bw=.5+rgh*3.; refl+=vRx.z*mix(uC1,vec3(1.),.45)*exp(-q*q/(bw*bw))*2.2*smoothstep(80.,25.,tt*.2);
    float ql=abs(fract(vRx.w/12.+.5)-.5)*12.; float lb=exp(-ql*ql/7.); emi+=vRx.z*mix(uC1,vec3(1.),.4)*(lb*.17*mix(1.,.5,smoothstep(3.,12.,fs))+.02)*(.4+alb.g*6.); }
  emi+=refl*fr*(.75+.5*streak);
  diffuseColor.rgb=alb;
`;
const FXV = /* glsl */`
attribute vec3 aGlow; attribute vec3 color; varying vec3 vG; varying vec3 vC; varying vec2 vU; 
#include <fog_pars_vertex>
void main(){ vG=aGlow; vC=color; vU=uv; vec4 mvPosition=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mvPosition;
#include <fog_vertex>
}`;
const FXF = /* glsl */`
uniform float uTime; varying vec3 vG; varying vec3 vC; varying vec2 vU;
#include <fog_pars_fragment>
${NOISE}
void main(){ float k=floor(vG.x+.5), a=0.; vec2 u=vU; vec3 c=vC; float fw=fwidth(u.y);
  if(k<.5) a=1.;
  else if(k<1.5){ c*=.8; float p=exp(-pow((fract((u.y-uTime*95.)/110.)-.5)*9.,2.)); a=pow(1.-u.x,2.5)*.5+smoothstep(.86,.97,u.x)*.9+.07; a+=p*(.35+.5*(1.-u.x)); a*=.85+.15*gl(u.y/2.,.06); }
  else if(k<2.5){ float ax=abs(u.x), v=u.y; float ch=fract((v+ax*vG.y*.55-uTime*16.)/3.5); float f=fw/3.5; float e=smoothstep(.0,.05+f,ch)*smoothstep(.55+f,.45,ch); e=mix(e,.5,clamp(f*1.5-.5,0.,1.));
    float env=smoothstep(1.,.93,ax)*smoothstep(0.,.6,v)*smoothstep(vG.z,vG.z-.6,v); float fr=max(bd(ax,.93,1.),max(bd(v,0.,.3),bd(v,vG.z-.3,vG.z)))*step(ax,1.); a=e*env*(.55+.45*v/vG.z)+fr*.9+.10*env; c=mix(c,vec3(1.)*max(c.r,max(c.g,c.b)),e*env*.12); }
  else if(k<3.5){ float n=vG.z, y=abs(u.y-.5), v=u.x*n+y*1.1-.25; float id=floor(v), f=fwidth(v); float q=fract(v); float b=smoothstep(.12,.12+f,q)*smoothstep(.66+f,.66,q)*step(0.,id)*step(id,n-.5)*step(y,.46);
    float w=fract(uTime*1.6-(id/n+vG.y)*.5); a=b*(.28+1.5*pow(1.-w,3.))+.05*step(y,.5); }
  else if(k<4.5){ float v=(u.x+u.y)*.5-uTime*vG.y; float f=fwidth(v); float q=abs(fract(v)-.5); a=mix(smoothstep(.25-f,.25+f,q),.5,clamp(f*2.-1.,0.,1.))*(.7+.3*sin(uTime*7.)); a*=vG.z; }
  else if(k<5.5){ a=(.10+.09*gl(u.y*24.,.25))*(.4+.6*u.y)+bd(u.y,.97,1.)+bd(u.y,0.,.03); float sc=fract(uTime*.35); a+=.5*exp(-pow((u.y-sc)*14.,2.)); a*=vG.y; }
  else if(k<6.5){ float d=clamp(1.-length(u),0.,1.); a=d*d*mix(1.,.55+.45*sin(uTime*vG.y),step(.01,vG.y)); }
  else if(k<7.5){ float n=vn(vec2(u.x*5.,u.y*3.-uTime*3.))*.6+vn(vec2(u.x*13.+uTime*2.,u.y*9.))*.4; float l=pow(1.-abs(n-.5)*2.,7.); a=.16+l*1.6+pow(abs(u.y*2.-1.),6.)*.7+gl(u.y*8.,.05)*.25; }
  else a=.12+.88*smoothstep(.0,.15,sin(uTime*vG.z-vG.y*6.283));
  c*=a;
#ifdef USE_FOG
  #ifdef FOG_EXP2
  float ff=1.-exp(-fogDensity*fogDensity*vFogDepth*vFogDepth);
  #else
  float ff=smoothstep(fogNear,fogFar,vFogDepth);
  #endif
  c*=1.-ff;
#endif
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function makeMaterials(track, Q, th, U) {
  const low = Q.level === 'low';
  const road = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .4, metalness: .2 });
  road.defines.THEME = th.id;
  road.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aRd,aRx; attribute vec3 aR; varying vec4 vRd,vRx; varying vec3 vWp,vWr,vWn;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRd=aRd; vRx=aRx; vWp=(modelMatrix*vec4(position,1.)).xyz; vWr=aR; vWn=normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + ROAD_FRAG)
      .replace('#include <color_fragment>', ROAD_MAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(rgh+fs*.02,.05,1.);')
      .replace('#include <metalnessmap_fragment>', low ? 'float metalnessFactor=mtl*.3;' : 'float metalnessFactor=mtl;')
      .replace('#include <normal_fragment_maps>', '{ vec3 vr=normalize((viewMatrix*vec4(vWr,0.)).xyz); vec3 vf=cross(normal,vr); normal=normalize(normal+(vr*tilt.x+vf*tilt.y)*far2); }')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=emi;');
  };
  road.customProgramCacheKey = () => 'fr-road' + th.id + low;
  const struct = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: th.rough, metalness: low ? .15 : .62 });
  struct.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aGlow; varying vec3 vGl; varying vec2 vPu;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGl=aGlow; vPu=uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGl; varying vec2 vPu;\n' + NOISE)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float gm=max(vGl.r,max(vGl.g,vGl.b)), solid=1.-smoothstep(.6,1.2,gm); vec2 pc=vec2(vPu.x/1.7,vPu.y/4.); float pid=h21(floor(pc+.5)); float pf=1.-smoothstep(.2,1.2,max(fwidth(pc.x),fwidth(pc.y)));
        float ps=max(gl(pc.x+.5,.014),gl(pc.y+.5,.008))*solid; diffuseColor.rgb*=(1.-ps*.7)*(1.+(pid-.5)*.24*pf*solid);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(roughness+(pid-.5)*.16*pf,.08,1.);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vGl*(1.-ps*.6*step(gm,1.));');
  };
  struct.customProgramCacheKey = () => 'fr-struct';
  const fxu = THREE.UniformsUtils.clone(THREE.UniformsLib.fog); fxu.uTime = U.uTime;
  const fx = new THREE.ShaderMaterial({ uniforms: fxu, vertexShader: FXV, fragmentShader: FXF, fog: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  return { road, struct, fx };
}

/* ---------- main builder ---------- */
export function buildTrackMesh(track, Q = { level: 'high', detail: 1 }) {
  const def = track.def, th = THEMES[def.theme] || THEMES.neon, L = track.length, low = Q.level === 'low', det = Q.detail ?? 1;
  // neon version of the map colours: more saturated, luminance-limited so tone mapping keeps the hue
  const neon = hex => { const c = lin(hex).map(v => v ** 1.4), y = .21 * c[0] + .72 * c[1] + .07 * c[2]; return mul(c, Math.min(1.15, .5 / y)); };
  const C1 = neon(def.color), C2 = neon(def.color2), W = lin(th.warn), RED = [1, .06, .03], WHT = [.8, .92, 1];
  const M = lin(th.metal), D = lin(th.dark), TR = lin(th.trim);
  const U = { uTime: { value: 0 }, uLen: { value: L }, uC1: { value: new THREE.Color(...C1) }, uC2: { value: new THREE.Color(...C2) }, uWarn: { value: new THREE.Color(...W) } };
  const mats = makeMaterials(track, Q, th, U), group = new THREE.Group(); group.name = 'track';
  const disposables = [mats.road, mats.struct, mats.fx];
  const nCh = Math.max(8, Math.round(L / (low ? 330 : 250))), chL = L / nCh;
  const chunks = Array.from({ length: nCh }, (_, i) => ({ s0: i * chL, s1: (i + 1) * chL, S: new Geo(), F: new Geo(), R: { p: [], n: [], r: [], d: [], x: [], i: [], k: 0 } }));
  const chunk = s => chunks[Math.min(nCh - 1, Math.floor(track.wrap(s) / chL))];
  const F = s => track.frame(s);

  /* branch topology: g(s) = free space between main edge and branch inner edge */
  const brs = track.branches.map(br => {
    const g = s => { const b = track.branchAt(br, s); return b ? b.x * br.side - b.w / 2 - track.widthAt(s) / 2 : -1; };
    const mid = (br.s0 + br.s1) / 2, find = (a, b, v) => { for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if ((g(m) < v) === (g(a) < v)) a = m; else b = m; } return (a + b) / 2; };
    return { br, g, a: find(br.s0 + .1, mid, 1), b: find(br.s1 - .1, mid, 1), a2: find(br.s0 + .1, mid, 2.4), b2: find(br.s1 - .1, mid, 2.4) };
  });
  const inBr = (B, s) => track.inRange(s, B.br.s0, B.br.s1);
  const merged = (B, s) => inBr(B, s) && !track.inRange(s, B.a, B.b); // no wall between the lanes
  const outer = (s, m) => { let o = track.widthAt(s) / 2; for (const B of brs) if (B.br.side === m && inBr(B, s)) { const b = track.branchAt(B.br, s); o = Math.max(o, b.x * m + b.w / 2); } return o; };

  /* sampling: breakpoints split runs so topology changes land on vertices */
  const bps = [];
  for (const c of chunks) bps.push(c.s0);
  for (const g of track.gaps) bps.push(g.s0, g.s1);
  for (const t of track.tunnels) bps.push(t.s0, t.s1);
  for (const B of brs) bps.push(B.br.s0, B.br.s1, B.a, B.b, B.a2, B.b2);
  const cuts = [...new Set(bps.map(s => track.wrap(s)))].sort((a, b) => a - b).filter((s, i, a) => !i || s - a[i - 1] > .01); cuts.push(L);
  const runs = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1], ss = [a]; let s = a;
    for (;;) { const k = Math.max(Math.abs(track._f(track.kN, s + 2)), Math.abs(track._f(track.kR, s + 2))); const tw = 1 - track._v(track.N, s, _a).dot(track._v(track.N, s + 6, _b)); const st = (k > 1 / 100 || tw > .006 ? 2.6 : k > 1 / 400 ? 4 : 6) * (low ? 1.6 : 1); if (s + st * 1.4 >= b) break; ss.push(s += st); }
    ss.push(b); runs.push({ ss, a, b, m: (a + b) / 2, c: chunk((a + b) / 2), fr: ss.map(q => track.frame(q)), gap: track.inGap((a + b) / 2) });
    // keep s continuous at the lap end
  }
  /* sweep a list of coloured profile segments along a run. seg=[x0,y0,x1,y1,col,glow0,glow1] in half-space m */
  const sweep = (run, m, off, fn) => {
    const G = run.c.S; let prev = null;
    run.ss.forEach((s, k) => {
      const f = run.fr[k], P = fn(s, k), o = off ? off(s, k) : null, cx = o ? o.x : 0, cy = o ? o.y : 0, base = G.k; let uu = 0;
      for (const q of P) {
        const dx = q[2] - q[0], dy = q[3] - q[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * m, ny = dx / l; at(f, 0, 0, 0, _c);
        _n.set(0, 0, 0).addScaledVector(f.R, nx).addScaledVector(f.N, ny);
        at(f, cx + q[0] * m, cy + q[1], 0, _a); G.v(_a.x, _a.y, _a.z, _n.x, _n.y, _n.z, uu, s, q[4], q[5] || O); uu += l;
        at(f, cx + q[2] * m, cy + q[3], 0, _b); G.v(_b.x, _b.y, _b.z, _n.x, _n.y, _n.z, uu, s, q[4], q[6] || q[5] || O);
      }
      if (prev !== null) for (let j = 0; j < P.length; j++) { const a = prev + j * 2, b = a + 1, c = base + j * 2, d = c + 1; if (m > 0) G.i.push(a, b, c, b, d, c); else G.i.push(a, c, b, b, c, d); }
      prev = base;
    });
  };
  const sweepFx = (run, m, off, fn, kind, col) => {
    const G = run.c.F; let prev = null;
    run.ss.forEach((s, k) => { const f = run.fr[k], q = fn(s), o = off ? off(s, k) : null, cx = o ? o.x : 0, cy = o ? o.y : 0, b = G.k; at(f, cx + q[0] * m, cy + q[1], 0, _a); at(f, cx + q[2] * m, cy + q[3], 0, _b); G.v(_a.x, _a.y, _a.z, 0, 1, 0, 0, s, col, [kind, 0, 0]); G.v(_b.x, _b.y, _b.z, 0, 1, 0, 1, s, col, [kind, 0, 0]); if (prev !== null) G.i.push(prev, prev + 1, b, prev + 1, b + 1, b); prev = b; });
  };
  const wallSegs = (H, t, col) => { // barrier: metal foot, neon tube, cap, outside
    const n = mul(col, 2.6), sp = mul(col, .30), sp2 = mul(col, .10), k = t / 1.2;
    return [[H, 0, H + .16 * k, .52, M, sp2, sp], [H + .16 * k, .52, H + .16 * k, .80, M, n], [H + .16 * k, .80, H + .42 * k, 1.02, TR, sp, sp2], [H + .42 * k, 1.02, H + .92 * k, 1.02, D, O], [H + .92 * k, 1.02, H + t, .6, M, O], [H + t, .6, H + t, -.5, D, O]];
  };
  const hullSegs = (H, t, col) => { const e = H + t, i = H * .52; return [[e, -.5, e - .5, -1.0, D, O], [e - .5, -1.0, e - .72, -1.08, M, mul(col, 2.2)], [e - .72, -1.08, i, -1.75, D, O], [i, -1.75, 0, -1.75, M, O]]; };
  const NONE = [[0, 0, 0, 0, D, O]];

  /* road surface */
  const roadStrip = (run, xs, off, dist, eI, y) => {
    const G = run.c.R; let prev = null; const m = run.m;
    let tn = null, bd = 1e9; for (const t of track.tunnels) { const d = Math.min(Math.abs(track.delta(m, t.s0)), Math.abs(track.delta(m, t.s1))); if (track.inRange(m, t.s0, t.s1) || d < bd) { tn = t; bd = track.inRange(m, t.s0, t.s1) ? -1 : d; } }
    run.ss.forEach((s, k) => {
      const f = run.fr[k], X = xs(s), base = G.k, e = eI(s); const u = tn ? track.delta(s, tn.s0) : 0, tI = tn ? smooth(u / 6) * smooth((tn.s1 - tn.s0 - u) / 6) : 0;
      for (const x of X) { const d = dist(s, x); at(f, x, y ? y(s, x) : 0, 0, _a); G.p.push(_a.x, _a.y, _a.z); G.n.push(f.N.x, f.N.y, f.N.z); G.r.push(f.R.x, f.R.y, f.R.z); G.d.push(x, s, d[0], d[1]); G.x.push(e[0], e[1], tI, u); G.k++; }
      if (prev !== null) for (let j = 0; j < X.length - 1; j++) { const a = prev + j, b = a + 1, c = base + j, d = c + 1; G.i.push(a, b, c, b, d, c); }
      prev = base;
    });
  };
  for (const run of runs) {
    if (run.gap) continue;
    const m0 = run.m, hw = s => track.widthAt(s) / 2;
    roadStrip(run, s => { const h = hw(s); return [-h, -h * .5, 0, h * .5, h]; }, null, (s, x) => [x + hw(s), hw(s) - x], s => { // the edge line opens where a branch joins
      const e = [1, 1]; for (const B of brs) if (merged(B, m0)) { const u = track.wrap(s - B.br.s0), ln = B.br.s1 - B.br.s0, d = u < ln / 2 || u > ln + 1 ? Math.min(u > ln + 1 ? 0 : u, track.delta(B.a, s)) : Math.min(ln - u, track.delta(s, B.b)); e[B.br.side < 0 ? 0 : 1] = 1 - .88 * smooth(d / 7); } return e; });
    for (const m of [-1, 1]) {
      const col = m < 0 ? C1 : C2, B = brs.find(b => b.br.side === m && inBr(b, m0)), open = B && merged(B, m0);
      const th0 = s => open ? 0 : B ? Math.min(1.2, Math.max(.3, B.g(s) / 2)) : 1.2;
      sweep(run, m, null, s => { const h = hw(s), t = th0(s); return open ? [[h, 0, h, -.5, D, O], ...hullSegs(h, 0, O)] : [...wallSegs(h, t, col), ...hullSegs(h, t, col)]; });
      if (!open) sweepFx(run, m, null, s => { const h = hw(s), t = th0(s) * .55; return [h + t, 1.02, h + t, 1.62]; }, FX.GLASS, mul(col, .75));
    }
    for (const B of brs) if (inBr(B, m0)) {
      const br = B.br, sd = br.side, open = merged(B, m0), b_ = s => track.branchAt(br, clamp(track.wrap(s - br.s0), 1e-3, br.s1 - br.s0 - 1e-3) + br.s0), col = sd < 0 ? C1 : C2, col2 = sd < 0 ? C2 : C1;
      const inn = s => Math.max(b_(s).x * sd - br.w / 2, hw(s)), out = s => Math.max(inn(s) + .01, b_(s).x * sd + br.w / 2), sh = s => 1 - smooth(B.g(s) / 2.4);
      const yy = (s, X) => { const b = b_(s), q = smooth((X - inn(s)) / Math.min(5, Math.max(.5, (out(s) - inn(s)) * .8))); return b.y * (1 - sh(s) * (1 - q)); };
      roadStrip(run, s => { const a = inn(s), z = out(s), e = [0, .15, .3, .5, .75, 1].map(t => (a + (z - a) * t) * sd); return sd > 0 ? e : e.reverse(); }, null,
        (s, x) => { const X = x * sd, i = open ? X - hw(s) + 40 : X - inn(s), o = b_(s).x * sd + br.w / 2 - X; return sd > 0 ? [i, o] : [o, i]; }, s => { const i = open ? 0 : 1; return sd > 0 ? [i, 1] : [1, i]; }, (s, x) => yy(s, x * sd));
      const cen = s => (inn(s) + out(s)) / 2, half = s => (out(s) - inn(s)) / 2;
      const off = s => ({ x: cen(s) * sd, y: b_(s).y });
      sweep(run, sd, off, s => { const h = half(s); return [...wallSegs(h, 1.2, col), ...hullSegs(h, 1.2, col)]; });
      sweepFx(run, sd, off, s => [half(s) + .66, 1.02, half(s) + .66, 1.62], FX.GLASS, mul(col, .75));
      const ti = s => Math.min(1.2, Math.max(.3, B.g(s) / 2));
      sweep(run, -sd, off, s => { const h = half(s), t = open ? 0 : ti(s); return open ? [[h, -.05 - Math.max(0, b_(s).y * sh(s)), h, -.5, D, O], ...hullSegs(h, 0, O)] : [...wallSegs(h, t, col2), ...hullSegs(h, t, col2)]; });
      if (!open) sweepFx(run, -sd, off, s => [half(s) + ti(s) * .55, 1.02, half(s) + ti(s) * .55, 1.62], FX.GLASS, mul(col2, .75));
    }
  }
  /* fork noses */
  for (const B of brs) for (const [s, dir] of [[B.a, 1], [B.b, -1]]) {
    const f = F(s), b = track.branchAt(B.br, s), G = chunk(s).S, X = chunk(s).F, x = B.br.side * (f.w / 2 + .5), y0 = Math.min(0, b.y), y1 = Math.max(0, b.y), hot = lin(th.warn, 3);
    beam(G, f, [x, (y0 + y1) / 2 + .1, dir * -2.2], [x, (y0 + y1) / 2 + .1, dir * 3], .5, y1 - y0 + 2.4, D, O, 1.9, y1 - y0 + 2.6);
    for (let i = 0; i < 4; i++) beam(G, f, [x, y0 - .7 + (y1 - y0 + 2.3) * i / 3, dir * -2.35], [x, y0 - .7 + (y1 - y0 + 2.3) * i / 3, dir * 2.9], .62, .16, M, hot, 2.02, .16);
    if (dir > 0) { // split board: chevrons to both sides
      const y = y1 + 2.2; beam(G, f, [x, y1 + 1, 1.5], [x, y + 4.4, 1.5], .35, .35, TR);
      for (const q of [-1, 1]) fxq(X, f, [x + q * .3, y, 1.2], [x + q * 5.3, y, 2.2], [x + q * 5.3, y + 3.2, 2.2], [x + q * .3, y + 3.2, 1.2], FX.ARROW, mul(W, 2.6), 0, 3);
    }
    fxq(X, f, [x - 5, y1 - 3, -dir * 2.6], [x + 5, y1 - 3, -dir * 2.6], [x + 5, y1 + 6, -dir * 2.6], [x - 5, y1 + 6, -dir * 2.6], FX.SOFT, mul(W, .35), 5, 0, U11);
  }
  /* hull ribs + pylons */
  const ribStep = low ? 48 : 24;
  for (let s = 6; s < L; s += ribStep) { if (track.inGap(s) || track.inGap(s + 1) || track.inGap(s - 1)) continue; const f = F(s), G = chunk(s).S, h = f.w / 2; beam(G, f, [-h - .2, -1.45, 0], [-h * .5, -2.1, 0], .7, 1, M); beam(G, f, [-h * .5, -2.1, 0], [h * .5, -2.1, 0], .7, 1, M, O); beam(G, f, [h * .5, -2.1, 0], [h + .2, -1.45, 0], .7, 1, M); if (!low) beam(G, f, [-h * .3, -2.64, 0], [h * .3, -2.64, 0], .1, .3, M, mul(C1, 1.6)); }
  const pylonClear = (p, y) => { for (let i = 0; i < track.n; i += 3) if (track.pos[i * 3 + 1] < y - 3 && Math.hypot(track.pos[i * 3] - p.x, track.pos[i * 3 + 2] - p.z) < 34) return false; return true; };
  const wf = { p: V(), R: V(-1, 0, 0), N: V(0, 1, 0), T: V(0, 0, 1) };
  for (let s = 40; s < L - 20; s += 95) {
    const f = F(s); if (f.N.y < .9 || track.inGap(s) || track.inGap(s + 6) || track.inGap(s - 6) || track.loops.some(l => track.inRange(s, l.s0 - 10, l.s1 + 10))) continue;
    const p = track.point(s, 0, -1.9); if (!pylonClear(p, p.y)) continue; const G = chunk(s).S; wf.p.copy(p); wf.T.set(f.T.x, 0, f.T.z).normalize(); wf.R.crossVectors(wf.T, wf.N);
    const loc = x => { track.point(s, x, -2.2, _d).sub(p); return [_d.dot(wf.R), _d.dot(wf.N), _d.dot(wf.T)]; };
    beam(G, f, [-3.6, -2.6, 0], [3.6, -2.6, 0], 5, 1.8, M, O, 5, 1.8, [0, 1, 0]); beam(G, wf, [0, -1.2, 0], [0, -5, 0], 3, 3, M, O, 4, 3.4); beam(G, wf, [0, -5, 0], [0, -155, 0], 3.6, 3.2, D, O, 5.5, 5);
    for (const q of [-1, 1]) { beam(G, wf, loc(q * f.w * .36), [q * 1.4, -13, 0], 1.1, 1.3, M); beam(G, wf, [q * 1.86, -6, 0], [q * 2.45, -90, 0], .1, .5, M, mul(q < 0 ? C1 : C2, 1.8), .1, .3); }
    for (let i = 1; i < 5; i++) box(G, wf, 0, -5 - i * 17, 0, 4.6 + i * .25, 1.2, 4.2 + i * .25, TR);
  }
  /* loops: luminous hoops and a spine */
  for (const l of track.loops) {
    const n = low ? 9 : 14;
    for (let i = 0; i <= n; i++) {
      const s = l.s0 + (l.s1 - l.s0) * i / n, f = F(s), S = chunk(s).S, X = chunk(s).F, h = f.w / 2 + 2.6, col = i % 2 ? C2 : C1, big = i % 2 === 0;
      const P = big ? [[-h * .5, -5], [-h - 1.5, -1], [-h - 3, 5], [-h, 11.5], [-h * .5, 14.5], [h * .5, 14.5], [h, 11.5], [h + 3, 5], [h + 1.5, -1], [h * .5, -5], [-h * .5, -5]] : [[-h - 2, 3.4], [-h - 1, -1.5], [-h * .5, -4.6], [h * .5, -4.6], [h + 1, -1.5], [h + 2, 3.4]];
      for (let j = 0; j < P.length - 1; j++) { const a = P[j], b = P[j + 1]; beam(S, f, [...a, 0], [...b, 0], big ? 1 : .8, big ? 1.6 : 1.1, M); const k = .9; beam(S, f, [a[0] * (1 - .045), 4 + (a[1] - 4) * k, 0], [b[0] * (1 - .045), 4 + (b[1] - 4) * k, 0], .25, big ? .5 : .3, M, mul(col, 3.2), .25, big ? .5 : .3, null, false); }
      if (big && !low) fxq(X, f, [-h - 9, -8, 0], [h + 9, -8, 0], [h + 9, 18, 0], [-h - 9, 18, 0], FX.SOFT, mul(col, .10), 0, 0, U11);
    }
    const m = low ? 24 : 44; for (let i = 0; i < m; i++) { const s = l.s0 + (l.s1 - l.s0) * i / m, s2 = l.s0 + (l.s1 - l.s0) * (i + 1) / m, f = F(s), a = track.point(s2, 0, -5.4).sub(f.p); const e = [a.dot(f.R), a.dot(f.N), a.dot(f.T)]; for (const q of [-4, 4]) beam(chunk(s).S, f, [q, -5.4, 0], [e[0] + q, e[1], e[2]], 1.3, 1.3, TR, O, 1.3, 1.3, null, false); beam(chunk(s).S, f, [0, -5.4, 0], e, .5, .5, M, mul(C1, 2.4), .5, .5, null, false); if (i % 2) beam(chunk(s).S, f, [-4, -5.4, 0], [e[0] + 4, e[1], e[2]], .5, .5, M, O, .5, .5, null, false); }
  }
  /* tunnels */
  const tun = (h) => [[h + 1.2, -.4], [h + 3.1, 4.2], [h + .9, 9.6], [h * .5, 12.6], [-h * .5, 12.6], [-h - .9, 9.6], [-h - 3.1, 4.2], [-h - 1.2, -.4]];
  for (const run of runs) if (!run.gap) for (const t of track.tunnels) if (track.inRange(run.m, t.s0, t.s1)) {
    // interior skin with window slots: solid roof panels, translucent sides
    for (const m of [-1, 1]) {
      const hw = s => track.widthAt(s) / 2, col = m < 0 ? C1 : C2, g = mul(col, .10), gw = mul(WHT, .05);
      sweep(run, m, null, s => { const h = hw(s), a = tun(h); return [ // inside faces: profile walked bottom -> top gives inward normals
        [a[0][0], a[0][1], a[1][0], a[1][1], D, mul(col, .16), mul(col, .03)], [a[2][0] - .0, a[2][1], a[3][0], a[3][1], M, gw, gw], [a[3][0], a[3][1], .8, 12.6, D, gw, gw], [.8, 12.6, 0, 12.6, M, mul(WHT, 1.3)],
        [0, 13.1, a[3][0], 13.1, M, O], [a[3][0], 13.1, a[2][0] + .5, a[2][1] + .2, M, O], [a[2][0] + .5, a[2][1] + .2, a[2][0], a[2][1], TR, mul(col, 2)], [a[1][0] + .5, a[1][1], a[0][0] + .5, a[0][1], D, O]]; });
      sweepFx(run, m, null, s => { const a = tun(hw(s)); return [a[1][0], a[1][1], a[2][0], a[2][1]]; }, FX.FLAT, mul(col, .022));
    }
  }
  for (const t of track.tunnels) {
    const len = t.s1 - t.s0, n = Math.round(len / 12);
    for (let i = 0; i <= n; i++) {
      const s = t.s0 + Math.min(i * 12, len - .5), f = F(s), S = chunk(s).S, P = tun(f.w / 2), end = i === 0 || i === n, k = end ? 1.9 : 1, col = end ? C1 : i % 2 ? C2 : C1;
      for (let j = 0; j < 7; j++) {
        const a = P[j], b = P[j + 1], o = p => [p[0] * 1.015, 4 + (p[1] - 4) * 1.03 + .1, 0], q = p => [p[0] * .955, 4 + (p[1] - 4) * .93, 0];
        beam(S, f, o(a), o(b), .8 * k, 1.5 * k, M); const lit = j === 3 || !(low && (j === 0 || j === 6)); if (lit) beam(S, f, q(a), q(b), .16, .55 * k, M, mul(j === 3 ? WHT : mix3(col, WHT, .25), end ? 3 : 2.1), .16, .55 * k, null, false);
      }
      if (!end && !low && i < n) for (const m of [-1, 1]) { const x = m * (f.w / 2 + 2.05), y = 6.9; beam(S, f, [x * 1.0 + m * .55, 6, 6], [x + m * .1, 8.2, 6], .3, .3, TR); box(S, f, x + m * .75, y - .9, 6, .25, .25, 11, TR); }
    }
    for (const [s, d] of [[t.s0 + .5, -1], [t.s1 - .5, 1]]) { const f = F(s), S = chunk(s).S, P = tun(f.w / 2); for (let j = 0; j < 7; j++) { const a = P[j], b = P[j + 1], e = p => [p[0] * 1.24, 4 + (p[1] - 4) * 1.42, 0]; quad(S, f, [a[0], a[1], d * .9], [b[0], b[1], d * .9], [e(b)[0], e(b)[1], d * -3], [e(a)[0], e(a)[1], d * -3], [0, .3, d], M, O); beam(S, f, [e(a)[0], e(a)[1], d * -3], [e(b)[0], e(b)[1], d * -3], .5, .5, TR, mul(C1, .6)); } }
  }
  /* boosts */
  for (const b of track.boosts) {
    const G = chunk(b.s).F, n = 6, col = lin(th.pad, 1.9), S = chunk(b.s).S; let prev = null;
    for (let i = 0; i <= n; i++) { const s = b.s - 7 + b.len * i / n, f = F(s), k = G.k; for (const q of [-1, 1]) { at(f, b.x + q * b.w / 2, .04, 0, _a); G.v(_a.x, _a.y, _a.z, 0, 1, 0, q, b.len * i / n, col, [FX.BOOST, b.w / 2, b.len]); } // chevrons need |x|: split at the centre
      at(f, b.x, .04, 0, _a); G.v(_a.x, _a.y, _a.z, 0, 1, 0, 0, b.len * i / n, col, [FX.BOOST, b.w / 2, b.len]);
      if (prev !== null) G.i.push(prev, prev + 2, k, prev + 2, k + 2, k, prev + 2, prev + 1, k + 2, prev + 1, k + 1, k + 2); prev = k; }
    const f = F(b.s); for (const q of [-1, 1]) { beam(S, f, [b.x + q * (b.w / 2 + .18), .06, -7], [b.x + q * (b.w / 2 + .18), .06, 7], .3, .14, TR, mul(col, .8)); }
    fxq(G, f, [b.x - b.w * .8, .3, 8], [b.x + b.w * .8, .3, 8], [b.x + b.w * .8, 4.5, 8], [b.x - b.w * .8, 4.5, 8], FX.SOFT, mul(col, .05), 6, 0, U11);
  }
  /* turn boards */
  const boardAt = (s, turn, ph, big) => {
    if (track.inGap(s) || brs.some(B => B.br.side === -turn && inBr(B, s)) || track.obstacles.some(o => Math.abs(track.delta(o.s, s)) < 9) || track.gates.some(g => Math.abs(track.delta(g.s, s)) < 9)) return;
    const f = F(s), tn = track.inTunnel(s), m = -turn, h = f.w / 2, x0 = m * (h + (tn ? -2.2 : .7)), x1 = m * (h + (tn ? 1.7 : big ? 8.5 : 6.2)), y0 = tn ? 4.6 : 2.3, y1 = tn ? 7.6 : big ? 6.6 : 5.3, S = chunk(s).S, X = chunk(s).F, zz = 2.2;
    // arrow points toward the bend: u grows from outside to inside
    const L_ = [x1, 0], a = [x1, y0, -.2], b = [x0, y0, zz], c = [x0, y1, zz], d = [x1, y1, -.2]; void L_;
    fxq(X, f, a, b, c, d, FX.ARROW, mul(turn > 0 ? C1 : C2, 1.9).map((v, i) => v * .8 + W[i] * .35), ph, big ? 4 : 3);
    const bk = p => [p[0], p[1], p[2] + .25]; quad(S, f, bk(a), bk(b), bk(c), bk(d), [0, 0, -1], [.008, .009, .012]); const bb = p => [p[0], p[1], p[2] + .4]; quad(S, f, bb(a), bb(b), bb(c), bb(d), [0, 0, 1], D);
    beam(S, f, [x1, y0 - .1, .1], [x0, y0 - .1, zz + .3], .3, .4, TR); beam(S, f, [x1, y1 + .1, .1], [x0, y1 + .1, zz + .3], .3, .4, TR);
    if (!tn) { beam(S, f, [m * (h + .9), .6, zz + .6], [m * (h + 1.1), y1, zz + .6], .35, .5, M); beam(S, f, [m * (h + .9), .8, zz + .6], [m * (h + 4), y0, 1.4], .25, .3, M); }
  };
  { let next = 0, was = 0, idx = 0;
    for (let s = 20; s < L - 10; s += 2) { const f = F(s), k = track.kR[Math.floor(s / track.ds) % track.n], on = Math.abs(k) > 1 / 230 && f.N.y > .25 && !track.loops.some(l => track.inRange(s, l.s0 - 5, l.s1 + 5)); if (!on) { was = 0; continue; } const sg = Math.sign(k); if (was !== sg) { was = sg; next = s; idx = 0; boardAt(s - 45, sg, 0, true); } if (s >= next) { boardAt(s, sg, idx * .22, false); idx++; next = s + (low ? 30 : 20); } } }
  /* gaps */
  for (const j of track.jumps) {
    for (const [s, d] of [[j.s0, 1], [j.s1, -1]]) {
      const e = d > 0 ? s - .02 : s + .02, f = F(e), S = chunk(e).S, X = chunk(e).F, h = f.w / 2, col = d > 0 ? W : mix3(C1, WHT, .3);
      quad(S, f, [-h - 1.2, -.02, 0], [h + 1.2, -.02, 0], [h + 1.2, -.5, 0], [-h - 1.2, -.5, 0], [0, 0, d], M, mul(col, 3)); quad(S, f, [-h - 1.2, -.5, 0], [h + 1.2, -.5, 0], [h * .52, -1.75, 0], [-h * .52, -1.75, 0], [0, 0, d], D);
      for (const m of [-1, 1]) { quad(S, f, [m * h, 0, 0], [m * (h + 1.2), 0, 0], [m * (h + 1), .9, 0], [m * (h + .25), .9, 0], [0, 0, d], D, mul(col, .5));
        box(S, f, m * (h + 1.4), 2.2, -d * 1, 1.6, 7, 1.8, M); beam(S, f, [m * (h + .52), .6, -d * 1.95], [m * (h + .52), 5.4, -d * 1.95], .22, .3, M, mul(col, 4)); beam(S, f, [m * (h + 1.4), 5.7, -d * 1], [m * (h + 1.4), 12, -d * 1], .8, .8, TR, O, .3, .3); box(S, f, m * (h + 1.4), 12.3, -d * 1, .7, .7, .7, M, mul(col, 5));
        fxq(X, f, [m * (h + 1.4) - 4, 8.3, -d * 1.4], [m * (h + 1.4) + 4, 8.3, -d * 1.4], [m * (h + 1.4) + 4, 16.3, -d * 1.4], [m * (h + 1.4) - 4, 16.3, -d * 1.4], FX.SOFT, mul(col, .8), 6, 0, U11); }
      const q = d > 0 ? 7 : 3, z0 = -d * q; const f2 = F(e + z0), a = at(f2, 0, .05, 0, V()).sub(f.p), o = [a.dot(f.R), a.dot(f.N), a.dot(f.T)];
      const uv = [0, 0, h, 0, h, q / 2, 0, q / 2]; quad(X, f, [-h + .8, .05, 0], [h - .8, .05, 0], [h - .8, o[1], o[2]], [-h + .8, o[1], o[2]], [0, 1, 0], mul(col, 1.6), d > 0 ? [FX.HAZARD, .8, 1] : [FX.FLAT, 0, 0], uv);
      if (d < 0) for (let i = 1; i <= 3; i++) { const g = F(e + 6 + i * 9), Xg = chunk(e + 6 + i * 9).F; quad(Xg, g, [-h + 2, .05, -.7], [h - 2, .05, -.7], [h - 2, .05, .7], [-h + 2, .05, .7], [0, 1, 0], mul(col, 1.5 / i), [FX.BLINK, i * .2, 6]); }
      if (d > 0) for (let i = 0; i < 5; i++) { const s2 = e - 14 - i * 9, g = F(s2); for (const m of [-1, 1]) { box(chunk(s2).S, g, m * (g.w / 2 + .6), 1.9, 0, .5, 1.6, .5, M); quad(chunk(s2).F, g, [m * (g.w / 2 + .6) - .45, 1.6, -.3], [m * (g.w / 2 + .6) + .45, 1.6, -.3], [m * (g.w / 2 + .6) + .45, 2.6, -.3], [m * (g.w / 2 + .6) - .45, 2.6, -.3], [0, 0, -1], mul(W, 4), [FX.BLINK, i * .16, 8]); } }
    }
  }
  /* gates, gantry, text */
  const texts = ['FORMULA RUSH', 'NEO GRAVITY', def.name], sectors = track.gates.filter(g => Math.abs(track.delta(g.s, 0)) > 30).sort((a, b) => a.s - b.s);
  sectors.forEach((_, i) => texts.push('SETOR ' + (i + 2)));
  const rowH = 128, cvs = document.createElement('canvas'); cvs.width = 1024; cvs.height = 2 ** Math.ceil(Math.log2(rowH * texts.length)); const cx = cvs.getContext('2d'); cx.fillStyle = '#000'; cx.fillRect(0, 0, cvs.width, cvs.height); cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillStyle = '#fff';
  texts.forEach((t, i) => { let z = 104; do cx.font = `italic 900 ${z}px "Arial Black", Impact, "Segoe UI", sans-serif`; while (cx.measureText(t).width > 980 && --z > 20); cx.fillText(t, 512, i * rowH + 66); });
  const tex = new THREE.CanvasTexture(cvs); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; disposables.push(tex);
  const TX = new Geo(), text = (f, i, x0, y0, x1, y1, z, col, side = -1) => { const v1 = 1 - i * rowH / cvs.height, v0 = 1 - (i + 1) * rowH / cvs.height, a = x0, b = x1; quad(TX, f, [a, y0, z], [b, y0, z], [b, y1, z], [a, y1, z], [0, 0, side], col, O, side < 0 ? [0, v0, 1, v0, 1, v1, 0, v1] : [1, v0, 0, v0, 0, v1, 1, v1]); };
  sectors.forEach((g, i) => {
    const s = g.s, f = F(s), S = chunk(s).S, X = chunk(s).F, xl = -outer(s, -1) - 3.4, xr = outer(s, 1) + 3.4, c = (xl + xr) / 2, w = xr - xl;
    for (const [x, m, col] of [[xl, -1, C1], [xr, 1, C2]]) {
      beam(S, f, [x + m * 1, -4, 0], [x + m * 2.2, 5, 0], 3.4, 2, M, O, 4.2, 2.6); beam(S, f, [x + m * 2.2, 5, 0], [x - m * 1.5, 14.5, 0], 4.2, 2.6, D, O, 3, 1.8); beam(S, f, [x + m * 1, -3, 0], [x - m * 3, -1.4, 0], 2, 1, M);
      beam(S, f, [x - m * .3 + m * .4, .5, -1.5], [x + m * .95, 5, -1.72], .25, .6, M, mul(col, 4)); beam(S, f, [x + m * .95, 5, -1.72], [x - m * 1.9, 13.6, -1.3], .25, .6, M, mul(col, 4)); beam(S, f, [x + m * 2.2, 5, 0], [x + m * 4.6, 17, .8], 1.6, 1, TR, O, .3, .3);
    }
    beam(S, f, [xl + 1.5, 14.5, 0], [c - w * .22, 17, 0], 3, 2, M, O, 2.6, 2); beam(S, f, [c - w * .22, 17, 0], [c + w * .22, 17, 0], 2.6, 2, D); beam(S, f, [c + w * .22, 17, 0], [xr - 1.5, 14.5, 0], 2.6, 2, M, O, 3, 2);
    beam(S, f, [xl + 2, 13.1, -1.1], [c - w * .22, 15.5, -1.1], .3, .3, M, mul(C1, 4)); beam(S, f, [c - w * .22, 15.5, -1.1], [c + w * .22, 15.5, -1.1], .3, .3, M, mul(WHT, 4)); beam(S, f, [c + w * .22, 15.5, -1.1], [xr - 2, 13.1, -1.1], .3, .3, M, mul(C2, 4));
    fxq(X, f, [c - 9, 10.6, -.6], [c + 9, 10.6, -.6], [c + 9, 14.8, -.6], [c - 9, 14.8, -.6], FX.HOLO, mul(C1, .8), 1); text(f, 3 + i, c - 8.4, 11.6, c + 8.4, 13.7, -.8, mul(mix3(C1, WHT, .5), 1.9));
    fxq(X, f, [xl + 1.5, .1, 0], [xr - 1.5, .1, 0], [xr - 1.5, 10.6, 0], [xl + 1.5, 10.6, 0], FX.HOLO, mul(C1, .16), .55);
  });
  { // start / finish
    const f = F(0), S = chunk(0).S, X = chunk(0).F, h = f.w / 2 + 3;
    for (const m of [-1, 1]) {
      const col = m < 0 ? C1 : C2;
      for (const z of [-5, 5]) { beam(S, f, [m * (h + 1), -7, z], [m * (h + 3), 8, z], 3.2, 3, M, O, 3.6, 3); beam(S, f, [m * (h + 3), 8, z], [m * (h - .5), 20, z], 3.6, 3, D, O, 2.6, 2.2); beam(S, f, [m * (h + .1), .5, z - 1.6], [m * (h + 1.1), 8, z - 1.65], .3, .5, M, mul(col, 4.5)); beam(S, f, [m * (h + 1.1), 8, z - 1.65], [m * (h - 1.9), 19, z - 1.4], .3, .5, M, mul(col, 4.5)); }
      beam(S, f, [m * (h + 1), -5, 0], [m * (h - 4), -1.6, 0], 9, 1.4, M); for (let i = 0; i < 4; i++) beam(S, f, [m * (h + 1.6 + i * .3), i * 4, -5], [m * (h + 1.6 + (i + 1) * .25), i * 4 + 4, 5], .5, .6, TR);
      beam(S, f, [m * (h + 3), 10, 0], [m * (h + 7), 32, 0], 2.4, 4, TR, O, .4, .5); box(S, f, m * (h + 7), 32.4, 0, .9, .9, .9, M, mul(col, 6));
      fxq(X, f, [m * (h + 7) - 6, 26, 0], [m * (h + 7) + 6, 26, 0], [m * (h + 7) + 6, 38, 0], [m * (h + 7) - 6, 38, 0], FX.SOFT, mul(col, .8), 3, 0, U11);
    }
    for (const z of [-5, 5]) { beam(S, f, [-h, 20, z], [h, 20, z], 2.4, 2.2, M); beam(S, f, [-h, 14.6, z], [h, 14.6, z], 1.2, 1.2, M); }
    for (let i = 0; i <= 10; i++) { const x = -h + 2 * h * i / 10; beam(S, f, [x, 20, -5], [x, 20, 5], .6, .6, TR); if (i < 10) beam(S, f, [x, i % 2 ? 20 : 14.6, 5], [x + 2 * h / 10, i % 2 ? 14.6 : 20, 5], .4, .4, TR); }
    box(S, f, 0, 17.3, -6.2, h * 2 - 3, 5.2, .5, [.006, .007, .01]); box(S, f, 0, 17.3, 6.2, h * 2 - 3, 5.2, .5, [.006, .007, .01]);
    text(f, 0, -h + 2.4, 15, h - 2.4, 19.4, -6.55, mul(WHT, 1.9)); text(f, 1, -h + 2.4, 15, h - 2.4, 19.4, 6.55, mul(WHT, 1.4), 1);
    beam(S, f, [-h + 1.5, 20.1, -6.4], [h - 1.5, 20.1, -6.4], .35, .3, M, mul(C1, 4.5)); beam(S, f, [-h + 1.5, 14.5, -6.4], [h - 1.5, 14.5, -6.4], .35, .3, M, mul(C2, 4.5));
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 3; box(S, f, x, 12.6, -5.6, 2.2, 2.2, 1, D); fxq(X, f, [x - .8, 11.8, -6.2], [x + .8, 11.8, -6.2], [x + .8, 13.4, -6.2], [x - .8, 13.4, -6.2], FX.SOFT, mul(i < 5 ? [.2, 1, .45] : RED, 4), 0, 0, U11); beam(S, f, [x, 13.6, -5.4], [x, 14.4, -5.4], .3, .3, M); }
    for (const m of [-1, 1]) for (let i = 0; i < 3; i++) quad(S, f, [m * (4 + i * 4) - 1.4, 13.9, -3 + i * 3], [m * (4 + i * 4) + 1.4, 13.9, -3 + i * 3], [m * (4 + i * 4) + 1.4, 13.9, -2 + i * 3], [m * (4 + i * 4) - 1.4, 13.9, -2 + i * 3], [0, -1, 0], M, mul(WHT, 5));
    // grandstands
    const rows = low ? 4 : 7, seats = low ? 14 : 34; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const m of [-1, 1]) for (const s of [-62, -24, 30]) {
      const g = F(s), G = chunk(s).S, x0 = m * (g.w / 2 + 9), Y = -1, ln = 32; box(G, g, x0 + m * 8, Y - 1.4, 0, 19, 2, ln + 2, M); beam(G, g, [x0 + m * 8, Y - 2, 0], [x0 + m * 5, Y - 14, 0], 7, 16, D, O, 1.5, 4, [0, 0, 1]); beam(G, g, [x0 + m * 6, Y - 3, 0], [m * (g.w / 2 - 1), -1.6, 0], 3, 1.2, M);
      beam(G, g, [x0 - m * 1.6, Y - .5, -ln / 2 - 1], [x0 - m * 1.6, Y - .5, ln / 2 + 1], .3, .35, M, mul(m < 0 ? C1 : C2, 4));
      for (let r = 0; r < rows; r++) { const st = 14 / rows, x = x0 + m * r * st, y = Y + r * 1.15 * 7 / rows; box(G, g, x + m * st / 2, y - .3 - 0, 0, st, 1.0 + .0, ln, D);
        for (let i = 0; i < seats; i++) { if (rnd() < .18) continue; const z = (i + .5) / seats * ln - ln / 2, w = .24, t = rnd(), c = t < .25 ? C1 : t < .5 ? C2 : t < .75 ? W : WHT, b = rnd() < .12 ? 2.5 : .22 + rnd() * .25; quad(G, g, [x + m * .35, y + .2, z - w], [x + m * .35, y + .2, z + w], [x + m * .5, y + 1.05 + rnd() * .25, z + w * .6], [x + m * .5, y + 1.05, z - w * .6], [-m, .2, 0], mul(c, .5), mul(c, b)); } }
      for (const z of [-ln / 2, ln / 2]) beam(G, g, [x0 + m * 15.5, Y, z], [x0 + m * 13, 15, z], .9, .9, TR); beam(G, g, [x0 + m * 15, 14.6, 0], [x0 - m * 1, 12.4, 0], ln + 3, .5, M, O, ln + 3, .3, [0, 1, 0]); beam(G, g, [x0 - m * 1, 12.2, -ln / 2], [x0 - m * 1, 12.2, ln / 2], .3, .3, M, mul(m < 0 ? C1 : C2, 4)); beam(G, g, [x0 + m * 6, 12.9, -ln / 2], [x0 + m * 6, 12.9, ln / 2], .5, .2, M, mul(WHT, 2.5));
    }
  }
  /* obstacles: static parts */
  const lf = { p: V(), R: V(-1, 0, 0), N: V(0, 1, 0), T: V(0, 0, 1) }, movers = [];
  for (const o of track.obstacles) {
    const f = F(o.s), S = chunk(o.s).S, X = chunk(o.s).F, h = f.w / 2, bS = new Geo(), bF = new Geo(), hot = mul(W, 3), red = mul(RED, 4);
    const x0 = Math.max(-h + .3, o.x - o.amp - o.hw), x1 = Math.min(h - .3, o.x + o.amp + o.hw);
    for (let i = 0; i < 3; i++) { const s2 = o.s - 26 - i * 11, g = F(s2); quad(chunk(s2).F, g, [x0, .05, -1.2], [x1, .05, -1.2], [x1, .05, 1.2], [x0, .05, 1.2], [0, 1, 0], mul(W, .8 - i * .2), [FX.HAZARD, 1, 1], [0, 0, x1 - x0, 0, x1 - x0, 2, 0, 2]); }
    if (o.kind === 'crusher') {
      const T0 = h + 2.8;
      for (const m of [-1, 1]) for (const z of [-3.4, 3.4]) { beam(S, f, [m * T0, -5, z], [m * T0, 18.5, z], 1.8, 1.8, M); beam(S, f, [m * (T0 - .95), .5, z - .6 * Math.sign(z) - .4], [m * (T0 - .95), 17, z - .4 - .6 * Math.sign(z)], .16, .4, M, hot); }
      for (const m of [-1, 1]) { beam(S, f, [m * T0, -3.6, 0], [m * (h - 1), -1.6, 0], 7, 1, M); beam(S, f, [m * T0, 2, -3.4], [m * T0, 16, 3.4], .5, .5, TR); beam(S, f, [m * T0, 16, -3.4], [m * T0, 2, 3.4], .5, .5, TR); }
      for (const z of [-3.2, 3.2]) { beam(S, f, [-T0 - .9, 18.5, z], [T0 + .9, 18.5, z], 2, 2.4, M); beam(S, f, [-T0 + 1, 17.2, z], [T0 - 1, 17.2, z], .25, .6, M, red); }
      quad(S, f, [-T0 + 1, 17.5, -4.6], [T0 - 1, 17.5, -4.6], [T0 - 1, 19.5, -4.6], [-T0 + 1, 19.5, -4.6], [0, 0, -1], D); fxq(X, f, [-T0 + 1, 17.6, -4.75], [T0 - 1, 17.6, -4.75], [T0 - 1, 19.4, -4.75], [-T0 + 1, 19.4, -4.75], FX.HAZARD, mul(W, 1.6), .7, 1, [0, 0, 2 * T0, 0, 2 * T0, 2, 0, 2]);
      // head: x stays symmetric so the mirrored local frame is harmless
      const w = o.hw * 2, l = o.hl * 2; box(bS, lf, 0, 1.0, 0, w, 1.6, l, D); beam(bS, lf, [0, 1.8, 0], [0, o.h, 0], w, l, M, O, w * .55, l * .7); box(bS, lf, 0, .16, 0, w - .2, .28, l - .2, M, mul(RED, 5)); box(bS, lf, 0, o.h + .5, 0, w * .6, 1, l * .8, TR);
      beam(bS, lf, [0, o.h, 0], [0, o.h + 13.5, 0], 1.5, 1.5, TR); for (const q of [-1, 1]) { beam(bS, lf, [q * o.hw * .4, o.h, 0], [q * o.hw * .4, o.h + 13, 0], .4, .4, M); beam(bS, lf, [q * o.hw * .97, .4, -o.hl - .02], [q * o.hw * .97, 1.8, -o.hl - .02], .3, .2, M, red); }
      quad(bF, lf, [-o.hw, .4, -o.hl - .08], [o.hw, .4, -o.hl - .08], [o.hw, 1.7, -o.hl - .08], [-o.hw, 1.7, -o.hl - .08], [0, 0, -1], mul(W, 2), [FX.HAZARD, .4, 1], [0, 0, w, 0, w, 1.4, 0, 1.4]);
      const gF = new Geo(); quad(gF, lf, [-o.hw - 1.5, .07, -o.hl - 2], [o.hw + 1.5, .07, -o.hl - 2], [o.hw + 1.5, .07, o.hl + 2], [-o.hw - 1.5, .07, o.hl + 2], [0, 1, 0], mul(RED, 2.4), [FX.SOFT, 9, 0], U11);
      const [a, b, c, d] = [[-o.hw, -o.hl], [o.hw, -o.hl], [o.hw, o.hl], [-o.hw, o.hl]]; for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) { const hz = p[1] === q[1]; quad(gF, lf, [p[0], .08, p[1]], [q[0], .08, q[1]], [q[0] + (hz ? 0 : .3), .08, q[1] + (hz ? .3 : 0)], [p[0] + (hz ? 0 : .3), .08, p[1] + (hz ? .3 : 0)], [0, 1, 0], mul(RED, 3), [FX.BLINK, 0, 9], U01); }
      movers.push({ o, f, parts: [[bS, 'struct', true], [bF, 'fx', true], [gF, 'fx', false]] });
    } else {
      for (const z of [-1, 1]) { quad(X, f, [x0, .06, z * o.hl * .8 - .12], [x1, .06, z * o.hl * .8 - .12], [x1, .06, z * o.hl * .8 + .12], [x0, .06, z * o.hl * .8 + .12], [0, 1, 0], mul(RED, 2.6), [FX.FLAT, 0, 0]); }
      quad(X, f, [x0, .05, -o.hl], [x1, .05, -o.hl], [x1, .05, o.hl], [x0, .05, o.hl], [0, 1, 0], mul(W, .35), [FX.HAZARD, 0, 1], [0, 0, x1 - x0, 0, x1 - x0, 3, 0, 3]);
      for (const x of [x0, x1]) box(S, f, x, .12, 0, .5, .24, o.hl * 2, TR, mul(RED, 2));
      const w = o.hw, l = o.hl, H = o.h, e = .75;
      for (const q of [-1, 1]) { beam(bS, lf, [q * (w - e / 2), .5, 0], [q * (w - e / 2), H, 0], e, l * 1.7, M, O, e, l * 1.2); beam(bS, lf, [q * (w - e / 2), .3, 0], [q * (w - e / 2), 1.5, 0], e * 1.25, l * 2, D); beam(bS, lf, [q * (w - .3), 1.7, -l * .86], [q * (w - .3), H - .3, -l * .66], .4, .12, M, red); box(bS, lf, q * (w - e / 2), H + .35, 0, .6, .7, .6, M, mul(RED, 6)); }
      beam(bS, lf, [-w + e, .75, 0], [w - e, .75, 0], .9, l * 1.5, D); beam(bS, lf, [-w + e, H - .35, 0], [w - e, H - .35, 0], .7, l * 1.1, D); beam(bS, lf, [-w + e, 1.25, -l * .7], [w - e, 1.25, -l * .7], .14, .14, M, red); beam(bS, lf, [-w + e, 2.9, .35], [w - e, 2.9, .35], 3.2, .1, [.012, .008, .008]);
      for (const z of [-l * .45, l * .45]) quad(bF, lf, [-w + e, 1.2, z], [w - e, 1.2, z], [w - e, H - .7, z], [-w + e, H - .7, z], [0, 0, -1], mul(RED, 1.5), [FX.PLASMA, 0, 0], U01);
      quad(bF, lf, [-w + e, .4, -l * .77], [w - e, .4, -l * .77], [w - e, 1.12, -l * .77], [-w + e, 1.12, -l * .77], [0, 0, -1], mul(W, 2.4), [FX.HAZARD, .6, 1], [0, 0, w * 2, 0, w * 2, .7, 0, .7]);
      quad(bF, lf, [-w - 1, .07, -l - 1.5], [w + 1, .07, -l - 1.5], [w + 1, .07, l + 1.5], [-w - 1, .07, l + 1.5], [0, 1, 0], mul(RED, 1.6), [FX.SOFT, 0, 0], U11);
      movers.push({ o, f, parts: [[bS, 'struct', true], [bF, 'fx', true]] });
    }
  }

  /* ---------- assemble ---------- */
  const add = (geo, mat, name, order = 0) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.matrixAutoUpdate = false; m.renderOrder = order; group.add(m); disposables.push(geo); return m; };
  for (const c of chunks) {
    const g = new THREE.BufferGeometry(), R = c.R, f = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', f(R.p, 3)); g.setAttribute('normal', f(R.n, 3)); g.setAttribute('aR', f(R.r, 3)); g.setAttribute('aRd', f(R.d, 4)); g.setAttribute('aRx', f(R.x, 4)); g.setIndex(R.i); g.computeBoundingSphere();
    if (R.k) add(g, mats.road, 'road').receiveShadow = !!Q.shadows;
    if (c.S.k) { const m = add(c.S.build(), mats.struct, 'struct'); m.receiveShadow = m.castShadow = !!Q.shadows; }
    if (c.F.k) add(c.F.build(), mats.fx, 'fx', 2);
    c.S = c.F = c.R = null;
  }
  const tMat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }); disposables.push(tMat); add(TX.build(), tMat, 'text', 3);
  const basis = (m, f, p) => m.makeBasis(_e1.copy(f.R).negate(), f.N, f.T).setPosition(p);
  const mv = movers.map(k => { const base = basis(new THREE.Matrix4(), k.f, k.f.p); return { o: k.o, f: k.f, meshes: k.parts.map(([g, m, lift]) => { const e = add(g.build(), mats[m], 'obstacle', m === 'fx' ? 2 : 0); e.matrix.copy(base); e.userData.lift = lift; if (m === 'struct') e.castShadow = !!Q.shadows; return e; }) }; });

  /* rings: two meshes each (torus + rotating segments), own material so they can fade */
  const torusG = new THREE.TorusGeometry(1, .035, low ? 5 : 8, low ? 28 : 56), haloG = new THREE.RingGeometry(.80, 1.25, low ? 28 : 56, 2), segG = new Geo();
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, b = a + .42, r0 = 1.12, r1 = 1.24, p = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z]; for (const z of [-.05, .05]) quad(segG, lf, p(a, r0, z), p(b, r0, z), p(b, r1, z), p(a, r1, z), [0, 0, Math.sign(z)], [1, 1, 1]); quad(segG, lf, p(a, r1, -.05), p(b, r1, -.05), p(b, r1, .05), p(a, r1, .05), p(a + .21, 1, 0), [1, 1, 1]); }
  const segGeo = segG.build(); disposables.push(torusG, haloG, segGeo);
  const ha = haloG.attributes.position, hc = new Float32Array(ha.count * 3); for (let i = 0; i < ha.count; i++) { const r = Math.hypot(ha.getX(i), ha.getY(i)), k = 1 - Math.min(1, Math.abs(r - 1.02) / .21); hc.fill(k * k, i * 3, i * 3 + 3); } haloG.setAttribute('color', new THREE.BufferAttribute(hc, 3));
  const rcol = mix3(W, C1, .3), rings = track.rings.map(r => {
    const f = F(r.s), g = new THREE.Group(), bm = new THREE.Matrix4(); at(f, r.x, r.y, 0, _d); basis(bm, f, _d); g.position.copy(_d); g.quaternion.setFromRotationMatrix(bm);
    const mt = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), mh = mt.clone(); mh.vertexColors = true; disposables.push(mt, mh);
    const seg = new THREE.Mesh(segGeo, mt); g.add(new THREE.Mesh(torusG, mt), seg, new THREE.Mesh(haloG, mh)); g.scale.setScalar(r.r); group.add(g);
    return { r, g, seg, mt, mh, t: -1 };
  });
  const paint = (R, k, w) => { R.mt.color.setRGB((rcol[0] + w) * 1.25 * k, (rcol[1] + w) * 1.25 * k, (rcol[2] + w) * 1.25 * k); R.mh.color.setRGB(rcol[0] * .22 * k, rcol[1] * .22 * k, rcol[2] * .22 * k); };
  rings.forEach(R => paint(R, 1, 0));

  let now = 0;
  const api = {
    group, materials: mats, uniforms: U,
    update(time) {
      now = time; U.uTime.value = time % 3960; // multiple of the pattern periods, keeps float precision
      for (const R of rings) {
        if (!R.g.visible) continue; R.seg.rotation.z = time * 1.4;
        if (R.t >= 0) { const u = (time - R.t) / .55; if (u >= 1 || u < 0) { R.g.visible = false; continue; } R.g.scale.setScalar(R.r.r * (1 + 1.5 * (1 - (1 - u) * (1 - u)))); paint(R, (1 - u) * (1 - u) * 2.2, .5 * (1 - u)); R.seg.rotation.z = time * 9; }
        else R.g.scale.setScalar(R.r.r * (1 + .025 * Math.sin(time * 4 + R.r.id)));
      }
    },
    setObstacleTime(t) {
      for (const m of mv) { const x = track.obstacleX(m.o, t), y = track.obstacleY(m.o, t); for (const e of m.meshes) { at(m.f, x, e.userData.lift ? y : 0, 0, _d); e.matrix.setPosition(_d); e.matrixWorldNeedsUpdate = true; } }
    },
    collectRing(id) { const R = rings[id]; if (R && R.g.visible && R.t < 0) R.t = now; },
    resetRings() { for (const R of rings) { R.t = -1; R.g.visible = true; R.g.scale.setScalar(R.r.r); paint(R, 1, 0); } },
    dispose() { for (const d of disposables) d.dispose(); group.removeFromParent(); group.clear(); },
  };
  api.setObstacleTime(0); return api;
}
function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
