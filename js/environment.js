// Environment entry point: sky, lighting, image based reflections and one of five themed worlds.
import * as THREE from 'three';
import { Ctx, releaseNoise } from './env/common.js';
import { buildSky } from './env/sky.js';
import neon from './env/neon.js';
import ice from './env/ice.js';
import volcano from './env/volcano.js';
import orbital from './env/orbital.js';
import alien from './env/alien.js';

const WORLDS = { neon, ice, volcano, orbital, alien };
// sun: direction to the light, colour, intensity; hemi: sky/ground colours; fog: density for foreign materials
const LIGHT = {
  neon: { dir: [-.55, .75, -.38], sun: 0xa9c4ff, si: 1.7, top: 0x6a7dff, bot: 0xff3fae, hi: .95, env: .85, fogC: 0x2a1440, fog: .00042, seed: 11 },
  ice: { dir: [-.45, .55, .70], sun: 0xcfe6ff, si: 2.4, top: 0x4f9fd8, bot: 0x4a7fa8, hi: .78, env: .8, fogC: 0x5d93ad, fog: .00055, seed: 23 },
  volcano: { dir: [.45, .62, -.64], sun: 0xffd2b4, si: 1.6, top: 0x53628c, bot: 0xc83c14, hi: .85, env: .9, fogC: 0x5a1c0c, fog: .0006, seed: 37 },
  orbital: { dir: [.62, .42, .66], sun: 0xfff1dc, si: 3.1, top: 0x33456e, bot: 0x4f8fe0, hi: .75, env: .75, fogC: 0x04060c, fog: .00004, seed: 51 },
  alien: { dir: [-.5, .7, -.5], sun: 0xbfffe6, si: 1.6, top: 0x6a5cff, bot: 0x1c8c88, hi: .75, env: .85, fogC: 0x0f3f3c, fog: .00055, seed: 67 },
};

export function buildEnvironment(track, scene, Q, renderer) {
  const theme = WORLDS[track.def.theme] ? track.def.theme : 'neon', L = LIGHT[theme], ctx = new Ctx(track, scene, Q, renderer, L.seed), { group, U } = ctx;
  const old = { tm: renderer.toneMapping, ac: renderer.autoClear }; renderer.toneMapping = THREE.NoToneMapping;
  U.uSun.value.set(...L.dir).normalize(); U.uSunC.value.set(L.sun).multiplyScalar(L.si * .5); U.uAmbT.value.set(L.top).multiplyScalar(L.hi * .3); U.uAmbB.value.set(L.bot).multiplyScalar(L.hi * .3);
  const dome = buildSky(ctx, theme);

  // --- reflections: the real sky plus big soft light panels so metal always has something to catch
  const es = new THREE.Scene(), panels = [], pg = new THREE.BoxGeometry(1, 1, 1);
  const panel = (c, k, x, y, z, sx, sy, sz) => { const m = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.lookAt(0, 0, 0); es.add(m); panels.push(m); };
  panel(0xffffff, 5, 6, 26, 4, 5, 34, .2); panel(L.sun, 9, L.dir[0] * 34, L.dir[1] * 34, L.dir[2] * 34, 7, 7, .2);
  panel(track.def.color, 6, -32, 3, 6, 46, 2.2, .2); panel(track.def.color2, 6, 32, 3, -6, 46, 2.2, .2); panel(track.def.color, 3, 4, 10, 36, 26, 1.4, .2); panel(track.def.color2, 3, -4, 12, -36, 26, 1.4, .2); panel(L.bot, .55, 0, -30, 0, 60, 60, .2);
  const pmrem = new THREE.PMREMGenerator(renderer); es.add(dome); const envRT = pmrem.fromScene(es, .015, .1, 9000, { size: Q.env ? 256 : 64 }); group.add(dome); pmrem.dispose(); pg.dispose(); panels.forEach(m => m.material.dispose());
  renderer.toneMapping = old.tm; renderer.autoClear = old.ac;

  // --- lights
  const sun = new THREE.DirectionalLight(L.sun, L.si); sun.userData.offset = U.uSun.value.clone().multiplyScalar(140); sun.position.copy(ctx.c).add(sun.userData.offset); sun.target.position.copy(ctx.c);
  if (Q.shadows) { sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const c = sun.shadow.camera; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 10; c.far = 320; sun.shadow.bias = -.0004; sun.shadow.normalBias = .06; sun.shadow.radius = 3; sun.shadow.intensity = .85; }
  const hemi = new THREE.HemisphereLight(L.top, L.bot, L.hi * 1.15); group.add(sun, sun.target, hemi);

  const prev = { fog: scene.fog, bg: scene.background, env: scene.environment, ei: scene.environmentIntensity };
  scene.fog = new THREE.FogExp2(L.fogC, L.fog); scene.background = null; scene.environment = envRT.texture; scene.environmentIntensity = L.env;

  WORLDS[theme](ctx);
  scene.add(group);
  return {
    group, sun, hemi, envMap: envRT.texture,
    update(time, dt, camPos) { U.uTime.value = time; for (const f of ctx.upd) f(time, dt, camPos); },
    dispose() {
      scene.remove(group); for (const d of ctx.disp) d.dispose(); sun.shadow.map?.dispose(); sun.dispose(); hemi.dispose(); envRT.dispose(); releaseNoise();
      if (scene.environment === envRT.texture) { scene.environment = prev.env; scene.environmentIntensity = prev.ei; scene.fog = prev.fog; scene.background = prev.bg; }
    },
  };
}
