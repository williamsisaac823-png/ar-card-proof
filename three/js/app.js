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
import { page, settings, icon } from './shell.js';
import { isDressed, isPerson } from './dressed.js';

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
// Which cards are offered: those that have a model. A card whose model is not in models/index.json (yet) is left out of the row, the count and the address, here and nowhere else.
// The man, the woman and the heart hang first in the row; a page opened without ?card= still begins with the skull.
const FIRST = ['man', 'woman', 'heart'], place = c => (FIRST.indexOf(c.id) + 1 || 99);
const [all, models] = await Promise.all([fetch('data/cards.json').then(r => r.json()), fetch('models/index.json').then(r => r.ok ? r.json() : null).catch(() => null)]), cards = all.cards.filter(c => models ? models[c.id] : !FIRST.includes(c.id)).sort((a, b) => place(a) - place(b));
const specimen = createSpecimen('./models/', { tone: () => use.tone(), quality: () => use.quality() }), gestures = createGestures({ lossMs: wantsRoom ? 400 : 300 });
const goal = { p: v(), q: quat(), s: 0.8 };       // where the model should be; the picture eases toward it
let stage = null, live = false, placing = false, placed = false, onSurface = false, floor = 0, hand = null, tracker = null, trackerState = '', startedAt = 0, taught = 0, busy = false, lastDetect = 0, farSide = null;
let held = null, notice = '', lastSeen = 0, stats = { fps: 0, hands: 0, ms: 0 };
let robbed = 0; // the phone has taken the graphics memory: a timer runs until it gives it back
let seenWhole = false, wanted = '', loading = null, lastGood = null, size = mode === 'both' ? 'small' : 'true'; // size: how a person stands in the room. With your hands you hold her, so there she begins small
let viewer = null; // only on the Viewer page: it moves the picture there, instead of the easing in frame()

// What every page shares, from the one Settings sheet. Names start off here, as they always did; quality 1 is the sharpness of before.
const use = page({
  names: { first: false, set: on => study.setNames(on) },
  quality: { first: 1, set: q => { stage?.setQuality?.(q); specimen.quality(q); viewer?.wake(); } },
  tone: cards.some(c => isPerson(c.id)) ? { set: t => { specimen.tone(t).then(() => viewer?.wake()); viewer?.wake(); } } : null, // live, for whoever of the two is on show
});
const study = createStudy({
  root: ui, cards, onCard: openCard, names: use.names(), shows: id => specimen.shows(id), isOpen: () => specimen.opened, sizeOf: id => (specimen.figure?.parts.get(id)?.size || 1) * (specimen.opened && specimen.card.parts.find(p => p.id === id)?.inside ? 3 : 1), /* (what you opened the heart for is named first) */ over: () => specimen.person ? 0.12 : specimen.dressed ? 0.5 : 1,
  onNames: on => settings.set('names', on), // the Names button here is the quick switch: every page remembers it
  onPick: id => { specimen.select(id); farSide = id; if (viewer) viewer.onPick(id); else if (id) face(id); },
  onTags: on => { specimen.colours(on); viewer?.wake(); },
  onQuizPart: id => { specimen.select(id); farSide = id; if (viewer) viewer.onPick(id); else face(id); },
  namesIcon: !viewing, // in the Viewer the button sits in a row of words
});
const placeBtn = Object.assign(document.createElement('button'), { className: 'place go', textContent: 'Put it here', hidden: true });
const moveBtn = Object.assign(document.createElement('button'), { className: 'chip move', textContent: 'Move it', hidden: true });
// A person in the room: as tall as in life on the floor, or a small one for a table. Both can be tapped, and pinched in the air.
const sizeBox = Object.assign(document.createElement('div'), { className: 'size', hidden: true }); sizeBox.setAttribute('role', 'group'); sizeBox.setAttribute('aria-label', 'Size');
sizeBox.innerHTML = '<button data-size="true">True size</button><button data-size="small">Small</button>';
// The heart can be opened: one button, on every card page in the same place, the middle of the lower edge. An ordinary button, so a pinch in the air presses it too.
const openBtn = Object.assign(document.createElement('button'), { className: 'chip opener', hidden: true }), stillness = matchMedia('(prefers-reduced-motion: reduce)');
ui.append(placeBtn, moveBtn, sizeBox, openBtn);
const air = [0, 1].map(() => { const d = document.createElement('div'); d.className = 'air'; d.hidden = true; ui.append(d); return d; });

