// X-Ray: the camera shows you, and the anatomy sits inside your own face and body, bent to fit them. Everything runs on the phone; nothing is sent or saved.
import { createDrawing, LAYERS, REGIONS } from './xray-draw.js';
import { createHandFit, handJoints } from './handbones.js';
import * as fit from './fit.js';
import * as bodyfit from './bodyfit.js';
import { upLink, gearButton, icon, page, settings } from './shell.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14', MODEL = (n, m = n) => `https://storage.googleapis.com/mediapipe-models/${n}/${m}/float16/1/${m}.task`;
const $ = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; }, esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const q = new URLSearchParams(location.search), canvas = document.getElementById('view'), lines = document.getElementById('lines'), tags = document.getElementById('tags'), ui = document.getElementById('ui'), lx = lines.getContext('2d');
const ids = Object.keys(LAYERS).filter(i => i !== 'hands'), PLACES = { head: 'Head', chest: 'Chest', belly: 'Belly', hips: 'Hips', arms: 'Arms', hands: 'Hands', legs: 'Legs', feet: 'Feet' }, AREAS = [['whole', 'No cut'], ['left', 'Left half'], ['right', 'Right half'], ['top', 'Top'], ['lower', 'Lower'], ['lens', 'Fingertip lens']];
const HOW = { left: 'Drag sideways to move the cut', right: 'Drag sideways to move the cut', top: 'Drag up or down to move the cut', lower: 'Drag up or down to move the cut', lens: 'Point a finger, or drag on the screen' };

const S = { on: new Set(ids), at: new Set(REGIONS), only: null, find: '', labels: true, area: 'whole', cut: { left: 0, right: 0, top: 0.6, lower: -3.4 }, glow: 1, dark: 0.55, solid: false, mirror: q.get('camera') !== 'back', use: 'yours', sel: null, pop: null, touch: null };
let bodyTrack, bodyFit, steady = bodyfit.createSteady(), build, girth = bodyfit.createGirth(), bodyNow = null, bodyPts = null, bodyMiss = 0, farHead = null, bodyState = 'loading', PARTS = [], frame = 0;
let draw, handFit, face, hand, video, stream, running = false, warp, plain, scan = null, pose = null, jaw = 0, seen = 0, lost = 0, stranger = 0, tick = 0, scale = 1, size = [1, 1, 1], lens = null, fact = null, busy = false, coachUntil = 0, coachText = '', last = 0, tips = new Map();
const stats = { faceMs: 0, handMs: 0, frames: 0, fps: 0, err: 0, state: 'start' };

// ---------- the page
// The top bar every page has: back (one level up), the name, this page's two buttons, settings. It stays above the first screen.
// The home lists X-Ray twice: under AR with ?camera=back, and as "X-Ray me" under AR + hands without it. Back goes to the one it was opened from.
ui.append($(`<header class="top over">${S.mirror && !q.has('from') ? upLink('./#hands') : upLink()}<h1 class="name card-name">X-Ray</h1><button class="chip" type="button" data-do="hide" hidden>Hide</button><button class="chip" type="button" data-do="flip" hidden>Flip</button>${gearButton()}</header>`));
const coach = $('<div class="coach" role="status" hidden><span></span><div class="scan" hidden><i></i></div></div>'), dock = $(`<div class="dock" hidden><div class="pop" hidden></div>
  <div class="tools"><button data-do="labels" aria-pressed="true">Names</button><button data-do="parts" aria-expanded="false">Parts</button><button data-do="area" aria-expanded="false">Cut</button><button data-do="look" aria-expanded="false">Look</button><button data-do="fit" aria-expanded="false">My fit</button></div>
  <div class="layers" role="group" aria-label="What to show"><button data-layer="all" style="--c:#fff">Everything</button>${ids.map(i => `<button data-layer="${i}" style="--c:${LAYERS[i][1]}"><i></i>${LAYERS[i][0]}</button>`).join('')}</div></div>`);
// The first screen. ?camera=back (how the AR choice opens this page) starts on the back camera, pointed at someone else; without it, on yourself.
const start = $(`<section class="start"><h2>${S.mirror ? 'See inside yourself' : 'See inside a person'}</h2><ol>${S.mirror
  ? '<li>Hold the phone out for your head and chest. For your whole body, prop it up and step back until your feet show, or press Flip and point it at someone.</li><li>Look at it with your mouth closed for two seconds, so it can fit your face.</li>'
  : '<li>Point the phone at someone. Head and chest work close up; for the whole body, step back until their feet show. Press Flip to see yourself.</li><li>Ask them to look at the phone with their mouth closed for two seconds, so it can fit their face.</li>'}<li>Choose what you see: layers at the bottom, body areas and single parts under Parts.</li></ol>
  <button class="go" type="button" disabled>Loading the anatomy&hellip;</button><p class="fine">The camera picture stays on your phone. Nothing is recorded, saved or sent. The anatomy comes from one real body model and is bent to fit the person in view; it is not a scan and not medical.<a class="more" href="./#credits">Credits</a></p></section>`);
ui.append(coach, dock, start); const pop = dock.querySelector('.pop'), go = start.querySelector('.go');
// Names and quality are shared by every page (Settings). The Names button here is the quick switch for the same thing.
const capFor = v => (v === 0 ? 1 : Math.min(devicePixelRatio, v === 2 ? 2 : 1.6));
const use = page({ names: { first: true, set(on) { S.labels = !!on; if (draw) paint(); } }, quality: { first: 1, set(v) { draw?.sharpness(capFor(v)); } } });
S.labels = use.names();
const say = (t, ms = 0) => { coachText = t; coachUntil = ms ? performance.now() + ms : 0; };

