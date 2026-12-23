// Keyboard + gamepad + multitouch. The touch layer is plain DOM; UI talks to it through body classes
// (in-race, paused, air) and the window event 'fr-action' (detail = action name).
const clamp = (v, a = -1, b = 1) => v < a ? a : v > b ? b : v;
const dead = (v, d = .14) => Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d);
const has = c => document.body.classList.contains(c);
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/>${extra}</svg>`;
const ICON = {
  left: I('M15 4 7 12l8 8'), right: I('m9 4 8 8-8 8'),
  accel: I('m5 13 7-7 7 7M5 20l7-7 7 7'), brake: I('M8 5v14M16 5v14'),
  nitro: I('M13 2 5 14h6l-1 8 9-13h-7z'), drift: I('M4 20c1-7 5-10 12-10M12 5l5 5-5 5M4 12c1-4 3-6 6-7'),
  ability: I('M12 2.5 20.5 7v10L12 21.5 3.5 17V7zM12 8v8M8 12h8'),
  rollL: I('M20 12a8 8 0 1 1-3-6.2M4 3v5h5'), rollR: I('M4 12a8 8 0 1 0 3-6.2M20 3v5h-5'),
  flipU: I('M12 21V8M6 12l6-6 6 6M5 3h14'), flipD: I('M12 3v13M6 12l6 6 6-6M5 21h14'),
};

export class Input {
  static isTouch() { return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches); }
  constructor(settings = {}) {
    this.settings = settings;
    if (settings.autoThrottle === undefined) settings.autoThrottle = true;
    this.state = { steer: 0, throttle: 0, brake: 0, drift: false, nitro: false, ability: false, pitch: 0, roll: 0, lookback: false };
    this.keys = new Set(); this.latch = new Set(); this.handlers = {}; this.pad = {}; this.kSteer = 0; this.kPitch = 0; this.kRoll = 0; this.t = performance.now();
    this.touch = { steer: 0, stick: 0, stickY: 0, accel: 0, brake: 0, drift: 0, nitro: 0, ability: 0, roll: 0, pitch: 0 }; this.pointers = new Map();
    this.ac = new AbortController(); const o = { signal: this.ac.signal };
    addEventListener('keydown', e => this._key(e, true), o); addEventListener('keyup', e => this._key(e, false), o);
    addEventListener('blur', () => this.reset(), o); document.addEventListener('visibilitychange', () => document.hidden && this.reset(), o);
    addEventListener('fr-action', e => this.emit(e.detail, true), o);
    addEventListener('gamepaddisconnected', () => { this.pad = {}; }, o);
    for (const n of ['gesturestart', 'gesturechange']) document.addEventListener(n, e => e.preventDefault(), { ...o, passive: false });
    addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !this.isTouch) this._enableTouch(); }, { ...o, capture: true });
    this._buildTouch(); this.wantTouch = false; if (Input.isTouch()) this._enableTouch();
  }
  on(action, fn) { (this.handlers[action] ||= []).push(fn); return () => { this.handlers[action] = this.handlers[action].filter(f => f !== fn); }; }
  emit(action, v = true) { for (const f of this.handlers[action] || []) f(v); }
  reset() { this.keys.clear(); this.latch.clear(); this.pointers.clear(); for (const k in this.touch) this.touch[k] = 0; if (this.state.lookback) this.emit('lookback', false); this.state.lookback = false; this.layer?.querySelectorAll('.on').forEach(n => n.classList.remove('on')); if (this.stickEl) this.stickEl.hidden = true; }

  _key(e, down) {
    const t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'range';
    if (down && (typing || e.ctrlKey || e.metaKey || e.altKey)) return;
    const c = e.code, race = has('in-race') && !has('paused');
    if (!down) { this.keys.delete(c); if (c === 'KeyB' && this.state.lookback) { this.state.lookback = false; this.emit('lookback', false); } return; }
    if (race && /^(Arrow|Space|Tab)/.test(c)) e.preventDefault();
    if (e.repeat) return;
    if ((c === 'Escape' || c === 'KeyP') && has('in-race')) { this.emit('pause'); return; }
    if (!race) return;
    this.keys.add(c); if (c === 'Space') this.latch.add('nitro');
    if (c === 'KeyE') this.latch.add('ability');
    else if (c === 'KeyQ') this.emit('nextAbility');
    else if (c === 'KeyC') this.emit('camera');
    else if (c === 'KeyR') this.emit('respawn');
    else if (c === 'KeyB') { this.state.lookback = true; this.emit('lookback', true); }
    else if (/^(Digit|Numpad)[1-6]$/.test(c)) this.emit('ability' + c.slice(-1));
  }

  poll() {
    const now = performance.now(), dt = Math.min(.05, (now - this.t) / 1000), k = this.keys, s = this.state, T = this.touch; this.t = now;
    const dn = (a, b) => k.has(a) || k.has(b) ? 1 : 0;
    const ramp = (v, target, up = 8, back = 13) => { const r = (target === 0 || v * target < 0 ? back : up) * dt; return v < target ? Math.min(target, v + r) : Math.max(target, v - r); };
    const kx = dn('KeyD', 'ArrowRight') - dn('KeyA', 'ArrowLeft'), up = dn('KeyW', 'ArrowUp'), down = dn('KeyS', 'ArrowDown');
    this.kSteer = ramp(this.kSteer, clamp(kx + T.steer));
    this.kPitch = ramp(this.kPitch, clamp(down - up + T.pitch), 10, 16);
    this.kRoll = ramp(this.kRoll, clamp(kx + T.steer + T.roll), 10, 16);
    let steer = this.kSteer + T.stick, pitch = this.kPitch + T.stickY, roll = this.kRoll + T.stick;
    const touching = this.isTouch && this.wantTouch;
    let throttle = Math.max(up, T.accel), brake = Math.max(down, T.brake);
    let nitro = k.has('Space') || T.nitro > 0 || this.latch.has('nitro'), drift = dn('ShiftLeft', 'ShiftRight') > 0 || T.drift > 0, ability = k.has('KeyE') || T.ability > 0 || this.latch.has('ability');
    if (touching && this.settings.autoThrottle && !brake) throttle = 1;
    this.latch.clear(); let trick = drift || T.roll !== 0 || T.pitch !== 0;
    // gamepad (standard mapping)
    let gp = null; try { for (const g of navigator.getGamepads?.() || []) if (g && g.connected && g.axes.length >= 2) { gp = g; break; } } catch { /* blocked by permissions policy */ }
    if (gp) {
      const b = i => gp.buttons[i]?.value || (gp.buttons[i]?.pressed ? 1 : 0), ax = dead(gp.axes[0] || 0), curve = Math.sign(ax) * Math.pow(Math.abs(ax), 1.35);
      steer += curve + b(15) - b(14); roll += ax + dead(gp.axes[2] || 0) + b(5) - b(4); pitch += dead(gp.axes[1] || 0) + dead(gp.axes[3] || 0);
      throttle = Math.max(throttle, b(7) > .04 ? b(7) : 0); brake = Math.max(brake, b(6) > .04 ? b(6) : 0);
      nitro ||= b(0) > .5; drift ||= b(1) > .5; trick ||= drift || b(4) > .5 || b(5) > .5 || !!dead(gp.axes[2] || 0, .3) || !!dead(gp.axes[3] || 0, .3); ability ||= b(2) > .5;
      const race = has('in-race');
      const edge = (i, a) => { const d = b(i) > .5; if (d && !this.pad[i] && race && (a === 'pause' || !has('paused'))) this.emit(a); this.pad[i] = d; };
      edge(3, 'camera'); edge(9, 'pause'); edge(8, 'respawn'); edge(12, 'nextAbility'); edge(13, 'nextAbility');
      const lb = b(11) > .5; if (lb !== !!this.pad.lb) { this.pad.lb = lb; s.lookback = lb; this.emit('lookback', lb); }
    }
    s.steer = clamp(steer); s.throttle = clamp(throttle, 0, 1); s.brake = clamp(brake, 0, 1); s.drift = drift; s.nitro = nitro; s.ability = ability; s.trick = trick;
    s.roll = clamp(roll); s.pitch = clamp(this.settings.invertPitch ? -pitch : pitch);
    return s;
  }

  _enableTouch() { this.isTouch = true; document.body.classList.add('touch'); this._applyTouch(); }
  setTouchVisible(b) { this.wantTouch = !!b; this._applyTouch(); }
  refresh() { this._applyTouch(); }
  _applyTouch() {
    if (!this.layer) return; const on = this.wantTouch && !!this.isTouch;
    if (!on && !this.layer.hidden) this.reset();
    this.layer.hidden = !on; this.layer.classList.toggle('auto', !!this.settings.autoThrottle); this.layer.classList.toggle('stick', this.settings.touchMode === 'joystick');
    this.layer.querySelector('.t-auto').setAttribute('aria-pressed', String(!!this.settings.autoThrottle));
  }
  _buildTouch() {
    const L = this.layer = document.createElement('div'); L.id = 'touch'; L.hidden = true;
    const btn = (id, label, icon, cls = '') => `<div class="tb t-${id} ${cls}" data-b="${id}" role="button" aria-label="${label}"><i></i>${ICON[icon]}<span>${label}</span></div>`;
    L.innerHTML = `<div class="t-zone" data-z="stick"></div><div class="t-stick" hidden><b></b></div>
      <div class="t-steer" data-z="steer"><div class="tb s-l"><i></i>${ICON.left}</div><div class="tb s-r"><i></i>${ICON.right}</div></div>
      <div class="t-tricks">${btn('rollL', 'Barrel esq.', 'rollL')}${btn('flipD', 'Mergulho', 'flipD')}${btn('flipU', 'Flip', 'flipU')}${btn('rollR', 'Barrel dir.', 'rollR')}</div>
      <div class="t-right">${btn('accel', 'Acelerar', 'accel')}${btn('nitro', 'Nitro', 'nitro')}${btn('brake', 'Freio', 'brake')}${btn('drift', 'Drift', 'drift')}${btn('ability', 'Poder', 'ability')}<button type="button" class="t-auto" aria-pressed="true">AUTO</button></div>`;
    document.body.appendChild(L);
    this.stickEl = L.querySelector('.t-stick'); this.knob = this.stickEl.firstElementChild;
    const sl = L.querySelector('.s-l'), sr = L.querySelector('.s-r'), o = { signal: this.ac.signal }, np = { ...o, passive: false }, T = this.touch;
    const map = { rollL: ['roll', -1], rollR: ['roll', 1], flipU: ['pitch', 1], flipD: ['pitch', -1] };
    const apply = () => { // recompute every channel from live pointers, so any finger order is safe
      for (const k in T) T[k] = 0; let l = false, r = false, stick = false; const lit = new Set();
      for (const p of this.pointers.values()) {
        if (p.kind === 'steer') { if (p.x < p.mid) l = true; else r = true; }
        else if (p.kind === 'stick') { stick = true; const dx = p.x - p.x0, dy = p.y - p.y0, R = 56; T.stick = Math.abs(dx) < 5 ? 0 : clamp((dx - Math.sign(dx) * 5) / (R - 5)); T.stickY = Math.abs(dy) < 16 ? 0 : clamp((dy - Math.sign(dy) * 16) / (R - 16)); const m = Math.hypot(dx, dy), q = m > R ? R / m : 1; this.knob.style.transform = `translate(${dx * q}px,${dy * q}px)`; }
        else { const m = map[p.kind]; if (m) T[m[0]] = clamp(T[m[0]] + m[1]); else T[p.kind] = 1; lit.add(p.kind); }
      }
      T.steer = (r ? 1 : 0) - (l ? 1 : 0); sl.classList.toggle('on', l); sr.classList.toggle('on', r); this.stickEl.hidden = !stick;
      for (const n of this.btns) n.classList.toggle('on', lit.has(n.dataset.b));
    };
    this.btns = [...L.querySelectorAll('[data-b]')];
    L.addEventListener('pointerdown', e => {
      const z = e.target.closest('[data-b],[data-z]'); if (!z) return; e.preventDefault();
      try { z.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      const kind = z.dataset.b || z.dataset.z, p = { kind, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, mid: 0 };
      if (kind === 'steer') { const r = z.getBoundingClientRect(); p.mid = r.left + r.width / 2; }
      if (kind === 'stick') { if ([...this.pointers.values()].some(q => q.kind === 'stick')) return; this.stickEl.style.left = e.clientX + 'px'; this.stickEl.style.top = e.clientY + 'px'; }
      if (kind === 'nitro' || kind === 'ability') this.latch.add(kind);
      this.pointers.set(e.pointerId, p); apply();
    }, np);
    L.addEventListener('pointermove', e => { const p = this.pointers.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; if (p.kind === 'steer' || p.kind === 'stick') apply(); } }, np);
    const end = e => { if (this.pointers.delete(e.pointerId)) apply(); };
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) L.addEventListener(n, end, o);
    for (const n of ['touchstart', 'touchmove', 'contextmenu', 'selectstart', 'dblclick']) L.addEventListener(n, e => { if (!e.target.closest('.t-auto')) e.preventDefault(); }, np);
    L.querySelector('.t-auto').addEventListener('click', () => { this.settings.autoThrottle = !this.settings.autoThrottle; this._applyTouch(); this.emit('settings'); });
    addEventListener('fr-settings', () => this._applyTouch(), o);
  }
  dispose() { this.ac.abort(); this.layer.remove(); this.layer = null; }
}
