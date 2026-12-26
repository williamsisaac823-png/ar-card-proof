// Draws a solid body made of small cubes: whole, cut by up to four planes, in four styles or through a colour table. Knows nothing about buttons, trackers or files other than the volume file.
// How it works: a box is drawn, and for every pixel a ray is followed through the block of cubes. The knife planes shorten the ray by plain sums, so a cut costs nothing and is always sharp.
// The upper half of this file is plain arithmetic (tested in tools/section/volume.test.mjs), the lower half is the drawing.
import * as THREE from 'three';
import { valuesOf, SHELL } from './values.js';

// ---------------------------------------------------------------- the scan file
// Three planes (density, MRI brightness, part numbers), or with "planes": "label" the part numbers alone: then ct and mr are null, and filled() below makes them when one of the looks here needs them.
export async function loadScan(entry, base = './', { progress, signal } = {}) {
  const n = entry.dims[0] * entry.dims[1] * entry.dims[2], root = globalThis.document?.baseURI ?? globalThis.location?.href;
  if (!(n > 0) || n > 64e6) throw new Error('This body has a wrong size.');
  const url = root ? new URL(entry.file, new URL(base, root)).href : base + entry.file, res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`Could not load ${entry.title || entry.id} (${res.status}).`);
  const many = entry.planes === 'label' ? 1 : 3, out = new Uint8Array(many * n), total = entry.bytes || +res.headers.get('content-length') || 0; let got = 0, at = 0;
  const reader = res.body.getReader(), first = await reader.read(), zipped = first.value?.[0] === 0x1f && first.value?.[1] === 0x8b; // some hosts unpack the file on the way
  const count = c => { got += c.length; if (total) progress?.(Math.min(1, zipped ? got / total : got / out.length)); };
  let raw = new ReadableStream({
    start(c) { if (first.value) { count(first.value); c.enqueue(first.value); } if (first.done) c.close(); },
    async pull(c) { const { done, value } = await reader.read(); if (done) return c.close(); count(value); c.enqueue(value); }, cancel(e) { return reader.cancel(e); }
  });
  if (zipped) raw = raw.pipeThrough(new DecompressionStream('gzip'));
  for (const r = raw.getReader(); ;) { const { done, value } = await r.read(); if (done) break; if (at + value.length > out.length) { r.cancel(); throw new Error('The body file is longer than it says.'); } out.set(value, at); at += value.length; }
  if (at !== out.length) throw new Error('The body file is not complete.'); progress?.(1);
  return { ...entry, ct: many > 1 ? out.subarray(0, n) : null, mr: many > 1 ? out.subarray(n, 2 * n) : null, label: out.subarray((many - 1) * n), size: entry.dims.map(d => d * entry.voxel) };
}

// ---------------------------------------------------------------- a scan that only knows which part is where
// The looks of this file need a density and an MRI brightness too: they get one value per part from values.js (a bone two: its hard shell and its spongy inside). Such a scan may have
// 40 million cubes, and three planes of that are too much for a phone. So above ROOM cubes, about today's biggest body, all three planes are made in larger cubes; what is where is
// still read from the fine ones (createField). Gives a scan of its own with the same place and size in cm; one that has a picture already comes back as it is. vol.set, createField and
// filled itself make it once and share it, and it goes when nobody uses it any more.
export const ROOM = 12e6;
const kept = new WeakMap();
export function filled(scan, room = ROOM) {
  if (!scan?.label || scan.ct || scan.mr) return scan; const had = kept.get(scan), have = had?.room === room && had.is.deref(); if (have) return have;
  const { dims, voxel, label } = scan.label.length > room ? larger(scan, room) : scan, n = label.length, [X, Y, Z] = dims, ct = new Uint8Array(n), mr = new Uint8Array(n), V = Array.from({ length: 256 }, () => valuesOf(null)), hard = new Uint8Array(256), core = new Uint8Array(256);
  for (const l of scan.labels || []) if (l.i > 0 && l.i < 256) V[l.i] = valuesOf(l); V.forEach((v, i) => { core[i] = v.core && i ? 1 : 0; hard[i] = i && v.ct > 120 ? 1 : 0; }); const C = Uint8Array.from(V, (v, i) => i ? v.ct : 0), M = Uint8Array.from(V, (v, i) => i ? v.mr : 0);
  const s = Math.max(1, Math.round(SHELL / voxel)), sy = s * X, sz = sy * Y;
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) {
    const l = label[i]; if (!l) continue; // the inside of a bone: bone all round, as far off as its shell is thick. Where the box cuts it off it goes on
    if (core[l] && (x < s || hard[label[i - s]]) && (x >= X - s || hard[label[i + s]]) && (y < s || hard[label[i - sy]]) && (y >= Y - s || hard[label[i + sy]]) && (z < s || hard[label[i - sz]]) && (z >= Z - s || hard[label[i + sz]])) { ct[i] = V[l].core.ct; mr[i] = V[l].core.mr; } else { ct[i] = C[l]; mr[i] = M[l]; }
  }
  const out = { ...scan, dims, voxel, size: dims.map(d => d * voxel), ct, mr, label }; kept.set(scan, { room, is: new WeakRef(out) }); return out;
}
// The part numbers in fewer, larger cubes. Nine looks into every large cube vote; a draw goes to the middle, so that nothing is pushed to one side. Vessels, nerves and skin are often one
// cube thick and would lose the vote and come out in pieces: each of their small cubes claims the large one it lies in, so they stay whole (and at most a cube thicker). Skin goes last: it closes the body.
function larger({ dims, voxel, label, labels = [] }, room) {
  let k = Math.cbrt(dims[0] * dims[1] * dims[2] / room), D; for (;; k *= 1.002) { D = dims.map(d => Math.ceil(d / k)); if (D[0] * D[1] * D[2] <= room) break; }
  const [X, Y, Z] = dims, out = new Uint8Array(D[0] * D[1] * D[2]), id = new Uint8Array(9), say = new Float32Array(9);
  const looks = (d, n, step) => [.25, .5, .75].map(o => Int32Array.from({ length: d }, (_, i) => { const p = Math.floor((i + o) * k); return p < n ? p * step : -1; })), [x0, x1, x2] = looks(D[0], X, 1), [y0, y1, y2] = looks(D[1], Y, X), [z0, z1, z2] = looks(D[2], Z, X * Y);
  for (let z = 0, i = 0; z < D[2]; z++) for (let y = 0; y < D[1]; y++) for (let x = 0; x < D[0]; x++, i++) {
    const a = x0[x], b = x2[x], c = y0[y], d = y2[y], e = z0[z], f = z2[z], mid = x1[x] < 0 || y1[y] < 0 || z1[z] < 0 ? 0 : label[x1[x] + y1[y] + z1[z]]; let n = 1; id[0] = mid; say[0] = 1.5;
    for (let q = 0; q < 8; q++) { const u = q & 1 ? b : a, v = q & 2 ? d : c, w = q & 4 ? f : e, l = u < 0 || v < 0 || w < 0 ? 0 : label[u + v + w]; let j = 0; while (j < n && id[j] !== l) j++; if (j === n) { id[n] = l; say[n++] = 0; } say[j]++; }
    let best = 0; for (let j = 1; j < n; j++) if (say[j] > say[best]) best = j; out[i] = id[best];
  }
  const thin = new Uint8Array(256); for (const l of labels) if (l.i > 0 && l.i < 256) thin[l.i] = l.group === 'skin' ? 2 : /^(vessel|artery|vein|nerve)$/.test(l.group) && !/blood/.test(l.id) ? 1 : 0;
  const into = (n, step) => Int32Array.from({ length: n }, (_, i) => Math.floor((i + .5) / k) * step), cx = into(X, 1), cy = into(Y, D[0]), cz = into(Z, D[0] * D[1]);
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0, r = cy[y] + cz[z]; x < X; x++, i++) { const l = label[i], t = thin[l]; if (t && t >= thin[out[r + cx[x]]]) out[r + cx[x]] = l; }
  return { dims: D, voxel: voxel * k, label: out };
}

