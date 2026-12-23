// Fits the anatomy to the person in front of the camera. Pure sums, no page and no three.js, so it is tested in node.
// Head space is centimetres: x to the body's left, y up, z to the front. Camera space is three.js's: x right, y up, looking down -z.
// `marks` are the 468 face points of the anatomy's own face, so every point the tracker finds on a person has a partner on the model.
//
// 1. solvePose: where the head is, from this picture.   2. createScan: a few calm pictures -> how this face differs from the model's.
// 3. makeWarp: that difference as one smooth, limited bend of the whole head, kept in a small grid the graphics chip can read.
export const LIMIT = { size: 0.16, depth: 0.10, local: 0.9, squeeze: [0.55, 1.75] };
const RIGID = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 98, 327, 129, 358, 33, 133, 263, 362, 130, 359, 243, 463, 109, 338, 67, 297, 103, 332, 54, 284, 21, 251, 162, 389, 127, 356, 234, 454, 116, 345, 117, 346, 118, 347, 50, 280, 123, 352, 108, 337, 69, 299, 104, 333];
const JAW = [152, 148, 377, 176, 400, 175, 199];
// [point, trust]: the bony landmarks first. Lips and brows move with every expression, so they count for little.
const CONTROL = [...[10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109].map(i => [i, 1]),
  ...[168, 6, 197, 195, 5, 4, 1, 2, 98, 327, 129, 358, 48, 278, 33, 133, 263, 362, 130, 359, 243, 463, 226, 446, 116, 345, 117, 346, 118, 347, 50, 280, 205, 425, 123, 352, 187, 411, 9, 8, 151, 69, 299, 104, 333, 108, 337, 199, 175].map(i => [i, 1]),
  ...[70, 300, 63, 293, 105, 334, 107, 336, 61, 291, 164, 0, 17, 18, 200].map(i => [i, 0.3])];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), soft = (x, m) => m * Math.tanh(x / m);

export const focal = (w, h) => 0.8 * Math.max(w, h); // a phone's selfie camera sees about 64 degrees along its long side; a wrong guess only moves the head nearer or farther

// Gauss elimination for the small systems below. A is a flat n*n array, B n*m; both are used up.
function solve(A, B, n, m) {
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r * n + c]) > Math.abs(A[p * n + c])) p = r; if (Math.abs(A[p * n + c]) < 1e-12) return null;
    if (p !== c) { for (let k = 0; k < n; k++) [A[c * n + k], A[p * n + k]] = [A[p * n + k], A[c * n + k]]; for (let k = 0; k < m; k++) [B[c * m + k], B[p * m + k]] = [B[p * m + k], B[c * m + k]]; }
    for (let r = c + 1; r < n; r++) { const f = A[r * n + c] / A[c * n + c]; if (!f) continue; for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]; for (let k = 0; k < m; k++) B[r * m + k] -= f * B[c * m + k]; } }
  for (let r = n - 1; r >= 0; r--) for (let k = 0; k < m; k++) { let s = B[r * m + k]; for (let c = r + 1; c < n; c++) s -= A[r * n + c] * B[c * m + k]; B[r * m + k] = s / A[r * n + r]; } return B;
}
const mul = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
export function rotation(x, y, z) { const a = Math.hypot(x, y, z); if (a < 1e-9) return [1, -z, y, z, 1, -x, -y, x, 1]; const s = Math.sin(a), c = 1 - Math.cos(a), i = x / a, j = y / a, k = z / a; return [1 - c * (j * j + k * k), c * i * j - s * k, c * i * k + s * j, c * i * j + s * k, 1 - c * (i * i + k * k), c * j * k - s * i, c * i * k - s * j, c * j * k + s * i, 1 - c * (i * i + j * j)]; }
export const place = (P, p) => { const { R, t } = P; return [R[0] * p[0] + R[1] * p[1] + R[2] * p[2] + t[0], R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + t[1], R[6] * p[0] + R[7] * p[1] + R[8] * p[2] + t[2]]; };
// A point of the head -> pixels from the middle of the picture (y up)
export const project = (P, p, f) => { const c = place(P, p); return [-f * c[0] / c[2], -f * c[1] / c[2]]; };
export const angles = P => { const R = P.R; return { yaw: Math.atan2(R[2], R[8]), pitch: Math.asin(clamp(-R[5], -1, 1)), roll: Math.atan2(R[3], R[4]) }; };

