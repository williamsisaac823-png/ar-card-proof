// The cut inside an arm, a leg or the trunk: from a spot on the page to the spot in the model's body that lies there, at any depth. Sums only, tested in node; air-body.js draws with it and the shader there does the same sums.
// Every bone has its own flat cut: it holds the bone's middle line and is turned to the camera. A bent arm is therefore cut along its bones, not straight through the air beside them.
// Atlas: the model's own space, centimetres, x to its left, y up, z to the front. A limb map { m: 3 columns, t } takes a spot of the atlas to the front of the camera (bodyfit.js).
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), mul = (M, v) => [0, 1, 2].map(r => M[0][r] * v[0] + M[1][r] * v[1] + M[2][r] * v[2]);
export const invert = ({ m, t }) => { const [a, b, c] = m, x = cross(b, c), y = cross(c, a), z = cross(a, b), d = dot(a, x) || 1e-9, r = [0, 1, 2].map(i => [x[i] / d, y[i] / d, z[i] / d]); return { m: r, t: mul(r, t).map(v => -v) }; };
export const put = (L, p) => add(L.t, mul(L.m, p));

// The middle lines, measured in the scans: limb (for the left side, as an offset in a side's seven), from, to, how wide the part is beside it, and how far the skin lies in front and behind, at both ends.
export const CORE = {
  arm: [[1, [17, -20, -2.6], [21.7, -47.6, -4.1], 6.6, [6.4, 5.6], [6.8, 3.0]], [2, [21.7, -47.6, -4.1], [25.9, -72, 0.9], 4.7, [5.6, 2.8], [3.0, 2.2]], [3, [25.9, -72, 0.9], [27.4, -81.5, 3.9], 5, [2.9, 1.7], [2.1, 1.7]], [3, [27.4, -81.5, 3.9], [28.2, -90, 8.5], 5, [1.7, 1], [1.7, 1]]],
  leg: [[4, [10.8, -72, -0.9], [7.6, -112, -1.2], 9.6, [9.5, 5], [9.5, 5.8]], [5, [7.6, -112, -1.2], [7.6, -149, -3.6], 6.4, [5, 2.8], [6.4, 4.8]], [6, [7.4, -150, -3.6], [10.5, -159, 7], 5.4, [4, 2.4], [4, 2.4]]],
  trunk: [['chest', [0, -18, -1], [0, -48, 0], 19, [8, 11], [9, 11]], ['hips', [0, -48, 0], [0, -84, 0], 18, [11, 11], [11, 11.5]]],
  neck: [['head', [0, -3, -0.5], [0, -13, -1.2], 9, [9, 6], [9, 7]], ['chest', [0, -13, -1.2], [0, -25, -1.6], 9, [6, 9], [7, 9]]],
};
export const SCANS = { arm: ['arm', 'hand'], leg: ['leg'], trunk: ['chest', 'belly'], neck: ['head', 'chest'], whole: ['body'] };
export const limbOf = (k, side) => k === 'hips' ? 0 : k === 'chest' ? 1 : k === 'head' ? 2 : 3 + side * 7 + k;
const FINGER = [1.6, 1.25, 1.1, 1.05], turned = a => { const v = unit(a); return v; };

// The forearm and the hand from a tracked hand: J its 21 points, E the elbow. Rolled about its length the way the knuckles lie, by the model's own knuckles. (bodyfit.js goes by the body tracker's idea of a hand, which lies elsewhere.)
const HAND = { e: [22.09, -48.29, -1.94], w: [26.53, -74.2, 1.93], i: [29.49, -83.1, 3.87], p: [23.74, -81.74, 4.17] };
export function foreLimbs(J, E, side, size) { const f = p => side ? [-p[0], p[1], p[2]] : p, e = f(HAND.e), w = f(HAND.w), i = f(HAND.i), p = f(HAND.p), one = (a, b, x, A, B, X, wide) => { const y0 = unit(sub(b, a)), y1 = unit(sub(B, A)), x0 = unit(add(x, y0, -dot(x, y0))), x1 = unit(add(X, y1, -dot(X, y1))), z0 = cross(x0, y0), z1 = cross(x1, y1), l = len(sub(B, A)) / len(sub(b, a)), m = [0, 1, 2].map(c => [0, 1, 2].map(r => x1[r] * x0[c] * wide + y1[r] * y0[c] * l + z1[r] * z0[c] * wide)); return { m, t: sub(A, mul(m, a)) }; }, k = len(sub(J[9], J[0])) / 9.2;
  return [one(e, w, sub(i, p), E, J[0], sub(J[5], J[17]), size), one(w, mix(i, p, 0.5), sub(i, p), J[0], mix(J[5], J[17], 0.5), sub(J[5], J[17]), k)]; }