// ---------------------------------------------------------------- the four styles
export const STYLES = {
  glow: { id: 'glow', name: 'Glow', about: 'Bone like lit glass. Cut it to see the brain light up.' },
  map: { id: 'map', name: 'Colour map', about: 'Every part in its own colour.' },
  grey: { id: 'grey', name: 'Grey scan', about: 'Shades of grey, like an MRI picture.' },
  tissue: { id: 'tissue', name: 'Real tissue', about: 'Colours close to the real thing.' }
};
const GROUPS = ['', 'bone', 'brain', 'muscle', 'fat', 'skin', 'vessel', 'nerve', 'organ', 'eye', 'gland', 'cartilage', 'air', 'fluid', 'tooth'], G = Object.fromEntries(GROUPS.map((g, i) => [g, i]));
const HU = v => (v + 1024) / 16 / 255, own = null; // table values run from 0 to 1
// Per group: [bright colour, dark colour, what picks between them, from, to, how solid the cut face is, colour of the outside, grain].  own = the part's own colour from the list.
const C1 = (a, b = a, by = 'mr', lo = 0, hi = 1, alpha = 1, out = a, grain = 0) => ({ a, b, by, lo, hi, alpha, out, grain });
const FACE = {
  glow: {
    bone: C1([1, .82, .50], [.74, .56, .40], 'ct', HU(200), HU(1200), .97), tooth: C1([1, .97, .88], [1, .86, .56], 'ct', HU(1300), HU(2400), 1), cartilage: C1([.62, .80, .93], [.42, .6, .75], 'mr', 0, .5, .34),
    brain: C1([.97, .975, 1], [.24, .29, .42], 'mr', .2, .62, .97), fluid: C1([.13, .18, .30], [.09, .13, .24], 'mr', 0, .5, .86), nerve: C1([1, .93, .70], [.8, .7, .5], 'mr', 0, .5, .8),
    muscle: C1([.46, .68, .90], [.28, .44, .62], 'mr', .1, .5, .17), fat: C1([.52, .70, .86], [.4, .56, .7], 'mr', 0, 1, .07), skin: C1([.62, .84, 1], [.5, .7, .9], 'mr', 0, 1, .34), gland: C1([.60, .76, .92], [.4, .55, .7], 'mr', .1, .6, .28),
    vessel: C1(own, own, 'mr', 0, 1, .7), organ: C1([.80, .86, .96], [.36, .44, .58], 'mr', .05, .6, .5), eye: C1([.72, .90, 1], [.4, .6, .75], 'mr', 0, .6, .5), air: C1([.05, .07, .11], [.05, .07, .11], 'mr', 0, 1, 0)
  },
  tissue: {
    bone: C1([.95, .895, .77], [.70, .42, .33], 'ct', HU(260), HU(1000), 1, [.90, .845, .72], .05), tooth: C1([.98, .96, .89], [.93, .86, .68], 'ct', HU(1500), HU(2500), 1, [.965, .94, .86], .02), cartilage: C1([.80, .86, .88], [.66, .74, .78], 'mr', 0, .5, 1, [.78, .84, .86], .03),
    brain: C1([.965, .875, .80], [.74, .36, .34], 'mr', .34, .66, 1, [.85, .56, .52], .05), nerve: C1([.95, .87, .62], [.82, .7, .45], 'mr', 0, .5, 1, [.95, .87, .62], .03),
    muscle: C1([.64, .245, .195], [.40, .115, .10], 'mr', .1, .5, 1, [.62, .215, .175], .20), fat: C1([.955, .81, .46], [.86, .66, .30], 'mr', .3, 1, 1, [.94, .79, .45], .08), skin: C1([.88, .665, .54], [.76, .50, .40], 'mr', .1, .8, 1, [.87, .655, .535], .02),
    gland: C1([.86, .60, .46], [.68, .40, .32], 'mr', .1, .6, 1, [.84, .58, .45], .16), vessel: C1(own, own, 'mr', 0, 1, 1, own, .03), organ: C1(own, own, 'mr', .05, .6, 1, own, .08), eye: C1([.95, .95, .93], [.55, .62, .68], 'mr', 0, .6, 1, [.95, .945, .92], .01), air: C1([.07, .05, .06], [.07, .05, .06], 'mr', 0, 1, 0)
  }
};
// Fluids in "real tissue": found by name, because clear brain fluid, yellow urine and dull bowel contents all belong to one group.  [cut face bright, cut face dark, outside]
const FLUIDS = {
  brain: [[.80, .87, .90], [.68, .77, .82], [.78, .85, .89]], urine: [[.93, .87, .50], [.86, .78, .38], [.91, .85, .48]], joint: [[.95, .90, .70], [.88, .81, .56], [.93, .88, .68]],
  bowel: [[.56, .47, .30], [.44, .35, .21], [.52, .43, .28]], bile: [[.52, .54, .20], [.40, .42, .13], [.50, .51, .20]], blood: [[.58, .10, .10], [.40, .05, .06], [.55, .10, .10]], other: [[.90, .88, .76], [.80, .77, .62], [.88, .86, .74]]
};
export function fluidOf(l) {
  const s = `${l?.id || ''} ${l?.name || ''} ${l?.latin || ''}`.toLowerCase();
  return /blood|haem|\bsangu/.test(s) ? 'blood' : /cerebro|spinal|ventric|\bcsf\b|aqueduct|cistern/.test(s) ? 'brain' : /urin/.test(s) ? 'urine' : /\bbile|\bgall/.test(s) ? 'bile' : /bowel|stomach|\bgut\b|colon|content|intestin|rect/.test(s) ? 'bowel' : /joint|synov|bursa|sheath/.test(s) ? 'joint' : 'other';
}
const TISSUE = { vessel: [.76, .12, .11], organ: [.66, .30, .25], lung: [.80, .60, .57] };
const mul = (c, k) => c.map(x => Math.min(1, x * k)), lerp = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
function vivid(c) { const m = (c[0] + c[1] + c[2]) / 3; return c.map(x => Math.min(1, Math.max(0, m + (x - m) * .82 + .05))); }
function recipe(style, group, colour, part) {
  if (style === 'grey') return group === 'air' ? C1([0, 0, 0], [0, 0, 0], 'mr', 0, 1, 0) : C1([1, 1, 1], [.015, .018, .025], 'mr', .02, .92, 1, [.8, .84, .9]);
  if (style === 'map') { if (group === 'air') return C1([.10, .13, .18], [.10, .13, .18], 'mr', 0, 1, 0); const c = vivid(colour); return C1(c, mul(c, .72), group === 'bone' ? 'ct' : 'mr', group === 'bone' ? HU(200) : .08, group === 'bone' ? HU(1100) : .55, 1, c); }
  if (style === 'tissue' && group === 'fluid') { const [a, b, out] = FLUIDS[fluidOf(part)]; return C1(a, b, 'mr', .1, .9, 1, out, .01); }
  const r = FACE[style][group] || FACE[style].organ, lung = group === 'organ' && /\blung\b/i.test(part?.name || ''), c = style === 'tissue' && TISSUE[group] ? lerp(TISSUE[lung ? 'lung' : group], colour, group === 'vessel' ? .7 : .22) : colour;
  return { ...r, a: r.a || c, b: r.b || mul(c, .7), out: r.out || c };
}
// What styleTable needs to know about the parts, from the list alone: for a scan that is only looked up, not drawn as a body (air-body.js).
export function metaOf(labels) { const meta = { group: new Uint8Array(256), color: Array.from({ length: 256 }, () => [.8, .8, .8]), used: [], id: {} }; for (const l of labels) { const num = parseInt(String(l.color || '#c8c8c8').replace('#', ''), 16) || 0xc8c8c8; meta.group[l.i] = G[l.group] || G.organ; meta.color[l.i] = [num >> 16, num >> 8 & 255, num & 255].map(x => x / 255); meta.id[l.i] = l; meta.used.push(l.i); } return meta; }
const ROWS = 5;
// One small table per style: for every part its cut colours, its outside colour, and which of the two "shapes" it belongs to (main: drawn as a body; veil: only a faint skin of glass).
export function styleTable(style, meta, hide = null, solid = false) {
  const t = new Uint8Array(256 * 4 * ROWS), put = (row, i, v) => { for (let k = 0; k < 4; k++) t[(row * 256 + i) * 4 + k] = Math.round(Math.max(0, Math.min(1, v[k])) * 255); };
  const seen = i => meta.group[i] && !hide?.has(i), any = (...g) => meta.used.some(i => seen(i) && g.includes(GROUPS[meta.group[i]]));
  const glass = style === 'glow' || style === 'grey', bones = any('bone', 'tooth');
  for (const i of meta.used) {
    const g = GROUPS[meta.group[i]]; if (!g) continue; const c = meta.color[i], air = g === 'air', bone = g === 'bone' || g === 'tooth', on = seen(i);
    const r = recipe(style || 'glow', g, c, meta.id[i]), wrap = g === 'skin' || g === 'fat';
    let main = !air, veil = true; // air inside the body belongs to the veil: only the outer skin is drawn
    if (glass) main = bones ? bone : !air && !(wrap && any('brain', 'organ', 'muscle', 'vessel', 'nerve', 'eye', 'gland', 'cartilage')); else if (style === 'map') main = !air && !(wrap && any(...GROUPS.filter(x => x && !['skin', 'fat', 'air'].includes(x)))); else veil = bone;
    put(0, i, [...r.a, on ? (solid ? 1 : r.alpha) : 0]); put(1, i, [...r.b, r.by === 'ct' ? 1 : 0]); put(2, i, [on && main ? 1 : 0, on && veil ? 1 : 0, g === 'skin' ? 1 : g === 'vessel' || g === 'nerve' ? .5 : 0, on ? 1 : 0]); put(3, i, [r.lo, r.hi, r.grain, bone ? 1 : 0]); put(4, i, [...r.out, meta.group[i] / 255]);
  }
  return t;
}
const styleMasks = t => { const m = new Uint8Array(256); for (let i = 0; i < 256; i++) m[i] = (t[(512 + i) * 4] ? 1 : 0) | (t[(512 + i) * 4 + 1] ? 2 : 0) | (t[(512 + i) * 4 + 3] ? 4 : 0); return m; };