const all = () => ids.every(i => S.on.has(i)), whole = () => REGIONS.every(r => S.at.has(r));
// every named part once, wherever it is drawn (head, body, tracked hand)
function register() { const m = new Map(), put = (layer, p, regions, row, k) => { const key = layer + '/' + p.id; let q = m.get(key); if (!q) m.set(key, q = { key, layer, id: p.id, name: p.name, say: p.say, what: p.what, regions: new Set(), src: [] }); regions.forEach(r => q.regions.add(r)); q.src.push([row, k]); };
  for (const id of ids) draw.info.layers[id === 'bones' ? 'skull' : id]?.parts.forEach((p, k) => put(id, p, ['head'], id, k)); if (draw.body) for (const [id, l] of Object.entries(draw.body.info.layers)) l.parts.forEach((p, k) => put(id, p, p.regions.map(r => REGIONS[r]), 'body-' + id, k));
  const H = ['wrist-bones', 'hand-bones', 'finger-bones']; draw.info.layers.hand.parts.forEach((p, k) => put('bones', { ...p, id: H[k] }, ['hands'], 'hand', k)); PARTS = [...m.values()]; }
const part = key => PARTS.find(p => p.key === key), hands = () => (S.only ? [...S.only].some(k => part(k)?.src.some(s => s[0] === 'hand')) : S.on.has('bones') && S.at.has('hands'));
function paint() {
  const every = all(); for (const b of dock.querySelectorAll('[data-layer]')) b.setAttribute('aria-pressed', !S.only && (b.dataset.layer === 'all' ? every : !every && S.on.has(b.dataset.layer)));
  dock.querySelector('[data-do=labels]').setAttribute('aria-pressed', S.labels); for (const k of ['area', 'look', 'fit', 'parts']) dock.querySelector(`[data-do=${k}]`).setAttribute('aria-expanded', S.pop === k || (k === 'parts' && S.pop === 'pick'));
  const n = S.only ? S.only.size : whole() ? 0 : S.at.size, pb = dock.querySelector('[data-do=parts]'); pb.textContent = n ? `Parts ${n}` : 'Parts'; pb.classList.toggle('some', !!n);
  const layersOn = S.only ? new Set([...S.only].map(k => k.split('/')[0])) : S.on; for (const [i, l] of Object.entries(draw.layers)) l.want = +layersOn.has(i);
  const u = draw.shared; u.uRegions.value = REGIONS.reduce((s, r, i) => s | (S.at.has(r) || S.only ? 1 << i : 0), 0); draw.pick(S.only && [...S.only].flatMap(k => part(k)?.src || []));
  u.uArea.value = AREAS.findIndex(a => a[0] === S.area); u.uCut.value = S.cut[S.area] ?? 0; u.uGlow.value = S.glow; u.uDark.value = S.solid ? 0 : S.dark; draw.solid(S.solid);
  const sel = S.sel && part(S.sel), mark = (mesh, row) => { if (mesh) mesh.material.uniforms.uSel.value = sel ? sel.src.find(s => s[0] === row)?.[1] ?? 250 : -1; }; for (const [i, l] of Object.entries(draw.layers)) { mark(l.mesh, i); mark(l.body, 'body-' + i); } for (const h of draw.hands) mark(h.mesh, 'hand');
}
const rowsOf = () => { const t = S.find.trim().toLowerCase(), list = PARTS.filter(p => (t ? (p.name + ' ' + LAYERS[p.layer][0]).toLowerCase().includes(t) : [...p.regions].some(r => S.at.has(r)))); return ids.map(i => [i, list.filter(p => p.layer === i)]).filter(g => g[1].length).map(([i, g]) => `<h3 style="--c:${LAYERS[i][1]}"><i></i>${LAYERS[i][0]}</h3><div class="picks">${g.map(p => `<button data-pick="${p.key}" aria-pressed="${!!S.only?.has(p.key)}">${esc(p.name)}</button>`).join('')}</div>`).join('') || '<p>No part with that name.</p>'; };
function panel() {
  const p = S.pop; pop.hidden = !p; dock.classList.toggle('note', p === 'card'); dock.classList.remove('high'); if (!p) { pop.innerHTML = ''; return paint(); }
  if (p === 'area') pop.innerHTML = `<div class="seg">${AREAS.map(([i, n]) => `<button data-area="${i}" aria-pressed="${S.area === i}">${n}</button>`).join('')}</div>`;
  if (p === 'parts') pop.innerHTML = `<div class="seg four"><button class="wide" data-place="all" aria-pressed="${!S.only && whole()}">Whole body</button><button class="wide" data-do="pick" aria-pressed="${!!S.only}">${S.only ? `Single parts (${S.only.size})` : 'Pick single parts'}</button>${REGIONS.map(r => `<button data-place="${r}" aria-pressed="${!S.only && !whole() && S.at.has(r)}">${PLACES[r]}</button>`).join('')}</div>${bodyState === 'ready' ? '' : `<p class="fine">${bodyState === 'loading' ? 'The body is still loading; the head already works.' : 'The body did not load. Reload the page to try again.'}</p>`}`;
  if (p === 'pick') { pop.innerHTML = `<div class="find"><input type="search" placeholder="Search: heart, femur, biceps" aria-label="Search the parts" value="${esc(S.find)}"><button data-do="allparts">${S.only ? 'Show all' : 'Done'}</button></div><div class="list">${rowsOf()}</div>`; }
  if (p === 'look') pop.innerHTML = `<div class="seg two"><button data-solid="0" aria-pressed="${!S.solid}">X-ray</button><button data-solid="1" aria-pressed="${S.solid}">Solid</button></div><label>Glow<input type="range" data-set="glow" min="0.3" max="2" step="0.05" value="${S.glow}"></label><label>Darken me<input type="range" data-set="dark" min="0" max="1" step="0.02" value="${S.dark}"></label>${stats.gap ? `<p class="speed">Speed: ${Math.round(1000 / stats.gap)} pictures a second (body ${Math.round(stats.bodyMs || 0)}, face ${Math.round(stats.faceMs)}, hands ${Math.round(stats.handMs)} ms, sharpness ${draw.gl.getPixelRatio().toFixed(1)})</p>` : ''}`;
  if (p === 'fit') { const f = fact, sign = v => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v) + '%'; pop.innerHTML = `<p>${f ? 'How wide yours are, next to a typical face:' : 'Not fitted yet. Look straight at the phone with your mouth closed.'}</p>${f ? `<div class="facts">${Object.entries({ Forehead: f.forehead, Cheekbones: f.cheekbones, Jaw: f.jaw, Eyes: f.eyes, Nose: f.nose }).map(([n, v]) => `<div><b>${sign(v)}</b><span>${n}</span></div>`).join('')}</div>` : ''}<div class="seg"><button data-use="yours" aria-pressed="${S.use === 'yours'}">Fitted to me</button><button data-use="plain" aria-pressed="${S.use === 'plain'}">Unfitted</button><button data-do="rescan">Scan again</button></div>`; }
  if (p === 'card') { const s = part(S.sel), lone = S.only?.size === 1 && S.only.has(s.key); pop.innerHTML = `<div class="card"><h2>${esc(s.name)}</h2><button class="sq x" type="button" data-do="close" aria-label="Close">${icon('close')}</button><p>${esc(s.what)}</p><div class="do"><button class="say" data-do="say">Hear it <i>${esc(s.say)}</i></button><button class="lone" data-do="lone">${lone ? 'Show everything again' : 'Show only this'}</button></div></div>`;
    dock.classList.toggle('high', tips.get(S.sel)?.dot[1] > pop.getBoundingClientRect().top - 8); } // the note takes the place of the buttons; where it would lie on the part itself it goes under the top bar
  paint();
}
const open = p => { if (S.pop === 'card' || p === 'card' || S.sel) { if (p !== 'card') S.sel = null; } S.pop = p; panel(); };
function choose(key) { S.sel = key; open('card'); }
ui.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !draw) return; const d = b.dataset;
  if (d.layer) { // with everything on, a tap shows just that one; after that each tap adds or removes one
    const every = !S.only && all(); S.only = null; if (d.layer === 'all') S.on = new Set(ids); else if (every) S.on = new Set([d.layer]); else { S.on.has(d.layer) ? S.on.delete(d.layer) : S.on.add(d.layer); if (!S.on.size) S.on = new Set(ids); }
    if (S.sel && !S.on.has(S.sel.split('/')[0])) open(null); else if (S.pop) panel(); return paint(); }
  if (d.place) { const every = !S.only && whole(); S.only = null; if (d.place === 'all') S.at = new Set(REGIONS); else if (every) S.at = new Set([d.place]); else { S.at.has(d.place) ? S.at.delete(d.place) : S.at.add(d.place); if (!S.at.size) S.at = new Set(REGIONS); } return panel(); }
  if (d.pick) { S.only ||= new Set(); S.only.has(d.pick) ? S.only.delete(d.pick) : S.only.add(d.pick); if (!S.only.size) S.only = null; b.setAttribute('aria-pressed', !!S.only?.has(d.pick)); pop.querySelector('[data-do=allparts]').textContent = S.only ? 'Show all' : 'Done'; return paint(); }
  if (d.do === 'pick') return open('pick'); if (d.do === 'allparts') { if (S.only) { S.only = null; S.find = ''; return panel(); } return open(null); }
  if (d.do === 'lone') { if (S.only?.size === 1 && S.only.has(S.sel)) S.only = null; else S.only = new Set([S.sel]); return panel(); }
  if (d.area) { S.area = d.area; S.touch = null; open(null); if (HOW[d.area]) say(HOW[d.area], 3500); else say(''); return paint(); }
  if (d.solid) { S.solid = d.solid === '1'; return panel(); }
  if (d.use) { S.use = d.use; if (warp) draw.bend((S.use === 'yours' ? warp : plain).data); return panel(); }
  if (d.do === 'labels') { S.labels = !S.labels; settings.set('names', S.labels); return paint(); } if (d.do === 'flip') return flip(); if (d.do === 'hide') { open(null); b.textContent = ui.classList.toggle('bare') ? 'Buttons' : 'Hide'; return; } if (d.do === 'close') return open(null); if (d.do === 'rescan') { S.use = 'yours'; rescan(); return open(null); }
  if (d.do === 'say') { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(part(S.sel).name.replace(/\(.*\)/, '')); u.rate = 0.8; u.lang = 'en-US'; speechSynthesis.speak(u); } catch {} return; }
  if (['area', 'look', 'fit', 'parts'].includes(d.do)) open(S.pop === d.do || (d.do === 'parts' && S.pop === 'pick') ? null : d.do);
});
ui.addEventListener('input', e => { if (e.target.type === 'search') { S.find = e.target.value; pop.querySelector('.list').innerHTML = rowsOf(); return; } const k = e.target.dataset.set; if (k) { S[k] = +e.target.value; paint(); } });
tags.addEventListener('click', e => { const b = e.target.closest('.tip'); if (b) choose(b.dataset.key); });