// lm: the tracker's points (0..1 of the picture, y down). shape: this person's points in head space. prev: the last pose, or null.
export function solvePose(lm, shape, w, h, f, prev, use = RIGID) {
  const uv = use.map(i => [(lm[i].x - 0.5) * w, (0.5 - lm[i].y) * h]); let P = prev;
  if (!P) { const d = (a, b) => Math.hypot((lm[a].x - lm[b].x) * w, (lm[a].y - lm[b].y) * h), D = (a, b) => Math.hypot(...shape[a].map((v, k) => v - shape[b][k])), z = f * D(10, 152) / Math.max(1, Math.max(d(10, 152), d(234, 454) * D(10, 152) / D(234, 454)));
    const r = Math.atan2((lm[33].y - lm[263].y) * h, (lm[263].x - lm[33].x) * w), y = Math.atan2(((lm[234].z ?? 0) - (lm[454].z ?? 0)) * w, (lm[454].x - lm[234].x) * w || 1); P = { R: mul(rotation(0, 0, r), rotation(0, y, 0)), t: [uv[10][0] * z / f, uv[10][1] * z / f, -z] }; }
  let err = 0;
  for (let it = 0; it < (prev ? 5 : 14); it++) {
    const A = new Float64Array(36), B = new Float64Array(6); err = 0; let sw = 0;
    use.forEach((i, k) => { const s = shape[i], R = P.R, q = [R[0] * s[0] + R[1] * s[1] + R[2] * s[2], R[3] * s[0] + R[4] * s[1] + R[5] * s[2], R[6] * s[0] + R[7] * s[1] + R[8] * s[2]], x = q[0] + P.t[0], y = q[1] + P.t[1], z = Math.min(-1, q[2] + P.t[2]), g = -f / z, ex = uv[k][0] - g * x, ey = uv[k][1] - g * y, e = Math.hypot(ex, ey) * -P.t[2] / f, W = 1 / Math.max(1, e / 0.35); // in centimetres on the face; a point that is far off (a hand in the way) counts for less
      const Jx = [g, 0, -g * x / z], Jy = [0, g, -g * y / z], row = J => [J[1] * -q[2] + J[2] * q[1], J[0] * q[2] + J[2] * -q[0], J[0] * -q[1] + J[1] * q[0], J[0], J[1], J[2]];
      for (const [j, r] of [[row(Jx), ex], [row(Jy), ey]]) for (let a = 0; a < 6; a++) { B[a] += W * j[a] * r; for (let b = 0; b < 6; b++) A[a * 6 + b] += W * j[a] * j[b]; } err += W * e * e; sw += W; });
    err = Math.sqrt(err / sw); for (let a = 0; a < 6; a++) A[a * 7] *= 1 + 1e-6; const d = solve(A, B, 6, 1); if (!d || d.some(v => !isFinite(v))) return null;
    const turn = Math.hypot(d[0], d[1], d[2]), k = turn > 0.5 ? 0.5 / turn : 1; P = { R: mul(rotation(d[0] * k, d[1] * k, d[2] * k), P.R), t: [P.t[0] + d[3] * k, P.t[1] + d[4] * k, Math.min(-8, P.t[2] + d[5] * k)] };
    if (turn < 1e-5 && Math.hypot(d[3], d[4], d[5]) < 1e-4) break;
  }
  if (prev && err > 1.2) return solvePose(lm, shape, w, h, f, null, use); // lost the thread: start clean
  return { ...P, err };
}

