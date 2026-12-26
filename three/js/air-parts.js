// Which part of the body a square lies on, and how the square rides along on it. Sums only: no page, no drawing, no tracker.
// Points of the page are { x, y } in CSS pixels. Points in front of the camera are [x, y, z] in centimetres, z below 0. at(c) turns the second into the first (the page may be a mirror).
// P: the 33 joints of bodyfit.js, see: how well each is seen, 0 to 1. Side 0 is the person's own left, 1 their right.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), mid = (a, b) => mix(a, b, 0.5), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return a.map(v => v / l); };
export const SEEN = 0.4;
export const ZONES = { head: ['Head', 'head'], neck: ['Neck', 'neck'], shoulder: ['shoulder', 'arm'], upper: ['upper arm', 'arm'], elbow: ['elbow', 'arm'], fore: ['forearm', 'arm'], hand: ['hand', 'arm'], chest: ['Chest', 'trunk'], belly: ['Belly', 'trunk'], hips: ['Hips', 'trunk'], thigh: ['thigh', 'leg'], knee: ['knee', 'leg'], shin: ['lower leg', 'leg'], foot: ['foot', 'leg'] };
const GROUP = { arm: 'arm', leg: 'leg', trunk: 'Chest and belly' }, SIDE = ['Left', 'Right'];

