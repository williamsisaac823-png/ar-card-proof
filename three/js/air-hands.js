// Hands in the air for Air slice: which hand is doing what. Pure logic: no page, no camera, no drawing.
//
// Every tracked hand gets its own copy of gestures.js, fed with that hand alone. So a pinch here is exactly the pinch that was
// measured on real footage there: when it closes, when it opens, how a grip survives a hiccup, how a turn is smoothed.
// This file adds what a pinch alone cannot tell: which hand is which when the tracker swaps them, and four more signs.
//
//   pinch on a button, the slider, a wall, the skull or the jaw   does what the page says is there (ctx.target)
//   two pinches at once in empty space                            draw the frame: a square on your own face, a slice through the skull (a close face leaves little empty space, so one of them may be at the jaw, as long as it has not pulled)
//   a hand open and flat, while the other holds the skull         is the knife
//   thumb and finger as an L, held for 0.4 seconds                asks for the glass box
//
// Order when two could apply: a pinch beats a flat hand, a flat hand beats an L. A hand that holds something does nothing else.
// The numbers for "flat" and "L" come from the recorded hands in tools/hands/traces.
import { createGestures } from './gestures.js';

export const RULES = {
  minHand: 30, double: 0.6,             // pixels; hand sizes (as in gestures.js)
  pull: 0.55,                           // hand sizes the pinch must travel before the skull comes off the head
  frameMs: 140, frameMin: 70,           // both pinches this long, and this big (pixels), or it was no frame
  flatIn: 0.90, flatOut: 0.82, reachIn: 1.12, reachOut: 0.98, bentIn: 0.5, bentOut: 0.68, flatInMs: 140, flatOutMs: 200, flatFrames: 3,
  ellMs: 400, ellRest: 300, ellCool: 1200, ellSpeed: 2.2, ellSlip: 120, // an L must be still, may flicker for ellSlip, and must be gone for ellRest before it counts again
  turnTau: 0.09, moveTau: 0.05, depthTau: 0.14,
  rest: 650,                            // a hand that was the knife a moment ago is closing, not pinching: this long it touches nothing
  forget: 600,
  curled: 0.9, fists: 2,                // a finger whose tip is clearly nearer to the wrist than its knuckle is curled (real fists: 0.55 to 0.88, real pinches: 0.92 and up); with two of the last three curled it is a fist, not a pinch, and takes no skull off the head
  pressMs: 90, pinchMs: 120,                         // and it must have been a pinch this long
  calmMs: 250, calmMove: 0.16, calmNear: 0.1, calmTurn: 0.96, offMs: 200, offMove: 0.2, exitMs: 350, // the knife hand is still when it moved less than this; a knife that ends while the hand is leaving goes back to where it was still
  keptMs: 650,                          // a cut that was kept is only replaced by a flat hand held still this long
};
const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]], PALM = [0, 5, 9, 13, 17], SPAN = [[0, 5], [0, 17], [5, 17], [0, 9]];
const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const good = p => p && Number.isFinite(p.x) && Number.isFinite(p.y);

