// Hand control: turns the tracked hands into grab, move, turn and resize. Pure logic: no DOM, no camera.
//
// How it decides, and why (measured on real footage, tools/hands):
// - A pinch is judged in the flat picture: the gap between thumb tip and index tip against the size of the hand.
//   The tracker's 3D guess keeps touching fingertips 4 cm apart, which is why the build before this one missed real pinches.
// - The model follows the palm, not the fingertips, so opening the fingers does not jerk it.
// - While the fingers close, the tracker's idea of the hand's size and tilt shifts by 10 to 20%. Resizing and turning
//   therefore start from where the hand is a quarter of a second into the pinch, not from its first picture.
// - The tracker invents small "ghost" hands at the edge of the picture and doubles of a real hand. A hand has to be
//   seen for a few pictures, be big enough, and not sit on top of another hand before it may grab.
// - The model stays in the hand: after a hiccup in the camera it goes to where the hand now is. Nothing here depends on
//   a fast camera, so a slow phone is slower, not stuck.
import * as THREE from 'three';
import { fresh, step } from './latch.js';

export const TUNING = {
  close: 0.30, closeNow: 0.22, open: 0.45, openFast: 0.60, openNow: 0.90, closeFrames: 2, openFrames: 2, // gap / hand size
  fastSpeed: 3,          // hand sizes per second: above this the wider openFast gap is needed to let go
  lossMs: 300,           // a hand the tracker loses keeps its grip this long
  seenFrames: 3,         // pictures a new hand must be in view before it may grab
  doubtScore: 0.7, doubtFrames: 8, // a hand the tracker is unsure about has to stay longer first
  minHand: 30,           // pixels: smaller "hands" are ghosts
  doubleReach: 0.6,      // hand sizes: a second hand this close to a known one is the tracker seeing double (footage: doubles sit within 0.5)
  moveCutoff: 1.6, moveBeta: 0.012, // steadiness of the move: lower cutoff = steadier at rest, higher beta = quicker when moving
  turnZone: 0.12, turnGain: 1.6, turnTau: 0.085,   // radians ignored, how much a wrist turn is amplified, smoothing seconds
  depthZone: 0.07, depthGain: 1.5, depthTau: 0.11, // closer = bigger
  swingZone: 0.06, swingGain: 2.2,                 // two hands: one nearer than the other swings the model round
  settleMs: 250,         // closing the fingers changes how big and how turned the hand looks: size and turn start counting after this
  rewindMs: 80,          // on letting go, use where the hand was just before the fingers opened
  exitMs: 350,           // a hand that vanished while pinching was leaving: use where it was this long before it was last seen
};

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ok = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);
const zone = (x, z) => Math.abs(x) <= z ? 0 : x - Math.sign(x) * z;
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);

// One Euro filter: heavy smoothing while still, light while moving.
function euro(minCutoff, beta) {
  let x = null, v = 0;
  const a = (fc, dt) => { const r = 2 * Math.PI * fc * dt; return r / (r + 1); };
  return {
    reset() { x = null; v = 0; },
    at(raw, dt) { if (x === null || !(dt > 0)) { x = raw; v = 0; return x; } v += a(1, dt) * ((raw - x) / dt - v); x += a(minCutoff + beta * Math.abs(v), dt) * (raw - x); return x; },
  };
}

const PALM = [0, 5, 9, 13, 17], SPAN = [[0, 5], [0, 17], [5, 17], [0, 9]];
const A = V(), B = V(), C = V(), M = new THREE.Matrix4(), T = Q();