// The person's points in head space, from one picture and its pose. The tracker's depth is a guess, so it is only used relative to the face itself.
export function readShape(lm, P, marks, w, h, f) {
  let m = 0, z0 = 0; for (const i of RIGID) { m += (lm[i].z ?? 0) * w; z0 += -place(P, marks[i])[2]; } m /= RIGID.length; z0 /= RIGID.length; const k = z0 / f, R = P.R;
  const pts = marks.map((_, i) => { const z = z0 + ((lm[i].z ?? 0) * w - m) * k, c = [(lm[i].x - 0.5) * w * z / f - P.t[0], (0.5 - lm[i].y) * h * z / f - P.t[1], -z - P.t[2]]; return [R[0] * c[0] + R[3] * c[1] + R[6] * c[2], R[1] * c[0] + R[4] * c[1] + R[7] * c[2], R[2] * c[0] + R[5] * c[1] + R[8] * c[2]]; });
  // same overall size and place as the model: how big a head is cannot be told from how near it is
  const mean = (a, j) => RIGID.reduce((s, i) => s + a[i][j], 0) / RIGID.length, ma = [0, 1, 2].map(j => mean(pts, j)), mb = [0, 1, 2].map(j => mean(marks, j)); let sa = 0, sb = 0;
  for (const i of RIGID) for (const j of [0, 1]) { sa += (pts[i][j] - ma[j]) ** 2; sb += (marks[i][j] - mb[j]) ** 2; } const s = Math.sqrt(sb / sa);
  return pts.map(p => p.map((v, j) => (v - ma[j]) * s + mb[j]));
}

export const mouthGap = (lm, w, h) => Math.hypot((lm[13].x - lm[14].x) * w, (lm[13].y - lm[14].y) * h) / Math.max(1, Math.hypot((lm[10].x - lm[152].x) * w, (lm[10].y - lm[152].y) * h));

// Collects calm pictures: looking at the phone, mouth closed. add() says how far along it is and what to do.
export function createScan(marks, need = 24) {
  let sum = null, n = 0, smiles = 0;
  return { get count() { return n; }, get done() { return n >= need; },
    add(lm, P, w, h, f) {
      const a = angles(P); if (P.err > 1) return 'Hold still'; if (Math.abs(a.yaw) > 0.3 || Math.abs(a.pitch) > 0.42) return 'Look straight at the phone'; const m = mouthGap(lm, w, h); if (m > 0.035 && (m > 0.13 || ++smiles < 40)) return 'Close your mouth for a second'; // a closed mouth fits best, but someone who keeps smiling must not wait for ever
      const s = readShape(lm, P, marks, w, h, f); sum ||= marks.map(() => [0, 0, 0]); s.forEach((p, i) => p.forEach((v, j) => { sum[i][j] += v; })); n++; return ''; },
    shape: () => sum.map(p => p.map(v => v / n)) };
}

// How different two faces are, in centimetres (across the face only: depth is a guess).
export const faceGap = (a, b) => { let s = 0, n = 0; for (const [i, w] of CONTROL) if (w === 1) { s += (a[i][0] - b[i][0]) ** 2 + (a[i][1] - b[i][1]) ** 2; n++; } return Math.sqrt(s / n); };

const REACH = 7.5, bump = r => { r /= REACH; return r >= 1 ? 0 : (1 - r) ** 4 * (4 * r + 1); };
export const GRID = { n: [26, 30, 26], lo: [-10.5, -17, -13], hi: [10.5, 12.5, 13] };

