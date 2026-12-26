// Which parts does a cut go through, and where is a good spot to point at each? Pure: no page.
// The cut is looked at through a grid of about 80 x 80 spots. Each part's spot is the one deepest inside its biggest patch,
// so a line ends in the middle of the part and never on its edge.
import * as THREE from 'three';
const WEIGHT = { brain: 1.5, organ: 1.5, vessel: 1.5, nerve: 1.6, eye: 1.6, gland: 1.4, cartilage: 1.3, bone: 1.1, muscle: 0.9, fluid: 1.2, air: 0.6, fat: 0.25, skin: 0.2 };
export const labelAt = (scan, x, y, z) => {
  const [a, b, c] = scan.dims, o = scan.origin, i = Math.floor((x - o[0]) / scan.voxel), j = Math.floor((y - o[1]) / scan.voxel), k = Math.floor((z - o[2]) / scan.voxel);
  return i < 0 || j < 0 || k < 0 || i >= a || j >= b || k >= c ? 0 : scan.label[i + a * (j + b * k)];
};
// plane { n, d }, up: a direction across the plane, outline: the cut's corners. shows(label, value) may leave parts out that cannot be seen.
// -> [{ i, area, p: Vector3 }], best first
export function regions(scan, plane, up, outline, { grid = 80, shows } = {}) {
  if (!scan?.label || outline.length < 3) return [];
  const v = up.clone().addScaledVector(plane.n, -up.dot(plane.n)); if (v.lengthSq() < 1e-6) return []; v.normalize(); const u = v.clone().cross(plane.n), o = outline[0];
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity; for (const p of outline) { const a = p.clone().sub(o), x = a.dot(u), y = a.dot(v); u0 = Math.min(u0, x); u1 = Math.max(u1, x); v0 = Math.min(v0, y); v1 = Math.max(v1, y); }
  const step = Math.max(u1 - u0, v1 - v0) / grid, w = Math.max(3, Math.ceil((u1 - u0) / step) + 2), h = Math.max(3, Math.ceil((v1 - v0) / step) + 2), lab = new Uint8Array(w * h), far = new Float32Array(w * h), n = plane.n, eps = -scan.voxel * 0.5;
  const base = o.clone().addScaledVector(n, eps), spot = (x, y, out) => out.copy(base).addScaledVector(u, u0 + (x - 0.5) * step).addScaledVector(v, v0 + (y - 0.5) * step), p = new THREE.Vector3();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { spot(x, y, p); lab[x + w * y] = labelAt(scan, p.x, p.y, p.z); }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = x + w * y, l = lab[i]; if (!l) continue; const g = (j, c) => lab[j] === l ? far[j] + c : c * 0.5; far[i] = Math.min(g(i - 1, 1), g(i - w, 1), g(i - w - 1, 1.4), g(i - w + 1, 1.4)); }
  const best = new Map();
  for (let y = h - 2; y > 0; y--) for (let x = w - 2; x > 0; x--) { const i = x + w * y, l = lab[i]; if (!l) continue; const g = (j, c) => lab[j] === l ? far[j] + c : c * 0.5; far[i] = Math.min(far[i], g(i + 1, 1), g(i + w, 1), g(i + w + 1, 1.4), g(i + w - 1, 1.4)); const b = best.get(l); if (!b) best.set(l, { i: l, n: 1, far: far[i], x, y }); else { b.n++; if (far[i] > b.far) { b.far = far[i]; b.x = x; b.y = y; } } }
  const info = scan.byIndex || new Map(scan.labels.map(l => [l.i, l])), out = [];
  for (const b of best.values()) { const l = info.get(b.i); if (!l || (shows && !shows(l))) continue; out.push({ i: b.i, area: b.n * step * step, p: spot(b.x, b.y, new THREE.Vector3()), score: (WEIGHT[l.group] ?? 1) * (scan.person && /^small-/.test(l.id) ? 0.4 : 1) * Math.sqrt(b.n) * (0.6 + Math.min(1, b.far / 3)) }); }
  return out.sort((a, b) => b.score - a.score); // (small-...: what is left over on a person, all under one name. It tells little)
}
// Points on the outside of the body, x y z after each other, in cm: the first and last filled cube on a grid of lines along each of the three axes.
// What counts as body: a named part, or else anything clearly denser than air (CT) or brighter than the background (MRI).
export function outside(scan, grid = 34) {
  const D = scan.dims, o = scan.origin, v = scan.voxel, step = [1, D[0], D[0] * D[1]], src = scan.label || scan.ct || scan.mr, least = scan.label ? 1 : scan.ct ? 45 : 26, out = [];
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3, sb = Math.max(1, D[b] / grid), sc = Math.max(1, D[c] / grid);
    for (let y = sb / 2; y < D[b]; y += sb) for (let z = sc / 2; z < D[c]; z += sc) {
      const j = Math.floor(y), k = Math.floor(z), at = j * step[b] + k * step[c]; let lo = 0, hi = D[a] - 1; while (lo <= hi && src[at + lo * step[a]] < least) lo++; if (lo > hi) continue; while (src[at + hi * step[a]] < least) hi--;
      for (const e of [lo, hi + 1]) { const p = []; p[a] = o[a] + e * v; p[b] = o[b] + (j + 0.5) * v; p[c] = o[c] + (k + 0.5) * v; out.push(...p); }
    }
  }
  return new Float32Array(out);
}
// How wide the body is at each height of the screen: rows of `h` px from y0 to y1, each with its left and right edge (lo > hi: nothing there).
export function outlineRows(y0, y1, h = 6) {
  const n = Math.max(1, Math.ceil((y1 - y0) / h)), lo = new Float32Array(n).fill(Infinity), hi = new Float32Array(n).fill(-Infinity);
  return { y0, h, n, lo, hi, add(x, y, r) { for (let i = Math.max(0, Math.floor((y - r - y0) / h)), e = Math.min(n - 1, Math.floor((y + r - y0) / h)); i <= e; i++) { if (x - r < lo[i]) lo[i] = x - r; if (x + r > hi[i]) hi[i] = x + r; } },
    // how many px (on average over its height) a tag reaches over the body
    over(top, height, x0, x1) { let sum = 0, m = 0; for (let i = Math.max(0, Math.floor((top - y0) / h)), e = Math.min(n - 1, Math.floor((top + height - 1 - y0) / h)); i <= e; i++) { m++; sum += Math.max(0, Math.min(x1, hi[i]) - Math.max(x0, lo[i])); } return m ? sum / m : 0; } };
}
// Short enough for a tag. The card shows the whole name.
export function tagName(name) {
  const m = /^(Proximal|Middle|Distal) phalanx of the (.+)$/.exec(name); if (!m) return name; const who = m[2][0].toUpperCase() + m[2].slice(1); return `${who}, ${{ Proximal: '1st', Middle: '2nd', Distal: 'end' }[m[1]]} bone`;
}
// Puts tags in two columns at the edges. items: [{ x, y, w, h, side?, top? }], adds .side and .top. With `rows` (outlineRows) each tag goes where it hides the
// least of the body, else as near to its spot's height as the others allow. A tag that has a place already moves only if that is worth it.
export function columns(items, { x0, x1, y0, y1, gap = 4, edge = 8, rows = null }) {
  const mid = (x0 + x1) / 2, L = [], R = []; for (const t of items) { const s = t.x < mid ? 'l' : 'r', side = t.side && Math.abs(t.x - mid) < 24 ? t.side : s; if (side !== t.side) t.top = undefined; t.side = side; (side === 'l' ? L : R).push(t); }
  const over = (from, to, s) => { const t = from.shift(); t.side = s; t.top = undefined; to.push(t); }, full = Math.max(1, items.length);
  while (L.length > full * 0.7 && L.length > 2) { L.sort((a, b) => b.x - a.x); over(L, R, 'r'); } while (R.length > full * 0.7 && R.length > 2) { R.sort((a, b) => a.x - b.x); over(R, L, 'l'); }
  for (const col of [L, R]) {
    let need = col.reduce((a, t) => a + t.h + gap, -gap); while (need > y1 - y0 && col.length) { const t = col.reduce((a, b) => (b.score ?? 0) <= (a.score ?? 0) ? b : a); t.drop = true; need -= t.h + gap; col.splice(col.indexOf(t), 1); } // too many: the least telling ones go
    col.sort((a, b) => a.y - b.y); if (!col.length) continue;
    // the best place for all of them together: for every height, the cheapest way to have this tag there and the ones before it above it
    const STEP = 4, n = Math.floor((y1 - y0) / STEP) + 1, cost = (t, top) => { const lx = t.side === 'l' ? x0 + edge : x1 - edge - (t.w || 0); return Math.abs(top + t.h / 2 - t.y) * 0.6 + (t.top === undefined ? 0 : Math.min(30, Math.abs(top - t.top)) * 0.4) + (rows ? rows.over(top, t.h, lx, lx + (t.w || 0)) * 4 : 0); };
    let best = null; const from = [];
    for (const [i, t] of col.entries()) {
      const now = new Float64Array(n).fill(Infinity), back = new Int32Array(n).fill(-1), lag = i ? Math.ceil((col[i - 1].h + gap) / STEP) : 0; let low = Infinity, at = -1;
      for (let p = 0; p < n; p++) { if (i) { const q = p - lag; if (q >= 0 && best[q] < low) { low = best[q]; at = q; } } else low = 0; if (low === Infinity || y0 + p * STEP + t.h > y1 + 0.01) continue; now[p] = low + cost(t, y0 + p * STEP); back[p] = at; }
      best = now; from.push(back);
    }
    let p = best.indexOf(Math.min(...best)); if (best[p] === Infinity) { let y = y0; for (const t of col) { t.top = y; y += t.h + gap; } continue; } // no room for the 4 px steps: simply from the top
    for (let i = col.length - 1; i >= 0; i--) { col[i].top = y0 + p * STEP; p = from[i][p]; }
  }
  return items;
}