// Everything measured from one hand in one picture. Returns null for a hand that cannot be used.
function measure(h, m) {
  const s = h?.screen, w = h?.world;
  if (!Array.isArray(s) || s.length < 21 || !PALM.every(i => ok(s[i])) || !ok(s[4]) || !ok(s[8])) return null;
  const unit = Math.max(d2(s[0], s[9]), 1.35 * d2(s[5], s[17]));
  if (!(unit > 1e-3)) return null;
  m.unit = unit; m.ratio = d2(s[4], s[8]) / unit; m.score = Number.isFinite(h.score) ? h.score : 1; m.clipped = !!h.clipped;
  m.x = 0; m.y = 0; for (const i of PALM) { m.x += s[i].x / 5; m.y += s[i].y / 5; }
  m.tx = (s[4].x + s[8].x) / 2; m.ty = (s[4].y + s[8].y) / 2;
  m.k = 0; m.hasQ = false;
  if (Array.isArray(w) && w.length >= 21 && PALM.every(i => w[i] && Number.isFinite(w[i].x + w[i].y + w[i].z))) {
    // how close the hand is: its size in the picture against its real size, so turning the hand does not read as distance
    let px = 0, wd = 0; for (const [i, j] of SPAN) { px += d2(s[i], s[j]); wd += Math.hypot(w[i].x - w[j].x, w[i].y - w[j].y); }
    if (wd > 1e-4) m.k = px / wd;
    // which way the palm faces, in the viewer's space (x right, y up, z toward the viewer)
    const P = (i, o) => o.set(w[i].x, -w[i].y, -w[i].z);
    const x = P(5, A).sub(P(17, C)), up = P(9, B).sub(P(0, C));
    if (x.lengthSq() > 1e-8 && up.lengthSq() > 1e-8) { x.normalize(); up.normalize(); C.crossVectors(x, up); if (C.lengthSq() > 1e-6) { C.normalize(); B.crossVectors(C, x); m.q.setFromRotationMatrix(M.makeBasis(x, B, C)); m.hasQ = true; } }
  }
  return m;
}
const blank = () => ({ unit: 0, ratio: 9, score: 1, clipped: false, x: 0, y: 0, tx: 0, ty: 0, k: 0, hasQ: false, q: Q() });

