// The live hand's joints: angles in, one turn and one shift per bone out. Pure sums, tested in node.
// Hand space, centimetres, a LEFT hand: origin in the wrist, y to the middle knuckle, z out of the back, x to the thumb. A right hand is the same model seen in a mirror.
// A pose is made of angles only (radians), so no bone is ever stretched:
//   finger[0..3] = { f, a, p, d }   index..little: knuckle bend, knuckle spread (+ to the thumb side), middle joint bend, end joint bend
//   thumb = { x, z, r, m, i }       base joint: where the palm bone points (sideways, out of the palm), its roll; knuckle bend, end joint bend
//   wrist = turn of the forearm against the hand
import { add, sub, mul, dot, cross, unit, clamp, step, RAD, ONE, qmul, qinv, spin, turn, arc, fromAxes, lay, len } from './hand-math.js';
export const LIMIT = { f: [-30, 98], a: [-24, 24], p: [-8, 112], d: [-10, 82], m: [-15, 68], i: [-28, 88], tx: [-45, 40], tz: [-38, 48], r: [-30, 52] };
const lim = (v, k) => clamp(Number.isFinite(v) ? v : 0, LIMIT[k][0] * RAD, LIMIT[k][1] * RAD), X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
export const copy = P => ({ finger: P.finger.map(f => ({ ...f })), thumb: { ...P.thumb }, wrist: [...P.wrist] });
export const flat = P => [...P.finger.flatMap(f => [f.f, f.a, f.p, f.d]), P.thumb.x, P.thumb.z, P.thumb.r, P.thumb.m, P.thumb.i], unflat = (v, wrist = ONE) => ({ finger: [0, 1, 2, 3].map(k => ({ f: v[k * 4], a: v[k * 4 + 1], p: v[k * 4 + 2], d: v[k * 4 + 3] })), thumb: { x: v[16], z: v[17], r: v[18], m: v[19], i: v[20] }, wrist: [...wrist] });
export const blend = (A, B, t) => { const a = flat(A), b = flat(B); return unflat(a.map((v, i) => v + (b[i] - v) * t), A.wrist); };