// What one hand looks like in one picture. null = not usable.
export function read(h) {
  const s = h?.screen, w = h?.world; if (!Array.isArray(s) || s.length < 21 || !s.every(good)) return null;
  const size = Math.max(d2(s[0], s[9]), 1.35 * d2(s[5], s[17])); if (!(size > 1e-3)) return null;
  const o = { size, x: 0, y: 0, tx: (s[4].x + s[8].x) / 2, ty: (s[4].y + s[8].y) / 2, side: h.side || null, k: 0, n: null, straight: 0, reach: 0, bent: 1, ell: false, fist: false, screen: s };
  for (const i of PALM) { o.x += s[i].x / 5; o.y += s[i].y / 5; }
  if (!Array.isArray(w) || w.length < 21 || !w.every(p => good(p) && Number.isFinite(p.z))) return o;
  let px = 0, wd = 0; for (const [i, j] of SPAN) { px += d2(s[i], s[j]); wd += d2(w[i], w[j]); } if (wd > 1e-4) o.k = px / wd; // pixels for a metre at the hand: says how near it is
  const f = FINGERS.map(([a, b, c, d]) => ({ straight: d3(w[a], w[d]) / Math.max(1e-6, d3(w[a], w[b]) + d3(w[b], w[c]) + d3(w[c], w[d])), reach: d3(w[0], w[d]) / Math.max(1e-6, d3(w[0], w[b])) }));
  o.straight = Math.min(...f.map(v => v.straight)); o.reach = Math.min(...f.map(v => v.reach));
  o.fist = f.slice(1).filter(v => v.reach < RULES.curled).length >= RULES.fists;
  // the palm's own direction, in the viewer's space: x right, y up, z toward the viewer
  const P = i => [w[i].x, -w[i].y, -w[i].z], sub = (a, b) => a.map((v, i) => v - b[i]), a = sub(P(5), P(17)), m = [0, 1, 2].map(i => (P(9)[i] + P(13)[i]) / 2), b = sub(m, P(0)), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; if (Math.hypot(...n) > 1e-7) o.n = unit(n);
  o.bent = o.n ? Math.max(...[[9, 12], [13, 16]].map(([p, q]) => { const v = unit(sub(P(q), P(p))); return Math.abs(v[0] * o.n[0] + v[1] * o.n[1] + v[2] * o.n[2]); })) : 1; // how far the fingers lean out of the palm: 0 = one flat board
  const t = unit(sub(P(4), P(2))), i = unit(sub(P(8), P(5))), angle = Math.acos(Math.max(-1, Math.min(1, t[0] * i[0] + t[1] * i[1] + t[2] * i[2]))) * 57.3, wide = d3(w[4], w[5]) / Math.max(1e-6, d3(w[0], w[9]));
  o.ell = f[0].straight > 0.9 && f[0].reach > 1.1 && f.slice(1).every(v => v.reach < 1) && angle > 52 && angle < 125 && wide > 0.68;
  return o;
}
export const isFlat = (r, on) => !!r.n && (on ? r.straight > RULES.flatOut && r.reach > RULES.reachOut && r.bent < RULES.bentOut : r.straight > RULES.flatIn && r.reach > RULES.reachIn && r.bent < RULES.bentIn);

