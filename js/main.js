// Entry point: owns the renderer, settings, scene lifecycle and glues race <-> visuals <-> UI <-> network.
import * as THREE from 'three';
import { Track } from './track.js'; import { TRACKS, trackById } from './tracks.js';
import { QUALITY, DEFAULT_LOOK, GP_POINTS } from './config.js';
import { placeShip } from './physics.js'; import { Race, makeBots, rngFrom, respawn } from './race.js'; import { BotDriver } from './ai.js'; import { RaceCamera } from './camera.js';
import { buildShip, glowUniforms } from './vehicles.js'; import { Garage } from './garage.js'; import { buildTrackMesh } from './trackmesh.js'; import { buildEnvironment } from './environment.js';
import { Pickups } from './pickups.js'; import { FX } from './fx.js'; import { PostFX } from './postfx.js'; import { GameAudio } from './audio.js'; import { UI } from './ui.js'; import { Input } from './input.js'; import { createNet, RemoteInterp } from './net.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, params = new URLSearchParams(location.search), wait = ms => new Promise(r => setTimeout(r, ms));
const store = { get(k, d) { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return { ...d }; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be blocked */ } } };
const settings = store.get('fr.settings', { quality: 'auto', music: .55, sfx: .8, camera: 0, assist: true, invertPitch: false, touchMode: 'buttons', shake: true, showFps: false });
const profile = store.get('fr.profile', { look: { ...DEFAULT_LOOK }, name: 'PILOTO', credits: 0, xp: 0, records: {}, bestScore: 0, wins: 0, races: 0 }); profile.look = { ...DEFAULT_LOOK, ...profile.look };
const save = () => { store.set('fr.settings', settings); store.set('fr.profile', profile); };

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const mobile = Input.isTouch?.() || /Android|iPhone|iPad/i.test(navigator.userAgent);
function autoQuality() {
  let g = ''; try { const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); g = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { /* masked */ }
  if (/swiftshader|llvmpipe|software/i.test(g)) return 'low';
  if (mobile) return /Apple|Adreno \(TM\) (6[5-9]|7|8)|Mali-G(7[1-9]|6[1-9]\d|7\d\d)|Immortalis|Xclipse/i.test(g) ? 'medium' : 'low';
  return /Intel(?!.*Arc)|UHD|HD Graphics|Iris/i.test(g) ? 'medium' : 'high';
}
let autoLevel = autoQuality(); const level = () => params.get('q') || (settings.quality === 'auto' ? autoLevel : settings.quality); const quality = () => QUALITY[level()] || QUALITY.medium;

const audio = new GameAudio(), input = new Input(settings), net = createNet(); let ui, post = new PostFX(renderer, quality());
let W = 1, H = 1, scale = 1;
function resize() {
  W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); const Q = quality(), pr = clamp(Math.min(devicePixelRatio || 1, mobile ? 1.6 : 2) * Q.scale * scale, .4, 2.5);
  renderer.setPixelRatio(pr); renderer.setSize(W, H, false); post.resize(W, H, pr); world?.cam.resize(W, H); garage?.resize(W, H);
}
addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));

// ---------------------------------------------------------------- world: everything that lives for one race
let world = null, garage = null, screen = 'menu', state = 'boot', busy = false, gp = null, lastCfg = null, over = null; const trackCache = new Map();
const getTrack = id => { const d = trackById(id); if (!trackCache.has(d.id)) trackCache.set(d.id, new Track(d)); return trackCache.get(d.id); };
const params3 = { speed: 0, nitro: 0, hit: 0, time: 0, dt: 0, shock: null }, tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function disposeWorld() {
  if (!world) return; const w = world; world = null; w.fx.dispose(); w.items?.dispose(); w.mesh.dispose(); w.env.dispose(); for (const s of w.race.ships) s.view?.dispose();
  w.scene.environment = null; w.scene.background = null; w.scene.clear(); renderer.renderLists.dispose();
}
async function buildWorld(cfg, onP = () => {}) {
  disposeWorld(); const Q = quality(), track = getTrack(cfg.trackId), scene = new THREE.Scene(); renderer.shadowMap.enabled = Q.shadows; post.setQuality(Q);
  onP(.12, 'Gerando circuito'); await wait(16); const mesh = buildTrackMesh(track, Q); scene.add(mesh.group);
  onP(.4, 'Construindo ' + track.def.name); await wait(16); const env = buildEnvironment(track, scene, Q, renderer); if (!env.group.parent) scene.add(env.group);
  onP(.7, 'Preparando naves'); await wait(16);
  const race = new Race({ track, mode: cfg.mode, laps: cfg.laps, participants: cfg.participants, seed: cfg.seed }), fx = new FX(scene, Q);
  for (const s of race.ships) { s.view = buildShip(s.look, Q); scene.add(s.view.group); if (Q.shadows) s.view.group.traverse(o => { if (o.isMesh && !o.material.transparent) o.castShadow = true; }); fx.addShip(s, s.view.thrusters); if (s.isLocal) { s.assist = settings.assist ? .55 : .26; } await wait(0); }
  const cam = new RaceCamera(track); cam.mode = settings.camera | 0; cam.resize(W, H); glowUniforms.uC1.value.set(track.def.color); glowUniforms.uC2.value.set(track.def.color2); glowUniforms.uAmt.value = 1;
  const w = { cfg, Q, track, scene, mesh, env, race, fx, cam, focus: race.local || race.ships[0], count: null, frame: track.frame(0), interp: new Map(), shipById: new Map(race.ships.map(s => [s.id, s])) };
  if (race.local && race.mode !== 'time') { w.items = new Pickups(track, race.local); scene.add(w.items.group); }
  race.on((k, s, d) => onRace(w, k, s, d)); onP(.88, 'Compilando shaders'); await wait(16);
  for (const s of race.ships) s.view.group.position.copy(s.pos); try { renderer.compile(scene, cam.cam); } catch (e) { console.warn(e); }
  world = w; onP(1, 'Pronto'); return w;
}

