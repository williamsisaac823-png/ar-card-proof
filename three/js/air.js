// Air slice: the selfie camera, a glowing skull on your head, and your hands. Pull it off, hold it, cut it open. Everything also works with a finger.
// Everything runs on the phone; no picture is sent or saved. Which hand does what: air-hands.js. Where things are: air-space.js. Name tags: air-tags.js. Lines: air-draw.js.
import * as THREE from 'three';
import * as fit from './fit.js';
import * as G from './air-space.js';
import { toPage as handsToPage } from './handmap.js';
import { createAirHands } from './air-hands.js';
import { patches, choose, layout, around } from './air-tags.js';
import { createLines, createHandMask } from './air-draw.js';
import { createHints } from './air-hints.js';
import { ICON, HOW } from './air-art.js';
import { icon, upLink, gearButton, page, settings } from './shell.js';
import { loadScan, createVolume } from './volume.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14', MODEL = n => `https://storage.googleapis.com/mediapipe-models/${n}/${n}/float16/1/${n}.task`;
const $ = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }, esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), ease = k => k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
const el = id => document.getElementById(id), film = el('film'), canvas = el('view'), tags = el('tags'), ui = el('ui'), filmX = film.getContext('2d', { alpha: false }), q = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)');
const keep = { get(k, d) { try { return JSON.parse(localStorage.getItem('air.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('air.' + k, JSON.stringify(v)); } catch {} } };

const STYLES = [['glow', 'Glow', ['#dfe8ff', '#ffffff', '#e7b765']], ['map', 'Colour map', ['#f2a33a', '#d9534f', '#4fb7a5']], ['grey', 'Grey scan', ['#3c4046', '#8f959c', '#e8eaec']], ['tissue', 'Real tissue', ['#9c3b32', '#e9a08a', '#ecdcae']]];
// where: 'head' | 'off' | 'back' (flying back). slice: how far the front cut has gone on the head, 0 to 1, or null. knife: { n, d } in body space, plus how it is led. box: how far each wall is in.
const S = { where: 'head', slice: null, frame: null, knife: null, knifeOn: false, box: null, style: 0, names: true, how: false, camera: true };
const stats = { state: 'start', fps: 0, faceMs: 0, handMs: 0, drawMs: 0, scale: 0.75, frames: 0, trouble: null };
let gl, vol, scan, B, marks, camera3, view = G.view(innerWidth, innerHeight, 800), scale = 1, face, hand, video, stream, running = false, head = null, faceRaw = null, lost = 99, lookedAt = 0, skull = null, fly = null, hold = null, fade = null, closing = [], lit = null, hot = null, handsNow = [], ellGrow = 0, ellHand = null, seen = -1, shape = [], open = null, changed = -1e9, shownKey = '', tick = 0, drawn = 0, awake = 0, test = {};
const air = createAirHands(), hints = createHints(keep.get('done', [])), lines = createLines(el('lines')), mask = createHandMask(el('front'));

// ---------- the page
// The top bar every page has: back (one level up), the name, help, settings. It is there from the first moment, above the start screen.
ui.append($(`<header class="top over">${upLink()}<h1 class="name">Air slice</h1><button class="sq" type="button" data-do="how" aria-label="Help">${icon('help')}</button>${gearButton()}</header>`));
const reads = $('<dl class="reads" aria-label="Readings" hidden></dl>'), side = $(`<div class="side" hidden><button class="sq" data-do="x" aria-label="Put the skull back">${icon('close')}</button>
  <div class="slider" role="slider" tabindex="0" aria-label="How deep the cut goes" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"><div class="rule"><div class="run"></div><div class="knob"></div></div><div class="says"></div></div>
  <button class="sq" data-do="stick" aria-label="Keep the cut in this place" aria-pressed="false">${ICON.follow}</button><button class="sq" data-do="style" aria-label="Change colours"></button></div>`);
const dock = $(`<div class="dock" hidden><div class="stopped" role="alert" hidden><span>The camera stopped.</span><button class="go" data-do="camera">Turn it on again</button></div><div class="about" role="status" hidden></div><div class="hint" role="status" hidden></div><div class="tools"><button data-do="off">${ICON.off}Take it off</button><button data-do="slice" aria-pressed="false">${ICON.slice}Slice</button><button data-do="back">${ICON.back}Put it back</button><button data-do="knife" aria-pressed="false">${ICON.knife}Knife</button><button data-do="box" aria-pressed="false">${ICON.box}Box</button><button data-do="style"><span></span>Colours</button><button data-do="names" aria-pressed="true">${icon('names')}Names</button></div></div>`);
const toast = $('<div class="toast" role="status" hidden></div>'), how = $(`<div class="how" role="dialog" aria-modal="true" aria-labelledby="howto" hidden><div><h2 id="howto">Five things to do</h2><p>One free hand is enough. With the phone stood up you can use two.</p><ul>
  <li>${HOW.frame}<div><b>Frame</b><span>Pinch with both hands and spread them. A slider comes up that slices from front to back.</span></div></li><li>${HOW.pull}<div><b>Pull it off</b><span>Pinch at your jaw with thumb and finger, and pull. A closed fist does nothing. Turn your hand to turn it.</span></div></li>
  <li>${HOW.knife}<div><b>Knife</b><span>Tap Knife, then show one hand, open and flat. Close it to keep the cut. Or hold the skull in one hand and cut with the other.</span></div></li><li>${HOW.ell}<div><b>Glass box</b><span>Make an L for half a second. Then pinch a wall and push it in.</span></div></li>
  <li>${HOW.touch}<div><b>With a finger</b><span>Drag the skull to move it, drag beside it to turn it, two fingers for its size.</span></div></li></ul><button class="go ok">Got it</button></div></div>`);
const start = $(`<section class="start"><h2>A glowing skull on your own head</h2><p class="lead">Pull it off, hold it, and cut it open with your hands or a finger.</p><button class="go" disabled>Loading the skull&hellip;</button><button class="plain">Try it without the camera</button>
  <p class="fine">The camera picture stays on your phone. Nothing is recorded, saved or sent. The skull is a model, not a scan of a person, and not of you. It has one standard size, so on some faces its chin sits a little high. For studying, not for diagnosis. <a href="./#credits">Credits</a></p></section>`);
ui.append(reads, side, dock, toast, how, start); const go = start.querySelector('.go'), plain = start.querySelector('.plain'), hint = dock.querySelector('.hint'), about = dock.querySelector('.about'), stopped = dock.querySelector('.stopped'), slider = side.querySelector('.slider'), rule = slider.querySelector('.rule'), btn = (id, root = dock) => root.querySelector(`[data-do=${id}]`); plain.disabled = true;
let toastT = 0; const say = t => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 1500); }, wake = (ms = 900) => { awake = Math.max(awake, performance.now() + ms); }, did = id => { if (hints.did(id)) keep.set('done', hints.done); };
// What every page shares, kept in the one Settings sheet: names on or off, and how fine the skull is drawn. The Names button below is the quick switch for the same thing.
const use = page({ names: { first: true, set(on) { if (S.names === on) return; S.names = on; tell1(null); paint(); } }, quality: { first: 1, set(k) { vol?.look({ quality: k }); wake(); } } }); S.names = use.names(); film.hidden = true; // no camera picture yet

const sliding = () => S.where === 'head' ? S.slice !== null : S.where === 'off' && !!S.knife;
function paint() {
  const key = S.where + (S.slice !== null) + !!S.knife + !!S.box; if (key !== shownKey) { shownKey = key; changed = performance.now(); } // other buttons are in reach now: see the click below
  const off = S.where === 'off', on = S.where === 'head'; btn('off').hidden = !on; btn('slice').hidden = !on; btn('back').hidden = on; btn('knife').hidden = on; btn('box').hidden = on;
  btn('slice').setAttribute('aria-pressed', S.slice !== null); btn('knife').setAttribute('aria-pressed', S.knifeOn || !!S.knife); btn('box').setAttribute('aria-pressed', !!S.box); btn('names').setAttribute('aria-pressed', S.names); for (const id of ['back', 'knife', 'box']) btn(id).disabled = !off;
  const X = btn('x', side); const noX = on && S.slice === null; X.disabled = noX; X.style.visibility = noX ? 'hidden' : ''; /* it keeps its place, so nothing slides under the finger */ X.setAttribute('aria-label', on ? 'Close the slice' : 'Put the skull back on the head'); slider.hidden = !sliding(); const st = btn('stick', side); st.hidden = !(off && S.knife && S.knife.by !== 'hand'); const stuck = S.knife?.by === 'still'; st.setAttribute('aria-pressed', stuck); if (st.stuck !== stuck) { st.stuck = stuck; st.innerHTML = stuck ? ICON.stuck : ICON.follow; } st.setAttribute('aria-label', stuck ? 'Let the skull turn under the knife again' : 'Keep the cut where it is while you turn the skull');
  const sw = `<span class="sw">${STYLES[S.style][2].map(c => `<i style="--c:${c}"></i>`).join('')}</span>`; btn('style', side).innerHTML = sw; btn('style').firstElementChild.outerHTML = sw; wake();
}
const slideValue = () => S.where === 'head' ? S.slice ?? 0 : S.knife ? knifeShare() : 0;
function showSlider() { if (slider.hidden) return; const v = clamp(slideValue(), 0, 1), cm = S.where === 'head' ? v * (B.max.z - B.min.z) : v * range(S.knife.n); rule.querySelector('.run').style.height = rule.querySelector('.knob').style.top = (v * 100).toFixed(1) + '%'; const t = v < 0.004 ? 'whole' : cm.toFixed(1) + ' cm'; const s = slider.querySelector('.says'); if (s.textContent !== t) { s.textContent = t; slider.setAttribute('aria-valuenow', Math.round(v * 100)); slider.setAttribute('aria-valuetext', t === 'whole' ? 'whole, no cut' : t); } }
function slideTo(v) { v = clamp(v, 0, 1); if (S.where === 'head' && S.slice !== null) { S.slice = v; if (v > 0.15) did('slider'); } else if (S.knife) { const [lo, hi] = G.span(B, S.knife.n); if (S.knife.by === 'hand') return; S.knife.ease = null; S.knife.share = v; S.knife.d = hi - v * (hi - lo); } wake(); }
const range = n => { const [lo, hi] = G.span(B, n); return hi - lo; }, knifeShare = () => { const [lo, hi] = G.span(B, S.knife.n); return (hi - S.knife.d) / (hi - lo); };

// ---------- what can be done, by hand or by finger alike
const shut = c => { if (c && closing.length < 3) { const end = G.span(B, c.n)[1] + 0.1; if (c.d < end) closing.push({ n: c.n.clone(), from: c.d, d: c.d, end, t: performance.now() }); } }; // a cut that ends slides shut
const headPose = () => head || fallback(), fallback = () => ({ p: new THREE.Vector3(0, 2, -Math.max(52, view.F * 11.5 / (0.42 * (floor() - 60)))), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0.42, 0)), s: 1 });
const floor = () => dock.hidden ? view.H - 80 : dock.getBoundingClientRect().top; // where the buttons begin: the skull is put down above them
function openSlice(frame) { if (S.where !== 'head') return; S.slice ??= 0; S.frame = frame ? { ...frame, k: 1 } : S.frame; did('frame'); paint(); }
function closeSlice() { if (S.slice) shut(frontCut()); S.slice = null; S.frame = null; paint(); }
const frontCut = () => ({ n: new THREE.Vector3(0, 0, 1), d: B.max.z - (S.slice || 0) * (B.max.z - B.min.z) });
function takeOff(byHand) {
  if (S.where !== 'head') return; const from = G.copy(headPose()); if (S.slice) shut(frontCut()); S.slice = null; S.frame = null; S.where = 'off'; skull = from; did('off');
  if (!byHand) { const at = G.toPage(view, from.p), roof = view.H < 500 ? 56 : 120, r = Math.min(view.W * 0.29, (floor() - roof) * 0.42), low = clamp(clamp(at.y + view.H * 0.27, view.H * 0.4, view.H * 0.6), roof + r, Math.max(roof + r, floor() - r)), to = G.fromPage(view, view.W * 0.47, low, from.p.z); glide(from, { p: to, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, -0.5, 0)), s: clamp(r * -from.p.z / view.F / 11.5, 0.36, 1.15) }, 700); } paint();
}
const glide = (from, to, ms, end) => { fly = { from: G.copy(from), to, t: performance.now(), ms: calm.matches ? 1 : ms, end }; wake(ms + 300); };
function putBack() {
  if (S.where !== 'off') return; if (S.knife) shut(S.knife); if (S.box) G.wallCuts(B, S.box).forEach(shut); S.knife = null; S.knifeOn = false; S.box = null; hold = null; S.where = 'back'; did('back'); paint(); glide(skull, null, 800, () => { S.where = 'head'; skull = null; paint(); });
}
function knife(on = !(S.knifeOn || S.knife)) { if (S.where !== 'off') return; if (!on) { if (S.knife) shut(S.knife); S.knife = null; S.knifeOn = false; } else { if (S.box) box(false); S.knifeOn = true; S.knife = { by: 'view', share: 0.42, n: new THREE.Vector3(0, 0, 1), d: 0, sign: 0 }; aimKnife(); did('knife'); } paint(); }
function aimKnife() { const k = S.knife; if (k?.by !== 'view') return; const n = skull.p.clone().negate().normalize(); n.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.12)); k.n = n.applyQuaternion(skull.q.clone().invert()); const [lo, hi] = G.span(B, k.n); k.d = hi - k.share * (hi - lo); }
function box(on = !S.box, byHand = false) {
  if (S.where !== 'off') return; if (!on) { if (S.box) G.wallCuts(B, S.box).forEach(shut); S.box = null; lit = null; }
  else { if (S.knife) shut(S.knife); S.knife = null; S.knifeOn = false; S.box = { front: 0, side: 0, top: 0, side_: G.sideFor(skull), t: performance.now() }; did('box'); if (!byHand && !hold) { const to = G.copy(fly?.to || skull); to.q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.34, -0.62, 0, 'XYZ')); to.s = Math.min(to.s, Math.min(view.W * 0.235, (floor() - 56) * 0.36) * -to.p.z / view.F / 11.5); S.box.side_ = G.sideFor(to); glide(skull, to, 550); } } paint();
}
function style(i = (S.style + 1) % STYLES.length) { const from = STYLES[S.style][0]; S.style = i; fade = { from, t: performance.now() }; say(STYLES[i][1]); paint(); wake(1200); }
function openHow(on) { S.how = on; how.hidden = !on; if (on) how.querySelector('.ok').focus({ preventScroll: true }); else keep.set('seen', 1); dropHands(); wake(); }
function dropHands() { air.reset(); hold = null; hot = null; lit = null; S.live = null; if (S.knife?.by === 'hand') { S.knife.by = 'still'; S.knife.kept = true; S.knife.share = knifeShare(); paint(); } } // nobody is watching the hands now: what they held stays where it is
const DO = { how: () => openHow(true), x: () => S.where === 'head' ? closeSlice() : putBack(), off: () => takeOff(), back: putBack, slice: () => S.slice === null ? openSlice(autoFrame()) : closeSlice(), knife: () => knife(), box: () => box(), style: () => style(), names: () => { S.names = !S.names; settings.set('names', S.names); tell1(null); paint(); }, camera: () => reopen(true), shut: () => tell1(null), stick: () => { const k = S.knife; if (!k || k.by === 'hand') return; k.by = k.by === 'still' ? 'view' : 'still'; if (k.by === 'view') k.share = clamp(knifeShare(), 0, 1); paint(); } };
const autoFrame = () => { const P = headPose(), c = G.toPage(view, P.p), r = 13 * view.F / -P.p.z; return { a: { x: Math.max(14, c.x - r), y: Math.max(14, c.y - r) }, b: { x: Math.min(view.W - 74, c.x + r), y: Math.min(view.H - 150, c.y + r * 1.15) } }; };
ui.addEventListener('click', e => { const b = e.target.closest('button'); if (b?.dataset.do && performance.now() - changed < 400 && b.closest('.dock, .side')) return; if (b?.dataset.do) DO[b.dataset.do]?.(); if (b?.classList.contains('ok')) openHow(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && S.how) openHow(false); });