// Dragging on the picture moves the cut, or the lens
let drag = null; const screenToHead = (dx, dy) => { const z = pose ? -pose.t[2] * headK : bodyPts ? -bodyPts[11][2] : 40, k = z / (size[2] * scale); return [dx * k * (S.mirror ? -1 : 1), -dy * k]; };
canvas.addEventListener('pointerdown', e => { if (!running) return; drag = [e.clientX, e.clientY, S.cut[S.area]]; if (S.area === 'lens') S.touch = [e.clientX, e.clientY]; if (S.pop) open(null); try { canvas.setPointerCapture(e.pointerId); } catch {} });
canvas.addEventListener('pointermove', e => { if (!drag) return; if (S.area === 'lens') S.touch = [e.clientX, e.clientY]; else if (drag[2] !== undefined) { const [x, y] = screenToHead(e.clientX - drag[0], e.clientY - drag[1]); S.cut[S.area] = clamp(drag[2] + (S.area === 'left' || S.area === 'right' ? x : y), S.area === 'top' || S.area === 'lower' ? -165 : -32, S.area === 'top' || S.area === 'lower' ? 11 : 32); draw.shared.uCut.value = S.cut[S.area]; } });
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { drag = null; }); canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

// ---------- camera and trackers
async function camera() {
  stream?.getTracks().forEach(t => t.stop()); stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: S.mirror ? 'user' : { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
  if (!video) { video = document.createElement('video'); video.playsInline = true; video.muted = true; video.setAttribute('playsinline', ''); } video.srcObject = stream; await video.play(); canvas.style.transform = S.mirror ? 'scaleX(-1)' : ''; pose = null; bodyNow = bodyPts = farHead = null; steady.reset(); rescan();
}
async function flip() { if (busy || !running) return; busy = true; S.mirror = !S.mirror; try { await camera(); } catch { S.mirror = !S.mirror; try { await camera(); } catch {} say('This phone would not switch cameras', 3000); } busy = false; }
let vision, files; async function tracker(kind) {
  vision ||= import(LIB + '/vision_bundle.mjs'); const V = await vision; files ||= V.FilesetResolver.forVisionTasks(LIB + '/wasm'); const f = await files;
  const make = d => kind === 'face' ? V.FaceLandmarker.createFromOptions(f, { baseOptions: { modelAssetPath: MODEL('face_landmarker'), delegate: d }, runningMode: 'VIDEO', numFaces: 1 }) : kind === 'body' ? V.PoseLandmarker.createFromOptions(f, { baseOptions: { modelAssetPath: MODEL('pose_landmarker', 'pose_landmarker_full'), delegate: d }, runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: true }) : V.HandLandmarker.createFromOptions(f, { baseOptions: { modelAssetPath: MODEL('hand_landmarker'), delegate: d }, runningMode: 'VIDEO', numHands: 2 });
  try { return await make(q.get('delegate') === 'cpu' ? 'CPU' : 'GPU'); } catch { return make('CPU'); }
}
function trouble(e) { const n = e?.name, t = n === 'NotAllowedError' ? 'The camera is blocked. On iPhone: tap the icon left of the web address, choose Website Settings, set Camera to Allow, then reload this page.' : n === 'NotFoundError' ? 'This device has no camera the page can use.' : n === 'NotReadableError' ? 'Another app is using the camera. Close it, then try again.' : 'Something did not load. Check your internet connection and try again.'; start.querySelector('.err')?.remove(); go.before($(`<p class="err">${t}</p>`)); go.disabled = false; go.textContent = 'Try again'; stats.trouble = String(e?.message || e); }
go.addEventListener('click', async () => {
  go.disabled = true; go.textContent = 'Starting the camera\u2026'; start.querySelector('.err')?.remove();
  try { await camera(); go.textContent = 'Loading the face tracker\u2026'; face ||= await tracker('face'); start.hidden = true; dock.hidden = false; for (const b of ui.querySelectorAll('.top [data-do]')) b.hidden = false; running = true; stats.state = 'run'; last = performance.now(); requestAnimationFrame(loop); tracker('body').then(b => { bodyTrack = b; }, e => { stats.bodyTrouble = String(e); }).then(() => tracker('hand')).then(h => { hand = h; }, e => { stats.handTrouble = String(e); }); } catch (e) { stream?.getTracks().forEach(t => t.stop()); trouble(e); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && running) { video.play().catch(() => {}); last = performance.now(); } });

// ---------- fitting
let asked = 0, settled = 0; // when the person was first asked to look at the phone
function rescan(same = false) { stats.tip = 'Hold still'; if (!same) { asked = 0; girth.reset(); build?.reset(); } if (!draw) return; scan = fit.createScan(draw.info.marks); stranger = 0; }
function finish() { const s = scan.shape(); warp = fit.makeWarp(draw.info.marks, s); warp.seen = s; scan = null; fact = warp.facts; if (S.use === 'yours') draw.bend(warp.data); say('Fitted to your face', 1800); stats.range = warp.range; if (S.pop === 'fit') panel(); }
let lastSeen = null, headK = 1; // how much further off the body tracker puts this person than the face tracker does (they each guess the size of a head)
const own = () => (warp || plain).marks; // where this person's face points are on the bent head

// One frozen copy of the camera picture, for every tracker and for the screen. The video itself moves on while the trackers work, and then the bones trail behind.
const still = document.createElement('canvas'), stillX = still.getContext('2d', { alpha: false }); let bodyTime = 0, earsAtFace = null, faceAtBody = null; const earMid = () => bodyPts && [0, 1, 2].map(k => (bodyPts[7][k] + bodyPts[8][k]) / 2);
function look(now) {
  const w = video.videoWidth, h = video.videoHeight, f = fit.focal(w, h); size = [w, h, f]; frame++;
  // close up the face matters most, further away the body does: the one that matters runs on every picture, the other on every second
  const near = pose && -pose.t[2] < 75, doBody = bodyTrack && draw.body && (!near || frame % (scan && !stats.tip ? 5 : 2) === 1);
  if (doBody) bodyStep(now, w, h, f); // while a face is really being measured, the face goes first; someone who is not looking at the phone must not hold the body back
  // A tracker that has nothing to follow searches the whole picture, which is its slowest job, so it only looks now and then. Face and hands never land on the same picture: even pictures are the face's, odd ones the hands'.
  const doFace = near || !!scan && !bodyNow || (pose || lost < 7 ? frame % 2 === 0 : frame % (bodyNow ? 8 : 2) === 0); if (doFace) faceStep(now, w, h, f);
  // the tracker that sat this picture out is moved along with the one that did not
  const E = earMid(); if (doFace) { if (!doBody && bodyNow && faceAtBody && pose) { const d = pose.t.map((v, i) => (v - faceAtBody[i]) * headK); if (Math.hypot(...d) < 12) { bodyNow = { ...bodyNow, limbs: bodyNow.limbs.map(l => ({ m: l.m, t: l.t.map((v, i) => v + d[i]) })) }; faceAtBody = [...pose.t]; } } earsAtFace = E; } else if (doBody && pose && E && earsAtFace) { pose = { ...pose, t: pose.t.map((v, i) => v + (E[i] - earsAtFace[i]) / headK) }; earsAtFace = E; }
  if (doBody) faceAtBody = pose && [...pose.t];
  // a face left behind by a jump must not leave a skull hanging in the air
  if (pose && E && Math.min(steady.see[7], steady.see[8]) > 0.5 && Math.hypot(pose.t[0] / pose.t[2] - E[0] / E[2], pose.t[1] / pose.t[2] - E[1] / E[2]) * -E[2] > 9 * (build.size || 1)) { pose = null; lost = Math.max(lost, 7); }
  if ((hands() || S.area === 'lens') && scan && !stats.tip && near && frame % 3) return; // from more than about a metre the fingers are too small to read well, and a hand read late hangs beside the arm: the body's own hand bones stay on
  const far = bodyNow && S.area !== 'lens' && Math.min(-bodyPts[15][2], -bodyPts[16][2]) > 110; if ((hands() || S.area === 'lens') && !far) { if (frame % 2 === (near ? 0 : 1) && (draw.hands.some(x => x.want) || !bodyNow && !pose || frame % 6 < 2)) handStep(now, w, h, f); } else for (const x of draw.hands) { x.want = 0; if (far) x.on = 0; }
}
function bodyStep(now, w, h, f) {
  const t0 = performance.now(), r = bodyTrack.detectForVideo(still, stamp(now)), lm = r.landmarks[0], wl = r.worldLandmarks[0], J = lm && bodyfit.bodyJoints(lm, wl, w, h, f);
  if (J) { bodyMiss = 0; lastSeen = lm; const P = steady.step(J, clamp((now - bodyTime) / 1000, 1 / 60, 0.15)); bodyTime = now; bodyPts = P; build.add(wl, J.see); const k = build.size; stats.size = k;
    const mask = r.segmentationMasks?.[0]; if (mask && frame % (girth.count < 14 ? 6 : 90) === 0) { const t1 = performance.now(); try { girth.add(bodyfit.measureGirth(mask.getAsFloat32Array(), mask.width, mask.height, J.p, J.see, f, w, h, draw.body.info, k)); } catch (e) { stats.maskTrouble = String(e); } stats.maskMs = performance.now() - t1; }
    bodyNow = bodyFit(P, steady.see, k, S.use === 'yours' ? girth.limbs() : null); farHead = bodyfit.headFromBody(P, steady.see, draw.body.info.joints, k); }
  else if (++bodyMiss > 5) { bodyNow = bodyPts = farHead = null; steady.reset(); if (bodyMiss === 40) { girth.reset(); build.reset(); } }
  r.segmentationMasks?.forEach(m => m.close()); stats.bodyMs = (stats.bodyMs || 0) + (performance.now() - t0 - (stats.bodyMs || 0)) * 0.1; stats.body = !!bodyNow;
}
function faceStep(now, w, h, f) {
  const t0 = performance.now(), lm = face.detectForVideo(still, stamp(now)).faceLandmarks[0]; stats.faceMs += (performance.now() - t0 - stats.faceMs) * 0.1;
  let P = lm && fit.solvePose(lm, own(), w, h, f, pose && { R: pose.raw.R, t: pose.raw.t });
  if (P && P.err > 2.2) P = null; stats.face = !!P;
  if (P) {
    if (lost > 25) { pose = null; if (warp) rescan(true); } lost = 0; stats.err = P.err;
    // steady when still, quick when moving
    const raw = P; if (pose) { const m = Math.hypot(P.t[0] - pose.t[0], P.t[1] - pose.t[1], (P.t[2] - pose.t[2]) * 0.4), r = Math.hypot(...P.R.map((v, i) => v - pose.R[i])), a = clamp(0.3 + m * 2.2 + r * 5, 0, 1), R = pose.R.map((v, i) => v + (P.R[i] - v) * a), t = pose.t.map((v, i) => v + (P.t[i] - v) * a); pose = { R: square(R), t, raw }; } else pose = { R: P.R, t: P.t, raw };
    const j = Math.max(0, fit.jawAngle(lm, P, draw.info.marks, own(), draw.info.hinge, w, h, f) - 0.035) * (fit.mouthGap(lm, w, h) > 0.012 ? 1 : 0); jaw += (j - jaw) * 0.55;
    if (scan) { const Q = fit.solvePose(lm, draw.info.marks, w, h, f, null), tip = Q ? scan.add(lm, Q, w, h, f) : 'Hold still'; stats.tip = tip; if (scan.done) finish(); else { if (tip) asked ||= now; if (!coachUntil || coachUntil < now) coachText = !tip ? 'Fitting to your face\u2026' : now - asked < 6000 ? tip : ''; } } // asked once, for six seconds; the fitting still happens by itself whenever they do look
    else if (warp && now - tick > 110) { tick = now; const a = fit.angles(P), Q = Math.abs(a.yaw) < 0.2 && Math.abs(a.pitch) < 0.25 && jaw < 0.03 && fit.solvePose(lm, draw.info.marks, w, h, f, null); if (Q) { const d = fit.faceGap(fit.readShape(lm, Q, draw.info.marks, w, h, f), warp.seen); stats.gap = d; stranger = d > 0.18 ? stranger + 1 : Math.max(0, stranger - 1); if (stranger > 9) rescan(); } } // Somebody else sat down: fit again. Measured: one person moving about reads 0.02 to 0.10, two different people 0.16 to 0.75.
  } else { lost++; if (lost > 6) { pose = null; if (!coachUntil || coachUntil < now) coachText = bodyNow || (hand && draw.hands.some(x => x.on > 0.5)) ? '' : 'Show your face, your body or a hand'; } }
}
function handStep(now, w, h, f) {
  if (hand) { const t1 = performance.now(); const r = hand.detectForVideo(still, stamp(now)); stats.handMs += (performance.now() - t1 - stats.handMs) * 0.1; readHands(r, w, h, f); }
}
let stampLast = 0; const stamp = now => (stampLast = Math.max(stampLast + 1, Math.round(now)));
const square = R => { const x = [R[0], R[3], R[6]], y = [R[1], R[4], R[7]], n = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, X = n(x), d = X.reduce((s, v, i) => s + v * y[i], 0), Y = n(y.map((v, i) => v - d * X[i])), Z = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; return [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]]; };
function readHands(r, w, h, f) {
  const found = (r.landmarks || []).map((lm, i) => ({ lm, J: handJoints(lm, w, h, f), right: (r.handednesses?.[i] || r.handedness?.[i])?.[0]?.categoryName === 'Right' })); // the picture goes in as the camera took it, and this tracker (0.10.14) then names the hand rightly: compared with the body tracker's wrists, 33 of 35 the same
  // each drawn hand keeps the real one nearest to where it was
  const free = [...found]; for (const s of draw.hands) { s.next = null; if (s.J && s.want) { let b = -1, bd = 14; free.forEach((g, i) => { const d = Math.hypot(...g.J[9].map((v, k) => (v - s.J[9][k]) * (k === 2 ? 0.2 : 1))); if (d < bd) { bd = d; b = i; } }); if (b >= 0) s.next = free.splice(b, 1)[0]; } } for (const s of draw.hands) if (!s.next && free.length) { s.next = free.shift(); s.J = null; }
  for (const s of draw.hands) { const g = s.next; s.want = g ? 1 : 0; if (!g) { s.lm = null; continue; } if (!s.J) s.votes = 0; s.votes = clamp((s.votes || 0) + (g.right ? 1 : -1), -6, 6); const move = s.J ? Math.hypot(...g.J[9].map((v, i) => v - s.J[9][i])) : 9, a = clamp(0.45 + move * 0.9, 0, 1); s.J = s.J ? s.J.map((p, i) => p.map((v, k) => v + (g.J[i][k] - v) * a)) : g.J; s.lm = g.lm; handFit(s.J, s.votes >= 0).forEach((m, i) => s.mesh.material.uniforms.uBone.value[i].fromArray(m)); }
}