// ---------------------------------------------------------------- race events -> effects, sound, UI
const near = (w, s) => { const d = s.rpos.distanceTo(w.cam.cam.position); return clamp(1 - d / 160, 0, 1); };
function shock(w, p) { tmp.copy(p).project(w.cam.cam); if (tmp.z < 1) params3.shock = { x: tmp.x * .5 + .5, y: tmp.y * .5 + .5, t: 0 }; }
function onRace(w, k, s, d) {
  if (w !== world) return; const { fx, cam } = w, me = s && s === w.focus && !w.attract, g = s ? (me ? 1 : near(w, s) * .5) : 1, live = !w.attract, snd = (n, v = 1) => live && g * v > .03 && audio.play(n, g * v), P = s?.rpos;
  const fxe = (n, o = {}) => s && (me || g > .02) && fx.emit(n, { pos: P, normal: s.f.N, vel: s.vel, ship: s, power: 1, ...o }), side = d?.side || 0, edge = () => tmp2.copy(P).addScaledVector(s.f.R, side * 2);
  switch (k) {
    case 'wall': fxe('collision', { pos: edge(), power: d.power }); snd('collision', .4 + d.power * .6); if (me) { cam.hit(d.power * .7); w.hit = d.power; } break;
    case 'scrape': if ((s.scr = (s.scr || 0) + 1) % 5 === 0) fxe('spark', { pos: edge(), power: .5 }); if (me && s.scr % 24 === 0) audio.play('scrape', .5); break;
    case 'bump': fxe('collision', { pos: d.pos, power: d.power }); snd('collision', .3 + d.power * .5); if (me || d.other === w.focus) { cam.hit(d.power * .5); } break;
    case 'obstacle': fxe('explosion', { power: .8 }); snd('collision', 1); if (me) { cam.hit(1); w.hit = 1; } break;
    case 'crashland': fxe('land', { power: 1.5 }); fxe('collision'); snd('collision'); if (me) { cam.hit(.9); w.hit = .7; ui.event('notice', { text: 'ATERRISSAGEM RUIM', kind: 'bad' }); } break;
    case 'land': fxe(d.perfect ? 'perfect' : 'land', { power: clamp(d.hard / 25, .3, 1.4) }); snd(d.perfect ? 'perfect' : 'land'); if (me) { cam.hit(clamp(d.hard / 60, .1, .45)); if (d.perfect) ui.event('perfect', {}); } break;
    case 'boost': fxe('boost'); snd('boost', .8); break;
    case 'ring': fxe('ring', { pos: w.track.point(d.ring.s, d.ring.x, d.ring.y) }); if (me) { audio.play('ring'); w.mesh.collectRing(d.ring.id); } break;
    case 'ringsReset': w.mesh.resetRings(); break;
    case 'trick': if (me) { ui.event('trick', d); audio.play('trick', .7); } break;
    case 'respawn': fxe('respawn'); snd('phase', .6); if (me) { ui.fade(true); setTimeout(() => ui.fade(false), 380); cam.reset(); } break;
    case 'ability': { const n = { overdrive: 'nitro' }[d.id] || d.id; fxe(n, { power: 1 }); snd(n); if (me && w.online && !d.remote) net.sendEvent('ability', { id: s.id, index: d.index }); if (d.id === 'shockwave' && live) { shock(w, P); if (me) cam.hit(.3); } if (!me && w.online && !s.isRemote && s.isBot) net.sendEvent('ability', { id: s.id, index: d.index }); break; }
    case 'power': if (me) { fxe('ring', { pos: w.track.point(d.item.s, d.item.x, 2.7) }); audio.play('ring'); w.items?.take(d.item); ui.event('power', { index: d.item.ability }); } break;
    case 'shocked': if (me) { cam.hit(.8); w.hit = .5; ui.event('notice', { text: 'PULSO DE ' + d.by.name, kind: 'bad' }); } break;
    case 'blocked': if (me) ui.event('notice', { text: 'ESCUDO ABSORVEU O PULSO', kind: 'good' }); break;
    case 'place': if (live && w.race.time - (w.placeT || 0) > 1.2) { w.placeT = w.race.time; } break;
    case 'lap': if (me) { const id = w.track.id, r = profile.records[id] ||= {}; const rec = !r.lap || d.time < r.lap; if (rec) { r.lap = d.time; r.splits = w.splits?.slice(); save(); } w.splits = []; ui.event('lap', { n: d.n, time: d.time, best: d.best }); if (rec && (d.n > 0)) ui.event('record', { time: d.time }); audio.play('lap'); } break;
    case 'finalLap': if (me) { ui.event('finalLap', {}); audio.play('warning', .6); } break;
    case 'finish': if (w.online && !s.isRemote) net.sendEvent('finish', { id: s.id, time: d.time, best: s.bestLap, score: s.score }); if (me) finishLocal(w); else if (w.shown) showResults(w); break;
    case 'eliminated': fxe('explosion', { power: 1.6 }); if (live) audio.play('eliminate', .8); s.view.group.visible = false; s.hidden = true; if (w.online && net.room?.isHost) net.sendEvent('elim', { id: s.id }); if (live) ui.event('eliminated', { name: s.name }); if (me) finishLocal(w); else if (w.shown) showResults(w); break;
  }
}