// The body as simple shapes: a limb is a tube between two joints. far: from the camera, so what lies in front wins. head: { c, up, r } from the face tracker, in the same centimetres, or null. hands: the tracked hands as { J: 21 points, side }
export function shapes(P, see, { size = 1, head = null, hands = [] } = {}) {
  const L = [], tube = (zone, side, a, b, ra, rb, s, near = null, far = null) => { if (s >= SEEN) L.push({ zone, side, a, b, ra: ra * size, rb: rb * size, see: s, near, far }); }, v = (...i) => Math.min(...i.map(k => see[k]));
  if (P) {
    for (const i of [0, 1]) {
      const [sh, el, wr, hip, kn, an] = [11, 13, 15, 23, 25, 27].map(k => P[k + i]), palm = mid(P[17 + i], P[19 + i]), tip = mix(wr, palm, 2.05);
      tube('upper', i, sh, el, 6.2, 4.7, v(11 + i, 13 + i), 'shoulder', 'elbow'); tube('fore', i, el, wr, 4.7, 3.3, v(13 + i, 15 + i), 'elbow', null); if (!hands.some(h => h.side === i)) tube('hand', i, wr, tip, 4.2, 4.4, v(15 + i, 19 + i));
      tube('thigh', i, hip, kn, 9, 6.6, v(23 + i, 25 + i), null, 'knee'); tube('shin', i, kn, an, 6.4, 4.2, v(25 + i, 27 + i), 'knee', null); tube('foot', i, P[29 + i], P[31 + i], 4.6, 4.2, v(27 + i, 31 + i));
    }
    const sh = mid(P[11], P[12]), known = v(23, 24) > SEEN, hip = known ? mid(P[23], P[24]) : [sh[0], sh[1] - 47.6 * size, sh[2]];
    if (v(11, 12) > SEEN) { const x = sub(P[11], P[12]), wide = Math.max(Math.hypot(x[0], x[1]) / 2, 9 * size); L.push({ zone: 'trunk', side: null, a: sh, b: hip, ra: wide * 0.98, rb: Math.max(wide * 0.92, 13 * size), see: v(11, 12) }); const ears = v(7, 8) > SEEN ? mid(P[7], P[8]) : head?.c; if (ears) L.push({ zone: 'neck', side: null, a: mix(sh, ears, 0.06), b: mix(sh, ears, 0.56), ra: 7 * size, rb: 6 * size, see: 1 }); }
  }
  if (head) L.push({ zone: 'head', side: null, a: mix(head.c, head.up, 4), b: mix(head.c, head.up, -4.5), ra: head.r, rb: head.r * 0.86, see: 1 });
  else if (P && v(7, 8) > SEEN) { const c = mid(P[7], P[8]), up = unit(sub(c, mid(P[11], P[12]))); L.push({ zone: 'head', side: null, a: c.map((q, k) => q + up[k] * 5 * size), b: c.map((q, k) => q - up[k] * 4 * size), ra: 9 * size, rb: 7.6 * size, see: 1 }); }
  for (const h of hands) { const J = h.J, k = len(sub(J[9], J[0])) / 9.2; L.push({ zone: 'hand', side: h.side, a: J[0], b: mid(J[12], J[16]), ra: 4.4 * k, rb: 4.8 * k, see: 1 }); if (h.fore) L.push({ zone: 'fore', side: h.side, a: h.fore, b: J[0], ra: 4.7 * k, rb: 3.4 * k, see: 0.6, near: 'elbow' }); }
  return L;
}
const seat = (s, at) => { if (s.A) return s; const zA = Math.max(1, -s.a[2]), zB = Math.max(1, -s.b[2]); s.A = at(s.a); s.B = at(s.b); s.RA = s.ra * at.F / zA; s.RB = s.rb * at.F / zB; s.dx = s.B.x - s.A.x; s.dy = s.B.y - s.A.y; s.q = s.dx ** 2 + s.dy ** 2 || 1; return s; };
// Where a spot of the page lies on a shape: t along it, d across it (1: at its edge)
function on(s, x, y) { const t0 = ((x - s.A.x) * s.dx + (y - s.A.y) * s.dy) / s.q, t = clamp(t0, 0, 1); return { t: t0, d: Math.hypot(x - s.A.x - s.dx * t, y - s.A.y - s.dy * t) / (s.RA + (s.RB - s.RA) * t), z: -(s.a[2] + (s.b[2] - s.a[2]) * t) }; }
const trunkZone = t => (t < 0.52 ? 'chest' : t < 0.8 ? 'belly' : 'hips');
const zoneAt = (s, t) => s.zone === 'trunk' ? trunkZone(t) : s.near && t < 0.13 ? s.near : s.far && t > 0.87 ? s.far : s.zone;
// What is seen at one spot: the shape in front. A limb wins from the trunk behind it, unless it is clearly on the far side of it
export function whatAt(L, at, x, y) {
  let best = null, trunk = null; for (const s of L) { seat(s, at); const o = on(s, x, y); if (s.zone === 'trunk' ? o.t < -0.06 || o.t > 1.16 || o.d > 1 : o.d > 1.12) continue; if (s.zone === 'trunk') { trunk = { s, ...o }; continue; } const v = o.d * 0.55 + o.z / 26 + (s.zone === 'neck' ? 0.5 : 0); if (!best || v < best.v) best = { s, ...o, v }; }
  if (best && trunk && best.z > trunk.z + 9) best = null; const w = best || trunk; return w && { zone: zoneAt(w.s, w.t), side: w.s.side, t: w.t, z: w.z, shape: w.s };
}
export const inside = (p, Q) => { let s = false; for (let i = 0, j = 3; i < 4; j = i++) if ((Q[i].y > p.y) !== (Q[j].y > p.y) && p.x < (Q[j].x - Q[i].x) * (p.y - Q[i].y) / (Q[j].y - Q[i].y) + Q[i].x) s = !s; return s; };
export const nameOf = p => (p.group === 'head' || p.group === 'neck' ? ZONES[p.zone][0] : p.group === 'trunk' ? (p.many ? GROUP.trunk : ZONES[p.zone][0]) : `${SIDE[p.side]} ${p.many ? GROUP[p.group] : ZONES[p.zone][0]}`);
// The parts under a square, the likeliest first: { group, side, zone (the one it shows most of), zones, many (more than one, about alike), name, score, sure: 0 to 1 }.
// A square round a thin arm holds more of the chest behind it than of the arm. So it counts not only how much of the square a part fills, but also how much of the part is in the square, and how near the middle it lies.
export function parts(L, at, Q) {
  const N = 13, votes = new Map(), lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }); let all = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = (i + 0.5) / N, v = (j + 0.5) / N, p = lerp(lerp(Q[0], Q[1], u), lerp(Q[3], Q[2], u), v), w = Math.exp(-((u - 0.5) ** 2 + (v - 0.5) ** 2) * 5); all += w; const o = whatAt(L, at, p.x, p.y); if (!o) continue; const g = ZONES[o.zone][1], k = g + (o.side ?? ''), e = votes.get(k) || { group: g, side: o.side, n: 0, zones: {}, whole: 0, held: 0 }; e.n += w; e.zones[o.zone] = (e.zones[o.zone] || 0) + w; votes.set(k, e); }
  if (!votes.size) return [];
  for (const s of L) { const e = votes.get((s.zone === 'trunk' ? 'trunk' : ZONES[s.zone][1]) + (s.side ?? '')); if (!e) continue; const limb = s.zone !== 'trunk'; for (let i = 0; i < 9; i++) for (const k of limb ? [0] : [-0.6, 0, 0.6]) { const t = (i + 0.5) / 9, l = Math.sqrt(s.q), R = s.RA + (s.RB - s.RA) * t, p = { x: s.A.x + s.dx * t - s.dy / l * k * R, y: s.A.y + s.dy * t + s.dx / l * k * R }, z = zoneAt(s, t); if (!e.zones[z] || e.zones[z] < e.n * 0.12) continue; e.whole++; if (inside(p, Q)) e.held++; } }
  const out = [...votes.values()].filter(e => e.n / all > 0.05).map(e => { const Z = Object.entries(e.zones).sort((a, b) => b[1] - a[1]), limb = e.group !== 'trunk', top = Z[0][0], many = Z.length > 1 && Z[0][1] < e.n * (limb ? 0.52 : 0.6), p = { group: e.group, side: e.side, zone: top, zones: Z.filter(z => z[1] > e.n * 0.15).map(z => z[0]), many, share: e.n / all, score: e.n / all * (0.3 + 0.7 * (e.whole ? e.held / e.whole : 0)) * (e.group === 'arm' || e.group === 'leg' ? 1.7 : e.group === 'neck' ? 0.8 : 1) }; p.name = nameOf(p); return p; }).sort((a, b) => b.score - a.score);
  const sum = out.reduce((s, p) => s + p.score, 0) || 1; return out.map(p => ({ ...p, sure: p.score / sum }));
}