// ---------- a finger on the slider and on the skull
slider.addEventListener('pointerdown', e => { e.preventDefault(); slider.setPointerCapture?.(e.pointerId); const r = rule.getBoundingClientRect(), v = slideValue(), at = (e.clientY - r.top) / r.height; slider.drag = { y: e.clientY, v: Math.abs(at - v) * r.height < 30 ? v : at, h: r.height }; slideTo(slider.drag.v); slider.classList.add('hot'); });
slider.addEventListener('pointermove', e => { const d = slider.drag; if (d) slideTo(d.v + (e.clientY - d.y) / d.h); }); for (const n of ['pointerup', 'pointercancel']) slider.addEventListener(n, () => { slider.drag = null; slider.classList.remove('hot'); });
slider.addEventListener('keydown', e => { const d = { ArrowDown: 0.02, ArrowRight: 0.02, ArrowUp: -0.02, ArrowLeft: -0.02, PageDown: 0.1, PageUp: -0.1 }[e.key]; if (d) { e.preventDefault(); slideTo(slideValue() + d); } if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); slideTo(e.key === 'Home' ? 0 : 1); } });
const near = (x, y, P = skull) => { if (!P) return 9; const c = G.toPage(view, G.out(P, B.min.clone().add(B.max).multiplyScalar(0.5))), r = (B.max.y - B.min.y) / 2 * P.s * view.F / -P.p.z; return Math.hypot((x - c.x) / 0.86, y - c.y) / r; };
const fingers = new Map(); let touch = null; const spot = () => [...fingers.values()];
function grip() { // starts again from here every time a finger lands or leaves
  const f = spot(); if (!f.length || S.where !== 'off' || !skull) { touch = f.length && S.where === 'head' ? touch : null; return; } const now = G.copy(fly?.to || skull), [a, b] = f; if (f.length > 1 && fly) { fly = null; skull = G.copy(now); }
  if (f.length > 1) { touch = { kind: 'two', base: G.copy(skull), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x) }; return; }
  const w = S.box && G.wallUnder(view, skull, B, S.box, a.x, a.y, 30); touch = w && !inside(w, a.x, a.y) ? { kind: 'wall', id: w, push: S.box[w], x: a.x, y: a.y } : { kind: near(a.x, a.y) < 1.05 ? 'move' : 'turn', base: now, x: a.x, y: a.y }; lit = touch.kind === 'wall' ? w : null;
}
const inside = (id, x, y) => { const h = G.handle(G.corners(B, id, S.box.side_, S.box[id]).map(c => G.toPage(view, G.out(skull, c)))), Q = G.corners(B, id, S.box.side_, S.box[id]).map(c => G.toPage(view, G.out(skull, c))), edge = Math.min(...Q.map((p, i) => { const n = Q[(i + 1) % 4], dx = n.x - p.x, dy = n.y - p.y, t = clamp(((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - p.x - dx * t, y - p.y - dy * t); })); return Math.hypot(x - h.x, y - h.y) > 30 && edge > 14; };
const press = e => { if (!running) return; try { canvas.setPointerCapture(e.pointerId); } catch {} fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (S.where === 'head' && fingers.size === 1 && near(e.clientX, e.clientY, headPose()) < 1.05 && (head || !S.camera)) touch = { kind: 'pull', x: e.clientX, y: e.clientY }; else grip(); wake(); }; canvas.addEventListener('pointerdown', press);
canvas.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId); if (!f) return; f.x = e.clientX; f.y = e.clientY; wake(); if (!touch) return; const dx = f.x - touch.x, dy = f.y - touch.y;
  if (touch.kind === 'pull') { if (Math.hypot(dx, dy) > 26) { takeOff(true); grip(); } return; } if (S.where !== 'off' || hold) return; if (fly) { if (Math.hypot(dx, dy) < 8) return; fly = null; } const one = new THREE.Quaternion(); // a short touch does not stop a skull on its way
  if (touch.kind === 'move') { skull = G.held(view, touch.base, { dx, dy, scale: 1, rotation: one }); }
  if (touch.kind === 'turn') { skull = G.held(view, touch.base, { dx: 0, dy: 0, scale: 1, rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(dy * 0.0095, dx * 0.0095, 0)) }); if (Math.hypot(dx, dy) > 60) did('turn'); }
  if (touch.kind === 'wall' && S.box) { S.box[touch.id] = G.wallDrag(view, skull, B, touch.id, S.box.side_, touch.push, dx, dy); if (S.box[touch.id] > 1.5) did('wall'); }
  if (touch.kind === 'two' && fingers.size > 1) { const [a, b] = spot(), r = Math.atan2(b.y - a.y, b.x - a.x) - touch.a; skull = G.held(view, touch.base, { dx: (a.x + b.x) / 2 - touch.x, dy: (a.y + b.y) / 2 - touch.y, scale: Math.hypot(a.x - b.x, a.y - b.y) / touch.d, rotation: one.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -r) }); }
});
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, e => { fingers.delete(e.pointerId); lit = null; touch = null; if (S.where === 'off') grip(); wake(); }); canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); running = false; vol = null; start.hidden = false; dock.hidden = side.hidden = reads.hidden = how.hidden = true; plain.disabled = true; stream?.getTracks().forEach(t => t.stop()); trouble({ message: 'graphics lost' }); start.querySelector('.err').textContent = 'The phone stopped the drawing, usually because it is short of memory. Close other tabs, then try again.'; });
canvas.addEventListener('wheel', e => { if (S.where === 'off' && skull) { e.preventDefault(); skull = { ...skull, s: clamp(skull.s * Math.exp(-e.deltaY * 0.001), ...G.SIZE) }; wake(); } }, { passive: false });

