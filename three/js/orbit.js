// Touch control for the Viewer page: one finger turns the model like a turntable, two fingers zoom and slide it, a tap picks.
// Pure arithmetic, no page: pointer events go in, step() changes a pose. Tested in node by tools/orbit.test.mjs.
//
// Neither the model nor the camera ever moves. The control changes two things:
//   pose.q                      the model's turn, always "tilt x spin", so it can never lean sideways
//   pose.zoom, pose.x, pose.y   the lens: the picture is magnified `zoom` times about the middle of the screen, then slid (x, y) px
// A point the plain camera would draw at b is shown at C + zoom (b - C) + (x, y), C being the middle of the screen. Zooming and
// sliding happen in the picture, not in the scene, so nothing can pass through the camera and every limit is flat arithmetic.
//
// view = { w, h,                the screen, px
//          F, dist,             the plain camera: it sits at (0, 0, dist), looks down -z, and draws F px per unit at distance 1
//          p, s,                where the model stands (Vector3) and its scale; fixed while a card is shown
//          points,              the model's shape: x, y, z of points spread over its surface, in its own axes and units (a flat list)
//          surface(x, y),       the point of the model under that pixel, in the model's own coordinates, or null
//          part,                the chosen part's spot in the model's own coordinates, or null
//          max,                 this card's own zoom limit (optional)
//          still,               true when the phone asks for less motion
//          x0, y0, x1, y1 }     the part of the screen that is not covered (default: all of it)
import * as THREE from 'three';

export const TUNING = {
  turn: 0.0085,       // radians per pixel with the whole model in view: a swipe across a phone is about half a turn
  tapMove: 10,        // px a finger may wander and still be a tap
  tapMs: 400,         // the longest press that is still a tap
  doubleMs: 300,      // the longest pause between the two taps of a double tap
  doublePx: 32,       // and how far apart they may land
  minZoom: 0.6,       // times the fitted size
  maxZoom: 8,
  keep: 72,           // px from the edge of the free screen: some of the model always stays at least this far inside
  glide: 0.16,        // seconds a flick carries on for (extra turn = finger speed x this)
  pivotFrom: 1.25,    // up to this zoom a turn spins the model about its own middle; closer in, about what is being looked at
  fill: 0.6,          // focus: the part fills this much of the free screen
  wheel: 0.0015,      // mouse wheel: zoom per wheel pixel
};

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), HALF = Math.PI / 2;
const qa = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3(), mat = new THREE.Matrix4();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// The middle of the part of the screen that nothing covers, along x or y.
const free = (view, a) => a === 'x' ? ((view.x0 ?? 0) + (view.x1 ?? view.w)) / 2 : ((view.y0 ?? 0) + (view.y1 ?? view.h)) / 2;
// Where to look for something to turn about: the middle of the free screen first, then a little way off it, then further.
const PROBES = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5]];

// A turn as two angles: [spin about the model's own upright axis, tilt of its top toward the viewer].
export function angles(q) { const e = mat.makeRotationFromQuaternion(q).elements; return [Math.atan2(e[8], e[0]), Math.atan2(e[6], e[5])]; }
// Where the plain camera draws a point of the model (out.d: how far in front of the camera it is).
function plain(view, q, local, out) {
  va.copy(local).multiplyScalar(view.s).applyQuaternion(q).add(view.p);
  const d = Math.max(0.05, view.dist - va.z); out.x = view.w / 2 + va.x * view.F / d; out.y = view.h / 2 - va.y * view.F / d; out.d = d; return out;
}
// Where a point of the model is on the screen, through the lens: { x, y }.
export function shownAt(view, pose, local, out = { x: 0, y: 0, d: 1 }) {
  plain(view, pose.q, local, out); out.x = view.w / 2 + pose.zoom * (out.x - view.w / 2) + pose.x; out.y = view.h / 2 + pose.zoom * (out.y - view.h / 2) + pose.y; return out;
}

