// Cut it open: a list of bodies you can cut open. This file ties the page together: which screen is open, the fingers, the frame loop,
// the toolbar and the part names. The drawing is section-body.js (volume.js, or flesh.js for the look "Real"), the knife is cutter.js, the colours are tf.js, reading scans is dicom.js.
import * as THREE from 'three';
import { loadScan, STYLES } from './volume.js';
import { loadLabels } from './flesh.js';
import { createBody } from './section-body.js';
import { bodyOf, isArea, channelsOf } from './section-figure.js';
import { createCutter, viewOf, placeGroup, easeTurn, pinchToSlide, SIZES } from './cutter.js';
import { createStore, table, forChannel, toHU } from './tf.js';
import { guessPxPerCm, fromCard, sane, percent, createPace, CARD } from './section-size.js';
import { regions, columns, outside, outlineRows, tagName } from './section-regions.js';
import { createShelf } from './section-shelf.js';
import { createLibrary } from './section-library.js';
import { createLook } from './section-look.js';
import { createLocators } from './section-locators.js';
import { speak, areaOf, areasOf, bloodOf, elsewhere } from './section-areas.js';
import { createMove } from './section-move.js';
import { rest as restAt } from './section-legs.js';
import { el, esc, icon, clamp, slider, toggle, row, menu, createSheet, createToast } from './section-ui.js';
import { t, number, bytes, pickLang, now as lang, LANGS } from './section-words.js';
import { page, settings as shared, openSettings, choice } from './shell.js';

const q = new URLSearchParams(location.search), ui = document.getElementById('ui'), over = document.getElementById('over'), names = document.getElementById('names'), base = 'vol/', still = matchMedia('(prefers-reduced-motion:reduce)');
// roomy: a tablet or a computer. low: a phone on its side. beside: both of these, where panels stand next to the body and not under it.
const roomy = matchMedia('(min-width:760px) and (min-height:501px)'), low = matchMedia('(min-width:560px) and (max-height:500px)'), beside = { get matches() { return roomy.matches || low.matches; } };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), X = V(1), Y = V(0, 1), Q = new THREE.Quaternion(), A = V(), B = V();

// ---------- what this page remembers besides store: small things in one drawer, safe when the drawer is locked ----------
const prefs = (() => {
  const KEY = 'sections.page.v1', d = { hidden: [], lang: '', pxPerCm: 0, turn: 1, names: true, explain: true, looks: {}, did: 0 }; let r = {}; try { r = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* blocked or broken: start fresh */ }
  if (Array.isArray(r.hidden)) d.hidden = r.hidden.filter(x => typeof x === 'string').slice(0, 50); if (LANGS.some(l => l[0] === r.lang)) d.lang = r.lang; if (sane(r.pxPerCm)) d.pxPerCm = r.pxPerCm; if (r.turn >= 0.3 && r.turn <= 3) d.turn = r.turn; if (typeof r.names === 'boolean') d.names = r.names; if (typeof r.explain === 'boolean') d.explain = r.explain; if (Number.isInteger(r.did)) d.did = r.did; if (r.looks && typeof r.looks === 'object') for (const [k, v] of Object.entries(r.looks).slice(-60)) if (v && typeof v === 'object') d.looks[k] = v;
  d.set = (k, v) => { d[k] = v; try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* it still holds for this visit */ } }; return d;
})();
const store = createStore(() => localStorage), shelf = createShelf(); let previews = {}; import('./section-previews.js').then(m => { previews = m.default; library?.draw(); ui.querySelector('.art')?.style.setProperty('background-image', `url(${previews.welcome || previews.head})`); }).catch(() => {});
// Opened from the AR choice of the home, this page is "Cut it open in your room": a body then goes straight to the room screen.
const fromAr = choice() === 'ar', pageName = () => t(fromAr ? 'titleRoom' : 'title');
// The language: ?lang= for a check, then the choice in the shared Settings, then what this page remembered before there was one, then the phone's.
if (!shared.lang && prefs.lang) shared.set('lang', prefs.lang);
pickLang(q.get('lang') || shared.lang || prefs.lang || navigator.language); document.documentElement.lang = lang();
const tone = () => shared.value('tone', 'medium');
const noGl = (() => { try { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return true; c.getExtension('WEBGL_lose_context')?.loseContext(); return false; } catch { return true; } })();
const truth = () => { const g = guessPxPerCm({ width: screen.width, height: screen.height, dpr: devicePixelRatio, touch: navigator.maxTouchPoints > 0 }); return prefs.pxPerCm ? { value: prefs.pxPerCm, how: 'cardMine' } : { value: g.value, how: g.known ? 'cardAuto' : 'cardGuess' }; };

// ---------- the state of the body on show ----------
const S = { scan: null, cutter: null, mid: null /* the spot of the body that the view turns about, when that is not the middle of the scan: on the way to another area */, closed: false, out: false /* the blood of the heart */, vol: null, renderer: null, camera: null, room: null, away: false /* the room is starting or open: nothing is drawn on the desk */, q: new THREE.Quaternion(), pan: { x: 0, y: 0 }, shown: { k: 40, x: 0, y: 0 }, free: { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight }, sel: 0, hide: new Set(), solid: false, names: shared.value('names', prefs.names), through: true, autoLock: false, until: 0, moving: 0, sharp: false, k: 0.55, loading: 0, edge: null, tags: new Map(), want: [], need: true };
const look = { style: 'glow', preset: null, window: null, channel: 'ct', opacity: 1, brightness: 1, xray: false, shadows: true, light: V(-0.45, 0.7, 0.75), ghost: 0 };
const pace = createPace({ k: S.k }); const paceReal = createPace({ k: 0.8, low: 0.3, high: 1 }); // flat cut faces are quick to draw: a phone that keeps up gets the full picture while things move, too
let strip = ''; // the small pictures of the man, the woman and the heart: only asked for when they are in the list, and without them the rows show an icon
let stopLoad = null, builtin = null, models = null, listFailed = false, frameId = 0, last = 0, flick = null, turning = null, sliding = null, fading = null;
const diag = () => Math.hypot(...S.scan.size), named = () => !!S.scan?.label, info = i => S.scan?.byIndex?.get(i);
const wake = (ms = 0) => { S.until = Math.max(S.until, performance.now() + ms); S.sharp = false; if (!frameId && !S.away && S.scan) { last = performance.now(); frameId = requestAnimationFrame(frame); } };
const moved = (ms = 170) => { S.moving = performance.now() + ms; wake(ms + 30); };

const toast = createToast(ui), sheet = createSheet(ui, { words: t, onChange: id => { if (id) panelEntry(); document.body.classList.toggle('with-side', !!id); view.el?.querySelector('[data-a=look]')?.setAttribute('aria-expanded', !!id && ['look', 'presets', 'editor', 'light'].includes(id)); if (S.scan && view.el) { S.need = true; view.tools(); wake(200); } } });
const app = { ui, sheet, toast, prefs, store, shelf, look, noGl, get previews() { return previews; }, get strip() { return strip; }, get listFailed() { return listFailed; }, builtin: () => builtin, scan: () => S.scan, open: id => { if (hashId() !== id) { history.pushState({ lib: true }, '', '#' + encodeURIComponent(id)); note(); } route(); }, snapshot: flatPreview, canReal: () => canReal(S.scan), help, fromAr, pageName, reloadList: loadList, setLook, usePreset, keepLook };
const library = createLibrary(app), looks = createLook(app);

// ---------- the drawing ----------
function freshCanvas() { const old = document.getElementById('view'), c = document.createElement('canvas'); c.id = 'view'; c.tabIndex = -1; old.replaceWith(c); wire(c); return c; }
function openDesk() {
  if (S.renderer || noGl) return; const canvas = freshCanvas(), r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' }); r.setClearColor(0, 0); r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.setSize(innerWidth, innerHeight, false);
  S.renderer = r; S.camera = new THREE.PerspectiveCamera(20, 1, 1, 1000); S.empty = new THREE.Scene(); S.vol = createBody(r, { tone });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (S.renderer === r) toast.show(t('lost')); }); canvas.addEventListener('webglcontextrestored', () => { if (S.renderer !== r) return; move.stop(); S.swap?.abort(); S.swap = null; S.vol.dispose(); S.vol = createBody(r, { tone }); if (S.scan) { if (!isReal()) { S.vol.set(S.scan); if (toast.text === t('lost')) toast.hide(); } setLook({}); fit(); view.tools(); } else if (view.waiting?.isConnected && hashId()) openScan(hashId(), ++S.loading); /* it was still loading: once more from the start */ wake(300); });
}
function closeDesk() { S.swap?.abort(); S.swap = null; if (!S.renderer) return; const r = S.renderer; S.renderer = null; S.vol.dispose(); S.vol = null; r.dispose(); r.forceContextLoss(); }
// After the room the body has to be loaded and made ready again. A picture of it, taken before the room, holds its place on the screen until then.
let kept = null; const keptKey = () => JSON.stringify([S.scan?.id, innerWidth, innerHeight, { ...look, preset: look.preset?.id, light: look.light.toArray() }, tone(), [...hidden()], S.q.toArray().map(v => v.toFixed(4))]);
function keep() {
  forget(); const mine = kept = { key: keptKey(), url: '' }; try {
    const c = S.cutter, s = S.shown; c.update({ view: new THREE.Matrix4() }); c.reset(); c.on = !isReal(); fit(); /* as leaveRoom() does it */ Object.assign(s, { k: c.scale.pxPerCm, x: 0, y: 0, cx: (S.free.x0 + S.free.x1) / 2, cy: (S.free.y0 + S.free.y1) / 2 }); place(); knife(); S.vol.scale(1).render(S.empty, S.camera); const from = S.renderer.domElement, o = document.createElement('canvas'); o.width = from.width; o.height = from.height; o.getContext('2d').drawImage(from, 0, 0); c.reset();
    o.toBlob(b => { o.width = 0; if (b && kept === mine) mine.url = URL.createObjectURL(b); });
  } catch { /* then without */ }
}
function forget() { if (kept?.url) URL.revokeObjectURL(kept.url); kept = null; }
function hang() { const k = kept, ok = k?.url && k.key === keptKey(); if (ok) { const i = view.still = Object.assign(new Image(), { className: 'was', alt: '' }); i.src = k.url; i.onload = () => URL.revokeObjectURL(k.url); kept = null; S.renderer.domElement.after(i); } else forget(); } // on the way back; swap() takes it down
function takeDown() { const n = view.still; if (!n) return; view.still = null; const end = () => n.remove(); if (still.matches || !n.animate || !S.scan) { end(); return; } n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, delay: 60, fill: 'both' }).finished.then(end, end); setTimeout(end, 900); }
function flatPreview(scan) { // a small picture for the list: densest point behind each spot (CT) or the middle slice (MRI). Plain sums, no graphics chip.
  try {
    const [a, b, c] = scan.dims, src = scan.ct || scan.mr, ct = !!scan.ct, N = 160, k = Math.max(a, b) / N, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'), im = g.createImageData(N, N), step = Math.max(1, Math.round(c / 160));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = Math.floor(a / 2 + (x - N / 2) * k), j = Math.floor(b / 2 - (y - N / 2) * k), o = 4 * (x + N * y); im.data[o + 3] = 255; let m = 0; if (i >= 0 && j >= 0 && i < a && j < b) { if (ct) for (let z = 0; z < c; z += step) { const v = src[i + a * (j + b * z)]; if (v > m) m = v; } else m = src[i + a * (j + b * (c >> 1))]; } const v = ct ? clamp((m - 50) / 90, 0, 1) ** 1.3 * 235 : m; im.data[o] = 8 + v * 0.93; im.data[o + 1] = 16 + v * 0.93; im.data[o + 2] = 25 + v * 0.9; }
    g.putImageData(im, 0, 0); return cv.toDataURL('image/jpeg', 0.8);
  } catch { return ''; }
}
function liveShot() { // the body as it is drawn now, for the list. Must be read in the same turn as it is drawn.
  try { place(); knife(performance.now()); S.vol.scale(0.6).render(S.empty, S.camera); const c = S.renderer.domElement, r = c.width / innerWidth, cx = (S.free.x0 + S.free.x1) / 2, cy = (S.free.y0 + S.free.y1) / 2, w = Math.min(S.free.x1 - S.free.x0, S.free.y1 - S.free.y0), o = document.createElement('canvas'); o.width = o.height = 184; const g = o.getContext('2d'); g.fillStyle = '#0a1623'; g.fillRect(0, 0, 184, 184); g.drawImage(c, (cx - w / 2) * r, (cy - w / 2) * r, w * r, w * r, 0, 0, 184, 184); return o.toDataURL('image/jpeg', 0.82); } catch { return ''; }
}

