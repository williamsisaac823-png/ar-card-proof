// Where things are, for Air slice. Sums only: no page, no drawing.
// Three spaces:  page = CSS pixels, y down, already flipped like a mirror.   camera = centimetres, three.js style (x right in the picture as the
// camera sees it, y up, looking down -z).   body = the volume's own centimetres (x to the body's left, y up, z to the front).
// The page is the mirror image of the camera picture, so every hand sign, which is read on the page, has its x turned round on the way in.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export const view = (W, H, F, mirror = true) => ({ W, H, F, m: mirror ? -1 : 1 }); // F: how many page pixels one centimetre is, at one centimetre from the camera
export const toPage = (v, c) => { const k = v.F / Math.max(0.01, -c.z); return { x: v.W / 2 + v.m * c.x * k, y: v.H / 2 - c.y * k }; };
export const fromPage = (v, x, y, z) => { const k = -z / v.F; return V(v.m * (x - v.W / 2) * k, (v.H / 2 - y) * k, z); };
export const flip = (v, n) => V(v.m * n[0], n[1], n[2]); // a direction read on the page -> camera
export const flipTurn = (v, q) => v.m < 0 ? new THREE.Quaternion(q.x, -q.y, -q.z, q.w) : q.clone(); // the same for a turn: in a mirror, turns about the upright axis run the other way

// A pose: where the body stands in front of the camera. { p: Vector3, q: Quaternion, s: size }
export const poseFrom = ({ R, t }, s = 1) => ({ p: V(...t), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1)), s });
export const copy = P => ({ p: P.p.clone(), q: P.q.clone(), s: P.s });
export const out = (P, b) => V(b.x, b.y, b.z).multiplyScalar(P.s).applyQuaternion(P.q).add(P.p); // body -> camera
export const into = (P, c) => c.clone().sub(P.p).applyQuaternion(P.q.clone().invert()).divideScalar(P.s); // camera -> body
export const mix = (A, B, k) => ({ p: A.p.clone().lerp(B.p, k), q: A.q.clone().slerp(B.q, k), s: A.s * Math.pow(B.s / A.s, k) });

// The skull in the hand. base: its pose when the hand closed. d: the hand's { dx, dy, scale, rotation } since then, from gestures.js.
export const SIZE = [0.35, 2.6];
export function held(v, base, d) { const at = toPage(v, base.p), p = fromPage(v, clamp(at.x + d.dx, 0, v.W), clamp(at.y + d.dy, 0, v.H), base.p.z); return { p, q: flipTurn(v, d.rotation).multiply(base.q), s: clamp(base.s * d.scale, ...SIZE) }; }

// The two ends of a box along a direction
export function span(B, n) { let lo = 0, hi = 0; for (const k of ['x', 'y', 'z']) { const a = n[k] * B.min[k], b = n[k] * B.max[k]; lo += Math.min(a, b); hi += Math.max(a, b); } return [lo, hi]; }
// A plane in front of the camera -> a cut in the body. The side that goes is the one towards the viewer, so the cut face is always seen;
// near edge-on it keeps the side it had, or the halves would swap back and forth.
export function cutFrom(P, n, at, was = 0) { const to = P.p.clone().negate().normalize(), f = n.dot(to), sign = was && Math.abs(f) < 0.25 ? was * 1 : f < 0 ? -1 : 1, b = n.clone().multiplyScalar(sign).applyQuaternion(P.q.clone().invert()).normalize(); return { n: b, d: b.dot(into(P, at)), sign }; }
// Where the knife hand is, in depth: against the hand that holds the skull, because both are measured the same way. near: log of (knife hand size / holding hand size).
export const knifeDepth = (P, near, reach) => P.p.z + clamp(P.p.z * (Math.exp(-near) - 1), -reach, reach);

// With one free hand there is no second hand to measure against. So the first cut starts in the middle of the skull (or on the cut that is there already), whatever the distance,
// and from then on the hand moves it: sideways as on the screen, nearer and further by how much bigger or smaller the hand looks.
export function soloStart(P, B, was = null) { const m = B.min.clone().add(B.max).multiplyScalar(0.5); if (was) { const [lo, hi] = span(B, was.n), share = (hi - was.d) / (hi - lo); if (share > 0.2 && share < 0.8) return m.addScaledVector(was.n, was.d - was.n.dot(m)); } return m.add(P.p.clone().negate().normalize().applyQuaternion(P.q.clone().invert())); }
export function soloAt(v, P, start, k, reach) { const c = out(P, start.at), a = fromPage(v, start.x, start.y, c.z), b = fromPage(v, k.x, k.y, c.z), go = clamp((Math.log(k.k) - start.l) * reach / 0.35, -reach, reach); return c.add(b.sub(a)).add(V(0, 0, go)); }

