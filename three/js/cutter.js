// The knife of the Sections page: where the cut is, what holds it, measuring, the three small views, the size on the screen.
// Pure arithmetic, no page. Tested in node by tools/section/cutter.test.mjs.
//
// Two spaces, both right-handed:
//   volume space   centimetres: x to the body's left, y up, z to the front. The scan is a box: origin = low corner, size = its sides.
//   viewer space   the camera's own axes: x right, y up, z out of the screen towards the eye.
// A plane is { n, d }: points with dot(p, n) > d are cut away. n always points at whoever the knife was set for, so the near side goes.
//
// `depth` is how far the knife has gone past the middle of the box, in cm along -n. More depth = more cut away.
//   free              n follows the viewer, depth stays: the knife stands still in front of the eye while the body turns behind it.
//                     This holds only if the page turns the body about `pivot` (the middle of the box): see placeGroup().
//   locked or flat    n and depth stay: the plane is fixed in the body and turns with it.
// While it is held, `spot` is a point on the cut face, inside the box. Changing hold keeps the plane through that point.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), ok = Number.isFinite;
const flat = (right, up, toward, left, rightL, top, bottom) => Object.freeze({ right: V(...right), up: V(...up), toward: V(...toward), letters: Object.freeze({ left, right: rightL, top, bottom }) });

// The three flat views, as in a clinic: which way of the body is right, up and towards the reader, and the letters at the edges.
// A front, P back, R and L the body's own sides, S up, I down. Axial is seen from the feet, coronal from the front, sagittal from the body's left. Read only.
export const FLAT = Object.freeze({
  axial: flat([1, 0, 0], [0, 0, 1], [0, -1, 0], 'R', 'L', 'A', 'P'),
  coronal: flat([1, 0, 0], [0, 1, 0], [0, 0, 1], 'R', 'L', 'S', 'I'),
  sagittal: flat([0, 0, -1], [0, 1, 0], [1, 0, 0], 'A', 'P', 'S', 'I'),
});
const flatOf = name => Object.hasOwn(FLAT, name) ? FLAT[name] : null;

// The percentages for the size menu (100 = true size).
export const SIZES = Object.freeze([25, 50, 75, 100, 150, 200, 300]);

// viewOf(camera, group) -> the matrix update() wants: from viewer space to volume space. Both need an up-to-date matrixWorld. group = vol.group.
export const viewOf = (camera, group) => new THREE.Matrix4().copy(group.matrixWorld).invert().multiply(camera.matrixWorld);

// placeGroup(q, at, scale, pivot) -> the position for vol.group that puts the pivot (cutter.pivot) at world point `at` when the group has turn q and that scale.
export const placeGroup = (q, at, scale, pivot) => at.clone().sub(pivot.clone().multiplyScalar(scale).applyQuaternion(q));

// easeTurn(from, to, k) -> the turn at k (0..1) of the way, eased at both ends, always the short way round. k = 1 gives exactly `to`.
export function easeTurn(from, to, k) {
  if (!(k < 1)) return to.clone(); const t = Math.max(0, k); return from.clone().slerp(to, t * t * (3 - 2 * t));
}

// boxPolygon(n, d, origin, size) -> the outline where the plane cuts the box: 3 to 6 Vector3 in volume space, anticlockwise seen from the side n points to. [] = it misses.
export function boxPolygon(n, d, origin, size) {
  const o = [...origin], s = [...size], mid = V(o[0] + s[0] / 2, o[1] + s[1] / 2, o[2] + s[2] / 2), big = Math.hypot(...s);
  const c = mid.clone().addScaledVector(n, d - n.dot(mid)), a = Math.abs(n.x) < 0.6 ? V(1, 0, 0) : V(0, 1, 0), u = a.cross(n).normalize(), v = n.clone().cross(u);
  let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => c.clone().addScaledVector(u, 2 * big * x).addScaledVector(v, 2 * big * y));
  // a square larger than the box, trimmed by the six sides one after the other
  for (let i = 0; i < 3; i++) for (const sign of [1, -1]) {
    const edge = sign > 0 ? o[i] + s[i] : o[i], out = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length], a = sign * (p.getComponent(i) - edge), b = sign * (q.getComponent(i) - edge);
      if (a <= 0) out.push(p); if (a * b < 0) out.push(p.clone().lerp(q, a / (a - b)).setComponent(i, edge));
    }
    poly = out;
  }
  poly = poly.filter((p, k) => p.distanceTo(poly[(k + 1) % poly.length]) > 1e-9 * big); return poly.length > 2 ? poly : [];
}