// ---------- the look "Real": the man, the woman and the heart with their own outside. It has a renderer of its own (section-body.js), which gets ready while the page says so ----------
const isReal = () => look.style === 'real', keyOf = s => s.person || s.id /* a person has one look, whichever area is on show */, canReal = s => !!models?.[bodyOf(s)], modelList = async () => models ||= await fetch('models/index.json').then(r => { if (!r.ok) throw new Error('the list of models did not load'); return r.json(); });
const painted = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 30))), start = () => new THREE.Euler(...(isReal() && S.scan.person ? [0.04, -0.35, 0] : [0.12, -0.5, 0]));
async function openBody(entry, w, signal, show) { // the part numbers and the outside are fetched side by side. -> the scan
  const of = bodyOf(entry); await modelList(); const real = firstStyle(entry) === 'real', all = [entry.bytes || 1, real && models[of].bytes || 0], got = [0, 0], step = i => v => { got[i] = v * all[i]; show((got[0] + got[1]) / (all[0] + all[1])); };
  const scan = loadLabels(entry, base, { signal, progress: step(0) }).then(known); if (!real) return scan;
  openDesk(); await S.vol.use('real', { scan, id: of, entry: models[of], camera: S.camera, signal, progress: step(1), ready() { w.querySelector('h2').textContent = t('preparing'); w.querySelector('.bar2').classList.add('any'); w.querySelector('i').style.width = ''; return painted(); } }); return scan;
}
const known = scan => { scan.size ||= scan.dims.map(d => d * scan.voxel); scan.byIndex = new Map((scan.labels || []).map(l => [l.i, l])); return speak(scan, t); };
async function swap(was) { // from Real to an older look or back
  S.swap?.abort(); const s = S.scan, of = bodyOf(s), stop = S.swap = Object.assign(new AbortController(), { real: isReal(), hold: false }), empty = !S.vol.scan && !view.still, w = empty && waitPanel(t('preparing'), true); /* nothing to see yet: then this is said in the middle, as when a body opens */ if (!empty) toast.show(t('working'), { ms: 60000 });
  try { if (stop.real) await modelList(); await S.vol.use(stop.real ? 'real' : 'old', { scan: s, id: of, entry: models?.[of], camera: S.camera, signal: stop.signal, ready() { stop.hold = true; return painted(); } }); } // hold: the old picture stays, and nothing is drawn, until the new one is there
  catch (e) { if (S.swap !== stop) return; console.warn('look', e); look.style = was && was !== 'real' ? was : 'glow'; if (S.vol.scan !== s) S.vol.set(s); keepLook(); toast.show(t('failTitle'), { bad: true }); }
  finally { if (w) w.remove(); }
  if (S.swap !== stop) return; S.swap = null; if (toast.text === t('working')) toast.hide(); setLook({}); view.tools(); if (sheet.id === 'look') looks.main(); wake(400); if (view.still) { cancelAnimationFrame(frameId); frame(performance.now()); takeDown(); } /* draw first, then take the picture down; the frame that was asked for is not needed as well, or there would be two loops */
}

// ---------- colours ----------
function setLook(change = {}) {
  if (move.going && S.vol && 'style' in change && (change.style === 'real') !== S.vol.real) { move.after(() => { setLook(change); keepLook(); if (sheet.id === 'look') looks.main(); }); return; } // the other renderer has to wait until the view is there
  const was = look.style; Object.assign(look, change); if ('preset' in change && change.preset && !('style' in change)) look.style = null; if (!look.style && look.preset) look.channel = look.preset.channel;
  if (!S.vol) return; const other = !!S.scan && isReal() !== S.vol.real; if (other && S.swap?.real !== isReal()) swap(was); else if (S.swap && S.swap.real !== isReal()) { S.swap.abort(); S.swap = null; if (toast.text === t('working')) toast.hide(); }
  const o = { channel: look.channel, opacity: look.opacity, brightness: look.brightness, xray: look.xray, shadows: look.shadows, light: look.light, ghost: look.ghost, quality: store.settings.quality, solid: S.solid, hide: hidden(), pick: S.sel };
  if (other) fading = null; else if (look.style) { if (was && was !== look.style && !still.matches && !S.room) { fading = { from: was, t0: performance.now() }; o.style = look.style; o.from = was; o.mix = 0; } else if (!fading) o.style = look.style; } else { fading = null; o.style = null; if ('preset' in change || 'window' in change || was || !Object.keys(change).length) o.lut = { table: table(look.preset, look.window || undefined) }; }
  S.vol.look(o); S.need = true; wake(120);
}
function usePreset(p) { const have = channelsOf(S.scan), c = have.length > 1 ? p.channel : have[0] || 'ct'; p = forChannel(p, p.group === 'Classic' ? look.channel === 'mr' && have.includes('mr') ? 'mr' : c : c); setLook({ style: null, preset: p, window: null, channel: p.channel }); store.use(p.id, keyOf(S.scan)); keepLook(); }
function keepLook() { if (!S.scan) return; const l = { ...look, preset: undefined, light: look.light.toArray(), p: look.style ? null : look.preset?.id }; const all = { ...prefs.looks }; delete all[keyOf(S.scan)]; all[keyOf(S.scan)] = l; prefs.set('looks', Object.fromEntries(Object.entries(all).slice(-60))); }
const lastLook = s => { return prefs.looks[keyOf(s)] || {}; }; // what the student left it with
const firstStyle = s => { const k = lastLook(s); return !s.label && !bodyOf(s) ? null : canReal(s) && (k.style === 'real' || !k.style && !k.p) ? 'real' : k.style in STYLES ? k.style : k.p ? null : s.style in STYLES ? s.style : store.get(s.style) ? null : 'glow'; };
function firstLook(scan) {
  const k = lastLook(scan), num = (v, a, b, d) => Number.isFinite(v) ? clamp(v, a, b) : d, have = channelsOf(scan), channel = have.length > 1 ? (k.channel === 'mr' ? 'mr' : 'ct') : have[0] || 'ct', style = firstStyle(scan); let p = null;
  if (!style) { p = (k.p && store.get(k.p)) || store.forScan(keyOf(scan)) || (scan.label && store.get(scan.style)) || store.get(channel === 'mr' ? 'mri-grey' : 'soft-tissue'); p = forChannel(p, p.group === 'Classic' || !have.includes(p.channel) ? channel : p.channel); }
  const w = Array.isArray(k.window) && k.window.length === 2 && k.window.every(Number.isFinite) && k.p === p?.id ? k.window : null; fading = null; look.style = style;
  Object.assign(look, { preset: p, window: w, channel: p ? p.channel : channel, opacity: num(k.opacity, 0.05, 1, 1), brightness: num(k.brightness, 0.2, 2, 1), xray: k.xray === true, shadows: typeof k.shadows === 'boolean' ? k.shadows : store.settings.shadows, ghost: num(k.ghost, 0, 1, 0) }); look.light.fromArray(Array.isArray(k.light) && k.light.every(Number.isFinite) && k.light.length === 3 ? k.light : [-0.45, 0.7, 0.75]);
}

// ---------- which screen ----------
async function loadList() { listFailed = false; library.draw(); try { const r = await fetch(base + (q.has('test') ? 'test.json' : 'index.json')); if (!r.ok) throw 0; const j = await r.json(); builtin = j.scans.filter(s => s && s.id && s.dims?.length === 3 && s.file).map(s => speak(s, t)); if (!strip && builtin.some(bodyOf)) { const i = new Image(); i.onload = () => { strip = i.src; library.draw(); }; i.src = 'img/section-new.webp'; } } catch { listFailed = true; builtin = null; } library.draw(); if (!S.scan) route(); }
const hashId = () => { try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; } };
function route() {
  const id = hashId(); if (id && S.scan?.id === id) return; if (S.scan && !S.room && areasOf(builtin, S.scan).some(a => a.id === id)) { move.go(id); return; } const n = ++S.loading; stopLoad?.abort(); stopLoad = null; ui.querySelector('.boot')?.remove();
  if (id && !builtin && !listFailed && !id.startsWith('own-')) { library.hide(); waitPanel(t('working'), true); return; } // a link to a body on a slow line: loadList() comes back here
  if (S.room) leaveRoom(true); if (S.scan) closeScan(); else closeDesk(); view.waiting?.remove(); reach(''); if (!id) { document.title = `${pageName()} · Anatomy`; library.show(); if (!store.settings.welcomed) welcome(); return; } openScan(id, n);
}
function waitPanel(title, any) { view.waiting?.remove(); const w = view.waiting = el(`<section class="wait"><h2 role="status">${esc(title)}</h2><div class="bar2${any ? ' any' : ''}"><i></i></div><button class="btn">${esc(t('cancel'))}</button></section>`); w.querySelector('button').addEventListener('click', () => { stopLoad?.abort(); toLibrary(); }); ui.append(w); return w; }

