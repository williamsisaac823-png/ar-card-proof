// Ties one page together. <body data-mode> says which version this is:
//   ar    = pinned in the room, touch only     hands = selfie camera, hand gestures     both = pinned in the room AND hand gestures
//   view  = no camera at all: the model on the film-blue page, turned and zoomed with the fingers (viewer.js)
// The top bar, the icons and the one Settings sheet (names, quality) are shell.js; the look is css/app.css and css/cards.css.
import * as THREE from 'three';
import { flatStage, roomStage, askMotion } from './stage.js';
import { createSpecimen } from './specimen.js';
import { createStudy } from './study.js';
import { createGestures } from './gestures.js';
import { groundShadow } from './look.js';
import { page, settings } from './shell.js';

const VERSION = 'four versions, build 4';
const mode = document.body.dataset.mode, viewing = mode === 'view', wantsRoom = mode === 'ar' || mode === 'both', wantsHands = mode === 'hands' || mode === 'both';
const q = new URLSearchParams(location.search), ui = document.getElementById('ui'), backdrop = document.getElementById('backdrop');
const COPY = {
  ar: { h: 'Walk around it', li: ['Point your phone at a floor, bed or table.', 'Tap <b>Put it here</b>. It stays there while you move.', 'Tap a part to read about it. Swipe to turn it, pinch to resize.'], go: 'Start AR' },
  hands: { h: 'Hold it in your hand', li: ['Prop your phone up so it can see your hand.', 'Pinch on the model to grab it. Move, or turn your wrist.', 'Pinch a button in the air to press it.'], go: 'Start with my hands' },
  both: { h: 'In your room, in your hand', li: ['Point your phone at a floor or table and tap <b>Put it here</b>.', 'Reach in front of the phone and pinch the model to pick it up.', 'Let go and it stays there. Walk around it.'], go: 'Start AR + hands' },
}[mode];

const v = () => new THREE.Vector3(), quat = () => new THREE.Quaternion(), clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const A = v(), N = v(), C = v(), D = v(), E = v(), Q = quat(), UP = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4();
const { cards } = await fetch('data/cards.json').then(r => r.json());
const specimen = createSpecimen(), gestures = createGestures({ lossMs: wantsRoom ? 400 : 300 });
const goal = { p: v(), q: quat(), s: 0.8 };       // where the model should be; the picture eases toward it
let stage = null, live = false, placing = false, placed = false, onSurface = false, floor = 0, hand = null, tracker = null, trackerState = '', startedAt = 0, taught = 0, busy = false, lastDetect = 0, farSide = null;
let held = null, notice = '', lastSeen = 0, stats = { fps: 0, hands: 0, ms: 0 };
let viewer = null; // only on the Viewer page: it moves the picture there, instead of the easing in frame()

// What every page shares, from the one Settings sheet. Names start off here, as they always did; quality 1 is the sharpness of before.
const use = page({
  names: { first: false, set: on => study.setNames(on) },
  quality: { first: 1, set: q => { stage?.setQuality?.(q); viewer?.wake(); } },
});
const study = createStudy({
  root: ui, cards, onCard: openCard, names: use.names(),
  onNames: on => settings.set('names', on), // the Names button here is the quick switch: every page remembers it
  onPick: id => { specimen.select(id); farSide = id; if (viewer) viewer.onPick(id); else if (id) face(id); },
  onTags: on => { specimen.colours(on); viewer?.wake(); },
  onQuizPart: id => { specimen.select(id); farSide = id; if (viewer) viewer.onPick(id); else face(id); },
  namesIcon: !viewing, // in the Viewer the button sits in a row of words
});
const placeBtn = Object.assign(document.createElement('button'), { className: 'place go', textContent: 'Put it here', hidden: true });
const moveBtn = Object.assign(document.createElement('button'), { className: 'chip move', textContent: 'Move it', hidden: true });
ui.append(placeBtn, moveBtn);
const air = [0, 1].map(() => { const d = document.createElement('div'); d.className = 'air'; d.hidden = true; ui.append(d); return d; });