// ---------- every picture
let headNow = null; const near2 = (a, b) => Math.hypot(a[0] / a[2] - b[0] / b[2], a[1] / a[2] - b[1] / b[2]) * -b[2] < 9; // the same wrist, seen by two trackers
const toScreen = c => { const k = size[2] * scale, x = innerWidth / 2 + (S.mirror ? -1 : 1) * (-k * c[0] / c[2]), y = innerHeight / 2 + k * c[1] / c[2]; return [x, y]; };
function shownAt(p, x, y, head = true) { if (head && p[1] < -12.8) return false; const c = S.cut[S.area]; return S.area === 'left' ? p[0] > c : S.area === 'right' ? p[0] < c : S.area === 'top' ? p[1] > c : S.area === 'lower' ? p[1] < c : S.area === 'lens' ? !!lens && Math.hypot(x - lens[0], y - lens[1]) < lens[2] : true; }
let awake = 0, drawn = 0, shownLast = 0, slow = 0; const wake = () => { awake = performance.now() + 900; }; for (const n of ['pointerdown', 'pointermove', 'pointerup', 'input', 'click', 'resize']) addEventListener(n, wake, { capture: true, passive: true });
// Pictures a second, and a phone that cannot keep up gets a slightly softer drawing instead of a choppy one.
function pace(now) { const gap = now - shownLast; shownLast = now; if (gap > 1000) return; stats.gap = (stats.gap || gap) + (gap - (stats.gap || gap)) * 0.05; if (!hand && !stats.handTrouble) settled = now + 4000; if (now < settled || !bodyNow && !pose) return; slow = stats.gap > 48 ? slow + 1 : 0; if (slow > 30 && draw.softer()) slow = 0; }
function loop(now) {
  requestAnimationFrame(loop); last = now; if (!running || document.hidden || video.readyState < 2 || !video.videoWidth) return;
  const W = innerWidth, H = innerHeight; draw.size(W, H);
  // Between two camera pictures there is nothing new to draw, unless something was touched or is still fading: the trackers get that time instead.
  const fresh = video.currentTime !== seen; if (!fresh && now > awake && !draw.moving) return; const dt = Math.min(0.1, (now - drawn) / 1000); drawn = now;
  if (fresh) { pace(now); seen = video.currentTime; const w = video.videoWidth, h = video.videoHeight; if (still.width !== w || still.height !== h) { still.width = w; still.height = h; } stillX.drawImage(video, 0, 0, w, h); scale = draw.picture(still, w, h); try { look(now); } catch (e) { stats.trouble = String(e?.stack || e); } } draw.view(size[2], scale);
  const ears = bodyPts && (bodyPts[7][2] + bodyPts[8][2]) / 2; headK = pose && ears ? headK + (clamp(ears / pose.t[2], 0.5, 2) - headK) * 0.2 : 1;
  const H0 = pose ? { m: [0, 1, 2].map(c => [0, 1, 2].map(r => pose.R[r * 3 + c] * headK)), t: pose.t.map(v => v * headK) } : farHead; headNow = H0; draw.head.visible = !!H0; draw.shared.uHeadOn.value = H0 ? 1 : 0;
  draw.pose(bodyNow, H0, [0, 1].map(i => hands() && draw.hands.some(h => h.want && h.J && bodyPts && near2(h.J[0], bodyPts[15 + i]))));
  if (H0) { const { m, t } = H0; draw.head.matrix.set(m[0][0], m[1][0], m[2][0], t[0], m[0][1], m[1][1], m[2][1], t[1], m[0][2], m[1][2], m[2][2], t[2], 0, 0, 0, 1); draw.head.matrixWorldNeedsUpdate = true; draw.shared.uJaw.value = pose ? jaw : 0; }
  for (const h of draw.hands) { h.on += ((h.want && hands() ? 1 : 0) - h.on) * (1 - Math.exp(-dt / 0.08)); h.mesh.visible = h.on > 0.02 && !!h.J; h.mesh.material.uniforms.uOn.value = S.solid ? 1 : h.on; }
  if (S.area === 'lens') { const h = draw.hands.find(x => x.want && x.J), c = pose ? toScreen(pose.t) : [W / 2, H / 2], p = drag && S.touch ? S.touch : h ? toScreen(h.J[8]) : S.touch || c, r = pose ? 7.2 * size[2] * scale / -pose.t[2] : W * 0.3; lens = lens ? [lens[0] + (p[0] - lens[0]) * 0.5, lens[1] + (p[1] - lens[1]) * 0.5, r] : [...p, r]; const d = draw.gl.getPixelRatio(); draw.shared.uLens.value.set((S.mirror ? W - lens[0] : lens[0]) * d, (H - lens[1]) * d, r * d); } else lens = null;
  draw.render(dt); label(W, H, dt);
  const t = coachUntil && coachUntil < now ? '' : coachText; if (coachUntil && coachUntil < now) { coachUntil = 0; coachText = ''; } if (coach.firstChild.textContent !== t) coach.firstChild.textContent = t; coach.hidden = !t; const bar = coach.lastChild, showBar = !!scan && !!pose; bar.hidden = !showBar; if (showBar) bar.firstChild.style.width = Math.min(100, scan.count / 24 * 100) + '%';
  stats.frames++; stats.fps += (1 / Math.max(dt, 1e-3) - stats.fps) * 0.05;
}