// The bones of one part, in front of the camera. L: the 17 limb maps. hand: null or { J: 21 points, M: 20 maps of 16 numbers (handbones.js), base: 4 finger-bases } when the hand itself is followed.
// share: how deep the cut is, 0 at the skin in front, 1 at the skin behind. -> [{ a, b, n, w: half its width, inv: camera to atlas, prev, next, limb, flip: the scan is of the other side }]
export function bones(group, side, L, share, hand = null) {
  const out = [], one = (limb, a, b, w, f, k, inv, scale, extra) => {
    const mid = mix(a, b, 0.5), v = unit(mid.map(x => -x)), ax = unit(sub(b, a)), face = (p, q) => { const x = unit(sub(q, p)), n = add(v, x, -dot(v, x)); return unit(len(n) < 0.35 ? add(n, v, 0.5) : n); }, n = face(a, b), off = i => (f[i] + (-k[i] - f[i]) * share) * scale, A = add(a, n, off(0)), B = add(b, n, off(1)); out.push({ a: A, b: B, n: face(A, B), w: w * scale, inv, limb, prev: -1, next: -1, axis: ax, deep: (f[0] + f[1] + k[0] + k[1]) / 2 * scale, ...extra }); },
    size = m => Math.cbrt(Math.abs(dot(m[0], cross(m[1], m[2])))), chain = (g, s) => { const first = out.length, flip = s === 1; for (const [k, a, b, w, f, q] of CORE[g]) { if (hand && g === 'arm' && k === 3) break; const l = limbOf(k, s), x = p => put(L[l], flip ? [-p[0], p[1], p[2]] : p); one(l, x(a), x(b), w, f, q, invert(L[l]), size(L[l].m), { flip: flip && group !== 'whole' }); } for (let i = first; i < out.length; i++) { if (i > first) out[i].prev = i - 1; if (i < out.length - 1) out[i].next = i + 1; } };
  if (group === 'whole') { chain('trunk', 0); chain('neck', 0); for (const s of [0, 1]) { chain('arm', s); chain('leg', s); } } else chain(group, side ?? 0);
  if (hand && group === 'arm') { const J = hand.J, k = len(sub(J[9], J[0])) / 9.2, l = limbOf(3, side ?? 0), last = out.length - 1, bone = (i, a, b, w, r) => { const M = hand.M[i], m = { m: [[M[0], M[1], M[2]], [M[4], M[5], M[6]], [M[8], M[9], M[10]]], t: [M[12], M[13], M[14]] }, v = invert(m); v.t[1] -= 160; one(l, a, b, w, [r, r * 0.92], [r, r * 0.92], v, k, { flip: false, own: true }); return out.length - 1; }; // the hand bones were measured from the floor, 160 cm lower
    const palm = mix(J[5], J[17], 0.5), c = bone(0, J[0], mix(J[0], palm, 0.42), 4.4, 2.2); if (last >= 0) { out[c].prev = last; out[last].next = c; }
    const run = (i, P) => { let was = -1; for (let j = 0; j < P.length - 1; j++) { const n = bone(i + j, P[j], P[j + 1], FINGER[Math.min(3, j + (P.length === 4 ? 1 : 0))] * (P.length === 4 && !j ? 1.5 : 1), [1.7, 1.15, 1, 0.9][Math.min(3, j + (P.length === 4 ? 0 : 0))]); if (was >= 0) { out[n].prev = was; out[was].next = n; } was = n; } };
    run(1, [J[1], J[2], J[3], J[4]]); for (let f = 0; f < 4; f++) run(4 + f * 4, [hand.base[f], ...[5, 6, 7, 8].map(j => J[j + f * 4])]); }
  return out;
}
// Where the ray d (from the camera, z = -1) meets the cut of one bone, and how well it lies on that bone: 0 on its line, 1 at its edge
export function meet(s, d) { const q = dot(s.n, d); if (Math.abs(q) < 1e-5) return null; const k = dot(s.n, s.a) / q; if (k <= 0) return null; const c = d.map(v => v * k), ab = sub(s.b, s.a), l = len(ab) || 1e-6, r = sub(c, s.a), t = dot(r, ab) / (l * l), lat = dot(r, cross(s.n, ab)) / l, over = Math.max(0, -t, t - 1) * l; return { c, t, score: Math.hypot(lat, over) / s.w, l }; }
export const BEND = 0.22, REACH = 1.45; // how much of a bone near a joint goes over into the next one, and how far beside a bone something is still looked for
// Of two bones over each other the nearer one is seen, so a folded finger lies on the palm
export const rank = m => m.score + Math.max(0, m.score - 0.9) * 4 - m.c[2] * 0.25;
// -> { p: the spot in the atlas, on the side the scan is of, c: in front of the camera, i: which bone }, or null beside the part
export function through(S, d) {
  let best = null, i = -1; S.forEach((s, j) => { const m = meet(s, d); if (m && m.score <= REACH && (!best || rank(m) < rank(best))) { best = m; i = j; } }); if (!best || best.score > REACH) return null; const s = S[i], at = (s, c) => { const p = put(s.inv, c); return s.flip ? [-p[0], p[1], p[2]] : p; }; let p = at(s, best.c);
  const j = best.t < 0.5 ? s.prev : s.next, near = best.t < 0.5 ? best.t : 1 - best.t; if (j >= 0 && near < BEND) { const m = meet(S[j], d); if (m) { const k = Math.max(0, near) / BEND; p = mix(p, at(S[j], m.c), 0.5 * (1 - k * k * (3 - 2 * k))); } } return { p, c: best.c, i };
}
// An arm hangs beside the trunk in the model, and its scan holds some of that trunk. What does not go along with the arm is left out.
export const kept = (group, p) => group === 'arm' ? p[0] > (p[1] > -30 ? 12.3 : p[1] > -38 ? 12.3 + (-30 - p[1]) / 8 * 2.9 : 15.2 + Math.min(2.2, Math.max(0, -38 - p[1]) / 8 * 2.2)) || p[1] < -70 && p[0] > 19 : group === 'leg' ? p[1] < -68 : true;