// a soft shadow makes it sit on the table instead of hovering over the picture
const shadow = groundShadow(); shadow.visible = false;

// Its words come from the card. A heart always comes closed; while it is on show it stays as the student left it, through notes, quiz and Reset.
function openWord() { const c = specimen.card, on = specimen.opened, t = !specimen.canOpen ? '' : on ? c.open.label.replace(/^Open/, 'Close') : c.open.label; if (openBtn.hidden !== !t) openBtn.hidden = !t; if (t && openBtn.textContent !== t) openBtn.innerHTML = icon(on ? 'close' : 'heart') + t; }
openBtn.addEventListener('click', () => {
  if (!specimen.canOpen) return; const on = !specimen.opened; specimen.open(on, stillness.matches); openWord(); study.changed();
  if (viewer) viewer.opened(); else if (!held && !study.selected) look();
});
// The heart turns to where it is seen best: open, from a little above; closed, as it came. In the room that counts from where you stand, so it leans toward you only as far as you do not look down on it already.
function look() {
  if (stage?.kind === 'flat') { const p = goal.p.clone(), s = goal.s; home(); goal.p.copy(p); goal.s = s; return; }
  const v = specimen.startView, rad = Math.PI / 180; stage.camera.getWorldPosition(A); D.copy(A).sub(goal.p); const high = Math.atan2(D.y, Math.hypot(D.x, D.z)), lean = specimen.opened ? clamp(v.pitch * rad - high, 0, 0.6) : 0;
  Q.setFromAxisAngle(UP, turnTo(goal.p)); goal.q.copy(Q).multiply(quat().setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean)).multiply(quat().setFromAxisAngle(UP, specimen.opened ? -v.yaw * rad : 0.3));
}

async function openCard(card) {
  if (loading?.on === card) return; // it is on its way already: chosen once more it goes on where it is, not back to 0 %
  const before = specimen.card, was = isPerson(lastGood?.id), dressed = isDressed(wanted = card.id), name = `the ${card.title.toLowerCase()}`, mine = loading = { on: card }; notice = '';
  const bare = () => { if (!specimen.card) study.coming(card); }; bare(); // nothing on the screen (the first card, or the one before has made room): the bar names the one that is coming
  const slow = dressed ? 0 : setTimeout(() => { notice = `Loading ${card.title}…`; }, 250), say = v => { if (loading !== mine) return; viewer?.wake(400); notice = v < 0.8 ? `Loading ${name}: ${5 * Math.round(v / 0.8 * 20)}%` : `Getting ${name} ready…`; if (v >= 0.8) bare(); }; // (only the newest load may say something)
  const failed = () => { notice = 'That model did not load. Check your signal and pick the card again.'; if (!specimen.card) study.coming(null); setTimeout(() => { if (loading === mine && specimen.card) notice = ''; }, 6000); }; // (with nothing on the screen the words stay)
  try { if (dressed && before !== card) say(0); if (!await specimen.load(card, { progress: say })) return; notice = ''; study.setCard(card); farSide = null; lastGood = card; openWord(); } // the names change only when the model has
  catch (e) { console.error(e); if (!specimen.card && lastGood && lastGood !== card) await openCard(lastGood); /* the card before had already made room: it comes back */ if (loading?.on && loading !== mine) return; /* (another one was picked meanwhile) */ loading = mine; failed(); return; }
  finally { clearTimeout(slow); mine.on = null; }
  if (viewer) { viewer.cardChanged(); const u = new URL(location.href); u.searchParams.set('card', card.id); history.replaceState(null, '', u); } // a reload comes back to this card
  else if (stage?.kind === 'room') await inRoom(was); else home();
}
const SMALL = 0.38; // a person for a table, metres tall
// Another card has come while the room was running. A person has two sizes of her own; every other card is sized by eye, from how far away it stands.
async function inRoom(was) {
  if (specimen.person && !stage.metres) { // true size needs real metres, which this room does not count in: it starts anew, and the spot is chosen again
    try { await enterRoom(true); } catch (e) { console.error(e); await desk(false); backdrop.hidden = false; choosing(false); placeBtn.hidden = moveBtn.hidden = true; notice = WHY[e.kind] || WHY[e.name] || WHY.camera; } return;
  }
  if (specimen.person) { if (!was || goal.s > 1) resize(size); upright(); } else if (was) goal.s = clamp(0.42 * stage.camera.getWorldPosition(A).distanceTo(goal.p), 0.15, 1.2);
  if (placed && onSurface) goal.p.y = floor + specimen.height() * goal.s / 2;
}
const scaleOf = s => s === 'true' ? specimen.metres : SMALL, turnTo = p => Math.atan2(A.x - p.x, A.z - p.z); // (A: where the phone is)
function upright() { stage.camera.getWorldPosition(A); goal.q.setFromAxisAngle(UP, turnTo(goal.p)); } // standing, facing you
function resize(s) { size = s; goal.s = scaleOf(s); }
// "True size" or "Small". Where she stands on the floor she grows or shrinks on the spot, feet where they are. From a table, or out of the air, true size needs a new spot on the floor.
sizeBox.addEventListener('click', e => {
  const s = e.target.closest('button')?.dataset.size; if (!s || !specimen.person) return; study.close(); held = null; if (placing) { size = s; return; }
  stage.camera.getWorldPosition(A); const near = Math.hypot(A.x - goal.p.x, A.z - goal.p.z) < 1.2; if (s === 'true' && (!onSurface || floor > 0.12 || near)) { size = s; moveBtn.click(); return; }
  resize(s); if (onSurface) goal.p.y = floor + specimen.height() * goal.s / 2;
});
function home() {
  const h = 2 * 3.2 * Math.tan(18 * Math.PI / 180), w = h * innerWidth / innerHeight;
  goal.p.set(0, 0.02, 0); const sv = specimen.startView, rad = Math.PI / 180;
  goal.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), sv ? sv.pitch * rad : 0).multiply(Q.setFromAxisAngle(UP, sv ? -sv.yaw * rad : specimen.person ? 0.15 : 0.35)); goal.s = Math.min(0.64 * w / specimen.width(), 0.54 * h / specimen.height(), 1.3);
}
// Flat versions turn the model to show the chosen part. In the room you walk round instead.
function face(id) {
  if (stage?.kind !== 'flat' || held) return; const n = specimen.anchorNormal(id); if (!n) return;
  if (specimen.anchor(id, A, N) && N.z > 0.45 && !(specimen.dressed && hidden(id))) return; // (in the heart, or behind an arm, a part can face you from behind another one)
  const v = specimen.bestView(id), rad = Math.PI / 180; if (v) { goal.q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), v.pitch * rad).multiply(Q.setFromAxisAngle(UP, -v.yaw * rad)); return; }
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