// ---------------------------------------------------------------- starting races
const localEntry = () => ({ id: 'me', name: profile.name || 'PILOTO', look: { ...profile.look, plate: profile.name || 'PILOTO' }, isLocal: true });
async function launch(cfg, { online = null } = {}) {
  if (busy) return; busy = true; state = 'loading'; try {
    ui.showPause(false); ui.show('none'); ui.setLoading(.05, 'Carregando'); audio.music(null); audio.engine(null); await wait(30);
    const w = await buildWorld(cfg, (p, t) => ui.setLoading(p, t)); w.online = online; w.race.remoteRules = !!online && !net.room?.isHost; w.splits = [];
    ui.setTrack(w.track); ui.show('race'); input.setTouchVisible(true); audio.music(w.track.def.theme); audio.ambience(w.track.def.theme); frame(performance.now()); await wait(60); ui.hideLoading(); state = 'race'; w.paused = false; w.dnf = false;
    if (online) { net.loaded(); w.count = { at: null }; if (pendingGo) w.count.at = pendingGo; } else w.count = { at: performance.now() + 3900 };
    if (params.has('auto')) { w.focus.driver = new BotDriver(w.focus, w.track, +params.get('auto') || 3); }
  } catch (e) { console.error(e); ui.hideLoading(); ui.show('menu'); ui.event('notice', { text: 'Falha ao carregar a corrida: ' + e.message, kind: 'bad' }); } finally { busy = false; }
}
function startRace(c) {
  if (net.room) { ui.show('online'); ui.toast(net.room.isHost ? 'Você está numa sala. Inicie por aqui ou saia dela para correr sozinho.' : 'Você está numa sala. Aguarde o anfitrião iniciar ou saia dela para correr sozinho.', 'bad'); return; }
  lastCfg = { ...c }; gp = null; const seed = Math.random() * 1e9 | 0;
  if (c.mode === 'gp') { gp = { round: 0, level: c.level, bots: Math.max(3, c.bots || 7), laps: c.laps || 2, order: TRACKS.map(t => t.id), field: null, pts: {} }; gp.field = makeBots(gp.bots, gp.level, seed); return gpRace(); }
  const bots = c.mode === 'time' || c.mode === 'free' ? 0 : c.mode === 'elim' ? Math.max(3, c.bots) : c.bots; const list = makeBots(bots, c.level, seed); list.splice(Math.ceil(list.length * .7), 0, localEntry());
  return launch({ ...c, participants: list, seed });
}
function gpRace() { const id = gp.order[gp.round], list = [...gp.field].sort((a, b) => (gp.pts[a.id] || 0) - (gp.pts[b.id] || 0)); list.splice(Math.ceil(list.length * .7), 0, localEntry()); return launch({ mode: 'gp', trackId: id, laps: gp.laps, participants: list, seed: Math.random() * 1e9 | 0 }); }
function finishLocal(w) {
  if (w.done || w.attract) return; w.done = true; w.doneT = performance.now(); audio.play('finish'); input.setTouchVisible(false); const s = w.race.local; if (!s) return;
  ui.event('notice', { text: s.eliminated ? 'ELIMINADO' : `${s.place}º LUGAR`, kind: s.place <= 3 && !s.eliminated ? 'good' : 'info' });
  setTimeout(() => { if (world !== w) return; settle(w, () => { w.shown = true; showResults(w, true); }); }, 2600);
}
// play out the rest of a local race in short slices, so the page never freezes before the results
function settle(w, done) {
  const { race } = w, out = race.local.eliminated, t0 = performance.now(), end = out ? 900 : race.time + 90;
  if (w.online || race.mode === 'free') return done();
  const slice = () => {
    if (world !== w) return; const t = performance.now();
    while (!race.over && race.time < end && (out || race.ships.some(s => !s.finished && !s.eliminated))) { race.step(); if (performance.now() - t > 10) { if (performance.now() - t0 > (out ? 6000 : 2500)) break; return setTimeout(slice, 0); } }
    done();
  };
  slice();
}
// quick race and Grand Prix share rules, so they share a record; the others keep their own
const recordKey = m => ({ time: 'time', battle: 'battle' })[m] || 'race';
function showResults(w, first = false) {
  const { race } = w, me = race.local, rows = race.results(), mine = rows.find(r => r.isLocal); if (!mine) return;
  if (first) {
    const key = recordKey(race.mode), r = profile.records[w.track.id] ||= {}; w.record = !!me.finishTime && w.cfg.laps === 3 && race.mode !== 'elim' && (!r[key] || me.finishTime < r[key]); if (w.record) r[key] = me.finishTime;
    w.rewards = { credits: Math.round((race.ships.length - me.place + 1) * 60 + me.score * .08 + (me.place === 1 && race.ships.length > 1 ? 250 : 0)), xp: Math.round(100 + me.score * .05 + (race.ships.length - me.place) * 25) };
    profile.credits += w.rewards.credits; profile.xp += w.rewards.xp; profile.races++; if (me.place === 1 && race.ships.length > 1) profile.wins++; profile.bestScore = Math.max(profile.bestScore, Math.round(me.score)); save();
    if (gp) { const K = r => r.isLocal ? 'me' : r.id; rows.forEach((r, i) => { gp.pts[K(r)] = (gp.pts[K(r)] || 0) + (GP_POINTS[i] || 0); }); gp.names = Object.fromEntries(rows.map(r => [K(r), r])); }
  }
  const hl = [{ label: 'Velocidade máxima', value: Math.round(me.topSpeed * 3.6) + ' km/h' }, { label: 'Maior tempo no ar', value: me.maxAir.toFixed(1).replace('.', ',') + ' s' }, { label: 'Melhor manobra', value: me.bestTrick ? `${me.bestTrick.name} +${me.bestTrick.points}` : '-' }, { label: 'Batidas', value: String(me.hits) }];
  let G = null; if (gp) G = { round: gp.round + 1, rounds: gp.order.length, final: gp.round + 1 >= gp.order.length, standings: Object.entries(gp.pts).map(([id, points]) => ({ name: gp.names[id].name, points, isLocal: id === 'me', isBot: id !== 'me' })).sort((a, b) => b.points - a.points) };
  state = 'results'; ui.showResults({ mode: race.mode, trackName: w.track.def.name, place: mine.place, time: me.finishTime, bestLap: me.bestLap, score: Math.round(me.score), rows, highlights: hl, rewards: w.rewards, record: w.record, online: !!w.online, isHost: !!net.room?.isHost, gp: G });
}
function toMenu(dest = 'menu') { gp = null; state = 'menu'; input.setTouchVisible(false); ui.showPause(false); audio.engine(null); audio.ambience(null); audio.music('menu'); ui.show(dest); attract(); }
// a live bot race runs behind the menus
let attractId = null; async function attract(id = attractId || lastCfg?.trackId || 'neon') {
  if (busy) return; busy = true; attractId = id; try { const list = makeBots(level() === 'low' ? 3 : 6, 3, Math.random() * 1e6 | 0); const w = await buildWorld({ trackId: id, mode: 'race', laps: 99, participants: list, seed: 7 }); w.attract = true; w.race.start(); for (let i = 0; i < 120 * 9; i++) w.race.step(); } catch (e) { console.error(e); } finally { busy = false; ui.hideLoading(); }
}

