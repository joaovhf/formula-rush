// DOM interface: menus, lobby, HUD, results. No three.js here. User text always goes through textContent.
import { portrait } from './portraits.js';
import { CLASSES, ABILITIES, PILOTS, pilotOf, BOT_LEVELS, MODES, GP_POINTS, LIVERIES, TRAILS, NITRO_FX, DEFAULT_LOOK } from './config.js';
import { TRACKS, trackById } from './tracks.js';

const P = (d, x = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/>${x}</svg>`;
const ICON = {
  back: P('M14 5 7 12l7 7M7 12h12'), next: P('m9 5 7 7-7 7'), minus: P('M5 12h14'), plus: P('M12 5v14M5 12h14'), check: P('m5 13 4 4L19 7'),
  pause: P('M8 5v14M16 5v14'), camera: P('M3 8h4l2-3h6l2 3h4v11H3z', '<circle cx="12" cy="13" r="3.5"/>'), full: P('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
  copy: P('M9 9h11v11H9zM15 9V4H4v11h5'), link: P('M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1'), rotate: P('M8 3h8v18H8zM3 9a8 8 0 0 0 1 8M21 15a8 8 0 0 0-1-8'),
  ...Object.fromEntries(ABILITIES.map(a => [a.id, P(a.icon)])),
  trophy: P('M7 4h10v5a5 5 0 0 1-10 0zM7 6H3c0 3 1.5 5 4.5 5M17 6h4c0 3-1.5 5-4.5 5M12 14v4M8 20h8'),
  race: P('M5 21V4h13l-3 4 3 4H5'), gp: P('M3 20h18M5 20v-6h4v6M10 20V8h4v12M15 20v-9h4v9'), time: P('M12 9v5l3 2M10 2h4', '<circle cx="12" cy="14" r="8"/>'), elim: P('M12 2v5M12 17v5M2 12h5M17 12h5', '<circle cx="12" cy="12" r="7"/>'), battle: P('m4 4 14 14M20 4 6 18M4 15l5 5M20 15l-5 5'), free: P('M2 17c5 0 5-10 10-10s5 10 10 10'),
};
const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat()) if (k != null && k !== false) e.append(k); return e; };
const svg = (name, cls = 'ic') => { const e = h('span', cls); e.innerHTML = ICON[name] || ''; return e; };
const on = (e, fn, ev = 'click') => (e.addEventListener(ev, fn), e);
const attr = (e, o) => { for (const k in o) e.setAttribute(k, o[k]); return e; };
export const fmt = t => { if (t == null || !isFinite(t)) return '--:--.---'; const ms = Math.round(t * 1000), m = Math.floor(ms / 60000); return m + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0') + '.' + String(ms % 1000).padStart(3, '0'); };
const fmtN = n => Math.round(n || 0).toLocaleString('pt-BR');
const fmtHud = t => { const ds = Math.floor(t * 100), m = Math.floor(ds / 6000); return m + ':' + String(Math.floor(ds / 100) % 60).padStart(2, '0') + '.' + String(ds % 100).padStart(2, '0'); };
const cln = (v, a, b) => Math.max(a, Math.min(b, v));
const DIFF = ['', 'Iniciante', 'Média', 'Alta', 'Muito alta', 'Extrema'];
const SW = ['#c8102e', '#ff6a13', '#ffc72c', '#3ddc84', '#19e3ff', '#2d6bff', '#8a3ffc', '#ff2bd6', '#e8ecf1', '#5b6472', '#12151c'];
const BACK = { modes: 'menu', tracks: 'modes', championship: 'menu', garage: 'menu', online: 'menu', records: 'menu', settings: 'menu', help: 'menu', pilots: 'tracks' };
const modeById = id => MODES.find(m => m.id === id) || MODES[0];

export class UI {
  constructor(root, handlers) {
    this.root = root; this.h = handlers; this.screen = 'none'; this.shapes = {}; this.cache = new Map(); this.netRef = null; this.netStatus = ''; this.busy = false; this.joinCode = '';
    const p = this.h.profile || {}, last = p.lastSetup || {};
    this.setup = { mode: 'race', trackId: TRACKS[0].id, laps: 3, bots: 7, level: 2, ...last };
    this.room = { trackId: this.setup.trackId, laps: 3, mode: 'race', total: 6, bots: 3, level: 2 };
    this.garageTab = 'cls';
    this.stage = h('div', 'stage'); this.hudEl = this._buildHud(); this.pauseEl = h('div', 'pause'); this.pauseEl.hidden = true;
    this.toasts = attr(h('div', 'toasts'), { role: 'status' }); this.fadeEl = h('div', 'fade'); this.fps = h('div', 'fps'); this.fps.hidden = true;
    root.append(this.stage, this.hudEl, this.toasts, this.pauseEl, this.fps, this.fadeEl, this._buildRotate());
    this._accent(this.setup.trackId);
    addEventListener('keydown', e => this._key(e)); this._padT = setInterval(() => this._pad(), 90);
    this._shapesP = this._loadShapes();
  }

  // ---------- basics ----------
  _accent(id) { const d = trackById(id); document.documentElement.style.setProperty('--c1', d.color); document.documentElement.style.setProperty('--c2', d.color2); }
  _sfx(n) { try { this.h.sfx?.(n); } catch { /* audio not ready */ } }
  _save() { this.h.profile.lastSetup = { ...this.setup }; try { this.h.save?.(); } catch { /* storage blocked */ } }
  _btn(label, fn, cls = '', icon) { const b = h('button', 'btn ' + cls, icon && svg(icon), h('span', '', label)); b.type = 'button'; return on(b, e => { this._sfx('ui'); fn(e, b); }); }
  setLoading(p, text) {
    const l = document.getElementById('loading'); if (!l) return; l.hidden = false; l.classList.remove('out'); clearTimeout(this._ldT); p = cln(p || 0, 0, 1);
    document.getElementById('ld-fill').style.transform = `scaleX(${p})`; document.getElementById('ld-pct').textContent = Math.round(p * 100) + '%'; if (text) document.getElementById('ld-text').textContent = text;
  }
  hideLoading() { const l = document.getElementById('loading'); window.__frFail = () => {}; if (!l) return; l.classList.add('out'); clearTimeout(this._ldT); this._ldT = setTimeout(() => { l.hidden = true; }, 450); }
  fade(b) { this.fadeEl.classList.toggle('on', !!b); }
  setFps(t) { this.fps.hidden = !t; this._t(this.fps, t || ''); }
  _t(n, v) { if (this.cache.get(n) !== v) { this.cache.set(n, v); n.textContent = v; } }

  async _loadShapes() {
    try {
      const { Track } = await import('./track.js');
      for (const d of TRACKS) {
        await new Promise(r => setTimeout(r, 30)); if (this.shapes[d.id]) continue;
        const t = new Track(d); this.shapes[d.id] = this._shape(t);
        this.root.querySelectorAll(`[data-shape="${d.id}"]`).forEach(n => this._fillShape(n)); this.root.querySelectorAll(`[data-len="${d.id}"]`).forEach(n => { n.textContent = this._len(d.id); });
      }
    } catch (e) { console.warn('Traçados indisponíveis:', e); }
  }
  _shape(t) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const n = t.n, q = t.pos;
    for (let i = 0; i < n; i++) { const x = q[i * 3], z = q[i * 3 + 2]; if (x < a) a = x; if (x > c) c = x; if (z < b) b = z; if (z > d) d = z; }
    const k = 100 / Math.max(c - a, d - b), X = i => (q[i * 3] - a) * k, Z = i => (q[i * 3 + 2] - b) * k; let s = '';
    for (let i = 0; i < n; i += 6) s += (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Z(i).toFixed(1);
    const j = Math.min(6, n - 1), ang = Math.atan2(Z(j) - Z(0), X(j) - X(0)) * 180 / Math.PI;
    return { d: s + 'Z', w: (c - a) * k, h: (d - b) * k, x: X(0), y: Z(0), ang, len: t.length };
  }
  _len(id) { const s = this.shapes[id]; return s ? (s.len / 1000).toFixed(2).replace('.', ',') + ' km' : '— km'; }
  _outline(id, cls = '') { const e = attr(h('div', 'outline ' + cls), { 'data-shape': id }); this._fillShape(e); return e; }
  _fillShape(e) {
    const s = this.shapes[e.dataset.shape]; if (!s) return; const d = trackById(e.dataset.shape);
    e.innerHTML = `<svg viewBox="-7 -7 ${s.w + 14} ${s.h + 14}" aria-hidden="true"><path class="o2" d="${s.d}" stroke="${d.color2}"/><path class="o1" d="${s.d}" stroke="${d.color}"/><path class="o3" transform="translate(${s.x} ${s.y}) rotate(${s.ang})" d="M0-5V5"/></svg>`;
  }

  // ---------- navigation ----------
  show(screen, data = {}) {
    const prev = this.screen; this.screen = screen; this.data = data; const race = screen === 'race';
    document.body.classList.toggle('in-race', race); document.body.classList.toggle('menus', !race && screen !== 'none'); if (!race) { document.body.classList.remove('air'); this.showPause(false); }
    this.hudEl.hidden = !race; this._bindNet();
    if (race) { this._resetHud(); this.hudEl.classList.toggle('mode-solo', false); }
    if (screen === 'results') { this.showResults(data); return; }
    this.stage.replaceChildren(); clearTimeout(this._cdT);
    const f = { menu: '_menu', modes: '_modes', tracks: '_tracks', pilots: '_pilots', garage: '_garage', online: '_online', championship: '_champ', records: '_records', settings: '_settings', help: '_help' }[screen];
    if (f) { const el = this[f](data); el.classList.add('screen', 's-' + screen); this.stage.append(el); if (!document.body.classList.contains('touch')) el.querySelector('[data-auto]')?.focus({ preventScroll: true }); }
    if (prev !== screen) this.h.navigate?.(screen);
    if (f && screen === 'tracks') this.h.previewTrack?.(this.setup.trackId);
  }
  _go(s, d) { this.show(s, d); }
  _back() { if (this.screen === 'online') this._dropInvite(); const to = (this.screen === 'tracks' || this.screen === 'pilots') && this.data?.from ? this.data.from : BACK[this.screen]; if (!to) return; this._sfx('uiBack'); this._go(to); }
  _frame(title, sub, body, foot, cls = '') {
    const b = attr(h('button', 'back', svg('back')), { type: 'button', 'aria-label': 'Voltar' }); on(b, () => this._back());
    return h('section', 'panel ' + cls, h('header', 'head', b, h('div', '', h('h1', '', title), sub && h('p', '', sub))), h('div', 'body', body), foot && h('footer', 'foot', foot));
  }
  _key(e) {
    if (this.screen === 'race' && !this.pauseEl.hidden || this.screen !== 'race') {
      const inp = /^(INPUT)$/.test(e.target.tagName);
      if (e.key === 'Escape' && this.screen !== 'race') { e.preventDefault(); this._back(); }
      const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (dir && !(inp && dir[0])) { e.preventDefault(); this._move(dir); }
    }
  }
  _move([dx, dy]) {
    const scope = !this.pauseEl.hidden ? this.pauseEl : this.stage, all = [...scope.querySelectorAll('button:not(:disabled),input')].filter(n => n.offsetParent), cur = all.includes(document.activeElement) ? document.activeElement : null;
    if (!all.length) return; if (!cur) { all[0].focus(); return; }
    const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2; let best = null, bs = 1e9;
    for (const n of all) { if (n === cur) continue; const r = n.getBoundingClientRect(), x = r.left + r.width / 2 - cx, y = r.top + r.height / 2 - cy, a = x * dx + y * dy, o = Math.abs(x * dy) + Math.abs(y * dx); if (a < 4) continue; const s = a + o * 2.2; if (s < bs) { bs = s; best = n; } }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
  }
  _pad() {
    if (this.screen === 'race' && this.pauseEl.hidden) return; let g = null; try { g = [...(navigator.getGamepads?.() || [])].find(Boolean); } catch { return; } if (!g) return;
    const b = i => g.buttons[i]?.pressed, ax = g.axes[0] || 0, ay = g.axes[1] || 0, now = performance.now();
    const d = b(12) || ay < -.6 ? [0, -1] : b(13) || ay > .6 ? [0, 1] : b(14) || ax < -.6 ? [-1, 0] : b(15) || ax > .6 ? [1, 0] : null;
    if (d) { if (now > (this._pn || 0)) { this._move(d); this._pn = now + 220; } } else this._pn = 0;
    if (b(0) && !this._pa) document.activeElement?.click?.(); this._pa = b(0); if (b(1) && !this._pb && this.screen !== 'race') this._back(); this._pb = b(1);
  }

  // ---------- controls ----------
  _seg(label, opts, val, fn, cls = '') {
    const g = attr(h('div', 'seg ' + cls), { role: 'group', 'aria-label': label });
    const bs = opts.map(([v, t]) => { const b = attr(h('button', '', h('span', '', t)), { type: 'button', 'aria-pressed': String(v === val) }); return on(b, () => { this._sfx('ui'); bs.forEach(x => x.setAttribute('aria-pressed', String(x === b))); fn(v); }); });
    g.append(...bs); return h('div', 'row', h('label', '', label), g);
  }
  _step(label, get, set, min, max, show = v => v) {
    const v = h('output', '', String(show(get()))), mk = (ic, d, t) => on(attr(h('button', '', svg(ic)), { type: 'button', 'aria-label': t + ' ' + label }), () => { const lo = typeof min === 'function' ? min() : min, hi = typeof max === 'function' ? max() : max, n = cln(get() + d, lo, hi); if (n !== get()) { this._sfx('ui'); set(n); v.textContent = show(get()); } });
    return h('div', 'row', h('label', '', label), h('div', 'step', mk('minus', -1, 'Diminuir'), v, mk('plus', 1, 'Aumentar')));
  }
  _toggle(label, sub, val, fn) { const b = attr(h('button', 'tog', h('div', '', h('b', '', label), sub && h('small', '', sub)), h('i')), { type: 'button', role: 'switch', 'aria-checked': String(!!val) }); return on(b, () => { val = !val; this._sfx('ui'); b.setAttribute('aria-checked', String(val)); fn(val); }); }
  _slider(label, val, fn) { const o = h('output', '', Math.round(val * 100) + '%'), i = attr(h('input'), { type: 'range', min: 0, max: 100, step: 5, 'aria-label': label }); i.value = Math.round(val * 100); i.style.setProperty('--v', i.value + '%'); on(i, () => { o.textContent = i.value + '%'; i.style.setProperty('--v', i.value + '%'); fn(i.value / 100); }, 'input'); return h('div', 'row', h('label', '', label), h('div', 'sld', i, o)); }
  _trackPick(get, set) {
    const big = h('div', 'thero'), row = attr(h('div', 'tpick'), { role: 'group', 'aria-label': 'Pistas' });
    const draw = () => {
      const d = trackById(get()), r = this.h.profile?.records?.[d.id] || {}, dots = h('span', 'pips'); for (let i = 1; i <= 5; i++) dots.append(h('i', i <= d.difficulty ? 'on' : ''));
      big.replaceChildren(this._outline(d.id, 'big'), h('div', 'tinfo', h('h2', '', d.name), h('p', '', d.desc), h('dl', 'facts', h('div', '', h('dt', '', 'Extensão'), attr(h('dd', '', this._len(d.id)), { 'data-len': d.id })), h('div', '', h('dt', '', 'Dificuldade'), attr(h('dd', '', dots), { title: DIFF[d.difficulty], 'aria-label': DIFF[d.difficulty] })), h('div', '', h('dt', '', 'Seu recorde'), h('dd', '', fmt(r.lap))))));
      this._accent(d.id);
    };
    const bs = TRACKS.map(d => { const b = attr(h('button', 'tmini', this._outline(d.id), h('span', '', d.name)), { type: 'button', 'aria-pressed': String(d.id === get()) }); b.style.setProperty('--t', d.color); return on(b, () => { this._sfx('ui'); set(d.id); bs.forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); this.h.previewTrack?.(d.id); }); });
    row.append(...bs); draw(); return [big, row];
  }
  // pilot cards + the chosen one's powers. Saves to the profile; `after` lets the lobby tell the others.
  _pilotPick(after) {
    const L = this.h.profile.look, info = h('div', 'pinfo'), pic = q => { const e = h('span', 'pic'); e.innerHTML = portrait(q); return e; };
    const draw = () => { const q = pilotOf(L); document.body.style.setProperty('--pc', q.color); info.replaceChildren(h('div', 'pbig', pic(q)), h('div', 'ptxt', h('h2', '', q.name), h('p', 'role', q.role), h('p', 'pdesc', q.desc), h('ul', 'pows', q.powers.map(i => { const a = ABILITIES[i], e = h('li', '', svg(a.id), h('div', '', h('b', '', a.name), h('small', '', a.desc))); e.style.setProperty('--a', a.color); return e; })))); };
    const bs = PILOTS.map((q, i) => { const b = attr(h('button', 'pcard', pic(q), h('b', '', q.name), h('span', 'pic3', q.powers.map(k => { const e = svg(ABILITIES[k].id); e.style.color = ABILITIES[k].color; return e; }))), { type: 'button', 'aria-pressed': String(i === (L.pilot | 0)), 'aria-label': `${q.name}, ${q.role}` }); b.style.setProperty('--a', q.color); return on(b, () => { this._sfx('ui'); this.h.setLook?.({ pilot: i }); L.pilot = i; bs.forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); after?.(); }); });
    draw(); return h('div', 'pilots', h('div', 'pgrid', bs), info);
  }
  _pilots(data) {
    const time = data.cfg?.mode === 'time', go = this._btn(data.cfg?.mode === 'free' ? 'COMEÇAR TREINO' : 'CORRER', () => this.h.startRace(data.cfg), 'primary big'); go.dataset.auto = 1;
    return this._frame('ESCOLHA SEU PILOTO', time ? 'No Time Attack ninguém usa poderes. Só o nitro.' : 'Cada piloto usa só os seus três poderes. Pegue os itens na pista para carregá-los. O nitro é de todos.', this._pilotPick(), go, 'full');
  }
  _levels(get, set) { return this._seg('Nível dos bots', BOT_LEVELS.map(l => [l.id, l.name]), get(), set, 'wrap'); }

  // ---------- screens ----------
  _menu() {
    const p = this.h.profile || {}, lvl = Math.floor(Math.sqrt((p.xp || 0) / 250)) + 1;
    const it = (t, sub, fn, cls = '') => { const b = attr(h('button', 'mi ' + cls, h('span', '', t), h('small', '', sub)), { type: 'button' }); return on(b, () => { this._sfx('ui'); fn(); }); };
    const play = it('JOGAR', 'Escolha o modo e corra', () => this._go('modes'), 'hero'); play.dataset.auto = 1;
    const fs = document.fullscreenEnabled || document.webkitFullscreenEnabled;
    return h('section', '', (() => { const l = h('div', 'logo'); l.innerHTML = '<b>FORMULA<br>RUSH</b><span>NEO GRAVITY</span>'; return l; })(),
      h('nav', 'mlist', play, it('MULTIPLAYER', this.h.net?.room ? 'Você está na sala ' + this.h.net.room.code : 'Salas privadas com amigos', () => this._go('online')), it('GARAGEM', 'Nave, cores e efeitos', () => this._go('garage')), it('PISTAS', TRACKS.length + ' circuitos', () => this._go('tracks', { from: 'menu', mode: 'race' })), it('CAMPEONATO', 'Grand Prix por pontos', () => this._go('championship')), it('RECORDES', 'Seus melhores tempos', () => this._go('records')), it('CONFIGURAÇÕES', 'Gráficos, som e controles', () => this._go('settings')), it('COMO JOGAR', 'Comandos e técnica', () => this._go('help'))),
      h('div', 'pilot', h('b', '', p.look?.plate || p.name || 'PILOTO'), h('span', '', 'Nível ' + lvl), h('span', '', fmtN(p.credits) + ' créditos'), fs && on(attr(h('button', 'iconb', svg('full')), { type: 'button', 'aria-label': 'Tela cheia' }), () => this._full())));
  }
  _full() { const d = document, e = d.documentElement; try { const r = d.fullscreenElement ? d.exitFullscreen() : (e.requestFullscreen || e.webkitRequestFullscreen).call(e); r?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch?.(() => this.toast('Tela cheia bloqueada neste navegador', 'bad')); } catch { this.toast('Tela cheia indisponível', 'bad'); } }
  _modes() {
    const list = MODES.map((m, i) => { const b = attr(h('button', 'mode', svg(m.id), h('div', '', h('b', '', m.name), h('small', '', m.desc)), svg('next')), { type: 'button' }); if (!i) b.dataset.auto = 1; return on(b, () => { this._sfx('ui'); this.setup.mode = m.id; m.id === 'gp' ? this._go('championship', { from: 'modes' }) : this._go('tracks', { mode: m.id }); }); });
    return this._frame('MODO DE JOGO', null, h('div', 'modes', list));
  }
  _tracks(data) {
    const S = this.setup; if (data.mode) S.mode = data.mode; else if (S.mode === 'gp') S.mode = 'race'; const m = modeById(S.mode), solo = m.id === 'time' || m.id === 'free'; if (m.id === 'elim' && S.bots < 1) S.bots = 7;
    const cfg = h('div', 'cfg', h('div', 'duo', m.id !== 'elim' && m.id !== 'free' && this._step('Voltas', () => S.laps, v => { S.laps = v; }, 1, 5), !solo && this._step('Bots', () => S.bots, v => { S.bots = v; }, m.id === 'elim' ? 1 : 0, 9)), !solo && this._levels(() => S.level, v => { S.level = v; }));
    const go = this._btn('ESCOLHER PILOTO', () => { this._save(); this._go('pilots', { from: 'tracks', cfg: { mode: S.mode, trackId: S.trackId, laps: S.laps, bots: solo ? 0 : S.bots, level: S.level } }); }, 'primary big'); go.dataset.auto = 1;
    return this._frame(m.name, m.desc, h('div', 'setup', h('div', 'tcol', this._trackPick(() => S.trackId, v => { S.trackId = v; })), cfg), go, 'wide');
  }
  _champ() {
    const S = this.setup, cal = TRACKS.map((d, i) => { const e = h('li', '', h('i', '', String(i + 1)), this._outline(d.id), h('b', '', d.name)); e.style.setProperty('--t', d.color); return e; });
    const go = this._btn('ESCOLHER PILOTO', () => { S.mode = 'gp'; this._save(); this._go('pilots', { from: 'championship', cfg: { mode: 'gp', trackId: TRACKS[0].id, laps: S.laps, bots: Math.max(1, S.bots), level: S.level } }); }, 'primary big'); go.dataset.auto = 1;
    return this._frame('GRAND PRIX', TRACKS.length + ' etapas. Quem somar mais pontos leva a taça.', [h('ol', 'cal', cal), h('div', 'ptsrow', h('label', '', 'Pontos por posição'), h('div', '', GP_POINTS.map((p, i) => h('span', '', h('small', '', (i + 1) + 'º'), String(p))))), h('div', 'cfg', h('div', 'duo', this._step('Voltas', () => S.laps, v => { S.laps = v; }, 1, 5), this._step('Bots', () => Math.max(1, S.bots), v => { S.bots = v; }, 1, 9)), this._levels(() => S.level, v => { S.level = v; }))], go);
  }
  _records() {
    const p = this.h.profile || {}, r = p.records || {};
    return this._frame('RECORDES', null, [h('div', 'stats', [['Corridas', p.races], ['Vitórias', p.wins], ['Pontuação máxima', p.bestScore], ['Experiência', p.xp]].map(([l, v]) => h('div', '', h('b', '', fmtN(v)), h('small', '', l)))),
      h('div', 'recs', TRACKS.map(d => { const e = h('div', 'rec', this._outline(d.id), h('b', '', d.name), h('div', '', h('small', '', 'Melhor volta'), h('span', '', fmt(r[d.id]?.lap))), h('div', '', h('small', '', 'Corrida, 3 voltas'), h('span', '', fmt(r[d.id]?.race))), h('div', '', h('small', '', 'Time Attack'), h('span', '', fmt(r[d.id]?.time)))); e.style.setProperty('--t', d.color); return e; }))]);
  }
  _settingsBody() {
    const s = this.h.settings, ap = () => { this.h.applySettings?.(); dispatchEvent(new Event('fr-settings')); this._save(); }, touch = document.body.classList.contains('touch');
    return h('div', 'cfg', this._seg('Qualidade', [['auto', 'Auto'], ['low', 'Baixa'], ['medium', 'Média'], ['high', 'Alta'], ['ultra', 'Ultra']], s.quality, v => { s.quality = v; this.h.setQuality?.(v); this._save(); }, 'wrap'), document.body.classList.contains('paused') && h('p', 'qhint', 'Sombras e cenário mudam na próxima corrida.'), this._slider('Música', s.music ?? .6, v => { s.music = v; ap(); }), this._slider('Efeitos', s.sfx ?? .8, v => { s.sfx = v; ap(); }),
      this._seg('Câmera', [[0, 'Externa'], [1, 'Cockpit'], [2, 'Dinâmica']], s.camera ?? 0, v => { s.camera = v; ap(); }), touch && this._seg('Direção no toque', [['buttons', 'Botões'], ['joystick', 'Joystick']], s.touchMode || 'buttons', v => { s.touchMode = v; ap(); }),
      this._toggle('Assistência de direção', 'Suaviza a entrada nas curvas', s.assist, v => { s.assist = v; ap(); }), this._toggle('Inverter inclinação no ar', null, s.invertPitch, v => { s.invertPitch = v; ap(); }), this._toggle('Tremor de câmera', null, s.shake, v => { s.shake = v; ap(); }), this._toggle('Mostrar FPS', null, s.showFps, v => { s.showFps = v; ap(); if (!v) this.setFps(''); }));
  }
  _settings() { return this._frame('CONFIGURAÇÕES', null, this._settingsBody()); }
  _help() {
    const K = (keys, t) => h('div', 'k', h('span', '', keys.map(k => h('kbd', '', k))), h('p', '', t)), sec = (t, ...c) => h('section', 'hs', h('h2', '', t), c), touch = document.body.classList.contains('touch');
    const kb = sec('Teclado', K(['W', 'S'], 'Acelerar e frear. No ar, mergulho e flip'), K(['A', 'D'], 'Direção. No ar, barrel roll'), K(['Espaço'], 'Nitro'), K(['Shift'], 'Drift'), K(['E'], 'Usar poder'), K(['Q', '1-6'], 'Trocar poder'), K(['R'], 'Voltar à pista'), K(['C', 'B'], 'Mudar câmera, olhar para trás'), K(['Esc'], 'Pausar'));
    const tc = sec('Toque', h('p', '', 'Lado esquerdo dirige. Lado direito tem acelerador, nitro, freio, drift e poder. Segure Acelerar para andar; Nitro acelera junto.'), h('p', '', 'No ar, o painel de manobras cresce acima da direção: use-o para barrel rolls e flips. Toque nos ícones para trocar de poder.'));
    const gp = sec('Controle', K(['LS'], 'Direção'), K(['RT', 'LT'], 'Acelerar e frear'), K(['A', 'B'], 'Nitro e drift'), K(['X'], 'Usar poder'), K(['LB', 'RB'], 'Barrel roll no ar'), K(['Y'], 'Câmera'));
    const tips = sec('Técnica', h('p', '', 'Poderes não recarregam sozinhos: passe por cima do item na pista. Só aparecem os itens dos três poderes do seu piloto.'), h('p', '', 'Drift nas curvas, aros, manobras e placas de impulso recarregam a energia do nitro.'), h('p', '', 'Antes do pouso, alinhe a nave com a pista: um pouso perfeito dá velocidade, um torto tira.'), h('p', '', 'No gelo, freie cedo e segure o drift por mais tempo. Loops pedem velocidade: entre neles acelerando.'));
    return this._frame('COMO JOGAR', null, h('div', 'help', touch ? [tc, tips, gp, kb] : [kb, tips, gp, tc]));
  }

  // ---------- garage ----------
  _garage() {
    const L = this.h.profile.look = { ...DEFAULT_LOOK, ...(this.h.profile.look || {}) }, body = h('div', 'gbody');
    const put = o => { Object.assign(L, o); this.h.setLook?.({ ...L }); this._save(); try { if (this.h.net?.room) this.h.net.setProfile({ name: L.plate, look: { ...L } }); } catch { /* offline */ } };
    const opts = (label, names, key) => this._seg(label, names.map((n, i) => [i, n]), L[key], v => put({ [key]: v }), 'wrap');
    const color = (label, key) => { const inp = attr(h('input'), { type: 'color', 'aria-label': label + ': cor livre' }); inp.value = L[key]; const g = h('div', 'sws'), draw = () => bs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === L[key]))); const bs = SW.map(c => { const b = attr(h('button'), { type: 'button', 'data-c': c, 'aria-label': label + ' ' + c }); b.style.background = c; return on(b, () => { this._sfx('ui'); put({ [key]: c }); inp.value = c; draw(); }); }); on(inp, () => { put({ [key]: inp.value }); draw(); }, 'input'); g.append(...bs, h('span', 'cust', inp)); draw(); return h('div', 'row col', h('label', '', label), g); };
    const cls = () => { const info = h('div', 'cinfo'), draw = () => { const c = CLASSES[L.cls] || CLASSES.balanced; info.replaceChildren(h('p', '', c.desc), h('div', 'bars', [['speed', 'Velocidade'], ['accel', 'Aceleração'], ['handling', 'Manobra'], ['stability', 'Estabilidade'], ['mass', 'Massa']].map(([k, n]) => { const f = h('i'); f.style.transform = `scaleX(${c.stats[k] / 100})`; return h('div', '', h('span', '', n), h('em', '', f), h('b', '', String(c.stats[k]))); }))); }; const bs = Object.values(CLASSES).map(c => { const b = attr(h('button', '', h('span', '', c.name)), { type: 'button', 'aria-pressed': String(c.id === L.cls) }); return on(b, () => { this._sfx('ui'); put({ cls: c.id }); bs.forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); }); }); draw(); return [h('div', 'classes', bs), info]; };
    const pilot = () => { const n = attr(h('input', 'txt'), { type: 'text', maxlength: 12, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Nome do piloto' }); n.value = L.plate; on(n, () => { const v = n.value.toUpperCase().slice(0, 12); this.h.profile.name = v.trim() || 'PILOTO'; put({ plate: this.h.profile.name }); }, 'input'); on(n, () => { n.value = L.plate; }, 'blur'); return [h('div', 'row', h('label', '', 'Nome do piloto'), n), this._step('Número', () => L.number, v => put({ number: v }), 0, 99, v => String(v).padStart(2, '0'))]; };
    const tabs = { cls: ['Chassi', cls], paint: ['Pintura', () => [color('Cor primária', 'color'), color('Cor secundária', 'color2'), color('Brilho', 'glow'), opts('Grafismo', LIVERIES, 'livery')]], fx: ['Efeitos', () => [opts('Rastro', TRAILS, 'trail'), opts('Chama do nitro', NITRO_FX, 'nitroFx')]], id: ['Piloto', pilot] };
    const tb = Object.entries(tabs).map(([k, [t]]) => { const b = attr(h('button', '', h('span', '', t)), { type: 'button', 'aria-pressed': 'false' }); b.dataset.k = k; return on(b, () => { this._sfx('ui'); this.garageTab = k; open(); }); });
    const open = () => { tb.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === this.garageTab))); body.replaceChildren(...[tabs[this.garageTab][1]()].flat()); }; open();
    const drag = attr(h('div', 'gdrag'), { 'aria-hidden': 'true' }); let id = null, x = 0, y = 0;
    on(drag, e => { id = e.pointerId; x = e.clientX; y = e.clientY; try { drag.setPointerCapture(id); } catch { /* synthetic */ } }, 'pointerdown'); on(drag, e => { if (e.pointerId !== id) return; this.h.garageDrag?.(e.clientX - x, e.clientY - y); x = e.clientX; y = e.clientY; }, 'pointermove'); for (const n of ['pointerup', 'pointercancel']) on(drag, () => { id = null; }, n);
    return h('section', '', drag, this._frame('GARAGEM', 'Arraste a nave para girar', [h('div', 'tabs', tb), body]));
  }

  // ---------- online ----------
  _bindNet() {
    const n = this.h.net; if (!n || n === this.netRef) return; this.netRef = n;
    const re = () => { this._arrivals(); if (this.screen === 'online') this._drawOnline(); };
    n.on('room', re); n.on('status', s => { this.netStatus = typeof s === 'string' ? s : s?.text || s?.message || ''; if (this._stEl) this._stEl.textContent = this.netStatus; });
    n.on('error', e => { this._netErr(e); }); n.on('closed', r => { const t = typeof r === 'string' ? r : r?.reason || r?.message || 'A sala foi encerrada.'; this.toast(t, 'bad'); re(); });
  }
  _netErr(e) { if (this.invite) return; const t = typeof e === 'string' ? e : e?.message || 'Falha de conexão.'; this.busy = false; this.netErrText = t; if (this.screen === 'online') this._drawOnline(true); else this.toast(t, 'bad'); }
  // An invite link goes straight into the room. While the host is unreachable it keeps knocking instead of offering other ways to play.
  openJoin(code) { this.joinCode = String(code || '').toUpperCase().slice(0, 12); this.invite = { code: this.joinCode, msg: 'Entrando na sala…' }; this.show('online'); this._knock(this.invite); }
  async _knock(I) {
    this._bindNet(); I.dead = false; const wait = { nohost: 'Procurando o anfitrião. Se ele saiu do jogo para mandar o link, peça para voltar à página da sala.', racing: 'A corrida desta sala já começou. Você entra assim que ela terminar.', full: 'A sala está cheia. Tentando de novo…' };
    while (this.invite === I && !this.h.net.room) {
      try { await this.h.net.joinRoom(I.code, this._me()); if (this.invite !== I) return; this.invite = null; this._sfx('ring'); this._drawOnline(true); return; } catch (e) {
        if (this.invite !== I || e?.code === 'cancel') return; if (['badcode', 'banned', 'version', 'nolib', 'artifact'].includes(e?.code)) { I.msg = e.message; I.dead = true; this._drawOnline(true); return; }
        I.msg = wait[e?.code] || (e?.message || 'Falha de conexão.') + ' Tentando de novo…'; this._drawOnline(true); await new Promise(r => setTimeout(r, 3000));
      }
    }
  }
  _dropInvite() { if (!this.invite) return; this.invite = null; this.joinCode = ''; if (!this.h.net?.room) try { this.h.net?.reset(); } catch { /* nothing open */ } }
  _nameRow(after) {
    const nm = attr(h('input', 'txt'), { type: 'text', maxlength: 12, autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Seu nome de piloto' }); nm.value = this._me().name;
    on(nm, () => { const v = nm.value.toUpperCase().slice(0, 12).trim() || 'PILOTO'; this.h.profile.name = v; this.h.setLook?.({ ...this.h.profile.look, plate: v }); this._save(); after?.(); }, 'input'); return h('div', 'row nmrow', h('label', '', 'Seu nome'), nm);
  }
  // tell everyone in the room, on any screen, who came in
  _arrivals() {
    const R = this.h.net?.room, old = this._crew; this._crew = R && new Map(R.players.map(p => [p.id, p.name])); if (!R || !old || this._crewCode !== R.code) { this._crewCode = R?.code; return; }
    for (const p of R.players) if (!old.has(p.id) && p.id !== R.myId) { this.toast(p.name + ' entrou na sala', 'good'); this._sfx('ring'); }
  }
  _online() { this._onBody = h('div', 'obody'); this._onKey = ''; this.netErrText = ''; const f = this._frame('MULTIPLAYER', 'Corra com amigos por código ou link', this._onBody, null, 'wide'); queueMicrotask(() => this._drawOnline(true)); return f; }
  _me() { const q = this.h.profile; if (!q.name || q.name === 'PILOTO') { q.name = 'PILOTO ' + (10 + Math.random() * 90 | 0); this.h.setLook?.({ plate: q.name }); this._save(); } const L = { ...DEFAULT_LOOK, ...(this.h.profile.look || {}) }; return { name: L.plate || this.h.profile.name || 'PILOTO', look: L }; }
  async _net(fn) {
    this._bindNet(); if (!this.h.net) { this._netErr('O módulo de rede ainda não carregou. Aguarde alguns segundos e tente de novo.'); return; }
    this.busy = true; this.netErrText = ''; this._drawOnline(true); try { await fn(this.h.net); } catch (e) { this.busy = false; this._netErr(e); return; } this.busy = false; if (this.screen === 'online') this._drawOnline(true);
  }
  _roomCfg(C, upd, players = 1) {
    const box = h('div', 'cfg'), draw = () => box.replaceChildren(this._seg('Modo', [['race', 'Corrida'], ['battle', 'Battle'], ['elim', 'Elimination']], C.mode, v => upd({ mode: v }), 'wrap'), this._step('Voltas', () => C.laps, v => upd({ laps: v }), 1, 5),
      h('div', 'duo', this._step('Participantes', () => C.total, v => { upd({ total: v, bots: Math.min(C.bots, v - players) }); draw(); }, Math.max(2, players), 10), this._step('Bots', () => C.bots, v => upd({ bots: v }), 0, () => C.total - players)), this._levels(() => C.level, v => upd({ level: v }))); draw(); return box;
  }
  _copy(text, ok, src) {
    const bad = () => { this.toast('Cópia bloqueada: selecione o texto e copie', 'bad'); try { const r = document.createRange(); r.selectNodeContents(src); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch { /* ignore */ } };
    try { const p = navigator.clipboard?.writeText(text); if (p) p.then(() => this.toast(ok, 'good'), bad); else bad(); } catch { bad(); }
  }
  _drawOnline(force) {
    const B = this._onBody; if (!B || this.screen !== 'online') return; const R = this.h.net?.room;
    const key = JSON.stringify(R ? { ...R, players: R.players.map(p => ({ ...p, ping: 0, look: p.look?.color + '/' + p.look?.pilot })) } : 0);
    const typing = R && B.contains(document.activeElement) && document.activeElement.matches?.('.lobname input'); if (typing && key !== this._onKey) { clearTimeout(this._reT); this._reT = setTimeout(() => this._drawOnline(), 700); }
    if (!force && (typing || key === this._onKey)) { for (const p of R?.players || []) { const n = B.querySelector(`[data-ping="${CSS.escape(p.id)}"]`); if (n) n.textContent = this._ping(p); } return; } this._onKey = key;
    const err = this.netErrText && attr(h('p', 'err', this.netErrText), { role: 'alert' }); this._stEl = h('span', '', this.netStatus || (R ? 'Conectado' : this.busy ? 'Conectando…' : this.h.net ? 'Pronto para conectar' : 'Carregando rede…'));
    const st = h('div', 'nst' + (R ? ' ok' : ''), h('i'), this._stEl, R?.transport && h('em', '', String(R.transport)));
    if (!R && this.invite) {
      const I = this.invite, box = B.querySelector('.invite'); if (box && !I.dead && !box.dataset.dead) { box.querySelector('.knock').textContent = I.msg; return; } // keep the name field alive while retrying
      const act = h('div', 'ract', I.dead && this._btn('TENTAR DE NOVO', () => { I.msg = 'Entrando na sala…'; this._drawOnline(true); this._knock(I); }, 'primary big'), this._btn('DESISTIR DO CONVITE', () => { this._dropInvite(); history.replaceState?.(null, '', location.pathname); this._drawOnline(true); }, 'ghost'));
      B.replaceChildren(h('div', 'invite', h('small', '', 'Convite para a sala'), h('b', 'rcode', I.code), h('p', I.dead ? 'err' : 'knock', I.msg), this._nameRow(), act)); if (I.dead) B.firstChild.dataset.dead = 1; return;
    }
    if (!R) {
      const C = this.room, code = attr(h('input', 'txt code'), { type: 'text', maxlength: 12, placeholder: 'CÓDIGO', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Código da sala' }); code.value = this.joinCode; on(code, () => { this.joinCode = code.value = code.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''); }, 'input');
      const join = () => { const c = this.joinCode.trim(); if (!c) { code.focus(); return; } this._net(n => n.joinRoom(c, this._me())); }; on(code, e => { if (e.key === 'Enter') join(); }, 'keydown');
      const jb = this._btn(this.busy ? 'CONECTANDO…' : 'ENTRAR', join, this.joinCode ? 'primary' : ''), cb = this._btn(this.busy ? 'CONECTANDO…' : 'CRIAR SALA', () => this._net(n => n.createRoom({ ...this._me(), config: { ...C } })), 'primary big'); jb.disabled = cb.disabled = this.busy;
      B.replaceChildren(st, ...(err ? [err] : []), this._nameRow(), h('div', 'join', h('h2', '', 'Entrar em uma sala'), h('div', '', code, jb)), h('div', 'mk', h('h2', '', 'Criar sala'), h('div', 'setup', h('div', 'tcol', this._trackPick(() => C.trackId, v => { C.trackId = v; })), h('div', '', this._roomCfg(C, p => Object.assign(C, p)), h('div', 'mkf', cb))))); return;
    }
    const C = { ...R.config }, me = R.players.find(p => p.id === R.myId), others = R.players.filter(p => !p.isHost), allReady = others.every(p => p.ready), upd = p => { Object.assign(C, p); try { this.h.net.setConfig(p); } catch (e) { this._netErr(e); } };
    this._accent(C.trackId); const codeEl = h('b', 'rcode', R.code), linkEl = h('span', 'rlink', R.link || '');
    const slot = (n, kind, name, extra, col) => { const e = h('li', 'slot ' + kind, h('i', '', String(n)), h('b', '', name), h('em', '', { hum: 'HUMANO', bot: 'BOT', free: 'LIVRE' }[kind]), extra); if (col) e.style.setProperty('--t', col); return e; };
    const slots = []; let n = 1;
    for (const p of R.players) slots.push(slot(n++, 'hum', p.name + (p.id === R.myId ? ' (você)' : ''), h('span', 'sx', p.isHost && h('u', 'host', 'ANFITRIÃO'), p.connected === false ? h('u', 'bad', 'RECONECTANDO') : !p.isHost && h('u', p.ready ? 'good' : '', p.ready ? 'PRONTO' : 'AGUARDANDO'), h('u', '', pilotOf(p.look).name), attr(h('s', '', this._ping(p)), { 'data-ping': p.id })), p.look?.color));
    const free = Math.max(0, C.total - R.players.length - C.bots); for (let i = 0; i < free; i++) slots.push(slot(n++, 'free', 'Vaga aberta')); for (let i = 0; i < C.bots; i++) slots.push(slot(n++, 'bot', 'Bot ' + (i + 1), h('span', 'sx', h('u', '', BOT_LEVELS[C.level]?.name || ''))));
    let two = false; const leave = this._btn('SAIR DA SALA', (e, b) => { if (!two && R.players.length > 1) { two = true; b.lastChild.textContent = 'CONFIRMAR SAÍDA'; return; } try { this.h.net.leave(); } catch { /* already gone */ } this.netStatus = ''; this._drawOnline(true); }, 'ghost');
    const main = R.isHost ? this._btn('INICIAR CORRIDA', () => this.h.startOnline?.(), 'primary big') : this._btn(me?.ready ? 'CANCELAR PRONTO' : 'ESTOU PRONTO', () => this.h.net.setReady(!me?.ready), (me?.ready ? '' : 'primary') + ' big');
    const d = trackById(C.trackId), cfg = R.isHost ? [h('div', 'tcol', this._trackPick(() => C.trackId, v => upd({ trackId: v }))), this._roomCfg(C, upd, R.players.length)] : [h('div', 'ro', this._outline(d.id, 'big'), h('h2', '', d.name), h('p', '', `${modeById(C.mode).name} · ${C.laps} ${C.laps > 1 ? 'voltas' : 'volta'} · ${C.total} participantes · ${C.bots} bots (${BOT_LEVELS[C.level]?.name})`))];
    B.replaceChildren(st, ...(err ? [err] : []), h('div', 'rtop', h('div', '', h('small', '', 'Código da sala'), codeEl), h('div', 'rbtn', this._btn('Copiar código', () => this._copy(R.code, 'Código copiado', codeEl), '', 'copy'), R.link && this._btn('Copiar link', () => this._copy(R.link, 'Link copiado', linkEl), '', 'link')), R.link && linkEl), h('div', 'setup', h('div', '', h('ol', 'slots', slots), h('div', 'ract', main, leave), h('p', 'hint', !R.isHost ? 'Só o anfitrião inicia a corrida. Toque em ESTOU PRONTO e aguarde.' : !others.length ? 'Ninguém entrou ainda. Quem abrir o link aparece nesta lista.' : allReady ? 'Todos prontos.' : 'Nem todos estão prontos. Você ainda pode iniciar.')), h('div', '', cfg)), h('div', 'lobname', this._nameRow(() => { clearTimeout(this._nmT); this._nmT = setTimeout(() => { try { this.h.net.setProfile(this._me()); } catch { /* offline */ } }, 500); })), h('h2', 'ph', 'Seu piloto'), this._pilotPick(() => { const y = B.scrollTop; try { this.h.net.setProfile(this._me()); } catch { /* offline */ } B.scrollTop = y; }));
  }
  _ping(p) { return p.ping > 0 ? Math.round(p.ping) + ' ms' : p.id === this.h.net?.room?.myId ? '' : '…'; }

  // ---------- pause / results ----------
  showPause(b) {
    b = !!b; document.body.classList.toggle('paused', b); this.pauseEl.hidden = !b; if (!b) { this.pauseEl.replaceChildren(); return; }
    const online = !!this.h.net?.room, home = () => { let sure = false; const c = this._btn('CONTINUAR', () => this.h.resume(), 'primary big'); this.pauseEl.replaceChildren(h('div', 'pbox', h('h1', '', 'PAUSA'), online && h('p', '', 'A corrida online continua enquanto este menu está aberto.'), c, !online && this._btn('REINICIAR', () => this.h.restart()), this._btn('CONFIGURAÇÕES', opts), this._btn('SAIR DA CORRIDA', (e, x) => { if (!sure) { sure = true; x.lastChild.textContent = 'CONFIRMAR SAÍDA'; return; } this._leave('menu'); }, 'ghost'))); c.focus({ preventScroll: true }); };
    const opts = () => this.pauseEl.replaceChildren(h('div', 'pbox opts', h('h1', '', 'CONFIGURAÇÕES'), h('div', 'pscroll', this._settingsBody()), this._btn('VOLTAR', home, 'primary'))); home();
  }
  _leave(dest) { this.showPause(false); this.h.quit?.(dest === 'menu' ? undefined : dest); if (dest !== 'menu' && this.screen !== dest) this.show(dest); }
  showResults(D) {
    const prev = this.screen; this.screen = 'results'; document.body.classList.remove('in-race', 'air'); document.body.classList.add('menus'); this.showPause(false); this.hudEl.hidden = true;
    const solo = D.mode === 'time' || D.mode === 'free', gp = D.gp, tag = r => r.isLocal ? 'VOCÊ' : r.isBot ? 'BOT' : 'HUMANO';
    const rows = (D.rows || []).map(r => { const e = h('tr', (r.isLocal ? 'me' : '') + (r.eliminated ? ' out' : ''), h('td', 'n', String(r.place)), h('td', 'nm', h('i'), h('span', '', r.name)), h('td', '', h('em', r.isBot ? '' : 'hum', tag(r))), h('td', 'num', r.eliminated ? 'Eliminado' : r.time == null ? 'Não terminou' : fmt(r.time)), h('td', 'num hm', fmt(r.best)), gp ? h('td', 'num', '+' + (r.points || 0)) : h('td', 'num hm', fmtN(r.score))); e.style.setProperty('--t', r.color || '#888'); return e; });
    const table = rows.length > 0 && h('table', 'rt', h('thead', '', h('tr', '', ['', 'Piloto', '', 'Tempo', 'Melhor volta', gp ? 'Pontos' : 'Pontuação'].map((t, i) => h('th', (i > 2 ? 'num ' : '') + (i === 4 || (i === 5 && !gp) ? 'hm' : ''), t)))), h('tbody', '', rows));
    const gpt = gp && h('div', 'gpt', h('h2', '', gp.final ? 'Classificação final' : `Campeonato: etapa ${gp.round} de ${gp.rounds}`), h('ol', '', gp.standings.map(s => h('li', s.isLocal ? 'me' : '', h('span', '', s.name), h('b', '', String(s.points))))));
    const wait = D.online && !D.isHost, acts = h('div', 'racts', gp ? (gp.final ? this._btn('NOVO CAMPEONATO', () => this._leave('championship'), 'primary') : this._btn('PRÓXIMA CORRIDA', () => this.h.nextGpRace(), 'primary')) : wait ? h('p', 'hint', 'Aguardando o anfitrião iniciar a próxima.') : this._btn('REVANCHE', () => this.h.rematch(), 'primary'), !gp && this._btn(D.online ? 'VOLTAR À SALA' : 'MUDAR PISTA', () => this._leave(D.online ? 'online' : 'tracks')), this._btn('MENU', () => this._leave('menu'), 'ghost'));
    const champ = gp?.final && gp.standings[0]?.isLocal;
    const el = h('section', 'screen s-results', h('div', 'rl', h('p', 'rtrack', D.trackName || ''), !solo && h('div', 'rplace', h('b', '', String(D.place ?? '-')), h('sup', '', 'º')), solo && h('div', 'rplace t', h('b', '', fmt(D.bestLap))), D.record && h('p', 'rrec', svg('trophy'), 'NOVO RECORDE'), champ && h('p', 'rrec', svg('trophy'), 'CAMPEÃO DO GRAND PRIX'),
      h('dl', 'facts', [['Tempo', fmt(D.time)], ['Melhor volta', fmt(D.bestLap)], ['Pontuação', fmtN(D.score)]].map(([a, b]) => h('div', '', h('dt', '', a), h('dd', '', b)))), D.rewards && h('p', 'rrew', h('b', '', '+' + fmtN(D.rewards.credits)), ' créditos', h('b', '', '+' + fmtN(D.rewards.xp)), ' XP'), acts),
      h('div', 'rr', table, gpt, D.highlights?.length > 0 && h('div', 'hl', D.highlights.map(x => h('div', '', h('small', '', x.label), h('b', '', String(x.value)))))));
    this.stage.replaceChildren(el); if (!document.body.classList.contains('touch')) acts.querySelector('button')?.focus({ preventScroll: true }); if (prev !== 'results') this.h.navigate?.('results');
  }

  // ---------- HUD ----------
  _buildHud() {
    const N = this.n = {}, r = (k, e) => (N[k] = e), act = a => dispatchEvent(new CustomEvent('fr-action', { detail: a })), tap = (e, a) => { on(e, ev => { ev.preventDefault(); act(a); e.blur(); }); return attr(e, { type: 'button', tabindex: -1 }); };
    const arc = 'M22 116A62 62 0 1 1 122 116', g = h('div', 'h-speed'); // 270 degree-ish gauge
    g.innerHTML = `<svg viewBox="0 0 144 124" aria-hidden="true"><path class="g0" pathLength="100" d="${arc}"/><path class="g1" pathLength="100" d="${arc}"/><path class="gt" pathLength="100" d="M29.5 110A53 53 0 1 1 114.5 110"/></svg>`; r('arc', g.querySelector('.g1'));
    g.append(h('div', 'sp', r('speed', h('b', '', '0')), h('small', '', 'km/h')));
    N.bar = h('i'); r('energy', h('div', 'h-en', N.bar)); g.append(N.energy);
    N.ab = [1, 2, 3].map(i => tap(h('button', 'ha', h('i'), h('span', 'ic'), h('u', '', String(i)), h('b')), 'ability' + i));
    N.big = h('div', 'habig', h('i'), r('bigIc', h('span')), r('bigCd', h('b'))); N.map = h('canvas', 'h-map');
    N.rows = Array.from({ length: 10 }, () => { const e = h('li', '', h('i'), h('em'), h('span'), h('b')); e.hidden = true; return e; });
    return attr(h('div', 'hud',
      h('div', 'h-tl', h('div', 'h-pos', r('place', h('b', '', '1')), r('total', h('span', '', '/8'))), h('div', 'h-lap', r('lapL', h('small', '', 'VOLTA')), r('lap', h('b', '', '1/3')))), r('st', h('ol', 'h-st', N.rows)),
      h('div', 'h-tc', h('div', 'h-times', h('div', 'main', r('time', h('b', '', '0:00.00'))), h('div', '', h('small', '', 'VOLTA'), r('lapT', h('span'))), h('div', '', h('small', '', 'MELHOR'), r('best', h('span')))), r('delta', h('div', 'h-delta')), r('elim', h('div', 'h-elim', h('small', '', 'PRÓXIMA ELIMINAÇÃO'), r('elimT', h('b')))) ),
      h('div', 'h-tr', N.map, h('div', 'h-btns', tap(attr(h('button', 'iconb', svg('pause')), { 'aria-label': 'Pausar' }), 'pause'), tap(attr(h('button', 'iconb', svg('camera')), { 'aria-label': 'Câmera' }), 'camera'))),
      h('div', 'h-ab', N.big, h('div', 'h-abr', r('abName', h('span', 'h-abn')), h('div', 'h-abs', N.ab))), g,
      r('score', h('div', 'h-score', r('combo', h('b')), r('comboBar', h('i')), r('scoreT', h('span')))),
      r('rear', h('div', 'h-rear', svg('next'), r('rearT', h('span')))), r('wrong', h('div', 'h-wrong', 'CONTRAMÃO')), r('tricks', h('div', 'h-tricks')), r('notes', h('div', 'h-notes')), r('cd', h('div', 'h-cd'))), {});
  }
  _resetHud() { const N = this.n; N.tricks.replaceChildren(); N.notes.replaceChildren(); N.cd.replaceChildren(); this.v = {}; this._cur = ''; N.elim.hidden = N.wrong.hidden = N.rear.hidden = N.delta.hidden = true; N.score.classList.remove('on'); }
  setTrack(track) {
    this._accent(track.def?.id || track.id); const S = this.shapes[track.id] ||= this._shape(track), size = 150, dpr = Math.min(2, devicePixelRatio || 1), c = this.n.map; c.width = c.height = size * dpr;
    let a = 1e9, b = 1e9; const q = track.pos; for (let i = 0; i < track.n; i++) { a = Math.min(a, q[i * 3]); b = Math.min(b, q[i * 3 + 2]); }
    let mx = -1e9; for (let i = 0; i < track.n; i++) mx = Math.max(mx, q[i * 3]); const world = S.w / (mx - a || 1), pad = 9, k = (size - pad * 2) / 100, ox = pad + (100 - S.w) * k / 2, oy = pad + (100 - S.h) * k / 2;
    this.mm = { k: world * k * dpr, ox: ox * dpr, oy: oy * dpr, a, b, dpr, off: Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }) };
    const x = this.mm.off.getContext('2d'), p = new Path2D(S.d), d = track.def || trackById(track.id); x.setTransform(k * dpr, 0, 0, k * dpr, ox * dpr, oy * dpr); x.lineJoin = 'round';
    x.strokeStyle = 'rgba(4,6,12,.85)'; x.lineWidth = 9 / k; x.stroke(p); x.strokeStyle = d.color; x.lineWidth = 4.5 / k; x.stroke(p); x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 1.3 / k; x.stroke(p);
    x.translate(S.x, S.y); x.rotate(S.ang * Math.PI / 180); x.fillStyle = '#fff'; x.fillRect(-1, -6 / k, 2.5 / k, 12 / k); this.mapCtx = c.getContext('2d'); this.mapCtx.drawImage(this.mm.off, 0, 0);
  }
  _set(k, v) { if (this.v[k] === v) return false; this.v[k] = v; return true; }
  hud(s) {
    const N = this.n, T = (n, v) => this._t(n, v); this.v ||= {}; this._f = (this._f || 0) + 1;
    if (this._set('place', s.place)) { T(N.place, String(s.place)); N.place.classList.remove('pop'); requestAnimationFrame(() => N.place.classList.add('pop')); }
    if (this._set('mode', s.mode + s.total)) { const solo = s.mode === 'time' || s.mode === 'free' || s.total < 2; this.hudEl.classList.toggle('solo', solo); T(N.total, '/' + s.total); }
    const noLaps = s.mode === 'elim' || s.mode === 'free'; T(N.lap, noLaps ? String(s.lap) : Math.min(s.lap, s.laps) + '/' + s.laps); T(N.time, fmtHud(s.time || 0)); T(N.lapT, fmtHud(s.lapTime || 0)); T(N.best, s.bestLap ? fmtHud(s.bestLap) : '-:--.--');
    const kmh = Math.round(s.speedKmh || 0); T(N.speed, String(kmh)); const a = Math.round(cln(kmh / 720, 0, 1) * 100); if (this._set('arc', a)) N.arc.style.strokeDashoffset = 100 - a;
    const en = Math.round(s.energy || 0); if (this._set('en', en)) { N.bar.style.transform = `scaleX(${en / 100})`; N.energy.classList.toggle('low', en < 15); } if (this._set('nit', !!s.nitro)) this.hudEl.classList.toggle('nitro', !!s.nitro);
    if (this._set('air', !!s.airborne)) document.body.classList.toggle('air', !!s.airborne);
    if (this._set('pw', s.powers.join())) s.powers.forEach((k, i) => { const a = ABILITIES[k], b = N.ab[i]; b.children[1].innerHTML = ICON[a.id]; b.style.setProperty('--a', a.color); b.setAttribute('aria-label', a.name); });
    const A = ABILITIES[s.abilityIndex], n = s.charges[s.abilityIndex];
    if (this._set('ai', s.abilityIndex)) { N.ab.forEach((b, i) => b.classList.toggle('sel', s.powers[i] === s.abilityIndex)); N.bigIc.innerHTML = ICON[A.id]; document.body.style.setProperty('--ab', A.color); const tb = document.querySelector('#touch .t-ability svg'); if (tb) tb.outerHTML = ICON[A.id]; }
    s.powers.forEach((k, i) => { const c = s.charges[k]; if (this._set('c' + i, c)) { N.ab[i].classList.toggle('cd', !c); N.ab[i].classList.toggle('has', !!c); T(N.ab[i].lastChild, c > 1 ? String(c) : ''); } });
    if (this._set('cb', !!n)) { N.big.classList.toggle('cd', !n); document.body.classList.toggle('ab-cd', !n); } T(N.abName, s.mode === 'time' ? 'SEM PODERES' : n ? A.short : 'PEGUE NA PISTA');
    if (this._set('so', (s.combo || 0) > 1 || s.score > 0)) N.score.classList.toggle('on', this.v.so); T(N.scoreT, fmtN(s.score) + ' pts'); T(N.combo, s.combo > 1 ? 'x' + s.combo : ''); const cb = s.combo > 1 ? Math.round(cln(s.comboTime || 0, 0, 1) * 50) / 50 : 0; if (this._set('cbt', cb)) N.comboBar.style.transform = `scaleX(${cb})`;
    if (this._set('ww', !!s.wrongWay)) N.wrong.hidden = !s.wrongWay;
    const el = s.elimIn == null ? null : Math.ceil(s.elimIn); if (this._set('el', el)) { N.elim.hidden = el == null; if (el != null) { T(N.elimT, String(el)); N.elim.classList.toggle('hot', el <= 5); } }
    const dl = s.delta == null ? null : (s.delta >= 0 ? '+' : '−') + Math.abs(s.delta).toFixed(2); if (this._set('dl', dl)) { N.delta.hidden = dl == null; if (dl != null) { T(N.delta, dl); N.delta.classList.toggle('bad', s.delta > 0); } }
    const rw = s.rearWarn, rk = rw ? rw.side + ':' + Math.round(rw.dist) : ''; if (this._set('rw', rk)) { N.rear.hidden = !rw; if (rw) { N.rear.dataset.side = rw.side; T(N.rearT, Math.round(rw.dist) + ' m'); } }
    if (this._f % 12 === 1 && s.standings) this._standings(s.standings);
    if (this._f % 2 && this.mapCtx && s.dots) this._dots(s.dots);
  }
  _standings(L) {
    const R = this.n.rows, max = Math.min(10, L.length), short = innerHeight < 520 || innerWidth < 620; let me = L.findIndex(x => x.isLocal); if (me < 0) me = 0; const from = short ? cln(me - 1, 0, Math.max(0, max - 4)) : 0, to = short ? Math.min(max, from + 4) : max;
    for (let i = 0; i < 10; i++) { const e = R[i], x = L[i], vis = i >= from && i < to; if (e.hidden === vis) e.hidden = !vis; if (!vis) continue; const k = (x.isLocal ? 'me ' : '') + (x.isBot ? 'bot ' : '') + (x.isRemote ? 'rem ' : '') + (x.eliminated ? 'out ' : ''); if (e.className !== k) e.className = k; if (this._set('sc' + i, x.color)) e.firstChild.style.background = x.color; const [, n, nm, g] = e.children; this._t(n, String(i + 1)); this._t(nm, x.name); this._t(g, x.eliminated ? 'FORA' : x.finished ? 'FIM' : i === 0 ? 'LÍDER' : typeof x.gap === 'number' ? '+' + Math.abs(x.gap).toFixed(1) : x.gap || ''); }
  }
  _dots(D) {
    const c = this.mapCtx, m = this.mm; c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.drawImage(m.off, 0, 0); c.lineWidth = 1.5 * m.dpr;
    for (let pass = 0; pass < 2; pass++) for (const d of D) { if (!!d.isLocal !== !!pass) continue; const x = (d.x - m.a) * m.k + m.ox, y = (d.z - m.b) * m.k + m.oy; c.beginPath(); c.arc(x, y, (pass ? 5.5 : 3.6) * m.dpr, 0, 6.3); c.fillStyle = d.color; c.fill(); c.strokeStyle = pass ? '#fff' : '#05070c'; if (pass) c.lineWidth = 2.2 * m.dpr; c.stroke(); }
  }
  countdown(n) { const e = h('div', n ? '' : 'go', h('b', '', n ? String(n) : 'VAI!'), h('p', '', [3, 2, 1].map(i => h('i', n === 0 || i >= n ? 'on' : '')))); this.n.cd.replaceChildren(e); clearTimeout(this._cdT); this._cdT = setTimeout(() => e.remove(), n ? 1100 : 900); }
  _pop(box, e, ms, max) { box.append(e); while (box.children.length > max) box.firstChild.remove(); setTimeout(() => e.remove(), ms); }
  toast(t, kind = 'info') { this._pop(this.toasts, h('div', 'toast ' + kind, t), 3400, 3); }
  notice(t, kind = '', sub) { this._pop(this.n.notes, h('div', 'note ' + (kind || ''), h('b', '', t), sub && h('span', '', sub)), 2300, 2); }
  event(type, d = {}) {
    if (type === 'trick') { this._pop(this.n.tricks, h('div', 'trick', h('span', '', d.name), h('b', '', '+' + fmtN(d.points)), d.combo > 1 && h('i', '', 'x' + d.combo)), 1700, 3); return; }
    if (type === 'net') { this.toast(d.text, d.kind); return; }
    if (this.screen !== 'race') { if (d.text) this.toast(d.text, d.kind); return; }
    if (type === 'power') { const i = [...this.n.ab].findIndex(b => b.getAttribute('aria-label') === ABILITIES[d.index].name), b = this.n.ab[i]; if (b) { b.classList.remove('got'); void b.offsetWidth; b.classList.add('got'); } return; }
    if (type === 'lap') this.notice('VOLTA ' + d.n, d.best ? 'good' : '', fmt(d.time) + (d.best ? '  melhor volta' : ''));
    else if (type === 'finalLap') this.notice('VOLTA FINAL', 'hot'); else if (type === 'perfect') this.notice('POUSO PERFEITO', 'good'); else if (type === 'record') this.notice('RECORDE', 'good', d.time ? fmt(d.time) : 'Novo melhor tempo');
    else if (type === 'eliminated') this.notice(d.isLocal ? 'VOCÊ FOI ELIMINADO' : 'ELIMINADO', 'bad', d.isLocal ? '' : d.name); else if (type === 'notice') this.notice(d.text, d.kind);
  }
  _buildRotate() { const e = h('div', 'rot', svg('rotate'), h('h2', '', 'Gire o aparelho'), h('p', '', 'Na horizontal você enxerga melhor a pista e os controles.'), on(attr(h('button', 'btn', h('span', '', 'CONTINUAR ASSIM')), { type: 'button' }), () => document.body.classList.add('rot-ok'))); return e; }
}