// a soft shadow makes it sit on the table instead of hovering over the picture
const shadow = groundShadow(); shadow.visible = false;

async function openCard(card) {
  const slow = setTimeout(() => { notice = `Loading ${card.title}…`; }, 250);
  try { if (!await specimen.load(card)) return; notice = ''; study.setCard(card); farSide = null; } // the names change only when the model has
  catch (e) { console.error(e); notice = 'That model did not load. Check your signal and pick the card again.'; setTimeout(() => { notice = ''; }, 6000); return; }
  finally { clearTimeout(slow); }
  if (viewer) { viewer.cardChanged(); const u = new URL(location.href); u.searchParams.set('card', card.id); history.replaceState(null, '', u); } // a reload comes back to this card
  else if (stage?.kind === 'room') { if (placed && onSurface) goal.p.y = floor + specimen.height() * goal.s / 2; } else home();
}
function home() {
  const h = 2 * 3.2 * Math.tan(18 * Math.PI / 180), w = h * innerWidth / innerHeight;
  goal.p.set(0, 0.02, 0); const sv = specimen.startView, rad = Math.PI / 180;
  goal.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), sv ? sv.pitch * rad : 0).multiply(Q.setFromAxisAngle(UP, sv ? -sv.yaw * rad : 0.35)); goal.s = Math.min(0.64 * w / specimen.width(), 0.54 * h / specimen.height(), 1.3);
}
// Flat versions turn the model to show the chosen part. In the room you walk round instead.
function face(id) {
  if (stage?.kind !== 'flat' || held) return; const n = specimen.anchorNormal(id); if (!n) return;
  if (specimen.anchor(id, A, N) && N.z > 0.45) return;
  goal.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), clamp(Math.atan2(n[1], Math.hypot(n[0], n[2])), -0.9, 0.9) * 0.8).multiply(Q.setFromAxisAngle(UP, -Math.atan2(n[0], n[2]) * 0.85));
}

// ---------- drawing where things are on screen ----------
const toScreen = p => { E.copy(p).applyMatrix4(M); return { x: (E.x + 1) / 2 * innerWidth, y: (1 - E.y) / 2 * innerHeight, behind: E.z > 1 }; };
function middle() { // the model's centre and rough radius on screen
  const cam = stage.camera, c = toScreen(specimen.root.position); C.copy(specimen.root.position).applyMatrix4(cam.matrixWorldInverse);
  let top = c.y; specimen.corners(p => { const s = toScreen(p); if (!s.behind) top = Math.min(top, s.y); }, D); top = c.y + (top - c.y) * 0.9; // box corners stick out past the bone
  return { x: c.x, y: c.y, top, behind: C.z > 0, cx: C.x };
}
const point = id => {
  if (!specimen.anchor(id, A, N)) return null; D.copy(stage.camera.getWorldPosition(D)).sub(A).normalize(); const f = N.dot(D), s = toScreen(A);
  return s.behind ? null : { x: s.x, y: s.y, facing: f };
};

