// The Real look in the square of Square slice: the calm cut of flesh.js, from the head of the man or the woman.
// flesh.js needs a second or so to get a body ready, and the camera picture must not stand still for that. So all of it lives in a worker, with its own small drawing surface: loading, laying the head on yours, drawing a cut.
// The page only gets finished pictures of a cut (plain dots, so no browser can turn them over or change their edge), and lays them into the face as it does with its own cuts (air-draw.js).
// Leaving the look ends the worker, and with it goes every byte. Where a worker cannot draw, the same code runs on the page itself: it works, but stands still while it gets ready.
// This file needs nothing from three.js or the page to be read, so the worker and the tests can use it as it is.
//   heads(list)              who is there: [{ who: 'man' | 'woman', entry }], from the list of scans. Empty: the look is not offered, and nothing is asked for
//   places(scan)             where eyes, chin, top, back and skin of a head are, in centimetres    lay(scan, to, grid): the same scan, laid on a head with those places
//   openReal(scan, { progress(0..1), ready(laid), news(), fail(why) })  ->  { load(entry), ask({ z, box, w, h, word }), waiting, take(), close() }
//       scan: the head of the page. load again with another entry: the drawing stays as it is until that one is ready, and only the scan is changed. fail 'load': it did not come, what was there still works. Any other word: it is over

export const heads = list => ['man', 'woman'].map(who => ({ who, entry: list?.find(s => s.id === who + '-head') })).filter(h => h.entry);
// The Colours button goes round: the looks as they always were, and Real right after the one the page begins with (the last of them).
export const turnTo = ({ tint, real }, n, there) => !real && there && tint === n - 1 ? { tint, real: true } : { tint: (tint + 1) % n, real: false };