// shape (this person) against marks (the model) -> { at(p): how far that point moves, data: the same as a grid, facts: the plain numbers }
export function makeWarp(marks, shape) {
  // The big part: wider, longer, deeper. A straight stretch, so the skull, the brain and the back of the head all follow it.
  const fit = j => { let w = 0, a = 0, b = 0, xx = 0, xy = 0; for (const [i, c] of CONTROL) { w += c; a += c * marks[i][j]; b += c * (shape[i][j] - marks[i][j]); } a /= w; b /= w; for (const [i, c] of CONTROL) { const u = marks[i][j] - a; xx += c * u * u; xy += c * u * (shape[i][j] - marks[i][j] - b); } return [xy / xx, b, a]; };
  const X = fit(0), Y = fit(1), Z = fit(2), k = [soft(X[0], LIMIT.size), soft(Y[0], LIMIT.size), 0]; k[2] = clamp(0.5 * (k[0] + k[1]) + 0.3 * soft(Z[0], LIMIT.depth), -LIMIT.depth, LIMIT.depth); const b = [soft(X[1], 0.6), soft(Y[1], 0.6), 0], mid = [X[2], Y[2], Z[2]];
  const big = p => [b[0] + k[0] * (p[0] - mid[0]), b[1] + k[1] * (p[1] - mid[1]), k[2] * (p[2] - mid[2])];
  // The small part: this cheekbone, that jaw corner. Each point pulls on what is near it and lets go within REACH, so nothing far away can be thrown about.
  const n = CONTROL.length, A = new Float64Array(n * n), B = new Float64Array(n * 3), at = CONTROL.map(([i]) => marks[i]);
  CONTROL.forEach(([i, c], r) => { const g = big(marks[i]); for (let j = 0; j < 3; j++) B[r * 3 + j] = c * soft((shape[i][j] - marks[i][j] - g[j]) * (j === 2 ? 0.4 : 1), LIMIT.local * (j === 2 ? 0.6 : 1)); for (let q = 0; q < n; q++) A[r * n + q] = bump(Math.hypot(at[r][0] - at[q][0], at[r][1] - at[q][1], at[r][2] - at[q][2])) + (r === q ? 0.35 : 0); });
  const W = solve(A, B, n, 3); let gain = 1;
  const small = p => { const o = [0, 0, 0]; for (let r = 0; r < n; r++) { const a = at[r], x = p[0] - a[0], y = p[1] - a[1], z = p[2] - a[2]; if (x * x + y * y + z * z >= REACH * REACH) continue; const s = bump(Math.hypot(x, y, z)); o[0] += s * W[r * 3]; o[1] += s * W[r * 3 + 1]; o[2] += s * W[r * 3 + 2]; } return o; };
  const [nx, ny, nz] = GRID.n, step = [0, 1, 2].map(j => (GRID.hi[j] - GRID.lo[j]) / (GRID.n[j] - 1)), G = new Float32Array(nx * ny * nz * 3), S = new Float32Array(G.length), at3 = (x, y, z) => ((z * ny + y) * nx + x) * 3;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const p = [GRID.lo[0] + x * step[0], GRID.lo[1] + y * step[1], GRID.lo[2] + z * step[2]]; S.set(small(p), at3(x, y, z)); }
  // The safety check: how much any little cube of the head is squeezed or blown up. Turn the small part down until every cube is within limits.
  const worst = () => { let lo = 9, hi = 0; for (let z = 0; z + 1 < nz; z++) for (let y = 0; y + 1 < ny; y++) for (let x = 0; x + 1 < nx; x++) { const o = at3(x, y, z), d = [at3(x + 1, y, z), at3(x, y + 1, z), at3(x, y, z + 1)], m = []; for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) m[j * 3 + c] = (j === c ? 1 + k[j] : 0) + gain * (S[d[c] + j] - S[o + j]) / step[c];
    const v = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]); lo = Math.min(lo, v); hi = Math.max(hi, v); } return [lo, hi]; };
  let range = worst(); for (let i = 0; i < 24 && (range[0] < LIMIT.squeeze[0] || range[1] > LIMIT.squeeze[1]); i++) { gain *= 0.85; range = worst(); }
  const move = p => { const g = big(p), s = small(p); return [g[0] + gain * s[0], g[1] + gain * s[1], g[2] + gain * s[2]]; };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const o = at3(x, y, z), g = big([GRID.lo[0] + x * step[0], GRID.lo[1] + y * step[1], GRID.lo[2] + z * step[2]]); for (let j = 0; j < 3; j++) G[o + j] = g[j] + gain * S[o + j]; }
  const own = marks.map(m => { const d = move(m); return [m[0] + d[0], m[1] + d[1], m[2] + d[2]]; });
  const span = (p, a, c) => Math.hypot(p[a][0] - p[c][0], p[a][1] - p[c][1]), pc = (a, c) => Math.round((span(own, a, c) / span(own, 10, 152) / (span(marks, a, c) / span(marks, 10, 152)) - 1) * 100), T = TYPICAL;
  return { move, data: G, marks: own, range, gain, facts: { cheekbones: pc(234, 454) - T.cheekbones, jaw: pc(172, 397) - T.jaw, forehead: pc(54, 284) - T.forehead, eyes: pc(33, 263) - T.eyes, nose: pc(129, 358) - T.nose } }; // widths against the height of the face, the way the eye compares faces
}
// How the average of 39 portraits differs from the model's own face, in percent, so the numbers shown compare a person with a typical face.
const TYPICAL = {cheekbones: 11, jaw: 10, forehead: 0, eyes: -2, nose: 2};
export const noWarp = marks => ({ move: () => [0, 0, 0], data: new Float32Array(GRID.n[0] * GRID.n[1] * GRID.n[2] * 3), marks, range: [1, 1], gain: 1, facts: null });
// The same grid read the way the graphics chip reads it.
export function readGrid(data, p) { const { n, lo, hi } = GRID, q = [0, 1, 2].map(j => clamp((p[j] - lo[j]) / (hi[j] - lo[j]), 0, 1) * (n[j] - 1)), i = q.map((v, j) => Math.min(n[j] - 2, Math.floor(v))), f = q.map((v, j) => v - i[j]), o = [0, 0, 0]; for (let c = 0; c < 8; c++) { const d = [c & 1, c >> 1 & 1, c >> 2], w = d.reduce((s, b, j) => s * (b ? f[j] : 1 - f[j]), 1), a = (((i[2] + d[2]) * n[1] + i[1] + d[1]) * n[0] + i[0] + d[0]) * 3; for (let j = 0; j < 3; j++) o[j] += w * data[a + j]; } return o; }