// ---------- the square rides along: it is kept in the measures of the bone line it lies on, so it goes, turns and grows with the limb
// The two ends of that line in front of the camera, how long it is on the model, and how far skin lies from it, in front and behind, in centimetres
export function lineOf(part, P, { size = 1, head = null, hand = null } = {}) {
  const s = part.side ?? 0, z = part.zone, J = k => P[k + s]; if (part.group === 'head') return head && { a: head.up4, b: head.c, long: 8, front: 10.5 * head.k, back: 11.5 * head.k };
  if (z === 'hand' && hand) { const k = len(sub(hand[9], hand[0])) / 9.2; return { a: hand[0], b: hand[9], long: 9.2, front: 2.6 * k, back: 2.6 * k }; } if (!P) return null;
  const sh = mid(P[11], P[12]), hip = part.hips === false ? [sh[0], sh[1] - 47.6 * size, sh[2]] : mid(P[23], P[24]);
  const T = { neck: () => [sh, mid(P[7], P[8]), 21, 7, 8], chest: () => [sh, hip, 47.6, 11, 11.5], belly: () => [sh, hip, 47.6, 12, 11], hips: () => [sh, hip, 47.6, 12, 12], shoulder: () => [J(11), J(13), 26, 6.5, 7], upper: () => [J(11), J(13), 26, 5.4, 5.8], elbow: () => [J(11), J(13), 26, 4.8, 5], fore: () => [J(13), J(15), 24, 4.6, 4.6], hand: () => [J(15), mid(P[17 + s], P[19 + s]), 8.5, 2.8, 2.8], thigh: () => [J(23), J(25), 41, 8.6, 9], knee: () => [J(23), J(25), 41, 7, 7.6], shin: () => [J(25), J(27), 37, 5.6, 7.6], foot: () => [J(29), J(31), 21, 4.6, 5] }[z]();
  return { a: T[0], b: T[1], long: T[2], front: T[3] * size, back: T[4] * size };
}
// A frame on the page: o its start, u along the line, k and m: pixels for one centimetre along and across. was: the last one, whose direction is kept while the limb points straight at the camera and has none
export function frameOf(line, at, was = null) {
  const A = at(line.a), B = at(line.b), z = Math.max(1, -(line.a[2] + line.b[2]) / 2), m = at.F / z, dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy), least = line.long * m * 0.3; let u = l > 1e-6 ? { x: dx / l, y: dy / l } : { x: 0, y: 1 };
  if (was && l < least) { const k = clamp(l / least, 0, 1) ** 2, x = was.u.x + (u.x - was.u.x) * k, y = was.u.y + (u.y - was.u.y) * k, n = Math.hypot(x, y); if (n > 0.1) u = { x: x / n, y: y / n }; } return { o: A, u, k: Math.max(l, least) / line.long, m };
}
export const hold = (Q, f) => Q.map(p => { const x = p.x - f.o.x, y = p.y - f.o.y; return [(x * f.u.x + y * f.u.y) / f.k, (y * f.u.x - x * f.u.y) / f.m]; });
export const place = (H, f) => H.map(([a, b]) => ({ x: f.o.x + f.u.x * a * f.k - f.u.y * b * f.m, y: f.o.y + f.u.y * a * f.k + f.u.x * b * f.m }));
// The knife: a flat cut along the bone line, turned to the camera. -> { n: towards the camera, front, back: how far along n the skin begins and ends }. A spot c is in front of the cut at depth x when dot(n, c) > front - x
export function knifeOf(line, at, mid2) {
  const a = unit(sub(line.b, line.a)), f = frameOf(line, at), t = clamp(((mid2.x - f.o.x) * f.u.x + (mid2.y - f.o.y) * f.u.y) / f.k / line.long, -0.3, 1.5), c = mix(line.a, line.b, t), v = unit(c.map(x => -x)), k = dot(v, a), n0 = v.map((x, i) => x - a[i] * k), n = unit(n0.map((x, i) => x + v[i] * (len(n0) < 0.45 ? 0.6 : 0))), d = dot(n, c); return { n, front: d + line.front, back: d - line.back };
}

