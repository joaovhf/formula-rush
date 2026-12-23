// NEON CITY: a megacity of instanced towers with procedural windows, holograms and air traffic.
import * as THREE from 'three';
import { merge, kind, box, cyl, M4, lerp, sstep } from './common.js';

// Extruded tower section. uv = (metres-ready perimeter coordinate, position across the face), aK: 0 wall, 1 roof, 2 neon, 3 bright mast
function prism(sides, rFn, y0, y1, seg = 1, twist = 0, sq = false) {
  const P = [], N = [], UV = [], K = [], pt = (i, y) => { const t = (y - y0) / (y1 - y0), r = rFn(t), a = (i + .5) / sides * Math.PI * 2 + twist * t, k = sq ? Math.SQRT1_2 : .5; return new THREE.Vector3(Math.cos(a) * r * k, y, Math.sin(a) * r * k); };
  const tri = (a, b, c, ua, ub, uc, k) => { const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); for (const v of [a, b, c]) { P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); K.push(k); } UV.push(...ua, ...ub, ...uc); };
  for (let j = 0; j < seg; j++) for (let i = 0; i < sides; i++) {
    const a = lerp(y0, y1, j / seg), b = lerp(y0, y1, (j + 1) / seg), p0 = pt(i, a), p1 = pt(i + 1, a), p2 = pt(i + 1, b), p3 = pt(i, b), w = p0.distanceTo(p1);
    tri(p0, p3, p2, [i * w, 0], [i * w, 0], [i * w + w, 1], 0); tri(p0, p2, p1, [i * w, 0], [i * w + w, 1], [i * w + w, 1], 0);
  }
  const c = new THREE.Vector3(0, y1, 0); for (let i = 0; i < sides; i++) tri(c, pt(i + 1, y1), pt(i, y1), [0, 0], [1, 0], [1, 1], 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 1)); return g;
}
const at = (g, x, z, s = 1) => g.scale(s, 1, s).translate(x, 0, z);
const TOWERS = () => [
  merge([[prism(4, () => 1, 0, .55, 1, 0, true)], [prism(4, () => .78, .55, .8, 1, 0, true)], [prism(4, () => .5, .8, .94, 1, 0, true)], [cyl(.012, .03, .16, 4, 0, 1.01, 0), 3], [box(.8, .006, .8, 0, .553, 0), 2], [box(.53, .005, .53, 0, .803, 0), 2]]),
  merge([[prism(4, t => 1 - t * .3, 0, 1, 14, 1.5, true)], [cyl(.01, .02, .1, 4, 0, 1.05, 0), 3]]),
  merge([[prism(12, () => .86, 0, .86, 1)], [prism(12, t => .62 - .2 * t, .88, .98)], [cyl(.5, .5, .012, 16, 0, .87, 0), 2], [cyl(.46, .46, .008, 16, 0, .5, 0), 2], [cyl(.008, .02, .12, 4, .1, 1.03, 0), 3]]),
  merge([[at(prism(4, () => 1, 0, 1, 1, 0, true), -.34, 0, .4)], [at(prism(4, () => 1, 0, .86, 1, 0, true), .34, .06, .4)], [prism(4, () => .55, .60, .645, 1, 0, true)], [prism(4, () => .55, .36, .39, 1, 0, true)], [box(.5, .004, .56, 0, .648, 0), 2]]),
  merge([[prism(6, t => 1.05 - .55 * sstep(.2, 1, t), 0, .92, 6)], [prism(6, () => .3, .92, .97)], [box(1, .005, .05, 0, .925, 0), 2], [cyl(.006, .02, .15, 4, 0, 1.03, 0), 3]]),
  merge([[prism(4, () => 1, 0, .7, 1, 0, true)], [at(prism(4, () => 1, .7, 1, 1, 0, true), .24, 0, .5)], [box(.04, .72, .04, -.5, .36, .5), 2], [box(.04, 1, .04, .5, .5, .5), 2], [box(.3, .02, .3, -.2, .715, .1), 1]]),
];

