// ICE STORM: glacial range, crystal fields and a frozen lake under the aurora.
import * as THREE from 'three';
import { merge, box, cyl, M4, ridged, fbm, sstep, lerp } from './common.js';
import { THEMES } from './sky.js';

export default function ice(ctx) {
  const { U, c, D, low } = ctx, LY = ctx.minY - 46; U.uFog.value.set(.00034, LY, 18, .0011); U.uFogC.value.setRGB(.13, .30, .42);
  const height = (x, z, d) => { const r = Math.hypot(x - c.x, z - c.z), far = sstep(ctx.rad * .8, 2500, r), lake = sstep(.40, .56, fbm(x * .0019 + 4, z * .0019 + 9, 3) + sstep(150, 520, d) * .16);
    const m = ridged(x * .0011 + 7, z * .0011 + 3, 4), s = ridged(x * .0042, z * .0042, r < 1300 ? 4 : 2), l = fbm(x * .013, z * .013, 3); return LY - 16 + lake * (22 + s * 62 + l * 9) + sstep(130, 800, d) * m * 330 * lake + far * (m * 920 + 60) ; };
  const tm = ctx.mat({ frag: `vec3 gn=N; vec3 n1=texture2D(uN,vW.xz*.006).rgb, n2=texture2D(uN,vW.xz*.031).rgb; vec3 wq=triN(vW*.00173+.37,gn); vec3 tr=triN(vW*vec3(.0061,.0037,.0061)+(wq-.5)*1.1,gn)*.65+wq.gbr*.35; float det=smoothstep(1800.,200.,dist);
      N=normalize(N+vec3(n1.r-.5+(n2.r-.5)*.6*det,0.,n1.g-.5+(n2.g-.5)*.6*det)*.75); float sl=N.y+(n1.r-.5)*.28; float snow=smoothstep(.62,.80,sl), rock=smoothstep(.60,.42,sl)*smoothstep(.46,.62,tr.r);
      vec3 icec=mix(vec3(.10,.40,.62),vec3(.45,.82,.95),tr.g); vec3 sn=vec3(.80,.88,.97); float ndl=max(0.,dot(N,uSun)*.75+.25);
      vec3 ci=lit(icec*.55,N,.1)+vec3(.0,.10,.19)*(.15+tr.g*tr.g*1.4); float fr=pow(1.-max(0.,-dot(N,V)),4.); ci+=skyAt(reflect(V,N),1.5)*(.22+.7*fr)+uSunC*pow(max(0.,dot(reflect(V,N),uSun)),50.)*.9;
      float strat=smoothstep(.35,.7,tr.b*.6+n2.g*.4); vec3 cr=lit(mix(vec3(.05,.06,.08),vec3(.15,.17,.21),strat),N,.1);
      vec3 cs=lit(sn*.5*(.8+.35*n1.b),N,.12)*vec3(.82,.93,1.08)+vec3(.0,.035,.09)*(1.-ndl)+vec3(0.,.035,.02)*N.y; 
      #ifndef LQ
      vec2 sp=floor(vW.xz*5.); float sk=step(.994,h21(sp))*pow(max(0.,sin(h21(sp+9.)*60.+dot(V,vec3(31.,17.,23.)))),6.); cs+=sk*vec3(1.6,2.,2.4)*smoothstep(130.,20.,dist);
      #endif
      col=mix(ci,cr,rock*.9); col=mix(col,cs,snow);` });
  const T = ctx.terrain({ R: 4000, n: 210, height, mat: tm, slope: .62, flat: 78, under: 35 });

  // frozen lake with real aurora reflections and deep cracks
  ctx.plane(7000, LY, ctx.mat({ head: `${THEMES.ice.fn}`, frag: `vec2 p=vW.xz; vec4 a=texture2D(uN,p*.0052), b=texture2D(uN,p*.021+a.rg*.05); float cr=smoothstep(.07,.0,a.b)*.8+smoothstep(.05,.0,b.b)*.4*smoothstep(700.,100.,dist); float fz=smoothstep(.52,.72,texture2D(uN,p*.0028).g);
      N=normalize(vec3((b.r-.5)*.10,1.,(b.g-.5)*.10)); vec3 R=reflect(V,N); R.y=abs(R.y); float f=.12+.88*pow(1.-max(0.,-dot(V,N)),4.); vec3 deep=mix(vec3(.006,.07,.13),vec3(.03,.27,.38),a.r*a.r*1.2); col=deep+(skyAt(R,1.)+aurora(R,uTime)*1.2)*f*(1.-.5*fz)*(1.-.4*b.r); col+=vec3(.35,.75,.9)*cr*.22; col=mix(col,vec3(.20,.34,.46),fz*.45); col+=uSunC*pow(max(0.,dot(R,uSun)),180.)*3.;` }));

  // --- crystals: clusters of faceted shards
  const shard = (r, h, x, z, tx, tz) => merge([[cyl(r * .8, r, h * .72, 6, 0, h * .36, 0)], [new THREE.CylinderGeometry(0, r * .8, h * .28, 6).translate(0, h * .86, 0)]]).rotateX(tx).rotateZ(tz).translate(x, -.04, z);
  const flat = g => { g.computeVertexNormals(); return g; };
  const g1 = flat(merge([[shard(.10, 1, 0, 0, .05, .04)], [shard(.07, .7, .12, .05, .1, -.35)], [shard(.075, .62, -.12, .04, .12, .38)], [shard(.05, .45, .02, -.13, -.42, .05)], [shard(.045, .4, .06, .15, .5, -.12)]]));
  const g2 = flat(merge([[shard(.13, 1, 0, 0, -.12, .16)], [shard(.09, .55, .15, -.02, -.1, -.5)]]));
  const cm = ctx.mat({ head: '', frag: `float ndv=max(0.,-dot(N,V)); float fr=pow(1.-ndv,2.5); vec3 R=reflect(V,N); float in1=texture2D(uN,vec2(vUv.x*2.+vA.x,vL.y*1.3+vA.y)+V.xz*.12).b; float in2=triN(vL*vec3(3.,1.,3.)+vA.xyz+V*.2,N).r;
      vec3 tint=mix(vec3(.03,.42,.95),mix(vec3(.04,.95,.55),vec3(.42,.16,1.),step(.86,vA.z)),step(.62,vA.z)); float h=clamp(vL.y,0.,1.); vec3 core=tint*(.10+.55*in2*in2+.45*pow(1.-h,2.2)); col=core*(.55+.5*ndv)+lit(tint*.22+.03,N,.2); col+=skyAt(R,1.)*(.25+.9*fr); col+=mix(tint,vec3(.8,.96,1.),.5)*smoothstep(.06,.0,in1)*.3; col+=uSunC*pow(max(0.,dot(R,uSun)),40.)*1.8; col+=tint*fr*.65; col=mix(col,vec3(.38,.50,.62),smoothstep(.07,.0,h)*.7);` });
  const L = [[], []]; const N = Math.round(560 * lerp(.3, 1, D));
  for (let i = 0, t = 0; i < N && t < N * 9; t++) { const s = ctx.R(ctx.track.length), f = ctx.track.frame(s), k = ctx.rng() < .5 ? -1 : 1, off = k * (ctx.R(78, 118) + (ctx.rng() < .5 ? ctx.R(240) : 0)), x = f.p.x + f.R.x * off + ctx.R(-20, 20), z = f.p.z + f.R.z * off + ctx.R(-20, 20), y = T.at(x, z), big = ctx.rng() < .3, h = big ? ctx.R(90, 170) : ctx.R(22, 62); if (y < LY - 12 || !ctx.clear(x, z, h * .42, y + h)) continue; L[ctx.rng() < .6 ? 0 : 1].push({ m: M4(x, y - 3, z, h * .8, h, h * .8, ctx.R(6.28), ctx.R(-.1, .1), ctx.R(-.1, .1)) }); i++; }
  ctx.inst(g1, cm, L[0], 'crystalsA'); ctx.inst(g2, cm, L[1], 'crystalsB'); g1.dispose(); g2.dispose();

  // --- research base: domes, towers and lit pipes on the lake shore
  const base = merge([[new THREE.SphereGeometry(30, 24, 10, 0, 6.2832, 0, 1.45), 1], [cyl(33, 36, 7, 24, 0, 1, 0), 0], [new THREE.SphereGeometry(18, 20, 8, 0, 6.2832, 0, 1.45).translate(58, 0, 14), 1], [cyl(20, 22, 6, 20, 58, 1, 14), 0], [box(44, 5, 6, 34, 4, 8), 2], [cyl(3, 5, 74, 8, -46, 36, 8), 0], [cyl(9, 6, 9, 12, -46, 74, 8), 2], [cyl(.5, .8, 40, 5, -46, 98, 8), 0], [box(3, 3, 3, -46, 118, 8), 3], [box(24, 10, 16, 10, 5, -48), 2], [cyl(.4, .4, 60, 5, 34, 30, -36), 0], [box(2.4, 2.4, 2.4, 34, 61, -36), 3], [cyl(35, 35, 1, 24, 0, 5, 0), 4]]);
  const bm = ctx.mat({ frag: `col=lit(vec3(.34,.38,.44),N,.2)+skyAt(reflect(V,N),3.)*.15; if(vK>.5&&vK<1.5){ vec2 q=vec2(atan(vL.z,vL.x)*6.,vL.y*.3); vec2 g=fract(q+.5*floor(q.yx)); float ln=step(.9,max(fract(vUv.x*18.),fract(vUv.y*6.))); col=mix(vec3(1.,.62,.28)*1.7*(.5+.5*h21(floor(vUv*vec2(18.,6.))+vA.x*9.)),vec3(.2,.26,.32),ln)+skyAt(reflect(V,N),1.)*.6; } else if(vK>1.5&&vK<2.5){ float w=step(.25,fract(vL.x*.25+vL.z*.25))*step(.35,fract(vL.y*.28)); col+=vec3(1.,.7,.36)*2.2*w*step(abs(N.y),.5); } else if(vK>2.5&&vK<3.5) col=vec3(5.,.4,.25)*(.3+.7*step(0.,sin(uTime*2.6+vA.y*20.))); else if(vK>3.5) col=vec3(.25,1.,.8)*2.4;` });
  const bl = []; for (let t = 0; t < 900 && bl.length < 7; t++) { const s = ctx.R(ctx.track.length), f = ctx.track.frame(s), off = (ctx.rng() < .5 ? -1 : 1) * ctx.R(170, 330), x = f.p.x + f.R.x * off, z = f.p.z + f.R.z * off, k = ctx.R(.8, 1.3), y = Math.max(LY, T.at(x, z)); const e = [[45, 0], [-45, 0], [0, 45], [0, -45]].map(o => T.at(x + o[0], z + o[1])); if (Math.max(...e) - Math.min(...e, y) > 26 || !ctx.clear(x, z, 80 * k, 999) || bl.some(b => Math.hypot(b.m.elements[12] - x, b.m.elements[14] - z) < 380)) continue; bl.push({ m: M4(x, y + 1, z, k, k, k, ctx.R(6.28)) }); }
  ctx.inst(base, bm, bl, 'bases'); base.dispose();
  ctx.beams(bl.map(o => { const e = o.m.elements; return { m: M4(e[12], e[13] + 20, e[14], 26, 520, 26, 0, ctx.R(-.2, .2), ctx.R(-.2, .2)) }; }), 0x7fffe0, .3);
  // drifting snow veils between the canyon walls
  const vg = new THREE.PlaneGeometry(1, 1), vl = []; for (let i = 0; i < (low ? 6 : 16); i++) { const f = ctx.track.frame(i * ctx.track.length / (low ? 6 : 16)); vl.push({ m: M4(f.p.x + ctx.R(-250, 250), LY + 26, f.p.z + ctx.R(-250, 250), 620, 84, 1, ctx.R(6.28)) }); }
  const vm = ctx.mat({ transparent: true, side: THREE.DoubleSide, frag: `float n=texture2D(uN,vec2(vUv.x*1.2-uTime*.05+vA.x,vUv.y*.35+vA.y)).r*texture2D(uN,vec2(vUv.x*3.-uTime*.09,vUv.y*.8)).g; alpha=smoothstep(.12,.5,n)*smoothstep(0.,.25,vUv.x)*smoothstep(1.,.75,vUv.x)*smoothstep(1.,.2,vUv.y)*smoothstep(0.,.2,vUv.y)*.42*smoothstep(20.,120.,dist); col=vec3(.42,.62,.74);` });
  ctx.inst(vg, vm, vl, 'veils'); vg.dispose();
  ctx.motes({ count: 3200, box: 110, size: .17, vel: [-9, -6, 5], wob: 2, color: 0xdff2ff, hdr: .95, add: false });
}