// ---------- one head laid on another
// A smooth curve through pairs [here, there]. It never turns back (so nothing is ever folded over), and goes on straight outside them. A pair that would make it turn back is left out.
export function through(pairs) {
  const P = []; for (const p of [...pairs].filter(p => p.every(Number.isFinite)).sort((a, b) => a[0] - b[0])) if (!P.length || p[0] > P.at(-1)[0] + 0.01 && p[1] > P.at(-1)[1]) P.push(p); const n = P.length; if (n < 2) { const d = n ? P[0][1] - P[0][0] : 0; return x => x + d; }
  const s = P.slice(1).map((p, i) => (p[1] - P[i][1]) / (p[0] - P[i][0])), m = P.map((_, i) => !i ? s[0] : i === n - 1 ? s[n - 2] : 2 / (1 / s[i - 1] + 1 / s[i]));
  return x => { if (x <= P[0][0]) return P[0][1] + (x - P[0][0]) * m[0]; if (x >= P[n - 1][0]) return P[n - 1][1] + (x - P[n - 1][0]) * m[n - 1]; let i = 0; while (x > P[i + 1][0]) i++; const [a, b] = P[i], h = P[i + 1][0] - a, t = (x - a) / h, u = 1 - t; return (1 + 2 * t) * u * u * b + t * u * u * h * m[i] + t * t * (3 - 2 * t) * P[i + 1][1] - t * t * u * h * m[i + 1]; };
}
// Read from the scan itself and not written down as numbers: so it is right for every new scan of a head. eye: how far an eyeball is from the middle, wide: half the skull, all in the scan's own space.
// skin: for every line of cubes from the back to the front, where it enters the head and where it leaves it (NaN: it meets nothing).
export function places({ dims: [X, Y, Z], voxel: v, origin: o, label, labels }) {
  const kind = new Uint8Array(256), named = new Set(); for (const l of labels || []) { const k = { 'vitreous-body': 1, mandible: 2, 'parietal-bone': 3 }[l.id]; if (k) { kind[l.i] = k; named.add(k); } }
  let n = 0, ex = 0, ey = 0, ez = 0, chin = Y, wide = 0, top = -1, back = Z, low = Y, side = 0; const mid = (-o[0] / v) - 0.5, rear = new Float32Array(X * Y).fill(NaN), front = new Float32Array(X * Y).fill(NaN);
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) { const l = label[i]; if (!l) continue; const line = x + X * y; if (!(rear[line] <= z)) rear[line] = z; front[line] = z + 1; if (y > top) top = y; if (y < low) low = y; if (z < back) back = z; const k = kind[l], a = x < mid ? mid - x : x - mid; if (a > side) side = a; if (k === 1) { n++; ex += a; ey += y; ez += z; } else if (k === 2) { if (y < chin) chin = y; } else if (k === 3 && a > wide) wide = a; }
  const at = (k, q) => o[k] + q * v; for (let i = 0; i < X * Y; i++) { rear[i] = at(2, rear[i]); front[i] = at(2, front[i]); } return { eye: n ? ex / n * v : NaN, eyeY: n ? at(1, ey / n + 0.5) : NaN, eyeZ: n ? at(2, ez / n + 0.5) : NaN, chin: named.has(2) ? at(1, chin) : at(1, low), top: at(1, top + 1), back: at(2, back), wide: (named.has(3) && wide ? wide : side) * v, skin: { rear, front } };
}
export const sampler = ({ dims: [X, Y, Z], voxel: v, origin: o, label }) => p => { const x = Math.floor((p.x - o[0]) / v), y = Math.floor((p.y - o[1]) / v), z = Math.floor((p.z - o[2]) / v); return { label: x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : label[x + X * (y + Y * z)] }; }; // what lies at a point, as vol.sample says it
// Heads differ: the man has a longer jaw and a lower crown than the head this page has always used, and one size for all of it would put his chin or the back of his head somewhere else. So each direction gets its own curve, through the eyes and the ends of the head.
// That leaves the front: his forehead lies more than a centimetre further back, so a shallow cut would show nothing there while your own forehead is cut. So every line from the back to the front is also stretched until skin lies on skin (meet).
// The cuts of this page are always seen from the front: a stretch along that line bends nothing in the picture, it only says how deep a thing lies. The eyes stay where they are.
// The answer has the cubes of the page's own head (grid): whatever works on that one works on this one, and it needs no more memory.
const REACH = 0.7, OWN = 0.2, MOST = 2.5, EYE = [1.3, 3.3]; // in cm: how far a place speaks for its neighbours, so that nose and lips stay this person's own. By how much they may stand out or lie in then (a longer nose would end where the cubes end). The longest way anything is moved. Up to here an eye keeps its place, and from there on nothing holds back
export function lay(scan, to, grid) {
  const from = places(scan), [X, Y, Z] = scan.dims, [nx, ny, nz] = grid.dims, v = grid.voxel, o = grid.origin, line = (k, f) => Int32Array.from({ length: grid.dims[k] }, (_, i) => { const q = Math.floor((f(o[k] + (i + 0.5) * v) - scan.origin[k]) / scan.voxel); return q < 0 || q >= scan.dims[k] ? -1 : q; });
  const x = line(0, through([[-to.wide, -from.wide], [-to.eye, -from.eye], [to.eye, from.eye], [to.wide, from.wide]])), y = line(1, through([[to.chin, from.chin], [to.eyeY, from.eyeY], [to.top, from.top]])), ends = [[to.back, from.back], [to.eyeZ, from.eyeZ]], deep = through(ends), label = new Uint8Array(nx * ny * nz);
  const { rear, front, a: A, b: B } = meet(to, from, grid, X, x, y, through(ends.map(p => [p[1], p[0]]))), FINE = 8, pad = Math.ceil(MOST / v) + 1, z = Int32Array.from({ length: (nz + 2 * pad) * FINE }, (_, i) => { const q = Math.floor((deep(o[2] + (i / FINE - pad) * v) - scan.origin[2]) / scan.voxel); return q < 0 || q >= Z ? -1 : q; }); // which cube of the scan lies at a depth, in eighths of a cube
  const eye = new Float32Array(nx * ny).fill(99); if (to.eye > 0) for (let b = 0, k = 0; b < ny; b++) for (let a = 0; a < nx; a++, k++) eye[k] = (Math.abs(o[0] + (a + 0.5) * v) - to.eye) ** 2 + (o[1] + (b + 0.5) * v - to.eyeY) ** 2; // the square of how far this line passes from the middle of an eye
  // worked out once for a line, because every line has two hundred cubes: which line of the scan it is (-1: one that meets nothing), and how much its shift grows with the depth
  const from0 = new Int32Array(nx * ny).fill(-1), grow = new Float32Array(nx * ny), near = EYE[0] ** 2, far = EYE[1] ** 2; for (let b = 0, k = 0; b < ny; b++) for (let a = 0; a < nx; a++, k++) { const l = x[a] + X * y[b]; if (x[a] >= 0 && y[b] >= 0 && from.skin.front[l] === from.skin.front[l]) from0[k] = l; grow[k] = (front[k] - rear[k]) / (B[k] - A[k]); }
  for (let c = 0, i = 0; c < nz; c++) { const q = o[2] + (c + 0.5) * v, dz = Number.isFinite(to.eyeZ) ? (q - to.eyeZ) ** 2 : 99, at = (c + 0.5 + pad) * FINE + 0.5;
    for (let k = 0; k < nx * ny; k++, i++) { const l = from0[k]; if (l < 0) continue; let m = q <= A[k] ? rear[k] : q >= B[k] ? front[k] : rear[k] + (q - A[k]) * grow[k]; const d = eye[k] + dz; if (d < far) m *= d < near ? 0 : (Math.sqrt(d) - EYE[0]) / (EYE[1] - EYE[0]); const p = z[(at + m * FINE / v) | 0]; if (p >= 0) label[i] = scan.label[l + X * Y * p]; } }
  return { ...scan, dims: [...grid.dims], voxel: v, origin: [...o], size: grid.dims.map(d => d * v), label };
}
// How far each line has to be moved at the skin behind (rear) and in front, in cm, and where on it that is (a, b). home: from a depth in this head to the depth the curves alone would give it.
function meet(to, from, { dims: [nx, ny], voxel: v }, X, x, y, home) {
  const n = nx * ny, rear = new Float32Array(n), front = new Float32Array(n), both = new Float32Array(n), a = new Float32Array(n), b = new Float32Array(n), P = to.skin, F = from.skin, cap = d => Math.min(MOST, Math.max(-MOST, d)); a.fill(-1e3); b.fill(1e3); if (!P || P.front.length !== n) return { rear, front, a, b };
  for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) { const f = x[i] < 0 || y[j] < 0 ? NaN : F.front[x[i] + X * y[j]]; if (P.front[k] !== P.front[k] || f !== f) continue; both[k] = 1; front[k] = cap(home(f) - P.front[k]); rear[k] = cap(home(F.rear[x[i] + X * y[j]]) - P.rear[k]); a[k] = P.rear[k]; b[k] = P.front[k]; }
  for (let k = 0; k < n; k++) if (!both[k]) a[k] = b[k] = 0;
  const ease = (f, r) => { const w = soft(both, nx, ny, r / v), g = soft(f, nx, ny, r / v); let m = 0, all = 1e-9; for (let k = 0; k < n; k++) { m += f[k]; all += both[k]; } for (let k = 0; k < n; k++) f[k] = (g[k] + 1e-3 * m / all) / (w[k] + 1e-3); }; // the mean of the neighbours that meet both heads
  const own = Float32Array.from(front); for (const f of [rear, front, a, b]) ease(f, REACH); for (let k = 0; k < n; k++) front[k] = both[k] * Math.min(own[k] + OWN, Math.max(own[k] - OWN, front[k])); ease(front, 0.15); for (let k = 0; k < n; k++) if (b[k] < a[k] + 1) b[k] = a[k] + 1;
  return { rear, front, a, b };
}
// A picture made soft: three times the mean of the neighbours, along the rows and then along the columns.
function soft(f, nx, ny, r) {
  r = Math.max(1, Math.round(r)); let g = Float32Array.from(f), h = new Float32Array(f.length); const run = (n, m, step, next) => { for (let j = 0; j < m; j++) { const s = j * next; let sum = 0; for (let i = -r; i < n; i++) { if (i + r < n) sum += g[s + (i + r) * step]; if (i - r - 1 >= 0) sum -= g[s + (i - r - 1) * step]; if (i >= 0) h[s + i * step] = sum / (2 * r + 1); } } [g, h] = [h, g]; };
  for (let k = 0; k < 3; k++) { run(nx, ny, 1, nx); run(ny, nx, nx, 1); } return g;
}

