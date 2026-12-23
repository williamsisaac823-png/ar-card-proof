// Lays the body over a person from the tracker's 33 body points. Pure sums (tested in node), no drawing.
// Every limb is slid, turned and stretched between that person's own joints, so long legs, short arms and wide shoulders come out as they are.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(a[0], a[1], a[2]), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], clamp = (x, a, b) => Math.min(b, Math.max(a, x)), step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// 3x3 matrices as three columns
const mul = (M, v) => add(add([M[0][0] * v[0], M[0][1] * v[0], M[0][2] * v[0]], M[1], v[1]), M[2], v[2]), mm = (A, B) => B.map(c => mul(A, c)), flip = M => [0, 1, 2].map(r => [M[0][r], M[1][r], M[2][r]]);
const about = (k, a) => { const c = Math.cos(a), s = Math.sin(a), t = 1 - c, [x, y, z] = k; return [[t * x * x + c, t * x * y + s * z, t * x * z - s * y], [t * x * y - s * z, t * y * y + c, t * y * z + s * x], [t * x * z + s * y, t * y * z - s * x, t * z * z + c]]; };
const swing = (a, b) => { const k = cross(a, b), s = len(k), c = dot(a, b); if (s < 1e-6) return c > 0 ? about([1, 0, 0], 0) : about(unit(cross(a, Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI); return about(unit(k), Math.atan2(s, c)); };
const frame = (y, x) => { const Y = unit(y), X = unit(add(x, Y, -dot(x, Y))); return [X, Y, cross(X, Y)]; }; // length direction, rough side direction -> axes

export const LIMBS = 17, SEE = 0.35; const PEL = 0, CH = 1, HEAD = 2, SIDE = [{ k: 3, i: 0, s: 1 }, { k: 10, i: 1, s: -1 }];
const USED = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32], TRUNK = [11, 12, 23, 24];

// The tracker's points (picture 0..1, and its own guess in metres) -> joints in camera space, centimetres. The picture decides where a joint is; the guess only how deep.
export function bodyJoints(lm, wl, w, h, f) {
  const see = lm.map(p => p.visibility ?? 1), use = USED.filter(i => see[i] > 0.5); if (use.filter(i => TRUNK.includes(i)).length < 2 || use.length < 2) return null;
  const px = lm.map(p => [(p.x - 0.5) * w, (0.5 - p.y) * h]), W = wl.map(p => [p.x * 100, -p.y * 100, -p.z * 100]);
  // px * (D - z) / f = W + shift, solved for D and the shift by least squares
  let n = 0, a = 0, b = [0, 0], c = 0, e = [0, 0]; for (const i of use) for (let k = 0; k < 2; k++) { const u = px[i][k] / f, v = W[i][k] + u * W[i][2]; a += u * u; b[k] += u; c += u * v; e[k] += v; n += 0.5; }
  const D = (c - (b[0] * e[0] + b[1] * e[1]) / n) / (a - (b[0] ** 2 + b[1] ** 2) / n); if (!(D > 25 && D < 1500)) return null;
  return { D, see, p: W.map((q, i) => { const d = Math.max(D * 0.35, D - q[2]); return [px[i][0] * d / f, px[i][1] * d / f, -d]; }) };
}
// Steady when still, quick when moving; depth is the shakiest, so it is held the most.
export function createSteady() {
  let P = null, S = null; return { reset() { P = null; }, get see() { return S; }, step(J, dt = 1 / 30) { const k = dt * 30; if (!P) { P = J.p.map(p => [...p]); S = [...J.see]; return P; }
    P = P.map((p, i) => { const q = J.p[i], z = J.D / 1000, m = Math.hypot(q[0] - p[0], q[1] - p[1]) / z, a = clamp((0.26 + m * 0.2) * k, 0, 1), az = clamp((0.12 + Math.abs(q[2] - p[2]) / z * 0.012) * k, 0, 0.6), d = p[2] + (q[2] - p[2]) * az; const u = p[0] / p[2] + (q[0] / q[2] - p[0] / p[2]) * a, v = p[1] / p[2] + (q[1] / q[2] - p[1] / p[2]) * a; return [u * d, v * d, d]; }); S = S.map((s, i) => s + (J.see[i] - s) * Math.min(1, 0.3 * k)); return P; } };
}
// How this person is built, against the model: 1 = the same. Read off the tracker's own metres, averaged over many pictures.
export function createBuild(seen) {
  const keys = Object.keys(seen), sum = Object.fromEntries(keys.map(k => [k, []])), d = (W, a, b) => Math.hypot(...[0, 1, 2].map(k => W[a][k] - W[b][k])); let now = null;
  return { get ratios() { return now; }, reset() { for (const k of keys) sum[k] = []; now = null; }, add(wl, see) { const W = wl.map(p => [p.x * 100, -p.y * 100, -p.z * 100]), ok = (...i) => i.every(j => see[j] > 0.6), put = (k, v) => { const L = sum[k]; L.push(v / seen[k]); if (L.length > 90) L.shift(); };
    if (ok(11, 12)) put('shoulders', d(W, 11, 12)); if (ok(23, 24)) put('hips', d(W, 23, 24)); if (ok(11, 23, 12, 24)) put('trunk', (d(W, 11, 23) + d(W, 12, 24)) / 2);
    const arms = [[11, 13, 15], [12, 14, 16]].filter(a => ok(...a)).map(([a, b, c]) => d(W, a, b) + d(W, b, c)), legs = [[23, 25, 27], [24, 26, 28]].filter(a => ok(...a)).map(([a, b, c]) => d(W, a, b) + d(W, b, c)); const mean = a => a.reduce((s, x) => s + x, 0) / a.length; if (arms.length) put('arms', mean(arms)); if (legs.length) put('legs', mean(legs));
    const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }; now = Object.fromEntries(keys.map(k => [k, sum[k].length > 8 ? clamp(med(sum[k]), 0.5, 1.6) : null])); return now; },
    get size() { const v = now ? [now.shoulders, now.trunk, now.arms, now.legs].filter(Boolean) : []; return v.length ? clamp(v.reduce((s, x) => s + x, 0) / v.length, 0.55, 1.35) : 0.95; } };
}