// ---------- camera and trackers
async function openCamera() { stream?.getTracks().forEach(t => t.stop()); const mine = stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); if (!video) { video = document.createElement('video'); video.muted = true; video.playsInline = true; video.setAttribute('playsinline', ''); } video.srcObject = stream; await video.play(); watch(mine.getVideoTracks()[0]); count(); }
// The phone may take the camera away: a call, another app, a long time in the background. Then it is turned on again, or a bar says so. The skull and its cuts stay.
let away = 0, opening = null; const dead = () => !stream || stream.getVideoTracks().every(t => t.readyState === 'ended');
function watch(t) { if (!t) return; const mine = stream; t.addEventListener('ended', () => { if (stream === mine) reopen(); }); t.addEventListener('mute', () => { clearTimeout(away); away = setTimeout(() => { if (stream === mine && t.muted && !document.hidden && running) out(true); }, 2000); }); t.addEventListener('unmute', () => { clearTimeout(away); if (stream === mine) out(false); }); }
function out(on) { stopped.hidden = !on; if (on) { head = faceRaw = null; lost = 99; handsNow = []; dropHands(); } else { lookedAt = performance.now(); shownLast = lookedAt; } wake(); }
function reopen(asked = false) { if (!S.camera || !running || opening || (document.hidden && !asked)) return; opening = openCamera().then(() => out(false), e => { stats.cameraTrouble = String(e?.name || e); out(true); }).finally(() => { opening = null; }); }
// Counts real camera pictures. A live camera's clock (currentTime) runs on between pictures, so on some browsers it says "new" at every refresh of the screen.
let fed = 0, fedAt = -1e9, fedGap = 0, fedNo = 0, camRun = 0; function count() { if (!video.requestVideoFrameCallback) return; const run = ++camRun, f = (now, m) => { if (run !== camRun) return; const n = m?.presentedFrames || 0, k = Math.max(1, n - fedNo), gap = (now - fedAt) / k; if (gap > 0 && gap < 250) fedGap += (gap - fedGap) * (fedGap ? 0.06 : 1); fedNo = n; fedAt = now; fed++; stats.pictures = fed; video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
let vision, files; async function tracker(kind) { vision ||= import(LIB + '/vision_bundle.mjs'); const M = await vision; files ||= M.FilesetResolver.forVisionTasks(LIB + '/wasm'); const f = await files, make = d => kind === 'face' ? M.FaceLandmarker.createFromOptions(f, { baseOptions: { modelAssetPath: MODEL('face_landmarker'), delegate: d }, runningMode: 'VIDEO', numFaces: 1 }) : M.HandLandmarker.createFromOptions(f, { baseOptions: { modelAssetPath: MODEL('hand_landmarker'), delegate: d }, runningMode: 'VIDEO', numHands: 2 }); try { return await make(q.get('delegate') === 'cpu' ? 'CPU' : 'GPU'); } catch { return make('CPU'); } }
function trouble(e) { const n = e?.name, t = n === 'NotAllowedError' ? 'The camera is blocked. On iPhone: tap the icon left of the web address, choose Website Settings, set Camera to Allow, then reload this page. Or try it without the camera.' : n === 'NotFoundError' ? 'This device has no camera the page can use. You can try it without one.' : n === 'NotReadableError' ? 'Another app is using the camera. Close it, then try again.' : 'Something did not load. Check your internet connection and try again.'; start.querySelector('.err')?.remove(); go.before($(`<p class="err" role="alert">${t}</p>`)); go.disabled = false; go.textContent = 'Try again'; stats.trouble = String(e?.message || e); }
let raf = 0; function begin() { cancelAnimationFrame(raf); start.hidden = true; dock.hidden = side.hidden = reads.hidden = false; running = true; stats.state = 'run'; lookedAt = performance.now(); paint(); if (!keep.get('seen', 0)) openHow(true); wake(1500); navigator.wakeLock?.request('screen').catch(() => {}); raf = requestAnimationFrame(loop); }
go.addEventListener('click', async () => {
  if (!vol) return location.reload(); go.disabled = plain.disabled = true; go.textContent = 'Starting the camera\u2026'; start.querySelector('.err')?.remove();
  try { await openCamera(); go.textContent = 'Loading the face tracker\u2026'; face ||= await tracker('face'); S.camera = true; film.hidden = false; film.classList.add('mirror'); canvas.classList.add('mirror'); begin(); tracker('hand').then(h => { hand = h; }, e => { stats.handTrouble = String(e); }); } catch (e) { stream?.getTracks().forEach(t => t.stop()); trouble(e); plain.disabled = false; }
});
plain.addEventListener('click', () => { S.camera = false; film.hidden = true; begin(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && running) { if (S.camera && dead()) reopen(); else video?.play().catch(() => {}); shownLast = performance.now(); wake(); navigator.wakeLock?.request('screen').catch(() => {}); } });
let stampLast = 0; const stamp = now => (stampLast = Math.max(stampLast + 1, Math.round(now)));
let faceAt = 0; function faceStep(now, w, h, f) {
  stats.looks = (stats.looks || 0) + 1;  let P = test.face; if (P === undefined) { const t0 = performance.now(), lm = face.detectForVideo(film, stamp(now)).faceLandmarks[0]; stats.faceMs += (performance.now() - t0 - stats.faceMs) * 0.1; P = lm && fit.solvePose(lm, marks, w, h, f, faceRaw); if (P && P.err > 2.6) P = null; stats.err = P?.err; }
  if (!P) { if (++lost > 7) { head = faceRaw = null; } return; } if (lost > 7) lookedAt = now; lost = 0; faceRaw = { R: P.R, t: P.t }; const to = G.poseFrom(P), dt = clamp((now - faceAt) / 1000, 0.01, 0.2); faceAt = now;
  if (!head) { head = to; return; } // steady when still, quick when moving, whatever the speed of the phone
  const m = Math.hypot(to.p.x - head.p.x, to.p.y - head.p.y, (to.p.z - head.p.z) * 0.4), r = to.q.angleTo(head.q), tau = clamp(0.11 - m * 0.06 - r * 0.6, 0.012, 0.11); head = G.mix(head, to, 1 - Math.exp(-dt / tau));
}
function handStep(now, w, h) { stats.looks = (stats.looks || 0) + 1; let list = test.hands; if (list === undefined) { if (!hand) return; const t0 = performance.now(), r = hand.detectForVideo(film, stamp(now)); stats.handMs += (performance.now() - t0 - stats.handMs) * 0.1; list = handsToPage(r, { W: view.W, H: view.H, vw: w, vh: h, mirrored: true }); list.forEach((x, i) => { x.side = (r.handednesses?.[i] || r.handedness?.[i])?.[0]?.categoryName; }); } actHands(list, now); }

// ---------- what the hands touch, and what comes of it
// A pinch can press the page's own buttons. Never the way out or Settings: the back button is a link, and the top bar's shared buttons carry data-shell.
const buttonsNow = () => [...ui.querySelectorAll(S.how ? '.how .ok' : '.dock button, .side button, .top button:not([data-shell])')].filter(b => !b.disabled && b.offsetParent !== null);
const gapTo = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
const JAW = [[-7.2, 1, 3], [-7, -4, 3], [-5.4, -9, 4], [0, -11.8, 8], [5.4, -9, 4], [7, -4, 3], [7.2, 1, 3]];
function target(x, y) {
  if (document.documentElement.classList.contains('set-open')) return null; // the Settings sheet is open: the hands rest
  let best = null; for (const b of buttonsNow()) { const d = gapTo(b.getBoundingClientRect(), x, y); if (d < 14 && (!best || d < best.d)) best = { kind: 'button', id: b, d }; } if (S.how) return best; if (!slider.hidden && !best && gapTo(slider.getBoundingClientRect(), x, y) < 20) return { kind: 'slider', id: 'slider' }; if (best) return best;
  if (S.where === 'off' && skull) { if (S.box) { const w = G.wallUnder(view, skull, B, S.box, x, y, 46); if (w && (hold || !inside(w, x, y))) return { kind: 'wall', id: w }; } if (!hold && near(x, y) < 1.12) return { kind: 'skull', id: 'skull' }; }
  if (S.where === 'head' && head) { const k = view.F / -head.p.z, P = JAW.map(p => G.toPage(view, G.out(head, { x: p[0], y: p[1], z: p[2] }))); let d = 1e9; for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], dx = b.x - a.x, dy = b.y - a.y, t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); d = Math.min(d, Math.hypot(x - a.x - dx * t, y - a.y - dy * t)); } if (d < 3.7 * k) return { kind: 'jaw', id: 'jaw' }; }
  return null;
}
function actHands(list, now) {
  const o = air.update(list, now, { target, off: S.where === 'off', box: !!S.box, knife: S.knifeOn && S.where === 'off', kept: S.knife?.by === 'still' }); handsNow = o.hands; ellGrow = o.ellGrow; ellHand = o.ell ? null : o.hands.find(h => ellGrow && o.ellAt && Math.hypot(h.screen[2].x - o.ellAt.x, h.screen[2].y - o.ellAt.y) < 2); stats.hands = list?.length || 0;
  for (const p of o.press) p.id?.click(); if (S.how) return;
  for (const s of o.started) { if (s.kind === 'skull') { fly = null; hold = { hand: s.hand, base: G.copy(skull), to: null }; } if (s.kind === 'slider') slider.from = slideValue(); if (s.kind === 'wall') hot = { id: s.id, push: S.box?.[s.id] || 0 }; }
  if (o.off && o.holds.jaw) { const base = G.copy(headPose()); takeOff(true); hold = { hand: o.holds.jaw.hand, base, to: null }; } const h = o.holds.skull || (o.holds.jaw?.pulled && o.holds.jaw);
  if (h && hold && S.where === 'off' && h.present) hold.to = G.held(view, hold.base, h.delta); for (const e of o.ended) { const last = e.shut || e.delta; if ((e.kind === 'skull' || e.kind === 'jaw') && hold?.hand === e.hand) { if (S.where === 'off' && e.kind === 'jaw' && e.lost && e.held < 700) { hold = null; putBack(); say('Put back'); continue; } if (S.where === 'off' && (e.pulled || e.kind === 'skull')) glide(skull, G.held(view, hold.base, e.delta), 120); hold = null; } if (e.kind === 'wall') { if (hot && S.box) S.box[hot.id] = G.wallDrag(view, skull, B, hot.id, S.box.side_, hot.push, last.dx, last.dy); hot = null; lit = null; } if (e.kind === 'slider') { slideTo(slider.from + last.dy / rule.offsetHeight); slider.classList.remove('hot'); } } // where it was just before the fingers opened
  if (o.holds.slider) { slider.classList.add('hot'); slideTo(slider.from + o.holds.slider.delta.dy / rule.offsetHeight); }
  if (o.holds.wall && S.box && hot) { const w = o.holds.wall; lit = hot.id; S.box[hot.id] = G.wallDrag(view, skull, B, hot.id, S.box.side_, hot.push, w.delta.dx, w.delta.dy); if (S.box[hot.id] > 1.5) did('wall'); }
  // the knife hand: its plane in front of the camera. The cut itself is worked out for every picture, because the skull may move under it.
  if (o.knife && S.where === 'off' && !S.box && o.knife.n) { const k = o.knife, solo = k.near === null, reach = 13 * skull.s, was = S.knife; if (was?.by !== 'hand' || !!was.solo !== solo || o.knifeStart) { S.knife = { by: 'hand', n: new THREE.Vector3(0, 0, 1), d: 0, sign: was?.by === 'hand' ? was.sign : 0, log: [], solo: solo ? { x: k.x, y: k.y, l: Math.log(k.k), at: G.soloStart(skull, B, was), t: now } : null }; paint(); }
    if (solo && !k.calm && now - S.knife.solo.t < 900) Object.assign(S.knife.solo, { x: k.x, y: k.y, l: Math.log(k.k) }); // while the hand is still coming up it only turns the cut; moving it counts from its first rest
    S.knife.calm = k.calm; S.knife.nCam = G.flip(view, k.n).normalize(); S.knife.at = solo ? G.soloAt(view, skull, S.knife.solo, k, reach) : G.fromPage(view, k.x, k.y, G.knifeDepth(skull, k.near, reach)); }
  if (o.knifeEnd && S.knife?.by === 'hand') { const k = S.knife, L = k.log, e = o.knifeBack === null ? null : L.filter(e => e.t <= o.knifeBack).at(-1) || L[0]; k.by = 'still'; k.kept = true; k.share = knifeShare(); if (e) k.ease = { n: k.n.clone(), d: k.d, to: e, t: now }; k.log = []; did('knife'); if (k.solo) did('solo'); paint(); }
  if (o.frame) { S.live = o.frame; if (S.slice === null) S.frame = null; } else S.live = null; if (o.frameDone) openSlice(o.frameDone); if (o.ell) { say(S.box ? 'Box away' : 'Glass box'); box(!S.box, true); }
}

