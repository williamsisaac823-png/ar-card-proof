// The Viewer page: the model on the film-blue page, no camera. Drag to turn, pinch to zoom, two fingers to slide, tap a part.
// orbit.js decides what the fingers mean (and is tested on its own in node). This file connects it to the page:
// the pointer events, the lens on the camera, the buttons, the keyboard and the three hints.
import * as THREE from 'three';
import { createOrbit, shownAt, angles, TUNING } from './orbit.js';

const KEY = 'ar-cards-viewer-hints-v1', RAD = Math.PI / 180, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const HINT = { 1: 'Drag to turn it', 2: 'Pinch, or tap +, to zoom in', 4: 'Tap a part to learn it' };
// [spin, tilt]. "Left" shows the body's own left side, the way an anatomy book means it.
const VIEWS = { front: [0, 0], back: [Math.PI, 0], left: [-Math.PI / 2, 0], right: [Math.PI / 2, 0], top: [0, Math.PI / 2] };
const NEAREST = 10;     // no card may be magnified further than this; each has its own limit (specimen.fit.max: 6 for the bones; past that the picture on them runs out of detail)
const HOME_SPIN = 0.35; // the first look is a little from the side, so the model reads as solid
const $ = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// stage(): the stage in use.  hitAt(x, y): what is drawn under that pixel, { part, point } or null.  point(id): where a part's label spot is on screen.
export function createViewer({ ui, study, openBtn, specimen, stage, hitAt, point }) {
  const orbit = createOrbit({ maxZoom: NEAREST }), homeQ = new THREE.Quaternion();
  const pose = { q: new THREE.Quaternion(), zoom: 1, x: 0, y: 0 };  // where the fingers and the buttons have put the view
  const shown = { zoom: 1, x: 0, y: 0 }, turn = { spin: 0, tilt: 0 }; // the lens and the turn as drawn: they ease toward the pose
  const view = { w: 1, h: 1, F: 1, dist: 3.2, p: new THREE.Vector3(), s: 1, points: null, surface: null, part: null, max: 6, still: false, x0: 0, y0: 0, x1: 1, y1: 1 };
  const Q = new THREE.Quaternion(), O = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3(), partAt = new THREE.Vector3(), S = { x: 0, y: 0, d: 1 }, hl = { zoom: 1, x: 0, y: 0 }, ray = new THREE.Raycaster();
  const travel = new Map(), put = { zoom: 0, x: 0, y: 0, w: 0, h: 0 }, home = [0, 0];
  let homing = true;                          // the lens shows the whole model, and refits itself when a note opens or closes
  let lensFlying = false, turnFlying = false; // the page (not a finger) has set a new lens or turn, and the picture is on its way there
  let awakeUntil = 0, holdUntil = 0, quietUntil = 0, ensureAt = 0, tidyAt = 0, freeWas = '', tapping = false, current = null, lastTap = null, framed = null, noClickUntil = 0, given = false, unrest = false, low = 84;
  let climbing = false, near = false, judged = null, small = false, pickedAt = null;          // near: the page itself has come closer, to a small part of a person or the heart (ensure). pickedAt: the spot that was tapped
  let known = 0, skipped = 0, hint = { id: 0, since: 0 }, said = '', waits = false;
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
    const fit = specimen.fit; view.w = W; view.h = H; view.F = fit.lens * H / 2 / Math.tan(18 * RAD); view.max = fit.max; // (a card with a longer lens is magnified by it from the start, and zoom counts from there)
    view.s = Math.min(fit.w * wide / specimen.width(), fit.h * tall / specimen.height(), 1.3 * fit.lens) / fit.lens;
    const sh = study.el.sheet.hidden ? null : study.el.sheet.getBoundingClientRect(), beside = !!sh && sh.left > W * 0.35; // on a wide screen the note sits beside the model, not under it
    low = H - (specimen.person && !views.hidden ? views : openBtn.hidden ? bar : openBtn).getBoundingClientRect().top; // (the button that opens the heart stands above the bar. A person reaches down to it: while the row of sides is there she stands above that, or it would lie on her feet)
    view.x0 = 0; view.x1 = beside ? sh.left - 8 : W; view.y0 = study.el.top.getBoundingClientRect().bottom + 6;
    view.y1 = Math.max(view.y0 + 120, Math.min(H - low, sh && !beside ? sh.top : H));
    const is = [W, H, view.x1, view.y0, view.y1].join(); if (is !== freeWas) { freeWas = is; tidyAt = performance.now() + 380; } // a note opened or closed, or the phone was turned
  }
  // The whole model, in the middle of the free part of the screen; smaller when a note leaves little room.
  const homeLens = () => { hl.zoom = clamp(Math.min((specimen.person ? 1.26 : specimen.dressed ? 1.6 : 1.45) * (view.y1 - view.y0) / view.h, 1.4 * (view.x1 - view.x0) / view.w), specimen.dressed ? 0.4 : TUNING.minZoom, 1); hl.x = (view.x0 + view.x1) / 2 - view.w / 2; hl.y = (view.y0 + view.y1) / 2 - view.h / 2; return hl; };
  // The point of the model under a pixel, as the pose has it (the picture may still be on its way there).
  view.surface = (x, y) => {
    const r = specimen.root; if (!specimen.card) return null;
    Q.copy(pose.q).invert(); O.set(0, 0, view.dist).sub(view.p).applyQuaternion(Q).divideScalar(view.s);
    D.set((x - pose.x - view.w / 2) / pose.zoom / view.F, -(y - pose.y - view.h / 2) / pose.zoom / view.F, -1).applyQuaternion(Q);
    ray.set(O.applyMatrix4(r.matrixWorld), D.transformDirection(r.matrixWorld)); const h = specimen.pick(ray); return h ? r.worldToLocal(h.point) : null;
  };

  // Where the model is drawn, for the name tags: they stand beside it, not on it.
  study.outline = () => {
    const P = view.points, n = Math.ceil(view.h / 12) + 1, l = Array(n).fill(Infinity), r = Array(n).fill(Infinity), as = { ...shown, q: specimen.root.quaternion };
    for (let i = 0; P && i < P.length; i += 3) { shownAt(view, as, D.set(P[i], P[i + 1], P[i + 2]), S); const b = Math.floor(S.y / 12); if (S.x < l[b]) l[b] = S.x; if (view.w - S.x < r[b]) r[b] = view.w - S.x; }
    return { '-1': l, '1': r };
  };

  // A name points at its part's label spot. From some sides another part lies in front of that spot, and the line would end on the wrong thing. So once the picture is at rest, with the names on,
  // the model is drawn once more, small and out of sight, each part in a flat colour of its own. That tells what is in sight: a covered dot moves to the roomiest piece of its part you can see.
  // Of the heart, full of things that lie behind each other, a part with no piece in sight at all has no name just then (lost).
  const lost = new Set(), dots = new Map(), paints = []; let flat = null, raw = null, looked = ''; // dots: part id -> { p: its dot now, to: where it is going, back: that is the label spot again }, on the model like partAt
  const paint = n => paints[n] ||= new THREE.ShaderMaterial({ uniforms: { n: { value: n / 255 } }, vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'uniform float n; void main() { gl_FragColor = vec4( n, 0.0, 0.0, 1.0 ); }' });
  study.dot = id => { const a = point(id), d = dots.get(id); if (a && d) { shownAt(view, { ...shown, q: specimen.root.quaternion }, d.p, S); a.x = S.x; a.y = S.y; } if (a && lost.has(id)) a.facing = -1; return a; };
  function sight() { // which part (1 for the card's first) is drawn at every second pixel of the free screen, and the roomiest spot of each: the one furthest from anything else
    const { renderer: g, scene, camera } = stage(), w = Math.ceil(view.w / 2), h = Math.ceil(view.h / 2), kx = w / view.w, ky = h / view.h, ids = specimen.card.parts.map(p => p.id), was = [], colour = new THREE.Color(), alpha = g.getClearAlpha(), lone = specimen.inside.includes(current) ? current : null; // (a part from deep inside is chosen: the rest is glass)
    if (flat?.width !== w || flat.height !== h) { flat?.dispose(); flat = new THREE.WebGLRenderTarget(w, h); raw = new Uint8Array(4 * w * h); }
    const dressed = specimen.dressed, hook = scene.onBeforeRender; if (dressed) scene.onBeforeRender = () => {}; // (this picture has no use for the studio's shadows)
    specimen.root.traverse(o => { if (!o.isMesh) return; was.push([o, o.material, o.visible]); if (o.material.isMeshBasicMaterial || (dressed && !o.userData.part) || (lone && o.userData.part !== lone)) o.visible = false; else o.material = paint(ids.indexOf(o.userData.part) + 1); }); // (the marker on the chosen part is not a part)
    g.getClearColor(colour); g.setClearColor(0, 0); g.setRenderTarget(flat); g.render(scene, camera); g.readRenderTargetPixels(flat, 0, 0, w, h, raw); g.setRenderTarget(null); g.setClearColor(colour, alpha); scene.onBeforeRender = hook; for (const [o, m, v] of was) { o.material = m; o.visible = v; }
    const map = new Uint8Array(w * h), room = new Uint16Array(w * h), best = [], from = (i, j) => map[i] === map[j] ? room[j] + 1 : 1;
    for (let y = Math.max(1, Math.ceil(view.y0 * ky)); y < Math.min(h - 1, view.y1 * ky); y++) for (let x = Math.max(1, Math.ceil(view.x0 * kx)); x < Math.min(w - 1, view.x1 * kx); x++) map[y * w + x] = raw[4 * ((h - 1 - y) * w + x)];
    for (let i = 0; i < map.length; i++) if (map[i]) room[i] = Math.min(from(i, i - 1), from(i, i - w));
    for (let i = map.length - 1; i > 0; i--) if (map[i]) { room[i] = Math.min(room[i], from(i, i + 1), from(i, i + w)); if (room[i] > (best[map[i]]?.r || 0)) best[map[i]] = { r: room[i], x: (i % w + 0.5) / kx, y: (Math.floor(i / w) + 0.5) / ky }; }
    return { best, sees: (n, x, y, by = 1) => { const i = Math.floor(y * ky) * w + Math.floor(x * kx); return x > 0 && x < view.w && map[i] === n && room[i] >= by; } };
  }
  function settle(atOnce) {
    const { best, sees } = sight(), r = specimen.root, as = { ...shown, q: r.quaternion }, was = [...lost].join(); lost.clear();
    specimen.card.parts.forEach((p, i) => {
      if (p.landmark && specimen.canOpen && p.id !== current && specimen.shows(p.id) && !inSight(p.id)) lost.add(p.id);
      if (p.landmark || !specimen.shows(p.id) || !specimen.local(p.id, D)) return; const e = dots.get(p.id); let to = null; // (a landmark is a spot, with no shape to see)
      shownAt(view, as, D, S); O.copy(D).applyMatrix4(r.matrixWorld); const near = N.fromArray(specimen.anchorNormal(p.id)).applyQuaternion(r.quaternion).dot(O.set(-O.x, -O.y, view.dist - O.z).normalize()) > -0.32; // (as in study.js: from the far side it has no name)
      if (near && Math.abs(S.x / view.w - 0.5) < 0.75 && !sees(i + 1, S.x, S.y, e && !e.back ? 3 : 1)) { // (one that has moved comes back only when its label spot is well in sight, or it would hop to and fro at an edge)
        if (e && !e.back) { shownAt(view, as, e.to, S); if (sees(i + 1, S.x, S.y)) return; } // where it went before will still do
        const b = best[i + 1], h = b && hitAt(b.x, b.y); if (h?.part === p.id) to = r.worldToLocal(h.point); else if (specimen.canOpen && p.id !== current) lost.add(p.id);
      }
      if (!to && !e) return; const d = e || { p: specimen.local(p.id, new THREE.Vector3()) }; d.back = !to; d.to = to || specimen.local(p.id, new THREE.Vector3()); if (atOnce) d.p.copy(d.to); dots.set(p.id, d); wake(300);
    });
    if ([...lost].join() !== was) wake(300);
  }

  const onName = c => study.tagsOn && [...study.el.tags.querySelectorAll('.show>span')].some(e => { const b = e.getBoundingClientRect(); return b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top; });

  function goHome(andTurn) { homing = true; near = climbing = false; holdUntil = 0; framed = null; lensFlying = true; if (andTurn) { pose.q.copy(homeQ); turnFlying = true; } wake(); }
  const inSight = id => { if (!specimen.local(id, partAt)) return false; shownAt(view, pose, partAt, S); const h = view.surface(S.x, S.y); return !h || h.distanceTo(partAt) < 0.03; }; // is its label spot what you would see there? (a look that slips through a seam has met nothing in front of it)
  // Bring a part that was chosen from a list round to the front, as the other pages do. A part tapped on the model stays where it is.
  function face(id) {
    const n = specimen.anchorNormal(id); if (!n || (N.fromArray(n).applyQuaternion(pose.q).z > 0.45 && (!specimen.dressed || inSight(id)))) return; // (in the heart, or behind an arm, a part can face you from behind another one)
    const v = specimen.bestView(id); if (v) { pose.q.setFromAxisAngle(X, v.pitch * RAD).multiply(Q.setFromAxisAngle(Y, -v.yaw * RAD)); turnFlying = true; return; }
    pose.q.setFromAxisAngle(X, clamp(Math.atan2(n[1], Math.hypot(n[0], n[2])), -0.9, 0.9) * 0.8).multiply(Q.setFromAxisAngle(Y, -Math.atan2(n[0], n[2]) * 0.85)); turnFlying = true;
  }
  // The chosen part must not sit under the note or off the screen. (When the whole model is shown it never does.)
  // A person is a big thing with small parts: with the note open, a nose is a few pixels of the whole man, and so is a node in the wall of the heart. So for a small part the picture comes closer, with some of the body round it, and goes back when the note is closed or a big part follows. Fingers on the lens end that: then it is theirs.
  function ensure() {
    if (!current || orbit.touching || !specimen.local(current, partAt)) return; measure();
    if (specimen.dressed && (homing || near)) {
      const e = specimen.extent(current, pickedAt), big = 2 * Math.max(...(e.half || [e.radius])) * view.s * view.F / view.dist * homeLens().zoom; if (judged !== current) { judged = current; small = big < 90 && !!e.half; } if (!small) { if (near) goHome(false); return; } // (settled once for each part: a question and its answer show the same picture. A spot is seen best on the whole heart)
      orbit.focus(view, pose, { point: e.centre, half: (e.half || [0, 0, 0]).map(x => Math.max(x, specimen.person ? 0.1 : 0.15)) }); homing = false; near = lensFlying = true; wake(); return;
    }
    if (homing) return; shownAt(view, pose, partAt, S); const m = 36;
    if (S.x < view.x0 + m || S.x > view.x1 - m || S.y < view.y0 + m || S.y > view.y1 - m) { orbit.focus(view, pose, { point: partAt }); lensFlying = true; wake(); }
  }
  // Something the page does to the view (a button, a key): if it changed the lens, the lens is no longer "the whole model".
  function act(move) { const z = pose.zoom, x = pose.x, y = pose.y; measure(); move(); if (pose.zoom !== z || pose.x !== x || pose.y !== y) { homing = near = false; lensFlying = true; } wake(); }
  // The buttons magnify about the middle of the screen. The middle of a person is no place to go to: there + climbs to the face, and − comes back the same way (until a finger moves the picture, or a part is chosen).
  const zoom = k => { const climb = specimen.person && !current && (homing || climbing); act(() => {
    if (climb && specimen.local('nasal', D)) { const from = homeLens().zoom; pose.zoom = clamp(pose.zoom * k, TUNING.minZoom, view.max); D.multiplyScalar(clamp(Math.log(pose.zoom / from) / Math.log(3.5), 0, 1)); orbit.focus(view, pose, { point: D }); } else orbit.zoomBy(k, view, pose);
    learn(2); }); climbing = climb; };

  // A second tap may be coming: until that is clear, a note that just opened under the finger lets the tap through.
  const letThrough = now => { quietUntil = now + 340; study.el.sheet.style.pointerEvents = 'none'; };
  function tap(x, y, now) { lastTap = null; // (a double tap always follows its own first tap, however late a slow phone gets to it)
    if (study.deckOpen || !specimen.card) return; study.hold(); const h = hitAt(x, y), off = (id, least = 0) => { const a = study.dot(id); return a && a.facing > least ? Math.hypot(a.x - x, a.y - y) : Infinity; };
    let best = h?.part || null, near = Math.min(20, ...(best ? [off(best, specimen.dressed ? -0.32 : 0)] : specimen.dressed ? specimen.card.parts.filter(p => !p.landmark && specimen.shows(p.id)).map(p => off(p.id)) : [])); // a landmark is a spot, with no shape to hit: within 20 px of it the landmark is meant, unless the dot of the part under the finger (of the heart also at its very edge, where it hardly faces you, or a hair beside the finger) is nearer still
    for (const p of specimen.card.parts) if (p.landmark && specimen.shows(p.id) && off(p.id) < near) { best = p.id; near = off(best); }
    for (const r of best ? [] : [12, 22]) for (let i = 0; i < 8 && !best; i++) best = hitAt(x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4))?.part || null; // a fingertip hides a small part: look round the tap
    lastTap = { part: best, onModel: !!h, t: now, at: h ? specimen.root.worldToLocal(h.point.clone()) : null }; if (study.quizzing) return;
    if (best) { // (the picture holds still for that long too)
      holdUntil = now + 340; letThrough(now); tapping = true; study.note(best); tapping = false;
    } else if (!h && study.selected) study.close();
  }
  // Twice on a part: show that part, filling the free screen. Twice on it again, or beside the model: the whole model again.
  function double(x, y, now) {
    if (study.deckOpen || !specimen.card) return; measure(); wake();
    const t = lastTap, part = study.quizzing ? null : t?.part;
    if (part) {
      if (framed?.id === part && Math.abs(Math.log(pose.zoom / framed.zoom)) < 0.05 && Math.hypot(pose.x - framed.x, pose.y - framed.y) < 24) return goHome(false);
      const e = specimen.extent(part, t.at); if (!e) return; orbit.focus(view, pose, { point: e.centre, half: specimen.person && e.half ? e.half.map(x => Math.max(x, 0.06)) : e.half, radius: e.radius }); // (of a person never less than a hand's breadth: a nose alone says little)
      learn(2);
      framed = { id: part, zoom: pose.zoom, x: pose.x, y: pose.y }; homing = near = climbing = false; lensFlying = true; ensureAt = 0; return;
    }
    if ((t && !t.onModel) || pose.zoom > view.max * 0.85) return goHome(false);
    orbit.zoomBy(2, view, pose, x, y); learn(2); homing = near = climbing = false; lensFlying = true;
  }

  // ---------- fingers, mouse, keys ----------
  const stamp = e => { const n = performance.now(); return e.timeStamp > 0 && Math.abs(e.timeStamp - n) < 1e4 ? e.timeStamp : n; }; // old browsers stamp events with the date; a slow phone hands a touch over seconds late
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
  // A name tag is drawn 36 high and takes a finger on 44. On the edge that is not drawn the model comes first: a finger on a part means that part, not the name next to it.
  // And two quick taps never land on quite the same spot: the second one belongs to the part the first one was on, even if it slips onto a name.
  study.el.tags.addEventListener('pointerdown', e => {
    const t = e.target.closest('.tag'), x = e.clientX, y = e.clientY; if (!t) return;
    given = (!!lastTap?.part && orbit.second(x, y, stamp(e))) || (e.target === t && !!hitAt(x, y)?.part); down(e, !given); // given: this press goes to the model
  });
  let named = null; study.el.tags.addEventListener('click', e => { letThrough(performance.now()); named = { t: stamp(e), x: e.clientX, y: e.clientY }; });
  // The note that the first tap opened may lie under the second one. It lets touches through for a moment (letThrough); on a slow phone that moment is over before the second tap is handed over, so its own time is asked: it must not press a button or a link of the note.
  study.el.sheet.addEventListener('pointerdown', e => {
    const x = e.clientX, y = e.clientY, twice = !study.quizzing && !!lastTap?.part && orbit.second(x, y, stamp(e)); given = twice || (!!named && stamp(e) - named.t < TUNING.doubleMs && Math.hypot(x - named.x, y - named.y) < TUNING.doublePx); if (twice) down(e, false);
  });
  ui.addEventListener('click', e => { // the end of a drag is not a press on what it ended over, and a tap that went to the model is not one on the name
    wake(); if (performance.now() < noClickUntil || (given && e.detail && e.target.closest('.tag,.sheet'))) { e.stopPropagation(); e.preventDefault(); }
  }, true);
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
      const sv = specimen.startView, c = specimen.card; homeQ.setFromAxisAngle(X, sv ? sv.pitch * RAD : 0).multiply(Q.setFromAxisAngle(Y, sv ? -sv.yaw * RAD : specimen.person ? 0 : HOME_SPIN)); // (a person stands as the books show it: upright, facing you, palms forward)
      orbit.stop(); travel.clear(); view.points = specimen.points(); measure(); homeLens(); pose.q.copy(homeQ); [home[0], home[1]] = [turn.spin, turn.tilt] = angles(homeQ); pose.zoom = shown.zoom = hl.zoom; pose.x = shown.x = hl.x; pose.y = shown.y = hl.y;
      homing = true; near = climbing = lensFlying = turnFlying = false; pickedAt = framed = lastTap = current = view.part = null; ensureAt = holdUntil = tidyAt = 0; put.w = 0; dots.clear(); lost.clear(); looked = '';
      stage()?.canvas.setAttribute('aria-label', c ? `3D model: ${c.title}. Drag to turn it, pinch to zoom in. The buttons at the bottom of the page do the same.` : '3D model');
      wake(3000);
    },
    // The heart was opened or closed: it turns to the look that belongs to that, whole again; with a note still open, to the part the note is about. The labels point elsewhere now.
    opened() {
      const sv = specimen.startView; homeQ.setFromAxisAngle(X, sv ? sv.pitch * RAD : 0).multiply(Q.setFromAxisAngle(Y, sv ? -sv.yaw * RAD : HOME_SPIN)); [home[0], home[1]] = angles(homeQ);
      view.points = specimen.points(); dots.clear(); lost.clear(); looked = ''; judged = null; showViews(false); goHome(true); if (current) { view.part = specimen.local(current, new THREE.Vector3()); face(current); }
    },
    // The study panel chose a part (or none): from a tap on the model, a name tag, the Next button or the quiz.
    onPick(id) {
      climbing = false; current = id; if (!id) judged = null; pickedAt = tapping ? lastTap?.at : null; if (!id && near) goHome(false); view.part = id ? specimen.local(id, new THREE.Vector3()) : null; wake(); if (!id) { ensureAt = 0; return; }
      showViews(false); if (!study.quizzing) learn(4);
      if (!tapping) face(id); ensureAt = performance.now() + (tapping ? 360 : 80);
    },
    // Once a picture, before anything is measured or drawn. True while something is still moving.
    step(dt, now) {
      const cam = stage().camera, r = specimen.root; if (waits) { waits = false; study.el.coach.classList.remove('wait'); } if (now < awakeUntil || orbit.touching) measure();
      if (quietUntil && now >= quietUntil) { quietUntil = 0; study.el.sheet.style.pointerEvents = ''; }
      // a finger that starts to move the model takes over from whatever the page was doing, from what is on screen now
      const m = orbit.mode;
      if (turnFlying && m === 'turn') { pose.q.copy(r.quaternion); turnFlying = false; }
      if (lensFlying && (m === 'two' || m === 'slide' || (m === 'turn' && !homing))) { pose.zoom = shown.zoom; pose.x = shown.x; pose.y = shown.y; lensFlying = false; homing = near = climbing = false; }
      const z = pose.zoom, x = pose.x, y = pose.y, out = orbit.step(now, view, pose);
      if (pose.zoom !== z || pose.x !== x || pose.y !== y) homing = near = climbing = false; // the fingers changed the lens: it is theirs now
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
      r.position.copy(view.p); r.scale.setScalar(view.s); if (specimen.person) specimen.ground(turn.tilt > -0.02); // from below, the floor would lie before the soles
      shown.zoom += (pose.zoom - shown.zoom) * fL; shown.x += (pose.x - shown.x) * fL; shown.y += (pose.y - shown.y) * fL; // all three the same way, so every point of the picture travels in a straight line
      const lensThere = Math.abs(pose.zoom - shown.zoom) < 4e-4 * pose.zoom && Math.abs(pose.x - shown.x) < 0.05 && Math.abs(pose.y - shown.y) < 0.05; if (lensThere) { shown.zoom = pose.zoom; shown.x = pose.x; shown.y = pose.y; lensFlying = false; }
      if (put.zoom !== shown.zoom || put.x !== shown.x || put.y !== shown.y || put.w !== view.w || put.h !== view.h) { // the lens: magnify about the middle, then slide
        Object.assign(put, shown, { w: view.w, h: view.h }); cam.zoom = shown.zoom * specimen.fit.lens;
        if (shown.x || shown.y) cam.setViewOffset(view.w, view.h, -shown.x, -shown.y, view.w, view.h); else if (cam.view?.enabled) cam.clearViewOffset(); else cam.updateProjectionMatrix();
      }
      r.updateMatrixWorld(true);
      const atHome = homing && Math.abs(wrap(spin - home[0])) + Math.abs(tilt - home[1]) < 0.01; if (resetBtn.disabled !== atHome) resetBtn.disabled = atHome;
      const moving = out.active || !turnThere || !lensThere || specimen.moving; if (moving) wake(400); if (moving || orbit.touching) unrest = true; // (a slow phone can take longer than that over one picture: the names are looked at once it rests all the same)
      if (!study.tagsOn || !specimen.card) { looked = ''; dots.clear(); lost.clear(); } else if (!moving && !orbit.touching && (now < awakeUntil || unrest)) { unrest = false; const is = [shown.zoom, shown.x, shown.y, spin, tilt, view.w, view.h, view.x1, view.y0, view.y1, current].join(); if (is !== looked) { settle(!looked); looked = is; wake(200); } }
      for (const [id, d] of dots) { d.p.lerp(d.to, view.still ? 1 : 1 - Math.exp(-dt / 0.07)); if (d.p.distanceToSquared(d.to) > 1e-6) wake(200); else { d.p.copy(d.to); if (d.back) dots.delete(id); } }
      specimen.pinSize(dots.has(current) ? 0 : 1 / Math.max(1, shown.zoom)); // a chosen part whose dot has moved is marked by that dot: the marker on its covered label spot would point at something else
      return moving;
    },
    // The one line of help at the top: one move at a time, each only until it has been done once (remembered on this phone).
    // The names make room for it (study.js). Until they have, or where they cannot, it stays unseen: it never lies on a name.
    advice(now) {
      if (!specimen.card || study.selected || study.quizzing || study.deckOpen) { hint.since = now; return ''; }
      if (orbit.did.turn > 60) learn(1); if (orbit.did.zoom > 0.25) learn(2);
      const todo = ~(known | skipped), id = todo & 1 ? 1 : todo & 2 ? 2 : todo & 4 ? 4 : 0; if (id !== hint.id) hint = { id, since: now };
      if (now - hint.since > 10000) skipped |= id; const text = !id || skipped & id || now - hint.since < 900 ? '' : HINT[id], c = study.el.coach;
      if (text !== said) { said = text; wake(600); }
      if (text && (c.hidden || c.textContent !== text || onName(c.getBoundingClientRect()))) { waits = true; c.classList.add('wait'); }
      return text;
    },
  };
}