// ---------------------------------------------------------------- what is known about a scan before it is drawn
// A scan without part numbers (the user's own) gets rough ones from its density, so that every style also works on it. They are never given to the page.
function guess(scan) {
  const [X, Y, Z] = scan.dims, n = X * Y * Z, v = scan.ct || scan.mr, ct = !!scan.ct, air = ct ? 33 : 18, lab = new Uint8Array(n), stack = new Int32Array(n); let top = 0;
  const push = i => { if (v[i] < air && !lab[i]) { lab[i] = 255; stack[top++] = i; } };
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { push(y * X + x); push((Z - 1) * X * Y + y * X + x); }
  for (let z = 0; z < Z; z++) { for (let x = 0; x < X; x++) { push(z * X * Y + x); push((z * Y + Y - 1) * X + x); } for (let y = 0; y < Y; y++) { push((z * Y + y) * X); push((z * Y + y) * X + X - 1); } }
  while (top) { const i = stack[--top], x = i % X, y = (i / X | 0) % Y, z = i / (X * Y) | 0; if (x) push(i - 1); if (x < X - 1) push(i + 1); if (y) push(i - X); if (y < Y - 1) push(i + X); if (z) push(i - X * Y); if (z < Z - 1) push(i + X * Y); }
  for (let i = 0; i < n; i++) lab[i] = lab[i] === 255 ? 0 : v[i] < air ? 1 : !ct ? 5 : v[i] < 62 ? 2 : v[i] < 77 ? 3 : v[i] < 190 ? 4 : 6;
  return { lab, list: [[1, 'air', '#0c0f16'], [2, 'fat', '#f0cf73'], [3, 'muscle', '#c8564a'], [4, 'bone', '#eadfc8'], [5, 'organ', '#c98d80'], [6, 'tooth', '#fbf6e6']].map(([i, group, color]) => ({ i, group, color, id: group })) };
}
export const BLOCK = 4;
export function prepare(scan) {
  const [X, Y, Z] = scan.dims, n = X * Y * Z, { ct = null, mr = null } = scan;
  if (!ct && !mr) throw new Error('This scan has no picture in it.'); for (const a of [ct, mr, scan.label]) if (a && a.length !== n) throw new Error('This scan has the wrong length.');
  const g = scan.label ? { lab: scan.label, list: scan.labels || [] } : guess(scan), lab = g.lab, meta = { group: new Uint8Array(256), color: Array.from({ length: 256 }, () => [.8, .8, .8]), used: [], id: {} };
  for (const l of g.list) { if (!(l.i > 0 && l.i < 256)) continue; const h = /^#?([0-9a-f]{6})$/i.exec(l.color || ''), num = h ? parseInt(h[1], 16) : 0xc8c8c8; meta.group[l.i] = l.group === 'bone' && /tooth|teeth|molar|incisor|canine/i.test(`${l.id} ${l.name || ''}`) ? G.tooth : G[l.group] || G.organ; meta.color[l.i] = [num >> 16, num >> 8 & 255, num & 255].map(x => x / 255); meta.id[l.i] = l; }
  // blocks of 4 x 4 x 4: which parts, and the lowest and highest value of each picture, widened by one block on every side
  const bx = Math.ceil(X / BLOCK), by = Math.ceil(Y / BLOCK), bz = Math.ceil(Z / BLOCK), N = bx * by * bz, bits = new Uint32Array(N * 8), lo = [new Uint8Array(N).fill(255), new Uint8Array(N).fill(255)], hi = [new Uint8Array(N), new Uint8Array(N)], box = {}, seen = new Uint8Array(256), planes = [ct, mr];
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) { const row = ((z >> 2) * by + (y >> 2)) * bx; let last = -1, bl = -1; for (let x = 0; x < X; x++, i++) {
    const b = row + (x >> 2), l = lab[i]; if (l !== last || b !== bl) { bits[b * 8 + (l >> 5)] |= 1 << (l & 31); if (l) { seen[l] = 1; const q = box[l] ||= [x, y, z, x, y, z]; if (x < q[0]) q[0] = x; if (y < q[1]) q[1] = y; if (z < q[2]) q[2] = z; if (x > q[3]) q[3] = x; if (y > q[4]) q[4] = y; if (z > q[5]) q[5] = z; } last = l; bl = b; }
    if (ct) { const v = ct[i]; if (v < lo[0][b]) lo[0][b] = v; if (v > hi[0][b]) hi[0][b] = v; } if (mr) { const v = mr[i]; if (v < lo[1][b]) lo[1][b] = v; if (v > hi[1][b]) hi[1][b] = v; }
  } }
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++, i += X) for (let x = X - 1, l0 = -1; x >= 0; x--) { const l = lab[i + x]; if (l !== l0 && l) { const q = box[l]; if (x > q[3]) q[3] = x; } l0 = l; }
  for (let l = 1; l < 256; l++) if (seen[l]) { meta.used.push(l); if (!meta.group[l]) meta.group[l] = G.organ; }
  for (const [s, len, cnt] of [[1, bx, 0], [bx, by, 1], [bx * by, bz, 2]]) {
    const B = bits.slice(), L = lo.map(a => a.slice()), H = hi.map(a => a.slice());
    for (let b = 0; b < N; b++) { const k = cnt === 0 ? b % bx : cnt === 1 ? (b / bx | 0) % by : b / (bx * by) | 0; for (const o of [k > 0 ? b - s : -1, k < len - 1 ? b + s : -1]) { if (o < 0) continue; for (let w = 0; w < 8; w++) bits[b * 8 + w] |= B[o * 8 + w]; for (const p of [0, 1]) if (planes[p]) { if (L[p][o] < lo[p][b]) lo[p][b] = L[p][o]; if (H[p][o] > hi[p][b]) hi[p][b] = H[p][o]; } } }
  }
  return { dims: scan.dims, voxel: scan.voxel, origin: scan.origin, ct, mr, lab, named: !!scan.label, meta, blocks: { dims: [bx, by, bz], bits, lo, hi }, box };
}
// How many blocks away the nearest block is that has something in it (0 = here). Lets a ray jump over the rest in one go.
export function distances(full, [X, Y, Z]) {
  const W = X + 2, V = W * (Y + 2), d = new Uint8Array(V * (Z + 2)).fill(255), out = new Uint8Array(X * Y * Z), near = new Int32Array(13); let c = 0;
  for (let z = -1; z < 1; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) { const o = z * V + y * W + x; if (o < 0) near[c++] = o; }
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) if (full[i]) d[(z + 1) * V + (y + 1) * W + x + 1] = 0;
  for (let s = 1; s > -2; s -= 2) for (let zz = 0; zz < Z; zz++) for (let yy = 0; yy < Y; yy++) for (let xx = 0; xx < X; xx++) { const z = s > 0 ? zz : Z - 1 - zz, y = s > 0 ? yy : Y - 1 - yy, x = s > 0 ? xx : X - 1 - xx, i = (z + 1) * V + (y + 1) * W + x + 1; let m = d[i]; if (m) { for (let n = 0; n < 13; n++) { const k = d[i + s * near[n]] + 1; if (k < m) m = k; } d[i] = m; } }
  for (let z = 0, i = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++, i++) out[i] = d[(z + 1) * V + (y + 1) * W + x + 1];
  return out;
}
// A style only has something to draw where its shapes change: inside a part and in the air there is nothing.
export function busyStyle(P, masks) {
  const { bits, dims } = P.blocks, N = dims[0] * dims[1] * dims[2], full = new Uint8Array(N), kinds = [...new Set(masks)].map(k => { const w = new Uint32Array(8); for (let i = 0; i < 256; i++) if (masks[i] === k) w[i >> 5] |= 1 << (i & 31); return w; });
  if (kinds.length > 1) for (let b = 0; b < N; b++) { let n = 0; for (const w of kinds) { for (let k = 0; k < 8; k++) if (bits[b * 8 + k] & w[k]) { n++; break; } if (n > 1) { full[b] = 1; break; } } }
  return full;
}
export function busyTable(P, channel, table) {
  const c = channel === 'mr' ? 1 : 0, lo = P.blocks.lo[c], hi = P.blocks.hi[c], full = new Uint8Array(lo.length), sum = new Uint16Array(257); for (let i = 0; i < 256; i++) sum[i + 1] = sum[i] + (table[i * 4 + 3] > 0 ? 1 : 0);
  for (let b = 0; b < full.length; b++) full[b] = hi[b] >= lo[b] && sum[hi[b] + 1] > sum[lo[b]] ? 1 : 0; return full;
}
// Colour and opacity between every pair of values, worked out once, so that thin sharp layers never fall between two steps. Opacity is stored as a square root to keep faint ones.
export function between(table) {
  const T = new Float64Array(257), K = [0, 1, 2].map(() => new Float64Array(257)), S = [0, 1, 2].map(() => new Float64Array(257)), out = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < 256; i++) { const t = -Math.log(1 - Math.min(.996, table[i * 4 + 3] / 255)); T[i + 1] = T[i] + t; for (let k = 0; k < 3; k++) { K[k][i + 1] = K[k][i] + t * table[i * 4 + k]; S[k][i + 1] = S[k][i] + table[i * 4 + k]; } }
  for (let a = 0; a < 256; a++) for (let b = a; b < 256; b++) { const n = b + 1 - a, t = T[b + 1] - T[a], i = (a * 256 + b) * 4, j = (b * 256 + a) * 4; for (let k = 0; k < 3; k++) out[i + k] = out[j + k] = Math.round(t > 1e-6 ? (K[k][b + 1] - K[k][a]) / t : (S[k][b + 1] - S[k][a]) / n); out[i + 3] = out[j + 3] = Math.round(Math.sqrt(1 - Math.exp(-t / n)) * 255); }
  return out;
}
// How strongly soft parts and bone weaken an X-ray through this body: a hand needs another setting than a chest. Straight rays from front to back, every second cube.
export function exposure(P) {
  const [X, Y, Z] = P.dims, v = P.ct || P.mr, ct = !!P.ct, soft = [], bone = [], at = (a, k) => a.sort((x, y) => x - y)[Math.floor(a.length * k)] || 0;
  for (let y = 0; y < Y; y += 2) for (let x = 0; x < X; x += 2) { let s = 0, b = 0; for (let z = 0, i = y * X + x; z < Z; z++, i += X * Y) { const q = v[i]; if (!ct) s += q / 255; else if (q > 1) { s += Math.min(1, (q * 16 - 24) / 1000); if (q > 73) b += (q * 16 - 1174) / 1000; } } s *= P.voxel; b *= P.voxel; if (s > .3) soft.push(s); if (b > .05) bone.push(b); }
  const lim = (x, a, b) => Math.min(b, Math.max(a, x)); return { soft: lim((ct ? .30 : 1.1) / (at(soft, .9) || 1), .008, .6), bone: ct ? lim(1.4 / (at(bone, .5) || 1), .3, 8) : 0 };
}
const greyTable = () => { const t = new Uint8Array(1024); for (let i = 0; i < 256; i++) { t[i * 4] = t[i * 4 + 1] = t[i * 4 + 2] = i; t[i * 4 + 3] = i < 40 ? 0 : (i - 40) * .5; } return t; };
export const LOOK = () => ({ channel: 'ct', lut: null, opacity: 1, brightness: 1, xray: false, shadows: false, light: new THREE.Vector3(-.45, .7, .75), quality: 1, style: 'glow', mix: 1, from: null, solid: false, ghost: 0, hide: null, pick: 0 });

// ---------------------------------------------------------------- questions answered without the graphics chip: what is here, what did I touch, a flat picture
const SLAB = 4; // a cut face through a see-through table counts as this many tenths of a centimetre thick
export function createField(scan, room = ROOM) {
  const full = filled(scan, room), P = prepare(full), [X, Y, Z] = P.dims, { voxel, origin, lab } = P, S = LOOK(); let cuts = [], table = null, masks = null, lut = greyTable();
  const val = () => (S.style === 'grey' || (!S.style && S.channel === 'mr') ? P.mr || P.ct : P.ct || P.mr), xyz = p => [(p.x - origin[0]) / voxel, (p.y - origin[1]) / voxel, (p.z - origin[2]) / voxel];
  const cell = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? -1 : ((z | 0) * Y + (y | 0)) * X + (x | 0);
  // which part is here. A scan drawn in larger cubes than it has is asked itself: names stay right to its own small cube
  const fine = full.label !== scan.label && scan.label, k = voxel / scan.voxel, [FX, FY, FZ] = scan.dims;
  const part = !fine ? (x, y, z) => { const c = cell(x, y, z); return c < 0 ? 0 : lab[c]; } : (x, y, z) => { x = Math.floor(x * k); y = Math.floor(y * k); z = Math.floor(z * k); return x < 0 || y < 0 || z < 0 || x >= FX || y >= FY || z >= FZ ? 0 : fine[(z * FY + y) * FX + x]; };
  const tri = (a, x, y, z) => { x = Math.min(X - 1, Math.max(0, x - .5)); y = Math.min(Y - 1, Math.max(0, y - .5)); z = Math.min(Z - 1, Math.max(0, z - .5)); const i = x | 0, j = y | 0, k = z | 0, u = x - i, v = y - j, w = z - k, dx = i < X - 1 ? 1 : 0, dy = j < Y - 1 ? X : 0, dz = k < Z - 1 ? X * Y : 0, o = (k * Y + j) * X + i, f = o => (a[o] * (1 - u) + a[o + dx] * u) * (1 - v) + (a[o + dy] * (1 - u) + a[o + dy + dx] * u) * v; return f(o) * (1 - w) + f(o + dz) * w; };
  const colours = () => { table = styleTable(S.style, P.meta, S.hide, S.solid); masks = styleMasks(table); }; colours();
  // colour of the cut face at a point, as straight rgba 0..255
  const face = (x, y, z, out, o) => {
    const c = cell(x, y, z), l = part(x, y, z); out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; if (c < 0) return; if (l ? !(masks[l] & 4) : !!S.style || S.solid) return;
    if (!S.style) { const v = Math.round(tri(val(), x, y, z)) * 4, a = lut[v + 3] / 255 * S.opacity; for (let k = 0; k < 3; k++) out[o + k] = lut[v + k] * S.brightness; out[o + 3] = 255 * (S.solid ? 1 : 1 - (1 - a) ** SLAB); return; }
    const at = r => (r * 256 + l) * 4, v = tri((table[at(1) + 3] ? P.ct : P.mr) || val(), x, y, z), lo = table[at(3)], hi = table[at(3) + 1]; let t = Math.min(1, Math.max(0, (v - lo) / Math.max(1, hi - lo))); t = t * t * (3 - 2 * t); const lit = l === S.pick ? .5 : 0, glow = [90, 190, 255];
    for (let k = 0; k < 3; k++) { const q = table[at(1) + k] + (table[at(0) + k] - table[at(1) + k]) * t; out[o + k] = (q + (glow[k] - q) * lit) * S.brightness; } out[o + 3] = Math.max(table[at(0) + 3], lit * 255) * S.opacity;
  };
  const span = (o, d) => { // the part of the ray that is inside the box and not cut away
    let a = 0, b = Infinity, cut = false; const q = [o.x, o.y, o.z], e = [d.x, d.y, d.z], D = [X, Y, Z];
    for (let k = 0; k < 3; k++) { if (Math.abs(e[k]) < 1e-12) { if (q[k] < 0 || q[k] > D[k]) return null; continue; } const s = -q[k] / e[k], t = (D[k] - q[k]) / e[k]; a = Math.max(a, Math.min(s, t)); b = Math.min(b, Math.max(s, t)); }
    for (const c of cuts) { const s = d.dot(c.n), h = (c.d - c.n.x * origin[0] - c.n.y * origin[1] - c.n.z * origin[2]) / voxel - o.dot(c.n); if (Math.abs(s) < 1e-12) { if (h < 0) return null; } else if (s > 0) b = Math.min(b, h / s); else if (h / s > a) { a = h / s; cut = true; } }
    return a < b ? { a, b, cut } : null;
  };
  const rgba = [0, 0, 0, 0];
  return {
    P, full, state: S, get table() { return table; }, get masks() { return masks; }, get lut() { return lut; }, get cuts() { return cuts; },
    look(o) { for (const k in o) if (k in S && o[k] !== undefined) S[k] = o[k]; if (o.lut) lut = o.lut.table; if (S.style && !STYLES[S.style]) S.style = 'glow'; if (S.from && !STYLES[S.from]) S.from = null; S.hide = S.hide?.size ? new Set(S.hide) : null; colours(); },
    setCuts(list) { cuts = (list || []).slice(0, 4).map(c => { const l = Math.hypot(c.n.x, c.n.y, c.n.z) || 1; return { n: new THREE.Vector3(c.n.x / l, c.n.y / l, c.n.z / l), d: c.d / l }; }); },
    sample(p) { const [x, y, z] = xyz(p), c = cell(x, y, z), at = a => c < 0 || !a ? 0 : Math.round(tri(a, x, y, z)); return { value: at(val()), label: P.named ? part(x, y, z) : 0, ct: P.ct ? at(P.ct) : null, mr: P.mr ? at(P.mr) : null }; },
    pick(ray, matrixWorld) {
      const inv = new THREE.Matrix4().copy(matrixWorld || new THREE.Matrix4()).invert(), o = ray.origin.clone().applyMatrix4(inv), d = ray.origin.clone().add(ray.direction).applyMatrix4(inv).sub(o); o.set(...xyz(o)); d.normalize();
      const s = span(o, d); if (!s) return null; const v = S.xray && P.ct || val(), h = .5, at = t => [o.x + d.x * t, o.y + d.y * t, o.z + d.z * t], label = t => { const c = cell(...at(t)); return c < 0 ? 0 : lab[c]; };
      const name = (t, onCut) => { const l = label(Math.min(t + 1e-3, s.b)); if (!fine) return l; for (let d = 1e-3; d < (onCut ? .01 : 1.3); d += .25) { const f = part(...at(Math.min(t + d, s.b))); if (f && masks[f] === masks[l]) return f; } return l; }; // the first small cube behind the surface that is drawn, if it is seen in this look too
      const hit = (t, onCut) => { const c = at(t), p = new THREE.Vector3(c[0] * voxel + origin[0], c[1] * voxel + origin[1], c[2] * voxel + origin[2]), l = name(t, onCut); return { p, label: P.named ? l : 0, value: Math.round(tri(v, ...c)), onCut }; };
      const hidden = l => l && !(masks[l] & 4), t0 = s.a + 1e-3;
      if (S.xray) { let best = 0, bt = -1; for (let t = t0; t < s.b; t += h) { if (hidden(label(t))) continue; const x = tri(v, ...at(t)); if (x > best) { best = x; bt = t; } } return bt < 0 || best < 8 ? null : hit(bt, false); }
      face(...at(t0), rgba, 0); if (rgba[3] > 8 && (S.style || S.solid || rgba[3] > 25)) return hit(s.a, s.cut);
      if (S.style) { let veil = -1; for (let t = t0; t < s.b; t += h) { const m = masks[label(t)]; if (m & 1) { let a = Math.max(t0, t - h), b = t; for (let i = 0; i < 6; i++) { const c = (a + b) / 2; if (masks[label(c)] & 1) b = c; else a = c; } return hit(b, false); } if (veil < 0 && m & 2) veil = t; } return veil < 0 || S.style === 'tissue' ? null : hit(veil, false); }
      let T = 1, top = 0, bt = -1; for (let t = t0; t < s.b; t += h) { if (hidden(label(t))) continue; const a = 1 - (1 - Math.min(.996, lut[Math.round(tri(v, ...at(t))) * 4 + 3] / 255) * S.opacity) ** (h * voxel / .1), c = T * a; if (c > top) { top = c; bt = t; } T *= 1 - a; if (T < .5) return hit(t, false); }
      return 1 - T > .06 ? hit(bt, false) : null;
    },
    slice(n, d, up, w, h, out) { // seen from the side that n points to; pixel (i, j) lies at o + u * (i + .5) * cm + v * (j + .5) * cm, v runs down the picture
      n = n.clone().normalize(); const v = up.clone().addScaledVector(n, -up.dot(n)); if (v.lengthSq() < 1e-9) v.set(Math.abs(n.y) < .9 ? 0 : 1, Math.abs(n.y) < .9 ? 1 : 0, 0).addScaledVector(n, -(Math.abs(n.y) < .9 ? n.y : n.x)); v.normalize().negate(); const u = new THREE.Vector3().crossVectors(n, v).normalize(); // up x n = right
      const sz = P.dims.map(k => k * voxel), ext = a => Math.abs(a.x) * sz[0] + Math.abs(a.y) * sz[1] + Math.abs(a.z) * sz[2], cm = Math.max(ext(u) / w, ext(v) / h), c = new THREE.Vector3(origin[0] + sz[0] / 2, origin[1] + sz[1] / 2, origin[2] + sz[2] / 2); c.addScaledVector(n, d - c.dot(n));
      const o = c.clone().addScaledVector(u, -w * cm / 2).addScaledVector(v, -h * cm / 2), data = out?.length === w * h * 4 ? out : new Uint8ClampedArray(w * h * 4), [ox, oy, oz] = xyz(o), k = cm / voxel;
      for (let j = 0, i = 0; j < h; j++) for (let q = 0; q < w; q++, i += 4) { const a = (q + .5) * k, b = (j + .5) * k; face(ox + u.x * a + v.x * b, oy + u.y * a + v.y * b, oz + u.z * a + v.z * b, data, i); }
      return { data, w, h, u, v, o, cm };
    }
  };
}