export function createGestures(options = {}) {
  const cfg = { ...TUNING, ...options };
  const rule = { close: Math.round(cfg.close * 1000), closeNow: Math.round(cfg.closeNow * 1000), open: Math.round(cfg.open * 1000), openFast: Math.round(cfg.openFast * 1000), openNow: Math.round(cfg.openNow * 1000), closeFrames: cfg.closeFrames, openFrames: cfg.openFrames, graceMs: cfg.lossMs };
  const out = { mode: 'none', cursors: [], press: null, start: false, end: false, delta: { dx: 0, dy: 0, scale: 1, rotation: Q() } };
  const pool = [blank(), blank(), blank(), blank()];
  let tracks = [], nextId = 1, last = null, hold = null;

  const born = m => ({ id: nextId++, seen: 0, present: false, gone: 0, latch: fresh(), role: null, fx: euro(cfg.moveCutoff, cfg.moveBeta), fy: euro(cfg.moveCutoff, cfg.moveBeta),
    x: m.x, y: m.y, rx: m.x, ry: m.y, unit: m.unit, ratio: m.ratio, tx: m.tx, ty: m.ty, lk: null, q: Q(), hasQ: false, speed: 0, hist: [] });

  function feed(t, m, dt, now) {
    const back = !t.present; // lost and found again: start the smoothing afresh
    t.present = true; t.gone = 0; t.seen = back && t.seen ? 1 : t.seen + 1;
    if (back) { t.fx.reset(); t.fy.reset(); t.lk = null; t.speed = 0; t.hist.length = 0; }
    else t.speed += (d2(m, { x: t.rx, y: t.ry }) / Math.max(dt, 1e-3) / m.unit - t.speed) * 0.5;
    t.rx = m.x; t.ry = m.y; t.x = t.fx.at(m.x, dt); t.y = t.fy.at(m.y, dt);
    t.unit = m.unit; t.ratio = m.ratio; t.tx = m.tx; t.ty = m.ty; t.score = m.score; t.clipped = m.clipped;
    if (m.k > 0) { const lk = Math.log(m.k); t.lk = t.lk === null ? lk : t.lk + (lk - t.lk) * (1 - Math.exp(-dt / cfg.depthTau)); }
    t.hasQ = m.hasQ; if (m.hasQ) t.q.copy(m.q);
    t.hist.push({ t: now, x: m.tx, y: m.ty }); while (t.hist.length > 1 && now - t.hist[0].t > 300) t.hist.shift();
  }

  // Which seen hand is which known hand: nearest in place and in size. A seen hand lying on top of one already taken
  // this picture is the tracker reporting one hand twice: it is dropped, whoever would have claimed it.
  function assign(seen, dt, now) {
    const free = new Set(seen), used = new Set(), kept = [];
    const double = m => kept.some(o => d2(m, o) < cfg.doubleReach * Math.max(o.unit, m.unit));
    const pairs = [];
    for (const t of tracks) for (const m of seen) { const d = d2(m, { x: t.rx, y: t.ry }) / t.unit, reach = 2.5 + 6 * Math.min(dt + t.gone / 1000, 0.5); if (d < reach) pairs.push({ t, m, cost: d + 2 * Math.abs(Math.log(m.unit / t.unit)) }); }
    pairs.sort((a, b) => a.cost - b.cost);
    for (const p of pairs) { if (used.has(p.t) || !free.has(p.m)) continue; free.delete(p.m); if (double(p.m)) continue; used.add(p.t); kept.push(p.m); feed(p.t, p.m, dt, now); }
    for (const t of tracks) if (!used.has(t)) { if (t.present) t.speed = 0; t.present = false; t.gone += dt * 1000; }
    for (const m of [...free].sort((a, b) => b.unit - a.unit)) { // the bigger of a pair of doubles is the real hand
      if (m.unit < cfg.minHand || double(m) || kept.length >= 2) continue;
      const t = born(m); tracks.push(t); kept.push(m); feed(t, m, dt, now);
    }
    tracks = tracks.filter(t => t.present || t.latch.held || t.gone < 600);
  }

  function rebase() { hold.base = { dx: hold.cur.dx, dy: hold.cur.dy, scale: hold.cur.scale, rot: hold.cur.rot.clone() }; hold.seg = null; }
  function segment(active, now) {
    const [a, b] = active, early = active.some(t => now - t.since < cfg.settleMs), settle = early ? now + cfg.settleMs : now, n = early ? 0 : 2;
    if (active.length === 1) return { kind: 'one', settle, n, rel: Q(), x: a.x, y: a.y, lk: a.lk, qi: a.hasQ ? a.q.clone().invert() : null, s: 1, rot: Q() };
    const [L, R] = a.x <= b.x ? [a, b] : [b, a];
    return { kind: 'two', settle, n, L, R, d: Math.max(1, d2(L, R)), mx: (L.x + R.x) / 2, my: (L.y + R.y) / 2, dep: L.lk !== null && R.lk !== null ? R.lk - L.lk : null, turns: 0, lastAng: Math.atan2(R.y - L.y, R.x - L.x), rot: Q() };
  }
  function move(active, dt, now) {
    const g = hold.seg, f = 1 - Math.exp(-dt / cfg.turnTau), b = hold.base, c = hold.cur, settling = now < g.settle || g.n < 2; let dx, dy, s; g.n++;
    if (g.kind === 'one') {
      const t = active[0]; dx = t.x - g.x; dy = t.y - g.y;
      if (settling) { g.lk = t.lk; if (t.hasQ) { g.qi = (g.qi || Q()).copy(t.q).invert(); g.rel.identity(); } }
      g.s = g.lk !== null && t.lk !== null ? Math.exp(cfg.depthGain * zone(t.lk - g.lk, cfg.depthZone)) : g.s; s = g.s;
      if (g.qi && t.hasQ) {
        T.copy(t.q).multiply(g.qi); if (T.dot(g.rel) < 0) T.set(-T.x, -T.y, -T.z, -T.w); g.rel.copy(T); // the same way round as a picture ago, so half a turn is not a cliff
        const sn = Math.max(1e-6, Math.hypot(T.x, T.y, T.z)), ang = 2 * Math.atan2(sn, T.w);
        if (ang > cfg.turnZone) T.setFromAxisAngle(A.set(T.x / sn, T.y / sn, T.z / sn), (ang - cfg.turnZone) * cfg.turnGain); else T.identity();
        g.rot.slerp(T, f);
      }
    } else {
      const { L, R } = g, ang = Math.atan2(R.y - L.y, R.x - L.x); let da = ang - g.lastAng; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      g.turns += da; g.lastAng = ang; dx = (L.x + R.x) / 2 - g.mx; dy = (L.y + R.y) / 2 - g.my; s = Math.max(1, d2(L, R)) / g.d;
      if (settling && L.lk !== null && R.lk !== null) g.dep = R.lk - L.lk;
      const swing = g.dep !== null && L.lk !== null && R.lk !== null ? -cfg.swingGain * zone(R.lk - L.lk - g.dep, cfg.swingZone) : 0;
      T.setFromAxisAngle(Z, -g.turns).multiply(Q().setFromAxisAngle(Y, swing)); g.rot.slerp(T, f);
    }
    c.dx = b.dx + dx; c.dy = b.dy + dy; c.scale = b.scale * s; c.rot.copy(g.rot).multiply(b.rot);
  }

  function update(hands, now, hit) {
    out.press = null; out.start = false; out.end = false;
    if (!Number.isFinite(now)) return out;
    const gap = last === null ? 0 : now - last, dt = clamp(gap / 1000, 0.001, 0.25); last = now;
    const seen = []; if (Array.isArray(hands)) for (const h of hands) { const m = measure(h, pool[seen.length]); if (m) seen.push(m); if (seen.length === pool.length) break; }
    assign(seen, dt, now);

    let opened = false; // did a hand that was holding the model open its fingers in this picture?
    for (const t of tracks) {
      const was = t.latch.held, ready = t.seen >= cfg.seenFrames && !t.clipped && t.unit >= cfg.minHand && (t.score >= cfg.doubtScore || t.seen >= cfg.doubtFrames);
      const seenRatio = Math.round(clamp(t.ratio, 0, 4) * 1000);
      // fingertips out of the picture are a guess: no new grab from them, and a grip is neither tightened nor dropped by them
      const ratio = !t.present ? 4000 : was ? (t.clipped ? rule.close : seenRatio) : ready ? seenRatio : 4000;
      t.latch = step(t.latch, t.present ? 1 : 0, ratio, t.speed > cfg.fastSpeed ? 1 : 0, Math.round(clamp(gap, 0, 1000)), rule);
      if (t.latch.held && !was) { // a pinch began: on a button, on the model, or in the air?
        const old = t.hist.find(p => now - p.t <= 160 && now - p.t >= cfg.rewindMs) || null; let at = { x: t.tx, y: t.ty }, on = hit ? hit(at.x, at.y) : null;
        if (!on && old && hit) { on = hit(old.x, old.y); if (on) at = old; } // where the hand was just before the fingers started closing
        if (on === 'button') { t.role = 'press'; out.press = { x: at.x, y: at.y }; } else t.role = on === 'model' ? 'hold' : 'air';
        t.since = now;
      }
      if (!t.latch.held) { if (t.role === 'hold' && t.present) opened = true; t.role = null; }
    }
    if (tracks.some(t => t.role === 'hold')) for (const t of tracks) if (t.role === 'air') t.role = 'hold'; // a second hand may join anywhere

    const holders = tracks.filter(t => t.role === 'hold'), active = holders.filter(t => t.present).sort((a, b) => a.id - b.id);
    if (holders.length && !hold) { hold = { base: null, seg: null, cur: { dx: 0, dy: 0, scale: 1, rot: Q() }, log: [], since: now, seenAt: now }; rebase(); out.start = true; }
    if (hold && !holders.length) {
      // Let go. Fingers opened: use where things were just before they opened. The hand vanished still pinching:
      // it was on its way out of the picture, so use where things were before it set off.
      const at = opened ? now - cfg.rewindMs : hold.seenAt - cfg.exitMs, past = hold.log.filter(e => e.t <= at).at(-1);
      if (past) { out.delta.dx = past.dx; out.delta.dy = past.dy; out.delta.scale = past.scale; out.delta.rotation.copy(past.rot); }
      else if (!opened || now - hold.since <= 2 * cfg.rewindMs) { out.delta.dx = 0; out.delta.dy = 0; out.delta.scale = 1; out.delta.rotation.identity(); }
      hold = null; out.end = true;
    }
    if (hold) {
      if (active.length) {
        const ids = active.map(t => t.id).join();
        if (!hold.seg || hold.ids !== ids) { rebase(); hold.ids = ids; hold.seg = segment(active, now); }
        move(active, dt, now); hold.seenAt = now;
      } // no holding hand in this picture: nothing moves, and the starting point is kept so the model catches up when the hand is found again
      const c = hold.cur; out.delta.dx = c.dx; out.delta.dy = c.dy; out.delta.scale = c.scale; out.delta.rotation.copy(c.rot);
      if (active.length) hold.log.push({ t: now, dx: c.dx, dy: c.dy, scale: c.scale, rot: c.rot.clone() }); while (hold.log.length > 1 && now - hold.log[1].t > cfg.lossMs + cfg.exitMs + 200) hold.log.shift();
    } else if (!out.end) { out.delta.dx = 0; out.delta.dy = 0; out.delta.scale = 1; out.delta.rotation.identity(); }

    const shown = tracks.filter(t => t.present).sort((a, b) => a.id - b.id); out.cursors.length = shown.length;
    shown.forEach((t, i) => { const c = out.cursors[i] ||= {}; c.x = t.tx; c.y = t.ty; c.pinch = clamp(1 - (t.ratio - cfg.closeNow) / (cfg.open - cfg.closeNow), 0, 1); c.state = t.role === 'hold' ? 'holding' : t.role === 'press' ? 'pressed' : t.latch.held ? 'pinching' : 'open'; });
    out.mode = hold ? (active.length > 1 ? 'two' : 'hold') : shown.length ? 'ready' : 'none';
    return out;
  }
  function reset() { tracks = []; hold = null; last = null; out.mode = 'none'; out.cursors.length = 0; out.press = null; out.start = out.end = false; out.delta.dx = out.delta.dy = 0; out.delta.scale = 1; out.delta.rotation.identity(); }
  return { update, reset };
}
