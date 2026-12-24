// Name tags for Air slice: which parts get one, and where the words go. Sums only.
export const MOST = 5;
const WEIGHT = { brain: 1, bone: 0.75, eye: 1.5, gland: 1.2, nerve: 1.2, organ: 1, cartilage: 0.8, vessel: 0.8, muscle: 0.55, air: 0.7, fluid: 0.7 }; // skin and fat get none: they are everywhere and say nothing
export const worth = g => WEIGHT[g] || 0;

// grid: label numbers of a small flat picture, w by h (0 = nothing there). -> for every label its biggest patch: { i, area, x, y, alt }, with x, y well inside it; alt = the same for its twin on the other side, if that is nearly as big
export function patches(grid, w, h) {
  const seen = new Uint8Array(w * h), best = new Map(), stack = [];
  for (let s = 0; s < w * h; s++) { const L = grid[s]; if (!L || seen[s]) continue; const cells = []; stack.push(s); seen[s] = 1; while (stack.length) { const c = stack.pop(), x = c % w; cells.push(c); for (const n of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < w * h && !seen[n] && grid[n] === L) { seen[n] = 1; stack.push(n); } }
    const b = best.get(L) || []; b.push(cells); best.set(L, b); }
  const spot = cells => { const own = new Set(cells); let cx = 0, cy = 0; for (const c of cells) { cx += c % w; cy += Math.floor(c / w); } cx /= cells.length; cy /= cells.length; let pick = cells[0], top = -1e9; // deep inside first, then near the middle: the middle of a ring is not in the ring
    for (const c of cells) { const x = c % w; let n = 0; for (const o of [c - 1, c + 1, c - w, c + w, c - w - 1, c - w + 1, c + w - 1, c + w + 1, c - 2, c + 2, c - 2 * w, c + 2 * w]) if (own.has(o)) n++; const v = n - 0.35 * Math.hypot(x - cx, Math.floor(c / w) - cy); if (v > top) { top = v; pick = c; } } return { x: pick % w, y: Math.floor(pick / w) }; };
  return [...best].map(([i, all]) => { all.sort((a, b) => b.length - a.length); const [big, next] = all; return { i, area: big.length, ...spot(big), alt: next && next.length > big.length * 0.55 ? spot(next) : null }; });
}

// Which parts get a tag. had: the labels that have one now. A new part must be clearly there; one that has a tag keeps it until it is nearly gone.
export function choose(found, labels, had, { total, enter = 0.012, leave = 0.004, most = MOST } = {}) {
  const info = new Map(labels.map(l => [l.i, l])), score = f => Math.sqrt(f.area) * worth(info.get(f.i)?.group), ok = f => worth(info.get(f.i)?.group) > 0 && f.area >= total * (had.has(f.i) ? leave : enter) && f.area >= 2;
  const keep = found.filter(f => had.has(f.i) && ok(f)).sort((a, b) => score(b) - score(a)).slice(0, most), names = new Set(keep.map(f => info.get(f.i).name)), rest = found.filter(f => !had.has(f.i) && ok(f)).sort((a, b) => score(b) - score(a));
  for (const f of rest) { if (keep.length >= most) { const low = keep.at(-1); if (score(f) > 2.2 * score(low)) { names.delete(info.get(low.i).name); keep.pop(); } else break; } const n = info.get(f.i).name; if (names.has(n)) continue; names.add(n); keep.push(f); keep.sort((a, b) => score(b) - score(a)); } return keep;
}

const turn = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
export const cross = (a, b, c, d) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
// Words in two columns with thin lines to their parts; the lines never cross. tags: { i, x, y (the part on the page), h (height of the words), side and wy (side and top of the words last time) }.
// room: { left, right: where a line leaves the words, top, bottom, line: how far down the words the line starts, gap }
export function layout(tags, room) {
  const line = room.line ?? 9, gap = room.gap ?? 10, put = L => { let y = room.top; for (const t of L) { t.ty = Math.max(y, t.y - line); y = t.ty + t.h + gap; } y = room.bottom; for (let i = L.length - 1; i >= 0; i--) { L[i].ty = Math.min(L[i].ty, y - L[i].h); y = L[i].ty - gap; } y = room.top; for (const t of L) { t.ty = Math.max(t.ty, y); y = t.ty + t.h + gap; } };
  const ends = t => [{ x: t.x, y: t.y }, { x: t.side < 0 ? room.left : room.right, y: t.ty + line }], high = L => L.reduce((s, t) => s + t.h + gap, -gap), space = room.bottom - room.top;
  const key = t => t.wy == null ? t.y : t.y * 0.75 + (t.wy + line) * 0.25; // lean on where the words stand now, so two parts at one height do not keep changing places
  const split = bias => { const S = tags.map(t => ({ ...t, was: t.side, r: t.x + (t.side || 0) * bias })).sort((a, b) => a.r - b.r || a.i - b.i), mid = (room.left + room.right) / 2; let n = S.filter(t => t.r < mid).length; n = Math.min(Math.ceil(S.length / 2) + (S.length > 2 ? 0 : 1), Math.max(Math.floor(S.length / 2) - (S.length > 2 ? 0 : 1), n)); while (n > 0 && high(S.slice(0, n)) > space && high(S.slice(n)) < space) n--; while (n < S.length && high(S.slice(n)) > space && high(S.slice(0, n)) < space) n++;
    return [S.slice(0, n), S.slice(n)].map((L, k) => { L.forEach(t => { t.side = k ? 1 : -1; }); L.sort((a, b) => key(a) - key(b) || a.i - b.i); put(L); for (let go = 0; go < 24; go++) { let hit = false; for (let i = 0; i < L.length && !hit; i++) for (let j = i + 1; j < L.length && !hit; j++) if (cross(...ends(L[i]), ...ends(L[j]))) { [L[i], L[j]] = [L[j], L[i]]; put(L); hit = true; } if (!hit) break; } return L; }).flat(); };
  const clash = L => { for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (cross(...ends(L[i]), ...ends(L[j]))) return L[i]; return null; };
  let L = split(26); if (clash(L)) L = split(0); for (let bad = clash(L); bad; bad = clash(L)) L = L.filter(t => t !== bad); // in the rare knot nothing solves, one name fewer is better than crossed lines
  while (L.length > 1 && [-1, 1].some(s => high(L.filter(t => t.side === s)) > space)) L.pop(); return L.map(t => ({ ...t, ex: ends(t)[1].x, ey: ends(t)[1].y }));
}

