# FORMULA RUSH — module contracts (no build step, ES modules, three r180)

Import with `import * as THREE from 'three'` and `'three/addons/...'` (import map in index.html -> ./vendor/three). Only these addon
folders are vendored: postprocessing, shaders, utils, objects, environments, geometries. No network assets: everything (textures, audio, models) is
procedural. Units: metres, seconds. UI language: Brazilian Portuguese. Never use emoji. `js/track.js` + `js/tracks.js` are done; read them.

Visual identity: cinematic night sci-fi, ACES tone mapping, HDR emissive (values >1 bloom). Colours per map: `def.color`, `def.color2`.
Quality object `Q = { level:'low'|'medium'|'high'|'ultra', shadows:bool, particles:0..1, detail:0..1, bloom:bool, post:bool, env:bool }` is passed to
constructors that need it. Low must run on mid-range phones (draw calls < ~120, few textures, no extra passes). Use InstancedMesh / merged geometry.
Everything disposable gets `dispose()`. All `update(...)` functions must not allocate per frame.

| File | Owner | Exports |
|---|---|---|
| js/track.js, tracks.js, physics.js, ai.js, race.js, camera.js, main.js, config.js | core (orchestrator) | |
| js/vehicles.js, js/garage.js | vehicles | below |
| js/trackmesh.js | trackmesh | below |
| js/environment.js | environment | below |
| js/fx.js, js/postfx.js, js/audio.js | fx | below |
| js/ui.js, js/input.js, css/style.css, index.html | ui | below |
| js/net.js, server/relay.js, server/static.js, tests/net-*.js | net | below |

## Ship state (created by physics.js; everybody else READS it)
`ship = { id, name, isBot, isLocal, isRemote, cls:'speedster'|'agile'|'heavy'|'balanced', look, color(hex string), pos:Vector3, quat:Quaternion (local +Z forward, +Y up,
 right = -X), vel:Vector3, speed (m/s, 0..~170), throttle 0..1, brake 0..1, steer -1..1 (+ = right), nitro:bool, boost 0..1 (pad boost remaining), drift 0..1, airborne:bool, energy 0..100,
 s (m along lap), x (lateral m), lane, lap, place, finished, eliminated, fx:{shield:s, phase:s, stabil:s, gravity:s (seconds remaining, 0=off)}, abilityIndex, cooldowns:number[6], score, combo }`
Rendering uses interpolated `ship.rpos`, `ship.rquat` (Vector3/Quaternion).
Look: `{ cls, color:'#rrggbb', color2:'#rrggbb', glow:'#rrggbb', livery:0..4, trail:0..4, nitroFx:0..3, plate:'PILOT name', number:0..99 }`

## vehicles.js
- `CLASSES`: import from './config.js' (id,name,desc,stats). Do not redefine.
- `buildShip(look, Q) -> { group:THREE.Group, thrusters:[{pos:Vector3(local), radius}], update(ship, dt, time), setLook(look), dispose(), cockpit:Vector3 (local eye point) }`
  group origin = hover centre, ~7.5 m long, ~4 m wide, ~1.6 m tall, nose toward +Z. update animates engine glow, flaps/airbrakes by steer/brake, magnetic pads.
- `setTrackGlow(uniforms)` see below: ship materials use a shared `glowUniforms` for moving neon reflections: exported `glowUniforms = {uC1:{value:Color}, uC2:{value:Color}, uS:{value:number}, uAmt:{value:0..1}, uRight:{value:Vector3}, uUp, uFwd}` which the core sets every frame from the track frame. The shader reflects the view vector and intersects virtual light strips (left strip colour 1, right strip colour 2, overhead gates scrolling with uS).
- garage.js: `class Garage { constructor(renderer, Q); scene; camera; setLook(look); update(dt); resize(w,h); drag(dx,dy); dispose() }` – showroom with turntable, reflective floor, light rigs.

## trackmesh.js
- `buildTrackMesh(track, Q) -> { group, update(time, camPos), dispose(), setObstacleTime(t), collectRing(id), resetRings() }`
  Builds: road ribbon (gaps omitted), branches, underside/hull, edge barriers with neon, boost pads, ramps' lips, tunnels, arch gates (`track.gates`), start/finish structure at s=0 with start grid (cars start at s = -12 - row*11, i.e. behind the line), holographic arrows before turns, rings, moving obstacles (`track.obstacles`, position `track.obstacleX(o,t)`, `track.obstacleY(o,t)`; half width `hw`, half length `hl`, height `h`; crusher hangs at y>0 and slams to 0), loop support rings, pylons.
  Surface y=0 is exactly the ribbon (`track.point(s,x,0)`). Playable lateral range is |x| <= w/2; barriers stand at w/2..w/2+1.2, about 1.4 m tall. Ships hover at ~1.1 m.

## environment.js
- `buildEnvironment(track, scene, Q, renderer) -> { group, sun:DirectionalLight|null, update(time, dt, camPos), dispose(), envMap }` sets scene.fog, scene.background/sky dome, scene.environment (PMREM), lights. Theme = `track.def.theme` in neon|ice|volcano|alien|orbital. `sun` has castShadow when Q.shadows; core moves it with the player.
  Scenery must never intersect the track: use `track.distXZ(x,z,minY,maxY)` (>= 40 m from the ribbon for anything that reaches ribbon height).

## fx.js
- `class FX { constructor(scene, Q); addShip(ship, thrusters); removeShip(ship); update(dt, time, camera); emit(kind, {pos, normal?, vel?, color?, power?, ship?}); clear(); dispose() }`
  kinds: 'spark','collision','land','perfect','shockwave','shield','phase','gravity','stabil','nitro','boost','ring','explosion','dust','respawn'. Owns ribbons (engine trails, style look.trail), nitro flames (look.nitroFx), speed streaks around the camera.
- postfx.js: `class PostFX { constructor(renderer, Q); render(scene, camera, params:{speed 0..1, nitro 0..1, hit 0..1, time, dt}); resize(w,h,pixelRatio); setQuality(Q); dispose() }` bloom + final grade (ACES, radial blur/chromatic aberration by speed, vignette, grain, shock distortion `params.shock={x,y,t}|null`); falls back to a direct render when !Q.post.
- audio.js: `class GameAudio { unlock(); setVolumes(music,sfx); music(name|null) ('menu','neon','ice','volcano','alien','orbital'); engine(ship|null, inTunnel); play(name, gain=1, pan=0) names: ui, uiBack, count, go, nitro, boost, collision, scrape, land, perfect, shield, shockwave, phase, gravity, stabil, ring, lap, finish, trick, eliminate, warning ; ambience(theme|null); suspend(); resume() }`

## ui.js  (DOM only; no three)
- `class UI { constructor(root, handlers) }`. All user-entered text via textContent. Screens, HUD and events are specified in the ui agent's brief.
- input.js: `class Input { constructor(settings); state = { steer:-1..1 (right +), throttle, brake, drift, nitro, ability, pitch:-1..1, roll:-1..1 }; poll() returns state; on(action, fn) for edge actions 'camera','pause','nextAbility','respawn','lookback'; setTouchVisible(b); dispose() }` keyboard + gamepad + multitouch.

## net.js
- `createNet() -> Net` event-emitter for private rooms; host-authoritative lobby, each human simulates own ship, host simulates bots. Details in the net agent's brief.
