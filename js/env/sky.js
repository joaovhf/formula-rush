// Sky: soft layers are baked once into an HDR cube map (also used by fog and reflections);
// stars, planets and auroras are evaluated live for crispness.
import * as THREE from 'three';
import { GLSL, GLSL_NOISE3 } from './common.js';

const LIB = `
float star(vec3 d,float sc,float th){ vec3 q=d*sc,i=floor(q); vec3 r=fract(sin(vec3(dot(i,vec3(127.1,311.7,74.7)),dot(i,vec3(269.5,183.3,246.1)),dot(i,vec3(113.5,271.9,124.6))))*43758.5453);
  if(r.x<th) return 0.; vec3 c=normalize(i+.25+.5*r.yzx); float a=length(d-c)*sc; float b=(r.x-th)/(1.-th); return (smoothstep(.17,.0,a)*(.4+2.2*b*b))*(.8+.2*sin(uTime*(1.+3.*r.y)+r.z*40.)); }
vec3 stars(vec3 d){ float a=star(d,90.,.93)+star(d.zxy,170.,.95)*.6; return vec3(a)*mix(vec3(1.,.8,.65),vec3(.65,.82,1.),h21(floor(d.xy*60.))); }
// x: sphere hit (0/1), y: normalised distance from centre
vec2 sph(vec3 d,vec3 c,float r,out vec3 n){ float b=dot(d,c),h=max(0.,1.-b*b); n=vec3(0.); if(b<0.) return vec2(0.,99.); float q=r*r-h; if(q>0.){ n=(d*(b-sqrt(q))-c)/r; } return vec2(smoothstep(0.,.012*r*r,q),sqrt(h)/r); }
`;
export const THEMES = {
  neon: {
    base: `float y=d.y; vec3 c=mix(vec3(.018,.012,.055),vec3(.03,.02,.10),smoothstep(.9,.1,y));
      float az=dot(normalize(d.xz+1e-4),normalize(vec2(.45,.9)))*.5+.5; vec3 hz=mix(vec3(.05,.24,.42),vec3(.62,.10,.42),az);
      c+=hz*exp(-max(y,0.)*6.5)*.95; c+=vec3(.95,.34,.28)*exp(-max(y,0.)*17.)*pow(az,3.)*.8;
      float n=fbm3(d*vec3(2.2,3.4,2.2)+fbm3(d*3.)*1.6); float cl=smoothstep(.46,.78,n)*smoothstep(-.02,.16,y);
      c=mix(c,mix(vec3(.16,.05,.22),hz*.8,exp(-y*3.))*(.45+1.2*rid3(d*5.)),cl*.8*smoothstep(.75,.12,y));
      float nb=pow(smoothstep(.38,.85,fbm3(d*2.1+9.)),2.); c+=nb*mix(vec3(.05,.25,.6),vec3(.55,.08,.6),smoothstep(.3,.7,fbm3(d*3.+4.)))*.55*smoothstep(.1,.5,y);
      return y<0.? mix(c,vec3(.13,.05,.18),smoothstep(0.,-.3,y)):c;`,
    live: `float hz=smoothstep(.04,.3,d.y); vec3 n; vec3 pc=normalize(vec3(.34,.36,.88)); vec3 ax=normalize(vec3(-.42,.86,.28)); float r=.235; vec2 s=sph(d,pc,r,n);
      vec3 sd=normalize(vec3(-.75,.35,-.55)); vec3 c=stars(d)*hz*(1.-s.x)*(1.-step(s.y,1.));
      float la=dot(n,ax); vec2 q=vec2(la*.9+.02*texture2D(uN,vec2(la*3.,dot(n,vec3(1,0,.3))*.6+uTime*.001)).r,.13+dot(n,vec3(.7,.1,.4))*.09); float b=texture2D(uN,q).r; float b2=texture2D(uN,q*vec2(3.1,2.)+.3).g;
      vec3 pl=mix(vec3(.13,.07,.34),vec3(.95,.38,.42),smoothstep(.28,.72,b)); pl=mix(pl,vec3(.2,.75,.95),smoothstep(.55,.8,b2)*.55); float li=smoothstep(-.25,.9,dot(n,sd)); float fr=pow(1.-max(0.,-dot(n,d)),2.5);
      vec3 p=pl*(li*1.15+.05)+vec3(.35,.6,1.)*fr*(li*1.5+.12);
      float tr=dot(pc,ax)/dot(d,ax); vec3 rq=d*tr-pc; float rr=length(rq)/r; float ra=0.; if(tr>0.) ra=smoothstep(1.32,1.38,rr)*smoothstep(2.35,2.2,rr)*(.25+.75*texture2D(uN,vec2(rr*.55,.4)).r)*smoothstep(.02,.05,abs(rr-1.86));
      float bd=dot(d,pc); float front=(s.x>0.&&tr>bd)?1.-s.x:1.; float shd=1.; { vec3 rp=rq; float bb=dot(rp,sd); float hh=length(rp-sd*bb); if(bb<0.&&hh<r) shd=.12; }
      p=mix(c+vec3(.3,.45,1.)*exp(-max(s.y-1.,0.)*14.)*.35*(1.-s.x)*step(.9,s.y),p,s.x); p=mix(p,mix(vec3(.75,.5,.8),vec3(.5,.8,1.),fract(rr*2.))*shd*.75,ra*front*.72);
      vec3 m; vec2 t=sph(d,normalize(vec3(-.62,.42,.3)),.045,m); float cr=texture2D(uN,m.xy*.35).b; p=mix(p,vec3(.75,.8,.95)*(.55+.6*cr)*smoothstep(-.1,.8,dot(m,normalize(vec3(-.4,.6,-.7)))),t.x);
      base*=1.-.75*s.x*hz; return p*mix(.25,1.,hz);`,
  },
  ice: {
    base: `float y=d.y; vec3 c=mix(vec3(.07,.21,.34),vec3(.012,.032,.11),smoothstep(-.02,.6,y)); c+=vec3(.16,.5,.52)*exp(-max(y,0.)*9.)*.42;
      float n=fbm3(d*vec3(2.,6.,2.)+3.); c+=vec3(.12,.25,.33)*smoothstep(.5,.8,n)*smoothstep(0.,.1,y)*smoothstep(.5,.1,y);
      float w=dot(d,normalize(vec3(.5,.6,-.6))); float nb=pow(smoothstep(.35,.8,fbm3(d*2.6+2.)),2.)*smoothstep(.45,0.,abs(w)); c+=nb*vec3(.25,.3,.6)*1.3*smoothstep(.1,.4,y); return y<0.?mix(c,vec3(.07,.17,.26),smoothstep(0.,-.2,y)):c;`,
    live: `float hz=smoothstep(.0,.22,d.y); vec3 c=stars(d)*hz; vec3 n; vec3 mc=normalize(vec3(-.5,.34,.78)); vec2 s=sph(d,mc,.085,n); vec3 t=triN(n*.5,n); 
      vec3 m=vec3(.75,.88,1.)*(.25+.9*t.r)*(.6+.4*t.b)*smoothstep(-.2,.9,dot(n,normalize(vec3(.5,.5,-.6))))*1.1; c=mix(c,m,s.x); c+=vec3(.4,.65,.9)*exp(-max(s.y-1.,0.)*2.2)*.16*(1.-s.x);
      return c+aurora(d,uTime);`,
    fn: `vec3 aurora(vec3 d,float tm){ if(d.y<.035) return vec3(0.); vec3 c=vec3(0.); 
      #ifdef LQ
      const int K=7;
      #else
      const int K=16;
      #endif
      float dt=1./float(K); float jit=h21(gl_FragCoord.xy)*dt; for(int i=0;i<K;i++){ float k=float(i)*dt+jit; vec2 p=d.xz/(d.y+.1)*(.62+k*.95); vec2 q=p*.125+vec2(tm*.0016,-tm*.0009); q+=(texture2D(uN,p*.03+tm*.0008).rg-.5)*.36;
        float b=1.-abs(texture2D(uN,q).r*2.-1.)*4.2; b=max(0.,b); b*=b; float fine=.45+.9*texture2D(uN,q*7.+vec2(k*.02,0.)).g; float fall=exp(-k*3.)*smoothstep(0.,.12,k+.03);
        c+=b*fine*fall*mix(vec3(.12,1.,.55),mix(vec3(.1,.55,1.),vec3(.75,.15,.95),smoothstep(.35,.9,k)),smoothstep(.08,.55,k)); }
      return c*dt*9.*smoothstep(.035,.22,d.y)*smoothstep(1.25,.5,d.y); }`,
  },
  volcano: {
    base: `float y=d.y; vec3 v=normalize(vec3(.25,.0,.97)); float g=max(0.,dot(normalize(vec3(d.x,0.,d.z)+1e-4),v)); vec3 c=mix(vec3(.26,.06,.025),vec3(.022,.017,.036),smoothstep(-.02,.5,y));
      c+=vec3(1.5,.42,.09)*exp(-max(y,0.)*7.)*(.16+.8*pow(g,4.)); float n=fbm3(d*vec3(2.4,4.2,2.4)+fbm3(d*4.)*1.4); float r=rid3(d*vec3(3.,5.,3.)+n);
      float cl=smoothstep(.36,.7,n)*smoothstep(-.05,.1,y); vec3 sm=mix(vec3(.018,.015,.026),vec3(.58,.13,.035),exp(-max(y,0.)*3.6)*(.25+.75*g)*r*1.5); c=mix(c,sm,cl*.9);
      c+=vec3(1.1,.25,.05)*pow(smoothstep(.45,.8,rid3(d*2.+5.)),2.)*.22*smoothstep(.7,.1,y); return y<0.?mix(c,vec3(.42,.11,.025),smoothstep(0.,-.25,y)):c;`,
    live: `vec3 c=stars(d)*smoothstep(.45,.8,d.y)*.5; vec3 n; vec2 s=sph(d,normalize(vec3(-.72,.42,.2)),.13,n); vec3 t=triN(n*.4,n); float li=smoothstep(-.1,.9,dot(n,normalize(vec3(.7,-.2,.4)))); vec3 p=mix(vec3(.12,.04,.03),vec3(.75,.32,.16),t.r)*(li*1.1+.03)+vec3(2.6,.55,.1)*smoothstep(.16,.0,t.b)*.55*(1.-li*.6); p+=vec3(1.,.35,.12)*pow(1.-max(0.,-dot(n,d)),3.)*.6; base*=1.-.8*s.x; return mix(c,p*.8,s.x)+vec3(1.,.3,.1)*exp(-max(s.y-1.,0.)*5.)*.1;`,
  },
  orbital: {
    base: `vec3 c=vec3(.004,.006,.014); vec3 gd=normalize(vec3(.4,.75,-.5)); float w=dot(d,gd); float f=fbm3(d*2.4+1.); float mw=exp(-w*w*9.)*smoothstep(.28,.75,f); float dk=smoothstep(.45,.65,fbm3(d*4.5+8.))*exp(-w*w*30.);
      c+=mw*mix(vec3(.16,.2,.42),vec3(.62,.32,.4),smoothstep(.3,.65,fbm3(d*3.3+4.)))*.85*(1.-.8*dk); c+=pow(smoothstep(.42,.85,fbm3(d*1.8+20.)),2.)*vec3(.05,.3,.45)*.7; return c;`,
    live: `vec3 c=stars(d)*1.25+star(d.yzx,300.,.9)*vec3(.5,.6,.8)*.35; float sd=dot(d,uSun); vec3 n; vec3 pc=normalize(vec3(.30,-.735,.60)); float r=.80; vec2 s=sph(d,pc,r,n);
      float occ=s.x; c*=1.-occ; base*=1.-occ; c+=(vec3(1.,.93,.8)*(smoothstep(.9992,.9997,sd)*40.+pow(max(sd,0.),1200.)*1.6+pow(max(sd,0.),50.)*.07))*(1.-occ);
      if(s.y<1.02){ float a=uTime*.0016; vec3 q=n; q.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*q.xz; vec3 t=triN(q*.62+.1,q),t2=triN(q*2.7,q),t3=triN(q*9.,q); float h=t.r*.62+t2.r*.27+t3.r*.11; float land=smoothstep(.5,.535,h);
        float cl=triN(q*vec3(1.,1.6,1.)*.95+vec3(uTime*.0004)+t2*.06,q).g*.6+triN(q*4.3+t.rgb*.2,q).g*.3+t3.g*.14; cl=smoothstep(.5,.72,cl); float dl=dot(n,uSun), day=smoothstep(-.12,.35,dl); float vd=max(0.,-dot(n,d));
        vec3 oc=mix(vec3(.01,.05,.17),vec3(.02,.2,.34),smoothstep(.36,.5,h)); vec3 rf=reflect(d,n); float sp=pow(max(0.,dot(rf,uSun)),60.)*(1.-land)*(1.-cl);
        vec3 ld=mix(vec3(.09,.17,.07),vec3(.36,.28,.17),smoothstep(.55,.7,h+t2.g*.12)); vec3 g=mix(oc,ld,land); g=mix(g,vec3(.92,.96,1.),cl*.92); vec3 p=g*(day*1.25+.006)+vec3(1.,.85,.6)*sp*1.2;
        float city=land*smoothstep(.56,.75,t2.r+.12)*pow(triN(q*34.,q).r,4.)*(1.-cl)*(1.-smoothstep(-.18,.06,dl)); p+=vec3(1.,.62,.25)*city*9.; p+=vec3(1.,.38,.16)*exp(-pow((dl+.02)*9.,2.))*.16*(.4+cl);
        p=mix(p,vec3(.22,.5,1.)*(day*1.1+.02),pow(1.-vd,3.)*.85); c=mix(c,p,occ); }
      c+=vec3(.25,.58,1.)*exp(-max(s.y-1.,0.)*34.)*(1.-occ)*(.12+1.5*smoothstep(-.35,.55,dot(normalize(d-pc*dot(d,pc)),uSun)+.1));
      vec3 m; vec2 t=sph(d,normalize(vec3(-.55,.3,.62)),.06,m); float cr=triN(m*.6,m).r; c=mix(c,vec3(.85,.82,.78)*(.35+.9*cr)*max(0.,dot(m,uSun))*1.3+.004,t.x); return c;`,
  },
  alien: {
    base: `float y=d.y; vec3 c=mix(vec3(.05,.30,.27),vec3(.035,.012,.10),smoothstep(-.02,.42,y)); float az=dot(normalize(d.xz+1e-4),normalize(vec2(-.5,.85)))*.5+.5; c+=mix(vec3(.05,.5,.35),vec3(.55,.12,.62),az)*exp(-max(y,0.)*8.)*.62;
      float n=fbm3(d*2.+fbm3(d*3.5)*1.7); c+=pow(smoothstep(.36,.82,n),2.)*mix(vec3(.45,.08,.75),vec3(.05,.65,.5),smoothstep(.35,.65,fbm3(d*2.4+7.)))*1.1*smoothstep(-.05,.3,y); c+=pow(rid3(d*2.6+n*2.),4.)*vec3(.9,.35,1.)*.3*smoothstep(.05,.4,y);
      return y<0.?mix(c,vec3(.045,.2,.17),smoothstep(0.,-.25,y)):c;`,
    live: `float hz=smoothstep(.02,.25,d.y); vec3 c=stars(d)*hz; vec3 n; vec2 s=sph(d,normalize(vec3(.3,.33,.9)),.2,n); vec3 t=triN(n*.45,n),t2=triN(n*1.7,n); vec3 L=normalize(vec3(-.7,.45,-.4)); float li=smoothstep(-.15,.85,dot(n,L));
      vec3 p=mix(vec3(.1,.32,.3),vec3(.75,.95,.62),t.r*.7+t2.r*.4)*(li*1.1+.03)*(.65+.5*t2.b); p+=vec3(.4,1.,.75)*pow(1.-max(0.,-dot(n,d)),2.6)*(li*1.2+.1); c=mix(c,p,s.x); c+=vec3(.25,.9,.6)*exp(-max(s.y-1.,0.)*9.)*.22*(1.-s.x); base*=1.-.85*s.x*hz;
      vec3 m; vec2 q=sph(d,normalize(vec3(-.42,.5,.72)),.075,m); vec3 u=triN(m*.6,m); vec3 k=mix(vec3(.45,.15,.5),vec3(1.,.55,.8),u.r)*(smoothstep(-.1,.9,dot(m,L))*1.2+.03)*(.6+.6*u.b); c=mix(c,k+vec3(.8,.3,1.)*pow(1.-max(0.,-dot(m,d)),3.)*.6,q.x); base*=1.-.85*q.x; return c;`,
  },
};
const VS = `varying vec3 vD; void main(){ vD=position; vec4 q=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=q.xyww; }`;
const END = `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
export function buildSky(ctx, theme) {
  const { renderer, U } = ctx, T = THEMES[theme], geo = new THREE.SphereGeometry(4000, 40, 24);
  const bake = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: {}, vertexShader: VS, fragmentShader: `${GLSL_NOISE3} varying vec3 vD; vec3 B(vec3 d){ ${T.base} } void main(){ gl_FragColor=vec4(B(normalize(vD)),1.); }` });
  const rt = new THREE.WebGLCubeRenderTarget(ctx.low ? 256 : 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const s = new THREE.Scene(), m = new THREE.Mesh(geo, bake); m.frustumCulled = false; s.add(m);
  const cc = new THREE.CubeCamera(1, 9000, rt); cc.update(renderer, s); bake.dispose(); U.uSky.value = rt.texture;
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: U, defines: ctx.low ? { LQ: 1 } : {}, vertexShader: VS, fragmentShader: `${GLSL} ${LIB} varying vec3 vD; ${T.fn || ''} vec3 L(vec3 d,inout vec3 base){ ${T.live} } void main(){ vec3 d=normalize(vD); vec3 base=skyAt(d,0.); vec3 l=L(d,base); gl_FragColor=vec4(max(base+l,0.)+(h21(gl_FragCoord.xy)-.5)*.004,1.); ${END} }` });
  const dome = new THREE.Mesh(geo, mat); dome.frustumCulled = false; dome.renderOrder = 1000; dome.name = 'sky'; ctx.group.add(dome); ctx.disp.push(geo, mat, rt);
  ctx.upd.push((t, dt, cam) => dome.position.copy(cam));
  return dome;
}