// ---------- touch: swipe to turn, two fingers to resize, tap to pick ----------
const ray = new THREE.Raycaster();
// Is this spot on the model or close beside it? Generous on purpose, as the first hand test was: a pinch near it is a pinch on it.
function reach(x, y) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  specimen.corners(p => { const s = toScreen(p); if (s.behind) return; x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y); }, D);
  if (!(x1 > x0)) return false; // an oval round the model, a thumb's width bigger
  return ((x - (x0 + x1) / 2) / ((x1 - x0) / 2 + 30)) ** 2 + ((y - (y0 + y1) / 2) / ((y1 - y0) / 2 + 30)) ** 2 < 1;
}
const hitAt = (x, y) => { ray.setFromCamera({ x: x / innerWidth * 2 - 1, y: 1 - y / innerHeight * 2 }, stage.camera); return specimen.pick(ray); };
function pickAt(x, y) {
  if (!specimen.card) return; ray.setFromCamera({ x: x / innerWidth * 2 - 1, y: 1 - y / innerHeight * 2 }, stage.camera);
  const h = specimen.pick(ray); let best = h?.part || null;
  for (const p of specimen.card.parts) if (p.landmark) { const a = point(p.id); if (a && a.facing > 0 && Math.hypot(a.x - x, a.y - y) < 20) best = p.id; }
  if (study.quizzing) return; if (best) study.note(best); else if (!h && study.selected) study.close();
}
function wireTouch(canvas) {
  const pts = new Map(); let moved = 0, two = null;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) moved = 0; else moved = 99; two = null; });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (placing || held || !live) return;
    if (pts.size === 1 && moved > 8) { goal.q.premultiply(Q.setFromAxisAngle(UP, dx * 0.011)); D.set(1, 0, 0).applyQuaternion(stage.camera.quaternion); goal.q.premultiply(Q.setFromAxisAngle(D, dy * 0.008)); }
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (two) { const s = clamp(goal.s * d / two, 0.1, 6); if (onSurface && placed) goal.p.y += specimen.height() * (s - goal.s) / 2; goal.s = s; } two = d; }
  });
  const up = e => { const was = pts.delete(e.pointerId); two = null; if (was && e.type === 'pointerup' && pts.size === 0 && moved < 9 && live && !placing) pickAt(e.clientX, e.clientY); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}

// ---------- room: choosing the spot ----------
// While the spot is being chosen "Put it here" is the one main button: the page hides Quiz for that moment (#ui.placing in cards.css).
const choosing = on => { placing = on; ui.classList.toggle('placing', on); };
placeBtn.addEventListener('click', () => { if (!placing) return; choosing(false); placed = true; placeBtn.hidden = true; moveBtn.hidden = false; study.showParts(); });
moveBtn.addEventListener('click', () => { study.close(); choosing(true); placed = false; placeBtn.hidden = false; moveBtn.hidden = true; });
function aimAtSurface() {
  const cam = stage.camera; cam.getWorldPosition(A); cam.getWorldDirection(D);
  floor += ((stage.surfaceHeight?.(performance.now()) || 0) - floor) * 0.12; if (floor < 0.02) floor = 0;
  const t = D.y < -0.1 && A.y - floor > 0.1 ? (floor - A.y) / D.y : Infinity; onSurface = t < 7; const dist = onSurface ? Math.max(0.6, t) : 2;
  goal.s = 0.42 * dist; goal.p.copy(A).addScaledVector(D, dist); if (onSurface) goal.p.y = floor + specimen.height() * goal.s / 2;
  goal.q.setFromAxisAngle(UP, Math.atan2(A.x - goal.p.x, A.z - goal.p.z) + 0.3);
}