// Swings a point with the lower jaw. a: radians open. w: how much this point belongs to the jaw. A real jaw does not only
// swing: its joint also slides forward and a little down as it opens (centimetres per radian).
export const SLIDE = [0, -1.2, 3.5];
export const swing = (p, a, w, hinge) => { const s = Math.sin(a * w), c = Math.cos(a * w), y = p[1] - hinge[1], z = p[2] - hinge[2]; return [p[0], hinge[1] + y * c - z * s + SLIDE[1] * a * w, hinge[2] + y * s + z * c + SLIDE[2] * a * w]; };
// How far the mouth is open: the angle that puts the model's chin on the chin in the picture.
export function jawAngle(lm, P, marks, own, hinge, w, h, f) {
  const off = a => { let s = 0; for (const i of JAW) { const q = swing(marks[i], a, 1, hinge), u = project(P, [0, 1, 2].map(j => q[j] + own[i][j] - marks[i][j]), f), d = project(P, own[i], f), d1 = project(P, [own[i][0], own[i][1] - 1, own[i][2]], f), ax = d1[0] - d[0], ay = d1[1] - d[1], L = Math.hypot(ax, ay) || 1; s += (((lm[i].x - 0.5) * w - u[0]) * ax + ((0.5 - lm[i].y) * h - u[1]) * ay) / L / L; } return s / JAW.length; }; // centimetres still to go, down the face
  // The chin also swings back as it drops, so wide open it seems to move less: look through the whole range, then halve in on the answer.
  let lo = -0.05, e0 = off(lo); if (e0 <= 0) return lo; for (let a = 0; a <= 0.501; a += 0.05) { if (off(a) > 0) { lo = a; continue; } let hi = a; for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (off(m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; } return 0.5;
}