// ---------- the way back. The list is one step in the browser's history, a body the next, an open panel one more: so back (or a swipe from the edge)
// closes the panel, then the body. A step whose panel was closed by hand is skipped.
let here = hashId(), mark = history.state || {}, leaving = false, backAt = -1e9, backLate = 0;
function note() { here = hashId(); mark = history.state || {}; }
function rename(id) { if (hashId() === id) return; history.replaceState(history.state, '', '#' + encodeURIComponent(id)); note(); } // another area of the same person is no step of its own: back always goes to the list
function panelEntry() { if (mark.sheet) return; history.pushState({ lib: !!mark.lib, sheet: true }, '', location.href); note(); }
function toList() { leaving = false; history.replaceState(null, '', location.pathname + location.search); note(); dispatchEvent(new Event('hashchange')); }
function toLibrary() {
  if (!hashId()) { route(); return; } if (performance.now() - backAt < 600) return; backAt = performance.now(); // the second tap of a double tap must not go back twice
  if (mark.lib || mark.sheet) { const id = here; leaving = !mark.lib; history.go(mark.lib && mark.sheet ? -2 : -1); backLate = setTimeout(() => { if (id === hashId()) toList(); }, 1500); } else toList();
}
addEventListener('popstate', () => {
  const was = mark, old = here; clearTimeout(backLate); note(); if (leaving && here) { toList(); return; } leaving = false; if (S.scan && was.sheet && !mark.sheet && here !== S.scan.id && areasOf(builtin, S.scan).some(a => a.id === here)) rename(S.scan.id); /* the step under a panel still carries the area from before */ else if (old !== here || !was.sheet || mark.sheet) return;
  ui.querySelector('.mn')?.close(); if (!sheet.id) { history.back(); return; } const p = sheet.page; if (p.left?.back) p.left.do(); else sheet.dismiss();
});
async function openScan(id, n) {
  const entry = builtin?.find(s => s.id === id) || library.own.find(s => s.id === id) || (await shelf.list()).find(s => s.id === id); if (n !== S.loading) return; const own = id.startsWith('own-');
  if (!entry) { toLibrary(); if (own) toast.show(t('gone'), { bad: true }); return; } if (noGl) { toLibrary(); return; }
  library.hide(); sheet.close(true); stopLoad?.abort(); const w = waitPanel(t('loading', { name: entry.title }), own), stop = stopLoad = new AbortController();
  const fail = (title, text) => { w.innerHTML = `<h2>${esc(title)}</h2><p class="quiet">${esc(text)}</p><div class="acts"><button class="btn">${esc(t('back'))}</button><button class="btn go">${esc(t('again'))}</button></div>`; w.setAttribute('role', 'alert'); const [a, b] = w.querySelectorAll('button'); a.addEventListener('click', toLibrary); b.addEventListener('click', () => { w.remove(); openScan(id, ++S.loading); }); };
  try {
    const bar = w.querySelector('i'), show = v => { bar.style.width = Math.round(v * 100) + '%'; }, scan = own ? await shelf.get(id) : bodyOf(entry) ? await openBody(entry, w, stop.signal, show) : await loadScan(entry, base, { signal: stop.signal, progress: show }); if (n !== S.loading) { stop.abort(); return; } if (!scan) { fail(t('failTitle'), t('gone')); return; }
    await new Promise(r => requestAnimationFrame(() => setTimeout(r))); if (n !== S.loading) return; showScan(known(scan)); w.remove();
  } catch (e) { if (n !== S.loading || e?.name === 'AbortError') return; console.warn('open', e); closeDesk(); fail(t('failTitle'), /memory|alloc/i.test(String(e)) ? String(e.message) : t('failText')); }
}
function showScan(scan) {
  openDesk(); S.scan = scan; S.edge = Float32Array.from([...outside(scan), ...S.vol.edge()]); S.cutter = createCutter(scan.size, scan.origin, { edge: S.edge }); S.cutter.scale.device = truth().value; S.sel = 0; S.hide = new Set(); S.out = S.closed = false; S.mid = null; S.solid = false; S.autoLock = false; S.pan.x = S.pan.y = 0; turning = sliding = flick = null; firstLook(scan); S.q.setFromEuler(start()); S.cutter.on = !isReal(); /* Real opens whole: Slice is one tap away */ if (S.vol.scan !== scan) S.vol.set(scan); setLook({}); page({ tone: scan.person ? { set: v => { Promise.resolve(S.vol?.tone(v)).then(() => wake(400)); } } : null }); document.title = `${scan.title} · ${pageName()}`;
  view.build(); layout(); fit(); S.shown.k = S.cutter.scale.pxPerCm; S.shown.x = S.pan.x; S.shown.y = S.pan.y; S.shown.cx = (S.free.x0 + S.free.x1) / 2; S.shown.cy = (S.free.y0 + S.free.y1) / 2; if (!store.settings.welcomed) welcome(); else if (fromAr) enterRoom(); wake(400);
}
function closeScan() {
  const s = S.scan; if (s && s.kind !== 'model' && S.renderer) { const p = liveShot(); if (p.length > 900) shelf.note(s.id, { preview: p }).then(() => library.refresh()); }
  move.stop(); forget(); view.still?.remove(); view.still = null; cancelAnimationFrame(frameId); frameId = 0; S.scan = null; S.edge = null; sheet.close(true); view.clear(); names.replaceChildren(); S.tags.clear(); S.want = []; over.getContext('2d').clearRect(0, 0, over.width, over.height); dropRoom(); closeDesk(); page({ tone: null });
}
addEventListener('hashchange', route);

// ---------- where things may be drawn: the part of the screen that nothing covers ----------
function layout() {
  const v = view.el; if (!v || !S.scan) return void document.documentElement.style.removeProperty('--lift'); const W = innerWidth, H = innerHeight, r = s => { const n = s && !s.hidden && s.isConnected ? s.getBoundingClientRect() : null; return n && n.height ? n : null; }, top = r(view.top), card = low.matches ? r(view.cardBox) : null, foot = r(view.foot), loc = r(view.loc?.box), sh = r(sheet.box), f = { x0: 0, x1: W, y0: top?.bottom || 0, y1: H };
  document.body.classList.toggle('with-side', !!sh);
  document.documentElement.style.setProperty('--lift', (sh && !beside.matches ? 0 : H - (foot?.top ?? H)) + 'px');
  if (sh && !beside.matches && sheet.box.classList.contains('tall')) { view.foot.style.visibility = 'hidden'; return; } // a page over the picture, not a panel beside it
  if (beside.matches) { if (loc) f.x0 = loc.right; if (sh || card) f.x1 = (sh || card).left; if (sh && low.matches) f.y1 = H - 8; else if (foot) f.y1 = foot.top; } else { if (loc) f.y0 = loc.bottom; f.y1 = sh ? sh.top : foot ? foot.top : H; }
  if (f.y1 - f.y0 < 90) { f.y0 = top?.bottom || 0; if (f.y1 - f.y0 < 90) f.y1 = f.y0 + 90; } view.foot.style.visibility = sh && !roomy.matches ? 'hidden' : ''; view.hint.style.bottom = H - f.y1 + 10 + 'px'; view.hint.style.left = (f.x0 + f.x1) / 2 + 'px';
  const o = S.free, same = ['x0', 'x1', 'y0', 'y1'].every(k => Math.abs(o[k] - f[k]) < 1); S.free = f; if (!same) { if (S.cutter.scale.mode === 'fit') fit(true); S.need = true; wake(350); }
}
const margin = () => S.names && named() && S.cutter.on && roomy.matches ? 0.9 : 0.94;
function fit(keepPan) { S.cutter.scale.fit(S.free.x1 - S.free.x0, S.free.y1 - S.free.y0, margin()); if (!keepPan) S.pan.x = S.pan.y = 0; wake(400); label(); }