// ---------- every picture
// What each look leaves out. The skin always, and the neck: this is a skull, not a bust. Only real tissue keeps the muscles on.
const BARE = { glow: ['skin', 'fat', 'muscle'], map: ['skin', 'fat', 'muscle'], grey: ['skin', 'fat', 'muscle'], tissue: ['skin', 'fat'] }; let left = {}, neck = [];
function leaveOut() { if (scan.id !== 'head') return; const N = G.neckParts(scan); for (const [s, groups] of Object.entries(BARE)) left[s] = new Set([...N, ...scan.labels.filter(l => (groups.includes(l.group) && l.id !== 'orbital-fat') || (s !== 'tissue' && (l.id === 'outer-ear' || G.HANGS.test(l.id)))).map(l => l.i)]); neck = [G.NECK]; }
const cutsNow = () => { const L = []; if (S.where === 'head' && S.slice) L.push(frontCut()); if (S.where === 'off') { if (S.knife && S.knife.d < G.span(B, S.knife.n)[1]) L.push(S.knife); if (S.box) L.push(...G.wallCuts(B, S.box)); } return [...L, ...closing].slice(0, 4 - neck.length).map(c => ({ n: c.n, d: c.d })); };
let shownLast = 0, slow = 0, quick = 0, roof = 1; // a phone that cannot keep up draws the skull a little softer, not slower
function pace(now) { const late = Math.max(41.5, fedGap * 1.25), good = Math.max(36, fedGap * 1.1), gap = now - shownLast; shownLast = now; if (gap > 600 || gap <= 0) return; stats.gap = (stats.gap || gap) + (gap - (stats.gap || gap)) * 0.06; stats.fps = 1000 / stats.gap; if (now - lookedAt < 5000 || S.camera && !hand && !stats.handTrouble) return; slow = stats.gap > late ? slow + 1 : 0; quick = stats.gap < good ? quick + 1 : 0; if (slow > 24 && stats.scale > 0.34) { roof = Math.max(0.4, stats.scale * 0.97); stats.scale = Math.max(0.34, stats.scale * 0.86); slow = 0; } if (quick > 240 && stats.scale < Math.min(roof, 0.95)) { stats.scale = Math.min(roof, stats.scale * 1.08); quick = 0; } }
function resize(W, H, w, h) { scale = Math.max(W / w, H / h); const F = fit.focal(w, h) * scale; if (view.W !== W || view.H !== H || Math.abs(view.F - F) > 0.01) { view = G.view(W, H, F, S.camera); gl.setSize(W, H, false); camera3.fov = 2 * Math.atan(H / 2 / F) * 180 / Math.PI; camera3.aspect = W / H; camera3.updateProjectionMatrix(); if (S.frame) S.frame = null; } }
function loop(now) {
  raf = requestAnimationFrame(loop); if (!running || document.hidden) return; const W = innerWidth, H = innerHeight, live = S.camera && video.readyState >= 2 && video.videoWidth, none = S.camera && !stopped.hidden, w = live ? video.videoWidth : none ? film.width : 720, h = live ? video.videoHeight : none ? film.height : 1280; if (S.camera && !live && !none) return;
  // between two camera pictures nothing is new, unless something was touched or is still moving
  const counted = live && now - fedAt < 300, fresh = live && !none ? (counted ? fed !== seen : video.currentTime !== seen && now - shownLast > 30) : now - shownLast > 30; if (!fresh && now > awake) return; resize(W, H, w, h); const dt = clamp((now - drawn) / 1000, 0.001, 0.1); drawn = now;
  if (fresh) { pace(now); if (live && !none) { seen = counted ? fed : video.currentTime; if (film.width !== w || film.height !== h) { film.width = w; film.height = h; } filmX.drawImage(video, 0, 0, w, h); } tick++; const f = fit.focal(w, h);
    try { if (none) handsNow = []; else if (S.camera) { const faceTurn = tick % 2 === 0 || test.face !== undefined; if (faceTurn && (S.where !== 'off' || tick % 4 === 0 || !hand)) faceStep(now, w, h, f); if (!faceTurn || test.hands !== undefined || (S.where === 'off' && tick % 4 !== 0 && stats.gap < 40)) handStep(now, w, h); } else if (test.hands !== undefined) handStep(now, w, h); } catch (e) { stats.trouble = String(e?.stack || e); } } // face and hands never on the same picture; once the skull is off, the hands get three pictures out of four
  step(now, dt); const t0 = performance.now(); draw(now, dt); stats.drawMs += (performance.now() - t0 - stats.drawMs) * 0.1; stats.frames++; if (fly || fade || closing.length || S.where === 'back') wake(120);
}
function step(now, dt) {
  if (hold?.to && S.where === 'off') { const k = 1 - Math.exp(-dt / 0.035); skull = G.mix(skull, hold.to, k); wake(200); }
  if (fly) { const k = clamp((now - fly.t) / fly.ms, 0, 1), to = fly.to || headPose(); skull = G.mix(fly.from, to, ease(k)); if (!fly.to) { skull.p.z += Math.sin(Math.PI * k) * 5; skull.p.y += Math.sin(Math.PI * k) * 2.5; } if (k >= 1) { const e = fly.end; fly = null; e?.(); } }
  if (S.knife && S.where === 'off') { if (S.knife.by === 'view') aimKnife(); else if (S.knife.by === 'hand' && S.knife.at) { const k = S.knife; Object.assign(k, G.cutFrom(skull, k.nCam, k.at, k.sign)); k.log.push({ t: now, n: k.n.clone(), d: k.d }); const from = Math.min(k.calm ?? now, now - 600); while (k.log.length > 2 && (k.log[1].t <= from || k.log.length > 600)) k.log.shift(); }
    if (S.knife.ease) { const k = S.knife, z = k.ease, u = calm.matches ? 1 : clamp((now - z.t) / 220, 0, 1); k.n = z.n.clone().lerp(z.to.n, ease(u)).normalize(); k.d = z.d + (z.to.d - z.d) * ease(u); if (u >= 1) { k.n = z.to.n.clone(); k.ease = null; k.share = knifeShare(); } wake(120); } }
  for (const c of closing) { const k = calm.matches ? 1 : clamp((now - c.t) / 380, 0, 1); c.d = c.from + (c.end - c.from) * ease(k); c.over = k >= 1; } closing = closing.filter(c => !c.over);
  if (S.live) S.shown = { ...S.live, live: true }; else S.shown = S.frame && S.where === 'head' ? { ...S.frame, live: false } : null; showSlider();
}
const poseNow = () => S.where === 'head' ? (head || (S.camera ? null : fallback())) : skull;
function draw(now) {
  const P = poseNow(), W = view.W, H = view.H, cuts = cutsNow(); gl.setRenderTarget(null); gl.clear();
  if (P) {
    vol.group.position.copy(P.p); vol.group.quaternion.copy(P.q); vol.group.scale.setScalar(P.s); vol.cuts([...neck, ...cuts]); const L = { ghost: S.where === 'off' && cuts.length ? 1 : 0 }; if (fade) { const k = clamp((now - fade.t) / (calm.matches ? 1 : 550), 0, 1); Object.assign(L, { style: STYLES[S.style][0], hide: left[STYLES[S.style][0]] || null, from: fade.from, mix: k }); if (k >= 1) { L.from = null; fade = null; } } L.pick = open || 0; vol.look(L); vol.scale(stats.scale); vol.render(null, camera3);
  }
  const over = P ? handsNow.filter(h => near(h.px, h.py, P) < 2.1) : []; if (S.camera) mask(film, view, scale, true, over);
  lines.begin(W, H); if (S.shown) lines.frame(S.shown.a, S.shown.b, S.shown.live);
  if (P && S.where === 'off') {
    if (S.knife && (S.knife.by === 'hand' || S.knife.by === 'view' || slider.drag)) { const k = S.knife, n = k.n.clone().applyQuaternion(P.q), c = G.out(P, k.n.clone().multiplyScalar(k.d - k.n.dot(mid)).add(mid)); let half = 13.5 * P.s; if (k.by === 'hand' && !k.solo) { const a = k.at.clone().addScaledVector(n, -k.at.clone().sub(c).dot(n)), far = a.distanceTo(c); half = Math.max(half, far * 0.62 + 6); c.lerp(a, 0.42); } lines.knife(view, c, n, half, k.by === 'hand' ? 1 : 0.62); }
    if (S.box) lines.box(view, P, B, S.box, lit, clamp((now - S.box.t) / 260, 0, 1));
  }
  if (ellHand && ellGrow > 0.15) lines.ell(ellHand.screen, ellGrow); lines.hands(handsNow.filter(h => !(h === ellHand))); name(P, cuts, now);
  for (const b of ui.querySelectorAll('.near')) b.classList.remove('near'); for (const h of handsNow) if (h.pinch > 0.15 && !h.role) { const t = target(h.x, h.y); if (t?.kind === 'button') t.id.classList.add('near'); }
  if (now - told > 250) { told = now; tell(now); }
}