// ---------------------------------------------------------------- online
let pendingGo = null, netT = 0; const flagsOf = s => (s.nitro ? 1 : 0) | (s.airborne ? 2 : 0) | (s.fx.shield > 0 ? 4 : 0) | (s.fx.phase > 0 ? 8 : 0) | (s.boost > 0 ? 16 : 0) | (s.finished ? 32 : 0) | (s.eliminated ? 64 : 0) | (s.fx.stabil > 0 ? 128 : 0) | (s.fx.gravity > 0 ? 256 : 0) | (s.drift > .4 ? 512 : 0) | (s.brake > .2 ? 1024 : 0);
function startOnline() {
  const r = net.room; if (!r?.isHost) return; const c = r.config, hum = r.players.filter(p => p.connected !== false), seed = Math.random() * 1e9 | 0;
  const nb = clamp(Math.max(c.bots | 0, c.mode === 'elim' ? 1 : 0), 0, Math.max(0, c.total - hum.length)), bots = makeBots(nb, c.level, seed).map(b => ({ ...b, owner: r.myId, cls: b.look.cls }));
  const list = [...bots, ...hum.map(p => ({ id: p.id, name: p.name, look: { ...p.look, plate: p.name }, isBot: false, owner: p.id, cls: p.look.cls }))]; const rr = rngFrom(seed); list.sort(() => rr() - .5); net.start({ participants: list, config: c, seed });
}
function resumeAt(p) { const w = world, s = w?.race.local, q = p.ships?.find(x => x.id === s?.id); if (!q) return; placeShip(s, w.track, q.s, clamp(q.x, -8, 8), 0); s.prog = q.lap * w.track.length + q.s; s.maxLap = s.lap = Math.max(0, q.lap); s.score = q.score || 0; s.fx.phase = 3; w.cam.reset(); w.rejoin = true; for (const e of p.events || []) netEvent(e); }
function onlineCfg(p) { const me = net.room.myId; return { trackId: p.config.trackId, laps: p.config.laps, mode: p.config.mode, seed: p.seed, participants: p.participants.map(q => ({ ...q, level: q.level ?? p.config.level, isLocal: q.id === me, isRemote: (q.owner || q.id) !== me })) }; }
net.on('start', p => { pendingGo = null; gp = null; const go = () => busy ? setTimeout(go, 100) : launch(onlineCfg(p), { online: p }); go(); });
net.on('go', p => { pendingGo = p.startAt; if (world?.online && world.count) world.count.at = p.startAt; });
net.on('resync', p => { if (!p?.participants || world?.online && !world.lost) return; pendingGo = p.startAt; const go = () => busy ? setTimeout(go, 100) : launch(onlineCfg(p), { online: p }).then(() => resumeAt(p)); go(); });
net.on('states', m => { const w = world; if (!w?.online) return; for (const q of m.ships) { const s = w.shipById.get(q.id); if (!s || !s.isRemote) continue; let i = w.interp.get(s.id); if (!i) w.interp.set(s.id, i = new RemoteInterp()); i.push(q); } });
function netEvent(m) {
  const w = world; if (!w?.online || !m?.data) return; const s = w.shipById.get(m.data.id); if (!s) return;
  if (m.type === 'elim') { if (w.race.remoteRules) w.race.eliminate(s); return; } if (!s.isRemote) return;
  if (m.type === 'ability') w.race.useAbility(s, clamp(m.data.index | 0, 0, 5), true);
  else if (m.type === 'finish' && Number.isFinite(m.data.time)) { s.bestLap = m.data.best || null; s.score = m.data.score || s.score; w.race.finish(s, m.data.time); }
}
net.on('event', netEvent);
net.on('peerLeft', p => { const w = world; ui?.event('net', { text: (p?.name || 'Um piloto') + ' caiu. Aguardando reconexão.' }); if (!w?.online || !net.room?.isHost) return; const s = w.shipById.get(p.id); if (s && s.isRemote && !s.finished) { s.isRemote = false; s.takeover = true; s.fwd.copy(s.f.T); s.up.copy(s.f.N); s.pos.copy(s.rpos); s.driver = new BotDriver(s, w.track, 1); } });
net.on('peerBack', p => { const w = world; ui?.event('net', { text: (p?.name || 'Piloto') + ' voltou.' }); const s = w?.shipById.get(p?.id); if (s?.takeover) { s.takeover = false; s.isRemote = true; s.driver = null; w.interp.delete(s.id); } });
net.on('closed', r => { const w = world; if (w?.online) { w.online = null; for (const s of w.race.ships) if (s.isRemote) { s.isRemote = false; s.driver ||= new BotDriver(s, w.track, s.level ?? 2); s.fwd.copy(s.f.T); s.up.copy(s.f.N); } w.race.remoteRules = false; ui.event('net', { text: 'Conexão perdida. A corrida segue contra bots.' }); } });
const iv = { pos: [0, 0, 0], quat: [0, 0, 0, 1], vel: [0, 0, 0] };
function netFrame(w, now) {
  const T = net.now();
  for (const s of w.race.ships) if (s.isRemote && !s.eliminated) {
    const i = w.interp.get(s.id); if (!i || !i.sample(T, iv)) continue; s.rpos.set(iv.pos[0], iv.pos[1], iv.pos[2]); s.rquat.set(iv.quat[0], iv.quat[1], iv.quat[2], iv.quat[3]).normalize(); s.vel.set(iv.vel[0], iv.vel[1], iv.vel[2]);
    s.pos.copy(s.rpos); s.quat.copy(s.rquat); s.speed = s.vel.length(); s.fwd.set(0, 0, 1).applyQuaternion(s.quat); s.up.set(0, 1, 0).applyQuaternion(s.quat); const q = iv; w.track.frame(q.s, s.f);
    s.s = w.track.project(s.pos, q.s, s.f); tmp.subVectors(s.pos, s.f.p); s.x = tmp.dot(s.f.R); s.y = tmp.dot(s.f.N); s.vs = s.vel.dot(s.f.T); s.lap = Math.max(0, q.lap); s.prog = q.lap * w.track.length + q.s; s.energy = q.energy; s.score = q.score;
    const f = q.flags | 0; s.nitro = !!(f & 1); s.airborne = !!(f & 2); s.boost = f & 16 ? .6 : 0; s.drift = f & 512 ? 1 : 0; s.brake = f & 1024 ? 1 : 0; s.throttle = s.rpm = s.nitro ? 1 : clamp(s.speed / 110, 0, 1); if (f & 4) s.fx.shield = Math.max(s.fx.shield, .2); if (f & 8) s.fx.phase = Math.max(s.fx.phase, .2); else if (s.fx.phase > .3) s.fx.phase = .3; if (f & 128) s.fx.stabil = Math.max(s.fx.stabil, .2);
    s.lane = 0; for (let j = 0; j < w.track.branches.length; j++) { const b = w.track.branches[j]; if (w.track.inRange(s.s, b.s0, b.s1) && s.x * b.side > s.f.w / 2) s.lane = j + 1; }
  }
  if (now - netT > 50 && w.race.running) { netT = now; const L = w.track.length; net.sendStates(w.race.ships.filter(s => !s.isRemote && !s.eliminated).map(s => ({ id: s.id, t: T, pos: s.rpos.toArray(), quat: s.rquat.toArray(), vel: s.vel.toArray(), s: s.s, x: s.x, lap: Math.round((s.prog - s.s) / L), flags: flagsOf(s), energy: s.energy, score: s.score }))); }
}

