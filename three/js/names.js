// Which names show on a card with very many parts: the man and the woman have 46, the heart 51. All of them at once would be a wall of words.
// So only as many as stand beside the model without pushing each other away: the big parts first; closer in, where fewer are on the screen, the small ones get their turn.
// Pure arithmetic, no page. Tested in node by tools/names.test.mjs; used by study.js.
//
// list: [{ id, x, y, size, side, must }]: the dot of every part in sight, px; size: how big the part is, any unit; side: -1 or 1 where its name is now, 0 or nothing if it has none; must: the chosen part.
// mid: the middle of the model, px.  gap: how far apart, up and down, two dots on one side must be.  most: names on a side.
// Answers a Map: id -> side.
export function calm(list, { mid, gap = 44, most = 6 }) {
  const got = new Map(), rows = { '-1': [], '1': [] }, near = 24, weight = t => (t.must ? 1e9 : 1) * t.size * (t.side ? 1.6 : 1); // a name that is there stays unless a clearly bigger part wants its place, or names would come and go while the model turns
  const fits = (s, y) => rows[s].length < most && rows[s].every(r => Math.abs(r - y) >= gap);
  for (const t of list.slice().sort((a, b) => weight(b) - weight(a))) {
    const off = t.x - mid, own = off < 0 ? -1 : 1; let s = t.side && t.side * off > -near ? t.side : own;
    if (!fits(s, t.y)) { if (t.side === s || Math.abs(off) > near) continue; s = -s; if (!fits(s, t.y)) continue; } // one in the middle may go to either side
    else if (!t.side && Math.abs(off) < near && rows[-s].length < rows[s].length && fits(-s, t.y)) s = -s;
    rows[s].push(t.y); got.set(t.id, s);
  }
  return got;
}