// The heart is full of things that lie behind each other. The Viewer looks for a better spot for a covered name (viewer.js); on the other pages, where the picture never rests, one part a picture is asked in turn whether its spot is in sight. One that is not has no name just then.
const behind = new Set(); let turn = 0;
function hidden(id) { if (!specimen.anchor(id, A, N)) return false; const s = toScreen(A), h = hitAt(s.x, s.y); return !!h && h.point.distanceTo(A) > 0.04 * specimen.root.scale.x; }
function lookBehind() {
  if (!specimen.canOpen || !(study.tagsOn || study.selected)) { behind.clear(); return; } const list = specimen.card.parts, picks = [list[turn++ % list.length].id]; if (study.selected) picks.push(study.selected);
  for (const id of picks) { const a = point(id); if (a && a.facing > 0 && specimen.shows(id) && hidden(id)) behind.add(id); else behind.delete(id); }
}
const named = id => { const a = point(id); if (a && behind.has(id)) a.facing = -1; return a; };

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
  for (const p of specimen.card.parts) if (p.landmark && specimen.shows(p.id)) { const a = point(p.id); if (a && a.facing > 0 && Math.hypot(a.x - x, a.y - y) < 20) best = p.id; }
  if (study.quizzing) return; if (best) study.note(best); else if (!h && study.selected) study.close();
}
function wireTouch(canvas) {
  const pts = new Map(); let moved = 0, two = null;
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture?.(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) moved = 0; else moved = 99; two = null; });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (placing || held || !live) return;
    if (pts.size === 1 && moved > 8) { goal.q.premultiply(Q.setFromAxisAngle(UP, dx * 0.011)); if (!standing()) { D.set(1, 0, 0).applyQuaternion(stage.camera.quaternion); goal.q.premultiply(Q.setFromAxisAngle(D, dy * 0.008)); } }
    if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (two) { const s = clamp(goal.s * d / two, 0.1, 6); if (onSurface && placed) goal.p.y += specimen.height() * (s - goal.s) / 2; goal.s = s; } two = d; }
  });
  const up = e => { const was = pts.delete(e.pointerId); two = null; if (was && e.type === 'pointerup' && pts.size === 0 && moved < 9 && live && !placing) pickAt(e.clientX, e.clientY); };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}

