// All gameplay effects. Everything is instanced and animated on the GPU: the CPU only writes when something spawns (plus the
// trail ribbons). Effects flagged with a "follow" slot live in the ship's local frame, whose pose is a uniform array.
// Total cost: at most 8 draw calls for the whole grid.
import * as THREE from 'three';

const SHIPS = 12, TRAIL_N = 24, TRAIL_DT = 1 / 60;
const V = () => new THREE.Vector3(), rnd = (a = 1, b = 0) => b + Math.random() * (a - b), sgn = () => Math.random() * 2 - 1;
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), nrm = V(), c1 = new THREE.Color(), c2 = new THREE.Color(), q1 = new THREE.Quaternion(), YUP = new THREE.Vector3(0, 1, 0);
const NITRO = [['#7fe6ff', '#1557ff'], ['#ffe08a', '#ff5a0a'], ['#ffb3f4', '#e310b4'], ['#b4ff4a', '#25d612']].map(p => p.map(c => new THREE.Color(c)));
const GLOW = 0, SPARK = 1, SMOKE = 2, FLARE = 3, HEX = 4, SCAN = 5, ARC = 6;           // particle looks
const R_SHOCK = 0, R_TECH = 1, R_SOFT = 2, R_HEX = 3;                                    // ring looks

const COMMON = `
uniform float uTime; uniform vec4 uP[${SHIPS}]; uniform vec4 uQ[${SHIPS}]; uniform vec4 uE[${SHIPS}]; uniform vec4 uM[${SHIPS}];
vec3 rot(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }`;
const END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

// Ring buffer of instances over one interleaved attribute buffer.
class Pool {
  constructor(base, names, cap) {
    this.stride = names.length * 4; this.cap = cap; this.head = 0; this.lo = 1e9; this.hi = -1; this.until = 0;
    this.a = new Float32Array(cap * this.stride); this.buf = new THREE.InstancedInterleavedBuffer(this.a, this.stride, 1); this.buf.setUsage(THREE.DynamicDrawUsage);
    const g = this.geo = new THREE.InstancedBufferGeometry(); g.index = base.index; for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
    names.forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    g.instanceCount = cap; for (let i = 0; i < cap; i++) this.a[i * this.stride + 3] = -1e4;
  }
  next() { const i = this.head; this.head = (i + 1) % this.cap; if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; return i * this.stride; }
  flush() { // three empties updateRanges after an upload; if several updates run between renders, widen the pending range instead
    if (this.hi < 0) return; const S = this.stride, u = this.buf.updateRanges; let a = this.lo * S, b = (this.hi + 1) * S;
    if (u.length) { const o = u[0]; b = Math.max(b, o.start + o.count); a = Math.min(a, o.start); o.start = a; o.count = b - a; } else this.buf.addUpdateRange(a, b - a);
    this.buf.needsUpdate = true; this.lo = 1e9; this.hi = -1; }
  clear() { for (let i = 0; i < this.cap; i++) this.a[i * this.stride + 3] = -1e4; this.lo = 0; this.hi = this.cap - 1; this.until = 0; }
}

const PART_VS = COMMON + `
attribute vec4 aPos,aVel,aAcc,aCol,aPar,aMis; uniform vec3 uCamVel;
varying vec2 vU; varying vec4 vC; varying vec3 vT; // aPos.w birth, aVel.w life, aAcc.w drag, aCol.w additive, aPar size0 size1 rot spin, aMis type stretch follow seed
void main(){
  float t=uTime-aPos.w, k=t/aVel.w; gl_Position=vec4(2.,2.,2.,1.); vU=vec2(0.); vC=vec4(0.); vT=vec3(0.);
  if(t<0.||k>=1.) return;
  float d=max(aAcc.w,.001), e=exp(-d*t), ty=aMis.x; bool arc=ty>5.5;
  vec3 p=aPos.xyz+(arc?vec3(0.):aVel.xyz*(1.-e)/d+.5*aAcc.xyz*t*t), v=arc?aVel.xyz:aVel.xyz*e+aAcc.xyz*t;
  if(aMis.z>-.5){ int f=int(aMis.z+.5); p=uP[f].xyz+rot(uQ[f],p); v=rot(uQ[f],v); } else if(!arc) v-=uCamVel*.8;
  vec4 mv=viewMatrix*vec4(p,1.); float dist=-mv.z, s=mix(aPar.x,aPar.y,1.-(1.-k)*(1.-k));
  float minPx=dist*.0011; float th=max(s,minPx); vec2 q=position.xy;
  if(aMis.y>0.||arc){
    vec3 vv=(viewMatrix*vec4(v,0.)).xyz; float L=length(vv); vec3 ax=vv/max(L,1e-4), sd=normalize(cross(ax,mv.xyz)+vec3(1e-5,0.,0.));
    float len=arc?L*.5:s+L*aMis.y; if(arc) mv.xyz+=vv*.5; mv.xyz+=ax*q.y*len+sd*q.x*th;
  } else if(ty>4.5&&ty<5.5){ mv.xyz+=(viewMatrix*vec4(q.x*th,0.,0.,0.)).xyz; mv.xy+=vec2(q.x*th,q.y*th*9.); }
  else { float a=aPar.z+aPar.w*t, cs=cos(a), sn=sin(a); mv.xy+=mat2(cs,sn,-sn,cs)*q*th; }
  gl_Position=projectionMatrix*mv; vU=q; vT=vec3(ty,k,aMis.w);
  float near=smoothstep(1.2,ty==2.?9.:4.5,dist); vC=vec4(aCol.rgb,aCol.w); vC.rgb*=near*s/th; vT.z=aMis.w; vC.a=aCol.w; if(near<=.001) gl_Position=vec4(2.,2.,2.,1.);
  if(ty==2.) vT.y=k; 
}`;
const PART_FS = `uniform sampler2D tNoise; uniform float uTime; varying vec2 vU; varying vec4 vC; varying vec3 vT;
void main(){ float r=length(vU), a=0., k=vT.y, ty=vT.x; vec3 c=vC.rgb;
  if(ty<.5){ a=pow(max(0.,1.-r),2.2)*(1.-k); }
  else if(ty<1.5){ float w=abs(vU.x), y=vU.y*.5+.5; float core=max(0.,1.-w*2.6), tail=pow(y,1.6)*smoothstep(1.,.86,y); a=(core*1.5+pow(max(0.,1.-w),3.)*.5)*tail*(1.-k*k); c=mix(c,vec3(dot(c,vec3(.34)))*1.4,core*tail*.6); }
  else if(ty<2.5){ if(r>1.) discard; vec2 n=texture2D(tNoise,vU*.23+vT.z*7.+k*.06).rg; float m=smoothstep(1.,.15,r+(n.x-.5)*.9), er=smoothstep(k*.85-.1,k*.85+.35,n.y); a=m*er*smoothstep(0.,.09,k)*(1.-k)*.75; c*=.65+.6*n.x+.25*vU.y; }
  else if(ty<3.5){ float f=(1.-k)*(1.-k); a=(pow(max(0.,1.-r),3.)*1.2+max(0.,1.-abs(vU.y)*22.)*pow(max(0.,1.-abs(vU.x)),2.)+max(0.,1.-abs(vU.x)*26.)*pow(max(0.,1.-abs(vU.y)),3.)*.6)*f; }
  else if(ty<4.5){ vec2 p=abs(vU); float h=max(p.x*.866+p.y*.5,p.y); a=(smoothstep(.95,.86,h)*.22+smoothstep(.12,.0,abs(h-.86)))*(1.-k); }
  else if(ty<5.5){ a=smoothstep(1.,.1,abs(vU.x))*smoothstep(1.,.3,abs(vU.y))*step(.35,fract(vU.y*7.+vT.z*9.+uTime*3.))*sin(3.14159*k); }
  else { float y=vU.y*.5+.5, s=floor(uTime*38.+vT.z*50.); float n=texture2D(tNoise,vec2(y*.42+s*.137,s*.071)).r-.5, n2=texture2D(tNoise,vec2(y*1.7+s*.31,s*.17)).g-.5, o=(n*1.7+n2*.7)*smoothstep(0.,.18,y)*smoothstep(1.,.82,y);
    float d=abs(vU.x-o); a=(smoothstep(.11,.0,d)*1.6+.05/(d+.05)*smoothstep(1.,.4,abs(vU.x))*.55)*(1.-k)*step(.22,fract(s*.377)); c=mix(c,vec3(3.),smoothstep(.06,.0,d)*.6); }
  if(a<.003) discard; gl_FragColor=vec4(c*a,clamp(a*(1.-vC.a),0.,1.));${END}}`;

