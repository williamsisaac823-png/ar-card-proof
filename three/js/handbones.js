// Lays the 20 hand bones over a real hand from the tracker's 21 points. Pure sums (tested in node): every bone is slid, turned and
// stretched between the two joints it belongs to, so the bones come out as long as that person's own.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const HAND = { bones: 20 };
const FIRST = [1, 4, 8, 12, 16], TIP = 0.93; // the last bone stops just short of the fingertip
// 21 joints and the 4 finger-bases -> for each bone: where it starts, its length direction, the back-of-hand direction, its length and the hand's width
function frames(J, base) {
  const across = sub(J[17], J[5]), up = sub(mix(J[5], J[17], 0.5), J[0]), wide = len(across), nail = unit(cross(up, across)), F = []; const add = (a, b) => { const y = unit(sub(b, a)), x = unit(cross(y, nail)), z = cross(x, y); F.push({ o: a, x, y, z, l: len(sub(b, a)) }); };
  F.wide = wide; add(J[0], mix(J[5], J[17], 0.5)); add(J[1], J[2]); add(J[2], J[3]); add(J[3], J[4]);
  for (let f = 0; f < 4; f++) { const k = 5 + f * 4; add(base[f], J[k]); add(J[k], J[k + 1]); add(J[k + 1], J[k + 2]); add(J[k + 2], J[k + 3]); } return F;
}
export function createHandFit(model) {
  const J0 = model.joints, B0 = model.base.slice(1), src = frames(J0, B0);
  // where each finger-base sits in the palm, told by the wrist and the knuckles, so it can be found again on any hand
  const palm = J => { const y = sub(mix(J[5], J[17], 0.5), J[0]), x = sub(J[17], J[5]), z = unit(cross(y, x)); return { o: J[0], y, x, z, w: len(x) }; }, p0 = palm(J0), local = B0.map(b => { const d = sub(b, p0.o), yy = d.reduce((s, v, i) => s + v * p0.y[i], 0) / len(p0.y) ** 2, r = d.map((v, i) => v - yy * p0.y[i]), xx = r.reduce((s, v, i) => s + v * p0.x[i], 0) / p0.w ** 2; return [xx, yy, r.reduce((s, v, i) => s + v * p0.z[i], 0) / p0.w]; });
  // joints: 21 points in camera space (centimetres). right: a right hand (the model is a left one). -> 20 matrices, 16 numbers each, column by column
  return (joints, right) => {
    const J = right ? joints.map(j => [-j[0], j[1], j[2]]) : joints, p = palm(J), base = local.map(([a, b, c]) => p.o.map((v, i) => v + a * p.x[i] + b * p.y[i] + c * p.w * p.z[i])), dst = frames(J, base), k = Math.min(2, Math.max(0.5, dst.wide / src.wide * 0.6 + 0.4 * dst[0].l / src[0].l));
    return dst.map((d, i) => { const s = src[i], last = i === 3 || (i > 4 && (i - 4) % 4 === 3), ly = d.l * (last ? TIP : 1) / s.l, sx = i ? k : dst.wide / src.wide, sy = Math.max(0.15, ly), m = [0, 1, 2].map(c => [0, 1, 2].map(r => sx * d.x[r] * s.x[c] + sy * d.y[r] * s.y[c] + k * d.z[r] * s.z[c])); // m[column][row]
      const t = [0, 1, 2].map(r => d.o[r] - m[0][r] * s.o[0] - m[1][r] * s.o[1] - m[2][r] * s.o[2]), f = r => (right && r === 0 ? -1 : 1); return [...m.flatMap(c => [f(0) * c[0], c[1], c[2], 0]), f(0) * t[0], t[1], t[2], 1]; });
  };
}
// The tracker's 21 points (0..1, y down, z like x) -> camera space. The depth comes from how long the palm looks against an average one.
export function handJoints(lm, w, h, f, palm = 9.2) {
  const q = lm.map(p => [(p.x - 0.5) * w, (0.5 - p.y) * h, -(p.z || 0) * w]), size = Math.max(len(sub(q[0], q[9])), len(sub(q[5], q[17])) * 1.45, 8), D = Math.max(12, f * palm / size); return q.map(([x, y, z]) => { const d = D - z * D / f; return [x * d / f, y * d / f, -d]; });
}