// ---------- hands ----------
const overButton = (x, y) => { // a small snap: a pinch just beside a button still counts. Never the back link or the settings button: a hand in the air must not leave the page by accident
  for (const [dx, dy] of [[0, 0], [0, 16], [0, -16], [16, 0], [-16, 0]]) { const b = document.elementFromPoint(x + dx, y + dy)?.closest?.('button,a.chip'); if (b && ui.contains(b) && !b.disabled && !b.matches('a.up,[data-shell]')) return b; }
  return null;
};
const hit = (x, y) => overButton(x, y) ? 'button' : !placing && specimen.root.visible && reach(x, y) ? 'model' : null;
function useHands(now) {
  let found = null;
  if (window.__hands) found = window.__hands(now); // test hook: made-up hands
  else if (tracker && stage.video) { if (stage.kind === 'room' && now - lastDetect < 30) return; const t0 = performance.now(); found = tracker.detect(stage.video, now, stage.mirrored); if (found) { lastDetect = now; stats.ms += (performance.now() - t0 - stats.ms) * 0.1; } }
  if (found) lastSeen = now; else if (now - lastSeen > 600 && hand && hand.mode !== 'none') found = []; // the camera stalled: let go rather than hang on, however the last picture looked
  if (!found) return; stats.hands = found.length;
  const out = hand = gestures.update(found, now, hit);
  if (out.press) { const b = overButton(out.press.x, out.press.y); if (b) { b.click(); taught |= 8; } }
  if (out.start) {
    const cam = stage.camera; held = { p: goal.p.clone().applyMatrix4(cam.matrixWorldInverse), q: cam.quaternion.clone().invert().multiply(goal.q), s: goal.s, t: now, x: out.cursors.find(c => c.state === 'holding')?.x, y: out.cursors.find(c => c.state === 'holding')?.y, far: 0 };
  }
  if (held) {
    const d = out.delta; held.d = { dx: d.dx, dy: d.dy, scale: d.scale, r: (held.d?.r || quat()).copy(d.rotation) }; held.far = Math.max(held.far, Math.hypot(d.dx, d.dy));
    if (now - held.t > 500) { taught |= 1; if (2 * Math.acos(clamp(Math.abs(d.rotation.w), 0, 1)) > 0.5) taught |= 2; if (Math.abs(Math.log(d.scale || 1)) > 0.18) taught |= 4; }
  }
  if (out.end && held) { const h = held; follow(); held = null; if (stage.kind === 'room') onSurface = false; if (now - h.t < 380 && h.far < 14 && h.x != null) pickAt(h.x, h.y); }
}
// While it is held it moves with the phone too, like something in your hand. Let go and it belongs to the room again.
function follow() {
  if (!held?.d) return; const cam = stage.camera, P = cam.projectionMatrix.elements, z = -held.p.z, d = held.d;
  goal.p.set(held.p.x + d.dx / (innerWidth / 2) * z / P[0], held.p.y - d.dy / (innerHeight / 2) * z / P[5], held.p.z).applyMatrix4(cam.matrixWorld);
  goal.q.copy(cam.quaternion).multiply(d.r).multiply(held.q); goal.s = clamp(held.s * d.scale, 0.12, stage.kind === 'flat' ? 3 : 6);
}
function drawAir() {
  const cs = hand?.cursors || [], aimed = new Set();
  air.forEach((el, i) => { const c = cs[i]; el.hidden = !c || !live; if (!c) return; el.style.transform = `translate(${c.x}px,${c.y}px) scale(${1.25 - 0.6 * clamp(c.pinch, 0, 1)})`; el.classList.toggle('holding', c.state === 'holding'); el.classList.toggle('pressed', c.state === 'pressed'); if (c.state !== 'holding') { const b = overButton(c.x, c.y); if (b) aimed.add(b); } });
  document.querySelectorAll('.aim').forEach(b => { if (!aimed.has(b)) b.classList.remove('aim'); }); aimed.forEach(b => b.classList.add('aim'));
}

// ---------- the one line of help at the top ----------
function advice(m, now) {
  if (notice) return notice;
  if (stage.kind === 'room') {
    if (stage.tracking === 'ERROR') return 'The room tracker stopped. Reload the page.';
    if (stage.tracking !== 'NORMAL' && now - startedAt > 1200) return 'Move your phone slowly from side to side';
    if (placing) return onSurface ? '' : 'Tilt down to find a surface, or float it here';
    if (m.behind || m.x < -30 || m.x > innerWidth + 30) return m.cx < 0 ? '← It is to your left' : 'It is to your right →';
    if (farSide && (point(farSide)?.facing ?? 1) < -0.15) return 'That part is on the far side. Walk around it';
  }
  if (!wantsHands || study.selected || study.quizzing || study.deckOpen) return '';
  if (trackerState !== 'ready') return trackerState;
  if (taught === 15) return '';
  if (!stats.hands) return stage.kind === 'room' ? 'Reach in front of the phone' : 'Show your hand to the camera';
  if (!(taught & 1)) return 'Pinch on the model to grab it'; if (!(taught & 2)) return 'Keep the pinch and turn your wrist';
  if (!(taught & 4)) return stage.kind === 'room' ? 'Hand closer to the phone = bigger' : 'Hand closer = bigger, further = smaller'; return 'Now pinch the Names button in the air';
}