// ---------- room: choosing the spot ----------
const standing = () => specimen.person && stage?.kind === 'room' && onSurface; // a person on the floor or a table: feet down, whatever you do
// While the spot is being chosen "Put it here" is the one main button: the page hides Quiz for that moment (#ui.placing in cards.css).
const choosing = on => { placing = on; ui.classList.toggle('placing', on); };
placeBtn.addEventListener('click', () => { if (!placing) return; choosing(false); placed = true; placeBtn.hidden = true; moveBtn.hidden = false; study.showParts(); });
moveBtn.addEventListener('click', () => { study.close(); choosing(true); placed = false; placeBtn.hidden = false; moveBtn.hidden = true; });
function aimAtSurface() {
  const cam = stage.camera; cam.getWorldPosition(A); cam.getWorldDirection(D);
  floor += ((stage.surfaceHeight?.(performance.now()) || 0) - floor) * 0.12; if (floor < 0.02) floor = 0;
  if (specimen.person && size === 'true') { // as tall as in life, she always stands on the floor: where you point, but no nearer than you would stand to somebody, and no further than a few steps
    let flat = Math.hypot(D.x, D.z), far = D.y < -0.1 ? clamp(-A.y / D.y * flat, 1.5, 3) : 3; if (flat < 0.1) { D.set(0, 1, 0).applyQuaternion(cam.quaternion); flat = Math.hypot(D.x, D.z) || 1; } // (looking straight down: ahead is where the top of the phone points)
    floor = 0; onSurface = true; goal.s = scaleOf('true'); goal.p.set(A.x + D.x / flat * far, specimen.height() * goal.s / 2, A.z + D.z / flat * far); goal.q.setFromAxisAngle(UP, turnTo(goal.p)); return;
  }
  const t = D.y < -0.1 && A.y - floor > 0.1 ? (floor - A.y) / D.y : Infinity; onSurface = t < 7; const dist = onSurface ? Math.max(0.6, t) : specimen.person ? 0.9 : 2;
  goal.s = specimen.person ? SMALL : 0.42 * dist; goal.p.copy(A).addScaledVector(D, dist); if (onSurface) goal.p.y = floor + specimen.height() * goal.s / 2;
  goal.q.setFromAxisAngle(UP, turnTo(goal.p) + (specimen.person ? 0 : 0.3));
}