// ---------- names
// On a phone (also on its side) a tag is only the name, and the one that is tapped tells the rest in the bar above the buttons.
const small = () => Math.min(view.W, view.H) < 500;
function tell1(i) { const l = i && scan.labels.find(l => l.i === i); open = l ? i : null; about.hidden = !l; about.replaceChildren(...(l ? $(`<div><p><b>${esc(l.name)}</b> <em lang="la">${esc(l.latin)}</em><br>${esc(l.does)}</p><button class="sq" data-do="shut" aria-label="Close">${icon('close')}</button></div>`).childNodes : [])); for (const [k, n] of notes) if (n.e.tagName === 'BUTTON') n.e.setAttribute('aria-expanded', k === open); wake(); }
tags.addEventListener('pointerdown', e => { const b = e.target.closest('button.note'); if (!b) return; e.preventDefault(); tapped = { id: e.pointerId, i: +b.dataset.i, x: e.clientX, y: e.clientY }; press(e); }); // a drag that starts on a name still turns or moves the skull
canvas.addEventListener('pointerup', e => { const t = tapped; tapped = null; if (t?.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 9) tell1(open === t.i ? null : t.i); });
tags.addEventListener('click', e => { const b = e.target.closest('button.note'); if (b && e.detail === 0) tell1(open === +b.dataset.i ? null : +b.dataset.i); }); // from the keyboard or a screen reader
let tapped = null, compact = null, sized = '';
function phoneNames(P) {
  const W = view.W, sr = side.getBoundingClientRect(), T = []; if (!P) had.clear();
  for (const [i, p] of had) { let n = notes.get(i); if (!n) { const l = scan.labels.find(l => l.i === i), e = $(`<button class="note plain" data-i="${i}" aria-expanded="${i === open}"><b>${esc(l.name)}</b></button>`); tags.append(e); const g = document.createRange(); g.selectNodeContents(e.firstChild); e.style.width = Math.ceil(g.getBoundingClientRect().width) + 19 + 'px'; n = { e, w: e.offsetWidth, h: e.offsetHeight, x: null, y: null, a: 0, at: null }; notes.set(i, n); } const c = G.toPage(view, G.out(P, p)); T.push({ i, x: c.x, y: c.y, w: n.w, h: n.h, at: n.at }); }
  const box = P && G.onPage(view, P, shape), L = P ? around(T, box, { l: 8, r: W - 8, t: Math.max(reads.getBoundingClientRect().bottom, 60) + 6, b: dock.getBoundingClientRect().top - 6, side: { l: sr.left, b: sr.bottom } }) : [], on = new Set(L.map(t => t.i));
  for (const t of L) { const n = notes.get(t.i); t.new = n.x === null || n.at !== t.at; t.gx = t.new ? t.tx : n.x + (t.tx - n.x) * 0.45; t.gy = t.new ? t.ty : n.y + (t.ty - n.y) * 0.45; }
  if (L.some((a, i) => L.some((b, j) => j > i && a.gx < b.gx + b.w + 2 && b.gx < a.gx + a.w + 2 && a.gy < b.gy + b.h + 2 && b.gy < a.gy + a.h + 2))) for (const t of L) { t.gx = t.tx; t.gy = t.ty; } // names glide to their place, but never through each other
  for (const t of L) { const n = notes.get(t.i), jump = t.new; n.x = t.gx; n.y = t.gy; if (Math.hypot(n.x - t.tx, n.y - t.ty) > 0.5) wake(100); n.at = t.at; n.a = Math.min(1, (jump ? 0 : n.a) + 0.2); t.ex += n.x - t.tx; t.ey += n.y - t.ty; t.a = n.a; n.e.classList.add('on'); n.e.style.transform = `translate(${n.x.toFixed(1)}px,${n.y.toFixed(1)}px)`; }
  lines.leads(L); for (const [i, n] of notes) if (!on.has(i)) { n.e.classList.remove('on'); n.x = n.at = null; n.a = 0; if (!had.has(i) && (n.gone = (n.gone || 0) + 1) > 40) { n.e.remove(); notes.delete(i); } } else n.gone = 0; stats.tags = L; stats.skullBox = box;
}
let mid = new THREE.Vector3(), notes = new Map(), tagAt = 0, had = new Map(); const N = 44, grid = new Uint8Array(N * N);
function findParts(P, cuts) { // which parts lie on the cut faces the viewer can see; with no cut, or one that only grazes the skull, which ones the eye meets first
  const found = new Map(), to = P.p.clone().negate(), hidden = left[STYLES[S.style][0]], shown = i => hidden?.has(i) ? 0 : i, gone = (p, c) => neck.some(d => d.n.dot(p) > d.d) || cuts.some(d => d !== c && d.n.dot(p) > d.d), put = (f, p, total, twin = null) => { const o = found.get(f.i); if (!o || f.area > o.area) found.set(f.i, { ...f, p, twin, total }); }; let total = N * N * 0.6;
  const faces = cuts.filter(c => c.n.clone().applyQuaternion(P.q).dot(to) > 0.15 * to.length());
  for (const c of faces) { const n = c.n, u = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize(), w = n.clone().cross(u), size = B.max.y - B.min.y, o = mid.clone().addScaledVector(n, c.d - 0.06 - n.dot(mid)), p = new THREE.Vector3(), at = (x, y) => p.copy(o).addScaledVector(u, (x / (N - 1) - 0.5) * size).addScaledVector(w, (y / (N - 1) - 0.5) * size);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { at(x, y); grid[y * N + x] = gone(p, c) ? 0 : shown(vol.sample(p).label); } const list = patches(grid, N, N);
    for (const f of list) { const was = had.get(f.i); let keepAt = null; if (was) { const s = was.clone().addScaledVector(n, c.d - 0.06 - n.dot(was)); if (vol.sample(s).label === f.i && !gone(s, c)) keepAt = s; } put(f, keepAt || at(f.x, f.y).clone(), total, keepAt || !f.alt ? null : at(f.alt.x, f.alt.y).clone()); } }
  if (choose([...found.values()], scan.labels, new Set(had.keys()), { total }).length < 2) { found.clear(); const m = 24, g = new Uint8Array(m * m), ps = [], c = G.toPage(view, G.out(P, mid)), r = 12 * P.s * view.F / -P.p.z, ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3()); total = m * m * 0.6; for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) { ray.direction.copy(G.fromPage(view, c.x + (x / (m - 1) * 2 - 1) * r, c.y + (y / (m - 1) * 2 - 1) * r, -10)).normalize(); const hit = vol.pick(ray); if (hit?.label) { g[y * m + x] = hit.label; ps[y * m + x] = hit.p; } }
    for (const f of patches(g, m, m)) { const was = had.get(f.i); let p = ps[f.y * m + f.x]; if (was) { const s = G.out(P, was), h = vol.pick(new THREE.Ray(new THREE.Vector3(), s.clone().normalize())); if (h?.label === f.i && h.p.distanceTo(was) < 1.5) p = was; } put(f, p.clone(), total); } }
  const got = choose([...found.values()], scan.labels, new Set(had.keys()), { total, most: !small() && view.W >= 760 ? 5 : cuts.length ? 3 : 4 }), cx = G.toPage(view, G.out(P, mid)).x, sideOf = p => G.toPage(view, G.out(P, p)).x < cx ? -1 : 1; let lean = 0; // of a pair, left and right, take the one on the side with fewer names
  for (const f of got) if (!f.twin) lean += sideOf(f.p); for (const f of got) if (f.twin) { if (lean * sideOf(f.p) > 0 && sideOf(f.twin) !== sideOf(f.p)) f.p = f.twin; lean += sideOf(f.p); } return got;
}
function name(P, cuts, now) {
  const quiet = !S.names || !P || S.where === 'back' || S.how || S.live; if (quiet) { had.clear(); } else if (now - tagAt > (cuts.length ? 160 : 420)) { tagAt = now; const t0 = performance.now(), got = findParts(P, cuts); had = new Map(got.map(f => [f.i, f.p])); stats.tagMs = performance.now() - t0; }
  const size = small() + ' ' + view.W; if (sized !== size) { sized = size; compact = small(); for (const n of notes.values()) n.e.remove(); notes.clear(); tell1(null); } if (compact) return phoneNames(quiet ? null : P);
  const W = view.W, wide = W >= 760, tw = wide ? 176 : 118, sr = side.getBoundingClientRect(), right = (slider.hidden || side.hidden ? W - 10 : sr.left - 6) - tw, T = []; for (const [i, p] of had) { let n = notes.get(i); if (!n) { const l = scan.labels.find(l => l.i === i), e = $(`<div class="note"><b>${esc(l.name)}</b><em lang="la">${esc(l.latin)}</em>${l.does ? `<span>${esc(l.does)}</span>` : ''}</div>`); tags.append(e); n = { e, h: e.offsetHeight, w: (() => { const g = document.createRange(); g.selectNodeContents(e.firstChild); return g.getBoundingClientRect().width; })(), y: null, a: 0 }; notes.set(i, n); } const at = G.toPage(view, G.out(P, p)); T.push({ i, x: at.x, y: at.y, h: n.h, side: n.side, wy: n.y }); }
  const top = Math.max(reads.getBoundingClientRect().bottom, slider.hidden ? sr.bottom : 0) + 8, c = P && G.toPage(view, G.out(P, mid)), half = P ? 9.5 * P.s * view.F / -P.p.z : 0, xl = wide && c ? clamp(c.x - half - tw - 40, 10, W) : 10, xr = wide && c ? clamp(c.x + half + 40, 0, right) : right, L = layout(T, { left: xl + tw + 3, right: xr - 3, top, bottom: dock.getBoundingClientRect().top - 6, line: 9, gap: 9 }), on = new Set(L.map(t => t.i));
  const go = t => { const n = notes.get(t.i); return n.y === null || n.side !== t.side ? t.ty : n.y + (t.ty - n.y) * 0.22; }; // words glide to their place, but never through each other: then they fade in where they belong
  for (const s of [-1, 1]) { const C = L.filter(t => t.side === s).sort((a, b) => a.ty - b.ty); if (C.some((t, k) => k && go(t) < go(C[k - 1]) + C[k - 1].h + 2)) for (const t of C) { const n = notes.get(t.i); if (Math.abs(n.y - t.ty) > 2) n.y = null; } }
  for (const t of L) { const n = notes.get(t.i), jump = n.y === null || n.side !== t.side; n.y = jump ? t.ty : n.y + (t.ty - n.y) * 0.22; if (Math.abs(n.y - t.ty) > 0.5) wake(100); n.side = t.side; n.a = Math.min(1, (jump ? 0 : n.a) + 0.14); t.ey = n.y + 9; t.a = n.a; if (t.side < 0) t.ex = Math.min(t.ex, xl + n.w + 4); n.e.classList.add('on'); n.e.style.transform = `translate(${(t.side < 0 ? xl : xr).toFixed(1)}px,${n.y.toFixed(1)}px)`; }
  lines.leads(L); for (const [i, n] of notes) if (!on.has(i)) { n.e.classList.remove('on'); n.y = null; n.side = 0; n.a = 0; if (!had.has(i)) { n.gone = (n.gone || 0) + 1; if (n.gone > 40) { n.e.remove(); notes.delete(i); } } } else n.gone = 0; stats.tags = L;
}