// ---------- a phone: only names, set around the skull and never on it
// tags: { i, x, y (the part on the page), w, h (the name), at (the place it had) }, the most important first.   skull: { l, t, r, b } on the page.
// room: { l, t, r, b, side: { l, b } (the buttons on the right: left edge and lower end) }.   -> the tags that fit, each with tx, ty, ex, ey (where its line starts) and at
const hits = (a, b, r) => { if (a.x > r.l && a.x < r.r && a.y > r.t && a.y < r.b) return true; const p = { x: r.l, y: r.t }, q = { x: r.r, y: r.t }, s = { x: r.r, y: r.b }, u = { x: r.l, y: r.b }; return cross(a, b, p, q) || cross(a, b, q, s) || cross(a, b, s, u) || cross(a, b, u, p); };
export function around(tags, skull, room, gap = 8) {
  const wide = (t, b) => t < room.side.b ? Math.min(room.r, room.side.l - 6) : room.r;
  const line = (L, lo, hi, from, size) => { let e = lo; for (const t of L) { t[from] = Math.max(e, t[from]); e = t[from] + t[size] + gap; } e = hi; for (let i = L.length - 1; i >= 0; i--) { L[i][from] = Math.min(L[i][from], e - L[i][size]); e = L[i][from] - gap; } return !L.length || L[0][from] >= lo - 0.5; };
  const row = (L, at) => { const h = Math.max(...L.map(t => t.h)), y = at === 'top' ? skull.t - gap - h : at === 'bottom' ? skull.b + gap : room.b - h, r = wide(y, y + h); if (y < room.t || y + h > room.b + 0.5) return false; L.sort((a, b) => a.x - b.x || a.i - b.i); for (const t of L) { t.tx = t.x - t.w / 2; t.ty = at === 'top' ? y + h - t.h : y; t.ey = at === 'top' ? t.ty + t.h : t.ty; } if (!line(L, room.l, r, 'tx', 'w')) return false; for (const t of L) t.ex = t.tx + t.w / 2; return true; };
  const column = (L, at) => { L.sort((a, b) => a.y - b.y || a.i - b.i); for (const t of L) t.ty = t.y - t.h / 2; if (!line(L, room.t, room.b, 'ty', 'h')) return false; for (const t of L) { const free = at === 'left' ? skull.l - gap - room.l : wide(t.ty) - skull.r - gap; if (free < t.w) return false; const off = Math.min(28, free - t.w); t.tx = at === 'left' ? skull.l - gap - off - t.w : skull.r + gap + off; t.ex = at === 'left' ? t.tx + t.w : t.tx; t.ey = t.ty + t.h / 2; } return true; };
  const box = t => ({ l: t.tx, t: t.ty, r: t.tx + t.w, b: t.ty + t.h });
  const best = (T, places) => { let top = null; const n = places.length, all = n ** T.length; for (let c = 0; c < all; c++) { const L = T.map((t, k) => ({ ...t, was: t.at, at: places[Math.floor(c / n ** k) % n] })); let ok = true, cost = 0;
      for (const p of places) { const G = L.filter(t => t.at === p); if (G.length && !(p === 'left' || p === 'right' ? column(G, p) : row(G, p))) { ok = false; break; } } if (!ok) continue;
      for (const t of L) cost += Math.hypot(t.ex - t.x, t.ey - t.y) + (t.was && t.was !== t.at ? 60 : 0) + (t.at === 'edge' ? 400 : 0); if (top && cost >= top.cost) continue;
      for (let i = 0; i < L.length && ok; i++) for (let j = 0; j < L.length && ok; j++) { const a = L[i], b = L[j], B = box(b); if (a.at === 'edge' || b.at === 'edge') { if (a.x > B.l - 6 && a.x < B.r + 6 && a.y > B.t - 6 && a.y < B.b + 6) ok = false; } if (i === j) continue; if (hits({ x: a.x, y: a.y }, { x: a.ex, y: a.ey }, B) || (i < j && cross({ x: a.x, y: a.y }, { x: a.ex, y: a.ey }, { x: b.x, y: b.y }, { x: b.ex, y: b.ey }))) ok = false; const A = box(a); if (i < j && A.l < B.r && B.l < A.r && A.t < B.b && B.t < A.b) ok = false; }
      if (ok) top = { cost, L }; } return top?.L || null; };
  const seen = tags.filter(t => t.x > room.l && t.x < room.r && t.y > 0 && t.y < room.b);
  for (let n = seen.length; n > 0; n--) { const L = best(seen.slice(0, n), ['left', 'right', 'top', 'bottom']); if (L && (n > 1 || seen.length === 1)) return L; }
  for (let n = Math.min(3, seen.length); n > 0; n--) { const L = best(seen.slice(0, n), ['left', 'right', 'top', 'bottom', 'edge']); if (L) return L; } return []; // the skull fills the page: a row at the lower edge, clear of the dots
}
