// From the tracker's 21 points to a steady pose of the model. Pure sums, tested in node.
//   const live = createLive(rig, palm);  live.see({ world, screen, label, score }, seconds) -> { pose, q, right, sure, ... }
// The tracker reads the picture as the camera took it, never mirrored. Checked on two clips of real right hands: this version (0.10.14) calls them 'Right', so its names are taken as they are.
import { sub, mul, add, dot, len, unit, clamp, step, RAD, ONE, qmul, qinv, turn, arc, spin, apart, slerp, euro, euroTurn } from './hand-math.js';
import { copy, flat, unflat, LIMIT } from './hand-rig.js';
const between = (a, b, c, d) => { // the shortest way between two bones, as two lines: how far, and along which direction
  const u = sub(b, a), v = sub(d, c), w = sub(a, c), A = dot(u, u), B = dot(u, v), C = dot(v, v), D = dot(u, w), E = dot(v, w), k = A * C - B * B; let s = k < 1e-6 ? 0 : clamp((B * E - C * D) / k, 0, 1), t = clamp((B * s + E) / C, 0, 1); s = clamp((B * t - D) / A, 0, 1); return len(sub(add(a, mul(u, s)), add(c, mul(v, t)))); };
const THICK = { t: [0.95, 0.85], f: [0.82, 0.7, 0.6], k: [1, 1, 0.95, 0.85] };