// ---------- one picture ----------
const far = () => { const e = S.scan.person && builtin?.find(s => s.id === S.scan.person); return e ? Math.hypot(...e.dims) * e.voxel : diag(); }; // the same distance for every area of a person, so that nothing shifts when the scan changes
function place() { // the body stands with its middle at 0, 0, 0; the camera is far away, so the view is almost without perspective, and 1:1 is exact at the cut
  const c = S.cutter, k = S.shown.k, W = innerWidth, H = innerHeight, D = far() * 6, m = S.mid || c.pivot, g = S.vol.group, cam = S.camera; g.quaternion.copy(S.q); g.scale.setScalar(1); g.position.copy(placeGroup(S.q, V(), 1, m)); g.updateMatrixWorld(true);
  let z = 0; const p = c.plane; if (p && c.through()) { A.copy(p.n).applyQuaternion(S.q); z = (p.d - p.n.dot(m)) * A.z; } cam.aspect = W / H; cam.fov = 2 * Math.atan(H / 2 / (k * (D - z))) * 180 / Math.PI; cam.near = D * 0.4; cam.far = D * 2; cam.position.set(0, 0, D); cam.setViewOffset(W, H, W / 2 - S.shown.cx - S.shown.x, H / 2 - S.shown.cy - S.shown.y, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}
function knife() { const c = S.cutter, p = c.update({ view: viewOf(S.camera, S.vol.group), reach: S.room?.reach }); S.vol.cuts(p && !S.closed ? [p] : []); if (c.measure.points.some(m => !p || Math.abs(p.n.dot(m) - p.d) > S.scan.voxel)) { c.measure.clear(); view.tools(); } /* the cut moved: the old length does not belong to the new one */ const th = c.through(); if (th !== S.through) { S.through = th; if (!th && c.measure.active) stopMeasure(); view.tools(); } return p; }
const ease = (a, b, f) => Math.abs(b - a) < 0.02 ? b : a + (b - a) * f;
function frame(at) {
  frameId = 0; if (!S.scan || !S.vol || S.away || S.swap?.hold || move.hold) return; const dt = clamp((at - last) / 1000, 0, 0.1) /* after a long step a picture can carry a time from before it */, gap = at - last; last = at; const now = performance.now(), c = S.cutter, f = still.matches ? 1 : 1 - Math.exp(-dt / 0.07), s = S.shown; let busy = now < S.moving || hands.size > 0 && hands.going;
  if (flick) { const k = Math.exp(-dt / 0.16); turn(flick.x * dt, flick.y * dt); flick.x *= k; flick.y *= k; busy = true; if (Math.hypot(flick.x, flick.y) < 15) flick = null; }
  if (turning) { const k = still.matches ? 1 : (now - turning.t0) / 480; S.q.copy(easeTurn(turning.from, turning.to, k)); busy = true; if (k >= 1) turning = null; }
  if (sliding) { const k = still.matches ? 1 : clamp((now - sliding.t0) / 520, 0, 1); c.depth = sliding.from + (sliding.to - sliding.from) * k * k * (3 - 2 * k); busy = true; if (k >= 1) sliding = null; }
  if (fading) { const k = (now - fading.t0) / 420; busy = true; if (k >= 1) { fading = null; S.vol.look({ style: look.style }); } else S.vol.look({ style: look.style, from: fading.from, mix: k }); }
  if (move.step(now)) { busy = true; if (!move.flying) label(); } // (the size, as soon as the view is there: the closer scan can take a while)
  const K = c.scale.pxPerCm, cx = (S.free.x0 + S.free.x1) / 2, cy = (S.free.y0 + S.free.y1) / 2; s.k = Math.abs(K - s.k) < K * 0.001 ? K : s.k + (K - s.k) * f; s.cx = ease(s.cx, cx, f); s.cy = ease(s.cy, cy, f); s.x = ease(s.x, S.pan.x, f); s.y = ease(s.y, S.pan.y, f); if (s.k !== K || s.cx !== cx || s.cy !== cy || s.x !== S.pan.x || s.y !== S.pan.y) busy = true;
  if (busy) S.k = (S.vol.real ? paceReal : pace)(gap); // too slow: draw a smaller picture
  const sharp = !busy; if (sharp && S.sharp && !S.easing && !S.need && now > S.until) { idle = true; return; } idle = false; place(); knife(); S.vol.scale(sharp ? 1 : S.vol.real ? Math.max(S.k, Math.min(1, 1.8 / (s.k * S.renderer.getPixelRatio()))) /* a cut face needs about two dots a centimetre: with fewer its whole plate shows as a grey veil */ : S.k); S.vol.render(S.empty, S.camera); overlay(now, busy, dt); S.sharp = sharp; if (busy || now < S.until || !sharp || S.easing) frameId = requestAnimationFrame(frame); else idle = true;
}
let idle = false;

// ---------- names, lines and the measurement, on top of the picture (also used in the room) ----------
const onScreen = p => { A.copy(p).applyMatrix4(S.vol.group.matrixWorld).project(S.camera); return { x: (A.x + 1) / 2 * innerWidth, y: (1 - A.y) / 2 * innerHeight, behind: A.z > 1 || A.z < -1 }; };
let namesAt = 0; const covered = () => !!sheet.id && !beside.matches; // on a phone an open sheet leaves only room for the body itself
function overlay(now, busy, dt = 0.016) {
  const c = S.cutter; if (S.need || busy) { if (now - namesAt > (busy ? 110 : 0)) { namesAt = now; S.need = busy; pickNames(); } else S.need = true; }
  if (view.loc && !view.loc.box.hidden && (busy ? now - (view.locAt || 0) > 60 : true)) { view.locAt = now; view.loc.update(S.scan, c, look.style === 'grey' || look.channel === 'mr' && !look.style); } if (view.depth && !view.depth.busy) view.depth.set(depthShare());
  const r = Math.min(devicePixelRatio || 1, 3), W = innerWidth, H = innerHeight, g = over.getContext('2d'); if (over.width !== Math.round(W * r) || over.height !== Math.round(H * r)) { over.width = Math.round(W * r); over.height = Math.round(H * r); } g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H); S.easing = false;
  const f = still.matches ? 1 : 1 - Math.exp(-dt / 0.06); // each tag slides to its place; its line keeps pointing at the part
  for (const tag of S.want) { const p = onScreen(tag.p), el = tag.el; tag.x = p.x; tag.y = p.y; const top = tag.top; tag.yy = tag.yy === undefined || Math.abs(top - tag.yy) < 0.5 ? top : tag.yy + (top - tag.yy) * f; if (tag.yy !== top) S.easing = true; const left = tag.side === 'l', x = tag.left = left ? S.free.x0 + 8 : S.free.x1 - 8 - tag.w; el.style.transform = `translate(${x.toFixed(1)}px,${tag.yy.toFixed(1)}px)`; if (p.behind) continue; const sel = tag.i === S.sel, ex = left ? x + tag.w + 5 : x - 5, ey = tag.yy + tag.h / 2; g.beginPath(); g.moveTo(ex, ey); g.lineTo(p.x, p.y); g.strokeStyle = '#0d1b2a99'; g.lineWidth = 3; g.stroke(); g.strokeStyle = sel ? '#ff9d86' : '#ffffffd0'; g.lineWidth = sel ? 1.8 : 1.1; g.stroke(); g.beginPath(); g.arc(p.x, p.y, sel ? 4.5 : 3, 0, 7); g.fillStyle = sel ? '#ff5a3c' : '#fff'; g.strokeStyle = '#0d1b2a'; g.lineWidth = 1.4; g.fill(); g.stroke(); }
  const pts = c.measure.points; if (pts.length) { const s = pts.map(onScreen); g.lineCap = 'round'; if (s.length === 2) { g.beginPath(); g.moveTo(s[0].x, s[0].y); g.lineTo(s[1].x, s[1].y); g.strokeStyle = '#0d1b2a'; g.lineWidth = 7; g.stroke(); g.strokeStyle = '#ffc65c'; g.lineWidth = 3; g.stroke(); }
    for (const p of s) { g.beginPath(); g.arc(p.x, p.y, 9, 0, 7); g.strokeStyle = '#0d1b2a'; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ffc65c'; g.lineWidth = 2.5; g.stroke(); g.beginPath(); g.arc(p.x, p.y, 1.8, 0, 7); g.fillStyle = '#fff'; g.fill(); }
    if (s.length === 2) { const text = millimetres(), x = clamp((s[0].x + s[1].x) / 2, 60, W - 60), flat = Math.abs(s[0].x - s[1].x) > Math.abs(s[0].y - s[1].y), y = clamp((s[0].y + s[1].y) / 2 - (flat ? 26 : 0), S.free.y0 + 20, S.free.y1 - 20), xx = flat ? x : clamp(x + 62, 60, W - 60); g.font = '700 19px "Bricolage Grotesque",system-ui,sans-serif'; const w = g.measureText(text).width + 22; g.beginPath(); g.roundRect(xx - w / 2, y - 16, w, 32, 10); g.fillStyle = '#ffc65c'; g.fill(); g.fillStyle = '#0d1b2a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, xx, y + 1); } }
}
function bodyRows(p, sl, N) { // where the body stands on the screen now, so that tags can go beside it
  const F = S.free, rows = outlineRows(F.y0, F.y1), e = S.edge, W = innerWidth, H = innerHeight, k = S.room ? 0 : S.shown.k, m = new THREE.Matrix4().multiplyMatrices(S.camera.projectionMatrix, S.camera.matrixWorldInverse).multiply(S.vol.group.matrixWorld).elements;
  const put = (x, y, z, r) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; if (w > 0) rows.add(((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * W, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * H, r); };
  const r = Math.max(4, Math.max(...S.scan.size) / 68 * k); for (let i = 0; i < e.length; i += 3) if (e[i] * p.n.x + e[i + 1] * p.n.y + e[i + 2] * p.n.z <= p.d) put(e[i], e[i + 1], e[i + 2], r);
  const c = Math.max(3, sl.cm * k / 2), cell = (i, j) => { B.copy(sl.o).addScaledVector(sl.u, (i + 0.5) * sl.cm).addScaledVector(sl.v, (j + 0.5) * sl.cm); put(B.x, B.y, B.z, c); };
  for (let j = 0; j < N; j++) { let a = 0, b = N - 1; while (a <= b && sl.data[(j * N + a) * 4 + 3] < 40) a++; if (a > b) continue; while (sl.data[(j * N + b) * 4 + 3] < 40) b--; cell(a, j); cell(b, j); } return rows;
}
function pickNames() {
  const c = S.cutter, gone = hidden(), show = S.vol.scan /* not yet, right after a lost context */ && S.names && named() && c.on && c.through() && !c.measure.active && !view.placing && !move.quiet && !covered(); let list = [];
  if (show) {
    const p = c.plane, e = viewOf(S.camera, S.vol.group).elements, up = V(e[4], e[5], e[6]).normalize(), N = 96, sl = S.vol.slice(p.n, p.d - S.scan.voxel * 0.5, up, N, N), seen = pt => { B.copy(pt).sub(sl.o); const i = Math.floor(B.dot(sl.u) / sl.cm), j = Math.floor(B.dot(sl.v) / sl.cm); return i < 0 || j < 0 || i >= N || j >= N ? 0 : sl.data[(j * N + i) * 4 + 3]; };
    const F = S.free, fit = Math.max(1, Math.floor((F.y1 - F.y0 - 8) / 48)), words = roomy.matches && prefs.explain, most = Math.min(roomy.matches ? 10 : 4, fit * 2), sp = new Map(); list = regions(S.scan, p, up, c.outline(), { shows: l => !gone.has(l.i) }).filter(x => { if (x.i !== S.sel && seen(x.p) < 40) return false; const s = onScreen(x.p); sp.set(x.i, s); return !s.behind && s.x > F.x0 + 10 && s.x < F.x1 - 10 && s.y > F.y0 + 6 && s.y < F.y1 - 6; }).map(x => ({ ...x, score: x.score * (S.tags.has(x.i) ? 1.35 : 1) + (x.i === S.sel ? 1e6 : 0) })).sort((a, b) => b.score - a.score); if (isReal() && !S.need) { const good = []; for (const x of list) { if (good.length >= most) break; const s = sp.get(x.i); if (x.i === S.sel || S.vol.pick(rayAt(s.x, s.y))?.onCut) good.push(x); } list = good; } else list = list.slice(0, most); // (Real, once it stands still: the coarse cubes of a whole person and the fine outside can differ by some millimetres, and no name may point at skin that is not cut)
    list = list.map(x => { let tag = S.tags.get(x.i); if (!tag) { const l = info(x.i), second = !words ? '' : lang() === 'en' ? l.does : l.latin; tag = { i: x.i, el: el(`<button class="nm" data-i="${x.i}" aria-label="${esc(l.name)}"><span><b>${esc(tagName(l.name))}</b>${second ? `<small>${esc(second)}</small>` : ''}</span></button>`) }; tag.el.addEventListener('click', () => select(tag.i)); /* for keys: fingers go through to the picture, see tap() */ names.append(tag.el); tag.fresh = true; } tag.p = x.p; tag.score = x.score; tag.drop = false; Object.assign(tag, sp.get(x.i)); return tag; });
    for (const tag of list) if (tag.fresh || tag.vw !== innerWidth) { tag.fresh = false; tag.vw = innerWidth; tag.top = undefined; const box = tag.el.firstElementChild; box.style.width = box.style.maxWidth = ''; box.className = ''; if (box.offsetWidth > Math.min(150, innerWidth * 0.36) && !roomy.matches) box.className = 'two'; const g = document.createRange(); let w = 0; for (const e of box.children) { g.selectNodeContents(e); for (const x of g.getClientRects()) w = Math.max(w, x.width); } box.style.width = Math.ceil(w) + 17 + 'px'; if (box.className) box.style.maxWidth = 'none'; /* one long word, such as Sternocleidomastoid, cannot be broken: its box gets as wide as it */ tag.w = tag.el.offsetWidth; tag.h = tag.el.offsetHeight; } columns(list, { x0: F.x0, x1: F.x1, y0: F.y0 + 4, y1: F.y1 - 4 - (view.hint && !view.hint.hidden ? view.hint.offsetHeight + 20 : 0), rows: bodyRows(p, sl, N) }); for (const x of list) if (x.drop) x.el.remove(); list = list.filter(x => !x.drop); for (const tag of list) { tag.drop = false; tag.el.classList.toggle('r', tag.side === 'r'); tag.el.classList.toggle('sel', tag.i === S.sel); }
  }
  const keep = new Set(list.map(x => x.i)); for (const [i, tag] of S.tags) if (!keep.has(i)) { tag.el.remove(); S.tags.delete(i); } for (const tag of list) S.tags.set(tag.i, tag); S.want = list; view.cardNote?.();
}

// ---------- the knife ----------
const depthShare = () => S.room ? S.room.knifeCm() : (({ from, to }) => clamp((S.cutter.depth - from) / (to - from) * 100, 0, 100))(S.cutter.range);
// A whole person cut sideways: next to the middle the knife stops only where the cut reads well (section-legs.js). way: which way it goes deeper (1) or less deep (-1), 0 under a finger on the slider
function restKnife(way = 0) { const c = S.cutter, p = c.plane; if (c.flat !== 'sagittal' || !p || S.room || !S.scan.person || isArea(S.scan)) return; const at = p.n.dot(c.pivot), x = (at - c.depth) * p.n.x, to = restAt(S.scan.person, x, -way * Math.sign(p.n.x)); if (to !== x) c.depth = at - to * p.n.x; }
function setDepth(v) { if (S.room) { S.room.knifeCm(v); return; } sliding = null; const { from, to } = S.cutter.range, way = view.depth?.busy ? 0 : Math.sign(v - depthShare()); S.cutter.depth = from + v / 100 * (to - from); restKnife(way); did(2); moved(); }
function setSlice(on) { const c = S.cutter; if (on) did(32); if (!on && c.measure.active) stopMeasure(); c.on = on; S.need = true; S.through = c.through(); view.tools(); layout(); if (c.scale.mode === 'fit') fit(true); moved(); }
function setLock(on) { const c = S.cutter; c.locked = on; if (!on && c.flat) c.align(c.flat); if (!on) S.room?.letGo(); S.autoLock = false; S.need = true; if (c.locked) did(8); view.tools(); moved(); }
function setSolid(on) { S.solid = on; setLook({}); view.tools(); }
function startMeasure() { const c = S.cutter; if (!S.through) return; closeCard(); if (!c.locked && !c.flat) { c.locked = true; S.autoLock = true; } c.measure.start(); S.need = true; view.tools(); layout(); wake(200); }
function stopMeasure() { const c = S.cutter; c.measure.done(); if (S.autoLock) { S.autoLock = false; c.locked = false; } S.need = true; view.tools(); layout(); wake(200); }
const millimetres = () => { const n = S.cutter.measure.length; return n === null ? '' : `${number(n, 1)} ${t('mm')}`; };
function align(name) { const c = S.cutter; if (!c.on) return; if (S.room) { c.align(name, S.camera.getWorldQuaternion(new THREE.Quaternion())); view.tools(); return; } const to = c.align(name, undefined, S.q); if (S.autoLock && c.flat) { c.locked = false; S.autoLock = false; } else if (c.measure.active && !c.flat && !c.locked) { c.locked = true; S.autoLock = c.locked; } // measuring holds the knife, and gives it back afterwards
  flick = null; if (to) turning = { from: S.q.clone(), to, t0: performance.now() }; S.need = true; view.tools(); if (c.scale.mode === 'fit') setTimeout(() => S.scan && c.scale.mode === 'fit' && fit(true), 490); moved(520); }
function resetView() { const c = S.cutter; stopMeasure(); c.reset(); c.on = !isReal(); S.solid = S.out = false; S.hide.clear(); closeCard(); sliding = flick = null; turning = { from: S.q.clone(), to: new THREE.Quaternion().setFromEuler(start()), t0: performance.now() }; S.through = c.through(); setLook({}); if (!move.going) fit(); view.tools(); layout(); moved(520); }

// ---------- parts ----------
function select(i, quiet) { S.sel = i || 0; S.vol?.look({ pick: S.sel }); S.need = true; if (i) { did(4); view.card(i); } else closeCard(); if (!quiet) wake(200); }
function closeCard() { if (S.sel) { S.sel = 0; S.vol?.look({ pick: 0 }); } view.cardBox?.remove(); view.cardBox = null; view.cardNote = null; S.need = true; view.tools(); wake(150); }
function cutTo(i) { // the knife goes to the part, and the part comes into view
  const c = S.cutter, l = info(i); if (!l) return; if (!c.on) setSlice(true); S.hide.delete(i); if (S.out && bloodOf(S.scan).includes(i)) S.out = false; if (S.room) { S.room.cutTo?.(V(...l.at)); } else { if (c.locked && !c.flat) c.locked = false; c.update({ view: viewOf(S.camera, S.vol.group) }); const n = c.plane.n, p = V(...l.at), to = n.dot(c.pivot) - n.dot(p); sliding = { from: c.depth, to, t0: performance.now() }; const s = onScreen(p), F = S.free, mx = 70, my = 50; if (s.x < F.x0 + mx || s.x > F.x1 - mx) S.pan.x += clamp(s.x, F.x0 + mx, F.x1 - mx) - s.x; if (s.y < F.y0 + my || s.y > F.y1 - my) S.pan.y += clamp(s.y, F.y0 + my, F.y1 - my) - s.y; }
  setLook({}); select(i); view.tools(); moved(560);
}
function finder() {
  const body = el(`<div><input class="field" type="search" placeholder="${esc(t('findHint'))}" aria-label="${esc(t('find'))}" autocomplete="off" autocapitalize="off" spellcheck="false"><p class="quiet" style="margin-top:8px">${esc(t('findSub'))}</p><div class="found"></div></div>`), inp = body.querySelector('input'), list = body.querySelector('.found'), plain = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), order = ['brain', 'bone', 'cartilage', 'organ', 'vessel', 'nerve', 'eye', 'gland', 'muscle', 'fluid', 'air', 'fat', 'skin'];
  const away = elsewhere(builtin, S.scan); // what the open scan does not have is looked for in the rest of the person
  const draw = () => { const words = plain(inp.value).split(/\s+/).filter(Boolean), find = from => from.filter(l => words.every(w => plain(l.name + ' ' + (l.latin || '')).includes(w))).sort((a, b) => a.name.localeCompare(b.name)), hit = find(S.scan.labels), far = words.length ? away.map(a => ({ ...a, labels: find(a.labels) })).filter(a => a.labels.length) : []; list.replaceChildren(); if (!hit.length && !far.length) list.append(el(`<p class="quiet">${esc(t('findNone'))}</p>`)); const put = (l, there) => { const b = el(`<button><i style="background:${esc(l.color)}"></i><span><b>${esc(l.name)}</b><small>${esc(l.latin || '')}</small></span></button>`); b.addEventListener('click', () => { inp.blur(); sheet.close(true); if (there) there(); else cutTo(l.i); }); list.append(b); }; if (words.length) { hit.slice(0, 60).forEach(l => put(l)); for (const { id, area, labels } of far) { list.append(el(`<h3>${esc(t('a_' + area))}</h3>`)); labels.slice(0, 30).forEach(l => put(l, () => move.go(id, () => { const i = S.scan?.labels?.find(x => x.id === l.id)?.i; if (i) cutTo(i); }))); } } else for (const g of [...order, ...new Set(hit.map(l => l.group).filter(x => !order.includes(x)))]) { const part = hit.filter(l => l.group === g); if (part.length) { list.append(el(`<h3>${esc(t('g_' + g))}</h3>`)); part.forEach(l => put(l)); } } };
  inp.addEventListener('input', draw); inp.addEventListener('keydown', e => { if (e.key === 'Enter') list.querySelector('button')?.click(); }); draw(); sheet.show({ id: 'find', title: t('find'), body, cls: 'tall' }); if (roomy.matches) inp.focus();
}
const ray = new THREE.Raycaster(); const rayAt = (x, y) => { ray.setFromCamera({ x: x / innerWidth * 2 - 1, y: 1 - y / innerHeight * 2 }, S.camera); return ray.ray; };
let tapped = { x: 0, y: 0, t: -1e9 };
function tap(x, y) {
  const c = S.cutter, name = !c.measure.active && S.want.find(n => x >= n.left && x <= n.left + n.w && y >= n.yy && y <= n.yy + n.h); if (name) { select(name.i); return; }
  const was = tapped; tapped = { x, y, t: performance.now() }; if (c.measure.state === 'second' && tapped.t - was.t < 350 && Math.hypot(x - was.x, y - was.y) < 12) return; // a double tap is one point
  const r = rayAt(x, y), hit = S.vol.pick(r);
  if (c.measure.active) { let p = hit?.onCut ? hit.p : null; if (!p && c.plane) { const inv = S.vol.group.matrixWorld.clone().invert(), o = r.origin.clone().applyMatrix4(inv), d = r.origin.clone().add(r.direction).applyMatrix4(inv).sub(o), k = (c.plane.d - o.dot(c.plane.n)) / d.dot(c.plane.n), at = o.addScaledVector(d, k), lo = S.scan.origin, s = S.scan.size; if (k > 0 && [at.x, at.y, at.z].every((v, i) => v >= lo[i] - 0.01 && v <= lo[i] + s[i] + 0.01)) p = at; } if (!p) { toast.show(t('offCut'), { ms: 1800 }); return; } c.measure.tap(p); view.tools(); wake(200); return; }
  if (!hit) { if (S.sel || view.cardBox) closeCard(); return; } if (named()) { if (hit.label) select(hit.label); else closeCard(); return; }
  const k = S.scan.ct ? toHU(S.scan.ct === undefined ? 0 : S.vol.sample(hit.p).ct ?? hit.value) : null; view.spot(k === null ? t('densMr', { n: Math.round(hit.value) }) : t('dens', { n: number(k) }), k === null ? '' : t(k < -300 ? 'densAir' : k < -30 ? 'densFat' : k < 100 ? 'densSoft' : k < 250 ? 'densMid' : 'densBone'));
}

// ---------- fingers, mouse, keys ----------
const hands = new Map(); hands.going = false;
function turn(dx, dy) { const k = 0.0085 * prefs.turn; S.q.premultiply(Q.setFromAxisAngle(Y, dx * k)).premultiply(Q.setFromAxisAngle(X, dy * k)).normalize(); }
function keepIn() { const k = S.cutter.scale.pxPerCm, F = S.free, o = S.mid ? A.copy(S.mid).sub(S.cutter.pivot).applyQuaternion(S.q).multiplyScalar(k) : A.set(0, 0, 0), far = (m, w) => Math.max(0, m * k + w / 2 - Math.min(80, m * k * 2)), lx = far(S.cutter.reachX, F.x1 - F.x0), ly = far(S.cutter.reachY, F.y1 - F.y0); S.pan.x = clamp(S.pan.x - o.x, -lx, lx) + o.x; S.pan.y = clamp(S.pan.y + o.y, -ly, ly) - o.y; }
function pan(dx, dy) { S.pan.x += dx; S.pan.y += dy; keepIn(); S.shown.x = S.pan.x; S.shown.y = S.pan.y; }
function zoom(k, x = (S.free.x0 + S.free.x1) / 2, y = (S.free.y0 + S.free.y1) / 2) { const s = S.cutter.scale, was = s.pxPerCm, now = s.zoom(k), r = now / was, cx = (S.free.x0 + S.free.x1) / 2, cy = (S.free.y0 + S.free.y1) / 2; S.pan.x = (x - cx) * (1 - r) + S.pan.x * r; S.pan.y = (y - cy) * (1 - r) + S.pan.y * r; keepIn(); label(); }
function wire(c) {
  let pinch = null, mid = null, gapWas = 0, moves = [], start = null, slide = false; c.setAttribute('role', 'application');
  c.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false }); // Safari: a turn that starts at the edge is not a swipe back
  const two = () => { const [a, b] = [...hands.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
  c.addEventListener('pointerdown', e => { if (!S.scan || view.blocked) return; e.preventDefault(); c.focus({ preventScroll: true }); try { c.setPointerCapture(e.pointerId); } catch {} if (e.isPrimary) hands.clear(); hands.set(e.pointerId, { x: e.clientX, y: e.clientY }); flick = null; turning = null; if (hands.size === 1) { start = { x: e.clientX, y: e.clientY, t: e.timeStamp, ok: e.button === 0 }; moves = []; hands.going = false; slide = e.button === 2 || e.button === 1 || e.shiftKey; } else { if (start) start.ok = false; hands.going = true; } pinch = null; mid = hands.size === 2 ? two() : null; gapWas = mid?.d || 0; });
  c.addEventListener('pointermove', e => {
    const p = hands.get(e.pointerId); if (!p || !S.scan) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (hands.size === 1) { if (!hands.going && Math.hypot(p.x - start.x, p.y - start.y) < 8) return; const first = !hands.going; hands.going = true; start.ok = false; if (first) return; if (S.room) { S.room.drag(dx, dy); return; } if (slide) pan(dx, dy); else { turn(dx, dy); moves.push([e.timeStamp, dx, dy]); did(1); } moved(); return; }
    if (hands.size !== 2 || move.flying) return; const m = two(); if (S.room) { S.room.pinch(m.d / gapWas, m.x - mid.x, m.y - mid.y); gapWas = m.d; mid = m; return; } pan(m.x - mid.x, m.y - mid.y); if (S.cutter.on) { pinch = pinchToSlide(pinch, m.d, hands.keys(), { gain: store.settings.sensitivity }); if (pinch.px) { sliding = null; S.cutter.slide(pinch.px, S.cutter.scale.pxPerCm); restKnife(Math.sign(pinch.px)); did(2); } } else { zoom(m.d / gapWas, m.x, m.y); S.shown.k = S.cutter.scale.pxPerCm; S.shown.x = S.pan.x; S.shown.y = S.pan.y; } gapWas = m.d; mid = m; moved();
  });
  const up = e => { if (!hands.delete(e.pointerId)) return; if (!hands.size) { if (e.type === 'pointerup' && start?.ok && e.timeStamp - start.t < 600) tap(e.clientX, e.clientY); else if (e.type === 'pointerup' && !slide && !still.matches && !S.room) { const r = moves.filter(m => e.timeStamp - m[0] < 90), s = r.length > 1 ? (e.timeStamp - r[0][0]) / 1000 : 0; if (s > 0.012) { const vx = r.reduce((a, m) => a + m[1], 0) / s, vy = r.reduce((a, m) => a + m[2], 0) / s, v = Math.hypot(vx, vy); if (v > 90) { const k = Math.min(1, 2200 / v); flick = { x: vx * k, y: vy * k }; } } } hands.going = false; start = null; moved(); } else { start && (start.ok = false); mid = hands.size === 2 ? two() : null; gapWas = mid?.d || 0; pinch = null; } };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('wheel', e => { if (!S.scan || S.room) return; e.preventDefault(); if (move.flying) return; const d = clamp(e.deltaMode ? e.deltaY * 24 : e.deltaY, -160, 160); if (e.ctrlKey || e.metaKey || !S.cutter.on) zoom(Math.exp(-d * 0.0022), e.clientX, e.clientY); else { sliding = null; S.cutter.slide(-d * 0.35 * store.settings.sensitivity, S.cutter.scale.pxPerCm); did(2); } moved(); }, { passive: false });
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' && view.intro && !document.querySelector('dialog[open]')) { view.intro(); return; } // the room's first screen: Escape is its Back
  if (!S.scan || e.altKey || e.ctrlKey || e.metaKey || /^(input|textarea|select)$/i.test(e.target.tagName) || view.blocked) return; const k = e.key, c = S.cutter, step = e.shiftKey ? 48 : 16, on = document.activeElement, free = !on || on === document.body || on.id === 'view';
  if (k === 'Escape') { if (sheet.id) sheet.dismiss(); else if (c.measure.active) stopMeasure(); else if (view.cardBox) closeCard(); else if (S.room) leaveRoom(); else toLibrary(); return; }
  const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k]; if (arrows && free && !S.room) { e.preventDefault(); flick = null; turn(...arrows); moved(); return; }
  const slide = px => { c.slide(px, c.scale.pxPerCm); restKnife(Math.sign(px)); };
  const does = { '+': () => zoom(1.15), '=': () => zoom(1.15), '-': () => zoom(1 / 1.15), '[': () => slide(-10), ']': () => slide(10), PageUp: () => slide(-24), PageDown: () => slide(24), s: () => setSlice(!c.on), l: () => S.through && setLock(!(c.locked || c.flat)), m: () => c.measure.active ? stopMeasure() : startMeasure(), n: () => named() && pressNames(), f: () => named() && finder(), r: () => !S.room && resetView() }[k.length === 1 ? k.toLowerCase() : k]; if (does && !sheet.id) { e.preventDefault(); does(); moved(); }
});
addEventListener('resize', () => { if (S.renderer && !S.away) S.renderer.setSize(innerWidth, innerHeight, false); layout(); if (S.scan && S.cutter.scale.mode === 'fit') fit(true); wake(300); });
document.addEventListener('visibilitychange', () => { hands.clear(); hands.going = false; if (!document.hidden) wake(200); });
addEventListener('beforeunload', () => { S.room?.stop(); });

// ---------- tips: one line that teaches the next move and then stays away ----------
let tipTimer = 0;
function did(bit) { if (prefs.did & bit) return; prefs.set('did', prefs.did | bit); if (view.hint) { view.hint.hidden = true; clearTimeout(tipTimer); tipTimer = setTimeout(tip, 1100); } }
function tip() { if (!view.hint || !S.scan) return; const c = S.cutter, d = prefs.did, k = S.room || !store.settings.tips || view.blocked || c.measure.active || covered() ? '' : !(d & 1) ? 'hintTurn' : isReal() && !c.on && !(d & 32) ? 'hintSlice' : !(d & 2) && c.on ? 'hintPinch' : !(d & 4) && named() ? 'hintTap' : !(d & 8) && S.through ? 'hintLock' : ''; if (view.hint.hidden === !!k) S.need = true; view.hint.hidden = !k; if (k) view.hint.textContent = t(k); }

// ---------- the viewer's buttons ----------
const label = () => { if (!view.sub || !S.scan) return; const sc = S.cutter.scale, k = S.scan.kind === 'model' ? t('model') : t(S.scan.kind === 'MR' ? 'mr' : 'ct'), p = percent(sc.pxPerCm, sc.device), n = number(p, p < 10 && p % 1 ? 1 : 0), s = S.room ? S.room.sizeText() : p === 100 ? `1:1 ${t('trueSize').replace(/^./, c => c.toLowerCase())}` : n + ' %'; view.sub.textContent = `${k} · ${s}`; const one = S.room && view.side.querySelector('[data-a=scale]'); if (one) { one.hidden = !S.room.resized && !S.room.canShrink; one.lastElementChild.textContent = S.room.resized ? '1:1' : t('rSmall'); one.setAttribute('aria-label', S.room.resized ? t('trueSize') : t('rSmall')); } const b = view.el.querySelector('[data-a=scale] b'); if (b) b.textContent = p === 100 ? '1:1' : n + '%'; };
function setNames(on) { if (S.names === on && prefs.names === on) return; S.names = on; prefs.set('names', on); if (!S.scan) return; S.need = true; view.tools(); if (S.cutter.scale.mode === 'fit' && !S.room) fit(true); wake(200); }
const pressNames = () => { const on = !S.names; setNames(on); shared.set('names', on); }; // the quick switch in the toolbar: the choice is remembered for every page
const view = {
  el: null, blocked: false,
  clear() { this.el?.remove(); this.ms = this.was = null; this.el = this.row = this.hint = this.sub = this.loc = this.depth = this.cardBox = this.cardNote = this.foot = this.top = this.side = null; document.body.classList.remove('has-loc'); },
  build() {
    this.clear(); const n = this.el = el('<div class="vw"></div>'), room = !!S.room; ui.prepend(n);
    this.top = el(`<header class="vw-top"><button class="sq" data-a="back" aria-label="${esc(t('back'))}">${icon('back')}</button><div class="ttl"><b>${esc(S.scan.title)}</b><small></small></div><div class="duo"><button class="sq" data-a="look" aria-label="${esc(t('look'))}" aria-expanded="false">${icon('look')}</button><button class="sq" data-a="more" aria-label="${esc(t('more'))}" aria-haspopup="menu">${icon('more')}</button></div></header>`); this.sub = this.top.querySelector('small'); // one back button, one level up: the room, then the body on the screen, then the list
    this.foot = el('<div class="foot"></div>'); this.side = el('<div class="side"></div>'); this.side.append(named() ? el(`<button class="pill chip" data-a="find" aria-label="${esc(t('find'))}">${icon('find')}<span class="lg">${esc(t('find'))}</span><span class="sm">${esc(t('findShort'))}</span></button>`) : el('<span></span>'), room ? el(`<button class="pill chip" data-a="scale" hidden>${icon('size')}<span>1:1</span></button>`) : fromAr ? el(`<button class="pill chip" data-a="room" aria-label="${esc(t('room'))}">${icon('room')}<span class="lg">${esc(t('room'))}</span><span class="sm">${esc(t('roomShort'))}</span></button>`) : el('<span></span>')); // the way into the room is only offered when the page was opened as "Cut it open in your room"
    this.depth = slider(room ? { label: t('rKnife'), hideLabel: true, min: 5, max: 60, value: S.room.knifeCm(), format: v => t('rCm', { n: Math.round(v) }), onInput: setDepth, start: '5 cm', end: '60 cm' } : { label: t('depth'), hideLabel: true, min: 0, max: 100, step: 0.25, value: 50, format: v => Math.round(v) + '%', onInput: setDepth, start: t('surface'), end: t('deep') }); this.depth.classList.add('depth');
    this.row = placesRow(); this.bar = el('<div class="tb" role="toolbar"></div>'); this.foot.append(this.row, this.side, this.depth, this.bar); this.hint = el('<p class="hint coach" role="status" hidden></p>'); n.append(this.top, this.foot, this.hint);
    if (!room) this.loc = createLocators({ root: n, t, onTap: align });
    n.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) this.act(b.dataset.a, b); }); reach(`${S.scan.title}. ${t('hintTurn')}`); this.tools(); label(); clearTimeout(tipTimer); tipTimer = setTimeout(tip, 900);
  },
  tools() {
    if (!this.el || !S.scan) return; const c = S.cutter, m = c.measure, held = c.locked || !!c.flat, th = S.through && c.on, room = !!S.room, b = (a, ic, text, on, cls = '') => `<button data-a="${a}" class="${cls}"${on === undefined ? '' : ` aria-pressed="${!!on}"`}>${ic}<span>${esc(text)}</span></button>`; let h;
    if (view.placing) h = ''; else if (m.active) h = null; else h = b('slice', icon('slice'), t('slice'), c.on) + (th ? b('lock', icon(held ? 'lock' : 'unlock'), t(held ? 'locked' : 'lock'), held) + b('measure', icon('ruler'), t('measure')) + (isReal() ? '' : b('solid', icon('solid'), t('solid'), S.solid)) : '') + (named() ? b('names', icon('names'), t('names'), S.names) : '') + '<i class="cut"></i>' + (room ? b('move', icon('room'), t('rMove')) : b('reset', icon('reset'), t('reset'), undefined, 'only-wide') + b('scale', '<b>1:1</b>', t('scale')));
    if (h === null) { if (!this.ms) { this.ms = el(`<div class="ms"><span role="status"><b></b><small></small></span><button class="btn" data-a="clear">${esc(t('clear'))}</button><button class="btn go" data-a="measured">${esc(t('done'))}</button></div>`); this.bar.replaceWith(this.ms); } const [x, y] = this.ms.querySelectorAll('b,small'), len = millimetres(); x.textContent = len || t('measure'); x.className = len ? 'val' : ''; y.textContent = t({ first: 'meas1', second: 'meas2', both: 'meas3' }[m.state]); this.ms.querySelector('[data-a=clear]').disabled = m.state === 'first'; }
    else { if (this.ms) { this.ms.replaceWith(this.bar); this.ms = null; } if (this.bar.innerHTML !== h && this.was !== h) { const a = document.activeElement?.closest?.('.tb') && document.activeElement.dataset.a; this.bar.innerHTML = this.was = h; if (a) this.bar.querySelector(`[data-a=${a}]`)?.focus({ preventScroll: true }); } this.bar.hidden = !h; }
    this.depth.hidden = !c.on || view.placing || room && held; this.side.hidden = view.placing || !!this.cardBox || m.active; markRow(); if (this.loc) this.loc.box.hidden = !c.on || covered() || !beside.matches && (!!this.cardBox || !!m.active && innerHeight < 640); document.body.classList.toggle('has-loc', !!this.loc && !this.loc.box.hidden); label(); layout(); tip();
  },
  act(a, b) {
    const c = S.cutter; ({ back: () => view.intro ? view.intro() : S.room ? leaveRoom() : toLibrary(), look: () => ['look', 'presets', 'light'].includes(sheet.id) ? sheet.close() : looks.main(), slice: () => setSlice(!c.on), lock: () => setLock(!(c.locked || c.flat)), measure: startMeasure, solid: () => setSolid(!S.solid), names: pressNames, find: finder, room: enterRoom, reset: resetView, move: () => S.room?.move(), clear: () => { c.measure.clear(); this.tools(); wake(150); }, measured: stopMeasure, scale: () => S.room ? S.room.trueSize() : sizes(b), area: () => move.go(b.dataset.id), blood: () => setBlood(b.dataset.out === 'true'), more: () => more(b) })[a]?.();
  },
  box(html) { this.cardBox?.remove(); const n = this.cardBox = el(`<section class="pc">${html}<button class="sq x" aria-label="${esc(t('close'))}">${icon('close')}</button></section>`); n.querySelector('.x').addEventListener('click', closeCard); this.foot.prepend(n); return n; },
  card(i) {
    const l = info(i); if (!l) return; const n = this.box(`<div class="hd"><h2><i></i>${esc(l.name)}</h2><p class="lat">${esc(l.latin || '')}</p></div><p>${esc(l.does || '')}</p><p class="quiet away" hidden>${esc(t('notInCut'))}</p><div class="acts"><button class="btn" data-c="cut">${icon('slice')}${esc(t('cutHere'))}</button>${isReal() && l.group === 'skin' ? '' : `<button class="btn" data-c="hide">${icon('eye')}${esc(t('hide'))}</button>`}${S.hide.size ? `<button class="btn" data-c="all">${esc(t('showAll'))}</button>` : ''}</div>`);
    n.addEventListener('click', e => { const a = e.target.closest('[data-c]')?.dataset.c; if (a === 'cut') cutTo(i); if (a === 'hide') { S.hide.add(i); closeCard(); setLook({}); toast.show(t('hidden', { name: l.name }), { action: t('undo'), onAction: () => { S.hide.delete(i); setLook({}); } }); } if (a === 'all') { S.hide.clear(); setLook({}); this.card(i); } });
    this.cardNote = () => { const p = S.cutter.plane, l = info(i), here = S.tags.has(i) || !!p && !!l && Math.abs(p.n.dot(A.set(...l.at)) - p.d) < S.scan.voxel * 1.5; n.querySelector('.away').hidden = here || !S.names || !S.cutter.on; }; this.tools();
  },
  spot(a, b) { this.box(`<h2 style="font-size:19px">${esc(a)}</h2>${b ? `<p>${esc(b)}</p>` : ''}<p class="quiet">${esc(t('noParts'))}</p>`); this.tools(); },
};
// The row above the knife. A person: the whole body and the areas that have a closer scan. The heart: with its blood, or without. Every other body has none.
function placesRow() {
  const all = areasOf(builtin, S.scan), n = el('<div class="ar" role="group"></div>'), put = (label, html, cls) => { n.setAttribute('aria-label', label); n.classList.add(cls); n.innerHTML = html; };
  if (all.length) put(t('areas'), all.map(a => `<button data-a="area" data-id="${esc(a.id)}"><span>${esc(t('a_' + a.area))}</span><i></i></button>`).join(''), 'six'); else if (bloodOf(S.scan).length) put(t('blood'), [false, true].map(o => `<button data-a="blood" data-out="${o}"><span>${esc(t(o ? 'bloodOut' : 'bloodIn'))}</span></button>`).join(''), 'two'); return n;
}
function markRow() {
  const n = view.row; if (!n || !S.scan) return; const at = move.id || S.scan.id; n.hidden = !n.firstElementChild || view.placing || !!view.cardBox || S.cutter.measure.active;
  for (const b of n.children) { const on = b.dataset.a === 'blood' ? String(S.out) === b.dataset.out : b.dataset.id === at, busy = on && move.going; b.setAttribute('aria-pressed', on); b.toggleAttribute('aria-busy', busy); if (busy) b.style.setProperty('--p', move.share.toFixed(2)); }
}
const hidden = () => S.out ? new Set([...S.hide, ...bloodOf(S.scan)]) : S.hide; // what is not drawn: what the student has hidden, and the blood when it is out
function setBlood(out) { S.out = out; if (out && isReal() && !S.cutter.on) setSlice(true); /* the outside hides it: opened, there is something to see */ setLook({}); view.tools(); wake(200); }
// The page takes over the scan of another area, in the same place and at the same size: the knife, the parts that are hidden and the look go along.
const move = createMove({ S, still, wake, fit, margin, painted, mark: () => { markRow(); if (!move.flying) label(); }, busy(on) { if (on) toast.show(t('working'), { ms: 60000 }); else if (toast.text === t('working')) toast.hide(); }, entry: id => builtin?.find(s => s.id === id), fetch: (e, o) => loadLabels(e, base, o).then(known),
  use: async (scan, ready) => S.vol.real ? S.vol.use('real', { scan, id: bodyOf(scan), entry: (await modelList())[bodyOf(scan)], camera: S.camera, ready }) : S.vol.use('old', { scan, ready }),
  draw() { place(); knife(); S.vol.scale(1); S.vol.render(S.empty, S.camera); },
  adopt(scan) {
    const was = S.cutter, gone = new Set([...S.hide].map(i => info(i)?.id)); if (was.measure.active) stopMeasure(); sliding = null; S.sel = 0; closeCard(); toast.hide(); // (an "Undo" there speaks of the part numbers of the scan before)
    S.scan = scan; S.edge = Float32Array.from([...outside(scan), ...S.vol.edge()]); const c = S.cutter = createCutter(scan.size, scan.origin, { edge: S.edge }); c.take(was); c.scale.set(S.shown.k / c.scale.device * 100); S.through = c.through();
    S.hide = new Set(scan.labels.filter(l => gone.has(l.id)).map(l => l.i)); for (const x of S.tags.values()) x.el.remove(); S.tags.clear(); S.want = []; S.need = true; setLook({}); titles(); view.tools();
  },
  arrived(id) { rename(id); S.need = true; view.tools(); }, failed(e, x, again) { rename(S.scan.id); toast.show(t('areaFail', { name: t('a_' + areaOf(e)) }), { bad: true, action: t('again'), onAction: again }); } });