// ---------------------------------------------------------------- frame
let last = performance.now(), fpsT = 0, fpsN = 0, slowT = 0, abilityHeld = false, time = 0;
const hudS = { standings: [], dots: [] };
function pollInput(w) {
  const s = w.race.local, st = input.poll(); if (!s || w.done) return; if (params.has('auto')) { return; } const I = s.input, trick = st.trick;
  I.steer = st.steer; I.throttle = st.throttle; I.brake = s.airborne ? 0 : st.brake; I.drift = st.drift; I.nitro = st.nitro; I.roll = trick ? st.roll : 0; I.pitch = trick ? st.pitch : 0;
  if (st.ability && !abilityHeld && w.race.running) { if (!w.race.useAbility(s) && w.race.mode !== 'time') audio.play('uiBack', .5); } abilityHeld = st.ability;
}
function hud(w) {
  const r = w.race, s = w.focus, L = w.track.length, n = r.ships.length; w.hudN = (w.hudN || 0) + 1; const full = w.hudN % 6 === 1;
  if (full) {
    hudS.standings = r.order.map(o => ({ id: o.id, name: o.name, gap: o === s ? 0 : (o.prog - s.prog) / Math.max(40, s.speed), isLocal: o === s, isBot: o.isBot, isRemote: o.isRemote, eliminated: o.eliminated, finished: o.finished, color: o.color }));
    let rw = null; for (const o of r.ships) if (o !== s && !o.eliminated) { const u = w.track.delta(o.s, s.s); if (u < 0 && u > -30 && (!rw || -u < rw.dist)) rw = { side: Math.abs(o.x - s.x) < 3 ? 0 : Math.sign(o.x - s.x), dist: -u }; } hudS.rearWarn = rw;
    const i = Math.floor(s.s / 100); if (w.splits && r.running && i > w.splits.length - 1 && s.lap === (s.maxLap || 0)) w.splits[i] = r.time - s.lapStart; const ref = profile.records[w.track.id]?.splits; hudS.delta = ref && ref[i] && w.splits?.[i] && r.running ? w.splits[i] - ref[i] : null;
  }
  while (hudS.dots.length < n) hudS.dots.push({}); hudS.dots.length = n; for (let i = 0; i < n; i++) { const o = r.ships[i], d = hudS.dots[i]; d.x = o.rpos.x; d.z = o.rpos.z; d.color = o.color; d.isLocal = o === s; d.hidden = o.eliminated; }
  Object.assign(hudS, { mode: r.mode, place: s.place, total: n, speedKmh: s.speed * 3.6, lap: Math.min(r.laps, s.lap + 1), laps: r.laps, time: s.finished ? s.finishTime : r.time, lapTime: Math.max(0, r.time - s.lapStart), bestLap: s.bestLap, energy: s.energy, nitro: s.nitro, abilityIndex: s.abilityIndex, powers: s.powers, charges: s.charges, score: s.score, combo: s.combo, comboTime: clamp(s.comboT / 7, 0, 1), wrongWay: r.running && s.vs < -12, airborne: s.airborne, drift: s.drift, elimIn: r.elimIn, cameraMode: w.cam.mode });
  ui.hud(hudS);
}
function frame(now) {
  const dt = clamp((now - last) / 1000, .0005, .1); last = now; time += dt; const w = world;
  if (screen === 'garage' && garage && state !== 'race' && state !== 'loading') { glowUniforms.uAmt.value = 0; garage.update(dt); params3.speed = params3.nitro = params3.hit = 0; params3.shock = null; params3.time = time; params3.dt = dt; post.render(garage.scene, garage.camera, params3); return; }
  if (!w) { if (!busy) renderer.clear(); return; } glowUniforms.uAmt.value = 1;
  const r = w.race, s = w.focus, paused = w.paused && !w.online;
  if (w.count) { // countdown, shared clock when online
    if (w.count.at !== null) { const left = (w.count.at - (w.online ? net.now() : now)) / 1000, n = Math.ceil(left); if (paused) w.count.at += dt * 1000; if (n <= 3 && n !== w.count.n && !paused) { w.count.n = n; if (n > 0) { ui.countdown(n); audio.play('count'); } }
      if (left <= 0) { w.startAt = w.count.at; w.count = null; r.start(); ui.countdown(0); audio.play('go'); if (w.online && left < -1) { r.time = -left; if (w.rejoin) { s.lapStart = r.time; ui.event('net', { text: 'Reconectado à corrida' }); } } } }
  }
  if (!w.attract && !paused) pollInput(w);
  if (!paused) { if (w.online && r.running && w.count === null) { const t = (net.now() - w.startAt) / 1000; if (Number.isFinite(t)) { const e = t - r.time; if (Math.abs(e) > .3) r.time = t; else r.time += e * .05; } } r.update(dt); if (w.online) netFrame(w, now); }
  if (w.attract) { w.focusT = (w.focusT || 0) - dt; if (w.focusT <= 0) { w.focusT = 22; w.focus = r.order[Math.random() * Math.min(3, r.order.length) | 0]; } }
  // visuals
  const vdt = paused ? 0 : dt; w.t = (w.t || 0) + vdt;
  for (const o of r.ships) { if (o.eliminated) continue; const g = o.view.group; g.position.copy(o.rpos); g.quaternion.copy(o.rquat); g.visible = !(o === s && w.cam.mode === 1 && !w.attract && !w.done); o.view.update(o, vdt, w.t); }
  const cam = w.cam; if (w.attract) cam.cinematic(s, vdt); else { let eye = null; if (cam.mode === 1 && !w.done) eye = tmp2.copy(s.view.cockpit).applyQuaternion(s.rquat).add(s.rpos); const m = cam.mode; if (w.done && m === 1) cam.mode = 0; if (vdt) cam.update(s, vdt, eye, settings.shake); cam.mode = m; }
  cam.cam.updateMatrixWorld(); const f = w.track.frame(s.s, w.frame); glowUniforms.uS.value = s.s; glowUniforms.uRight.value.copy(f.R); glowUniforms.uUp.value.copy(f.N); glowUniforms.uFwd.value.copy(f.T);
  if (w.env.sun) { const L = w.env.sun; if (!w.sunD) w.sunD = L.position.clone().sub(L.target.position).normalize().multiplyScalar(140); L.target.position.copy(s.rpos).addScaledVector(f.T, 28); L.position.copy(L.target.position).add(w.sunD); L.target.updateMatrixWorld(); }
  w.mesh.setObstacleTime(r.time); w.mesh.update(w.t, cam.cam.position); w.env.update(w.t, vdt, cam.cam.position); w.items?.update(w.t, vdt, cam.cam.position); w.fx.update(vdt, w.t, cam.cam);
  w.hit = Math.max(0, (w.hit || 0) - dt * 2.5); params3.speed = w.attract ? .2 : clamp((s.speed - 70) / 130, 0, .85); params3.nitro += (((s.nitro && !w.attract) ? 1 : 0) - params3.nitro) * Math.min(1, dt * 6); params3.hit = w.attract ? 0 : w.hit * .6; params3.time = time; params3.dt = vdt; if (params3.shock) { params3.shock.t += dt * 1.4; if (params3.shock.t > 1) params3.shock = null; }
  if (!w.attract) { audio.engine(paused ? null : s, w.track.inTunnel(s.s)); if (state === 'race') hud(w); }
  post.render(w.scene, cam.cam, params3);
  // adaptive resolution
  if (!busy && document.visibilityState === 'visible') { fpsT += dt; fpsN++; if (fpsT >= 1) { const fps = fpsN / fpsT; fpsT = fpsN = 0; if (settings.showFps) ui.setFps(`${fps.toFixed(0)} FPS  ${(renderer.getPixelRatio()).toFixed(2)}x  ${level()}`); else ui.setFps('');
    if (state === 'race' && !paused && !params.has('fixed')) { if (fps < 48 && scale > .55) { slowT++; if (slowT > 1) { scale = Math.max(.55, scale * (fps < 30 ? .78 : .9)); slowT = 0; resize(); } } else if (fps > 58 && scale < 1) { slowT--; if (slowT < -5) { scale = Math.min(1, scale * 1.08); slowT = 0; resize(); } } else slowT = 0;
      if (fps < 30 && scale <= .56 && settings.quality === 'auto' && (w.lowT = (w.lowT || 0) + 1) > 4) { w.lowT = 0; const o = ['low', 'medium', 'high'], i = o.indexOf(autoLevel); if (i > 0) { autoLevel = o[i - 1]; post.setQuality(quality()); renderer.shadowMap.enabled = quality().shadows; scale = .8; resize(); } } } } }
}

