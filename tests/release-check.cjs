// Release gate: does the DEPLOYABLE copy (not the working tree) load and play? node tests/release-check.cjs   exit 1 on any failure.
// 1 static file graph  2 artifact-like sandboxed iframe + strict CSP  3 opaque origin (allow-scripts only)  4 GitHub Pages subpath  5 load-error screen
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { open } = require('./lib.cjs');
const ROOT = path.join(__dirname, '..'), STAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-release-')), T0 = Date.now();
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; media-src data: blob:; connect-src 'self'; worker-src blob:; manifest-src 'self'";
let bad = 0; const ok = (c, name, info = '') => { if (!c) bad++; console.log(`${c ? 'ok  ' : 'FAIL'} [${((Date.now() - T0) / 1000).toFixed(0)}s] ${name}${info !== '' ? ' — ' + info : ''}`); return c; };
setTimeout(() => { console.log('FAIL global timeout'); process.exit(1); }, 170000).unref();

// ---- staging: the set is read from the deploy workflow, so the two cannot drift apart
const cp = /cp -r (.+?) _site/.exec(fs.readFileSync(path.join(ROOT, '.github/workflows/pages.yml'), 'utf8')); const SET = cp ? cp[1].trim().split(/\s+/) : [];
for (const f of SET) fs.cpSync(path.join(ROOT, f), path.join(STAGE, f), { recursive: true });
const files = new Set(fs.readdirSync(STAGE, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => path.relative(STAGE, path.join(d.parentPath || d.path, d.name)))); // exact case