// The outermost points of the skull, and the box they fill on the page. Name tags stay out of that box.
export function hull(scan) {
  const [nx, ny, nz] = scan.dims, L = scan.label, bone = new Uint8Array(256), ways = []; for (const l of scan.labels || []) if (l.group === 'bone') bone[l.i] = 1; const N = neckParts(scan); for (const i of N) bone[i] = 0;
  for (let i = 0; i < 80; i++) { const y = 1 - 2 * (i + 0.5) / 80, r = Math.sqrt(1 - y * y), a = i * 2.39996; ways.push([r * Math.cos(a), y, r * Math.sin(a)]); } const best = new Float32Array(80).fill(-1e9), at = ways.map(() => V());
  if (L) for (let z = 0; z < nz; z += 2) for (let y = 0; y < ny; y += 2) for (let x = 0; x < nx; x += 2) if (bone[L[(z * ny + y) * nx + x]]) { const p = [scan.origin[0] + x * scan.voxel, scan.origin[1] + y * scan.voxel, scan.origin[2] + z * scan.voxel]; for (let i = 0; i < 80; i++) { const d = ways[i][0] * p[0] + ways[i][1] * p[1] + ways[i][2] * p[2]; if (d > best[i]) { best[i] = d; at[i].set(...p); } } }
  if (best[0] < -1e8) { const B = bounds(scan); return [...Array(8)].map((_, i) => V(i & 1 ? B.max.x : B.min.x, i & 2 ? B.max.y : B.min.y, i & 4 ? B.max.z : B.min.z)); } return at;
}
export function onPage(v, P, points) { const o = { l: 1e9, t: 1e9, r: -1e9, b: -1e9 }; for (const h of points) { const p = toPage(v, out(P, h)); o.l = Math.min(o.l, p.x); o.r = Math.max(o.r, p.x); o.t = Math.min(o.t, p.y); o.b = Math.max(o.b, p.y); } return o; }

// ---------- the glass box. walls: how far each one has been pushed in, centimetres. side: which side wall (+1 the body's left, -1 its right)
export const WALLS = ['front', 'side', 'top'];
export const normal = (id, side) => id === 'front' ? V(0, 0, 1) : id === 'top' ? V(0, 1, 0) : V(side, 0, 0);
export function wallAt(B, id, side, push) { const n = normal(id, side); return { n, d: span(B, n)[1] - push }; }
export const wallCuts = (B, box) => WALLS.filter(id => box[id] > 0.02).map(id => ({ ...wallAt(B, id, box.side_, box[id]), id }));
export const deepest = (B, id, side) => { const [lo, hi] = span(B, normal(id, side)); return (hi - lo) * 0.97; };
export function corners(B, id, side, push) { // the wall's four corners in body space, going round
  const { d } = wallAt(B, id, side, push), a = B.min, b = B.max; return id === 'front' ? [V(a.x, a.y, d), V(b.x, a.y, d), V(b.x, b.y, d), V(a.x, b.y, d)] : id === 'top' ? [V(a.x, d, a.z), V(b.x, d, a.z), V(b.x, d, b.z), V(a.x, d, b.z)] : [V(side * d, a.y, a.z), V(side * d, b.y, a.z), V(side * d, b.y, b.z), V(side * d, a.y, b.z)]; }