// ---------------------------------------------------------------- UI wiring
const cycleCam = () => { const w = world; if (!w || w.attract) return; w.cam.mode = settings.camera = (w.cam.mode + 1) % 3; w.cam.reset(); save(); ui.event('notice', { text: ['CÂMERA EXTERNA', 'COCKPIT', 'CÂMERA DINÂMICA'][settings.camera], kind: 'info' }); };
const setAbility = n => { const s = world?.race.local; if (s && !world.attract && n < s.powers.length) { s.abilityIndex = s.powers[n]; audio.play('ui', .5); } };
const pause = b => { const w = world; if (!w || w.attract || w.done || state !== 'race') return; w.paused = b; ui.showPause(b); if (!w.online) b ? audio.suspend() : audio.resume(); if (!b) last = performance.now(); };
const handlers = {
  settings, profile, save, net, startRace,
  nextGpRace() { if (!gp) return toMenu('championship'); gp.round++; if (gp.round >= gp.order.length) { toMenu('championship'); return; } gpRace(); },
  rematch() { if (world?.online || net.room) { if (net.room?.isHost) { net.endRace(); startOnline(); } else toMenu('online'); } else if (lastCfg) startRace(lastCfg); },
  restart() { audio.resume(); if (world?.online) return; if (gp) return gpRace(); if (lastCfg) startRace(lastCfg); },
  pause: () => pause(true), resume: () => pause(false),
  quit(dest) { audio.resume(); if (world?.online && dest !== 'online') net.leave(); else if (net.room?.isHost) net.endRace(); if (world) world.online = null; toMenu(dest || 'menu'); },
  setLook(l) { Object.assign(profile.look, l); garage?.setLook(profile.look); save(); },
  setQuality(q) { settings.quality = q; autoLevel = autoQuality(); scale = 1; save(); post.setQuality(quality()); resize(); if (world?.attract) attract(attractId); if (garage) { garage.dispose(); garage = null; if (screen === 'garage') openGarage(); } },
  applySettings() { audio.setVolumes(settings.music, settings.sfx); input.refresh?.(); const w = world, s = w?.race.local; if (s) s.assist = settings.assist ? .55 : .26; if (w && !w.attract) w.cam.mode = settings.camera | 0; save(); },
  sfx: n => audio.play(n), startOnline, garageDrag: (x, y) => garage?.drag(x, y),
  navigate(s) { screen = s; if (s === 'garage') openGarage(); }, previewTrack(id) { if (state === 'menu' && id !== attractId) { clearTimeout(handlers._pt); handlers._pt = setTimeout(() => state === 'menu' && !busy && attract(id), 450); } },
};
function openGarage() { if (!garage) { garage = new Garage(renderer, quality()); garage.resize(W, H); } garage.setLook(profile.look); }
for (let i = 0; i < 6; i++) input.on('ability' + (i + 1), () => setAbility(i));
input.on('nextAbility', () => { const s = world?.race.local; if (s) setAbility((s.powers.indexOf(s.abilityIndex) + 1) % s.powers.length); }); input.on('camera', cycleCam); input.on('pause', () => pause(!world?.paused)); input.on('settings', save);
input.on('respawn', () => { const w = world, s = w?.race.local; if (s && w.race.running && !w.done && !w.paused && s.respawnT <= 0) respawn(s, w.track, w.race.W); }); input.on('lookback', v => { if (world) world.cam.back = v; });
const unlock = () => { audio.unlock(); audio.setVolumes(settings.music, settings.sfx); }; for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, unlock, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (world && !world.online) pause(true); audio.suspend(); } else if (!world?.paused) audio.resume(); });
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); ui.event('notice', { text: 'Contexto gráfico perdido. Recarregue a página.', kind: 'bad' }); });

ui = new UI(document.getElementById('ui'), handlers); resize(); audio.setVolumes(settings.music, settings.sfx); audio.music('menu');
renderer.setAnimationLoop(t => { try { if (state !== 'loading') frame(performance.now()); } catch (e) { if (!frame.err) { frame.err = 1; console.error(e); } } });
window.__fr = { get world() { return world; }, get state() { return state; }, ui, net, handlers, input, renderer, audio, settings, profile, get garage() { return garage; }, frame, get scale() { return scale; } };
(async () => {
  ui.setLoading(.1, 'Iniciando'); state = 'menu'; const code = params.get('sala');
  if (params.has('track')) { await startRace({ mode: params.get('mode') || 'race', trackId: params.get('track'), laps: +params.get('laps') || 3, bots: +(params.get('bots') ?? 7), level: +(params.get('level') ?? 2), ability: 0 }); return; }
  await attract('neon'); ui.show('menu'); if (code) ui.openJoin(code);
})();