// The Viewer's picture. The fingers move a lens (viewer.js); nothing here eases. A picture is drawn only when something changed.
function viewFrame(dt, now) {
  const cam = stage.camera; viewer.step(dt, now); specimen.update(dt); study.coach(notice || viewer.advice(now));
  if (!viewer.awake(now)) return false;
  cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (specimen.card) study.layout(point, middle().x, dt, viewer.low);
  if (dbg) dbg.textContent = `${VERSION}\nfps ${stats.fps.toFixed(0)}  zoom ${viewer.pose.zoom.toFixed(2)}  ${viewer.orbit.mode}`;
}
function frame(dt, now) {
  if (!stage?.camera) return; stats.fps += ((dt ? 1 / dt : 0) - stats.fps) * 0.05;
  if (viewer) return viewFrame(dt, now);
  const cam = stage.camera, r = specimen.root; cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (!live) goal.q.premultiply(Q.setFromAxisAngle(UP, dt * 0.35));
  if (live && placing) { aimAtSurface(); placeBtn.disabled = stage.tracking !== 'NORMAL' && now - startedAt < 6000; }
  if (live && wantsHands) useHands(now);
  if (held) follow();
  const f = 1 - Math.exp(-dt / (held ? 0.02 : 0.08)); // held: the hand control has smoothed it already, so stay close behind the hand
   r.position.lerp(goal.p, f); r.quaternion.slerp(goal.q, f); r.scale.setScalar(r.scale.x + (goal.s - r.scale.x) * f); r.updateMatrixWorld(true);
  specimen.update(dt); if (!live || !specimen.card) return;
  const lift = r.position.y - specimen.height() * r.scale.x / 2 - floor; shadow.visible = stage.kind === 'room' && lift < 1.2; if (shadow.visible) { shadow.position.set(r.position.x, floor + 0.004, r.position.z); shadow.scale.setScalar(r.scale.x * (specimen.width() * 1.5 + Math.max(0, lift))); shadow.material.opacity = clamp(1 - lift / 1.2, 0, 1); }
  const m = middle(), b = study.el.parts, off = placing || m.behind || study.covered() > 0;
  b.style.visibility = off ? 'hidden' : 'visible'; if (!off) b.style.transform = `translate(${clamp(m.x, 70, innerWidth - 70) - b.offsetWidth / 2}px,${clamp(m.top - 62, 116, innerHeight - study.covered() - 60)}px)`;
  if (stage.kind === 'flat') stage.covered = study.covered();
  moveBtn.style.visibility = study.covered() ? 'hidden' : 'visible';
  if (placing) study.el.lines.getContext('2d').clearRect(0, 0, 9999, 9999); study.el.tags.style.visibility = placing ? 'hidden' : 'visible'; if (!placing) study.layout(point, m.x, dt);
  if (wantsHands) drawAir(); study.coach(advice(m, now));
  if (dbg) dbg.textContent = `${VERSION}\n${stage.kind} ${stage.tracking || ''} fps ${stats.fps.toFixed(0)}\nhands ${stats.hands} ${hand?.mode || ''} ${stats.ms.toFixed(0)}ms\npos ${goal.p.toArray().map(n => n.toFixed(2))} s ${goal.s.toFixed(2)}`;
}
const dbg = q.has('debug') ? ui.appendChild(Object.assign(document.createElement('div'), { className: 'dbg' })) : null;

// ---------- starting ----------
const freshCanvas = () => { const old = document.getElementById('view'), c = document.createElement('canvas'); c.id = 'view'; old.replaceWith(c); if (viewer) viewer.wire(c); else wireTouch(c); return c; };
function moveIn(s) { stage = s; s.scene.add(specimen.root); if (s.kind === 'room') s.scene.add(shadow); }
async function desk(withCamera) { stage?.stop(); stage = null; moveIn(await flatStage({ canvas: freshCanvas(), backdrop, withCamera, onFrame: frame, lens: !!viewer, quality: use.quality() })); if (viewer) stage.onRestore = () => viewer.wake(3000); else home(); }