export function createOrbit(options = {}) {
  const T = { ...TUNING, ...options };
  const pts = new Map(); let pair = [];              // fingers on the glass, in the order they arrived; the first two do the work
  let mode = 'none';                                 // none | press (one finger that has not moved yet) | turn | slide (mouse) | two
  let ax = 0, ay = 0;                                // finger travel not used yet, px
  let vx = 0, vy = 0, glideAt = 0;                   // what is left of a flick, px a second
  let needPivot = true, needSpot = true, dPrev = 1, cxPrev = 0, cyPrev = 0, wheel = null, lastTap = null;
  const pivot = { on: false, had: false, l: new THREE.Vector3(), x: 0, y: 0 }; // what a turn swings round, and where on screen it is held
  const pend = { tap: null, double: null }, trail = [], did = { turn: 0, zoom: 0, slide: 0 };
  const last = { q: new THREE.Quaternion(), zoom: null, x: 0, y: 0 }, pa = { x: 0, y: 0, d: 1 };
  const sized = (view, z) => clamp(z, T.minZoom, Math.min(T.maxZoom, view.max ?? Infinity));
  const remember = pose => { last.q.copy(pose.q); last.zoom = pose.zoom; last.x = pose.x; last.y = pose.y; };
  const inFree = (view, s) => s.x >= (view.x0 ?? 0) && s.x <= (view.x1 ?? view.w) && s.y >= (view.y0 ?? 0) && s.y <= (view.y1 ?? view.h);

  // The model cannot be lost: one of the points spread over its surface (view.points) is always inside the free part of the
  // screen, at least `keep` px from its edges (a quarter of its width or height where that is less). When none is, the picture
  // is slid back by the little that brings the nearest one in. True if it had to be. (The model's box will not do for this:
  // magnified, most of a box's edge has no model anywhere near it.)
  function limit(view, pose) {
    const P = view.points, n = P ? P.length : 0; if (!n) return false;
    const x0 = view.x0 ?? 0, y0 = view.y0 ?? 0, x1 = view.x1 ?? view.w, y1 = view.y1 ?? view.h, kx = Math.min(T.keep, (x1 - x0) / 4), ky = Math.min(T.keep, (y1 - y0) / 4);
    let best = Infinity, mx = 0, my = 0;
    for (let i = 0; i < n; i += 3) {
      shownAt(view, pose, vb.set(P[i], P[i + 1], P[i + 2]), pa);
      const dx = pa.x < x0 + kx ? x0 + kx - pa.x : pa.x > x1 - kx ? x1 - kx - pa.x : 0, dy = pa.y < y0 + ky ? y0 + ky - pa.y : pa.y > y1 - ky ? y1 - ky - pa.y : 0, d = dx * dx + dy * dy;
      if (!d) return false;
      if (d < best) { best = d; mx = dx; my = dy; }
    }
    pose.x += mx; pose.y += my; return true;
  }
  // Magnify k times about the pixel (px, py), and bring what was there to (nx, ny).
  function zoomAt(view, pose, px, py, k, nx, ny) {
    const z = sized(view, pose.zoom * k), ke = z / pose.zoom, cx = view.w / 2, cy = view.h / 2;
    pose.x = nx - cx - ke * (px - cx - pose.x); pose.y = ny - cy - ke * (py - cy - pose.y); pose.zoom = z;
  }
  // What a turn swings round. With the whole model in view: its own middle, like a turntable. Zoomed in: the chosen part if it
  // is in view, else the surface in the middle of the free screen, else what the last turn swung round. Chosen once per turn.
  function setPivot(view, pose) {
    needPivot = false; pivot.on = false; if (pose.zoom <= T.pivotFrom) return;
    const x0 = view.x0 ?? 0, y0 = view.y0 ?? 0, x1 = view.x1 ?? view.w, y1 = view.y1 ?? view.h, r = 0.12 * Math.min(x1 - x0, y1 - y0); let l = null;
    if (view.part && inFree(view, shownAt(view, pose, view.part, pa))) l = view.part;
    if (!l && view.surface) for (const [dx, dy] of PROBES) { l = view.surface((x0 + x1) / 2 + dx * r, (y0 + y1) / 2 + dy * r); if (l) break; }
    if (!l && pivot.had && inFree(view, shownAt(view, pose, pivot.l, pa))) l = pivot.l;
    if (!l) return;
    pivot.l.copy(l); pivot.on = pivot.had = true; shownAt(view, pose, pivot.l, pa); pivot.x = pa.x; pivot.y = pa.y;
  }
  // Spin and tilt by these angles; the pivot stays where it is on the screen. True when the tilt reached straight above or below.
  function spinBy(view, pose, spin, tilt) {
    if (needPivot) setPivot(view, pose);
    const [a, b] = angles(pose.q), want = b + tilt, to = clamp(want, -HALF, HALF);
    pose.q.setFromAxisAngle(X, to).multiply(qa.setFromAxisAngle(Y, a + spin));
    if (pivot.on) { plain(view, pose.q, pivot.l, pa); pose.x = pivot.x - view.w / 2 - pose.zoom * (pa.x - view.w / 2); pose.y = pivot.y - view.h / 2 - pose.zoom * (pa.y - view.h / 2); }
    return to !== want;
  }
  // The picture was pushed back from an edge: the pivot is now somewhere else on screen, and is held there instead.
  function settle(view, pose) { if (limit(view, pose) && pivot.on) { shownAt(view, pose, pivot.l, pa); pivot.x = pa.x; pivot.y = pa.y; } }
  // The finger's speed over its last tenth of a second. None if it had stopped before it lifted.
  function fling(t) {
    const n = trail.length; vx = vy = 0; if (n < 6 || t - trail[n - 3] > 70) return;
    let i = n - 3; while (i >= 3 && t - trail[i - 3] <= 100) i -= 3;
    const dt = (t - trail[i]) / 1000; if (dt < 0.012) return;
    vx = (trail[n - 2] - trail[i + 1]) / dt; vy = (trail[n - 1] - trail[i + 2]) / dt; glideAt = t;
    const v = Math.hypot(vx, vy); if (v < 60) vx = vy = 0; else if (v > 2500) { vx *= 2500 / v; vy *= 2500 / v; }
  }
  // Is a press that begins at (x, y) now the second half of a double tap?
  const second = (x, y, t) => !!lastTap && t - lastTap.t <= T.doubleMs && Math.hypot(x - lastTap.x, y - lastTap.y) <= T.doublePx;
  function forget() { pts.clear(); pair = []; mode = 'none'; ax = ay = 0; }

  return {
    second,
    did, // how much the student has turned (px), zoomed (log) and slid (px) so far: the page uses it to teach the next move
    get active() { return mode !== 'none' || !!(vx || vy); },
    get touching() { return pts.size > 0; },
    get gliding() { return mode === 'none' && !!(vx || vy); },
    get mode() { return mode; }, // none | press | turn | slide | two: what the fingers are doing right now

    // kind: down | move | up | cancel.  t: milliseconds, the same clock as step().
    // opt.pan: this pointer slides the picture instead of turning the model (mouse).  opt.quiet: it can never be a tap (it began on a name tag).
    // opt.primary: it is the first finger down, so any finger still listed never told us that it left.
    pointer(kind, id, x, y, t, opt) {
      if (kind === 'down') {
        if (opt?.primary && pts.size) forget();
        if (pts.has(id)) return; const spinning = Math.hypot(vx, vy) > 40; vx = vy = 0; // a touch stops the spin, and that touch is not a tap
        pts.set(id, { x, y, x0: x, y0: y, t0: t, quiet: spinning || pts.size > 0 || !!opt?.quiet || !!opt?.pan, slide: !!opt?.pan });
        if (pts.size === 1) { mode = 'press'; pair = [id]; }
        else { for (const p of pts.values()) p.quiet = true; if (pts.size === 2) { pair = [...pts.keys()]; mode = 'two'; needSpot = true; } }
        return;
      }
      const p = pts.get(id); if (!p) return;
      if (kind === 'move') {
        if (mode === 'press' && id === pair[0]) {
          if (Math.hypot(x - p.x0, y - p.y0) > T.tapMove) {
            p.quiet = true; needPivot = true; trail.length = 0;
            if (p.slide) { mode = 'slide'; needSpot = false; dPrev = 1; cxPrev = p.x0; cyPrev = p.y0; } // a mouse drags the picture from where it was pressed
            else { mode = 'turn'; trail.push(t, x, y); }                                                  // a finger turns from where it is now, so nothing jumps
          }
        } else if (mode === 'turn' && id === pair[0]) { ax += x - p.x; ay += y - p.y; trail.push(t, x, y); if (trail.length > 90) trail.splice(0, 30); }
        p.x = x; p.y = y; return;
      }
      // up or cancel (told twice, or about a finger that is not listed: nothing happens)
      if (kind === 'up' && mode === 'turn' && id === pair[0] && (x !== p.x || y !== p.y)) { ax += x - p.x; ay += y - p.y; trail.push(t, x, y); }
      pts.delete(id);
      if (!pts.size) {
        if (kind === 'up' && mode === 'turn') fling(t);
        else if (kind === 'up' && mode === 'press' && !p.quiet && t - p.t0 <= T.tapMs && Math.hypot(x - p.x0, y - p.y0) <= T.tapMove) {
          if (second(x, y, p.t0)) { pend.double = { x, y }; lastTap = null; }
          else { pend.tap = { x, y }; lastTap = { t, x, y }; }
        }
        mode = 'none'; pair = [];
      } else if (pair.includes(id)) { // one of the working fingers left: carry on with who is left, from where they are
        pair = [...pts.keys()].slice(0, 2);
        if (pair.length === 2) { mode = 'two'; needSpot = true; }
        else { const o = pts.get(pair[0]); o.x0 = o.x; o.y0 = o.y; mode = 'press'; } // (it can no longer be a tap: it has had company)
      }
    },
    wheel(x, y, d) { vx = vy = 0; wheel = { x, y, d: (wheel?.d || 0) + d }; },

    // Once a picture. Changes the pose; returns { tap, double, active } where tap and double are { x, y } or null.
    step(now, view, pose) {
      const out = { tap: pend.tap, double: pend.double, active: false }; pend.tap = pend.double = null;
      if (last.zoom !== null && (last.zoom !== pose.zoom || last.x !== pose.x || last.y !== pose.y || !last.q.equals(pose.q))) { needPivot = needSpot = true; vx = vy = 0; } // the page changed the view: carry on from where it is now
      const rate = T.turn / Math.sqrt(Math.max(1, pose.zoom)); let changed = false; // zoomed in, the same finger travel turns it less
      if (ax || ay) { spinBy(view, pose, ax * rate, ay * rate); did.turn += Math.hypot(ax, ay); ax = ay = 0; changed = true; }
      if (mode === 'two' || mode === 'slide') {
        const a = pts.get(pair[0]), b = mode === 'two' ? pts.get(pair[1]) : a, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = mode === 'two' ? Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)) : 1;
        if (needSpot) needSpot = false;
        else if (cx !== cxPrev || cy !== cyPrev || d !== dPrev) { // each picture carries on from the last, so a limit never has to be "un-pulled"
          zoomAt(view, pose, cxPrev, cyPrev, d / dPrev, cx, cy); did.zoom += Math.abs(Math.log(d / dPrev)); did.slide += Math.hypot(cx - cxPrev, cy - cyPrev); changed = true; needPivot = true;
        }
        dPrev = d; cxPrev = cx; cyPrev = cy;
      } else if (mode === 'none' && (vx || vy)) {
        if (view.still) vx = vy = 0;
        else { // exact for any picture rate: the turn still to come is always speed x glide
          const k = Math.exp(-Math.max(0, now - glideAt) / 1000 / T.glide); let g = T.glide * (1 - k); glideAt = now;
          if (Math.hypot(vx, vy) * k < 4) g = T.glide;            // nearly still: finish the last sliver now and stop
          if (spinBy(view, pose, vx * g * rate, vy * g * rate)) vy = 0;
          if (g === T.glide) vx = vy = 0; else { vx *= k; vy *= k; } changed = true;
        }
      }
      if (wheel) { zoomAt(view, pose, wheel.x, wheel.y, Math.exp(-wheel.d * T.wheel), wheel.x, wheel.y); did.zoom += Math.abs(wheel.d * T.wheel); wheel = null; changed = true; needPivot = needSpot = true; }
      if (changed) settle(view, pose);
      remember(pose); out.active = mode !== 'none' || !!(vx || vy); return out;
    },

    // The buttons and the keyboard: the same moves without a drag or a pinch. zoomBy magnifies about (x, y), or the middle of the free screen.
    zoomBy(k, view, pose, x = free(view, 'x'), y = free(view, 'y')) { vx = vy = 0; zoomAt(view, pose, x, y, k, x, y); limit(view, pose); needPivot = needSpot = true; remember(pose); },
    turnBy(spin, tilt, view, pose) { vx = vy = 0; needPivot = true; spinBy(view, pose, spin, tilt); limit(view, pose); needPivot = needSpot = true; remember(pose); },
    slideBy(dx, dy, view, pose) { vx = vy = 0; pose.x += dx; pose.y += dy; limit(view, pose); needPivot = needSpot = true; remember(pose); },
    // Bring one point of the model to the middle of the free screen. With a size (radius, or half: [x, y, z] of its box, in the
    // model's own units) it is also magnified until it fills TUNING.fill of that screen. The model is not turned.
    focus(view, pose, { point, radius, half } = {}) {
      vx = vy = 0; plain(view, pose.q, point, pa);
      const x0 = view.x0 ?? 0, y0 = view.y0 ?? 0, x1 = view.x1 ?? view.w, y1 = view.y1 ?? view.h, px = view.s * view.F / pa.d; // px per model unit at that depth, before the lens
      if (half) { // how wide and tall its box is as seen from here
        const e = mat.makeRotationFromQuaternion(pose.q).elements, ex = Math.abs(e[0]) * half[0] + Math.abs(e[4]) * half[1] + Math.abs(e[8]) * half[2], ey = Math.abs(e[1]) * half[0] + Math.abs(e[5]) * half[1] + Math.abs(e[9]) * half[2];
        pose.zoom = sized(view, T.fill * Math.min((x1 - x0) / Math.max(2 * ex * px, 1e-6), (y1 - y0) / Math.max(2 * ey * px, 1e-6)));
      } else if (radius > 0) pose.zoom = sized(view, T.fill * Math.min(x1 - x0, y1 - y0) / (2 * radius * px));
      pose.x = (x0 + x1) / 2 - view.w / 2 - pose.zoom * (pa.x - view.w / 2); pose.y = (y0 + y1) / 2 - view.h / 2 - pose.zoom * (pa.y - view.h / 2);
      limit(view, pose); needPivot = needSpot = true; remember(pose);
    },
    // The free part of the screen changed (a note opened, the phone was turned): slide the picture back if the model is now out of bounds. True if it was.
    keepIn(view, pose) { return limit(view, pose); },
    stop() { forget(); vx = vy = 0; wheel = null; lastTap = null; pend.tap = pend.double = null; needPivot = needSpot = true; },
  };
}