export function createSettle(rig, palm) {
  const floor = p => { if (!palm) return -99; const x = clamp((p[0] - palm.x) / palm.d, 0, palm.nx - 1.001), ny = palm.z.length / palm.nx, y = clamp((p[1] - palm.y) / palm.d, 0, ny - 1.001), i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, z = (c, r) => palm.z[r * palm.nx + c]; return (z(i, j) * (1 - a) + z(i + 1, j) * a) * (1 - b) + (z(i, j + 1) * (1 - a) + z(i + 1, j + 1) * a) * b; };
  // least squares over a few angles: stay near what was seen, and keep the promises in want(W) -> [how far off, ...]
  function solve(P, keys, hold, want, only, rounds = 5) {
    const v0 = flat(P); let v = [...v0]; const run = x => want(rig.place(rig.limit(unflat(x, P.wrist)), only));
    for (let n = 0; n < rounds; n++) {
      const r = run(v); if (!r.length || Math.max(...r.map(Math.abs)) < 0.01) break; const J = keys.map(k => { const x = [...v]; x[k] += 0.02; return run(x).map((y, i) => (y - r[i]) / 0.02); }), m = keys.length, A = [];
      for (let a = 0; a < m; a++) { A.push([]); for (let b = 0; b < m; b++) A[a].push(J[a].reduce((s, y, i) => s + y * J[b][i], 0) + (a === b ? hold[a] + 0.02 : 0)); A[a].push(-J[a].reduce((s, y, i) => s + y * r[i], 0) - hold[a] * (v[keys[a]] - v0[keys[a]])); }
      for (let c = 0; c < m; c++) { let p = c; for (let i = c + 1; i < m; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i; [A[c], A[p]] = [A[p], A[c]]; for (let i = 0; i < m; i++) if (i !== c) { const f = A[i][c] / A[c][c]; for (let j = c; j <= m; j++) A[i][j] -= f * A[c][j]; } }
      keys.forEach((k, a) => { v[k] += clamp(A[a][m] / A[a][a], -0.35, 0.35); });
    }
    return rig.limit(unflat(v, P.wrist));
  }
  const pinched = [0, 0, 0, 0]; // how much each finger is touching the thumb, 0 to 1; kept between pictures so it does not flicker
  // tips: how far the thumb's tip is from each fingertip, in the model's centimetres (or null: leave pinches alone)
  function settle(P, tips) {
    let o = rig.limit(P);
    // one finger touches: only the nearest one (and one beside it if both are really there)
    if (tips) { const best = tips.indexOf(Math.min(...tips)); tips.forEach((d, k) => { const on = pinched[k] > 0.02, near = k === best || d < tips[best] + 0.35, goal = near ? 1 - step(on ? 2.5 : 1.9, on ? 3.4 : 2.8, d) : 0; pinched[k] += (goal - pinched[k]) * 0.6; if (pinched[k] < 0.02) pinched[k] = 0; }); } else pinched.fill(0);
    const holds = pinched.map((s, k) => [s, k]).filter(x => x[0] > 0.02);
    if (holds.length) { const ks = holds.map(h => h[1]), keys = [16, 17, 19, 20, ...ks.flatMap(k => [k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3])], hold = [0.35, 0.35, 0.5, 0.5, ...ks.flatMap(() => [0.35, 0.9, 0.35, 0.7])];
      const to = solve(o, keys, hold, W => holds.flatMap(([, k]) => { const d = sub(rig.pad(W, 0), rig.pad(W, k + 1)), l = 0.26, n = len(d); return n < 1e-6 ? [0, 0, 0] : mul(d, Math.max(0, n - l) / n); }), undefined, 6), s = Math.max(...holds.map(h => h[0])), a = flat(o), b = flat(to); o = rig.limit(unflat(a.map((x, i) => x + (b[i] - x) * s), o.wrist)); }
    // fingertips stop on the palm
    let W = rig.place(o); for (let k = 0; k < 4; k++) { const low = X => [0.25, 0.75].map(t => { const a = X.o[rig.fing[k][3]], b = rig.tip(X, k + 1), p = add(a, mul(sub(b, a), t * 1.15)); return p[1] > 9.2 ? 0 : Math.max(0, p[2] - (floor(p) - THICK.f[2] * 0.8)); }); if (Math.max(...low(W)) > 0.03) { o = solve(o, [k * 4, k * 4 + 2, k * 4 + 3], [0.05, 0.05, 0.1], low, k, 4); W = rig.place(o); } }
    // the thumb lies on the fingers, not in them
    const [, , ] = [], bones = X => { const [, pp, dp] = rig.thumb, T = [[X.o[pp], X.o[dp]], [X.o[dp], rig.tip(X, 0)]], r = []; for (let k = 0; k < 4; k++) { const [, a, b, c] = rig.fing[k], F = [[X.o[a], X.o[b]], [X.o[b], X.o[c]], [X.o[c], rig.tip(X, k + 1)]]; T.forEach((t, i) => F.forEach((f, j) => { if (pinched[k] > 0.3 && i === 1 && j === 2) return; const need = THICK.t[i] + THICK.f[j] * THICK.k[k] - (pinched[k] > 0.3 ? 0.3 : 0.1); r.push(Math.max(0, need - between(...t, ...f))); })); } return r; };
    const hit = bones(W); if (Math.max(...hit) > 0.05) o = solve(o, [16, 17, 19, 20], [0.12, 0.12, 0.2, 0.2], bones, undefined, 4);
    return o;
  }
  return Object.assign(settle, { pinched, floor });
}

// The tracker reads a tight fist a little too open and a flat finger a little bent. Measured on this app's clips; small on purpose.
const open = (v, a, b) => v + 0.13 * step(a * RAD, b * RAD, v) * v - 5 * RAD * (1 - step(6 * RAD, 30 * RAD, v));

export function createLive(rig, palm) {
  const settle = createSettle(rig, palm), F = Array.from({ length: 21 }, (_, i) => euro({ min: i === 18 ? 0.8 : 1.5, beta: i === 18 ? 0.8 : 1.8 })), Q = euroTurn({ min: 1.5, beta: 1.6 }), px = euro({ min: 1.2, beta: 6 }), py = euro({ min: 1.2, beta: 6 }), ps = euro({ min: 0.8, beta: 4 });
  let right = null, against = 0, held = null, last = null, seen = 0, prev = 0;
  function reset(same) { [...F, px, py, ps].forEach(f => f.set(null)); Q.set(null); if (!same) right = null; against = 0; held = last = null; seen = 0; }
  // hand: { world: 21 x {x,y,z} in metres, screen: 21 x {x,y} 0..1 in the camera's own picture, label, score, ratio: width / height }   t: seconds
  function see(hand, t) {
    const w = hand.world; if (!w || w.length < 21 || w.some(p => !Number.isFinite(p.x + p.y + p.z))) return null;
    const dt = last ? clamp(t - prev, 0.001, 1) : 0; if (dt > 0.5) reset(true); prev = t;
    const side = r => w.map(p => [(r ? -p.x : p.x) * 100, -p.y * 100, -p.z * 100]), says = hand.label ? hand.label === 'Right' : right ?? false;
    if (right === null) right = says; let got = rig.read(side(right));
    // Fingers bend to the palm. If they all seem to bend backward, the hand has been taken for the other one
    const curl = g => g.pose.finger.reduce((s, f) => s + clamp(f.p, -1.5, 2) + 0.5 * clamp(f.d, -1.5, 2), 0) / 4, back = -28 * RAD, bad = curl(got) < back;
    if (bad || says !== right) {
      const other = rig.read(side(!right)), fits = curl(other) > back; // the shape has the last word: a name alone cannot make fingers bend backward
      if (fits) against += bad ? 2.5 : (hand.score ?? 1) > 0.7 ? 1 : 0.5;
      if (fits && against >= (seen < 3 ? 1 : 5)) { right = !right; against = 0; got = other; held = last = null; F.forEach(f => f.set(null)); Q.set(null); }
      else if (last && says !== right && apart(got.q, last.q) > 60 * RAD) return last; // names and place both jumped: a wrong picture, wait for the next
    } else against = Math.max(0, against - 1.5);
    if (!Number.isFinite(got.q[0] + got.scale) || got.scale < 0.2 || got.scale > 4) return last;
    // one picture that does not fit the ones before it is thrown away; two that agree are believed
    if (last && dt) { const jump = apart(got.q, last.raw), most = (45 + 900 * dt) * RAD; if (jump > most && !(held && apart(got.q, held) < 45 * RAD)) { held = got.q; last.skipped = (last.skipped || 0) + 1; return last; } } held = null;
    const P = got.pose, a0 = flat(P); P.finger.forEach(f => { f.p = open(f.p, 55, 95); f.d = open(f.d, 40, 75); f.f = f.f + 0.1 * step(55 * RAD, 85 * RAD, f.f) * f.f; });
    const v = flat(rig.limit(P)).map((x, i) => F[i].next(x, dt || 0)), q = Q.next(got.q, dt || 0), J = side(right), S = hand.screen, wide = S && lay2(S, hand.ratio || 4 / 3, J) / 10 * got.scale, tips = [8, 12, 16, 20].map(i => { const gap = k => len(sub(J[4], J[k])) / got.scale, far = gap(i) + 1.2 * Math.max(0, gap(i) - gap(i - 1) - 0.15); if (!S || !(wide > 0) || far > 5) return far; // the tracker guesses depth: two tips that touch in the picture are often 3 cm apart in its space. A thumb nearer to the finger's last joint than to its tip lies beside the finger: no pinch
      return Math.min(far, 0.35 * far + 0.65 * Math.hypot((S[4].x - S[i].x) * (hand.ratio || 4 / 3), S[4].y - S[i].y) / wide); });
    const pose = settle(unflat(v), tips); seen++;
    let place = last?.place || { x: 0.5, y: 0.5, size: 0.3 }; if (hand.screen) { const s = hand.screen, r = hand.ratio || 4 / 3, m = [0, 5, 9, 13, 17].reduce((a, i) => [a[0] + s[i].x / 5, a[1] + s[i].y / 5], [0, 0]), g = lay2(s, r, J); place = { x: px.next(m[0], dt || 0), y: py.next(m[1], dt || 0), size: ps.next(g, dt || 0) }; }
    // which fingers can really be judged: seen from the side, not pointing at the camera
    const sure = [0, 1, 2, 3].map(k => { const b = 5 + 4 * k, d = unit(sub(J[b + 1], J[b])), e = unit(sub(J[b + 2], J[b + 1])); return Math.abs(d[2]) < 0.8 && Math.abs(e[2]) < 0.85; });
    last = { pose, q, raw: got.q, right, place, angles: unflat(v), read: a0, sure, scale: got.scale, tips, pinched: [...settle.pinched], seen }; return last;
  }
  return { see, reset, settle, get right() { return right; } };
}
// how big the hand is in the picture, whichever way it is turned: picture distance over real distance, over the longest pairs
function lay2(s, r, J) { let a = 0, b = 0; for (const [i, j] of [[0, 5], [0, 9], [0, 17], [5, 17], [1, 17], [9, 0]]) { a += Math.hypot((s[i].x - s[j].x) * r, s[i].y - s[j].y); b += Math.hypot(J[i][0] - J[j][0], J[i][1] - J[j][1]); } return a / (b || 1) * 10; }

// The forearm. Locked: it stays where it was, and the hand bends at the wrist, as far as a wrist can.  -> the forearm's turn against the hand
export function wristTurn(rig, handTurn, armDir, most = { flex: 75, ext: 70, thumb: 22, little: 35 }) {
  const want = turn(qinv(handTurn), armDir), a = rig.axis; let d = want; const t = arc(a, unit(want)), w = Math.min(1, Math.abs(t[3])), ang = 2 * Math.acos(w); if (ang < 1e-4) return { q: ONE, over: 0 };
  // forearm toward the palm = the hand is bent back; toward the back = bent forward
  const ax = unit([t[0], t[1], t[2]]), cs = Math.abs(ax[0]), sn = Math.hypot(ax[1], ax[2]), s = t[3] < 0 ? -1 : 1, x = d[2] > a[2] ? most.flex : most.ext, y = d[0] < a[0] ? most.thumb : most.little, top = RAD / Math.sqrt((cs / x) ** 2 + (sn / y) ** 2 + 1e-9), use = Math.min(ang, top);
  return { q: spin(mul(ax, s), use), over: ang - use, flex: ang * cs };
}

// ---------- poses to pick, and the ones the page shows when nobody holds up a hand ----------
const deg = (F, T) => ({ finger: F.map(([f, a, p, d]) => ({ f: f * RAD, a: a * RAD, p: p * RAD, d: d * RAD })), thumb: { x: T[0] * RAD, z: T[1] * RAD, r: T[2] * RAD, m: T[3] * RAD, i: T[4] * RAD }, wrist: [...ONE] });
export const POSES = {
  open: deg([[2, 4, 4, 2], [0, 0, 4, 2], [2, -4, 5, 2], [4, -9, 6, 3]], [16, 2, 0, 4, 2]),
  spread: deg([[0, 15, 2, 1], [0, 2, 2, 1], [0, -11, 2, 1], [0, -21, 3, 1]], [30, 2, 0, 0, -8]),
  fist: deg([[82, 0, 100, 62], [84, 0, 102, 64], [84, 0, 102, 62], [82, 0, 98, 60]], [-18, 25, -14, 12, 72]),
  pinch: deg([[52, 2, 52, 28], [24, 0, 24, 12], [16, -4, 20, 10], [10, -9, 18, 8]], [-6, 34, 26, 16, 22]),
  point: deg([[0, 2, 3, 2], [82, 0, 98, 60], [84, 0, 100, 60], [80, 0, 96, 58]], [-10, 26, 14, 34, 36]),
  thumb: deg([[80, 0, 100, 62], [82, 0, 102, 62], [82, 0, 100, 60], [78, 0, 96, 58]], [28, -6, -6, 0, -12]),
  little: deg([[14, 3, 18, 10], [20, 0, 24, 12], [34, -2, 36, 18], [56, -2, 48, 24]], [-32, 40, 40, 26, 24]),
  rest: deg([[18, 2, 26, 12], [22, 0, 30, 14], [26, -3, 32, 14], [28, -7, 30, 12]], [4, 14, 6, 10, 12]),
};
export const TIPS = { pinch: [0, 9, 9, 9], little: [9, 9, 9, 0] };