function reach(name) { const c = document.getElementById('view'); c.tabIndex = name ? 0 : -1; if (name) c.setAttribute('aria-label', name); else c.removeAttribute('aria-label'); } // the keys and a screen reader find the picture only while a body is in it
function titles() { document.title = `${S.scan.title} · ${pageName()}`; reach(`${S.scan.title}. ${t('hintTurn')}`); const b = view.top?.querySelector('.ttl b'); if (b) b.textContent = S.scan.title; }
function sizes(b) { const s = S.cutter.scale, p = percent(s.pxPerCm, s.device), go = f => { f(); S.pan.x = S.pan.y = 0; label(); moved(400); }; menu(ui, b, [{ text: t('trueSize'), sub: '1:1', on: s.mode === 'true' || p === 100, do: () => go(() => s.trueSize()) }, { text: t('fit'), on: s.mode === 'fit', do: () => go(() => fit()) }, '-', ...[...SIZES].filter(x => x !== 100).reverse().map(x => ({ text: number(x) + ' %', on: p === x && s.mode !== 'fit', do: () => go(() => s.set(x)) })), '-', { ic: 'reset', text: t('resetView'), do: resetView }], { label: t('scale') }); }
function more(b) { menu(ui, b, [{ ic: 'info', text: t('info'), do: () => library.info({ ...(library.find(S.scan.id) || S.scan) }) }, ...(S.hide.size ? [{ ic: 'eye', text: t('showAll'), do: () => { S.hide.clear(); setLook({}); } }] : []), ...(S.room ? [] : [{ ic: 'reset', text: t('resetView'), do: resetView }]), '-', { ic: 'help', text: t('help'), do: help }, { ic: 'gear', text: t('settings'), do: openSettings }], { label: t('more') }); } // no room for a settings button in this bar, so it is here: the same one sheet