export function createBodyFit(body) {
  const j = body.joints, side = (n, s) => [j[n][0] * s, j[n][1], j[n][2]], R = SIDE.map(({ s }) => Object.fromEntries(Object.keys(j).map(n => [n, side(n, s)]))), sh0 = mid(R[0].shoulder, R[1].shoulder), hip0 = mid(R[0].hip, R[1].hip), up0 = sub(sh0, hip0), F0 = frame(up0, [1, 0, 0]), hand0 = R.map(r => { const m = mid(r.index, r.pinky); return { m, F: frame(sub(m, r.wrist), sub(r.index, r.pinky)) }; });
  // points: 33 joints in camera space. size: how big this person is against the model. girth: how thick each limb is (1 = the model's). -> rows of { m: 3 columns, t }, and whether each limb is seen
  return (P, see, size = 1, girth = null) => {
    const out = Array(LIMBS), seen = new Float32Array(LIMBS), rot = [], put = (k, M, a0, a) => { out[k] = { m: M, t: sub(a, mul(M, a0)) }; }, S = (R3, d, along, thick) => mm(R3, [0, 1, 2].map(c => [0, 1, 2].map(r => (r === c ? thick : 0) + (along - thick) * d[r] * d[c]))), vis = (...i) => Math.min(...i.map(x => see[x]));
    const sh = mid(P[11], P[12]), legsSeen = vis(23, 24) > SEE, dropped = { y: unit(add([0, 1, 0], [0, 0, 0])) }, hip = legsSeen ? mid(P[23], P[24]) : add(sh, dropped.y, -len(up0) * size), up = sub(sh, hip);
    // the trunk: its height from the joints; its width from the shoulders and hips, held near the person's size so a sideways turn cannot squash it
    const xs = sub(P[11], P[12]), xh = legsSeen ? sub(P[23], P[24]) : xs, Fc = frame(up, xs), Fp = frame(up, xh), ly = clamp(len(up) / len(up0), 0.45 * size, 1.6 * size), wide = (x, x0, F) => clamp(Math.abs(dot(x, F[0])) / x0, 0.82 * size, 1.25 * size);
    const trunk = (F, w) => mm(mm(F, [[w, 0, 0], [0, ly, 0], [0, 0, size]]), flip(F0)); const wc = wide(xs, 2 * j.shoulder[0], Fc), wp = wide(xh, 2 * j.hip[0], Fp); put(CH, trunk(Fc, wc), sh0, sh); put(PEL, trunk(Fp, legsSeen ? wp : size), hip0, hip); rot[CH] = mm(Fc, flip(F0)); rot[PEL] = mm(Fp, flip(F0)); seen[CH] = vis(11, 12); seen[PEL] = legsSeen ? vis(23, 24) : seen[CH] * step(-0.2, 0.2, see[23] + see[24] - 0.3);
    for (const { k, i } of SIDE) {
      const r = R[i], q = { shoulder: P[11 + i], elbow: P[13 + i], wrist: P[15 + i], pinky: P[17 + i], index: P[19 + i], hip: P[23 + i], knee: P[25 + i], ankle: P[27 + i], heel: P[29 + i], toe: P[31 + i] };
      const limb = (n, a, b, parent, hinge) => { const d0 = unit(sub(r[b], r[a])), d = sub(q[b], q[a]), base = rot[parent]; let Q = mm(swing(mul(base, d0), unit(d)), base); if (hinge) Q = hinge(Q, unit(d)); rot[n] = Q; const l = len(d) / len(sub(r[b], r[a])); put(n, S(Q, d0, clamp(l, 0.12 * size, 1.7 * size), size), r[a], q[a]); };
      // when an elbow or knee is bent, the way it bends says which way the limb is rolled
      const bent = (u, v, sign) => { const a = unit(u), b = unit(v), h = cross(a, b), s = len(h); if (s < 0.2) return null; const w = step(0.25, 0.75, s); return (Q, d) => { const now = mul(Q, [sign, 0, 0]), n = unit(add(now, d, -dot(now, d))), t = unit(add(h, d, -dot(h, d))), ang = Math.atan2(dot(cross(n, t), d), dot(n, t)); return mm(about(d, clamp(ang, -2.6, 2.6) * w), Q); }; };
      // shoulder girdle: from the breastbone, which rides on the chest, to the shoulder
      const n0 = r.neck, nq = add(out[CH].t, mul(out[CH].m, n0)); { const d0 = sub(r.shoulder, n0), d = sub(q.shoulder, nq), Q = mm(swing(unit(mul(rot[CH], d0)), unit(d)), rot[CH]); rot[k] = Q; put(k, S(Q, unit(d0), clamp(len(d) / len(d0), 0.6 * size, 1.45 * size), size), n0, nq); } seen[k] = Math.min(seen[CH], see[11 + i]);
      const elbow = bent(sub(q.elbow, q.shoulder), sub(q.wrist, q.elbow), -1); limb(k + 1, 'shoulder', 'elbow', CH, elbow); seen[k + 1] = vis(11 + i, 13 + i);
      limb(k + 2, 'elbow', 'wrist', k + 1); seen[k + 2] = vis(13 + i, 15 + i);
      { const m = mid(q.index, q.pinky), F = frame(sub(m, q.wrist), sub(q.index, q.pinky)), Q = mm(F, flip(hand0[i].F)); // the hand
        const d0 = unit(sub(r.wrist, r.elbow)), fore = rot[k + 2], d = mul(fore, d0), a = mul(fore, hand0[i].F[0]), pa = unit(add(a, d, -dot(a, d))), pb = unit(add(F[0], d, -dot(F[0], d))), tw = clamp(Math.atan2(dot(cross(pa, pb), d), dot(pa, pb)), -2.2, 2.2); // half of the wrist's turn is taken by the forearm, as the radius rolls over the ulna
        const l = clamp(len(sub(m, q.wrist)) / len(sub(hand0[i].m, r.wrist)), 0.7 * size, 1.3 * size); rot[k + 3] = Q; put(k + 3, S(Q, hand0[i].F[1], l, size), r.wrist, q.wrist); if (see[17 + i] > 0.4) { const half = mm(about(d, tw * 0.5), fore), len0 = len(sub(q.wrist, q.elbow)) / len(sub(r.wrist, r.elbow)); put(k + 2, S(half, d0, clamp(len0, 0.12 * size, 1.7 * size), size), r.elbow, q.elbow); } seen[k + 3] = vis(15 + i, 19 + i); }
      const knee = bent(sub(q.knee, q.hip), sub(q.ankle, q.knee), 1); limb(k + 4, 'hip', 'knee', PEL, knee); seen[k + 4] = vis(23 + i, 25 + i); limb(k + 5, 'knee', 'ankle', k + 4); seen[k + 5] = vis(25 + i, 27 + i);
      { const f0 = frame(sub(r.toe, r.ankle), sub(r.heel, r.ankle)), f1 = frame(sub(q.toe, q.ankle), sub(q.heel, q.ankle)), Q = mm(f1, flip(f0)); rot[k + 6] = Q; put(k + 6, S(Q, f0[1], clamp(len(sub(q.toe, q.ankle)) / len(sub(r.toe, r.ankle)), 0.7 * size, 1.3 * size), size), r.ankle, q.ankle); seen[k + 6] = vis(27 + i, 31 + i); }
    }
    out[HEAD] = out[CH]; seen[HEAD] = seen[CH]; // until the head itself is known
    const show = Float32Array.from(seen, v => step(SEE - 0.1, SEE + 0.15, v)); return { limbs: out, seen: show, rot, sh, hip, girth };
  };
}
// The same limb, thicker or thinner across (skin and muscle), with its length left alone.
export const thicker = (L, d0, g) => { const m = [0, 1, 2].map(c => [0, 1, 2].map(r => (r === c ? g : 0) + (1 - g) * d0[r] * d0[c])); return mm(L, m); };
export const axes = body => { const j = body.joints, s = (n, k) => [j[n][0] * k, j[n][1], j[n][2]], o = Array(LIMBS).fill([0, 1, 0]), at = Array(LIMBS).fill([0, 0, 0]); for (const { k, s: q } of SIDE) { const seg = (n, a, b) => { o[n] = unit(sub(s(b, q), s(a, q))); at[n] = s(a, q); }; seg(k, 'neck', 'shoulder'); seg(k + 1, 'shoulder', 'elbow'); seg(k + 2, 'elbow', 'wrist'); seg(k + 3, 'wrist', 'index'); seg(k + 4, 'hip', 'knee'); seg(k + 5, 'knee', 'ankle'); seg(k + 6, 'ankle', 'toe'); } return { dir: o, at }; };
export const thicken = (L, ax, g) => { const m = thicker(L.m, ax.dir, g); return { m, t: add(L.t, sub(mul(L.m, ax.at), mul(m, ax.at))) }; };
export const move = (limbs, p, w) => { let o = [0, 0, 0]; for (const [b, k] of w) o = add(o, add(limbs[b].t, mul(limbs[b].m, p)), k); return o; };
// The head from the body tracker, for when the face is too far away for the face tracker. Its depth for ears and nose is poor, so the turn is read from the picture:
// how far the nose sits from the middle of the ears, against how far apart the ears are.
export function headFromBody(P, see, { ear, nose }, size = 1) {
  if (Math.min(see[7], see[8]) < 0.3 && see[0] < 0.5) return null; const m = mid(P[7], P[8]), D = -m[2], at = q => [q[0] / -q[2] * D, q[1] / -q[2] * D], L = at(P[7]), R = at(P[8]), N = at(P[0]), dz = nose[2] - ear[2], dy = nose[1] - ear[1];
  let e = [(L[0] - R[0]) / 2, (L[1] - R[1]) / 2]; const front = e[0] >= 0 ? 1 : -1, wide = Math.hypot(...e), roll = clamp(Math.atan2(e[1] * front, e[0] * front) * step(0.25, 0.65, wide / (ear[0] * size)), -0.9, 0.9), c = Math.cos(roll), s = Math.sin(roll), o = [N[0] - (L[0] + R[0]) / 2, N[1] - (L[1] + R[1]) / 2], nx = o[0] * c + o[1] * s, ny = o[1] * c - o[0] * s;
  const yaw = Math.atan2(nx / dz, e[0] / ear[0]), pitch = clamp(Math.acos(clamp(ny / size / Math.hypot(dy, dz), -1, 1)) - Math.atan2(dz, dy), -0.7, 0.7), M = mm(swing([0, 0, -1], unit(m)), mm(about([0, 0, 1], roll), mm(about([0, 1, 0], yaw), about([1, 0, 0], pitch)))).map(q => q.map(v => v * size)); return { m: M, t: sub(m, mul(M, [0, ear[1], ear[2]])) };
}