// One corner is pulled, or all of it is moved, on the page. The square keeps its lean.
export function corner(Q, i, p, least = 44) { const O = Q[(i + 2) % 4], a = Q[(i + 1) % 4], b = Q[(i + 3) % 4], e = q => { const x = q.x - O.x, y = q.y - O.y, l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }, A = e(a), B = e(b), D = { x: p.x - O.x, y: p.y - O.y }, det = A.x * B.y - A.y * B.x || 1, w = Math.max(least, (D.x * B.y - D.y * B.x) / det), h = Math.max(least, (A.x * D.y - A.y * D.x) / det), R = []; R[(i + 2) % 4] = { ...O }; R[(i + 1) % 4] = { x: O.x + A.x * w, y: O.y + A.y * w }; R[(i + 3) % 4] = { x: O.x + B.x * h, y: O.y + B.y * h }; R[i] = { x: O.x + A.x * w + B.x * h, y: O.y + A.y * w + B.y * h }; return R; }
export const shift = (Q, x, y, k = 1) => { const c = { x: Q.reduce((s, q) => s + q.x, 0) / 4, y: Q.reduce((s, q) => s + q.y, 0) / 4 }; return Q.map(q => ({ x: c.x + (q.x - c.x) * k + x, y: c.y + (q.y - c.y) * k + y })); };

// Only an arm or a hand in the picture, no body the tracker could find: the forearm goes on from the wrist, straight out of the back of the palm. A guess, good while the wrist is not bent much. -> the elbow
export const foreFrom = J => { const k = len(sub(J[9], J[0])) / 9.2, d = unit(sub(J[0], mid(J[9], J[13]))); return J[0].map((v, i) => v + d[i] * 24 * k); };
// The 33 joints with nothing but that arm in them, for bodyfit.js
export function armOnly(hands) { const P = Array.from({ length: 33 }, () => null), see = Array(33).fill(0); for (const { J, side: i, fore } of hands) { P[13 + i] = fore || foreFrom(J); P[15 + i] = J[0]; P[17 + i] = J[17]; P[19 + i] = J[5]; for (const k of [13, 15, 17, 19]) see[k + i] = 0.9; } const c = P.find(Boolean); if (!c) return null; return { P: P.map((p, k) => p || [c[0] + (k % 2 ? 15 : -15), c[1] + (k > 22 ? -40 : 10), c[2] - 5]), see }; }
