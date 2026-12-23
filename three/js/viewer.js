// The Viewer page: the model on a dark studio background, no camera. Drag to turn, pinch to zoom, two fingers to slide, tap a part.
// orbit.js decides what the fingers mean (and is tested on its own in node). This file connects it to the page:
// the pointer events, the lens on the camera, the buttons, the keyboard and the three hints.
import * as THREE from 'three';
import { createOrbit, shownAt, angles, TUNING } from './orbit.js';

const KEY = 'ar-cards-viewer-hints-v1', RAD = Math.PI / 180, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const HINT = { 1: 'Drag to turn it', 2: 'Pinch, or tap +, to zoom in', 4: 'Tap a part to learn it' };
// [spin, tilt]. "Left" shows the body's own left side, the way an anatomy book means it.
const VIEWS = { front: [0, 0], back: [Math.PI, 0], left: [-Math.PI / 2, 0], right: [Math.PI / 2, 0], top: [0, Math.PI / 2] };
const MAX_ZOOM = 6;     // times the fitted size; past this the picture on the model has run out of detail
const HOME_SPIN = 0.35; // the first look is a little from the side, so the model reads as solid
const $ = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// stage(): the stage in use.  hitAt(x, y): what is drawn under that pixel, { part, point } or null.  point(id): where a part's label spot is on screen.
export function createViewer({ ui, study, specimen, stage, hitAt, point }) {
  const orbit = createOrbit(), homeQ = new THREE.Quaternion();
  const pose = { q: new THREE.Quaternion(), zoom: 1, x: 0, y: 0 };  // where the fingers and the buttons have put the view
  const shown = { zoom: 1, x: 0, y: 0 }, turn = { spin: 0, tilt: 0 }; // the lens and the turn as drawn: they ease toward the pose
  const view = { w: 1, h: 1, F: 1, dist: 3.2, p: new THREE.Vector3(), s: 1, points: null, surface: null, part: null, max: MAX_ZOOM, still: false, x0: 0, y0: 0, x1: 1, y1: 1 };
  const Q = new THREE.Quaternion(), O = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), partAt = new THREE.Vector3(), S = { x: 0, y: 0, d: 1 }, hl = { zoom: 1, x: 0, y: 0 }, ray = new THREE.Raycaster();
  const travel = new Map(), put = { zoom: 0, x: 0, y: 0, w: 0, h: 0 }, home = [0, 0];
  let homing = true;                          // the lens shows the whole model, and refits itself when a note opens or closes
  let lensFlying = false, turnFlying = false; // the page (not a finger) has set a new lens or turn, and the picture is on its way there
  let awakeUntil = 0, holdUntil = 0, quietUntil = 0, ensureAt = 0, tidyAt = 0, freeWas = '', tapping = false, current = null, lastTap = null, framed = null, noClickUntil = 0, low = 84;
  let known = 0, skipped = 0, hint = { id: 0, since: 0 };
  try { known = +localStorage.getItem(KEY) || 0; } catch {}
  const learn = bit => { if (known & bit) return; known |= bit; try { localStorage.setItem(KEY, known); } catch {} };
  const wake = (ms = 1500) => { awakeUntil = Math.max(awakeUntil, performance.now() + ms); };

  const bar = $(`<nav class="bar" aria-label="Move the model"><button data-v="views" aria-expanded="false">View</button><button data-v="out" aria-label="Zoom out">&#8722;</button><button data-v="in" aria-label="Zoom in">+</button><button data-v="reset" disabled>Reset</button></nav>`);
  const views = $(`<div class="views" role="group" aria-label="Look from" hidden>${Object.keys(VIEWS).map(k => `<button data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>`);
  ui.append(views, bar); bar.prepend(study.el.parts); const resetBtn = bar.querySelector('[data-v=reset]'), viewsBtn = bar.querySelector('[data-v=views]');
  const showViews = on => { if (views.hidden === !on) return; views.hidden = !on; viewsBtn.setAttribute('aria-expanded', on); };

  // The screen, the camera and the model as orbit.js wants them. The free part of the screen is what the top bar, the buttons and an open note leave.
  function measure() {
    const W = innerWidth, H = innerHeight, tall = 2 * view.dist * Math.tan(18 * RAD), wide = tall * W / H;
    view.w = W; view.h = H; view.F = H / 2 / Math.tan(18 * RAD);
    view.s = Math.min(0.64 * wide / specimen.width(), 0.54 * tall / specimen.height(), 1.3);
    const sh = study.el.sheet.hidden ? null : study.el.sheet.getBoundingClientRect(), beside = !!sh && sh.left > W * 0.35; // on a wide screen the note sits beside the model, not under it
    low = H - bar.getBoundingClientRect().top;
    view.x0 = 0; view.x1 = beside ? sh.left - 8 : W; view.y0 = study.el.top.getBoundingClientRect().bottom + 6;
    view.y1 = Math.max(view.y0 + 120, Math.min(H - low, sh && !beside ? sh.top : H));
    const is = [W, H, view.x1, view.y0, view.y1].join(); if (is !== freeWas) { freeWas = is; tidyAt = performance.now() + 380; } // a note opened or closed, or the phone was turned
  }
  // The whole model, in the middle of the free part of the screen; smaller when a note leaves little room.
  const homeLens = () => { hl.zoom = clamp(Math.min(1.45 * (view.y1 - view.y0) / view.h, 1.4 * (view.x1 - view.x0) / view.w), TUNING.minZoom, 1); hl.x = (view.x0 + view.x1) / 2 - view.w / 2; hl.y = (view.y0 + view.y1) / 2 - view.h / 2; return hl; };
  // The point of the model under a pixel, as the pose has it (the picture may still be on its way there).
  view.surface = (x, y) => {
    const r = specimen.root; if (!specimen.card) return null;
    Q.copy(pose.q).invert(); O.set(0, 0, view.dist).sub(view.p).applyQuaternion(Q).divideScalar(view.s);
    D.set((x - pose.x - view.w / 2) / pose.zoom / view.F, -(y - pose.y - view.h / 2) / pose.zoom / view.F, -1).applyQuaternion(Q);
    ray.set(O.applyMatrix4(r.matrixWorld), D.transformDirection(r.matrixWorld)); const h = specimen.pick(ray); return h ? r.worldToLocal(h.point) : null;
  };

  function goHome(andTurn) { homing = true; holdUntil = 0; framed = null; lensFlying = true; if (andTurn) { pose.q.copy(homeQ); turnFlying = true; } wake(); }
  // Bring a part that was chosen from a list round to the front, as the other pages do. A part tapped on the model stays where it is.
  function face(id) {
    const n = specimen.anchorNormal(id); if (!n || N.fromArray(n).applyQuaternion(pose.q).z > 0.45) return;
    pose.q.setFromAxisAngle(X, clamp(Math.atan2(n[1], Math.hypot(n[0], n[2])), -0.9, 0.9) * 0.8).multiply(Q.setFromAxisAngle(Y, -Math.atan2(n[0], n[2]) * 0.85)); turnFlying = true;
  }
  // The chosen part must not sit under the note or off the screen. (When the whole model is shown it never does.)
  function ensure() {
    if (!current || homing || orbit.touching || !specimen.local(current, partAt)) return; measure(); shownAt(view, pose, partAt, S); const m = 36;
    if (S.x < view.x0 + m || S.x > view.x1 - m || S.y < view.y0 + m || S.y > view.y1 - m) { orbit.focus(view, pose, { point: partAt }); lensFlying = true; wake(); }
  }
  // Something the page does to the view (a button, a key): if it changed the lens, the lens is no longer "the whole model".
  function act(move) { const z = pose.zoom, x = pose.x, y = pose.y; measure(); move(); if (pose.zoom !== z || pose.x !== x || pose.y !== y) { homing = false; lensFlying = true; } wake(); }
  const zoom = k => act(() => { orbit.zoomBy(k, view, pose); learn(2); });

  function tap(x, y, now) {
    if (study.deckOpen || !specimen.card) return; const h = hitAt(x, y); let best = h?.part || null;
    for (const p of specimen.card.parts) if (p.landmark) { const a = point(p.id); if (a && a.facing > 0 && Math.hypot(a.x - x, a.y - y) < 20) best = p.id; }
    for (const r of best ? [] : [12, 22]) for (let i = 0; i < 8 && !best; i++) best = hitAt(x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4))?.part || null; // a fingertip hides a small part: look round the tap
    lastTap = { part: best, onModel: !!h, t: now }; if (study.quizzing) return;
    if (best) { // a second tap may be coming: until that is clear the picture holds still, and the note that just opened under the finger lets the tap through
      holdUntil = quietUntil = now + 340; tapping = true; study.note(best); tapping = false; study.el.sheet.style.pointerEvents = 'none';
    } else if (!h && study.selected) study.close();
  }
  // Twice on a part: show that part, filling the free screen. Twice on it again, or beside the model: the whole model again.
  function double(x, y, now) {
    if (study.deckOpen || !specimen.card) return; measure(); wake();
    const t = lastTap && now - lastTap.t < 800 ? lastTap : null, part = study.quizzing ? null : t?.part;
    if (part) {
      if (framed?.id === part && Math.abs(Math.log(pose.zoom / framed.zoom)) < 0.05 && Math.hypot(pose.x - framed.x, pose.y - framed.y) < 24) return goHome(false);
      const e = specimen.extent(part); if (!e) return; orbit.focus(view, pose, { point: e.centre, half: e.half, radius: e.radius });
      framed = { id: part, zoom: pose.zoom, x: pose.x, y: pose.y }; homing = false; lensFlying = true; ensureAt = 0; return;
    }
    if ((t && !t.onModel) || pose.zoom > view.max * 0.85) return goHome(false);
    orbit.zoomBy(2, view, pose, x, y); homing = false; lensFlying = true;
  }

  // ---------- fingers, mouse, keys ----------
  const stamp = e => { const n = performance.now(); return e.timeStamp > 0 && Math.abs(e.timeStamp - n) < 2000 ? e.timeStamp : n; }; // old browsers stamp events with the date
  function down(e, quiet) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    orbit.pointer('down', e.pointerId, e.clientX, e.clientY, stamp(e), { quiet, primary: e.isPrimary, pan: e.pointerType === 'mouse' && (e.button !== 0 || e.shiftKey) });
    travel.set(e.pointerId, [e.clientX, e.clientY, 0]); wake();
  }
  // A finger belongs to whatever it first touched, so its moves are heard on the window: a drag that starts on a name tag turns the model too.
  addEventListener('pointermove', e => { const t = travel.get(e.pointerId); if (!t) return; t[2] = Math.max(t[2], Math.hypot(e.clientX - t[0], e.clientY - t[1])); orbit.pointer('move', e.pointerId, e.clientX, e.clientY, stamp(e)); wake(); });
  const end = kind => e => { const t = travel.get(e.pointerId); if (!t) return; travel.delete(e.pointerId); if (t[2] > TUNING.tapMove) noClickUntil = performance.now() + 80; orbit.pointer(kind, e.pointerId, e.clientX, e.clientY, stamp(e)); wake(); };
  addEventListener('pointerup', end('up')); addEventListener('pointercancel', end('cancel')); addEventListener('lostpointercapture', end('cancel')); // any of the three ends a touch; being told twice is harmless
  const letGo = () => { orbit.stop(); travel.clear(); wake(); };
  addEventListener('blur', letGo); addEventListener('pagehide', letGo); document.addEventListener('visibilitychange', letGo); addEventListener('resize', () => wake());
  addEventListener('pageshow', e => { if (e.persisted) location.reload(); }); // back from another page: the 3D picture may be gone, so start clean (the card is in the address)
  study.el.tags.addEventListener('pointerdown', e => { if (e.target.closest('.tag')) down(e, true); });
  ui.addEventListener('click', e => { wake(); if (performance.now() < noClickUntil) { e.stopPropagation(); e.preventDefault(); } }, true); // the end of a drag is not a press on what it ended over
  ui.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b || b.disabled) return; const v = b.dataset.v;
    if (v === 'in') zoom(1.5); else if (v === 'out') zoom(1 / 1.5); else if (v === 'reset') { goHome(true); showViews(false); }
    else if (v === 'views') { showViews(views.hidden); wake(); }
    else if (VIEWS[v]) { goHome(false); pose.q.setFromAxisAngle(X, VIEWS[v][1]).multiply(Q.setFromAxisAngle(Y, VIEWS[v][0])); turnFlying = true; } // the whole model from that side: zoomed in on the feet, "top" would leave an empty screen
  });
  function key(e) {
    const a = 15 * RAD, way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (way && e.shiftKey) act(() => orbit.slideBy(way[0] * 40, way[1] * 40, view, pose));
    else if (way) { act(() => orbit.turnBy(way[0] * a, way[1] * a, view, pose)); turnFlying = true; }
    else if (e.key === '+' || e.key === '=') zoom(1.5); else if (e.key === '-' || e.key === '_') zoom(1 / 1.5);
    else if (e.key === '0' || e.key === 'Home') goHome(true); else if (e.key === 'Escape') { showViews(false); study.close(); } else return;
    e.preventDefault();
  }
  const mq = matchMedia('(prefers-reduced-motion: reduce)'); view.still = mq.matches; mq.addEventListener?.('change', () => { view.still = mq.matches; });

  return {
    orbit, pose, shown, view, wake, get homing() { return homing; }, get flying() { return lensFlying || turnFlying; }, get low() { return low; },
    awake: now => now < awakeUntil,
    wire(canvas) {
      canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
      canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { try { canvas.setPointerCapture(e.pointerId); } catch {} } showViews(false); down(e, false); });
      canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); // iPhones show their magnifier on a tap-then-hold unless the touch is taken here; taps come from pointer events
      canvas.addEventListener('contextmenu', e => e.preventDefault());
      canvas.addEventListener('wheel', e => { e.preventDefault(); orbit.wheel(e.clientX, e.clientY, e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 4 : 1)); wake(); }, { passive: false });
      canvas.addEventListener('keydown', key);
    },
    // A new card: the whole model, a little from the side, at once.
    cardChanged() {
      const sv = specimen.startView, c = specimen.card; homeQ.setFromAxisAngle(X, sv ? sv.pitch * RAD : 0).multiply(Q.setFromAxisAngle(Y, sv ? -sv.yaw * RAD : HOME_SPIN));
      orbit.stop(); travel.clear(); view.points = specimen.points(); measure(); homeLens(); pose.q.copy(homeQ); [home[0], home[1]] = [turn.spin, turn.tilt] = angles(homeQ); pose.zoom = shown.zoom = hl.zoom; pose.x = shown.x = hl.x; pose.y = shown.y = hl.y;
      homing = true; lensFlying = turnFlying = false; framed = lastTap = current = view.part = null; ensureAt = holdUntil = tidyAt = 0; put.w = 0;
      stage()?.canvas.setAttribute('aria-label', c ? `3D model: ${c.title}. Drag to turn it, pinch to zoom in. The buttons at the bottom of the page do the same.` : '3D model');
      wake(3000);
    },
    // The study panel chose a part (or none): from a tap on the model, a name tag, the Next button or the quiz.
    onPick(id) {
      current = id; view.part = id ? specimen.local(id, new THREE.Vector3()) : null; wake(); if (!id) { ensureAt = 0; return; }
      showViews(false); if (!study.quizzing) learn(4);
      if (!tapping) face(id); ensureAt = performance.now() + (tapping ? 360 : 80);
    },
    // Once a picture, before anything is measured or drawn. True while something is still moving.
    step(dt, now) {
      const cam = stage().camera, r = specimen.root; if (now < awakeUntil || orbit.touching) measure();
      if (quietUntil && now >= quietUntil) { quietUntil = 0; study.el.sheet.style.pointerEvents = ''; }
      // a finger that starts to move the model takes over from whatever the page was doing, from what is on screen now
      const m = orbit.mode;
      if (turnFlying && m === 'turn') { pose.q.copy(r.quaternion); turnFlying = false; }
      if (lensFlying && (m === 'two' || m === 'slide' || (m === 'turn' && !homing))) { pose.zoom = shown.zoom; pose.x = shown.x; pose.y = shown.y; lensFlying = false; homing = false; }
      const z = pose.zoom, x = pose.x, y = pose.y, out = orbit.step(now, view, pose);
      if (pose.zoom !== z || pose.x !== x || pose.y !== y) homing = false; // the fingers changed the lens: it is theirs now
      if (out.tap) tap(out.tap.x, out.tap.y, now); if (out.double) double(out.double.x, out.double.y, now);
      if (homing && now >= holdUntil) { homeLens(); if (Math.abs(pose.zoom - hl.zoom) > 1e-3 || Math.abs(pose.x - hl.x) > 0.5 || Math.abs(pose.y - hl.y) > 0.5) { pose.zoom = hl.zoom; pose.x = hl.x; pose.y = hl.y; lensFlying = true; } }
      if (ensureAt && now >= ensureAt) { ensureAt = 0; ensure(); }
      if (tidyAt && now >= tidyAt && !orbit.touching) { tidyAt = 0; if (!homing && orbit.keepIn(view, pose)) { lensFlying = true; wake(); } } // less of the screen may be free now: some of the model must still be in it
      // Draw it: at once under a finger, eased when the page moved it. The turn eases as spin and tilt, so the model never leans on the way.
      const turning = orbit.mode === 'turn' || orbit.gliding, fingers = turning || orbit.mode === 'two' || orbit.mode === 'slide';
      const fT = (turning && !turnFlying) || view.still ? 1 : 1 - Math.exp(-dt / (turnFlying ? 0.13 : 0.04)), fL = (fingers && !lensFlying) || view.still ? 1 : 1 - Math.exp(-dt / (lensFlying ? 0.12 : 0.04));
      const [spin, tilt] = angles(pose.q); turn.spin += wrap(spin - turn.spin) * fT; turn.tilt += (tilt - turn.tilt) * fT;
      const turnThere = Math.abs(wrap(spin - turn.spin)) < 3e-4 && Math.abs(tilt - turn.tilt) < 3e-4;
      if (turnThere) { turn.spin = spin; turn.tilt = tilt; turnFlying = false; r.quaternion.copy(pose.q); } else r.quaternion.setFromAxisAngle(X, turn.tilt).multiply(Q.setFromAxisAngle(Y, turn.spin));
      r.position.copy(view.p); r.scale.setScalar(view.s);
      shown.zoom += (pose.zoom - shown.zoom) * fL; shown.x += (pose.x - shown.x) * fL; shown.y += (pose.y - shown.y) * fL; // all three the same way, so every point of the picture travels in a straight line
      const lensThere = Math.abs(pose.zoom - shown.zoom) < 4e-4 * pose.zoom && Math.abs(pose.x - shown.x) < 0.05 && Math.abs(pose.y - shown.y) < 0.05; if (lensThere) { shown.zoom = pose.zoom; shown.x = pose.x; shown.y = pose.y; lensFlying = false; }
      if (put.zoom !== shown.zoom || put.x !== shown.x || put.y !== shown.y || put.w !== view.w || put.h !== view.h) { // the lens: magnify about the middle, then slide
        Object.assign(put, shown, { w: view.w, h: view.h }); cam.zoom = shown.zoom;
        if (shown.x || shown.y) cam.setViewOffset(view.w, view.h, -shown.x, -shown.y, view.w, view.h); else if (cam.view?.enabled) cam.clearViewOffset(); else cam.updateProjectionMatrix();
      }
      specimen.pinSize(1 / Math.max(1, shown.zoom)); r.updateMatrixWorld(true);
      const atHome = homing && Math.abs(wrap(spin - home[0])) + Math.abs(tilt - home[1]) < 0.01; if (resetBtn.disabled !== atHome) resetBtn.disabled = atHome;
      const moving = out.active || !turnThere || !lensThere; if (moving) wake(400); return moving;
    },
    // The one line of help at the top: one move at a time, each only until it has been done once (remembered on this phone).
    advice(now) {
      if (!specimen.card || study.selected || study.quizzing || study.deckOpen) { hint.since = now; return ''; }
      if (orbit.did.turn > 60) learn(1); if (orbit.did.zoom > 0.25) learn(2);
      const todo = ~(known | skipped), id = todo & 1 ? 1 : todo & 2 ? 2 : todo & 4 ? 4 : 0; if (id !== hint.id) hint = { id, since: now };
      if (!id || now - hint.since < 900) return ''; if (now - hint.since > 10000) { skipped |= id; return ''; }
      return HINT[id];
    },
  };
}