// ---------- the worker's side.  port: where words come and go, THREE and F: three.js and flesh.js, surface: a canvas of its own
export function work(port, THREE, F, surface) {
  const say = (m, move = []) => port.postMessage(m, move), eye = new THREE.OrthographicCamera(); let gl = null, f = null, made = null, sheet = null, over = false, off = null, home = null; const fail = (word, e) => { if (!over) say({ fail: word, why: String(e?.message || e || '') }); };
  const end = () => { if (over) return; over = true; off?.abort(); f?.dispose(); sheet?.dispose(); gl?.dispose(); gl?.forceContextLoss(); port.close?.(); };
  function start() { // once: the programs and the grain of the tissues stay, whoever is loaded
    gl = new THREE.WebGLRenderer({ canvas: surface, antialias: false, depth: false, powerPreference: 'high-performance' }); surface.addEventListener?.('webglcontextlost', () => fail('lost')); gl.setClearColor(0, 0); gl.outputColorSpace = THREE.LinearSRGBColorSpace; f = F.createFlesh(gl); made = f.warm(eye);
  }
  async function load({ entry, base }) {
    off?.abort(); const mine = off = new AbortController(), late = () => over || mine !== off, file = F.loadLabels(entry, base, { signal: mine.signal, progress: p => { if (!late()) say({ progress: p }); } }).then(scan => ({ scan }), e => ({ e })); // on its way while the programs are built
    if (!f) start(); const { scan, e } = await file; if (late()) return; if (e) return fail('load', e); await made; if (late()) return;
    const t0 = performance.now(), laid = lay(scan, home.to, home.grid), t1 = performance.now(); f.set(laid, null); f.group.getObjectByName('outside').visible = false; // only the cut face is wanted: around it is your own face. So the second warm, for the outside, would build a program that nobody uses
    const copy = laid.label.slice(); say({ laid: { ...laid, label: copy }, ms: { lay: Math.round(t1 - t0), set: Math.round(performance.now() - t1), laps: f.laps, holds: { ...gl.info.memory } } }, [copy.buffer]);
  }
  function draw({ z, box: [x0, y0, x1, y1], w, h, word }) { // straight from the front, w x h dots of what lies in the box at depth z
    sheet ||= new THREE.WebGLRenderTarget(w, h); if (sheet.width !== w || sheet.height !== h) sheet.setSize(w, h); Object.assign(eye, { left: x0, right: x1, bottom: y0, top: y1, far: 200 }); eye.position.z = 50; eye.updateProjectionMatrix(); eye.updateMatrixWorld();
    const t0 = performance.now(), dots = new Uint8Array(w * h * 4); f.cuts([{ n: [0, 0, 1], d: z }]); gl.setRenderTarget(sheet); gl.clear(); f.render(null, eye); gl.readRenderTargetPixels(sheet, 0, 0, w, h, dots); gl.setRenderTarget(null); say({ sheet: { z, box: [x0, y0, x1, y1], w, h, word, dots, ms: performance.now() - t0 } }, [dots.buffer]);
  }
  port.onmessage = ({ data: m }) => { if (over) return; try { if (m.home) home = m.home; else if (m.load) load(m.load).catch(e => fail('draw', e)); else if (m.draw) draw(m.draw); else if (m.close) end(); } catch (e) { fail('draw', e); } };
}