export const sideFor = P => { const x = V(1, 0, 0).applyQuaternion(P.q), to = P.p.clone().negate().normalize(); return x.dot(to) >= 0 ? 1 : -1; };
// How far a wall moves for a drag of dx, dy pixels. A wall that faces the viewer hardly moves on the screen when it is pushed, so then dragging down pushes it in.
export function wallDrag(v, P, B, id, side, push, dx, dy) {
  const n = normal(id, side), q = corners(B, id, side, push), c = q.reduce((s, p) => s.add(p), V()).multiplyScalar(0.25), a = toPage(v, out(P, c)), b = toPage(v, out(P, c.clone().add(n))), k = v.F * P.s / Math.max(1, -P.p.z); let ax = b.x - a.x, ay = b.y - a.y; const l = Math.hypot(ax, ay), least = 0.4 * k;
  if (l < least) { const w = l / least, u = l > 1e-6 ? [ax / l, ay / l] : [0, -1]; ax = u[0] * w; ay = u[1] * w - (1 - w); const m = Math.hypot(ax, ay) || 1; ax *= least / m; ay *= least / m; }
  return clamp(push - (dx * ax + dy * ay) / (ax * ax + ay * ay), 0, deepest(B, id, side));
}
const away = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); };
const within = (p, Q) => { let s = false; for (let i = 0, j = 3; i < 4; j = i++) if ((Q[i].y > p.y) !== (Q[j].y > p.y) && p.x < (Q[j].x - Q[i].x) * (p.y - Q[i].y) / (Q[j].y - Q[i].y) + Q[i].x) s = !s; return s; };
// Which wall is under a point: its handle first, then its edges, then the front-most wall under it. reach: pixels.
export function wallUnder(v, P, B, box, x, y, reach) {
  let best = null; for (const id of WALLS) { const Q = corners(B, id, box.side_, box[id]).map(c => toPage(v, out(P, c))), h = handle(Q), p = { x, y }, dh = Math.hypot(x - h.x, y - h.y) * 0.7, de = Math.min(...Q.map((q, i) => away(p, q, Q[(i + 1) % 4]))), d = Math.min(dh, de + 4, within(p, Q) ? reach * 0.95 : 1e9); if (d < reach && (!best || d < best.d)) best = { id, d }; } return best?.id || null; }
export const handle = Q => ({ x: Q.reduce((s, q) => s + q.x, 0) / 4, y: Q.reduce((s, q) => s + q.y, 0) / 4 });

// The tight box round the parts worth cutting: bone, brain and eyes (the neck's soft tissue would make the box far too big).
// The neck does not belong to a skull in the hand. A slanted plane from under the chin to the back of the skull takes it off, and what hangs down into it from above is left out by name.
export const NECK = { n: V(0, -0.887, -0.462).normalize(), d: 6.63 }; // as steep as the jaw and the back of the skull allow, so little is left under the skull
export const HANGS = /^(occipital-artery|jaw-and-scalp-veins|superficial-temporal-artery|facial-artery|parotid-|submandibular-gland)/; // these lie on the outside of the skull: without the neck and the muscles they hang in the air as loose scraps
export function neckParts(scan) { const [nx, ny, nz] = scan.dims, low = new Uint16Array(256).fill(65535), L = scan.label; if (L) for (let z = 0; z < nz; z += 2) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x += 2) { const i = L[(z * ny + y) * nx + x]; if (i && y < low[i]) low[i] = y; }
  const y0 = (-11 - scan.origin[1]) / scan.voxel; return new Set((scan.labels || []).filter(l => /^(atlas|axis|vertebra|hyoid|spin|suboccipital)/.test(l.id) || (low[l.i] < y0 && !['skin', 'fat', 'fluid'].includes(l.group) && !/mandible|cheek|brain|medulla/.test(l.id))).map(l => l.i)); }
export function bounds(scan, groups = ['bone', 'brain', 'eye']) {
  const [nx, ny, nz] = scan.dims, on = new Uint8Array(256), step = Math.max(1, Math.floor(Math.max(nx, ny, nz) / 128)); for (const l of scan.labels || []) if (groups.includes(l.group)) on[l.i] = 1;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], L = scan.label; if (L) for (let z = 0; z < nz; z += step) for (let y = 0; y < ny; y += step) for (let x = 0; x < nx; x += step) if (on[L[(z * ny + y) * nx + x]]) { const p = [x, y, z]; for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; } }
  const jaw = (scan.labels || []).find(l => l.id === 'mandible')?.i; if (L && jaw && hi[0] >= 0) { let y0 = 1e9; for (let z = 0; z < nz; z++) for (let y = 0; y < Math.min(ny, y0); y++) for (let x = 0; x < nx; x++) if (L[(z * ny + y) * nx + x] === jaw) { y0 = y; break; } if (y0 < 1e9) lo[1] = Math.max(lo[1], y0); } // the head ends at the chin: the neck bones below it stay outside the box
  if (hi[0] < 0) { lo.fill(0); [nx, ny, nz].forEach((n, k) => { hi[k] = n - 1; }); } const at = (i, k) => scan.origin[k] + i * scan.voxel; return { min: V(...lo.map((i, k) => at(i, k) - 0.2)), max: V(...hi.map((i, k) => at(i + step, k) + 0.2)) };
}