// ---- static graph from index.html
function graph() {
  const seen = new Set(), missing = [], html = fs.readFileSync(path.join(STAGE, 'index.html'), 'utf8'), map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)[1]).imports;
  const visit = (rel, from) => {
    if (seen.has(rel)) return; seen.add(rel); if (!files.has(rel)) { missing.push(`${rel} (from ${from})`); return; }
    const add = (u, base = path.posix.dirname(rel)) => { u = u.split(/[?#]/)[0]; if (u && !/^(data|blob|https?):|^\.?\/?$/.test(u)) visit(path.posix.normalize(path.posix.join(base, u)), rel); }, txt = () => fs.readFileSync(path.join(STAGE, rel), 'utf8');
    if (rel.endsWith('.html')) for (const m of txt().matchAll(/<(?:script|link|img|source)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) add(m[1]);
    else if (rel.endsWith('.webmanifest')) for (const i of JSON.parse(txt()).icons || []) add(i.src);
    else if (rel.endsWith('.css')) for (const m of txt().matchAll(/url\(\s*['"]?([^'")]+)/g)) add(m[1]);
    else if (rel.endsWith('.js')) for (const m of txt().replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|new URL\(\s*|\bfetch\(\s*|Worker\(\s*)["']([^"'\s]+)["']/g)) {
      const s = m[1]; if (/^\.{0,2}\//.test(s)) add(s); else if (map[s]) add(map[s], '.'); else { const k = Object.keys(map).find(k => k.endsWith('/') && s.startsWith(k)); if (k) add(map[k] + s.slice(k.length), '.'); else if (/\bfrom|import/.test(m[0]) && !rel.startsWith('vendor/peerjs')) missing.push(`bare import ${s} (from ${rel})`); }
    }
  };
  visit('index.html', '-'); return { seen, missing };
}

// ---- server: /a/ = artifact-like, /formula-rush/ = Pages; everything else is a 404
const notFound = [], hide = new Set();
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]), h = /^\/host(-opaque)?$/.exec(u); r.setHeader('cache-control', 'no-store');
  if (h) { r.setHeader('content-type', 'text/html'); return r.end(`<link rel="icon" href="data:,"><body style="margin:0"><iframe sandbox="allow-scripts${h[1] ? '' : ' allow-same-origin'}" src="/a/index.html?q=low" style="width:960px;height:540px;border:0;display:block"></iframe>`); }
  const m = /^\/(a|formula-rush)\/(.*)$/.exec(u), rel = m && (m[2] || 'index.html');
  if (!m || !files.has(rel) || hide.has(rel)) { notFound.push(u); r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', MIME[path.extname(rel).slice(1)] || 'text/plain'); if (m[1] === 'a') { r.setHeader('content-security-policy', CSP); r.setHeader('access-control-allow-origin', '*'); } // ACAO: modules/fonts from an opaque origin are CORS requests
  fs.createReadStream(path.join(STAGE, rel)).pipe(r);
});

(async () => {
  ok(['index.html', 'js', 'css', 'vendor'].every(f => SET.includes(f)), 'deploy set', SET.join(' ')); const g = graph(); ok(!g.missing.length, `static graph: ${g.seen.size} files reachable, ${files.size} staged`, g.missing.join('; '));
  const spare = [...files].filter(f => !g.seen.has(f) && !/LICENSE/.test(f)); if (spare.length) console.log('note unreferenced but shipped:', spare.join(', '));
  await new Promise(r => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}`; let browser;
  // opens a page; init runs in every frame before any script
  const visit = async (url, init) => {
    const o = await open('about:blank', { browser }); browser = o.browser; const net = []; notFound.length = 0;
    o.page.on('requestfailed', r => net.push(`${r.url()} ${r.failure()?.errorText}`)); if (init) await o.page.addInitScript(init); await o.page.goto(base + url);
    const frame = () => o.page.frames().find(f => /\/(a|formula-rush)\//.test(f.url()));
    const until = async (fn, ms, arg) => { const end = Date.now() + ms; for (;;) { if (await frame()?.evaluate(fn, arg).catch(() => false)) return true; if (Date.now() > end) return false; await o.page.waitForTimeout(150); } };
    const clean = (name, allow) => { const e = [...new Set([...notFound.map(u => '404 ' + u), ...net.map(u => 'blocked ' + u), ...o.errors])].filter(e => !/GPU stall/.test(e) && !(allow && allow.test(e))); ok(!e.length, name + ': no 404, blocked request or page error', e.slice(0, 5).join(' | ').slice(0, 900)); };
    return { ...o, frame, until, clean, ev: (f, a) => frame().evaluate(f, a), btn: t => frame().locator('button:visible', { hasText: t }).first() };
  };
  const menu = async (p, name) => { const t = Date.now(), up = await p.until(() => { const l = document.getElementById('loading'); return window.__fr?.world?.attract && (l.hidden || getComputedStyle(l).visibility === 'hidden') && [...document.querySelectorAll('button')].some(b => b.offsetParent && /JOGAR/.test(b.textContent)); }, 45000); return ok(up, name + ': boot reaches the menu', up ? ((Date.now() - t) / 1000).toFixed(1) + 's' : await p.ev(() => document.body.innerText.slice(0, 300)).catch(e => e.message)); };
  const click = (p, t) => p.btn(t).click({ timeout: 15000 });
  const race = async (p, name) => {
    await click(p, 'JOGAR'); await p.frame().locator('button.mode:visible').first().click({ timeout: 15000 }); await click(p, 'ESCOLHER PILOTO'); await click(p, 'CORRER');
    if (!ok(await p.until(() => __fr.state === 'race' && __fr.world.race.time > .3, 45000), name + ': menu -> race by clicks, countdown ends')) return;
    const st = () => p.ev(() => { const s = __fr.world.focus; return { v: s.speed, prog: s.prog, steer: s.steer }; }), a = await st();
    await p.page.keyboard.down('KeyW'); await p.until(v => __fr.world.focus.speed > v + 15, 15000, a.v); const b = await st(); await p.page.keyboard.down('KeyA'); await p.until(() => Math.abs(__fr.world.focus.steer) > .2, 6000); const c = await st(); await p.page.keyboard.up('KeyA'); await p.page.keyboard.up('KeyW');
    ok(a.v < 5 && b.v > a.v + 15 && c.prog > a.prog + 1, name + ': W moves the ship', `speed ${a.v.toFixed(1)} -> ${b.v.toFixed(1)}, progress ${a.prog.toFixed(1)} -> ${c.prog.toFixed(1)}`); ok(Math.abs(c.steer) > .2, name + ': A steers', c.steer.toFixed(2));
  };
  const multi = async (p, name, ms, re) => {
    await click(p, 'MULTIPLAYER'); await click(p, 'CRIAR SALA'); const t = Date.now(), up = await p.until(() => { const e = document.querySelector('.err[role=alert]'); return e && e.offsetParent && e.textContent.length > 10; }, ms);
    const s = await p.ev(() => ({ msg: document.querySelector('.err')?.textContent || '', stuck: /CONECTANDO/.test(document.body.innerText) })); ok(up && !s.stuck && re.test(s.msg), name + ': multiplayer explains itself', `"${s.msg}" after ${((Date.now() - t) / 1000).toFixed(1)}s${s.stuck ? ', button still CONECTANDO' : ''}`);
  };
  const run = async (name, fn) => { try { await fn(); } catch (e) { ok(false, name + ': aborted', e.message.slice(0, 400)); } };

  await run('error screen', async () => {
    for (const f of ['js/main.js', 'js/env/ice.js', 'vendor/three/three.core.min.js']) {
      hide.add(f); const p = await visit('/host'); const up = await p.until(() => { const e = document.getElementById('ld-error'); return e && e.offsetHeight > 0 && /Não foi possível baixar/.test(e.innerText) && e.querySelector('button').offsetHeight > 0; }, 15000);
      ok(up, `without ${f}: error text and retry button visible`); hide.delete(f);
      if (f === 'js/env/ice.js' && up) { await click(p, 'Tentar de novo'); await menu(p, 'retry button after the file is back'); } await p.ctx.close();
    }
  });
  const noRtc = () => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection; window.WebSocket = function () { throw new DOMException('blocked', 'SecurityError'); }; };
  await run('artifact iframe', async () => { const p = await visit('/host', noRtc); if (await menu(p, 'artifact iframe')) { await multi(p, 'artifact iframe, no WebRTC/WebSocket', 15000, /não oferece conexão/); await p.page.keyboard.press('Escape'); await race(p, 'artifact iframe'); } p.clean('artifact iframe'); await p.ctx.close(); });
  // WebRTC present but its signalling blocked by the CSP: what a real sandbox does
  await run('opaque iframe', async () => { const p = await visit('/host-opaque'); if (await menu(p, 'opaque origin')) { ok(await p.ev(() => { try { localStorage; return false; } catch { return true; } }), 'opaque origin: localStorage really unavailable'); p.clean('opaque origin'); await multi(p, 'opaque origin, signalling blocked by CSP', 25000, /servidor de salas/); } await p.ctx.close(); });
  await run('Pages subpath', async () => { const p = await visit('/formula-rush/?q=low'); if (await menu(p, 'Pages subpath')) await race(p, 'Pages subpath'); p.clean('Pages subpath'); await p.ctx.close(); });
  await browser?.close(); srv.close(); fs.rmSync(STAGE, { recursive: true, force: true }); console.log(bad ? `RELEASE BLOCKED: ${bad} failure(s)` : 'RELEASE OK', ((Date.now() - T0) / 1000).toFixed(0) + 's'); process.exit(bad ? 1 : 0);
})();