const RING_VS = COMMON + `
attribute vec4 rPos,rQ,rCol,rPar,rVel; varying vec2 vU; varying vec4 vC; varying vec4 vT; // rPos.w birth, rCol.w life, rPar r0 r1 width type, rVel.w follow
void main(){ float t=uTime-rPos.w,k=t/rCol.w; gl_Position=vec4(2.,2.,2.,1.); vU=vec2(0.); vC=vec4(0.); vT=vec4(0.); if(t<0.||k>=1.) return;
  float o=1.-pow(1.-k,2.6), R=mix(rPar.x,rPar.y,rPar.w>.5&&rPar.w<1.5?k:o); vec3 l=rot(rQ,vec3(position.x,0.,position.y)*R)+rPos.xyz+rVel.xyz*t;
  if(rVel.w>-.5){ int f=int(rVel.w+.5); l=uP[f].xyz+rot(uQ[f],l); }
  vec4 mv=viewMatrix*vec4(l,1.); gl_Position=projectionMatrix*mv; vU=position.xy; vC=vec4(rCol.rgb,1.)*smoothstep(1.5,6.,-mv.z); vT=vec4(k,rPar.z/max(R,.01),rPar.w,t); }`;
const RING_FS = `varying vec2 vU; varying vec4 vC; varying vec4 vT; uniform sampler2D tNoise;
void main(){ float r=length(vU), k=vT.x, w=clamp(vT.y,.02,.6), ty=vT.z, a, f=1.-k, an=atan(vU.y,vU.x);
  if(ty<.5){ float d=1.-w*.35-r; a=smoothstep(-w*.3,0.,d)*exp(-max(d,0.)/w*1.6)*f; float n=texture2D(tNoise,vec2(an*.955,r*.35-vT.w*.5)).r; a*=.45+1.1*n; a+=exp(-abs(d)/w*9.)*f*1.6; }
  else if(ty<1.5){ float g=fract(an*1.9099+vT.w*1.2), s=smoothstep(.0,.05,g)*smoothstep(.72,.67,g); float o=smoothstep(w*.5,w*.3,abs(r-.93)), i=smoothstep(w*.18,.0,abs(r-.93+w*1.1)); a=(o*s+i*.7)*sin(3.14159*min(1.,k*1.02)); }
  else if(ty<2.5){ a=exp(-pow((r-.72)/(w*1.2),2.))*f*f*(.5+texture2D(tNoise,vU*.3).g)*smoothstep(1.,.85,r); }
  else { vec2 p=abs(vU); float h=max(p.x*.866+p.y*.5,p.y)/.88; a=(exp(-abs(h-1.)/w*7.)*1.5+exp(-abs(h-1.+w*.9)/w*12.)*.7)*f*step(h,1.1); }
  if(a<.004) discard; gl_FragColor=vec4(vC.rgb*a*vC.a,0.);${END}}`;

const DOME_VS = COMMON + `attribute vec4 rPos,rCol,rPar; varying vec3 vN,vW,vL; varying vec4 vC; varying float vK;
void main(){ float t=uTime-rPos.w,k=t/rCol.w; gl_Position=vec4(2.,2.,2.,1.); vN=vW=vL=vec3(0.,1.,0.); vC=vec4(0.); vK=0.; if(t<0.||k>=1.) return;
  float R=mix(rPar.x,rPar.y,1.-pow(1.-k,2.4)); vec3 p=rPos.xyz; if(rPar.w>-.5){ int f=int(rPar.w+.5); p=uP[f].xyz+rot(uQ[f],p); }
  vL=position; vN=position; vec3 w=p+position*R; vW=cameraPosition-w; vC=vec4(rCol.rgb,1.); vK=k; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const DOME_FS = `varying vec3 vN,vW,vL; varying vec4 vC; varying float vK; uniform sampler2D tNoise; uniform float uTime;