// ---------------------------------------------------------------- the drawing
const HEAD = `precision highp float; precision highp int; precision highp sampler3D; precision highp sampler2D;`;
const QUAD = `void main(){ gl_Position = vec4(position.xy, 0., 1.); }`;
const PAD = 2; // as far as the blur reaches
const BAKE = `${HEAD}
#define PAD ${PAD}
uniform sampler3D uIn, uAlso, uTop; uniform float uTone; uniform sampler2D uTab; uniform int uPass, uZ, uPick; uniform vec3 uDims; out vec4 o;
// The shapes get PAD more cubes on every side. A part that the box cuts off goes on in there; a part that only comes close to the wall fades out, instead of being repeated for ever.
void main(){
  ivec3 q = ivec3(ivec2(gl_FragCoord.xy), uZ), m = ivec3(uDims) - 1;
  if (uPass == 0) { q = clamp(q - PAD, ivec3(0), m); int l = int(texelFetch(uIn, q, 0).r * 255. + .5); vec4 m = texelFetch(uTab, ivec2(l, 2), 0); o = vec4(m.rg, 0., 1.); if (uTone > .5) { float on = l == 0 ? 1. : m.a; o.g = texelFetch(uAlso, q, 0).r * on; } }
  else if (uPass == 3) { float s = 0.; for (int i = 0; i < 8; i++) s += int(texelFetch(uIn, min(q * 2 + ivec3(i & 1, i >> 1 & 1, i >> 2), m), 0).r * 255. + .5) == uPick ? .22 : 0.; o = vec4(min(s, 1.), 0., 0., 1.); }
  else if (uPass == 4) { float s = 0.; for (int i = 0; i < 8; i++) s = max(s, texelFetch(uIn, min(q * 2 + ivec3(i & 1, i >> 1 & 1, i >> 2), m), 0).r); o = vec4(s, 0., 0., 1.); } // how solid the thickest part close by still is after one round of blur: first in pairs of cubes,
  else if (uPass == 5) { float s = 0.; for (int i = 0; i < 27; i++) s = max(s, texelFetch(uIn, clamp(q - 1 + ivec3(i % 3, i / 3 % 3, i / 9), ivec3(0), m), 0).r); o = vec4(s, 0., 0., 1.); } // then with the neighbours
  else { vec2 s = textureLod(uIn, (vec3(q) + (uPass == 1 ? 1. : 0.)) / uDims, 0.).rg; // half a cube forth, half a cube back: together a soft blur
    if (uPass == 2 && uTone < 0.) { float k = texelFetch(uTop, q / 2, 0).r, thin = s.r; s.r = min(1., thin * (k < .25 ? mix(5.4, 3.8, clamp(k * 10. - 1.5, 0., 1.)) : k < .5 ? mix(3.8, 2., k * 4. - 1.) : mix(2., 1., clamp(k * 4. - 2., 0., 1.)))); // thin parts, such as finger bones two cubes thick, are lifted back up: the blur must not swallow them
      if (s.r < .46 && thin > .06) { int l = int(texelFetch(uAlso, clamp(q - PAD, ivec3(0), m - 2 * PAD), 0).r * 255. + .5); if (texelFetch(uTab, ivec2(l, 2), 0).r > .5) s.r = max(s.r, .46); } }
    o = vec4(s, 0., 1.); }
}`;
const MARCH = `${HEAD}
#define PAD ${PAD}
// MODE 0 colour table, 1 glass (glow, grey), 2 solid (map, tissue)
uniform sampler3D uVal, uCt, uMr, uLab, uField, uSkip, uPickT; uniform sampler2D uTab, uBetween;
uniform vec4 uView; uniform vec3 uO, uOx, uOy, uD, uDx, uDy, uDims, uLight; uniform vec2 uPx; uniform vec4 uCut[4]; uniform int uCuts, uPick;
uniform float uVox, uOpacity, uBright, uGhost, uGain, uGlass, uSolid, uShadow, uMasked, uStep, uKeep, uFine, uFirst; uniform vec4 uVeil; uniform vec2 uExpose; uniform vec3 uPad, uTint, uPickLo, uPickHi, uRing;
out vec4 frag;
#define ISO .36
vec3 dir, org, inv; float jit;
float grain(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec2 e = vec2(0, 1); return mix(mix(mix(hash(i), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y), mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y), f.z); }
float val(vec3 q){ return textureLod(uVal, q / uDims, 0.).r; }
vec2 field(vec3 q){ return textureLod(uField, (q + float(PAD)) * uPad, 0.).rg; }
float smoothed(sampler3D s, vec3 q){ // a rounder picture than the plain one, for faces seen from close by
  vec3 a = q - .5, i = floor(a), f = a - i, f2 = f * f, f3 = f2 * f, w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3, g0 = w0 + w1, g1 = w2 + w3, h0 = (i - .5 + w1 / g0) / uDims, h1 = (i + 1.5 + w3 / g1) / uDims;
  #define F(x, y, z) textureLod(s, vec3(x, y, z), 0.).r
  return g0.z * (g0.y * (g0.x * F(h0.x, h0.y, h0.z) + g1.x * F(h1.x, h0.y, h0.z)) + g1.y * (g0.x * F(h0.x, h1.y, h0.z) + g1.x * F(h1.x, h1.y, h0.z))) + g1.z * (g0.y * (g0.x * F(h0.x, h0.y, h1.z) + g1.x * F(h1.x, h0.y, h1.z)) + g1.y * (g0.x * F(h0.x, h1.y, h1.z) + g1.x * F(h1.x, h1.y, h1.z)));
}
float jump(float t){ // where the next block with something in it can start
  ivec3 b = clamp(ivec3(org + dir * t) / 4, ivec3(0), textureSize(uSkip, 0) - 1); float k = texelFetch(uSkip, b, 0).r * 255.; if (k < .5) return t;
  vec3 lo = (vec3(b) - k + 1.) * 4., hi = (vec3(b) + k) * 4., e = max((lo - org) * inv, (hi - org) * inv); return min(e.x, min(e.y, e.z)) + .01;
}
mat2x3 slopes(vec3 q, float r){ vec2 e = vec2(r, -r) * .577, a = field(q + e.xyy), b = field(q + e.yyx), c = field(q + e.yxy), d = field(q + e.xxx); // four corners of a cube are enough
  return mat2x3(vec3(a.x - b.x - c.x + d.x, -a.x - b.x + c.x + d.x, -a.x + b.x - c.x + d.x), vec3(a.y - b.y - c.y + d.y, -a.y - b.y + c.y + d.y, -a.y + b.y - c.y + d.y)) * (.433 / r); }
vec4 row(int l, int r){ return texelFetch(uTab, ivec2(l, r), 0); }
// Which part is here? The neighbours vote with soft weights, so that borders are curves and not stairs; vessels and nerves get a louder voice, or the thin ones would vanish; so does skin seen from outside, which can be one cube thick. out: the two strongest parts, how sure, how much is visible, how much is the lit-up part.
void vote(vec3 q, float seen, out ivec2 who, out vec2 say, out float vis, out float lit){
  vec3 c = floor(q), f = q - c - .5; ivec3 m = ivec3(uDims) - 1; int id[8]; float s[8]; int n = 0; vis = 0.; lit = 0.;
  float all = 0.; int was = -1; vec4 z = vec4(0);
  int n1 = uFine > .5 ? 5 : 3; for (int i = 0; i < 125; i++) { if (i >= n1 * n1 * n1) break; ivec3 k = ivec3(i % n1, (i / n1) % n1, i / (n1 * n1)) - n1 / 2; vec3 u = vec3(k) - f; float r2 = dot(u, u); if (r2 > 4.4) continue; float a = exp(-1.05 * r2); all += a; int l = int(texelFetch(uLab, clamp(ivec3(c) + k, ivec3(0), m), 0).r * 255. + .5);
    if (l == 0) continue; if (l != was) { z = row(l, 2); was = l; } if (z.a < .5 || (seen > .5 && z.r < .5)) continue; vis += a; if (l == uPick) lit += a; a *= z.b > .9 ? (seen > .5 ? 8. : 1.) : 1. + 1.6 * z.b; int j = 0; for (; j < 8; j++) { if (j >= n) { if (n < 8) { id[j] = l; s[j] = 0.; n++; } break; } if (id[j] == l) break; } if (j < 8) s[j] += a; }
  vis /= all; lit /= all; who = ivec2(0); say = vec2(0); for (int j = 0; j < 8; j++) { if (j >= n) break; s[j] /= all; if (s[j] > say.x) { say.y = say.x; who.y = who.x; say.x = s[j]; who.x = id[j]; } else if (s[j] > say.y) { say.y = s[j]; who.y = id[j]; } }
}
float share(vec2 say, float px){ return .5 + .5 * clamp((say.x - say.y) / max(.9 * px, .12), 0., 1.); } // how much of the pixel the stronger part covers
vec4 faceOf(int l, float ct, float mr, vec3 q){
  if (l == 0) return vec4(0); vec4 a = row(l, 0), b = row(l, 1), r = row(l, 3); float v = b.a > .5 ? ct : mr; vec3 c = mix(b.rgb, a.rgb, smoothstep(r.x, max(r.y, r.x + .004), v));
  if (r.z > 0.) { float g = noise(q * vec3(1.1, .28, 1.1)) * .6 + noise(q * vec3(2.3, .7, 2.3) + 9.) * .4; c *= 1. + r.z * 2. * (g - .5); } return vec4(c, a.a);
}
float shade(vec3 q, float reach){ // how much light gets here
  float h = 2. + 1.2 * jit, k = 1., far = reach; for (int i = 0; i < 4; i++) { if (i >= uCuts) break; float s = dot(uLight, uCut[i].xyz); if (s > 0.) far = min(far, (uCut[i].w - dot(q, uCut[i].xyz)) / s); }
  for (int i = 0; i < 36; i++) { if (h >= far || k < .03) break; vec3 p = q + uLight * h; if (any(lessThan(p, vec3(0))) || any(greaterThan(p, uDims))) break;
#if MODE == 0
    float v = val(p), a = textureLod(uBetween, vec2(v, v) * (255. / 256.) + .5 / 256., 0.).a; if (uMasked > .5) a *= sqrt(field(p).r); a = min(a * a, .996); float s = 2.; k *= pow(1. - a, s * uVox / .1 * uOpacity * .7); h += s;
#else
    float s = 1.2 + h * .06; k = min(k, 1. - smoothstep(ISO - .1, ISO + .2, field(p).r) * clamp(1.15 - h / reach, 0., 1.)); h += s;
#endif
  } return k;
}
vec3 light(vec3 base, vec3 n, vec3 q, float sh, float gloss){
  float hemi = .5 + .5 * n.y, d = max(dot(n, uLight), 0.), wrap = max((dot(n, uLight) + .35) / 1.35, 0.), v = max(dot(n, -dir), 0.), sp = pow(max(dot(n, normalize(uLight - dir)), 0.), 42.) * gloss, rim = pow(max(1. - v, 0.), 3.);
  return base * (.30 + .16 * hemi + .12 * v + .62 * mix(d, wrap, .55) * sh) + vec3(1, .97, .92) * sp * sh + vec3(.45, .62, .85) * rim * .10 * (.4 + .6 * hemi);
}
// How much of a wall is seen from the side, x = 1 - |c| to the third (bone) and fourth (skin) power, averaged over one step: c is the slant in the middle, was the one a step before. A sum and not a sample, because at the rim of a rib this lights up for less than a step and would come out as dots.
vec2 edgeOn(float c, float was){ float d = clamp(c - was, -1., 1.) * .5, a = clamp(c - d, -1., 1.), b = clamp(c + d, -1., 1.), l = b - a, x = 1. - min(abs(c), 1.); if (was > 1.5 || abs(l) < .02) return vec2(x * x * x, x * x * x * x);
  float y = 1. - abs(a), z = 1. - abs(b), y4 = y * y * y * y, z4 = z * z * z * z; return max((sign(b) * (1. - vec2(z4, z4 * z)) - sign(a) * (1. - vec2(y4, y4 * y))) / (l * vec2(4, 5)), 0.); }
void glass(vec3 q, float w, vec3 g, inout float was, inout vec3 C, inout float T){ // one crossing of a glass wall
  float m = length(g); if (m < .012) { was = 9.; return; } vec3 n = g / m; float s = dot(n, dir), c = abs(s), e = edgeOn(s, was).x, ct = textureLod(uCt, (q + n * .7) / uDims, 0.).r, tooth = .9 * smoothstep(.62, .92, ct), lam = .55 + .45 * max(-dot(n, uLight), 0.); was = s;
  float k = m * w; vec3 tone = mix(uTint, vec3(1., .985, .94), max(tooth, e * .55));
  C += T * tone * k * uGlass * (.20 * lam * lam + .95 * e + tooth * (.55 * lam + .3)); T *= 1. - clamp(k * uGlass * (.24 + .36 * e + .45 * tooth), 0., .92);
}
void veil(float w, vec3 g, inout float was, inout vec3 C, inout float T){ float m = length(g); if (m < .012) { was = 9.; return; } float s = dot(g / m, dir), e = edgeOn(s, was).y, k = m * w * uVeil.a; was = s; C += T * uVeil.rgb * k * (.05 + 1.2 * e); T *= 1. - clamp(k * (.02 + .30 * e), 0., .8); }
void ghost(float a, float b, float power, inout vec3 C, inout float T){ // what was cut away: only its outlines
  float ds = max(uStep, 1.) * 1.25, t = a + ds * jit; vec3 blue = vec3(.30, .62, 1.);
  for (int i = 0; i < 420; i++) { if (t >= b || T < .02) break; float s = jump(t); if (s > t) { t += max(1., ceil((s - t) / ds)) * ds; continue; } vec3 q = org + dir * t; vec2 f = field(q);
#if MODE == 0
    f.y = clamp((f.y - .28) * 6., 0., 1.); // in a table the second channel is the picture: bone starts here
#endif
    vec2 on = step(.04, f) * step(f, vec2(.96));
    if (on.x + on.y > 0.) { mat2x3 g = slopes(q, 1.4);
#if MODE == 0
      g[1] *= 6.;
#endif
      for (int k = 0; k < 2; k++) { float m = length(g[k]); if (m < .02) continue; float c = abs(dot(g[k] / m, dir)), line = 1. - smoothstep(.03, .20, c), h = abs(fract(dot(q, uRing) + .5) - .5) / max(length(uRing - dot(uRing, g[k] / m) * g[k] / m), .02 * length(uRing)), ring = (1. - smoothstep(.25, .85, h)) * .16, u = 2. * f[k] - 1., e = 1.9 * exp(-9. * u * u) * m * ds * (line * .8 + ring + .004) * (k == 0 ? 1. : .8); // u: only the middle of the soft edge, so the line stays thin
       e = min(e, .8) * uGhost * power; C += T * blue * e; T *= 1. - e; } }
    t += ds; }
}
float lamp(vec3 q){ return textureLod(uPickT, q, 0.).r; }
float beacon(float t0, float t1, float depth){ // light from the chosen part, weaker behind a surface
  vec3 a = (uPickLo - org) * inv, b = (uPickHi - org) * inv, lo = min(a, b), hi = max(a, b); float p0 = max(t0, max(lo.x, max(lo.y, lo.z))), p1 = min(t1, min(hi.x, min(hi.y, hi.z))), st = max((p1 - p0) / 72., .8), e = 0., wall = depth > 0. ? depth : depth < -1.5 ? -1. : 1e9; vec3 k = 1. / (floor((uDims + 1.) * .5) * 2.);
  for (int i = 0; i < 96; i++) { float t = p0 + st * (float(i) + jit); if (t >= p1) break; vec3 q = org + dir * t; if (lamp(q * k) > .03) { vec3 g = .25 * vec3(lamp((q + vec3(2, 0, 0)) * k) - lamp((q - vec3(2, 0, 0)) * k), lamp((q + vec3(0, 2, 0)) * k) - lamp((q - vec3(0, 2, 0)) * k), lamp((q + vec3(0, 0, 2)) * k) - lamp((q - vec3(0, 0, 2)) * k)); float m = length(g), f = 1. - abs(dot(g, dir)) / max(m, 1e-4); e += m * st * (.10 + .75 * f * f) * (t > wall ? .8 : 1.); } }
  return 1. - exp(-e * 1.3);
}
void main(){
  vec2 ndc = (gl_FragCoord.xy - uView.xy) / uView.zw * 2. - 1.; org = uO + ndc.x * uOx + ndc.y * uOy; dir = normalize(uD + ndc.x * uDx + ndc.y * uDy); dir += vec3(equal(dir, vec3(0))) * 1e-7; inv = 1. / dir; jit = grain(gl_FragCoord.xy);
  vec3 a = -org * inv, b = (uDims - org) * inv, lo = min(a, b), hi = max(a, b); float b0 = max(max(lo.x, lo.y), max(lo.z, 0.)), b1 = min(hi.x, min(hi.y, hi.z)); if (b0 >= b1) discard;
  float t0 = b0, t1 = b1; for (int i = 0; i < 4; i++) { if (i >= uCuts) break; float s = dot(dir, uCut[i].xyz), h = uCut[i].w - dot(org, uCut[i].xyz); if (s > 1e-7) t1 = min(t1, h / s); else if (s < -1e-7) t0 = max(t0, h / s); else if (h < 0.) t1 = -1.; }
  vec3 C = vec3(0); float T = 1.; bool some = t0 < t1; float ds = uStep;
#ifdef XRAY
  // like a real X-ray plate: everything on the way weakens the ray a little, bone much more. Air stays dark, soft parts are faint, and bones lie over each other. The picture always comes from the density if there is one, whatever the look.
  if (!some) discard; float t = t0 + ds * jit, tp = t0, sum = 0.;
  for (int i = 0; i < 1400; i++) { if (tp >= t1 || sum > 4.) break; float s = jump(t); if (s > t) { t += max(1., ceil((s - t) / ds)) * ds; tp = t - ds; if (tp >= t1) break; }
    float te = min(t, t1); vec3 q = org + dir * .5 * (tp + te); float v = val(q) * 255.; if (uMasked > .5) { int l = int(texelFetch(uLab, ivec3(clamp(q, vec3(0), uDims - 1.)), 0).r * 255. + .5); if (l > 0 && row(l, 2).a < .5) v = 0.; }
    sum += (te - tp) * (uExpose.y > 0. ? clamp(v * .016 - .024, 0., 1.) * uExpose.x + max(v * .016 - 1.174, 0.) * uExpose.y : v / 255. * uExpose.x); tp = te; t += ds; }
  float x = 1. - exp(-sum); vec3 c = uTint;
#if MODE == 0
  { vec3 k = texelFetch(uBetween, ivec2(int((uExpose.y > 0. ? 62. + 130. * x * x : 255. * x) + .5)), 0).rgb; float m = max(k.r, max(k.g, k.b)); c = mix(vec3(1), k / max(m, .01), smoothstep(.05, .3, m)); } // a colour table lends its colours, not its darkness
#endif
  c = min(mix(c, vec3(1), x * x * .7) * x * uBright, 1.); float al = max(c.r, max(c.g, c.b)); if (al < .002) discard; c += (jit - .5) / 255.; frag = vec4(clamp(c, 0., al), al) * uOpacity * uGain; return;
#else
  if (uGhost > 0.) { ghost(b0, some ? t0 : b1, some ? .6 : 1., C, T); }
  float depth = -1.;
  if (some) {
    float px = uPx.x + uPx.y * t0; vec3 q0 = org + dir * (t0 + .02);
    // ---- the face where the ray enters: plain colour, no light
    ivec2 who; vec2 say; float vis, lit; bool near = false; { ivec3 c = ivec3(q0), m = ivec3(uDims) - 1; for (int i = 0; i < 8; i++) if (texelFetch(uLab, clamp(ivec3(floor(q0 - .5)) + ivec3(i & 1, i >> 1 & 1, i >> 2), ivec3(0), m), 0).r > 0.) near = true; }
#if MODE == 0
    { float v = smoothed(uVal, q0), cover = 1.; vec4 c = textureLod(uBetween, vec2(v, v) * (255. / 256.) + .5 / 256., 0.); float al = 1. - pow(1. - min(c.a * c.a, .996), ${SLAB}. * uOpacity); lit = 0.;
      if (near && (uSolid > .5 || uMasked > .5 || uPick > 0)) { vote(q0, 0., who, say, vis, lit); cover = smoothstep(.5 - max(.25 * px, .06), .5 + max(.25 * px, .06), vis); } else if (!near) cover = uSolid > .5 ? 0. : 1.;
      al = uSolid > .5 ? cover : al * cover; vec3 col = mix(c.rgb, vec3(.35, .75, 1.), .5 * smoothstep(.35, .6, lit)); al = max(al, .6 * smoothstep(.35, .6, lit)); C += T * col * al; T *= 1. - al; if (al > .3) depth = -2.; }
#else
    if (near) { vote(q0, 0., who, say, vis, lit); if (vis > .02) { float ct = smoothed(uCt, q0), mr = smoothed(uMr, q0), cover = smoothstep(.5 - max(.25 * px, .06), .5 + max(.25 * px, .06), vis); vec4 A = faceOf(who.x, ct, mr, q0), B = faceOf(who.y, ct, mr, q0), c; float s = share(say, px); if (who.y == 0) s = 1.; c.a = mix(B.a, A.a, s); c.rgb = mix(B.rgb * B.a, A.rgb * A.a, s) / max(c.a, .001);
#if MODE == 1
        { vec2 f = field(q0); mat2x3 g = slopes(q0, 1.); float w = max(1.1, px); vec2 band = clamp(1. - abs(f - .45) / max(vec2(length(g[0]), length(g[1])), .05) / w, 0., 1.); vec3 rim = mix(vec3(1., .74, .32), vec3(.85, .88, .92), uKeep); c.rgb = mix(c.rgb, rim * (uKeep > .5 ? .85 : 1.05), band.x * (uKeep > .5 ? .18 : .75)); c.a = max(c.a, band.x * .9); c.rgb = mix(c.rgb, vec3(.62, .85, 1.), band.y * .7 * (1. - band.x)); c.a = max(c.a, band.y * .5); }
#endif
        float p = smoothstep(.38, .55, lit), edge = p * (1. - smoothstep(.55, .85, lit)); if (uPick > 0 && p > 0.) { c.rgb = mix(c.rgb, vec3(.35, .75, 1.), .42 * p + .4 * edge); c.a = max(c.a, .85 * p); }
        float al = c.a * cover; C += T * c.rgb * al; T *= 1. - al; if (al > .5) depth = -2.; } }
#endif
    float t = t0 + ds * jit;
#if MODE == 0
    // ---- a colour table: thin slices one behind the other
    float v0 = val(org + dir * t0), tp = t0, sum = 0., plain = 0., mean = 0., edge = 1e-5; vec3 D = vec3(0), N = vec3(0), K = vec3(0); bool fresh = true;
    for (int i = 0; i < 1400; i++) { if (tp >= t1 || T < .012) break;
      if (T > 0.) { float s = jump(t); if (s > t) { t += max(1., ceil((s - t) / ds)) * ds; fresh = false; continue; } }
      float te = min(t, t1); vec3 q = org + dir * te; float v = val(q); if (!fresh) { fresh = true; v0 = v; tp = te; if (te >= t1) break; t += ds; continue; }
      vec4 c = textureLod(uBetween, vec2(v0, v) * (255. / 256.) + .5 / 256., 0.); float al = min(c.a * c.a, .996);
      if (al > .0002) { if (uMasked > .5) al *= smoothstep(.3, .6, field(q).r); al = 1. - pow(1. - al, max(te - tp, .001) * uVox / .1 * uOpacity);
        if (al > .002) { float cross = v0 < uFirst && v > uFirst ? (uFirst - v0) / (v - v0) : v < uFirst && v0 > uFirst ? (v0 - uFirst) / (v0 - v) : .5, tm = mix(tp, te, cross); q = org + dir * tm; // light it where the first visible value is really crossed, not where the step happened to end: that is what drew the line patterns on bone
          vec3 g = slopes(q, 1.5)[1]; float m = length(g), w = smoothstep(.004, .024, m); vec3 n = -g / max(m, 1e-5); if (dot(n, dir) > 0.) n = -n;
          float d = max(dot(n, uLight), 0.), sp = pow(max(dot(n, normalize(uLight - dir)), 0.), 36.) * .22 * w; vec3 amb = c.rgb * mix(.95, .36 + .14 * max(dot(n, -dir), 0.) + .10 * (.5 + .5 * n.y), w), dif = c.rgb * .62 * d * w + vec3(sp); float k = T * al; C += k * amb; D += k * dif; N += k * m * n; K += k * w * c.rgb; sum += k; edge += k * m; mean += k * m * tm; plain += k * .95 * (1. - w); T *= 1. - al; } }
      v0 = v; tp = te; t += ds; }
    if (sum > .02) { vec3 at = org + dir * (edge > 2e-5 ? mean / (edge - 1e-5) : t0), n = normalize(N + 1e-6); float one = smoothstep(.6, .9, length(N) / edge) * smoothstep(.3, .7, sum); // one clear surface: light it again with a wider look, which hides the steps of the cubes
      if (one > 0.) { vec3 g = -normalize(slopes(at, 6.5)[1] + 1e-6), g2 = -normalize(slopes(at, 3.2)[1] + 1e-6); n = normalize(mix(n, n * .25 + g2, uFirst < .26 ? smoothstep(.80, .97, dot(n, g2)) : 0.)); // only for a surface against air (visible from below the density of water): on a thin layer of bone the wide look sees the far side
        n = normalize(mix(n, g, .85 * smoothstep(.88, .98, dot(n, g)))); if (dot(n, dir) > 0.) n = normalize(n - dir * dot(n, dir) * 1.02); C = mix(C, K * (.36 + .14 * max(dot(n, -dir), 0.) + .10 * (.5 + .5 * n.y)) + K / max(sum - plain, .01) * plain, one); D = mix(D, K * .62 * max(dot(n, uLight), 0.) + pow(max(dot(n, normalize(uLight - dir)), 0.), 36.) * .16 * sum, one); }
      if (uShadow > .5) { float s = shade(at + n * 3. - dir, 90.); D *= s; C *= mix(1., .72 + .28 * s, min(sum * 1.4, 1.)); } C += D; }
#elif MODE == 1
    // ---- glass: only the walls shine, most where they are seen from the side
    // Each step sums the wall between its two ends exactly (weight 6f(1-f), its sum 3f^2-2f^3), less a small rest so that it starts and stops softly: where the steps fall must leave no dots.
    vec2 f0 = field(q0), was = vec2(9); t = t0 + ds * max(jit, .05); for (int i = 0; i < 1400; i++) { if (t >= t1 || T < .02) break; float s = jump(t); if (s > t) { t += max(1., ceil((s - t) / ds)) * ds; f0 = step(.5, f0); was = vec2(9); continue; }
      vec2 f = field(org + dir * t), u = max(3. * (f + f0) - 2. * (f * f + f * f0 + f0 * f0) - .3, 0.) * 1.36;
      if (u.x + u.y > 0.) { vec3 q = org + dir * (t - .5 * ds); mat2x3 g = slopes(q, 2.); if (u.y > 0.) veil(ds * u.y, g[1], was.y, C, T); if (u.x > 0.) glass(q, ds * u.x, g[0], was.x, C, T); } f0 = f; t += ds; }
#else
    // ---- solid: find the surface, then light it once
    float far = 9., r0 = field(q0).r, r1 = r0, tp = t0, graze = 0., gt = 0.; bool up = false; if (T > .02) for (int i = 0; i < 1400; i++) { if (t >= t1) break; float s = jump(t); if (s > t) { t += max(1., ceil((s - t) / ds)) * ds; r1 = r0 = 0.; tp = t - ds; up = false; if (field(org + dir * min(t, t1)).r < ISO) continue; tp = max(t0, t - ds); }
      vec3 q = org + dir * t; vec2 f = field(q); if (uVeil.a > 0. && f.y > .03 && f.y < .97) veil(ds * 6. * f.y * (1. - f.y), slopes(q, 2.)[1], far, C, T); else far = 9.;
      float a = tp, b = t; bool hit = f.x >= ISO;
      if (!hit && up && f.x < r0 && max(r0, graze) > .12) { // just over a top: look where it really is, or every second ray would miss a thin layer between two steps
        float o = clamp(.5 * (r1 - f.x) / min(r1 - 2. * r0 + f.x, -1e-4), -1., 1.), top = tp + o * ds, v = field(org + dir * top).r; if (v < r0) { v = r0; top = tp; }
        for (float w = .4 * ds; w > .1 * ds && v < ISO && v > ISO - .10; w *= .5) { float l = field(org + dir * (top - w)).r, h = field(org + dir * (top + w)).r; if (l > v && l >= h) { v = l; top -= w; } else if (h > v) { v = h; top += w; } }
        if (v >= ISO) { hit = true; a = max(t0, tp - ds); b = top; } else if (v > graze) { graze = v; gt = top; } }
      if (hit) { for (int k = 0; k < 6; k++) { float c = .5 * (a + b); if (field(org + dir * c).r >= ISO) b = c; else a = c; } depth = b; break; }
      up = f.x > r0; r1 = r0; r0 = f.x; tp = t; t += ds; }
    vec4 S[2]; S[0] = S[1] = vec4(0); // the near miss at an edge (soft outline) and the hit
    for (int k = 0; k < 2; k++) { float th = k == 0 ? gt : depth; if (k == 0 ? graze < .12 : depth < 0.) continue; vec3 q = org + dir * th; vec3 g = slopes(q, 1.)[0], g2 = slopes(q, 3.2)[0]; float m = length(g), cov = 1.; if (k == 0) { cov = clamp(1. - (ISO - graze) / max(m, .02) / max((uPx.x + uPx.y * th) * .9, .05), 0., 1.); if (cov <= 0.) continue; }
      g = normalize(g * .18 + g2 + 1e-6); vec3 g3 = normalize(slopes(q, 6.5)[0] + 1e-6), n = -normalize(mix(g, g3, .85 * smoothstep(.90, .985, dot(g, g3)))); // on broad gentle skin a wider look hides the steps of the cubes; at features the near one counts
      if (dot(n, dir) > 0.) n = normalize(n - dir * dot(n, dir) * 1.02); vote(q - n * .5, 1., who, say, vis, lit); vec4 A = row(who.x, 4), B = row(who.y, 4), R = row(who.x, 3); float s = who.y == 0 ? 1. : share(say, uPx.x + uPx.y * th); vec3 base = mix(B.rgb, A.rgb, s);
      if (R.z > 0.) { float w = noise(q * vec3(.9, .22, .9)) * .55 + noise(q * vec3(2.1, .5, 2.1) + 5.) * .45; base *= 1. + R.z * 1.6 * (w - .5); }
      float ao = 0.; ao += field(q + n * 2.).r * .30; ao += field(q + n * 4.5).r * .26; ao += field(q + n * 9.).r * .22; ao += field(q + n * 16.).r * .16; ao = clamp(1. - ao, .25, 1.); float sh = uShadow > .5 ? shade(q + n, 110.) : 1.;
      vec3 c = light(base, n, q, sh, R.w > .5 ? .20 : .13) * mix(vec3(ao), vec3(1), base * .35); if (uPick > 0) c = mix(c, vec3(.35, .78, 1.) * (.55 + .5 * dot(n, -dir)), .62 * smoothstep(.3, .6, lit)); S[k] = vec4(c, cov); }
    for (int k = 0; k < 2; k++) { C += T * S[k].rgb * S[k].a; T *= 1. - S[k].a; }
#endif
    // ---- the lit-up part shines through whatever is before it
    if (uPick > 0) { float e = beacon(t0, t1, depth); C = C * (1. - .8 * e) + vec3(.35, .78, 1.) * e * .85; T *= 1. - .8 * e; }
    if (uGhost > 0. && T > .02) ghost(t1, b1, .8, C, T);
  }
#if MODE == 1
  { float m = max(C.r, max(C.g, C.b)); if (m > .75) C *= (.75 + .25 * (1. - exp(-(m - .75) / .25))) / m; }
#endif
  C *= uBright; float al = clamp(max(1. - T, min(1., max(C.r, max(C.g, C.b)))), 0., 1.); C = min(C, vec3(al));
#if MODE != 0
  C *= uOpacity; al *= uOpacity;
#endif
  C += (jit - .5) / 255. * step(.004, al); if (al < .002) discard; frag = vec4(clamp(C, 0., al), al) * uGain;
#endif
}`;
const COPY = `${HEAD}
uniform sampler2D uIn; uniform vec4 uView; uniform vec2 uSize; out vec4 frag;
void main(){ vec2 p = (gl_FragCoord.xy - uView.xy) / uView.zw * uSize, c = floor(p - .5) + .5, f = p - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2, a = (c - 1.) / uSize, b = (c + w2 / w) / uSize, d = (c + 2.) / uSize;
  vec4 s = texture(uIn, vec2(b.x, a.y)) * w.x * w0.y + texture(uIn, vec2(a.x, b.y)) * w0.x * w.y + texture(uIn, b) * w.x * w.y + texture(uIn, vec2(d.x, b.y)) * w3.x * w.y + texture(uIn, vec2(b.x, d.y)) * w.x * w3.y;
  float k = w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y; s = clamp(s / k, 0., 1.); if (s.a < .002) discard; frag = vec4(min(s.rgb, s.a), s.a); }`;