// the middle of a flat polygon by area
function centroid(poly) {
  const sum = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0); let total = 0;
  for (let k = 1; k + 1 < poly.length; k++) { const area = a.subVectors(poly[k], poly[0]).cross(b.subVectors(poly[k + 1], poly[0])).length(); total += area; sum.addScaledVector(poly[0], area).addScaledVector(poly[k], area).addScaledVector(poly[k + 1], area); }
  return total > 0 ? sum.divideScalar(3 * total) : poly[0].clone();
}

// pinchToSlide(state, gap, ids?, { gain, slack }?) -> the next state; its .px is how far to slide the knife now: cutter.slide(state.px, pxPerCm).
//   Start with state = null and call it on every picture (or touch move), also while there are not two fingers down.
//   gap = px between the two fingers, or null when there are not exactly two. ids = the two pointer ids, in any order: always pass them if you have them.
//   Spreading is positive (deeper). A new pair of fingers starts from its own gap, so adding, lifting or swapping a finger never moves the knife.
//   gain = the sensitivity setting; slack = px a resting pair may tremble before it counts (taken off, not caught up).
export function pinchToSlide(state, gap, ids, { gain = 1, slack = 6 } = {}) {
  if (!ok(gap) || gap <= 0) return { gap: null, ids: null, from: null, going: false, px: 0 };
  const key = ids ? [...ids].map(String).sort().join('+') : null, fresh = { gap, ids: key, from: gap, going: slack <= 0, px: 0 };
  if (!state || state.gap === null || state.ids !== key || (key === null && Math.abs(gap - state.gap) > 120)) return fresh;
  if (state.going) return { ...state, gap, px: (gap - state.gap) * gain };
  const moved = gap - state.from; if (Math.abs(moved) <= slack) return { ...state, gap, px: 0 };
  return { ...state, gap, going: true, px: (moved - Math.sign(moved) * slack) * gain };
}

