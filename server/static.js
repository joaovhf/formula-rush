// Tiny static server for local play: node server/static.js [port]
import http from 'http'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = +(process.argv[2] || process.env.PORT || 8080);
const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
http.createServer((q, r) => {
  let f; try { f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); } catch { r.writeHead(400).end(); return; }
  if (f !== root && !f.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  if (f.endsWith(path.sep) || f === root) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404).end('404'); return; } r.writeHead(200, { 'content-type': (types[path.extname(f).slice(1)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-cache' }).end(d); });
}).listen(port, () => console.log(`FORMULA RUSH em http://localhost:${port}`));