// How thick a person is, from the tracker's cut-out of them (mask: 0..1 for each picture point). Walks out from the middle of each limb until it leaves the person.
// A place where an arm rests on the trunk, or the legs touch, never "leaves" in time and is left out. -> ratios against the model, for what could be measured
export function measureGirth(mask, mw, mh, P, see, f, w, h, body, size) {
  const at = (u, v) => { const x = Math.round((u / w + 0.5) * mw), y = Math.round((0.5 - v / h) * mh); return x < 0 || y < 0 || x >= mw || y >= mh ? -1 : mask[y * mw + x]; }, out = {}, put = (k, v) => { (out[k] ||= []).push(v); };
  const across = (k, C, d, want) => { const z = -C[2], u = C[0] / z * f, v = C[1] / z * f, pp = (a, b, t) => { const q = add(P[a], sub(P[b], P[a]), t); return [q[0] / -q[2] * f, q[1] / -q[2] * f]; }; if (k === 'chest' || k === 'waist' || k === 'hips') for (const i of [0, 1]) for (const [a, b] of [[11 + i, 13 + i], [13 + i, 15 + i], [15 + i, 19 + i]]) for (const t of [0.3, 0.55, 0.8, 1]) { const q = pp(a, b, t), l = Math.hypot(d[0], d[1]), al = ((q[0] - u) * d[0] + (q[1] - v) * d[1]) / l, sd = Math.abs((q[0] - u) * d[1] - (q[1] - v) * d[0]) / l; if (Math.abs(al) < 9 * size * f / z && sd < (want / 2 + 5) * size * f / z) return; } const n = unit([-d[1], d[0], 0]), max = want * size * f / z * 0.5 * 1.75; if (at(u, v) < 0.5) return; let W = 0; for (const s of [1, -1]) { let r = 0; for (; r < max; r++) { const m = at(u + n[0] * r * s, v + n[1] * r * s); if (m < 0) return; if (m < 0.5) break; } if (r >= max) return; W += r; } put(k, W * z / f / (want * size)); };
  for (const i of [0, 1]) for (const [k, a, b] of [['arm', 11, 13], ['fore', 13, 15], ['thigh', 23, 25], ['shin', 25, 27]]) { if (see[a + i] < 0.7 || see[b + i] < 0.7) continue; const A = P[a + i], d = sub(P[b + i], A); if (Math.abs(d[2]) > len(d) * 0.55) continue; const [t, want] = body.width[k]; across(k, add(A, d, t), d, want); }
  if (Math.min(see[11], see[12], see[23], see[24]) > 0.7) { const sh = mid(P[11], P[12]), hp = mid(P[23], P[24]), x = sub(P[11], P[12]), d = sub(sh, hp), y0 = (body.joints.shoulder[1]), y1 = body.joints.hip[1]; if (Math.abs(x[2]) < len(x) * 0.45) for (const k of ['chest', 'waist', 'hips']) { const [y, want] = body.width[k]; across(k, add(hp, d, (y - y1) / (y0 - y1)), d, want); } }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.reduce((a, b) => a + b) / v.length]));
}
// Many measurements -> one thickness for each limb. Clothes make people look a little thicker than they are, so only part of the difference counts, and never more than a third.
export function createGirth() { const got = {}; return { get count() { return Math.max(0, ...Object.values(got).map(v => v.length)); }, reset() { for (const k in got) delete got[k]; }, get facts() { return Object.fromEntries(Object.entries(got).filter(([, v]) => v.length > 3).map(([k, v]) => [k, [...v].sort((a, b) => a - b)[v.length >> 1]])); },
  add(m) { for (const k in m) { const v = got[k] ||= []; v.push(m[k]); if (v.length > 40) v.shift(); } }, limbs() { const q = this.facts, g = k => (q[k] ? clamp(1 + (q[k] - 1) * 0.8, 0.78, 1.33) : null), known = ['chest', 'waist', 'hips', 'thigh', 'arm'].map(g).filter(Boolean), any = known.length ? known.reduce((a, b) => a + b) / known.length : 1, v = k => g(k) ?? any, o = Array(LIMBS).fill(1), belly = (v('waist') + v('hips')) / 2; o[PEL] = belly; o[CH] = v('chest'); for (const { k } of SIDE) { o[k] = v('chest'); o[k + 1] = v('arm'); o[k + 2] = v('fore'); o[k + 3] = Math.sqrt(v('fore')); o[k + 4] = v('thigh'); o[k + 5] = v('shin'); } return o; } }; }