// The two sizes show only where they mean something: a person in the room. Pressed is the one she has now; pinched to another size, neither is.
function showSize() {
  const on = specimen.person && stage.kind === 'room'; if (sizeBox.hidden === on) sizeBox.hidden = !on; if (!on) return;
  for (const b of sizeBox.children) { const is = String(b.dataset.size === size && Math.abs(goal.s / scaleOf(size) - 1) < 0.02); if (b.getAttribute('aria-pressed') !== is) b.setAttribute('aria-pressed', is); }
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
    const cam = stage.camera; held = { p: goal.p.clone().applyMatrix4(cam.matrixWorldInverse), q: cam.quaternion.clone().invert().multiply(goal.q), s: goal.s, t: now, came: 0, x: out.cursors.find(c => c.state === 'holding')?.x, y: out.cursors.find(c => c.state === 'holding')?.y, far: 0 };
    if (specimen.person && stage.kind === 'room' && goal.s > 0.8) { // nobody lifts a grown person: she comes to the hand, small enough to hold, and there she stays small
      const P = cam.projectionMatrix.elements, z = 0.75; size = 'small'; held.s = SMALL; held.came = now; held.p.set(((held.x ?? innerWidth / 2) / innerWidth * 2 - 1) * z / P[0], (1 - (held.y ?? innerHeight / 2) / innerHeight * 2) * z / P[5], -z);
    }
  }
  if (held) {
    const d = out.delta; held.d = { dx: d.dx, dy: d.dy, scale: d.scale, r: (held.d?.r || quat()).copy(d.rotation) }; held.far = Math.max(held.far, Math.hypot(d.dx, d.dy));
    if (now - held.t > 500) { taught |= 1; if (2 * Math.acos(clamp(Math.abs(d.rotation.w), 0, 1)) > 0.5) taught |= 2; if (Math.abs(Math.log(d.scale || 1)) > 0.18) taught |= 4; }
  }
  if (out.end && held) { const h = held; follow(); held = null; if (stage.kind === 'room') { onSurface = false; if (specimen.person) setDown(); } if (now - h.t < 380 && h.far < 14 && h.x != null) pickAt(h.x, h.y); }
}
// While it is held it moves with the phone too, like something in your hand. Let go and it belongs to the room again.
function follow() {
  if (!held?.d) return; const cam = stage.camera, P = cam.projectionMatrix.elements, z = -held.p.z, d = held.d;
  goal.p.set(held.p.x + d.dx / (innerWidth / 2) * z / P[0], held.p.y - d.dy / (innerHeight / 2) * z / P[5], held.p.z).applyMatrix4(cam.matrixWorld);
  goal.q.copy(cam.quaternion).multiply(d.r).multiply(held.q); goal.s = clamp(held.s * d.scale, 0.12, stage.kind === 'flat' && !specimen.person ? 3 : 6); // (a person is made of small things: big enough for a face)
}
// Let go close above the floor or the table, a person is put down: upright, feet on it. Anywhere else she stays in the air, as every card does.
function setDown() {
  const low = goal.p.y - specimen.height() * goal.s / 2; if (Math.abs(low - floor) > 0.15) return; onSurface = true; goal.p.y = floor + specimen.height() * goal.s / 2;
  D.set(0, 0, 1).applyQuaternion(goal.q); goal.q.setFromAxisAngle(UP, Math.hypot(D.x, D.z) > 0.2 ? Math.atan2(D.x, D.z) : turnTo(goal.p));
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
    if (standing() && size === 'true' && !seenWhole) { if (m.top < 60) return 'Raise your phone to see the whole person'; seenWhole = true; } // (you were looking at the floor, to choose the spot)
    if (farSide && (point(farSide)?.facing ?? 1) < -0.15) return 'That part is on the far side. Walk around it';
    if (farSide && specimen.dressed && !placing) { const a = point(farSide); if (a && a.y > innerHeight - study.covered() - 12) return 'Point your phone lower to see the part'; if (behind.has(farSide)) return 'Behind another part: walk around it'; } // (their notes are tall, and in the room the picture cannot make way)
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
  if (robbed) { study.blank(true); study.coach(notice); return false; }
  const cam = stage.camera; viewer.step(dt, now); specimen.update(dt); study.blank(!specimen.card); study.coach(notice || viewer.advice(now));
  if (!viewer.awake(now)) return false;
  cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (specimen.card && study.layout(point, middle().x, dt, viewer.low)) viewer.wake(150);
  if (dbg) dbg.textContent = `${VERSION}\nfps ${stats.fps.toFixed(0)}  zoom ${viewer.pose.zoom.toFixed(2)}  ${viewer.orbit.mode}`;
}
function frame(dt, now) {
  if (!stage?.camera) return; stats.fps += ((dt ? 1 / dt : 0) - stats.fps) * 0.05;
  if (viewer) return viewFrame(dt, now);
  study.blank(!specimen.card || !!robbed); if (live && !specimen.card) { study.coach(notice); study.el.parts.style.visibility = 'hidden'; } // one card has made room, the next is being unpacked: only the line of help has something to say
  const cam = stage.camera, r = specimen.root; cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  if (!live) goal.q.premultiply(Q.setFromAxisAngle(UP, dt * 0.35));
  if (live && placing) { aimAtSurface(); placeBtn.disabled = stage.tracking !== 'NORMAL' && now - startedAt < 6000; }
  if (live && wantsHands) useHands(now);
  if (held) follow();
  const f = 1 - Math.exp(-dt / (held ? now - held.came < 500 ? 0.1 : 0.02 : 0.08)); // held: the hand control has smoothed it already, so stay close behind the hand (but one who comes from the floor takes half a second)
   r.position.lerp(goal.p, f); r.quaternion.slerp(goal.q, f); r.scale.setScalar(r.scale.x + (goal.s - r.scale.x) * f); r.updateMatrixWorld(true);
  specimen.update(dt); if (!live || !specimen.card) return;
  const lift = r.position.y - specimen.height() * r.scale.x / 2 - floor; shadow.visible = stage.kind === 'room' && lift < 1.2 && !specimen.person; if (specimen.person) specimen.ground(standing() && !held && lift < 0.03); // (she brings her own, the shape of her feet)
  if (shadow.visible) { shadow.position.set(r.position.x, floor + 0.004, r.position.z); shadow.scale.setScalar(r.scale.x * (specimen.width() * 1.5 + Math.max(0, lift))); shadow.material.opacity = clamp(1 - lift / 1.2, 0, 1); }
  const m = middle(), b = study.el.parts, off = placing || m.behind || study.covered() > 0;
  b.style.visibility = off ? 'hidden' : 'visible'; if (!off && (standing() || (specimen.canOpen && stage.kind === 'room')) && !moveBtn.hidden) { const u = moveBtn.getBoundingClientRect(); b.style.transform = `translate(${u.right - b.offsetWidth}px,${u.top - b.offsetHeight - 10}px)`; } // (over the head of a person as tall as you, there is no room: it would lie on the face; over the heart it would lie on the great vessels)
  else if (!off) b.style.transform = `translate(${clamp(m.x, 70, innerWidth - 70) - b.offsetWidth / 2}px,${clamp(m.top - 62, 116, innerHeight - study.covered() - 60)}px)`;
  if (stage.kind === 'flat') stage.covered = study.covered();
  moveBtn.style.visibility = sizeBox.style.visibility = openBtn.style.visibility = study.covered() ? 'hidden' : 'visible'; showSize();
  if (placing) study.el.lines.getContext('2d').clearRect(0, 0, 9999, 9999); study.el.tags.style.visibility = placing ? 'hidden' : 'visible'; lookBehind(); if (!placing) study.layout(named, m.x, dt);
  if (wantsHands) drawAir(); study.coach(advice(m, now));
  if (dbg) dbg.textContent = `${VERSION}\n${stage.kind} ${stage.tracking || ''} fps ${stats.fps.toFixed(0)}\nhands ${stats.hands} ${hand?.mode || ''} ${stats.ms.toFixed(0)}ms\npos ${goal.p.toArray().map(n => n.toFixed(2))} s ${goal.s.toFixed(2)}`;
}
const dbg = q.has('debug') ? ui.appendChild(Object.assign(document.createElement('div'), { className: 'dbg' })) : null;