export function createRig(info) {
  const { names, origin: O, frame: F, tip: TIP } = info.rig, at = n => names.indexOf(n), N = names.length, Q0 = F.map(f => fromAxes(...f)), D = 'arm hand mc1 pp1 dp1'.split(' ').map(at), axis = info.rig.arm;
  const fing = [2, 3, 4, 5].map(f => ['mc', 'pp', 'mp', 'dp'].map(k => at(k + f)));
  // a hinge: how far it is bent in the model as it lies, and what is left over (the bones' own small twist)
  const bend = q => { const y = turn(q, Y); return Math.atan2(-y[2], y[1]); }, hinge = (p, c) => { const rel = qmul(qinv(Q0[p]), Q0[c]), g = bend(rel); return { g, c: qmul(spin(X, g), rel) }; };
  // directions of a finger's first bone, told by bend and spread in its palm bone's frame
  const aim = (f, a) => qmul(spin(X, -f), spin(Z, -a)), told = d => ({ f: Math.atan2(-d[2], d[1]), a: Math.asin(clamp(d[0], -1, 1)) });
  const knuckle = fing.map(([mc, pp]) => { const rel = qmul(qinv(Q0[mc]), Q0[pp]), t = told(turn(rel, Y)); return { ...t, c: qmul(qinv(aim(t.f, t.a)), rel) }; }), mid = fing.map(([, pp, mp]) => hinge(pp, mp)), end = fing.map(([, , mp, dp]) => hinge(mp, dp)), tm = hinge(D[2], D[3]), ti = hinge(D[3], D[4]);
  // the thumb's palm bone: its direction as it lies, and two axes across it: sideways (in the palm's plane) and out of the palm
  const t0 = turn(Q0[D[2]], Y), tz = unit(sub([0, 0, -1], mul(t0, dot([0, 0, -1], t0)))), tx = cross(tz, t0), side = dot(tx, X) > 0 ? tx : mul(tx, -1);
  const thumbDir = (x, z) => { const l = Math.hypot(x, z); if (l < 1e-6) return t0; const s = Math.sin(l) / l; return unit(add(mul(t0, Math.cos(l)), add(mul(side, x * s), mul(tz, z * s)))); }, thumbTold = d => { const c = dot(d, t0), l = Math.acos(clamp(c, -1, 1)), r = sub(d, mul(t0, c)), n = len(r) || 1; return { x: dot(r, side) / n * l, z: dot(r, tz) / n * l }; };
  // moving across the palm rolls the thumb so that its pad faces the fingers: a fixed amount that belongs to the direction, as the saddle joint does it
  const rollOf = (x, z) => clamp(-x * 0.55 + z * 0.35, LIMIT.r[0] * RAD, LIMIT.r[1] * RAD);
  const rest = { finger: knuckle.map((k, i) => ({ f: k.f, a: k.a, p: mid[i].g, d: end[i].g })), thumb: { x: 0, z: 0, r: 0, m: tm.g, i: ti.g }, wrist: [...ONE] };

  function limit(P) { const o = copy(P); o.finger.forEach(f => { f.f = lim(f.f, 'f'); const w = 1 - step(50 * RAD, 82 * RAD, f.f); f.a = clamp(lim(f.a, 'a'), -24 * RAD * w - 4 * RAD, 24 * RAD * w + 4 * RAD); f.p = lim(f.p, 'p'); f.d = lim(f.d, 'd'); }); const t = o.thumb; t.x = lim(t.x, 'tx'); t.z = lim(t.z, 'tz'); t.r = lim(t.r, 'r'); t.m = lim(t.m, 'm'); t.i = lim(t.i, 'i'); return o; }
  // the ring and little finger's palm bones come forward a little in a fist and when the little finger meets the thumb
  const cup = P => [0, 0, 5, 11].map((d, i) => d * RAD * step(25 * RAD, 85 * RAD, P.finger[Math.max(2, i)].f + 0.35 * Math.max(0, P.finger[i].a)));
  // -> per bone: q (turn) and o (where its joint is), in hand space; tips too
  function place(P, only) {
    const q = new Array(N), o = new Array(N), cu = cup(P); q[1] = ONE; o[1] = [0, 0, 0]; q[0] = qmul(P.wrist, Q0[0]); o[0] = [0, 0, 0];
    const T = P.thumb, d = thumbDir(T.x, T.z), sw = arc(t0, d), tq = qmul(spin(d, T.r), qmul(sw, Q0[D[2]])), hang = (p, c, rel) => { q[c] = qmul(q[p], rel); o[c] = add(o[p], turn(q[p], turn(qinv(Q0[p]), sub(O[c], O[p])))); };
    q[D[2]] = tq; o[D[2]] = O[D[2]]; hang(D[2], D[3], qmul(spin(X, -T.m), tm.c)); hang(D[3], D[4], qmul(spin(X, -T.i), ti.c));
    for (let k = 0; k < 4; k++) { if (only !== undefined && only !== k) continue; const [mc, pp, mp, dp] = fing[k], f = P.finger[k]; q[mc] = cu[k] ? qmul(spin(X, -cu[k]), Q0[mc]) : Q0[mc]; o[mc] = O[mc]; hang(mc, pp, qmul(aim(f.f, f.a), knuckle[k].c)); hang(pp, mp, qmul(spin(X, -f.p), mid[k].c)); hang(mp, dp, qmul(spin(X, -f.d), end[k].c)); }
    return { q, o };
  }
  const last = [D[4], ...fing.map(f => f[3])], tipIn = last.map((b, i) => turn(qinv(Q0[b]), sub(TIP[i], O[b])));
  const tip = (W, i) => add(W.o[last[i]], turn(W.q[last[i]], tipIn[i]));
  // the soft pad of a fingertip: a little before the tip, on the palm side
  const pad = (W, i) => add(W.o[last[i]], turn(W.q[last[i]], add(tipIn[i], [0, -0.42, i ? -0.62 : -0.72])));
  // the 21 points the tracker also has: wrist; thumb 1-4; index 5-8; ...
  const points = W => [[0, 0, 0], W.o[D[2]], W.o[D[3]], W.o[D[4]], tip(W, 0), ...fing.flatMap(([, pp, mp, dp], k) => [W.o[pp], W.o[mp], W.o[dp], tip(W, k + 1)])];
  // dual quaternions for the drawing: how every point that hangs on a bone has moved since the model as it lies
  function skin(W, out = new Float32Array(N * 8)) { for (let i = 0; i < N; i++) { const q = qmul(W.q[i], qinv(Q0[i])), t = sub(W.o[i], turn(q, O[i])); out.set(q, i * 8); out[i * 8 + 4] = 0.5 * (t[0] * q[3] + t[1] * q[2] - t[2] * q[1]); out[i * 8 + 5] = 0.5 * (-t[0] * q[2] + t[1] * q[3] + t[2] * q[0]); out[i * 8 + 6] = 0.5 * (t[0] * q[1] - t[1] * q[0] + t[2] * q[3]); out[i * 8 + 7] = -0.5 * (t[0] * q[0] + t[1] * q[1] + t[2] * q[2]); } return out; }
  const lie = points(place(rest)), palmPts = [0, 5, 9, 13, 17], palmW = [1.3, 1, 1.1, 1, 0.9];
  // 21 points of a left hand in any space (x right, y up, z to the viewer), any size -> where the hand is turned to, and its angles, straight from the points
  // twice: in a fist the palm itself is cupped, which looks like a turn of the hand until the bend is known
  const read = J => { const a = once(J, lie), P = limit(a.pose); return once(J, points(place(P))); };
  function once(J, lie) {
    const L = lay(palmPts.map(i => lie[i]), palmPts.map(i => J[i]), palmW), inv = qinv(L.q), G = (a, b) => unit(turn(inv, sub(J[b], J[a]))), P = copy(rest); P.wrist = [...ONE]; const plane = [];
    for (let k = 0; k < 4; k++) { const b = 5 + 4 * k, d1 = G(b, b + 1), d2 = G(b + 1, b + 2), d3 = G(b + 2, b + 3), [mc] = fing[k], t = told(turn(qinv(Q0[mc]), d1)), q1 = qmul(qmul(Q0[mc], aim(t.f, t.a)), knuckle[k].c), u = turn(qinv(q1), d2), p = Math.atan2(-u[2], u[1]), q2 = qmul(q1, qmul(spin(X, -p), mid[k].c)), w = turn(qinv(q2), d3), d = Math.atan2(-w[2], w[1]);
      P.finger[k] = { f: t.f, a: t.a, p, d }; plane.push(Math.abs(u[0])); }
    const d1 = G(1, 2), d2 = G(2, 3), d3 = G(3, 4), s = thumbTold(d1); let r = rollOf(s.x, s.z); const base = qmul(arc(t0, d1), Q0[D[2]]);
    // when the thumb is well bent, the plane it bends in says how it is rolled
    const n = add(cross(d1, d2), cross(d2, d3)), str = len(n), x0 = turn(base, X), nn = mul(unit(n), -1), see = Math.atan2(dot(cross(x0, nn), d1), dot(x0, nn)); if (str > 0.25 && Math.abs(see - r) < 70 * RAD) r += (see - r) * 0.5 * step(0.25, 0.8, str); r = lim(r, 'r');
    const q1 = qmul(spin(d1, r), base), u = turn(qinv(q1), d2), m = Math.atan2(-u[2], u[1]), q2 = qmul(q1, qmul(spin(X, -m), tm.c)), w = turn(qinv(q2), d3); P.thumb = { x: s.x, z: s.z, r, m, i: Math.atan2(-w[2], w[1]) };
    return { q: L.q, scale: L.scale, pose: P, plane };
  }
  return { N, names, rest, limit, place, tip, pad, points, skin, read, lie, fing, thumb: D.slice(2), axis, Q0, O, thumbTold, thumbDir, rollOf, order: ['arm', 'hand'] };
}