const BRANDS = [['VOLTRIX', 'POWER THE SKY', '#19e3ff', 0], ['NÉBULA', 'BEBA O AMANHÃ', '#ff2bd6', 1], ['KAIRO-9', 'SYNTH MOTORS', '#ffb23e', 2], ['ORBYX', 'CARGO / LUNAR LINE', '#7dff9a', 3], ['HELIAC', 'ION ENGINES', '#ff5a3c', 4], ['MIRA+', 'NEURAL OPTICS', '#a98bff', 5], ['ZENKAI', 'NOODLE BAR 24H', '#ffe14d', 1], ['AEROLUX', 'GRAVITY RACING', '#4dffd2', 0]];
function boards() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 2048, 1024);
  BRANDS.forEach(([n, t, col, k], i) => {
    const x = (i % 2) * 1024, y = Math.floor(i / 2) * 256; g.save(); g.beginPath(); g.rect(x, y, 1024, 256); g.clip(); g.translate(x, y);
    const gr = g.createLinearGradient(0, 0, 1024, 256); gr.addColorStop(0, col + '55'); gr.addColorStop(.6, col + '14'); gr.addColorStop(1, '#ffffff10'); g.fillStyle = gr; g.fillRect(0, 0, 1024, 256);
    g.strokeStyle = col; g.lineWidth = 8; g.strokeRect(14, 14, 996, 228); g.fillStyle = col; g.fillRect(14, 206, 996, 6); g.lineWidth = 11;
    const cx = 142, cy = 112; g.beginPath(); if (k === 0) { for (let j = 0; j < 3; j++) { g.moveTo(cx - 60 + j * 34, cy + 58); g.lineTo(cx - 8 + j * 34, cy - 58); } } else if (k === 1) { g.arc(cx, cy, 58, .4, 5.4); g.moveTo(cx + 24, cy); g.arc(cx, cy, 24, 0, 6.3); } else if (k === 2) { g.moveTo(cx - 58, cy + 48); g.lineTo(cx, cy - 58); g.lineTo(cx + 58, cy + 48); g.closePath(); g.moveTo(cx - 24, cy + 20); g.lineTo(cx + 24, cy + 20); } else if (k === 3) { g.arc(cx, cy, 34, 0, 6.3); g.moveTo(cx + 74, cy - 28); g.ellipse(cx, cy, 78, 20, -.4, 0, 6.3); } else if (k === 4) { for (let j = 0; j < 6; j++) { const a = j * 1.047; g.moveTo(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18); g.lineTo(cx + Math.cos(a) * 62, cy + Math.sin(a) * 62); } } else { g.ellipse(cx, cy, 70, 38, 0, 0, 6.3); g.moveTo(cx + 18, cy); g.arc(cx, cy, 18, 0, 6.3); } g.stroke();
    g.fillStyle = '#fff'; g.font = '900 italic 128px Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText(n, 250, 104, 730); g.fillStyle = col; g.font = '700 30px Arial, sans-serif'; g.fillText(t.split('').join(' '), 252, 184, 730);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const WALL = `
vec3 neonOf(float r){ return r<.34?vec3(.08,.75,1.):r<.62?vec3(1.,.10,.66):r<.8?vec3(.46,.22,1.):r<.92?vec3(1.,.5,.12):vec3(.15,1.,.6); }
vec3 facade(float u, float y, float across, float faceW, vec3 N, vec3 V, vec4 A, float dist, float wp){
  vec2 cell=vec2(3.4+2.*A.x,3.9), q=vec2(u,y)/cell, fw=fwidth(q); float f=max(fw.x,fw.y); vec2 id=floor(q), g=fract(q); vec2 e=min(fw*.8,.3);
  float w=smoothstep(.10-e.x,.10+e.x,g.x)*smoothstep(.90+e.x,.90-e.x,g.x)*smoothstep(.22-e.y,.22+e.y,g.y)*smoothstep(.80+e.y,.80-e.y,g.y);
  float r=h21(id+A.y*97.), r2=h21(floor(id/vec2(5.,1.))+A.z*53.), blk=h21(floor(q/vec2(6.,7.))+A.w*31.);
  float dens=.18+.42*A.z; float on=step(1.-dens,r*.6+r2*.4+.12*(blk-.5)); float br=.35+1.5*h21(id*1.7+3.);
  vec3 warm=mix(vec3(1.,.62,.30),vec3(1.,.86,.66),A.w), cool=mix(vec3(.35,.75,1.),vec3(.75,.9,1.),A.y); vec3 wc=mix(warm,cool,step(.52,fract(A.x*7.3+floor(r*5.)*.07)));
  vec3 near=wc*on*br*w; vec3 far=wc*dens*.36*(.35+1.3*blk);
  vec3 c=mix(near,far,smoothstep(.35,1.1,f));
  float fl=fract(q.y/16.+A.x); float bw=max(.035,fwidth(q.y)/16.); float band=smoothstep(bw,0.,abs(fl-.5))*min(1.,.05/bw);
  vec3 nc=neonOf(A.x), nc2=neonOf(fract(A.x*3.7+.21));
  c+=nc*band*2.2*step(.45,A.y);
  float ed=min(across,1.-across)*faceW, ew=max(.55,fwidth(across)*faceW*1.1); c+=nc2*smoothstep(ew,0.,ed)*min(1.,.9/ew)*3.4*step(.52,A.z);
  float mid=abs(across-.5)*faceW, mw=max(.7,fwidth(across)*faceW); c+=nc*smoothstep(mw,0.,mid)*min(1.,.9/mw)*3.*step(.8,A.w)*(.5+.5*step(.25,fract(y*.012-uTime*.25+A.x)));
  vec3 alb=mix(vec3(.05,.055,.085),vec3(.10,.09,.13),A.w); vec3 base=lit(alb,N,.2)*(.5+.5*smoothstep(.0,.12,g.y)); 
  vec3 R=reflect(V,N); float fr=.10+.75*pow(1.-max(0.,-dot(V,N)),4.); base+=skyAt(R,2.)*fr*mix(.35,1.,w)*(.8+.5*texture2D(uN,vec2(u,y)*.004+A.xy).r);
  float gl=exp(-(wp-uFog.y)/70.); base+=mix(vec3(.55,.06,.42),vec3(.05,.3,.6),A.y)*gl*.34;
  return base+c;
}`;

export default function neon(ctx) {
  const { U, c, D, low } = ctx, FY = -95; U.uFog.value.set(.00036, FY, 50, .0026); U.uFogC.value.setRGB(.13, .035, .19);
  const geos = TOWERS(), lists = geos.map(() => []), tops = [], place = (x, z, w, top, t, d2 = 1) => { const h = top - FY, m = M4(x, FY, z, w, h, w * d2, Math.floor(ctx.R(4)) * Math.PI / 2 + (ctx.rng() < .25 ? .5 : 0)); lists[t].push({ m }); tops.push([x, top, z, w, t]); };
  // street grid blocks; density and height follow a district noise and fall away from the circuit
  const S = 84, RR = 3300, n = Math.ceil(RR / S); let id = 0;
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const r = Math.hypot(i, j) * S; if (r > RR) continue; const x = Math.round(c.x / S) * S + i * S + ctx.R(-7, 7), z = Math.round(c.z / S) * S + j * S + ctx.R(-7, 7), d = ctx.dist(x, z), a = ctx.rng(), b = ctx.rng();
    const keep = (d < 330 ? .86 : r < 1500 ? .5 : .34) * lerp(.45, 1, D); if (ctx.rng() > keep) continue;
    const dist2 = .5 + .5 * Math.sin(x * .0031 + 1.3) * Math.cos(z * .0027 - .4); let top = lerp(-20, 150, b * b) + 200 * dist2 * a * a + (r > 1500 ? 130 * a : 0); if (b > .93) top += 170;
    let w = ctx.R(30, 54) + (r > 1700 ? 26 : 0); const t = Math.floor(ctx.rng() * geos.length);
    if (!ctx.clear(x, z, w * .75, top + 40)) { top = Math.min(top, ctx.minY - 45 - 50 * a); if (!ctx.clear(x, z, w * .75, top + 40)) continue; }
    place(x, z, w, top, t); id++;
  }
  // hero towers right beside the racing line give scale and speed
  for (let s = 0; s < ctx.track.length; s += 95 / lerp(.6, 1, D)) { const f = ctx.track.frame(s), k = ctx.rng() < .5 ? -1 : 1, off = k * ctx.R(92, 125), x = f.p.x + f.R.x * off, z = f.p.z + f.R.z * off, w = ctx.R(26, 40); if (Math.abs(f.T.y) < .5 && ctx.clear(x, z, w * .75, 999)) place(x, z, w, f.p.y + ctx.R(30, 170), Math.floor(ctx.R(6))); }
  const tm = ctx.mat({ head: WALL, frag: `
    if(vK<.5){ float sx=vS.x; col=facade(vUv.x*sx,vL.y*vS.y,vUv.y,sx*.7,N,V,vA,dist,vW.y); }
    else if(vK<1.5){ col=lit(vec3(.07,.07,.10),N,.2); vec2 q=vW.xz*.12; float g=step(.86,max(fract(q.x),fract(q.y))); col+=neonOf(vA.x)*g*.12*smoothstep(700.,100.,dist); }
    else if(vK<2.5) col=neonOf(vA.x)*3.2; else col=vec3(.10,.10,.13)+vec3(4.,.25,.2)*step(.93,vL.y)*step(.0,sin(uTime*2.+vA.x*40.))*smoothstep(1.0,1.06,vL.y);` });
  geos.forEach((g, i) => { ctx.inst(g, tm, lists[i], 'towers' + i); g.dispose(); });

  // --- megastructures: a double arcology arch and a space elevator
  const arch = new THREE.TorusGeometry(1000, 62, 8, 72, Math.PI), au = arch.attributes.uv; for (let i = 0; i < au.count; i++) au.setXY(i, au.getX(i) * 3141, au.getY(i));
  const rib = new THREE.TorusGeometry(1000, 90, 6, 72, Math.PI); const ru = rib.attributes.uv; for (let i = 0; i < ru.count; i++) ru.setXY(i, ru.getX(i) * 3141, ru.getY(i));
  const mega = merge([[arch.toNonIndexed(), 0], [new THREE.TorusGeometry(1066, 5, 4, 72, Math.PI), 2], [new THREE.TorusGeometry(934, 5, 4, 72, Math.PI), 2], [new THREE.CylinderGeometry(16, 26, 6000, 8, 1).translate(1900, 3000, 500), 4], [new THREE.CylinderGeometry(120, 240, 420, 10, 1).translate(1900, 210, 500), 0], [new THREE.TorusGeometry(150, 6, 4, 30).rotateX(Math.PI / 2).translate(1900, 430, 500), 2]]); rib.dispose();
  const mm = ctx.mat({ head: WALL, frag: `if(vK<.5){ vec4 A=vec4(.2,.35,.62,.4); col=facade(vUv.x>2.?vUv.x:vUv.x*900.,vUv.x>2.?vUv.y*390.:vL.y,.3,60.,N,V,A,dist,vW.y)*1.2; col+=vec3(.2,.9,1.)*2.*step(.94,fract(vUv.x/78.))*step(2.,vUv.x);} else if(vK<3.) col=vec3(.12,.85,1.)*2.6; else { col=vec3(.03,.05,.1)+vec3(.4,.85,1.)*3.*smoothstep(.86,1.,sin(vL.y*.02-uTime*2.4)); }`, fog: true });
  const mg = ctx.add(mega, mm, 'mega'); mg.position.set(c.x + 250, FY - 60, c.z + 2300); mg.rotation.y = .25;

  // --- city floor
  ctx.plane(9000, FY, ctx.mat({ head: WALL, frag: `vec2 p=vW.xz; vec2 g=abs(fract(p/84.+.5)-.5)*84.; vec2 fw=fwidth(p); float f=max(fw.x,fw.y); float a=smoothstep(9.+f,7.-min(f,6.),42.-g.x), b=smoothstep(9.+f,7.-min(f,6.),42.-g.y);
    float av=max(a,b); vec2 id=floor(p/84.+.5); vec3 c1=mix(vec3(1.,.38,.12),vec3(.1,.7,1.),step(.6,h21(id.yy+3.))), c2=mix(vec3(1.,.12,.5),vec3(1.,.55,.2),step(.5,h21(id.xx+8.)));
    float car=smoothstep(.55,1.,texture2D(uN,vec2(p.x*.02-uTime*.12*sign(fract(id.y*.5)-.2),id.y*.37)).g)*b+smoothstep(.55,1.,texture2D(uN,vec2(id.x*.31,p.y*.02+uTime*.1)).g)*a;
    float n=texture2D(uN,p*.0011).r; col=vec3(.02,.015,.04)+c1*b*(.22+1.6*n*n)+c2*a*(.22+1.3*n*n)+vec3(1.,.8,.6)*car*2.6*smoothstep(1500.,300.,dist); vec2 q=fract(p/12.); col+=mix(c1,c2,n)*step(.82,h21(floor(p/12.)))*step(.2,q.x)*step(.2,q.y)*.55*(1.-av)*smoothstep(1300.,500.,dist);` }), 1);

  // --- holograms: big boards facing the oncoming ships
  const tex = boards(); ctx.disp.push(tex); const bl = [], fr = [];
  for (let s = 60, k = 0; s < ctx.track.length; s += 135) for (let tr = 0; tr < 5; tr++) {
    const f = ctx.track.frame(s + tr * 9); if (Math.abs(f.T.y) > .35 || f.N.y < .6) continue; const side = (k & 1 ? 1 : -1) * (tr & 1 ? -1 : 1), off = side * ctx.R(84, 112), w = ctx.R(58, 92), x = f.p.x + f.R.x * off, z = f.p.z + f.R.z * off, y = f.p.y + ctx.R(18, 46);
    if (!ctx.clear(x, z, w * .5, 999, 20)) continue; const dx = f.T.x * -1 + f.R.x * -side * .55, dz = f.T.z * -1 + f.R.z * -side * .55, ry = Math.atan2(dx, dz); bl.push({ m: M4(x, y, z, w, w * .25, 1, ry), a: [k++ % 8, ctx.rng(), ctx.rng(), 0] }); break;
  }
  // very large vertical-stack boards on far towers
  tops.filter(t => t[1] > 190 && t[4] !== 1).slice(0, 10).forEach((t, i) => { const ry = Math.atan2(c.x - t[0], c.z - t[2]), o = t[3] * .85; const x = t[0] + Math.sin(ry) * o, z = t[2] + Math.cos(ry) * o; if (ctx.clear(x, z, 60, 999, 30)) bl.push({ m: M4(x, t[1] - 45, z, 120, 30, 1, ry), a: [(i + 3) % 8, ctx.rng(), ctx.rng(), 0] }); });
  const bg = kind(new THREE.PlaneGeometry(1, 1), 0), bm = ctx.mat({ add: true, side: THREE.DoubleSide, uniforms: { uB: { value: tex } }, head: 'uniform sampler2D uB;', frag: `vec2 u=vUv; float gl=step(.985,h11(floor(uTime*9.)+vA.y*91.)); u.x+=gl*(h11(floor(u.y*14.)+uTime)-.5)*.05; vec2 q=vec2((mod(vA.x,2.)+clamp(u.x,.0,1.))*.5,1.-(floor(vA.x*.5)+1.-u.y)*.25); vec3 t=texture2D(uB,q).rgb;
    float aa=smoothstep(.6,.2,fwidth(u.y*70.)); float sc=mix(.8,.62+.38*sin(u.y*440.-uTime*6.),aa); float sweep=smoothstep(.06,0.,abs(fract(uTime*.22+vA.z)-u.x*.6-u.y*.12)); col=t*t*2.7*sc+t*sweep*1.2; col*=smoothstep(8.,40.,dist)*(.9+.1*sin(uTime*31.+vA.y*50.));` });
  const bi = ctx.inst(bg, bm, bl, 'holograms'); bg.dispose(); if (bi) bi.renderOrder = 4;

  // --- air traffic, light shafts, beacons
  const lanes = [...ctx.lanes(low ? 12 : 26, () => ctx.R(-60, ctx.minY - 38), 2300, 52), ...ctx.lanes(low ? 5 : 16, () => ctx.R(ctx.maxY + 30, ctx.maxY + 170), 2300, 75)]; ctx.traffic({ lanes, per: low ? 7 : 15, len: 11, w: 2.2, hdr: 4, cols: [0, 1, 2, 2] });
  const bt = tops.filter(t => Math.hypot(t[0] - c.x, t[2] - c.z) > 700 || ctx.clear(t[0], t[2], 70)).filter((t, i) => i % 41 === 0).slice(0, low ? 6 : 16);
  ctx.beams(bt.map(t => ({ m: M4(t[0], t[1], t[2], 46, 700, 46, 0, ctx.R(-.22, .22), ctx.R(-.22, .22)) })), 0x9a5cff, .34);
  ctx.motes({ count: 700, box: 120, size: .16, vel: [1.5, -9, 1], wob: .6, color: 0x9fc6ff, hdr: .8 });
}