// createCutter(size, origin) -> the knife for one scan (make a new one for a new scan). size, origin: [x, y, z] or Vector3, in cm. Starts switched on, free, in the middle, seen from the front.
// edge = points on the outside of the body, x y z after each other (outside() in section-regions.js). With them the knife knows where the body is and not only
// where its box is: it stops at the skin, never cuts the last of the body away while you look, and fit() fills the screen with the body. Without them the box counts.
export function createCutter(size, origin, { edge = null } = {}) {
  const S = size ? [...size] : [], O = origin ? [...origin] : [0, 0, 0]; if (S.length !== 3 || O.length !== 3 || !S.every(v => ok(v) && v > 0) || !O.every(ok)) throw new RangeError('the scan needs a size and an origin');
  const mid = V(...O).addScaledVector(V(...S), 0.5);
  const eye = { right: V(1, 0, 0), up: V(0, 1, 0), toward: V(0, 0, 1), at: null, unit: 1 }; // the viewer's axes in volume space, its place, cm per viewer unit
  let on = true, locked = false, flatName = null, depth = 0, heldN = V(0, 0, 1), spot = mid.clone(), reach = null, extra = 0;

  const held = () => locked || flatName !== null, normal = () => held() ? heldN : eye.toward;
  const half = n => (Math.abs(n.x) * S[0] + Math.abs(n.y) * S[1] + Math.abs(n.z) * S[2]) / 2; // from the middle of the box to its last corner along n
  const span = n => { // from where to where the body reaches along n, counted from the middle of the box
    if (!edge?.length) { const h = half(n); return [-h, h]; } let lo = Infinity, hi = -Infinity; for (let i = 0; i < edge.length; i += 3) { const v = edge[i] * n.x + edge[i + 1] * n.y + edge[i + 2] * n.z; if (v < lo) lo = v; if (v > hi) hi = v; } const m = mid.dot(n); return [lo - m, hi - m];
  };
  const most = n => { const [lo, hi] = span(n); return Math.max(-lo, hi); };
  // how shallow and how deep the knife may stand. A held knife stays inside, so that Lock stays on the screen; one that knows the body leaves a last thin piece.
  const limits = () => { const [lo, hi] = span(normal()), h = (hi - lo) / 2, e = held() ? Math.min(0.05, h * 0.02) : 0; return [-hi + e, -lo - Math.max(e, edge ? h * 0.02 : 0)]; };
  const now = () => { if (!edge || held() || reach !== null) return depth; const [a, b] = limits(); return clamp(depth, a, b); }; // turning a flat body must not leave the knife behind it
  const cuts = () => { const [lo, hi] = span(normal()), h = (hi - lo) / 2; return Math.abs(-now() - (hi + lo) / 2) < h * (1 - 1e-6); };
  const planeNow = () => { const n = normal().clone(); return { n, d: n.dot(mid) - now() }; };
  const outline = () => { if (!on || !cuts()) return []; const p = planeNow(); return boxPolygon(p.n, p.d, O, S); };
  const faceMiddle = () => { const p = outline(); return p.length ? centroid(p) : mid.clone(); };
  const inside = p => [p.x, p.y, p.z].every((v, i) => v > O[i] && v < O[i] + S[i]);
  // the depth of a free knife that is carried by the viewer (the phone in the room) instead of standing at the body
  const carried = () => { depth = eye.toward.dot(mid) - eye.toward.dot(eye.at) + reach * eye.unit + extra; };
  const throughSpot = () => { depth = normal().dot(mid) - normal().dot(spot); };
  const release = () => { if (reach !== null) carried(); else throughSpot(); };
  const setDepth = v => {
    const was = depth, [a, b] = limits(); depth = clamp(v, a, b); if (!held()) return;
    spot.addScaledVector(heldN, was - depth); if (!inside(spot)) spot = faceMiddle();
  };

  const measure = (() => {
    let pts = [], active = false;
    return {
      get active() { return active; },                                                         // the page is measuring
      get state() { return ['first', 'second', 'both'][pts.length]; },                         // the tap it waits for, or 'both' when there is a length
      get points() { return pts.map(p => p.clone()); },                                        // 0 to 2 Vector3, volume space
      get length() { return pts.length === 2 ? pts[0].distanceTo(pts[1]) * 10 : null; },       // millimetres, or null
      start() { active = true; pts = []; },                                                    // the Measure button
      // a tap on the scan at p (vol.pick(ray)?.p, volume space); null and broken points do nothing. After both, a tap starts over. Returns state.
      tap(p) {
        if (!p || !ok(p.x) || !ok(p.y) || !ok(p.z)) return this.state; active = true; if (pts.length === 2) pts = [];
        if (!pts.length || pts[0].distanceTo(p) > 0.01) pts.push(V(p.x, p.y, p.z)); return this.state; // the same spot twice is a double tap
      },
      clear() { pts = []; },                                                                   // take the line away, go on measuring
      done() { pts = []; active = false; },                                                    // take the line away and stop
    };
  })();

  const scale = (() => {
    let device = 96 / 2.54, now = device, mode = 'true';
    const set = (px, m) => { now = clamp(px, device * 0.01, device * 20); mode = m; return now; };
    return {
      get device() { return device; }, set device(v) { if (!ok(v) || v <= 0) return; if (mode !== 'fit') now *= v / device; device = v; }, // CSS px in one real cm: from section-size.js
      get pxPerCm() { return now; },                                                           // CSS px one cm of the body covers now: also what slide() wants
      get percent() { return now / device * 100; },                                            // 100 = true size
      get mode() { return mode; },                                                             // 'true' | 'fit' | 'percent': the ticked line of the menu
      trueSize() { return set(device, 'true'); },                                              // 1:1. This and the next three return the new pxPerCm
      set(percent) { return ok(percent) && percent > 0 ? set(device * percent / 100, 'percent') : now; },
      zoom(k) { return ok(k) && k > 0 ? set(now * k, 'percent') : now; },                       // for a zoom gesture
      // the whole body (or its box) inside w x h CSS px, as it is turned now; margin = the share of the screen it may fill
      fit(w, h, margin = 0.9) { if (!(ok(w) && ok(h) && w > 0 && h > 0 && margin > 0)) return now; return set(margin * Math.min(w / (2 * most(eye.right)), h / (2 * most(eye.up))), 'fit'); },
      // cm between a perspective camera and the pivot that gives this size, on a picture h CSS px high with that vertical angle in degrees
      distance(h, fov) { return h / 2 / Math.tan(fov * Math.PI / 360) / now; },
    };
  })();

  // where volume point p falls in a flat view: [x, y], 0..1, x to the right and y DOWN the picture
  const inFlat = (f, p) => { const x = p.clone().sub(mid); return [0.5 + x.dot(f.right) / (2 * half(f.right)), 0.5 - x.dot(f.up) / (2 * half(f.up))]; };
  const tidy = v => Math.abs(v) < 1e-9 ? 0 : clamp(v, 0, 1);

  return {
    measure, scale,
    get pivot() { return mid.clone(); },                                                       // the middle of the box, volume space: turn the body about this
    // The knife is in use. Off lets go of lock and flat view. On puts it back in the middle if it would miss the body.
    get on() { return on; }, set on(v) { v = !!v; if (v === on) return; if (!v) { if (held()) { locked = false; flatName = null; release(); } on = false; } else { on = true; if (reach === null && !cuts()) { const [a, b] = limits(); depth = edge ? (a + b) / 2 : 0; } } },
    // Fixed in the body. Setting it to true does nothing unless through(). Letting go turns the plane to the viewer again, about the cut face.
    get locked() { return locked; }, set locked(v) { v = !!v; if (v === locked) return; if (v) { if (!on || !cuts()) return; if (!held()) { depth = now(); spot = faceMiddle(); heldN = eye.toward.clone(); } locked = true; } else { locked = false; if (!held()) release(); } },
    get flat() { return flatName; },                                                           // 'axial' | 'coronal' | 'sagittal' | null: the view align() holds
    // cm past the middle of the box; setting it stops at the box
    get depth() { return now(); }, set depth(v) { if (ok(v)) setDepth(v); },
    // the depths between which the knife shows something, for a slider: from = nothing cut yet, to = a last piece is left
    get range() { const [from, to] = limits(); return { from, to: edge ? to - (to - from) * 0.05 : to }; },
    // how far the body reaches sideways and up or down from the middle, as it is turned now, in cm
    get reachX() { return most(eye.right); }, get reachY() { return most(eye.up); },
    get plane() { return on ? planeNow() : null; },                                            // { n, d } now, or null when off

    // Call on every picture. view = viewOf(camera, vol.group). Returns the plane for vol.cuts([plane]), or null when off (vol.cuts([])).
    // reach (AR only): the phone is the knife; a free plane stands that far ahead of it, in the camera's own units. A broken view is ignored.
    update({ view, reach: ahead } = {}) {
      const e = view?.elements;
      if (e && e.every(ok) && [0, 4, 8].every(i => Math.hypot(e[i], e[i + 1], e[i + 2]) > 1e-9)) {
        const z = eye.toward.set(e[8], e[9], e[10]); eye.unit = z.length(); z.normalize(); eye.up.set(e[4], e[5], e[6]).addScaledVector(z, -z.dot(eye.up)).normalize(); eye.right.crossVectors(eye.up, z);
        eye.at = V(e[12], e[13], e[14]); reach = ok(ahead) && ahead >= 0 ? ahead : null; if (reach === null) extra = 0; if (!held() && reach !== null) carried();
      }
      return this.plane;
    },

    // Moves the knife by px of finger travel; pxPerCm = CSS px one cm of the body covers (scale.pxPerCm). Positive = deeper, more is cut away. Returns depth.
    slide(px, pxPerCm) {
      const cm = px / pxPerCm; if (!on || !ok(cm) || !(pxPerCm > 0) || !cm) return depth;
      if (reach !== null && !held()) { extra = clamp(extra + cm, -reach * eye.unit, 300); carried(); return depth; }
      const at = now(), a = limits()[0], b = this.range.to; if (cm > 0 ? at >= b : at <= a) return at; // already past the body: not pulled in
      setDepth(clamp(clamp(at, a, limits()[1]) + cm, a, b)); return depth;
    },

    // A tap on a small view. Holds the knife in that flat plane, through the spot being looked at, and returns the turn (Quaternion) the body must go to
    // so that the plane faces the viewer: set it on vol.group.quaternion with easeTurn(), and place the group with placeGroup(). The same name again lets go and returns null (as does an unknown name).
    // cameraTurn = the camera's world quaternion if it is not zero. from = the group's quaternion now (optional): the answer is then written on the same side.
    align(name, cameraTurn, from) {
      const f = flatOf(name); if (!f) return null;
      if (flatName === name) { flatName = null; if (!held()) release(); return null; }
      const turn = (r, u, t) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, t)).invert(), to = turn(f.right, f.up, f.toward), start = turn(eye.right, eye.up, eye.toward);
      if (!held()) { depth = now(); spot = faceMiddle(); } heldN = f.toward.clone(); flatName = name; throughSpot(); setDepth(depth);
      if (cameraTurn) { to.premultiply(cameraTurn); start.premultiply(cameraTurn); }
      if (to.dot(from || start) < 0) to.set(-to.x, -to.y, -to.z, -to.w); return to;
    },

    // Does the cut go through the scan? Lock, Measure and Solid show only then. A plane that just touches the box, or a knife that is off, does not.
    through() { return on && cuts(); },
    // The outline of the cut face in volume space (Vector3[]), [] when it misses or is off.
    outline,

    // One small view -> { poly, arrow, letters, width, height }, or null for an unknown name.
    //   poly = the cut's outline [[x, y]...], 0..1, y DOWN, [] when it misses. Seen edge on it is a thin line: draw the stroke, not only the fill.
    //   arrow = { x, y, angle, dir }: on the middle of the cut, where the viewer looks. angle in radians, clockwise from "right" (as CSS and canvas turn).
    //   dir = 'side' (draw the arrow), 'towards' (looking out of the picture: a dot) or 'away' (into it: a cross).
    //   letters = { left, right, top, bottom }. width, height = the view in cm: draw it with that shape or the angle is wrong.
    locator(name) {
      const f = flatOf(name); if (!f) return null; const poly = outline(), [x, y] = inFlat(f, poly.length ? centroid(poly) : mid);
      const lx = -eye.toward.dot(f.right), ly = -eye.toward.dot(f.up), lz = -eye.toward.dot(f.toward);
      return { poly: poly.map(p => inFlat(f, p).map(tidy)), arrow: { x, y, angle: Math.hypot(lx, ly) < 1e-9 ? 0 : Math.atan2(-ly, lx), dir: lz > 0.93 ? 'towards' : lz < -0.93 ? 'away' : 'side' }, letters: f.letters, width: 2 * half(f.right), height: 2 * half(f.up) };
    },
    // The flat slice behind a small view, through the middle of the cut -> { n, d, up, right }, for vol.slice(n, d, up, w, h). right = up x n.
    flatPlane(name) { const f = flatOf(name); if (!f) return null; const p = held() ? spot : faceMiddle(); return { n: f.toward.clone(), d: f.toward.dot(p), up: f.up.clone(), right: f.right.clone() }; },
    // Volume point p in that small view -> [x, y], 0..1, y down (outside the box: below 0 or above 1), or null.
    flatPoint(name, p) { const f = flatOf(name); return f ? inFlat(f, p) : null; },
    // The same knife for another block of the same body, in the same space (the whole person, then the head): it goes on cutting where k (the knife before) cuts, held as it was held, at the same size on the screen.
    // If that place does not go through this block, or only grazes it, it goes to the middle. -> was the place kept? Call update() after it.
    take(k) {
      const p = k.plane; measure.done(); extra = 0; reach = null; scale.device = k.scale.device; scale.set(k.scale.percent); on = k.on; locked = k.locked; flatName = k.flat; if (!p) { depth = 0; return false; }
      eye.toward.copy(p.n); heldN = p.n.clone(); depth = p.n.dot(mid) - p.d; const [lo, hi] = span(p.n), kept = -depth > lo + (hi - lo) * 0.05 && -depth < hi - (hi - lo) * 0.05; if (!kept) depth = -(lo + hi) / 2; spot = faceMiddle(); return kept;
    },
    // The Reset button: on, free, in the middle, nothing measured. The size on the screen is left alone.
    reset() { on = true; locked = false; flatName = null; depth = 0; extra = 0; spot = mid.clone(); measure.done(); if (reach !== null) carried(); },
  };
}
