// Small vector and turn sums for the live hand. Pure: no page, no drawing. Vectors are [x, y, z], turns are quaternions [x, y, z, w].
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, RAD = Math.PI / 180, DEG = 180 / Math.PI;
export const ONE = [0, 0, 0, 1];
export const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qinv = q => [-q[0], -q[1], -q[2], q[3]], qunit = q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l); };
export const spin = (axis, a) => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)]; };
export const turn = (q, v) => { const x = 2 * (q[1] * v[2] - q[2] * v[1]), y = 2 * (q[2] * v[0] - q[0] * v[2]), z = 2 * (q[0] * v[1] - q[1] * v[0]); return [v[0] + q[3] * x + q[1] * z - q[2] * y, v[1] + q[3] * y + q[2] * x - q[0] * z, v[2] + q[3] * z + q[0] * y - q[1] * x]; };
export const apart = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))); // how far two turns differ, in radians
export const slerp = (a, b, t) => { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1; if (d < 0) { d = -d; s = -1; } if (d > 0.9995) return qunit(a.map((v, i) => v + (s * b[i] - v) * t)); const o = Math.acos(d), n = Math.sin(o), x = Math.sin((1 - t) * o) / n, y = s * Math.sin(t * o) / n; return a.map((v, i) => v * x + b[i] * y); };
export const arc = (a, b) => { const c = cross(a, b), d = dot(a, b); if (d < -0.9999) { const p = unit(Math.abs(a[0]) < 0.8 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0])); return [...p, 0]; } return qunit([...c, 1 + d]); }; // the shortest turn from one direction to another
export const fromAxes = (x, y, z) => { // the turn that lays the page's axes on these three
  const t = x[0] + y[1] + z[2]; if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (x[1] + y[0]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(x[1] + y[0]) / s, s / 4, (y[2] + z[1]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; return [(z[0] + x[2]) / s, (y[2] + z[1]) / s, s / 4, (x[1] - y[0]) / s];
};
// The turn that best lays points A on points B (their middles taken away first): the largest eigenvector of Horn's matrix, by Jacobi turns.
export function lay(A, B, W = A.map(() => 1)) {
  const mid = P => { let s = [0, 0, 0], w = 0; P.forEach((p, i) => { s = add(s, mul(p, W[i])); w += W[i]; }); return mul(s, 1 / w); }, a0 = mid(A), b0 = mid(B), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let aa = 0, bb = 0;
  A.forEach((p, i) => { const a = sub(p, a0), b = sub(B[i], b0); aa += W[i] * dot(a, a); bb += W[i] * dot(b, b); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += W[i] * a[r] * b[c]; });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S, M = [[xx + yy + zz, yz - zy, zx - xz, xy - yx], [yz - zy, xx - yy - zz, xy + yx, zx + xz], [zx - xz, xy + yx, yy - xx - zz, yz + zy], [xy - yx, zx + xz, yz + zy, zz - xx - yy]], V = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  for (let sweep = 0; sweep < 12; sweep++) { let off = 0; for (let p = 0; p < 3; p++) for (let q = p + 1; q < 4; q++) { const m = M[p][q]; off += m * m; if (Math.abs(m) < 1e-14) continue; const th = (M[q][q] - M[p][p]) / (2 * m), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 4; k++) { const a = M[k][p], b = M[k][q]; M[k][p] = c * a - s * b; M[k][q] = s * a + c * b; } for (let k = 0; k < 4; k++) { const a = M[p][k], b = M[q][k]; M[p][k] = c * a - s * b; M[q][k] = s * a + c * b; const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; } } if (off < 1e-20) break; }
  let k = 0; for (let i = 1; i < 4; i++) if (M[i][i] > M[k][k]) k = i; const q = qunit([V[1][k], V[2][k], V[3][k], V[0][k]]);
  return { q, scale: Math.sqrt(bb / (aa || 1)), from: a0, to: b0 };
}
// The one-euro filter (Casiez, Roussel, Vogel 2012): slow when still, so nothing shakes; quick when moving, so nothing lags.
export function euro({ min = 1.2, beta = 2, d = 2.5 } = {}) {
  const k = (hz, dt) => 1 / (1 + 1 / (2 * Math.PI * hz * dt)); let x = null, v = 0;
  return { get now() { return x; }, set(value) { x = value; v = 0; }, next(value, dt) { if (x === null || !(dt > 0) || dt > 0.6) { x = value; v = 0; return x; } v += ((value - x) / dt - v) * k(d, dt); x += (value - x) * k(min + beta * Math.abs(v), dt); return x; } };
}
export function euroTurn({ min = 1.4, beta = 2.4, d = 2.5 } = {}) {
  const k = (hz, dt) => 1 / (1 + 1 / (2 * Math.PI * hz * dt)); let x = null, v = 0;
  return { get now() { return x; }, set(q) { x = q; v = 0; }, next(q, dt) { if (!x || !(dt > 0) || dt > 0.6) { x = q; v = 0; return x; } v += (apart(x, q) / dt - v) * k(d, dt); x = slerp(x, q, k(min + beta * Math.abs(v), dt)); return x; } };
}