// ---------- welcome, help, and the settings that are this page's alone (names, quality and language are in the shared Settings sheet) ----------
function welcome() {
  if (ui.querySelector('.full')) return; view.blocked = true; document.body.classList.add('first'); const n = el(`<section class="full start solid hello" role="dialog" aria-label="${esc(pageName())}"><div class="art" style="background-image:url(${previews.welcome || previews.head || ''})"></div><h1>${esc(t('welcome'))}</h1><ol>${[['turn', 'wel1'], ['slice', 'wel2'], ['names', 'wel3']].map(([i, k]) => `<li>${icon(i)}<span>${esc(t(k))}</span></li>`).join('')}</ol><p class="quiet">${esc(t('honest'))}</p><button class="wide-btn go">${esc(t('start'))}</button></section>`);
  n.querySelector('button').addEventListener('click', () => { store.set('welcomed', true); n.remove(); document.body.classList.remove('first'); view.blocked = false; tip(); if (fromAr && S.scan && !S.room) enterRoom(); }); ui.append(n); n.querySelector('button').focus({ preventScroll: true });
}
function help() { /* (Real has no button Solid: its cut face is always filled) */ const body = el(`<div>${[1, 2, 3, 4, 5, 6].map(i => `<h3>${esc(t('h' + i))}</h3><ul>${t(`h${i}t`).filter((x, k) => !(i === 1 && k === 4 && S.scan && isReal())).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join('')}<p class="quiet" style="margin-top:18px">${esc(t('honest'))}</p></div>`); sheet.show({ id: 'help', title: t('help'), body, cls: 'tall' }); }
async function settings() {
  const body = el('<div></div>'), box = (...n) => { const b = el('<div class="box"></div>'); b.append(...n); return b; }, pc = v => Math.round(v * 100) + '%', tr = truth();
  body.append(box(slider({ label: t('setTurn'), min: 0.4, max: 2.5, step: 0.05, value: prefs.turn, format: pc, onInput: v => { prefs.turn = v; }, onDone: v => prefs.set('turn', v) }), slider({ label: t('setKnife'), min: 0.3, max: 3, step: 0.05, value: store.settings.sensitivity, format: pc, onInput: () => {}, onDone: v => store.set('sensitivity', v) })), box(row({ ic: 'size', title: t('trueCheck'), sub: t(tr.how), onClick: card })), box(toggle(t('impHide'), t('impHideSub'), store.settings.removeDetails, v => store.set('removeDetails', v)), toggle(t('setTips'), '', store.settings.tips, v => { store.set('tips', v); if (v) prefs.set('did', 0); tip(); }), ...(!roomy.matches ? [] : [toggle(t('setExplain'), '', prefs.explain, v => { prefs.set('explain', v); for (const x of S.tags.values()) x.el.remove(); S.tags.clear(); S.want = []; S.need = true; wake(200); })])));
  if (prefs.hidden.length) body.append(box(row({ title: t('samplesBack'), go: false, onClick: () => { library.bringBack(); settings(); } }))); const room = await shelf.room(), own = library.own; body.append(el(`<p class="quiet">${esc(t('keptScans'))}: ${own.length}${own.length ? `, ${esc(bytes(own.reduce((a, s) => a + (s.bytes || 0), 0)))}` : ''}${room && !shelf.blocked && room.left < 200e6 ? ` · ${esc(t('full'))}` : ''}</p>`), el(`<p class="quiet">${esc(t('honest'))}</p>`));
  sheet.show({ id: 'settings', title: t('cutSet'), body, cls: 'tall' });
}
function card() { // a real card is 85.6 x 54 mm: stretch the outline until it matches, and the size of a centimetre is known
  const most = Math.min(innerWidth - 32, beside.matches ? 320 : 420), least = 25 * CARD.h, start = clamp(truth().value * CARD.h, least, most), body = el(`<div><p>${esc(t('cardText'))}</p><div class="bank"></div></div>`), b = body.querySelector('.bank'), size = v => { b.style.width = v + 'px'; }; size(start); body.dataset.w = start; // upright: the lower end of the card on the outline, the rest lies over the picture
  const s = slider({ label: t('cardWide'), min: Math.round(least), max: Math.round(most), step: 0.5, value: Math.round(start * 2) / 2, format: v => number(v, 1) + ' px', onInput: v => { size(v); body.dataset.w = v; } }), ok = el(`<button class="wide-btn go">${esc(t('cardSave'))}</button>`), auto = el(`<button class="wide-btn">${esc(t('cardBack'))}</button>`);
  const put = v => { prefs.set('pxPerCm', v); if (S.cutter) { S.cutter.scale.device = truth().value; label(); wake(300); } toast.show(t('cardOk'), { ms: 2400 }); settings(); }; ok.addEventListener('click', () => put(fromCard(s.get()))); auto.addEventListener('click', () => put(0)); auto.disabled = !prefs.pxPerCm; body.append(s, ok, auto); sheet.show({ id: 'card', title: t('trueSize'), left: { back: true, text: t('back'), do: settings }, body, cls: 'tall' });
}
function relabel() { S.tags.forEach(x => x.el.remove()); S.tags.clear(); S.want = []; S.need = true; if (S.scan) { const i = S.sel; view.was = null; view.ms = null; view.build(); if (i) view.card(i); layout(); wake(200); } library.draw(); }

// ---------- in your room: loaded only when it is wanted ----------
let entering = false;
async function enterRoom() {
  if (entering || S.room) return; if (move.going) { move.after(enterRoom); return; } entering = true; closeCard(); if (S.cutter.measure.active) stopMeasure(); sheet.close(true); S.cutter.reset(); S.solid = false; const s = S.scan, slow = setTimeout(() => toast.show(t('working'), { ms: 60000 }), 250);
  try { const { openRoom } = await import('./section-room.js'); if (S.scan === s) openRoom({ S, ui, view, t, number, look, app, tone, dress: async (vol, signal) => { const of = bodyOf(S.scan); if (isReal()) await vol.use('real', { scan: S.scan, id: of, entry: (await modelList())[of], camera: S.camera, signal, ready: painted }); else vol.set(S.scan); }, freshCanvas, closeDesk() { keep(); closeDesk(); }, overlay, knife, setLook, stopLoop() { S.away = true; cancelAnimationFrame(frameId); frameId = 0; }, layout, label, back: leaveRoom }); }
  catch (e) { console.warn('room', e); clearTimeout(slow); if (S.scan === s) toast.show(t('rEngine'), { bad: true }); return; } finally { entering = false; clearTimeout(slow); if (toast.text === t('working')) toast.hide(); }
}
function dropRoom() { if (!S.away) return; const r = S.room; S.away = false; S.room = null; if (r) r.stop(); else S.vol?.dispose(); /* it was still starting: section-room.js stops the rest */ S.vol = S.camera = S.renderer = null; document.body.classList.remove('in-room'); view.placing = false; }
function leaveRoom(silent) { move.stop(); dropRoom(); S.tags.forEach(x => x.el.remove()); S.tags.clear(); S.want = []; if (!S.scan || silent) return; sheet.close(true); const s = S.scan; view.ms = view.was = null; const cut = S.cutter; cut.update({ view: new THREE.Matrix4() }); cut.reset(); cut.on = !isReal(); S.through = cut.through(); S.sel = 0; if (!S.renderer) { openDesk(); hang(); if (!isReal()) S.vol.set(s); } setLook({}); view.build(); layout(); fit(); wake(400); if (!S.swap) takeDown(); }

// ---------- the settings every page shares: one sheet (js/shell.js), opened by the gear in the list and by More in an open body ----------
if (shared.quality !== null && shared.quality !== store.settings.quality) store.set('quality', shared.quality);
const cutting = () => ({ label: t('cutSet'), open: settings });
page({
  names: { first: prefs.names, set: setNames },
  quality: { first: store.settings.quality, set(v) { if (store.settings.quality === v && S.vol?.state?.quality === v) return; store.set('quality', v); setLook({ quality: v }); } },
  lang: { set(code) { prefs.set('lang', shared.lang); pickLang(code); document.documentElement.lang = lang(); page({ more: cutting() }); sheet.close(); relabel(); document.title = S.scan ? `${S.scan.title} · ${pageName()}` : `${pageName()} · Anatomy`; } },
  more: cutting(),
});

window.__app = { S, move, look, isReal, setLook, store, prefs, shelf, library, sheet, get idle() { return idle && !frameId; }, get builtin() { return builtin; }, wake, layout, liveShot, onScreen, info };
loadList(); await shelf.list().catch(() => {}); if (!S.scan && !view.waiting?.isConnected) route();