// Name tags in two columns, each with a thin line to its part. With everything on about eight of them, a fair share for every layer and well apart; once a layer or an area is chosen there is room for more.
// Only a part you can see gets a name: none behind the buttons, the note or the top bar.
const GAP = 46, EDGE = '#0d1b2acc', fold = s => { let at = 0; if (s.length > 11) for (let i = s.indexOf(' '); i > 0; i = s.indexOf(' ', i + 1)) if (!at || Math.max(i, s.length - i - 1) < Math.max(at, s.length - at - 1)) at = i; return at ? `${esc(s.slice(0, at))} <br>${esc(s.slice(at + 1))}` : esc(s); }; // two lines, as on the cards (study.js)
// The parts every first book starts with: while only a few names fit, these come before the small print.
const FIRST = new Set('frontal-bone mandible clavicle sternum ribs humerus hip-bone femur patella tibia frontalis temporalis masseter sternocleidomastoid trapezius deltoid pectoralis-major biceps-brachii rectus-abdominis gluteus-maximus rectus-femoris gastrocnemius lungs heart liver stomach small-intestine large-intestine kidneys bladder aorta carotid external-carotid facial-artery brachial radial-artery femoral-artery inferior-vena-cava jugular internal-jugular cephalic-vein femoral-vein great-saphenous spinal-cord median-nerve sciatic-nerve femoral-nerve facial-nerve trigeminal-nerve optic-nerve frontal-lobe parietal-lobe temporal-lobe occipital-lobe cerebellum brainstem eyeball iris'.split(' '));
function label(W, H, dt) {
  const d = Math.min(devicePixelRatio, 2); if (lines.width !== Math.round(W * d) || lines.height !== Math.round(H * d)) { lines.width = Math.round(W * d); lines.height = Math.round(H * d); } lx.setTransform(d, 0, 0, d, 0, 0); lx.clearRect(0, 0, W, H);
  if (lens) { lx.beginPath(); lx.arc(lens[0], lens[1], lens[2], 0, 7); lx.strokeStyle = EDGE; lx.lineWidth = 3.5; lx.stroke(); lx.strokeStyle = '#fffc'; lx.lineWidth = 1.5; lx.stroke(); }
  const want = new Map(), box = dock.getBoundingClientRect(), high = dock.classList.contains('high'), roof = high ? box.bottom : ui.querySelector('.top').getBoundingClientRect().bottom, low = high || !box.height ? H - 20 : box.top + 22; // the dock's own top 26 px are only its shadow
  const top = Math.max(roof, high || coach.hidden ? 0 : coach.getBoundingClientRect().bottom) + 8, room = Math.max(0, Math.floor((low - top) / GAP)), inView = (key, x, y) => { const m = tips.has(key) ? 0 : 10; return x > m && x < W - m && y > roof + m && y < low - m; }; // a name that is there stays until its part is really gone, so it does not blink at the edge
  if (S.labels) {
    const groups = [], taken = new Set(), wanted = S.only ? [...new Set([...S.only].map(k => k.split('/')[0]))] : [...S.on], ok = p => (S.only ? S.only.has(p.key) : true), zoom = size[2] * scale;
    for (const id of wanted) { const g = []; // a tag needs room: a part that is only a speck on the screen gets none
      if (headNow && (S.only || S.at.has('head'))) { const px = 2 * zoom / -headNow.t[2]; if (px > 9 || S.only) (draw.info.layers[id === 'bones' ? 'skull' : id]?.parts || []).forEach(p => { const key = id + '/' + p.id; if (!ok({ key })) return; let best = null; for (const a of p.at) { const j = pose ? jaw : 0, s = fit.swing(a, j, a[3], draw.info.hinge), bw = (S.use === 'yours' && warp ? warp : plain), mk = a.join(), m = (bw.memo ||= new Map()); let v = m.get(mk); if (!v) m.set(mk, v = bw.move(a)); const c = bodyfit.move([headNow], [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [[0, 1]]), [x, y] = toScreen(c); if (!shownAt(a, x, y) || !inView(key, x, y)) continue; const n = c[2] + (tips.get(key)?.a === a ? 0.8 : 0); if (!best || n > best.n) best = { n, x, y, a }; } if (best) { taken.add(key); g.push({ id: key, name: p.name, first: FIRST.has(p.id), px, ...best }); } }); }
      if (bodyNow && draw.body) (draw.body.info.layers[id]?.parts || []).forEach(p => { const key = id + '/' + p.id; if (taken.has(key) || !ok({ key })) return; let best = null; for (const a of p.at) { if (!S.only && !S.at.has(REGIONS[a.g])) continue; if (a.w.some(([l]) => bodyNow.seen[l] < 0.5)) continue; const c = bodyfit.move(draw.body.limbs, a.p, a.w), [x, y] = toScreen(c); if (!shownAt(a.p, x, y, false) || !inView(key, x, y)) continue; const n = c[2] + (tips.get(key)?.a === a ? 3 : 0); if (!best || n > best.n) best = { n, x, y, a, px: a.r * zoom / -c[2] }; } if (best && (best.px > 6 || S.only)) { taken.add(key); g.push({ id: key, name: p.name, first: FIRST.has(p.id), ...best }); } });
      if (g.length) groups.push(g); }
    if (hands()) for (const h of draw.hands) if (h.J && h.on > 0.5) { const g = ['wrist-bones', 'hand-bones', 'finger-bones'].map((pid, k) => { const c = k === 0 ? h.J[0].map((v, j) => v * 0.8 + h.J[9][j] * 0.2) : k === 1 ? h.J[0].map((v, j) => (v + h.J[9][j]) / 2) : h.J[10], [x, y] = toScreen(c), key = 'bones/' + pid; return { id: key, name: draw.info.layers.hand.parts[k].name, x, y, px: 40 }; }).filter(t => inView(t.id, t.x, t.y) && !taken.has(t.id) && ok({ key: t.id })); g.forEach(t => taken.add(t.id)); if (g.length) groups.unshift(g); } // a hand held up is what you came to see: it goes first
    // The layers take turns. Each gives a well known part, a big one, one that stands far from those already chosen and not at the very side, where the names are; a name that is there already is worth more, so they do not swap about while somebody moves.
    const list = groups.flat().filter(t => t.id === S.sel), many = Math.min(room * 2, S.only ? 99 : all() && whole() ? 8 : 12), worth = t => (t.first ? 40 : 0) - (t.x < 100 || t.x > W - 100 ? 30 : 0) + Math.min(t.px, 40) / 2 + Math.min(120, ...list.map(o => Math.hypot(o.x - t.x, o.y - t.y))) / 2 + (tips.has(t.id) ? 50 : 0);
    for (let n = -1; n < list.length && list.length < many;) { n = list.length; for (const g of groups) { let b = null, v = -99; if (list.length < many) for (const t of g) if (!list.includes(t)) { const w = worth(t); if (w > v) { v = w; b = t; } } if (b) list.push(b); } }
    const mid = pose && !bodyNow ? toScreen(pose.t)[0] : bodyNow ? toScreen(bodyNow.sh)[0] : W / 2; for (const t of list) t.rank = t.x + ((tips.get(t.id)?.side || 0) * 14); list.sort((a, b) => a.rank - b.rank); const nl = clamp(list.filter(t => t.rank < mid).length, Math.max(list.length - room, Math.floor(list.length * 0.4)), Math.min(room, Math.ceil(list.length * 0.6)));
    const level = t => t.y + clamp((tips.get(t.id)?.y ?? t.y) - t.y, -60, 60) * 0.2; // two at the same height keep their order; a part at the very side has its name above it, not on it
    [list.slice(0, nl), list.slice(nl)].forEach((L, s) => { L.sort((a, b) => level(a) - level(b)); let y = top + GAP / 2; for (const t of L) { t.side = s ? 1 : -1; const w = (tips.get(t.id)?.w ?? 110) + 10; t.want = Math.max(y, t.y - ((s ? W - t.x : t.x) < w ? 28 : 0)); y = t.want + GAP; } y = low - GAP / 2; for (let i = L.length - 1; i >= 0; i--) { L[i].want = Math.min(L[i].want, y); y = L[i].want - GAP; want.set(L[i].id, L[i]); } });
  }
  for (const [id, t] of tips) if (!want.has(id)) { t.el.remove(); tips.delete(id); }
  const floor = { '-1': -99, 1: -99 }, inOrder = [...want].sort((a, b) => a[1].want - b[1].want); for (const [id, t] of inOrder) { let o = tips.get(id); if (!o) { o = { el: $(`<button class="tip" type="button" data-key="${t.id}"><span>${fold(t.name)}</span></button>`), y: t.want }; tags.append(o.el); o.w = o.el.offsetWidth; tips.set(id, o); } if (o.side !== t.side) { o.side = t.side; o.el.classList.toggle('r', t.side > 0); o.y = t.want; } o.a = t.a; o.dot = [t.x, t.y]; o.y = Math.max(o.y + (t.want - o.y) * (1 - Math.exp(-dt / 0.09)), floor[t.side] + GAP); floor[t.side] = o.y; }
  const under = { '-1': low - GAP / 2, 1: low - GAP / 2 }, marks = [false, true].map(hot => ({ hot, line: new Path2D(), dot: new Path2D() }));
  for (const [id, t] of inOrder.reverse()) { const o = tips.get(id); o.y = Math.min(o.y, under[t.side]); under[t.side] = o.y - GAP; const hot = S.sel === t.id, x = t.side < 0 ? 5 : W - 5 - o.w; o.el.classList.toggle('sel', hot); o.el.style.transform = `translate(${x.toFixed(1)}px,${(o.y - 22).toFixed(1)}px)`;
    const ex = t.side < 0 ? x + o.w : x, { line, dot } = marks[+hot], r = hot ? 4 : 2.5; line.moveTo(ex, o.y); line.lineTo(ex - t.side * 8, o.y); line.lineTo(t.x, t.y); dot.moveTo(t.x + r, t.y); dot.arc(t.x, t.y, r, 0, 7); }
  // a dark edge under every line and dot: a white line alone is lost in front of a light wall. The chosen one goes on top
  lx.lineJoin = 'round'; for (const { hot, line, dot } of marks) { const w = hot ? 2.2 : 1.4; lx.strokeStyle = EDGE; lx.lineWidth = w + 2.2; lx.stroke(line); lx.lineWidth = 2.4; lx.stroke(dot); lx.strokeStyle = lx.fillStyle = hot ? '#ff5a3c' : '#fff'; lx.lineWidth = w; lx.stroke(line); lx.fill(dot); }
}

// ---------- begin
try { draw = await createDrawing(canvas); draw.sharpness(capFor(use.quality())); handFit = createHandFit(draw.info.layers.hand); plain = fit.noWarp(draw.info.marks); register(); paint();
  draw.addBody().then(b => { bodyFit = bodyfit.createBodyFit(b); build = bodyfit.createBuild(b.seen); bodyState = 'ready'; register(); if (S.pop === 'parts') panel(); else paint(); }, e => { bodyState = 'failed'; stats.bodyTrouble = String(e); });
  go.disabled = false; go.textContent = 'Turn on the camera'; if (!navigator.mediaDevices?.getUserMedia) trouble({ name: 'NotFoundError' }); } catch (e) { trouble(e); go.addEventListener('click', () => location.reload(), { capture: true }); }
window.__xray = { bodyfit, stamp, get lastSeen() { return lastSeen; }, get bodyTrack() { return bodyTrack; }, get size() { return size; }, get video() { return still; }, get bodyNow() { return bodyNow; }, get bodyPts() { return bodyPts; }, get parts() { return PARTS; }, get girth() { return girth; }, get build() { return build; }, get bodyState() { return bodyState; }, get headNow() { return headNow; }, S, stats, draw, fit, get pose() { return pose; }, get jaw() { return jaw; }, get warp() { return warp; }, get scan() { return scan; }, get tips() { return tips; }, get lens() { return lens; }, open, paint };