void main(){ float f=1.-abs(dot(normalize(vN),normalize(vW))), n=texture2D(tNoise,vL.xz*.4+vL.y*.3+uTime*.35).r;
  float a=(pow(f,5.)*1.5+pow(f,2.)*.25*smoothstep(.45,.75,n)+.35*exp(-abs(vL.y-.9+vK*1.7)*22.))*(1.-vK)*(1.-vK); a*=smoothstep(3.,14.,length(vW)); if(a<.003) discard; gl_FragColor=vec4(vC.rgb*a,0.);${END}}`;

// flames: one open cylinder per layer and thruster; uM = (nitro, throttle, boost, local)
const FLAME_VS = COMMON + `attribute vec4 fOff,fIdx; uniform vec3 uC0[${SHIPS}],uC1[${SHIPS}]; varying vec3 vN,vW,vA,vB; varying vec4 vF; varying float vZ;
void main(){ int s=int(fIdx.x+.5); vec4 m=uM[s]; float inner=fIdx.y, z=position.z, n=max(m.x,m.z*.75), on=uP[s].w; vA=vB=vN=vW=vec3(0.); vF=vec4(0.); vZ=z; gl_Position=vec4(2.,2.,2.,1.); if(on<.5) return;
  float fl=.92+.08*sin(uTime*91.+fIdx.z*9.)+.06*sin(uTime*57.+fIdx.z*5.), L=mix(.5+1.1*m.y,m.w>.5?4.:7.2,n)*fl*mix(1.,.62,inner)*fIdx.w;
  float dia=cos(z*mix(14.,24.,n)-.6), R=fOff.w*mix(.82,.4,inner)*(1.+.35*n*(1.-inner));
  float pr=(1.-z)*(.55+.45*pow(1.-z,.5))+.02; pr*=1.+n*.16*dia*(1.-z)+.3*n*smoothstep(0.,.12,z)*(1.-z);
  vec3 p=fOff.xyz+vec3(position.xy*R*pr,-z*L); p.xy+=vec2(sin(uTime*47.+z*9.+fIdx.z),cos(uTime*39.+z*8.))*.05*z*n;
  vec3 w=uP[s].xyz+rot(uQ[s],p); vN=rot(uQ[s],vec3(position.xy,.12)); vW=cameraPosition-w; vA=uC0[s]; vB=uC1[s]; vF=vec4(n,inner,m.y,m.w); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const FLAME_FS = `varying vec3 vN,vW,vA,vB; varying vec4 vF; varying float vZ; uniform float uTime; uniform sampler2D tNoise;
void main(){ float n=vF.x, f=abs(dot(normalize(vN),normalize(vW))), z=vZ; float body=pow(f,mix(1.7,1.1,vF.y))*pow(1.-z,1.35)*smoothstep(0.,.05,z+.02);
  float d=.5+.5*cos(z*mix(14.,24.,n)-.6); d=pow(d,5.); float tb=texture2D(tNoise,vec2(z*.7-uTime*2.6,f*.2+vF.y*.3)).r; float a=body*(.55+.75*tb)*mix(.35+.5*vF.z,1.15,n);
  vec3 c=mix(vB,vA,clamp(vF.y*.55+(1.-z)*.35+d*n*.5,0.,1.)); c*=1.05+n*(.35+d*1.7*(1.-z)); c+=vF.y*vA*(.4+n*d*1.3)*(1.-z); a*=mix(1.,.62,vF.w)*smoothstep(1.5,5.,length(vW)); gl_FragColor=vec4(c*a,0.);${END}}`;

// shield: dual of a subdivided icosahedron, so hexagons come straight from barycentrics (no poles, no texture)
const SHIELD_VS = COMMON + `attribute vec3 aB,aH; attribute float aS; varying vec3 vB,vH,vN,vW,vL,vCol; varying vec4 vS;
void main(){ int s=int(aS+.5); float e=uE[s].x; gl_Position=vec4(2.,2.,2.,1.); vB=vH=vN=vW=vL=vCol=vec3(0.); vS=vec4(0.); if(e<=0.||uP[s].w<.5) return;
  vec3 R=vec3(3.1,1.95,5.1)*(1.+.02*sin(uTime*9.)); vec3 w=uP[s].xyz+rot(uQ[s],position*R+vec3(0.,.1,0.)); vN=rot(uQ[s],normalize(position/R)); vW=cameraPosition-w; vL=position; vB=aB; vH=aH; vS=vec4(e,uE[s].w,uM[s].w,0.); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const SHIELD_FS = `varying vec3 vB,vH,vN,vW,vL,vCol; varying vec4 vS; uniform float uTime;
void main(){ float e=vS.x, m=max(vB.x,max(vB.y,vB.z)), lo=min(vB.x,min(vB.y,vB.z)), md=1.-m-lo, h=vB.x>=m?vH.x:(vB.y>=m?vH.y:vH.z); float ed=smoothstep(.11,.02,m-md);
  float f=pow(1.-abs(dot(normalize(vN),normalize(vW))),2.6), hit=max(0.,vS.y); float grow=smoothstep(0.,.3,4.99-e+.35);
  float tw=pow(.5+.5*sin(uTime*2.4+h*40.),8.), sweep=exp(-abs(vL.z-1.6+fract(uTime*.45)*3.2)*7.);
  float a=f*(.55+.5*ed)+ed*(.05+.35*sweep+hit*.9)+tw*.07+hit*.22*h+sweep*.05; a*=mix(1.,.45+.4*f,vS.z);
  if(e<1.2){ float fl=step(.38,fract(sin(floor(uTime*24.)*12.9898)*43758.5)); a*=mix(fl,1.,smoothstep(.2,1.2,e))*step(h,e*1.4+.25)*.75; }
  if(!gl_FrontFacing) a*=.4; a*=smoothstep(.0,.15,e); if(a<.004) discard; vec3 c=mix(vec3(.05,.5,1.6),vec3(.7,2.1,2.8),clamp(f*.7+ed*.35+hit,0.,1.)); c=mix(c,vec3(2.6,.7,.35),smoothstep(1.2,.0,e)*.7); gl_FragColor=vec4(c*a,0.);${END}}`;

const PHASE_VS = COMMON + `attribute vec4 aG; varying vec3 vN,vW,vL; varying vec4 vS;
void main(){ int s=int(aG.x+.5); float e=uE[s].y; gl_Position=vec4(2.,2.,2.,1.); vN=vW=vL=vec3(0.,1.,0.); vS=vec4(0.); if(e<=0.||uP[s].w<.5) return;
  float g=aG.y, st=floor(uTime*14.+g*3.), j=h1(st+g*7.)-.5, in1=smoothstep(0.,.35,e); vec3 p=position*(.96+.05*g);
  float sl=floor(position.y*7.+position.z*1.3); p.x+=(h1(sl+st*3.)-.5)*step(.82,h1(sl*1.7+st))*1.5; // sliced glitch displacement
  p+=vec3((g-1.)*(.3+.5*abs(sin(uTime*3.1)))*in1+j*.18,.12*g,-g*.55*in1); vec3 w=uP[s].xyz+rot(uQ[s],p); vN=rot(uQ[s],normal); vW=cameraPosition-w; vL=p; vS=vec4(e,g,st,uM[s].w); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
const PHASE_FS = `varying vec3 vN,vW,vL; varying vec4 vS; uniform float uTime;
void main(){ float f=1.-abs(dot(normalize(vN),normalize(vW))), sc=.5+.5*sin(vL.y*46.-uTime*20.), sw=exp(-abs(vL.z+4.5-fract(uTime*.9+vS.y*.33)*9.)*2.6);
  vec3 c=vS.y<.5?vec3(1.5,.25,2.3):(vS.y<1.5?vec3(.7,.55,2.6):vec3(.15,1.3,2.3)); float a=(pow(f,2.2)*.5+.03)*(.3+.7*sc)+sw*.45*f; a*=.75+.25*step(.3,fract(sin(vS.z*7.7)*999.)); a*=smoothstep(0.,.4,vS.x)*mix(1.,.8,vS.w); if(a<.004) discard; gl_FragColor=vec4(c*a,0.);${END}}`;

const TRAIL_VS = `attribute vec4 tP; attribute vec4 tT; attribute vec4 tC; varying vec4 vC; varying vec3 vU; // tP xyz,u  tT tangent,side*(style+1)  tC rgb,width
void main(){ float sd=sign(tT.w); vec4 mv=viewMatrix*vec4(tP.xyz,1.); vec3 tv=(viewMatrix*vec4(tT.xyz,0.)).xyz, s=cross(normalize(tv+vec3(0.,0.,1e-5)),normalize(mv.xyz)); float L=length(s); s=s/max(L,.04);
  float w=max(tC.w,-mv.z*.0016); mv.xyz+=s*sd*w; vU=vec3(tP.w,sd,abs(tT.w)-1.); vC=vec4(tC.rgb,smoothstep(4.5,11.,-mv.z)*tC.w/w); gl_Position=projectionMatrix*mv; }`;
const TRAIL_FS = `varying vec4 vC; varying vec3 vU; uniform float uTime; uniform sampler2D tNoise;
void main(){ float u=clamp(vU.x,0.,1.), v=abs(vU.y), st=floor(vU.z+.5), f=pow(1.-u,1.6), a; vec3 c=vC.rgb; float g=pow(max(0.,1.-v),2.), n=texture2D(tNoise,vec2(u*1.3-uTime*1.4,vU.y*.18+.5)).r;
  if(st<.5){ a=(g*.5+smoothstep(.3,.0,v)*.75)*(.6+.8*n); c=mix(c,vec3(1.6),smoothstep(.22,.0,v)*.4*f); }
  else if(st<1.5){ a=smoothstep(.2,.02,abs(v-.62))*1.1+g*.12; c=mix(c,vec3(1.4),smoothstep(.08,.0,abs(v-.62))*.4*f); }
  else if(st<2.5){ float p=fract(u*5.-uTime*3.2); p=pow(1.-abs(p*2.-1.),3.); a=smoothstep(.12,.0,v)*.5+smoothstep(.25+.7*p,.0,v)*p*1.3; }
  else if(st<3.5){ vec3 h=.5+.5*cos(6.2831*(vU.y*.42+u*.7-uTime*.5+vec3(0.,.33,.67))); c=h*h*2.2; a=smoothstep(1.,.75,v)*.7; }
  else { a=g*smoothstep(u*.9-.15,u*.9+.35,n)*.8; c=mix(c,vec3(.8),.35); }
  a*=f*vC.a*smoothstep(0.,.03,u+.012); if(a<.003) discard; gl_FragColor=vec4(c*a,0.);${END}}`;

const STREAK_VS = `attribute vec4 sR; uniform vec3 uCam,uDir,uUp; uniform float uDist,uAmt,uLen; uniform vec3 uCol; varying vec2 vU; varying vec4 vC;
void main(){ vU=position.xy; vec3 r=normalize(cross(uDir,uUp)), u=cross(r,uDir); float a=sR.x*6.2832, R=8.+sR.y*sR.y*20.; R*=1.+.25*max(0.,-sin(a)); float z=mod(sR.z*150.-uDist*(.8+.4*sR.w),150.)-15.;
  vec3 o=r*cos(a)*R+u*sin(a)*R; vec3 p=uCam+o+uDir*(z+position.y*uLen*(.6+sR.w)); vec3 sd=normalize(cross(uDir,o+uDir*z)); p+=sd*position.x*(.018+.02*sR.w+max(0.,z)*.00055);
  vC=vec4(mix(uCol,vec3(1.),.45),uAmt*smoothstep(135.,60.,z)*smoothstep(-10.,8.,z)*(.3+.7*sR.w)); gl_Position=uAmt<.01?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.); }`;
const STREAK_FS = `varying vec2 vU; varying vec4 vC; void main(){ float a=(1.-abs(vU.x))*(1.-vU.y*vU.y)*vC.a; gl_FragColor=vec4(vC.rgb*a,0.);${END}}`;

function noiseTex() { // two octave-summed, tileable value noise fields
  const S = 128, d = new Uint8Array(S * S * 4), f = [];
  for (let c = 0; c < 2; c++) {
    const o = new Float32Array(S * S); let amp = 1, tot = 0;
    for (let g = 4; g <= 32; g *= 2) {
      const r = new Float32Array(g * g).map(Math.random); tot += amp;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const X = x * g / S, Y = y * g / S, i = X | 0, j = Y | 0, a = X - i, b = Y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), k = (i + 1) % g, l = (j + 1) % g; o[y * S + x] += amp * ((r[j * g + i] * (1 - u) + r[j * g + k] * u) * (1 - v) + (r[l * g + i] * (1 - u) + r[l * g + k] * u) * v); }
      amp *= .55;
    }
    f.push(o.map(v => Math.min(1, Math.max(0, (v / tot - .5) * 1.7 + .5))));
  }
  for (let i = 0; i < S * S; i++) { d[i * 4] = f[0][i] * 255; d[i * 4 + 1] = f[1][i] * 255; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
// stylised hull for the phase ghosts (nose +Z)
function hullGeo() {
  const g = new THREE.BufferGeometry(), P = [[0, 0, 4], [.55, .25, 1.2], [.55, .62, -.6], [.4, .4, -3.4], [1.85, -.2, -3.3], [1.2, -.25, -1.7], [.6, -.35, 1], [.5, -.45, -3.4]], m = P.map(p => [-p[0], p[1], p[2]]), o = [];
  const F = [[0, 6, 1], [1, 6, 5], [1, 5, 2], [2, 5, 4], [2, 4, 3], [6, 7, 5], [5, 7, 4], [3, 4, 7]];
  for (const f of F) { for (const i of f) o.push(...P[i]); for (const i of [f[0], f[2], f[1]]) o.push(...m[i]); }
  const quad = (a, b, c, d) => o.push(...a, ...b, ...c, ...a, ...c, ...d); quad(P[1], P[2], m[2], m[1]); quad(P[2], P[3], m[3], m[2]); quad(P[3], P[7], m[7], m[3]); quad(P[6], m[6], m[7], P[7]); o.push(...P[0], ...P[1], ...m[1], ...P[0], ...m[6], ...P[6]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(o, 3)); g.computeVertexNormals(); return g;
}

export class FX {
  constructor(scene, Q = {}) {
    this.scene = scene; this.Q = Q; this.t = 1; this.ships = []; this.slots = new Array(SHIPS).fill(null); this.k = Q.particles ?? 1;
    const group = this.group = new THREE.Group(); group.name = 'fx'; group.userData.noAO = true; scene.add(group);
    const V4 = () => Array.from({ length: SHIPS }, () => new THREE.Vector4(0, 0, 0, 0)), C3 = () => Array.from({ length: SHIPS }, () => new THREE.Color(0));
    const tex = this.tex = noiseTex();
    this.u = { uTime: { value: 1 }, uP: { value: V4() }, uQ: { value: V4() }, uE: { value: V4() }, uM: { value: V4() }, uC0: { value: C3() }, uC1: { value: C3() }, tNoise: { value: tex }, uCamVel: { value: V() } };
    this.mats = []; this.geos = [];
    const mat = (vs, fs, o = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide, ...o }); m.uniforms = o.uniforms || this.u; this.mats.push(m); return m; };
    const add = (geo, m, order) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; o.renderOrder = order; o.userData.noAO = true; o.matrixAutoUpdate = false; group.add(o); this.geos.push(geo); return o; };
    const quad = new THREE.BufferGeometry(); quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]); this.geos.push(quad);

    this.parts = new Pool(quad, ['aPos', 'aVel', 'aAcc', 'aCol', 'aPar', 'aMis'], Math.round(700 + 3300 * this.k)); this.partMesh = add(this.parts.geo, mat(PART_VS, PART_FS), 30);
    this.rings = new Pool(quad, ['rPos', 'rQ', 'rCol', 'rPar', 'rVel'], 72); this.ringMesh = add(this.rings.geo, mat(RING_VS, RING_FS), 28);
    const sph = new THREE.IcosahedronGeometry(1, this.k > .6 ? 10 : 6); sph.deleteAttribute('normal'); sph.deleteAttribute('uv'); this.geos.push(sph);
    this.domes = new Pool(sph, ['rPos', 'rCol', 'rPar'], 6); this.domeMesh = add(this.domes.geo, mat(DOME_VS, DOME_FS), 27);

    // flames
    const cyl = new THREE.CylinderGeometry(1, 1, 1, this.k > .5 ? 14 : 8, this.k > .5 ? 14 : 8, true); cyl.rotateX(Math.PI / 2); cyl.translate(0, 0, .5);
    const fg = this.flameGeo = new THREE.InstancedBufferGeometry(); fg.index = cyl.index; fg.setAttribute('position', cyl.attributes.position); this.FN = SHIPS * 4 * 2;
    fg.setAttribute('fOff', this.fOff = new THREE.InstancedBufferAttribute(new Float32Array(this.FN * 4), 4)); fg.setAttribute('fIdx', this.fIdx = new THREE.InstancedBufferAttribute(new Float32Array(this.FN * 4), 4)); fg.instanceCount = 0;
    this.flameMesh = add(fg, mat(FLAME_VS, FLAME_FS), 24);

    // shield bubbles: one instance per slot
    const ico = new THREE.IcosahedronGeometry(1, 4), n = ico.attributes.position.count, P = ico.attributes.position, sg = new THREE.InstancedBufferGeometry(), B = new Float32Array(n * 3), Hh = new Float32Array(n * 3);
    const hs = i => { const s = Math.sin(Math.round(P.getX(i) * 500) * 12.9898 + Math.round(P.getY(i) * 500) * 78.233 + Math.round(P.getZ(i) * 500) * 37.719) * 43758.5453; return s - Math.floor(s); };
    for (let i = 0; i < n; i++) { B[i * 3 + i % 3] = 1; const b = i - i % 3; Hh[i * 3] = hs(b); Hh[i * 3 + 1] = hs(b + 1); Hh[i * 3 + 2] = hs(b + 2); }
    sg.setAttribute('position', P); sg.setAttribute('aB', new THREE.BufferAttribute(B, 3)); sg.setAttribute('aH', new THREE.BufferAttribute(Hh, 3)); sg.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(SHIPS).map((_, i) => i), 1)); sg.instanceCount = SHIPS;
    this.shieldMesh = add(sg, mat(SHIELD_VS, SHIELD_FS), 25);
    const hg = hullGeo(), pg = new THREE.InstancedBufferGeometry(), G = new Float32Array(SHIPS * 3 * 4); pg.setAttribute('position', hg.attributes.position); pg.setAttribute('normal', hg.attributes.normal);
    for (let i = 0; i < SHIPS * 3; i++) { G[i * 4] = i / 3 | 0; G[i * 4 + 1] = i % 3; } pg.setAttribute('aG', new THREE.InstancedBufferAttribute(G, 4)); pg.instanceCount = SHIPS * 3;
    this.phaseMesh = add(pg, mat(PHASE_VS, PHASE_FS), 26);

    // trails: two ribbons per ship in one buffer
    const NT = SHIPS * 2, nv = NT * TRAIL_N * 2, tg = this.trailGeo = new THREE.BufferGeometry(), idx = [];
    for (let r = 0; r < NT; r++) for (let i = 0; i < TRAIL_N - 1; i++) { const a = (r * TRAIL_N + i) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    tg.setIndex(idx); this.trailA = new Float32Array(nv * 12); this.trailBuf = new THREE.InterleavedBuffer(this.trailA, 12); this.trailBuf.setUsage(THREE.DynamicDrawUsage);
    ['tP', 'tT', 'tC'].forEach((k, i) => tg.setAttribute(k, new THREE.InterleavedBufferAttribute(this.trailBuf, 4, i * 4))); this.trailMesh = add(tg, mat(TRAIL_VS, TRAIL_FS), 22);

    // speed streaks
    const ns = Math.round(30 + 110 * this.k), kg = new THREE.InstancedBufferGeometry(), R = new Float32Array(ns * 4).map(Math.random); kg.index = quad.index; kg.setAttribute('position', quad.attributes.position); kg.setAttribute('sR', new THREE.InstancedBufferAttribute(R, 4)); kg.instanceCount = ns;
    this.su = { uCam: { value: V() }, uDir: { value: new THREE.Vector3(0, 0, 1) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uDist: { value: 0 }, uAmt: { value: 0 }, uLen: { value: 4 }, uCol: { value: new THREE.Color('#9fe8ff') } };
    this.streakMesh = add(kg, mat(STREAK_VS, STREAK_FS, { uniforms: this.su }), 20); this.streakMesh.visible = false;
    this._cam = V(); this._hasCam = false; this._flat = 0;
  }
  setStreakColor(c) { this.su.uCol.value.set(c); }

  // ---- ships -------------------------------------------------------------------------------------------------------------
  addShip(ship, thrusters = []) {
    this.removeShip(ship); const slot = this.slots.indexOf(null); if (slot < 0) return;
    const th = thrusters.length ? thrusters : [{ pos: new THREE.Vector3(.9, 0, -3.7), radius: .4 }, { pos: new THREE.Vector3(-.9, 0, -3.7), radius: .4 }];
    // ribbons come from the outermost pair
    const s = [...th].sort((a, b) => a.pos.x - b.pos.x), tr = [s[0], s[s.length - 1]];
    const r = { ship, slot, th, tr, hist: tr.map(() => new Float32Array(TRAIL_N * 4)), count: 0, acc: 0, last: V(), ready: false, em: 0, hit: 0, nit: 0, bst: 0, shield: 0, gt: 0, stt: 0, pht: 0, arc: 0, look: null, wasSh: false };
    this.slots[slot] = r; this.ships.push(r); this._look(r); this._flames();
  }
  _look(r) { const l = r.ship.look || {}; r.look = l; r.glow = new THREE.Color(l.glow || r.ship.color || '#19e3ff'); r.glowKey = l.glow; r.nf = l.nitroFx || 0; }
  _flames() {
    let n = 0; const o = this.fOff.array, d = this.fIdx.array;
    for (const r of this.ships) for (let i = 0; i < Math.min(4, r.th.length); i++) for (let k = 0; k < 2; k++) {
      if (n >= this.FN) break; const t = r.th[i], big = Math.min(1.25, .6 + (t.radius || .4)); o.set([t.pos.x, t.pos.y, t.pos.z, t.radius || .4], n * 4); d.set([r.slot, k, i * 1.7 + r.slot, big], n * 4); n++;
    }
    this.flameGeo.instanceCount = n; this.fOff.needsUpdate = this.fIdx.needsUpdate = true;
  }
  removeShip(ship) {
    const i = this.ships.findIndex(r => r.ship === ship || r.ship.id === ship.id && r.ship.id !== undefined); if (i < 0) return;
    const r = this.ships[i]; this.ships.splice(i, 1); this.slots[r.slot] = null; this.u.uP.value[r.slot].w = 0; this.u.uE.value[r.slot].set(0, 0, 0, 0); this._zeroTrail(r.slot); this._flames();
  }
  _zeroTrail(slot) { this.trailA.fill(0, slot * 2 * TRAIL_N * 24, (slot + 1) * 2 * TRAIL_N * 24); this.trailBuf.needsUpdate = true; }
  _rec(ship) { if (ship) for (const r of this.ships) if (r.ship === ship || r.ship.id === ship.id) return r; return null; }

  // ---- spawning ----------------------------------------------------------------------------------------------------------
  // p,v world (or ship-local if follow>=0); acc along vector a (may be null)
  part(type, p, vx, vy, vz, life, c, k, add, s0, s1, { drag = 0, ax = 0, ay = 0, az = 0, rot = rnd(6.28), spin = 0, stretch = 0, follow = -1, delay = 0 } = NONE) {
    const P = this.parts, i = P.next(), a = P.a, b = this.t + delay; if (b + life > P.until) P.until = b + life;
    a[i] = p.x; a[i + 1] = p.y; a[i + 2] = p.z; a[i + 3] = b; a[i + 4] = vx; a[i + 5] = vy; a[i + 6] = vz; a[i + 7] = life; a[i + 8] = ax; a[i + 9] = ay; a[i + 10] = az; a[i + 11] = drag;
    a[i + 12] = c.r * k; a[i + 13] = c.g * k; a[i + 14] = c.b * k; a[i + 15] = add; a[i + 16] = s0; a[i + 17] = s1; a[i + 18] = rot; a[i + 19] = spin; a[i + 20] = type; a[i + 21] = stretch; a[i + 22] = follow; a[i + 23] = Math.random();
  }
  ring(type, p, n, r0, r1, w, life, c, k, follow = -1, v = null, delay = 0) {
    const P = this.rings, i = P.next(), a = P.a, b = this.t + delay; if (b + life > P.until) P.until = b + life; q1.setFromUnitVectors(YUP, n);
    a[i] = p.x; a[i + 1] = p.y; a[i + 2] = p.z; a[i + 3] = b; a[i + 4] = q1.x; a[i + 5] = q1.y; a[i + 6] = q1.z; a[i + 7] = q1.w; a[i + 8] = c.r * k; a[i + 9] = c.g * k; a[i + 10] = c.b * k; a[i + 11] = life;
    a[i + 12] = r0; a[i + 13] = r1; a[i + 14] = w; a[i + 15] = type; a[i + 16] = v ? v.x : 0; a[i + 17] = v ? v.y : 0; a[i + 18] = v ? v.z : 0; a[i + 19] = follow;
  }
  dome(p, r0, r1, life, c, k, follow = -1) {
    const P = this.domes, i = P.next(), a = P.a; if (this.t + life > P.until) P.until = this.t + life;
    a[i] = p.x; a[i + 1] = p.y; a[i + 2] = p.z; a[i + 3] = this.t; a[i + 4] = c.r * k; a[i + 5] = c.g * k; a[i + 6] = c.b * k; a[i + 7] = life; a[i + 8] = r0; a[i + 9] = r1; a[i + 10] = 0; a[i + 11] = follow;
  }
  // burst helpers work in world space: `d` main direction, `sp` spread 0..1, `base` inherited velocity
  _sparks(n, p, d, speed, sp, base, c, k, life = .6, size = .05, g = 22, stretch = .028) {
    OPT.drag = 1.6; OPT.ax = -nrm.x * g; OPT.ay = -nrm.y * g; OPT.az = -nrm.z * g; OPT.stretch = stretch; OPT.follow = -1; OPT.spin = 0; OPT.rot = 0; OPT.delay = 0;
    for (n = Math.ceil(n * this.k); n-- > 0;) { const s = speed * (.25 + Math.random() * .9); this.part(SPARK, p, (d.x + sgn() * sp) * s + base.x, (d.y + sgn() * sp) * s + base.y, (d.z + sgn() * sp) * s + base.z, life * rnd(1, .4), c, k * rnd(1.3, .6), 1, size * rnd(1.4, .6), size * .5, OPT); }
  }
  _smoke(n, p, speed, base, c, s0, s1, life, add = 0, up = 0) {
    OPT.drag = 2.6; OPT.ax = nrm.x * up; OPT.ay = nrm.y * up; OPT.az = nrm.z * up; OPT.stretch = 0; OPT.follow = -1; OPT.delay = 0;
    for (n = Math.ceil(n * this.k); n-- > 0;) { OPT.rot = rnd(6.28); OPT.spin = sgn() * .9; const f = 1 - Math.abs(nrm.x); // spread mostly in the surface plane
      v4.set(sgn(), sgn(), sgn()); v4.addScaledVector(nrm, -v4.dot(nrm) * .85); this.part(SMOKE, p, v4.x * speed + base.x, v4.y * speed + base.y, v4.z * speed + base.z, life * rnd(1.1, .6), c, rnd(1.1, .7), add, s0 * rnd(1.3, .7), s1 * rnd(1.2, .7), OPT); }
  }
  _local(type, x, y, z, vx, vy, vz, life, c, k, s0, s1, slot, stretch = 0, delay = 0, drag = 0) { v4.set(x, y, z); OPT.drag = drag; OPT.ax = OPT.ay = OPT.az = 0; OPT.stretch = stretch; OPT.follow = slot; OPT.rot = 0; OPT.spin = 0; OPT.delay = delay; this.part(type, v4, vx, vy, vz, life, c, k, 1, s0, s1, OPT); }

  emit(kind, o = {}) {
    const ship = o.ship || null, r = this._rec(ship), sl = r ? r.slot : -1, loc = ship && ship.isLocal, pw = Math.min(2, o.power ?? 1), k = this.k;
    const p = v1.copy(o.pos || (ship ? ship.rpos || ship.pos : ORIGIN)), q = ship && (ship.rquat || ship.quat);
    if (o.normal) nrm.copy(o.normal).normalize(); else if (q) nrm.set(0, 1, 0).applyQuaternion(q); else nrm.set(0, 1, 0);
    const base = v2.set(0, 0, 0); if (o.vel) base.copy(o.vel); else if (ship && ship.vel) base.copy(ship.vel);
    const col = c1.set(o.color || DEF[kind] || '#ffffff'), dim = loc ? .6 : 1;
    switch (kind) {
      case 'spark': // continuous scrape contact
        base.multiplyScalar(.55); c2.set(o.color || '#ffb35a'); v3.copy(nrm).multiplyScalar(.5); this._sparks(7 * pw, p, v3, 17, .75, base, c2, 3.2, .5, .045); break;
      case 'collision': {
        if (r && ship.fx && ship.fx.shield > 0) { r.hit = 1; col.set('#5fe0ff'); }
        base.multiplyScalar(.6); v3.copy(nrm); this._sparks(34 * pw, p, v3, 30, .85, base, c2.set('#ffc070'), 4, .75, .06); this._sparks(12 * pw, p, v3, 14, 1, base, col, 3, .5, .08);
        OPT.drag = 1; OPT.ax = OPT.ay = OPT.az = 0; OPT.stretch = 0; OPT.follow = -1; OPT.spin = 0; OPT.rot = .3; OPT.delay = 0;
        this.part(FLARE, p, base.x, base.y, base.z, .16, c2.set('#ffe2b8'), 4 * dim, 1, 1.4 * pw, 3.2 * pw, OPT); this._smoke(5 * pw, p, 5, base, c2.set('#3a3d46'), .5, 2.2, .7);
        this.ring(R_SHOCK, p, nrm, .3, 3.4 * pw, .5, .28, col, 1.6, -1, base); break; }
      case 'dust': base.multiplyScalar(.45); this._smoke(5 * pw, p, 5, base, c2.set(o.color || '#6d7a8c').multiplyScalar(.45), .5, 2.6, .8); break;
      case 'land': case 'perfect': {
        const pf = kind === 'perfect'; p.addScaledVector(nrm, o.pos ? .15 : -.75); base.multiplyScalar(.82); 
        this._smoke(14 * pw, p, 14, base, c2.set('#7e8da3').multiplyScalar(.38), .7, 3.2, .85); v3.set(0, 0, 0).addScaledVector(nrm, .25); this._sparks(22 * pw, p, v3, 20, .8, base, pf ? col : c2.set('#ffc27a'), 3.2, .55, .05);
        this.ring(R_SHOCK, p, nrm, 1, 8 * pw, 1, .5, pf ? col : c2.set('#9fd8ff'), 1.3 * dim, -1, base);
        if (pf) { this.ring(R_TECH, p, nrm, 2, 7, .7, .7, col, 2 * dim, -1, base); this.ring(R_HEX, p, nrm, 1, 11, .9, .75, c2.set('#ffffff'), 1 * dim, -1, base, .08); if (sl >= 0) for (let i = 0; i < 22 * k; i++) { const a = rnd(6.28), R = rnd(3.4, 1.8); this._local(SPARK, Math.cos(a) * R, -.6, Math.sin(a) * R * 1.5, 0, rnd(12, 5), 0, rnd(.6, .3), col, 2.2, .05, .02, sl, .06); } }
        break; }
      case 'shockwave': {
        const fp = sl >= 0 ? ORIGIN : p, n = sl >= 0 ? YUP : nrm; 
        this.dome(fp, 2, 36, .7, col, 1.5 * dim, sl); this.ring(R_SHOCK, fp, n, 2, 42, 4, .75, col, 2.2 * dim, sl); this.ring(R_SHOCK, fp, n, 1, 30, .9, .55, c2.set('#ffd0f4'), .75 * dim, sl, null, .09); this.ring(R_HEX, fp, n, 2, 24, 1.4, .5, col, 1.3 * dim, sl, null, .04);
        for (let i = 0; i < 9 * k + 3; i++) { const a = rnd(6.28), L = rnd(9, 5); OPT.drag = 0; OPT.ax = OPT.ay = OPT.az = 0; OPT.stretch = 0; OPT.follow = sl; OPT.delay = rnd(.16); OPT.rot = OPT.spin = 0; v3.set(Math.cos(a) * 3, 0, Math.sin(a) * 4).add(fp); this.part(ARC, v3, Math.cos(a) * L, rnd(2.5, -.3), Math.sin(a) * L, .22, col, 2.2 * dim, 1, .6, .6, OPT); }
        base.multiplyScalar(.9); v3.set(0, 0, 0); this._sparks(46, p, v3, 62, 1, base, col, 3, .7, .07, 2); break; }
      case 'shield':
        if (sl >= 0) { r.hit = Math.max(r.hit, .9); this.ring(R_HEX, ORIGIN, YUP, 6.5, 3.2, .6, .4, col, 1.5 * dim, sl); for (let i = 0; i < 26 * k; i++) { const a = rnd(6.28), b = sgn(), h = Math.sqrt(1 - b * b), x = Math.cos(a) * h, z = Math.sin(a) * h; this._local(HEX, x * 6.4, b * 4, z * 9, -x * 11, -b * 7, -z * 14, .32, col, 1.8, .32, .1, sl, 0, rnd(.1)); } } break;
      case 'phase':
        this.ring(R_TECH, sl >= 0 ? ORIGIN : p, sl >= 0 ? ZF : nrm, 4.6, 1.6, .5, .4, col, 2 * dim, sl); if (sl >= 0) for (let i = 0; i < 34 * k; i++) this._local(SCAN, sgn() * 2.4, sgn() * .6, sgn() * 4, 0, rnd(5, 1), -3, rnd(.5, .2), Math.random() < .5 ? col : c2.set('#39d5ff'), 2.2, .035, .02, sl, 0, rnd(.15)); break;
      case 'gravity':
        if (sl >= 0) { for (let i = 0; i < 5; i++) this.ring(R_TECH, v3.set(0, -2.2, 0), YUP, 4.6, 2, .5, .55, col, 1.8 * dim, sl, v4.set(0, 9, 0), i * .09); this._column(r, 30, col); } this._groundRing(p, base, col, 1.6 * dim); break;
      case 'stabil':
        if (sl >= 0) { this.ring(R_TECH, v3.set(0, -.75, 0), YUP, 8, 2.8, .5, .45, col, 1.9 * dim, sl); this.ring(R_SHOCK, v3, YUP, 7, 3, .5, .4, col, 1.2 * dim, sl, null, .1); this._lines(r, 22, col); } break;
      case 'nitro': { // ignition: back-blast rings perpendicular to the thrust axis
        const nc = NITRO[r ? r.nf : 0]; if (sl >= 0) { for (const t of r.tr) { this.ring(R_SHOCK, v3.copy(t.pos).setZ(t.pos.z - .3), ZF, .3, loc ? 1.1 : 2.1, .35, .26, nc[1], 1.9 * dim, sl, v4.set(0, 0, -14)); this._local(FLARE, t.pos.x, t.pos.y, t.pos.z - .2, 0, 0, 0, .18, nc[0], 3 * dim, 1, 2.2, sl); } }
        if (q) { v3.set(0, 0, -1).applyQuaternion(q); p.addScaledVector(v3, 3.8); this._sparks(20, p, v3, 26, .35, base, nc[0], 3, .4, .05, 0); } break; }
      case 'boost': {
        const fp = v3.set(0, -.4, 0); if (sl >= 0) { for (let i = 0; i < 3; i++) this.ring(R_HEX, fp.set(0, .1, 6 - i * 1.5), ZF, 1.6, 4.2 - i * .4, .5, .34, col, 1.5 * dim, sl, v4.set(0, 0, -34), i * .055); for (let i = 0; i < 30 * k; i++) { const a = rnd(6.28), R = rnd(3.4, 2.2); this._local(SPARK, Math.cos(a) * R, Math.sin(a) * R * .5 - .1, rnd(6, 2), 0, 0, -rnd(70, 35), rnd(.32, .16), Math.random() < .3 ? c2.set('#ffffff') : col, 2.6, .045, .02, sl, .035, rnd(.12)); } }
        else { this.ring(R_HEX, p, nrm, 1, 6, .6, .4, col, 2, -1, base); this._sparks(20, p, nrm, 24, .6, base, col, 3); } break; }
      case 'ring': { // collected: the ring shatters where it stood (default plane faces the ship)
        if (!o.normal && q) nrm.set(0, 0, 1).applyQuaternion(q); const R = (o.radius || 6); base.multiplyScalar(.35); this.ring(R_SHOCK, p, nrm, R * .9, R * 1.6, .7, .45, col, 1.7 * dim, -1, base); this.ring(R_TECH, p, nrm, R, R * 1.35, .5, .5, c2.set('#ffffff'), .7 * dim, -1, base);
        v3.set(0, 1, 0); if (Math.abs(nrm.y) > .9) v3.set(1, 0, 0); v3.cross(nrm).normalize(); const w = v4b.crossVectors(nrm, v3); OPT.stretch = .03; OPT.follow = -1; OPT.delay = 0; OPT.drag = 1.4; OPT.ax = OPT.ay = OPT.az = 0;
        for (let i = 0; i < 44 * k; i++) { const a = rnd(6.28), x = Math.cos(a), y = Math.sin(a), s = rnd(16, 4), t = i % 4 ? SPARK : HEX; OPT.stretch = t === HEX ? 0 : .03; OPT.rot = a; OPT.spin = 5; v4.copy(p).addScaledVector(v3, x * R).addScaledVector(w, y * R); this.part(t, v4, (v3.x * x + w.x * y) * s + base.x, (v3.y * x + w.y * y) * s + base.y, (v3.z * x + w.z * y) * s + base.z, rnd(.8, .4), col, 2.6, 1, t === HEX ? .28 : .07, .05, OPT); }
        break; }
      case 'explosion':
        base.multiplyScalar(.35); v3.copy(nrm).multiplyScalar(.4); this._sparks(80 * pw, p, v3, 42, 1, base, c2.set('#ffb45c'), 4.5, 1.1, .08); this._sparks(30 * pw, p, v3, 22, 1, base, col, 3.5, .9, .1);
        this._smoke(10 * pw, p, 13, base, c2.set('#ff7a22').multiplyScalar(3), 1.2, 5, .5, 1); this._smoke(16 * pw, p, 12, base, c2.set('#1c1b20'), 1.5, 7, 1.5, 0, 6);
        OPT.drag = 1; OPT.ax = OPT.ay = OPT.az = OPT.stretch = 0; OPT.follow = -1; OPT.spin = 0; OPT.rot = 0; OPT.delay = 0; this.part(FLARE, p, base.x, base.y, base.z, .3, c2.set('#ffd9a0'), 6, 1, 4 * pw, 11 * pw, OPT);
        this.dome(p, 1, 13 * pw, .5, c2.set('#ff9a4a'), 1.8); this.ring(R_SHOCK, p, nrm, 1, 17 * pw, 2, .6, c2.set('#ffb070'), 2.2, -1, base); break;
      case 'respawn':
        if (sl >= 0) { r.ready = false; for (let i = 0; i < 4; i++) this.ring(R_TECH, v3.set(0, 3.4, 0), YUP, 3.6, 3.9, .45, .6, col, 1.8 * dim, sl, v4.set(0, -7.5, 0), i * .13); this.ring(R_SHOCK, v3.set(0, -.7, 0), YUP, 1, 7, .9, .5, col, 1.6 * dim, sl, null, .5);
          for (let i = 0; i < 70 * k; i++) { const x = sgn() * 2, z = sgn() * 3.8; this._local(i % 3 ? SCAN : HEX, x, rnd(5, 2), z, 0, -7, 0, rnd(.6, .35), i % 5 ? col : c2.set('#ffffff'), 1.9, i % 3 ? .03 : .16, .03, sl, 0, rnd(.5)); } }
        else this._groundRing(p, base, col, 2); break;
    }
  }
  _groundRing(p, base, c, k) { v3.copy(p).addScaledVector(nrm, -.8); v4.copy(base).multiplyScalar(.6); this.ring(R_SHOCK, v3, nrm, 1.5, 11, 1.4, .6, c, k, -1, v4); }
  _column(r, n, c) { for (n = Math.ceil(n * this.k); n-- > 0;) { const a = rnd(6.28), R = rnd(3.6, 2.4); this._local(SPARK, Math.cos(a) * R, rnd(-.4, -2), Math.sin(a) * R, -Math.sin(a) * 5, rnd(15, 7), Math.cos(a) * 5, rnd(.55, .3), c, 2.1, .05, .02, r.slot, .045, rnd(.2)); } }
  _lines(r, n, c) { for (n = Math.ceil(n * this.k); n-- > 0;) { const a = rnd(6.28), x = Math.cos(a), z = Math.sin(a) * 1.35, R = rnd(8, 5.5), T = rnd(.36, .24), s = (R - 2.3) / T; this._local(SPARK, x * R, -.85, z * R, -x * s, 1.2, -z * s, T, c, 2, .05, .03, r.slot, .05, rnd(.12)); } }

  // ---- per frame ---------------------------------------------------------------------------------------------------------
  update(dt, time, camera) {
    dt = Math.min(dt, .1); this.t += dt; const t = this.t, U = this.u; U.uTime.value = t; let sh = false, ph = false, tm = null;
    for (const r of this.ships) {
      const s = r.ship, p = s.rpos || s.pos, q = s.rquat || s.quat, i = r.slot, fx = s.fx || NOFX, spd = s.speed || 0, L = s.isLocal ? 1 : 0;
      if ((s.look && (s.look !== r.look || s.look.glow !== r.glowKey || (s.look.nitroFx || 0) !== r.nf))) this._look(r);
      const hidden = s.eliminated && s.hidden; U.uP.value[i].set(p.x, p.y, p.z, hidden ? 0 : 1); U.uQ.value[i].set(q.x, q.y, q.z, q.w);
      const kf = 1 - Math.exp(-dt * 11); r.nit += ((s.nitro ? 1 : 0) - r.nit) * kf; r.bst += (Math.min(1, s.boost || 0) - r.bst) * kf; r.hit *= Math.exp(-dt * 5);
      U.uM.value[i].set(r.nit, s.throttle || 0, r.bst, L); U.uE.value[i].set(fx.shield > 0 ? fx.shield : 0, fx.phase > 0 ? fx.phase : 0, 0, r.hit);
      const nc = NITRO[r.nf] || NITRO[0]; U.uC0.value[i].copy(r.glow).lerp(nc[0], r.nit); U.uC1.value[i].copy(r.glow).lerp(nc[1], r.nit);
      sh = sh || fx.shield > 0; ph = ph || fx.phase > 0;
      if (r.shield > 0 && !(fx.shield > 0)) { c1.set('#5fe0ff'); for (let n = 0; n < 20 * this.k; n++) { const a = rnd(6.28), x = Math.cos(a), z = Math.sin(a), y = sgn() * .7; this._local(HEX, x * 3, y * 1.9, z * 5, x * 7, y * 5, z * 9, rnd(.5, .25), c1, 1.6, .3, .08, i, 0, 0, 2); } } r.shield = fx.shield;
      if (dt > 0) this._auto(r, s, p, q, fx, spd, dt, i, L);
      this._trail(r, s, p, q, spd, dt, L, hidden); tm = true;
    }
    this.shieldMesh.visible = sh; this.phaseMesh.visible = ph; this.flameMesh.visible = this.trailMesh.visible = !!tm; if (tm) this.trailBuf.needsUpdate = true;
    this._camera(camera, dt);
    this.parts.flush(); this.rings.flush(); this.domes.flush();
    this.partMesh.visible = this.parts.until > t; this.ringMesh.visible = this.rings.until > t; this.domeMesh.visible = this.domes.until > t;
  }
  _auto(r, s, p, q, fx, spd, dt, slot, L) { // continuous emission from ship state, rates are per second
    r.em += dt; const far = v1.copy(p).distanceToSquared(this._cam) > 160 * 160; if (far && this._hasCam) return;
    const dim = L ? .55 : 1, chance = rate => Math.random() < rate * this.k * dt;
    if (r.nit > .5) for (const t of r.tr) if (chance(34)) { const nc = NITRO[r.nf]; this._local(SPARK, t.pos.x + sgn() * .25, t.pos.y + sgn() * .2, t.pos.z - rnd(3), sgn() * 2, sgn() * 2, -rnd(46, 24), rnd(.32, .16), nc[0], 2 * dim, .035, .01, slot, .03); }
    if (s.drift > .35 && !s.airborne && spd > 25) { nrm.set(0, 1, 0).applyQuaternion(q); const sd = (s.steer || 0) > 0 ? 1 : -1; for (let n = 0; n < 2; n++) if (chance(40 * s.drift)) { v3.set(sd * 1.7, -.75, -2.6).applyQuaternion(q).add(p); v2.copy(s.vel || ORIGIN).multiplyScalar(.7); v4b.copy(nrm).multiplyScalar(.35); this._sparks(1, v3, v4b, 14, .7, v2, r.glow, 2.6, .4, .045, 16); } }
    if (fx.gravity > 0 && (r.gt -= dt) <= 0) { r.gt = .13; c1.set(DEF.gravity); this.ring(R_TECH, v3.set(0, -2, 0), YUP, 4.3, 2.3, .42, .5, c1, 1.3 * dim, slot, v4.set(0, 8, 0)); this._column(r, 4, c1); }
    if (fx.stabil > 0 && (r.stt -= dt) <= 0) { r.stt = .24; c1.set(DEF.stabil); this.ring(R_TECH, v3.set(0, -.8, 0), YUP, 4.4, 3.1, .42, .5, c1, .95 * dim, slot); this._lines(r, 5, c1); }
    if (fx.phase > 0 && (r.pht -= dt) <= 0) { r.pht = .05; c1.set(Math.random() < .6 ? DEF.phase : '#39d5ff'); for (let n = 0; n < 2; n++) this._local(SCAN, sgn() * 2.3, sgn() * .5, sgn() * 3.8, 0, rnd(4, -1), -2, rnd(.4, .15), c1, 1.7 * dim, .03, .02, slot); }
    if (fx.shield > 0 && r.hit > .3 && chance(30)) { const a = rnd(6.28); this._local(ARC, Math.cos(a) * 2.6, rnd(1.2), Math.sin(a) * 4.2, -Math.sin(a) * 2.6, rnd(1), Math.cos(a) * 2.6, .12, c1.set('#7fe9ff'), 1.6, .4, .4, slot); }
  }
  _trail(r, s, p, q, spd, dt, L, hidden) {
    const jump = !r.ready || p.distanceToSquared(r.last) > Math.max(30, spd * dt * 3) ** 2; r.last.copy(p);
    if (jump) { r.count = 0; r.acc = 0; r.ready = true; } r.acc += dt; const push = r.count === 0 || r.acc >= TRAIL_DT; if (push) r.acc = r.acc > TRAIL_DT * 2 ? 0 : r.acc % TRAIL_DT; 
    const N = TRAIL_N, sp = Math.min(1, spd / 90), life = (L ? .17 : .36) * (.25 + .75 * sp) * (1 + .25 * r.nit), st = (r.look && r.look.trail || 0) + 1, ph = s.fx && s.fx.phase > 0 ? .4 : 1;
    const it = (hidden ? 0 : 1) * ph * sp * (L ? .75 : 1.25) * (1 + .6 * r.nit), w = (st === 5 ? .85 : st === 4 ? .5 : st === 2 ? .5 : .42) * (1 + .25 * r.nit), g = r.glow;
    if (push && r.count < N) r.count++;
    for (let k = 0; k < 2; k++) {
      const h = r.hist[k]; if (push) h.copyWithin(4, 0, (N - 1) * 4);
      v1.copy(r.tr[k].pos); v1.z += .1; v1.applyQuaternion(q).add(p); h[0] = v1.x; h[1] = v1.y; h[2] = v1.z; h[3] = this.t;
      const A = this.trailA; let o = (r.slot * 2 + k) * N * 24, n = r.count;
      for (let i = 0; i < N; i++) {
        const j = Math.min(i, n - 1) * 4, a = Math.max(0, Math.min(i, n - 1) - 1) * 4, b = Math.min(Math.min(i, n - 1) + 1, n - 1) * 4; let u = i >= n ? 1 : (this.t - h[j + 3]) / life; if (u > 1) u = 1;
        const tx = h[a] - h[b], ty = h[a + 1] - h[b + 1], tz = h[a + 2] - h[b + 2], ww = w * (st === 5 ? .5 + u : 1 - u * .55);
        for (let e = -1; e < 2; e += 2, o += 12) { A[o] = h[j]; A[o + 1] = h[j + 1]; A[o + 2] = h[j + 2]; A[o + 3] = u; A[o + 4] = tx; A[o + 5] = ty; A[o + 6] = tz; A[o + 7] = e * st; A[o + 8] = g.r * it; A[o + 9] = g.g * it; A[o + 10] = g.b * it; A[o + 11] = ww; }
      }
    }
  }
  _camera(cam, dt) {
    if (!cam) return; const S = this.su, e = cam.matrixWorld.elements; v1.set(e[12], e[13], e[14]); const cv = this.u.uCamVel.value;
    if (this._hasCam && dt > 0) { v2.copy(v1).sub(this._cam); if (v2.lengthSq() > 900) cv.multiplyScalar(.5); else { v2.divideScalar(dt); cv.lerp(v2, 1 - Math.exp(-dt * 14)); } } 
    this._cam.copy(v1); this._hasCam = true; const sp = cv.length(); S.uDist.value = (S.uDist.value + sp * dt) % 15000; S.uCam.value.copy(v1); if (sp > 8) S.uDir.value.copy(cv).divideScalar(sp); S.uUp.value.set(e[4], e[5], e[6]);
    const a = Math.min(1, Math.max(0, (sp - 62) / 75)); S.uAmt.value = a * a * .5 + a * .12; S.uLen.value = 1.2 + sp * .035; this.streakMesh.visible = S.uAmt.value > .01;
  }
  clear() { this.parts.clear(); this.rings.clear(); this.domes.clear(); for (const r of this.ships) { r.ready = false; r.count = 0; r.hit = r.nit = r.bst = 0; r.shield = 0; } this.trailA.fill(0); this.trailBuf.needsUpdate = true; this._hasCam = false; this.u.uCamVel.value.set(0, 0, 0); }
  dispose() { this.scene.remove(this.group); for (const g of this.geos) g.dispose(); for (const m of this.mats) m.dispose(); this.tex.dispose(); this.ships.length = 0; this.slots.fill(null); }
}
const NONE = {}, NOFX = {}, ORIGIN = V(), ZF = new THREE.Vector3(0, 0, 1), v4b = V();
const OPT = { drag: 0, ax: 0, ay: 0, az: 0, rot: 0, spin: 0, stretch: 0, follow: -1, delay: 0 };
const DEF = { spark: '#ffb35a', collision: '#ff8a3c', land: '#9fd8ff', perfect: '#ffe45c', shockwave: '#ff4fd8', shield: '#39d5ff', phase: '#a46bff', gravity: '#7dff6b', stabil: '#ffe45c', nitro: '#ff9a2b', boost: '#38f0ff', ring: '#ffd34d', explosion: '#ff6a1f', dust: '#6d7a8c', respawn: '#6fe8ff' };