// The first screen of a camera page. The top bar stays above it, with the one back button. The Viewer has none: there is nothing to ask for.
// "Look at it without the camera" is the Viewer again, so it only appears, with the reason, when the camera has failed.
const intro = document.createElement('section'); intro.className = 'start';
if (!viewing) intro.innerHTML = `<h1>${COPY.h}</h1><ol>${COPY.li.map(l => `<li>${l}</li>`).join('')}</ol><p class="err" role="alert" hidden></p><button class="go">${COPY.go}</button><button class="plain" hidden>Look at it without the camera</button>${wantsRoom ? '<p class="fine">Room tracking: XR Engine by Niantic Spatial, Inc., © 2026, all rights reserved, provided without warranty under the <a href="https://github.com/8thwall/engine/blob/main/LICENSE">XR Engine License Agreement</a>. <a href="./#credits">All credits</a></p>' : ''}`;
if (!viewing) ui.append(intro); const err = intro.querySelector('.err'), go = intro.querySelector('.go'), plain = intro.querySelector('.plain');
const WHY = {
  motion: 'Safari was told not to share motion, so it cannot tell where the phone is. Close this tab, open the link again and tap Allow.',
  NotAllowedError: 'The camera is blocked for this page. In Safari tap the page menu left of the address, then Website Settings, then Camera: Allow. Then reload.',
  nocamera: 'This browser does not give pages a camera. Open the link in Safari.', camera: 'The camera did not start. Close other apps that use it, check that Safari may use the camera, then reload.',
  engine: 'The room tracker did not start here. It needs a phone, in Safari or Chrome, with a good signal.',
};
async function loadTracker() { if (window.__hands) { trackerState = 'ready'; return; } trackerState = 'Getting hand control ready…'; try { const { createHandTracker } = await import('./handtrack.js'); tracker = await createHandTracker({ delegate: q.get('delegate')?.toUpperCase() }); trackerState = 'ready'; } catch (e) { console.error(e); trackerState = 'Hand control did not load. Touch still works.'; } }
function begin() { live = true; startedAt = performance.now(); intro.remove(); ui.classList.add('live'); navigator.wakeLock?.request('screen').catch(() => {}); }
async function start() {
  if (busy) return; busy = true; go.disabled = plain.disabled = true; go.textContent = 'Starting…'; err.hidden = true;
  try {
    if (wantsRoom) { await askMotion(); stage?.stop(); stage = null; backdrop.hidden = true; moveIn(await roomStage({ canvas: freshCanvas(), onFrame: frame, onStatus: () => {}, quality: use.quality() })); choosing(true); placeBtn.hidden = false; }
    else { await desk(true); study.showParts(); }
    begin(); if (wantsHands) loadTracker();
  } catch (e) {
    console.error(e); err.textContent = WHY[e.kind] || WHY[e.name] || WHY.camera; err.hidden = false; plain.hidden = false; backdrop.hidden = false; await desk(false);
  } finally { busy = false; go.disabled = plain.disabled = false; go.textContent = COPY.go; }
}
go?.addEventListener('click', start);
plain?.addEventListener('click', async () => { if (busy) return; busy = true; if (stage?.kind !== 'flat') await desk(false); home(); study.showParts(); begin(); trackerState = window.__hands ? 'ready' : 'Swipe to turn it, pinch to resize'; busy = false; });
document.addEventListener('visibilitychange', () => {
  if (!live || !stage) return; const drop = () => { held = null; hand = null; stats.hands = 0; gestures.reset(); };
  if (document.hidden) { drop(); stage.pause?.(); return; }
  navigator.wakeLock?.request('screen').catch(() => {}); drop();
  Promise.resolve(stage.resume?.()).then(() => { notice = ''; }).catch(() => { notice = 'The camera stopped. Reload the page to start it again.'; });
});

window.__app = { get stage() { return stage; }, goal, study, specimen, stats, get hand() { return hand; }, get held() { return held; }, get placing() { return placing; }, get viewer() { return viewer; } };
if (viewing) viewer = (await import('./viewer.js')).createViewer({ ui, study, specimen, stage: () => stage, hitAt, point });
await desk(false);
if (viewer) { study.showParts(); begin(); }
await openCard(cards.find(c => c.id === q.get('card')) || cards[0]);