// ---------- true readings, and one hint
let told = 0, lookedAt0 = 0; function tell(now) {
  const rows = [['camera', S.camera ? `${film.width} \u00d7 ${film.height}` : 'off'], ['skull', `${(scan.dims[0] * scan.dims[1] * scan.dims[2] / 1e6).toFixed(1)} million cubes`], ...(S.camera ? [['face', head ? 'found' : 'looking'], ['hands', !hand && test.hands === undefined ? (stats.handTrouble ? 'did not load' : 'loading') : stats.hands ? `${stats.hands} found` : 'none']] : []), ['speed', stats.fps ? `${Math.round(stats.fps)} pictures a second` : '\u2026']];
  rows.slice(0, 1 + Math.floor((now - lookedAt0) / 260)).forEach(([k, v], i) => { let d = reads.children[i * 2 + 1]; if (!d) { reads.append($(`<dt class="in">${k}</dt>`), d = $('<dd class="in"></dd>')); } if (d.textContent !== v) d.textContent = v; });
  const t = S.how || S.live || open || !stopped.hidden ? '' : hints.text({ where: S.where, slice: S.slice !== null, face: !!head || !S.camera, looked: now - lookedAt, box: !!S.box, held: !!hold, knife: !!S.knife, by: S.knife?.by, kept: !!S.knife?.kept, touch: !S.camera }, now); if (hint.textContent !== t) hint.textContent = t; hint.hidden = !t;
}

