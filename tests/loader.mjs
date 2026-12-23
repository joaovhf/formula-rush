// Maps the browser import specifiers to vendored files for Node tests.
import { registerHooks } from 'node:module';
const root = new URL('../', import.meta.url).href;
registerHooks({ resolve(s, c, n) { if (s === 'three') return { url: root + 'vendor/three/three.module.min.js', shortCircuit: true }; if (s.startsWith('three/addons/')) return { url: root + 'vendor/three/addons/' + s.slice(13), shortCircuit: true }; return n(s, c); } });
