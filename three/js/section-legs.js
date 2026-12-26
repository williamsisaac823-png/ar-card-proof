// The thighs of the man and the woman touch, and in their models they even reach a little into each other. A sideways cut near the middle would run through them and show a piece of a thigh hanging under the trunk, which reads as
// something it is not. So on the cutting page the two thighs keep clear of the middle: below the crotch the inner side of each stays on its own side, skin and clothes together. Everything else of the figure stays where it is, to the
// last digit, and the seam at the crotch stays closed. Pure: no page, no three.js. Tested in tools/section/legs.test.mjs.
//
//   apart(parts, crotch) -> how many points have moved        parts: [{ pos, nor, index, cloth }], x y z after each other in cm, x to the body's left. pos and nor are changed in place
// cm. clear: how far the inner side stays from the middle. from, full: how far under the crotch that begins and is complete. The skin that the garment hides is made of few large triangles, so it has to be out of the way a little
// higher up than the cloth, or it would come through the arch between the legs. It follows close behind the cloth, so that a cut meets both at nearly the same place and never a slab of cloth alone
export const CLOTH = { clear: 0.8, from: 0.25, full: 1.35, soft: 0.15 }, SKIN = { clear: 0.84, from: -1.2, full: -0.1, soft: 0.12 }; // soft: how gently it ends sideways
const DEEP = 45, WIDE = 2.6, SEAM = 0.1; // how far down a thigh goes; from here on out a point is surely of its own leg; and so near the middle, above the lowest point of the skin, it is the seam
// Just beside the middle a sideways cut of the whole person would only graze the inner thigh, and a short piece of it would hang under the trunk. The knife does not come to rest there: rest() is where it stops instead, at the last
// place without the thigh or at the first one that shows it as a thigh. x: cm to the body's left. way: 0 the nearer of the two (a slider), else on across, to the left (+) or to the right (-) (two fingers, keys)
export const GRAZE = { man: [0.8, 2], woman: [0.8, 2.4] };
export function rest(who, x, way = 0) {
  const [a, b] = GRAZE[who] || [0, 0], s = Math.sign(x), v = Math.abs(x); return v <= a || v >= b ? x : s * (way ? way * s > 0 ? b : a : v < (a + b) / 2 ? a : b);
}
const ease = v => v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v), slope = v => v <= 0 || v >= 1 ? 0 : 6 * v * (1 - v);
export function apart(parts, crotch) {
  // Which leg does a point belong to? In the middle its place does not say so, its neighbours do: from the outer side of each leg the answer goes along the triangles, and the leg with the shorter way has the point. Above the crotch no way leads across the middle. Points on one spot are one point
  const spot = new Map(), at = [], side = [], next = [], ids = parts.map(p => { const own = new Int32Array(p.pos.length / 3).fill(-1); for (let i = 0; i < own.length; i++) { const x = p.pos[i * 3], y = p.pos[i * 3 + 1]; if (y > crotch - (p.cloth ? CLOTH : SKIN).from || y < crotch - DEEP || Math.abs(x) > 2 * WIDE || y > crotch && Math.abs(x) < SEAM) continue; const z = p.pos[i * 3 + 2], k = ((Math.round(x * 1000) + 6000) * 3e5 + Math.round(y * 1000)) * 1e5 + (Math.round(z * 1000) + 5e4) * (p.cloth ? 1 : -1); let q = spot.get(k); if (q === undefined) { spot.set(k, q = side.length); at.push([p.cloth ? 1 : 0, x, y, z]); side.push(Math.abs(x) > WIDE ? Math.sign(x) : 0); next.push([]); } own[i] = q; own.any = true; } return own; });
  parts.forEach((p, n) => { const own = ids[n]; if (own.any) for (let t = 0; t < p.index.length; t += 3) { const q = [own[p.index[t]], own[p.index[t + 1]], own[p.index[t + 2]]]; if (Math.min(...q) >= 0) for (const [a, b] of [[q[0], q[1]], [q[1], q[2]], [q[2], q[0]]]) if (at[a][1] * at[b][1] >= 0 || Math.max(at[a][2], at[b][2]) < crotch) { next[a].push(b); next[b].push(a); } } });
  const between = (a, b) => Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]), way = side.map(s => s ? 0 : Infinity);
  for (let rim = side.flatMap((s, i) => s ? [i] : []); rim.length;) { const more = new Set(); for (const i of rim) for (const j of next[i]) { const d = way[i] + between(at[i], at[j]); if (d < way[j] - 1e-6) { way[j] = d; side[j] = side[i]; more.add(j); } } rim = [...more]; }
  // the stitches of the hem hang on nothing: they go with the cloth they lie on
  const sure = side.flatMap((s, i) => s ? [i] : []); side.forEach((s, i) => { if (s) return; const a = at[i]; let far = 1; for (const j of sure) { const b = at[j], d = a[0] !== b[0] ? 1 : (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 + (a[3] - b[3]) ** 2; if (d < far) { far = d; side[i] = side[j]; } } });
  let moved = 0;
  parts.forEach((p, n) => { const own = ids[n], { clear: g, from, full, soft } = p.cloth ? CLOTH : SKIN; for (let i = 0; i < own.length; i++) {
    const s = own[i] < 0 ? 0 : side[own[i]]; if (!s) continue; const o = i * 3, u = p.pos[o] * s, k = (u - g) / soft; if (k > 12) continue; // u: how far from the middle on its own side, minus: on the other
    const go = g + soft * Math.log1p(Math.exp(k)) - u, d = (crotch - from - p.pos[o + 1]) / (full - from), w = ease(d); if (!w || go < 1e-4) continue; p.pos[o] = s * (u + w * go); moved++;
    if (p.nor) { const a = 1 + w * (1 / (1 + Math.exp(-k)) - 1), b = -slope(d) / (full - from) * go * s, x = p.nor[o] / a, y = p.nor[o + 1] - b * x, z = p.nor[o + 2], l = Math.hypot(x, y, z) || 1; p.nor[o] = x / l; p.nor[o + 1] = y / l; p.nor[o + 2] = z / l; } // the surface leans another way now
  } });
  return moved;
}