// ---------- begin
try {
  gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' }); gl.setPixelRatio(1); gl.setClearColor(0, 0); gl.outputColorSpace = THREE.LinearSRGBColorSpace; camera3 = new THREE.PerspectiveCamera(50, 1, 0.5, 500);
  const get = u => fetch(u).then(r => { if (!r.ok) throw new Error(u); return r.json(); }), list = (await get('vol/index.json')).scans, want = q.get('scan') || 'head', entry = list.find(s => s.id === want) || list[0];
  const [H, s] = await Promise.all([get('xray/head.json'), loadScan(entry, 'vol/', { progress: p => { go.textContent = `Loading the skull\u2026 ${Math.round(p * 100)}%`; } })]); marks = H.marks; scan = s; B = G.bounds(scan); shape = G.hull(scan); mid = B.min.clone().add(B.max).multiplyScalar(0.5);
  vol = createVolume(gl); vol.set(scan); leaveOut(); vol.look({ style: 'glow', hide: left.glow || null, quality: use.quality(), ghost: 0, light: new THREE.Vector3(0.3, 0.8, 0.6), solid: false }); go.disabled = plain.disabled = false; go.textContent = 'Turn on the camera'; if (!navigator.mediaDevices?.getUserMedia) trouble({ name: 'NotFoundError' });
} catch (e) { trouble(e); plain.disabled = true; }
new MutationObserver(() => { if (!reads.hidden && !lookedAt0) lookedAt0 = performance.now(); }).observe(reads, { attributes: true });
// For the checks: feed({ hands, face }) takes the place of the trackers. hands as handmap.js gives them, face as { R, t }.
window.__air = { air, S, stats, G, feed(o) { Object.assign(test, o); }, DO, get view() { return view; }, get head() { return head; }, get skull() { return skull; }, get hold() { return hold; }, get vol() { return vol; }, get B() { return B; }, get scan() { return scan; }, get hands() { return handsNow; }, cuts: cutsNow, target, near, get mid() { return mid; } };