const TINT = { glow: [.70, .88, 1], grey: [.78, .84, .92], map: [.80, .90, 1], tissue: [.95, .90, .82] }, GLASS = { glow: 1.12, grey: .34 }, VEIL = { glow: [.40, .70, 1, .24], grey: [.66, .74, .84, .2], map: [.62, .82, 1, .26], tissue: [0, 0, 0, 0] };
export function createVolume(renderer) {
  const group = new THREE.Group(), own = new THREE.Scene(), eye = new THREE.Camera(), box = new THREE.BoxGeometry(1, 1, 1).translate(.5, .5, .5), flat = new THREE.PlaneGeometry(2, 2), mesh = new THREE.Mesh(box), quad = new THREE.Mesh(flat), page = new THREE.Scene();
  mesh.frustumCulled = quad.frustumCulled = false; mesh.matrixAutoUpdate = false; own.add(mesh); own.matrixWorldAutoUpdate = false; page.add(quad); group.name = 'volume';
  let F = null, tex = {}, slots = new Map(), pre = null, lit = { label: 0, rt: null }, k = 1, target = null, seenTable = null;
  const base = () => ({ uVal: { value: null }, uCt: { value: null }, uMr: { value: null }, uLab: { value: null }, uField: { value: null }, uSkip: { value: null }, uPickT: { value: null }, uTab: { value: null }, uBetween: { value: null }, uM: { value: new THREE.Matrix4() }, uView: { value: new THREE.Vector4() }, uPx: { value: new THREE.Vector2() }, uCut: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uCuts: { value: 0 }, uPick: { value: 0 }, uVeil: { value: new THREE.Vector4() }, uExpose: { value: new THREE.Vector2() },
    ...Object.fromEntries(['uO', 'uOx', 'uOy', 'uD', 'uDx', 'uDy', 'uDims', 'uPad', 'uLight', 'uTint', 'uPickLo', 'uPickHi', 'uRing'].map(n => [n, { value: new THREE.Vector3() }])), ...Object.fromEntries(['uVox', 'uOpacity', 'uBright', 'uGhost', 'uGain', 'uGlass', 'uSolid', 'uShadow', 'uMasked', 'uStep', 'uKeep', 'uFine', 'uFirst'].map(n => [n, { value: 0 }])) });
  const U = base(), over = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, glslVersion: THREE.GLSL3, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
  const kinds = {}, kind = (mode, xray) => kinds[mode + (xray ? 'x' : '')] ||= new THREE.ShaderMaterial({ ...over, uniforms: U, defines: { MODE: mode, ...(xray ? { XRAY: 1 } : {}) }, side: THREE.BackSide, vertexShader: 'uniform mat4 uM; uniform vec3 uDims; void main(){ gl_Position = uM * vec4(position * uDims, 1.); gl_Position.z = 0.; }', fragmentShader: MARCH });
  const bake = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, glslVersion: THREE.GLSL3, blending: THREE.NoBlending, uniforms: { uIn: { value: null }, uAlso: { value: null }, uTop: { value: null }, uTone: { value: 0 }, uTab: { value: null }, uPass: { value: 0 }, uZ: { value: 0 }, uPick: { value: 0 }, uDims: { value: new THREE.Vector3() } }, vertexShader: QUAD, fragmentShader: BAKE });
  const copy = new THREE.ShaderMaterial({ ...over, uniforms: { uIn: { value: null }, uView: U.uView, uSize: { value: new THREE.Vector2() } }, vertexShader: QUAD, fragmentShader: COPY });
  const block = (data, [x, y, z], format, filter) => { const t = new THREE.Data3DTexture(data, x, y, z); t.format = format; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = filter; t.unpackAlignment = 1; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; renderer.initTexture(t); return t; };
  const sheet = (data, w, h, filter) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType); t.minFilter = t.magFilter = filter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; };
  const space = ([x, y, z], format) => { const r = new THREE.WebGL3DRenderTarget(x, y, z); r.texture.format = format; r.texture.type = THREE.UnsignedByteType; r.texture.minFilter = r.texture.magFilter = THREE.LinearFilter; r.texture.generateMipmaps = false; r.depthBuffer = false; r.stencilBuffer = false; return r; };
  // fills a block layer by layer on the graphics chip
  const fill = (out, input, pass, dims) => { const u = bake.uniforms; u.uIn.value = input; u.uPass.value = pass; quad.material = bake; for (let z = 0; z < dims[2]; z++) { u.uZ.value = z; renderer.setRenderTarget(out, z); renderer.render(page, eye); } };
  const safely = work => { const t = renderer.getRenderTarget(), f = renderer.getActiveCubeFace(), a = renderer.autoClear, s = renderer.shadowMap.autoUpdate, xr = renderer.xr.enabled; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.xr.enabled = false; try { work(); } finally { renderer.setRenderTarget(t, f); renderer.autoClear = a; renderer.shadowMap.autoUpdate = s; renderer.xr.enabled = xr; } };
  const freeSlot = s => { s.field?.dispose(); s.tab.dispose(); s.skip.dispose(); };
  // everything one style needs: its table, its two soft shapes, and the map of where nothing is
  function slot(style) {
    const S = F.state, name = style || 'table', hide = S.hide ? [...S.hide].sort((a, b) => a - b).join() : '', t = seenTable?.[name]?.key === `${hide}|${S.solid}` ? seenTable[name].t : styleTable(style, F.P.meta, S.hide, S.solid); (seenTable ||= {})[name] = { key: `${hide}|${S.solid}`, t };
    const channel = !style ? S.channel : style === 'grey' ? 'mr' : 'ct', c = channel === 'mr' && !(S.xray && F.P.ct) ? (F.P.mr ? 'mr' : 'ct') : F.P.ct ? 'ct' : 'mr', wants = !S.xray;
    let s = slots.get(name); if (!s) { s = { tab: sheet(new Uint8Array(1024 * ROWS), 256, ROWS, THREE.NearestFilter), skip: block(new Uint8Array(F.P.blocks.dims.reduce((a, b) => a * b)), F.P.blocks.dims, THREE.RedFormat, THREE.NearestFilter), field: null, tabKey: '', fieldKey: '', skipKey: '' }; slots.set(name, s); }
    if (s.tabKey !== `${hide}|${S.solid}`) { s.tab.image.data.set(t); s.tab.needsUpdate = true; s.tabKey = `${hide}|${S.solid}`; }
    const masks = styleMasks(t), shape = masks.reduce((a, m, i) => a + (m & 3 ? `${i}:${m & 3},` : ''), '');
    const fk = style ? shape : `${shape}|${c}`;
    if (wants && s.fieldKey !== fk) {
      const D = F.P.dims, E = D.map(d => d + 2 * PAD), H = E.map(d => Math.ceil(d / 2)), u = bake.uniforms, half = space(E, THREE.RGFormat), thin = style && F.P.voxel > .15, pairs = thin && space(H, THREE.RedFormat), top = thin && space(H, THREE.RedFormat); // only where a cube is coarse next to a finger bone
      s.field ||= space(E, THREE.RGFormat); u.uTab.value = s.tab; u.uTone.value = style ? 0 : 1; u.uAlso.value = style ? null : tex[c];
      safely(() => { u.uDims.value.set(...D); fill(s.field, tex.lab, 0, E); u.uDims.value.set(...E); fill(half, s.field.texture, 1, E); u.uTone.value = 0; fill(s.field, half.texture, 2, E); if (thin) { fill(pairs, s.field.texture, 4, H); u.uDims.value.set(...H); fill(top, pairs.texture, 5, H); u.uDims.value.set(...E); u.uTop.value = top.texture; u.uTone.value = -1; u.uAlso.value = tex.lab; } fill(half, s.field.texture, 1, E); fill(s.field, half.texture, 2, E); u.uTop.value = null; }); half.dispose(); if (thin) { pairs.dispose(); top.dispose(); } s.fieldKey = fk;
    }
    let sk = S.xray ? `x${c}` : style ? shape : `${c}|${F.lut.reduce((a, v, i) => i % 4 === 3 ? a + (v ? 1 : 0) : a, '')}|${S.ghost > 0 ? shape : ''}`;
    if (s.skipKey !== sk) {
      const B = F.P.blocks, top = B.hi[c === 'mr' ? 1 : 0], d = s.skip.image.data, own = masks.map(m => m & 3); let full = S.xray ? top.map(v => v > 1 ? 1 : 0) : style || S.ghost > 0 ? busyStyle(F.P, own) : null; if (!style && !S.xray) { const b = busyTable(F.P, c, F.lut); full = full ? full.map((v, i) => v | b[i]) : b; }
      const dist = distances(full, B.dims); for (let i = 0; i < top.length; i++) d[i] = dist[i]; s.skip.needsUpdate = true; s.skipKey = sk;
    }
    s.channel = c; return s;
  }
  function litUp() { const want = F.state.pick > 0 && !F.state.hide?.has(F.state.pick) && F.P.box[F.state.pick] ? F.state.pick : 0; if (want === lit.label) return; lit.label = want; if (!want) { lit.rt?.dispose(); lit.rt = null; return; }
    const D = F.P.dims, H = D.map(d => Math.floor((d + 1) / 2)), b = F.P.box[want]; lit.rt ||= space(H, THREE.RedFormat); bake.uniforms.uDims.value.set(...D); bake.uniforms.uPick.value = want; bake.uniforms.uTab.value = null; safely(() => fill(lit.rt, tex.lab, 3, H)); U.uPickLo.value.set(b[0] - 2, b[1] - 2, b[2] - 2); U.uPickHi.value.set(b[3] + 3, b[4] + 3, b[5] + 3); }
  const M = new THREE.Matrix4(), I = new THREE.Matrix4(), turn = new THREE.Matrix4(), size = new THREE.Vector4();
  function aim(camera) { // the rays, straight from the camera's own numbers, so any camera works: off-centre, the AR one, mirrored or without perspective
    group.updateWorldMatrix(true, false); if (camera.parent === null && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld(); const P = F.P, v = P.voxel, o = P.origin;
    turn.copy(camera.matrixWorldInverse).multiply(group.matrixWorld); M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); mesh.flip = M.determinant() > 0; M.multiply(group.matrixWorld).multiply(I.set(v, 0, 0, o[0], 0, v, 0, o[1], 0, 0, v, o[2], 0, 0, 0, 1)); U.uM.value.copy(M);
    const e = I.copy(M).invert().elements, col = i => [e[i * 4], e[i * 4 + 1], e[i * 4 + 2], e[i * 4 + 3]], [x, y, z, a] = [0, 1, 2, 3].map(col), w = a[3] - z[3]; U.uO.value.set(a[0] - z[0], a[1] - z[1], a[2] - z[2]).divideScalar(w); U.uOx.value.set(...x).divideScalar(w); U.uOy.value.set(...y).divideScalar(w);
    const dir = (q, c) => [0, 1, 2].map(i => z[i] * c[3] - c[i] * z[3]), len = Math.hypot(...dir(0, a)) || 1; U.uD.value.set(...dir(0, a)).divideScalar(len); U.uDx.value.set(...dir(0, x)).divideScalar(len); U.uDy.value.set(...dir(0, y)).divideScalar(len);
    I.copy(turn).invert(); U.uLight.value.copy(F.state.light).transformDirection(I);
  }
  function draw(style, gain, view) {
    const S = F.state, s = slot(style), P = F.P, mode = !style ? 0 : style === 'glow' || style === 'grey' ? 1 : 2, m = kind(mode, S.xray), masked = !!S.hide, diag = Math.hypot(...P.dims);
    U.uVal.value = tex[s.channel]; U.uCt.value = tex.ct || tex.none; U.uMr.value = tex.mr || tex.ct; U.uLab.value = tex.lab; U.uField.value = s.field?.texture || tex.none; U.uSkip.value = s.skip; U.uTab.value = s.tab; U.uBetween.value = pre; U.uPickT.value = lit.rt?.texture || tex.none; U.uPick.value = lit.label;
    U.uView.value.copy(view); U.uDims.value.set(...P.dims); U.uPad.value.set(...P.dims.map(d => 1 / (d + 2 * PAD))); if (S.xray) { const e = F.expose ||= exposure(P); U.uExpose.value.set(e.soft, e.bone).multiplyScalar(P.voxel); } U.uVox.value = P.voxel; U.uOpacity.value = S.opacity; U.uBright.value = S.brightness; U.uGhost.value = s.field ? S.ghost : 0; U.uGain.value = gain; U.uSolid.value = S.solid ? 1 : 0; U.uShadow.value = S.shadows ? 1 : 0; U.uMasked.value = masked ? 1 : 0; U.uKeep.value = style === 'grey' ? 1 : 0;
    U.uFirst.value = F.first; U.uFine.value = S.quality > 0 ? 1 : 0; U.uStep.value = Math.max((mode === 1 ? [2, 1.5, .8] : [2, 1.3, .7])[S.quality] ?? 1.3, diag / 1300); U.uGlass.value = GLASS[style] || 1; U.uTint.value.set(...(TINT[style] || [1, 1, 1])); U.uVeil.value.set(...(VEIL[style] || [0, 0, 0, 0])); U.uPx.value.set(U.uOx.value.length() * 2 / view.z, U.uDx.value.length() * 2 / view.z);
    U.uCuts.value = F.cuts.length; F.cuts.forEach((c, i) => U.uCut.value[i].set(c.n.x, c.n.y, c.n.z, (c.d - c.n.x * P.origin[0] - c.n.y * P.origin[1] - c.n.z * P.origin[2]) / P.voxel)); const r = F.cuts[0]?.n; U.uRing.value.set(r?.x || 0, r?.y ?? 1, r?.z || 0).multiplyScalar(P.voxel / (P.voxel * diag > 60 ? 4 : 1.25));
    m.side = mesh.flip ? THREE.FrontSide : THREE.BackSide; m.blendDst = m.blendDstAlpha = gain < 1 ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor; mesh.material = m; mesh.matrixWorld.copy(group.matrixWorld); renderer.render(own, eye);
  }
  function clearScan() { for (const u of ['uIn', 'uAlso', 'uTab']) bake.uniforms[u].value = null; for (const u of ['uVal', 'uCt', 'uMr', 'uLab', 'uField', 'uSkip', 'uPickT', 'uTab', 'uBetween']) U[u].value = null; /* a freed texture that is still named here would be sent up again */ for (const t of Object.values(tex)) t.dispose(); tex = {}; for (const s of slots.values()) freeSlot(s); slots.clear(); lit.rt?.dispose(); lit = { label: 0, rt: null }; pre?.dispose(); pre = null; seenTable = null; F = null; }
  const waiting = {}; let planes = [];
  const table = () => { const d = between(F.lut); F.first = Math.max(0, F.lut.findIndex((v, i) => i % 4 === 3 && v > 8) >> 2) / 255; if (pre) { pre.image.data.set(d); pre.needsUpdate = true; } else pre = sheet(d, 256, 256, THREE.LinearFilter); };
  const api = {
    group, get scan() { return F?.scan || null; }, get state() { return F ? F.state : { ...LOOK(), ...waiting }; },
    set(scan, room) { const next = createField(scan, room); next.scan = scan; const old = F?.state; clearScan(); F = next; if (old) F.look({ ...old, hide: null, pick: 0, ...(old.lut ? {} : { lut: undefined }) }); if (Object.keys(waiting).length) { F.look(waiting); for (const n in waiting) delete waiting[n]; } F.setCuts(planes);
      const D = F.P.dims; if (F.P.ct) tex.ct = block(F.P.ct, D, THREE.RedFormat, THREE.LinearFilter); if (F.P.mr) tex.mr = block(F.P.mr, D, THREE.RedFormat, THREE.LinearFilter); tex.lab = block(F.P.lab, D, THREE.RedFormat, THREE.NearestFilter); tex.none = block(new Uint8Array(4), [1, 1, 1], THREE.RGBAFormat, THREE.NearestFilter); table(); return api; },
    // from + mix fade between two styles. Naming a style without a mix shows it at once.
    look(o = {}) { if ('style' in o && !('mix' in o)) o = { ...o, mix: 1, from: null }; if (!F) { Object.assign(waiting, o); return api; } F.look(o); if (o.lut) table(); return api; },
    cuts(list) { planes = list || []; F?.setCuts(planes); return api; },
    scale(v) { k = Math.min(1, Math.max(.1, +v || 1)); return api; },
    render(scene, camera) {
      if (scene?.isCamera && !camera) { camera = scene; scene = null; } if (scene) renderer.render(scene, camera); if (!F) return; const S = F.state; aim(camera); litUp();
      const fading = S.mix < 1 && 'from' in S && S.from !== S.style && !!(S.from || S.lut), show = fading && S.mix <= 0 ? S.from : S.style, two = fading && S.mix > 0; slot(show); if (two) slot(S.from);
      const live = new Set([show || 'table']); if (fading) { live.add(S.from || 'table'); live.add(S.style || 'table'); } for (const [n, s] of slots) if (!live.has(n)) { freeSlot(s); slots.delete(n); }
      safely(() => {
        renderer.getCurrentViewport(size); if (k >= 1 && !two) return draw(show, 1, size.clone()); const keep = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), view = size.clone(), w = Math.max(1, Math.round(view.z * k)), h = Math.max(1, Math.round(view.w * k));
        if (!target) { target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); target.texture.generateMipmaps = false; } else if (target.width !== w || target.height !== h) target.setSize(w, h);
        const col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(), full = new THREE.Vector4(0, 0, w, h); renderer.setRenderTarget(target); renderer.setClearColor(0, 0); renderer.clear(true, false, false); renderer.setClearColor(col, al);
        if (two) { draw(S.from, 1 - S.mix, full); draw(S.style, S.mix, full); } else draw(show, 1, full);
        renderer.setRenderTarget(keep, face); U.uView.value.copy(view); copy.uniforms.uIn.value = target.texture; copy.uniforms.uSize.value.set(w, h); quad.material = copy; renderer.render(page, eye);
      });
      if (!group.parent && group.children.length) { const a = renderer.autoClear; renderer.autoClear = false; renderer.render(group, camera); renderer.autoClear = a; } // lines and pins the page hung on the body
    },
    // builds the shaders for every style ahead of time, so the first change of colour does not stutter
    warm() { if (!F) return; const m = mesh.material; for (const n of [0, 1, 2]) { mesh.material = kind(n, false); renderer.compile(own, eye); } mesh.material = m; return api; },
    pick(ray) { if (!F) return null; group.updateWorldMatrix(true, false); return F.pick(ray, group.matrixWorld); },
    sample(p) { return F ? F.sample(p) : { value: 0, label: 0 }; },
    slice(...a) { return F ? F.slice(...a) : null; },
    dispose() { clearScan(); target?.dispose(); target = null; for (const m of Object.values(kinds)) m.dispose(); bake.dispose(); copy.dispose(); box.dispose(); flat.dispose(); }
  };
  return api;
}