// ctx, given by the page with every call:
//   target(x, y) -> null | { kind: 'button'|'slider'|'wall'|'skull'|'jaw', id }    what a pinch at that place would touch
//   off: the skull is off the head    box: the glass box is open    knife: the Knife button is on, so a flat hand cuts without the other one holding    kept: there is a cut already that should stay
export function createAirHands(options = {}) {
  const R = { ...RULES, ...options }; let tracks = [], nextId = 1, last = null, frame = null, ell = { since: 0, seen: 0, gone: 0, armed: true, fired: -1e9, by: 0 }, knife = null, ctx = {};
  const taken = kind => tracks.some(t => t.role === kind);
  // One skull, one slider, one wall at a time; a second hand reaching for the same thing touches nothing.
  const ask = (x, y, t) => { if (last - t.blade < R.rest) return null; const g = ctx.target?.(x, y) || null; if (!g) return null; if ((g.kind === 'jaw' || g.kind === 'skull') && (taken('jaw') || taken('skull'))) return null; return g.kind !== 'button' && taken(g.kind) ? null : g; };
  const born = m => { const t = { id: nextId++, g: createGestures(), m, vx: 0, vy: 0, gone: 0, role: null, target: null, pulled: false, flat: false, flatOn: 0, flatFrames: 0, flatOff: 0, n: null, x: m.x, y: m.y, lk: null, speed: 0, blade: -1e9, path: [], fists: 0, present: true, out: null };
    t.hit = (x, y) => { const g = ask(x, y, t); t.found = g; return g ? (g.kind === 'button' ? 'button' : 'model') : null; }; return t; };

  // Which seen hand is which known one: nearest to where it was heading, alike in size, and the same side of the body if the tracker says so.
  function assign(seen, dt) {
    const free = new Set(seen), kept = [], pairs = [], double = m => kept.some(o => d2(m, o) < R.double * Math.max(o.size, m.size));
    for (const t of tracks) for (const m of seen) { const to = { x: t.m.x + t.vx * dt, y: t.m.y + t.vy * dt }, d = d2(m, to) / t.m.size; if (d < 2.5 + 6 * Math.min(dt + t.gone / 1000, 0.5)) pairs.push({ t, m, cost: d + 2 * Math.abs(Math.log(m.size / t.m.size)) + (m.side && t.m.side && m.side !== t.m.side ? 0.8 : 0) }); }
    const used = new Set(); for (const p of pairs.sort((a, b) => a.cost - b.cost)) { if (used.has(p.t) || !free.has(p.m)) continue; free.delete(p.m); if (double(p.m)) continue; used.add(p.t); kept.push(p.m); const t = p.t, back = t.gone > 0, s = Math.max(dt, 1e-3); t.vx = back ? 0 : t.vx + ((p.m.x - t.m.x) / s - t.vx) * 0.5; t.vy = back ? 0 : t.vy + ((p.m.y - t.m.y) / s - t.vy) * 0.5; t.speed = Math.hypot(t.vx, t.vy) / p.m.size; t.m = p.m; t.gone = 0; t.present = true; t.fresh = back; }
    for (const t of tracks) if (!used.has(t)) { t.present = false; t.gone += dt * 1000; t.vx = t.vy = 0; }
    for (const m of [...free].sort((a, b) => b.size - a.size)) if (m.size >= R.minHand && !double(m) && kept.length < 2) { const t = born(m); t.fresh = true; tracks.push(t); kept.push(m); }
  }

  // Has this hand been in one place, at one distance and pointing one way for the last quarter of a second?
  function still(t, now) { const p = t.path, z = p.at(-1); return p.length > 2 && z.t === now && z.t - p[0].t >= R.calmMs * 0.9 && p.every(e => Math.hypot(e.x - z.x, e.y - z.y) < R.calmMove * t.m.size && Math.abs(e.lk - z.lk) < R.calmNear && (!e.n || !z.n || Math.abs(e.n[0] * z.n[0] + e.n[1] * z.n[1] + e.n[2] * z.n[2]) > R.calmTurn)); }

  function update(hands, now, given = {}) {
    ctx = given; const out = { hands: [], press: [], holds: {}, started: [], ended: [], off: false, frame: null, frameDone: null, frameLost: false, ell: false, ellGrow: 0, knife: null, knifeStart: false, knifeEnd: false, knifeBack: null };
    if (!Number.isFinite(now)) return out; const gap = last === null ? 0 : now - last, dt = Math.min(0.25, Math.max(0.001, gap / 1000)); last = now;
    const seen = [], src = new Map(); for (const h of Array.isArray(hands) ? hands : []) { const m = read(h); if (m) { seen.push(m); src.set(m, h); } } assign(seen, dt);

    for (const t of tracks) {
      t.found = null; const o = t.out = t.g.update(t.present ? [src.get(t.m)] : [], now, t.hit), c = o.cursors[0];
      if (o.press) { t.role = 'button'; t.press = { id: t.found?.id, x: o.press.x, y: o.press.y, t: now }; }
      if (t.press && c?.state !== 'pressed') t.press = null; // a fist on its way down presses nothing: a press waits until the hand is seen to be a pinch
      if (t.press && t.present && t.fists < 0.5 && now - t.press.t >= R.pressMs) { out.press.push({ id: t.press.id, x: t.press.x, y: t.press.y }); t.press = null; }
      if (t.present) t.fists += ((t.m.fist ? 1 : 0) - t.fists) * (1 - Math.exp(-dt / 0.12));
      if (o.start) { t.role = t.found?.kind || null; t.target = t.found; t.pulled = false; t.from = null; t.shut = null; if (t.role) out.started.push({ kind: t.role, id: t.target.id, hand: t.id }); }
      if (o.mode === 'hold' && t.role) { const h = out.holds[t.role] = { hand: t.id, id: t.target.id, delta: o.delta, x: t.m.tx, y: t.m.ty, present: t.present, k: t.lk === null ? 0 : Math.exp(t.lk) };
        if (t.fists >= 0.5) t.from = null; else t.from ||= { dx: h.delta.dx, dy: h.delta.dy, t: now }; // a pull counts from where the hand became a pinch (while the fingers close, a real pinch looks like a fist for a moment)
        if (t.role === 'jaw' && !t.pulled && t.from && now - t.from.t >= R.pinchMs && Math.hypot(h.delta.dx - t.from.dx, h.delta.dy - t.from.dy) > R.pull * t.m.size) { t.pulled = true; t.pulledAt = now; out.off = true; } h.pulled = t.pulled; if (t.present && c?.pinch > 0.95) t.shut = { dx: o.delta.dx, dy: o.delta.dy }; }
      if (o.end) { if (t.role) out.ended.push({ kind: t.role, id: t.target.id, hand: t.id, delta: { ...o.delta, rotation: o.delta.rotation.clone() }, pulled: t.pulled, lost: !t.present, held: t.pulled ? now - t.pulledAt : 0, shut: t.present ? t.shut : null }); t.role = null; t.target = null; }
      const pinching = !!c && c.state === 'pinching'; if (!t.role || t.role === 'button' || t.role === 'air') { t.role = pinching || (t.role === 'air' && c?.state === 'holding') ? 'air' : c?.state === 'pressed' ? 'button' : t.present ? null : t.role; }
      if (pinching) t.airOn ??= now; else if (c?.state === 'holding' && t.role !== 'button') t.airOn ??= now; else if (t.present || t.gone > 300) t.airOn = null;
      // the palm: place, nearness and direction, calmer than the tracker gives them, by real time and not by picture
      if (t.present) { const a = tau => t.fresh ? 1 : 1 - Math.exp(-dt / tau); t.x += (t.m.x - t.x) * a(R.moveTau); t.y += (t.m.y - t.y) * a(R.moveTau); if (t.m.k > 0) { const l = Math.log(t.m.k); t.lk = t.lk === null ? l : t.lk + (l - t.lk) * a(R.depthTau); }
        if (t.m.n) { if (!t.n || t.fresh) t.n = [...t.m.n]; else { const s = t.n[0] * t.m.n[0] + t.n[1] * t.m.n[1] + t.n[2] * t.m.n[2] < -0.35 ? -1 : 1; t.n = unit(t.n.map((v, i) => v + (s * t.m.n[i] - v) * a(R.turnTau))); } } } // a palm that suddenly points the other way is the tracker mixing up front and back: a plane has no front
      if (t.fresh) t.path = []; if (t.present) { t.path.push({ t: now, x: t.x, y: t.y, lk: t.lk ?? 0, n: t.n }); while (t.path.length > 2 && now - t.path[1].t > R.calmMs) t.path.shift(); }
      // flat: in after three pictures and 0.14 s, out after 0.2 s
      const busy = !!t.role, is = t.present && !busy && c?.state !== 'pinching' && isFlat(t.m, t.flat); t.flatNow = is;
      if (is) { t.flatOff = 0; t.flatFrames++; t.flatOn += t.flatFrames > 1 ? gap : 0; if (t.flatOn >= R.flatInMs && t.flatFrames >= R.flatFrames) t.flat = true; if (t.flatOn > 1e5) t.flatOn = 1e5; } else { t.flatOff += gap; if (!t.flat || busy || t.flatOff >= R.flatOutMs) { t.flat = false; t.flatOn = 0; t.flatFrames = 0; } }
    }
    for (const t of tracks) if (!t.present && t.gone > R.forget && t.out.mode !== 'hold') t.dead = true; tracks = tracks.filter(t => !t.dead);

    // The knife: the flat hand that is not holding anything. It keeps its last good plane while the hand is closing.
    const holder = tracks.find(t => (t.role === 'skull' || (t.role === 'jaw' && t.pulled))), can = ctx.off && !ctx.box && (holder || ctx.knife), was = knife && tracks.find(t => t.id === knife.hand);
    const blade = can ? (was?.flat ? was : tracks.find(t => t !== holder && t.flat && t.present && (knife || !ctx.kept || (t.flatOn >= R.keptMs && still(t, now))))) : null;
    if (blade) { if (!knife || knife.hand !== blade.id) { knife = { hand: blade.id }; out.knifeStart = true; } if (blade.flatNow && blade.n) Object.assign(knife, { n: [...blade.n], x: blade.x, y: blade.y, size: blade.m.size, k: Math.exp(blade.lk ?? 0), near: holder && holder.lk !== null ? blade.lk - holder.lk : null }); if (blade.flatNow && still(blade, now)) knife.calm = blade.path[0].t; knife.seen = blade.present ? now : knife.seen; out.knife = knife; blade.blade = now; }
    else if (knife) { const p = was?.path, z = p?.at(-1), a = p?.filter(e => z.t - e.t <= R.offMs)[0]; // the hand closed where it was: the cut stays as it is. It left, or was on its way: back to the last moment it was still.
      if (!was?.present || (a && Math.hypot(z.x - a.x, z.y - a.y) > R.offMove * was.m.size)) out.knifeBack = knife.calm ?? knife.seen - R.exitMs; knife = null; out.knifeEnd = true; }

    // The frame: two hands pinching nothing, both for a moment. Only on the head.
    const loose = t => t.role === 'air' || (t.role === 'jaw' && !t.pulled), pair = tracks.some(t => t.role === 'air') ? tracks.filter(loose) : [], open = !ctx.off && pair.length === 2;
    if (open && pair.every(t => now - t.airOn >= R.frameMs)) { for (const t of pair) t.role = 'air'; const [a, b] = pair.map(t => ({ x: t.m.tx, y: t.m.ty })); frame ||= { log: [] }; frame.a = a; frame.b = b; frame.log.push({ t: now, a, b }); while (frame.log.length > 1 && now - frame.log[1].t > 200) frame.log.shift(); out.frame = { a, b }; }
    else if (frame) { const p = frame.log.filter(e => now - e.t >= 80).at(-1) || frame.log[0]; frame = null; if (!ctx.off && Math.abs(p.a.x - p.b.x) >= R.frameMin && Math.abs(p.a.y - p.b.y) >= R.frameMin) out.frameDone = { a: p.a, b: p.b }; else out.frameLost = { a: p.a, b: p.b }; } // too flat for the skull; the square on a face may still take it

    // The L: a free hand, still, for 0.4 s. Then it must go away before it counts again.
    const L = ctx.off && tracks.find(t => t.present && !t.role && !t.flat && t.m.ell && t.speed < R.ellSpeed);
    if (L && (!ell.by || ell.by === L.id)) { if (!ell.by) { ell.by = L.id; ell.since = now; } ell.seen = now; if (ell.armed && now - ell.fired > R.ellCool) { out.ellGrow = Math.min(1, (now - ell.since) / R.ellMs); out.ellAt = { x: L.m.screen[2].x, y: L.m.screen[2].y }; if (now - ell.since >= R.ellMs) { out.ell = true; ell.fired = now; ell.armed = false; L.blade = now - R.rest + 300; } } }
    else { if (ell.by && now - ell.seen > R.ellSlip) ell.by = 0; if (!ell.armed && now - ell.seen > R.ellRest) ell.armed = true; }

    out.hands = tracks.filter(t => t.present).map(t => ({ id: t.id, x: t.m.tx, y: t.m.ty, px: t.x, py: t.y, size: t.m.size, screen: t.m.screen, role: knife?.hand === t.id ? 'knife' : t.role, pinch: t.out.cursors[0]?.pinch ?? 0 }));
    return out;
  }
  return { update, reset() { tracks = []; last = null; frame = null; knife = null; ell = { since: 0, seen: 0, gone: 0, armed: true, fired: -1e9, by: 0 }; }, get tracks() { return tracks; } };
}