// ---------- the page's side
const find = (name, from) => /^[./]/.test(name) ? new URL(name, from).href : import.meta.resolve ? import.meta.resolve(name) : JSON.parse(document.querySelector('script[type=importmap]').textContent).imports[name], blob = text => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
// A worker does not know the page's list of names, so 'three' in flesh.js is written out in full for it.
async function inWorker(signal) {
  const at = new URL('./flesh.js', import.meta.url).href, r = await fetch(at, { signal }); if (!r.ok) throw Object.assign(new Error('flesh.js'), { net: true }); const text = (await r.text()).replace(/^(import [^'"\n]*from )['"]([^'"\n]+)['"]/gm, (all, a, name) => `${a}'${find(name, at)}'`), urls = [blob(text)];
  urls.push(blob(`import * as THREE from '${find('three', at)}'; import * as F from '${urls[0]}'; import { work } from '${import.meta.url}'; work(self, THREE, F, new OffscreenCanvas(4, 4)); self.postMessage({ here: true });`));
  const w = new Worker(urls[1], { type: 'module' }); let late = 0;
  try { await new Promise((ok, no) => { late = setTimeout(no, 25000, new Error('no answer')); signal.addEventListener('abort', () => no(new Error('stopped'))); w.onerror = e => no(new Error(e.message || 'the worker did not start')); w.onmessage = e => { if (e.data.here) ok(); }; }); } catch (e) { w.terminate(); throw e; } finally { clearTimeout(late); urls.forEach(u => URL.revokeObjectURL(u)); }
  return { port: w, end() { w.postMessage({ close: true }); setTimeout(() => w.terminate(), 400); } }; // it tidies up itself, and if it is in the middle of something it is stopped
}
async function onPage() { const [THREE, F] = await Promise.all([import('three'), import('./flesh.js')]), { port1, port2 } = new MessageChannel(); work(port2, THREE, F, document.createElement('canvas')); return { port: port1, end() { port1.postMessage({ close: true }); } }; }

export function openReal(scan, { base = new URL('vol/', document.baseURI).href, to = places(scan), progress, ready, news, fail, worker = true } = {}) {
  const off = new AbortController(), home = { to, grid: { dims: scan.dims, voxel: scan.voxel, origin: scan.origin } }; let line = null, over = false, sheet = null, entry = null, once = false;
  const tell = () => { if (line && entry) line.port.postMessage({ load: { entry, base } }); }, api = { waiting: false, ms: null, where: '', asked: 0, trouble: null, load(e) { entry = e; tell(); }, ask(o) { if (over || !once || api.waiting) return false; api.waiting = true; api.asked++; line.port.postMessage({ draw: o }); return true; }, take() { const s = sheet; sheet = null; return s; }, close() { if (over) return; over = true; off.abort(); line?.end(); line = sheet = null; } };
  async function begin(where) {
    let l; try { l = await where(off.signal); } catch (e) { if (over) return; api.trouble = String(e?.message || e); if (where === inWorker && !e.net) return begin(onPage); api.close(); return fail?.('load', api.trouble); } if (over) return l.end(); line = l; api.where = where === inWorker ? 'worker' : 'page';
    l.port.onmessage = ({ data: m }) => { if (over || l !== line) return; if ('progress' in m) progress?.(m.progress); else if (m.laid) { once = true; api.ms = m.ms; ready?.(m.laid); } else if (m.sheet) { api.waiting = false; sheet = m.sheet; api.drew = m.sheet.ms; news?.(); } else if (m.fail) { api.trouble = m.why; if (m.fail === 'draw' && where === inWorker && !once) { l.end(); line = null; return begin(onPage); } if (m.fail !== 'load') api.close(); fail?.(m.fail, m.why); } };
    l.port.postMessage({ home }); tell();
  }
  begin(worker && globalThis.Worker && globalThis.OffscreenCanvas ? inWorker : onPage); return api;
}
