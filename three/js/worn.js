// What a person wears, and the hair, over the regions of the body: which region lies under each of its points. So when a region is marked, the cloth over it takes the colour too,
// and "Gluteal region" is a red field on the back of the shorts, not a strip of skin beside them. The cloth itself always stays as it is: only its colour changes, and only there.
// Pure arithmetic, no page and no three.js. Tested in node by tools/worn.test.mjs; used by figure.js.
//
//   const w = under(points, seeds, { cell, soft, far });
//       points: x, y, z of every point of the cloth, one after another.  seeds: { at: x, y, z of many spots of the skin, part: which region each belongs to (0, 1, 2 ...), area: how much skin each stands for }
//       cell: how fine the grid is (a little more than the spots lie apart).  soft: how wide a border is.  far: a point with no skin nearer than this belongs to nothing.   All in the unit of the points.
//   w.part, w.much      three regions for every point (-1: none) and how much it belongs to each, 0..1. A point well inside a region belongs to it alone; at a border it is shared, so the edge of a field is even and not as rough as the cloth is woven
//   w.of(part)          the points that belong to a region at all
//   colours(w, marks, out)   marks: Map region -> { tint: [r, g, b], k: 0..1 }, tint: what the colour of the cloth is multiplied with where the region is marked in full.  out: r, g, b for every point, 1 where nothing is marked
export function under(points, { at, part, area }, { cell = 0.01, soft = 0.005, far = 0.06 } = {}) {
  const n = points.length / 3, m = part.length, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], reach = 2.6 * soft, who = new Int16Array(3 * n).fill(-1), much = new Float32Array(3 * n);
  for (let i = 0; i < 3 * n; i++) { const a = i % 3; if (points[i] < lo[a]) lo[a] = points[i]; if (points[i] > hi[a]) hi[a] = points[i]; }
  for (let a = 0; a < 3; a++) { lo[a] -= far + cell; hi[a] += far + cell; }
  // the grid: the spots of the skin sorted into small cubes, those of one cube beside each other
  const W = Math.ceil((hi[0] - lo[0]) / cell) + 1, H = Math.ceil((hi[1] - lo[1]) / cell) + 1, D = Math.ceil((hi[2] - lo[2]) / cell) + 1, from = new Int32Array(W * H * D + 1), box = new Int32Array(m), cube = (x, y, z) => (Math.floor((z - lo[2]) / cell) * H + Math.floor((y - lo[1]) / cell)) * W + Math.floor((x - lo[0]) / cell);
  for (let i = 0; i < m; i++) { const x = at[3 * i], y = at[3 * i + 1], z = at[3 * i + 2]; box[i] = x > lo[0] && x < hi[0] && y > lo[1] && y < hi[1] && z > lo[2] && z < hi[2] ? cube(x, y, z) : -1; if (box[i] >= 0) from[box[i] + 1]++; }
  for (let i = 1; i < from.length; i++) from[i] += from[i - 1];
  const next = from.slice(), S = new Float32Array(4 * from[from.length - 1]), Q = new Uint16Array(from[from.length - 1]); for (let i = 0; i < m; i++) if (box[i] >= 0) { const j = next[box[i]]++; S[4 * j] = at[3 * i]; S[4 * j + 1] = at[3 * i + 1]; S[4 * j + 2] = at[3 * i + 2]; S[4 * j + 3] = area[i]; Q[j] = part[i]; }
  const share = new Float64Array(part.reduce((a, b) => Math.max(a, b), 0) + 1), met = [], slot = (v, a, top) => Math.min(top - 1, Math.max(0, Math.floor((v - lo[a]) / cell)));
  for (let p = 0; p < n; p++) {
    const x = points[3 * p], y = points[3 * p + 1], z = points[3 * p + 2]; let near = Infinity;
    // The nearest spot. The cubes of a row lie one after another in the list, so a whole row is one run through it.
    for (let r = cell; ; r = Math.min(far, 2 * r)) { const x0 = slot(x - r, 0, W), x1 = slot(x + r, 0, W), y1 = slot(y + r, 1, H), z1 = slot(z + r, 2, D); for (let c = slot(z - r, 2, D); c <= z1; c++) for (let b = slot(y - r, 1, H); b <= y1; b++) { const row = (c * H + b) * W, end = from[row + x1 + 1]; for (let i = 4 * from[row + x0]; i < 4 * end; i += 4) { const d = (S[i] - x) ** 2 + (S[i + 1] - y) ** 2 + (S[i + 2] - z) ** 2; if (d < near) near = d; } } if (near <= r * r || r >= far) break; }
    if (near >= far * far) continue;
    // Around the nearest spot the others count too, less and less with their distance along the skin.
    const wide = near + reach * reach, r = Math.sqrt(wide), f = 1 / (2 * soft * soft), x0 = slot(x - r, 0, W), x1 = slot(x + r, 0, W), y1 = slot(y + r, 1, H), z1 = slot(z + r, 2, D); let sum = 0; met.length = 0;
    for (let c = slot(z - r, 2, D); c <= z1; c++) for (let b = slot(y - r, 1, H); b <= y1; b++) { const row = (c * H + b) * W, end = from[row + x1 + 1]; for (let j = from[row + x0]; j < end; j++) { const i = 4 * j, d = (S[i] - x) ** 2 + (S[i + 1] - y) ** 2 + (S[i + 2] - z) ** 2; if (d > wide) continue; const w = S[i + 3] * Math.exp((near - d) * f), q = Q[j]; if (!share[q]) met.push(q); share[q] += w; sum += w; } }
    met.sort((a, b) => share[b] - share[a]); for (let k = 0; k < 3 && k < met.length; k++) { const s = share[met[k]] / sum; if (s < 0.02) break; who[3 * p + k] = met[k]; much[3 * p + k] = s; } for (const q of met) share[q] = 0;
  }
  const lists = new Map(); for (let i = 0; i < 3 * n; i++) if (who[i] >= 0) { const l = lists.get(who[i]); if (l) l.push(i / 3 | 0); else lists.set(who[i], [i / 3 | 0]); }
  return { part: who, much, of: q => lists.get(q) || [] };
}

const edge = x => { const t = Math.min(1, Math.max(0, (x - 0.25) / 0.5)); return t * t * (3 - 2 * t); }; // a border as narrow as the points allow, half way between two regions
// only: the points to work out anew (those of the regions whose mark has changed); left out: all.
export function colours({ part, much }, marks, out, only) {
  const n = only ? only.length : out.length / 3;
  for (let j = 0; j < n; j++) { const p = only ? only[j] : j; let r = 1, g = 1, b = 1; for (let k = 3 * p; k < 3 * p + 3; k++) { const m = part[k] < 0 ? null : marks.get(part[k]); if (!m) continue; const a = m.k * edge(much[k]); r += a * (m.tint[0] - 1); g += a * (m.tint[1] - 1); b += a * (m.tint[2] - 1); } out[3 * p] = r; out[3 * p + 1] = g; out[3 * p + 2] = b; }
  return out;
}