// ---------- starting ----------
const freshCanvas = () => { const old = document.getElementById('view'), c = document.createElement('canvas'); c.id = 'view'; old.replaceWith(c); if (viewer) viewer.wire(c); else wireTouch(c); return c; };
function moveIn(s) { stage = s; s.scene.add(specimen.root); specimen.stand(s); if (s.kind === 'room') s.scene.add(shadow); }
function moveOut() { if (!stage) return; clearTimeout(robbed); robbed = 0; specimen.stand(null); stage.stop(); stage = null; }
async function enterRoom(metres) {
  moveOut(); backdrop.hidden = true; held = null; placed = false; startedAt = performance.now(); moveIn(await roomStage({ canvas: freshCanvas(), onFrame: frame, onStatus: () => {}, quality: use.quality(), metres }));
  stage.onLost = () => { notice = 'The phone took back its graphics memory. Reload the page to go on.'; };
  choosing(true); placeBtn.hidden = false; moveBtn.hidden = true;
}
// The phone takes the graphics memory when it is short of it, and nearly always gives it back within a moment.
function memoryGone() { notice = 'The phone took back its graphics memory. Drawing again…'; clearTimeout(robbed); robbed = setTimeout(() => { notice = 'The phone is short of graphics memory. Close other tabs, then reload the page.'; }, 8000); }
function memoryBack() { if (robbed) notice = ''; clearTimeout(robbed); robbed = 0; specimen.relight(); viewer?.wake(3000); }
async function desk(withCamera) { moveOut(); moveIn(await flatStage({ canvas: freshCanvas(), backdrop, withCamera, onFrame: frame, lens: !!viewer, quality: use.quality() })); stage.onRestore = memoryBack; stage.onLost = memoryGone; if (!viewer) home(); }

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
    if (wantsRoom) { await askMotion(); await enterRoom(isPerson(wanted)); } // (she may still be on her way)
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
if (viewing) viewer = (await import('./viewer.js')).createViewer({ ui, study, openBtn, specimen, stage: () => stage, hitAt, point });
await desk(false);
if (viewer) { study.showParts(); begin(); }
await openCard(cards.find(c => c.id === q.get('card')) || cards.find(c => !FIRST.includes(c.id)) || cards[0]);
