// Turns the files a hospital gives out (DICOM: a folder, a zip or single files) into scans the page can cut. No page and no three.js in here:
// it runs in a worker (dicom-worker.js) and in node. Written from the standards: DICOM PS3.3 and PS3.5, ITU T.81 (JPEG), the zip appnote.
//
// 1. Every file's header is read, just the start of it. What is no use goes to `skipped` with a plain reason.
// 2. Pictures are sorted into stacks: same series, size and direction, ordered along the line they are stacked on.
// 3. Each stack is unpacked picture by picture, shrunk on the way, and turned into even cubes in volume space: centimetres,
//    x to the body's left, y up, z to the front. The middle of the scan is 0, 0, 0.
//
// Personal details: only the numbers listed in WANT reach the result. A file name in `skipped` is shown only when it is made of
// harmless words ("image 12.jpg") and holds nothing from the headers; any other becomes "File 3 (pdf)". keepDetails gives all of it back.
//
// Files made to do harm: how much may be unpacked, read and built depends on the size of what was given (`allowed`), so a small
// file never keeps the phone busy for long.

export const LIMITS = { files: 20000, scans: 12, copies: 4, entry: 700e6, inflated: 4e9, pixels: 2e9, side: 4096, cache: 120e6, dim: 1024, extent: 5000 };
const CUT = 'The file is cut off or damaged.', NOT = 'Not a DICOM file, so there is no scan in it.', TWISTED = 'The positions in this file make no sense, so it can\'t be placed.', LONELY = 'Only one or two pictures of this view. It takes at least three to build something you can cut.';
class Why extends Error {}
const fail = why => { throw new Why(why); };
const FAR = 'This unpacks to far more than a scan needs, so it was left alone.', allowed = ctx => Math.min(ctx.limits.inflated, 3e8 + 20 * ctx.given);
const work = (ctx, n) => { if (ctx.worked + n > allowed(ctx)) fail(FAR); ctx.worked += n; }; // bytes gone through, counted again each time
const plain = e => e instanceof Why ? e.message : /alloc|memory/i.test(String(e?.message)) ? 'Not enough memory for this one.' : e?.name === 'NotReadableError' || e?.name === 'NotFoundError' ? 'The phone could not open this file.' : CUT;

// ---------- where bytes come from ----------
// A source is { size, read(at, n) }. read may give fewer bytes than asked at the end; `take` insists.
const fromBytes = b => ({ size: b.length, read: async (at, n) => b.subarray(at, at + n) });
const fromBlob = f => ({ size: f.size, read: async (at, n) => new Uint8Array(await f.slice(at, at + n).arrayBuffer()) });
async function take(src, at, n) { if (!(at >= 0 && n >= 0 && at + n <= src.size)) fail(CUT); const b = await src.read(at, n); if (b.length !== n) fail(CUT); return b; }
// the last few unpacked files stay in memory, so a file with many pictures is not unpacked for each of them
async function whole(src, ctx) { if (src.mem) return src.mem; if (!src.all) work(ctx, src.size); const b = await (src.all ? src.all() : take(src, 0, src.size)); ctx.kept.push(src); src.mem = b; let n = 0; for (let i = ctx.kept.length - 1; i >= 0; i--) { n += ctx.kept[i].size; if (n > ctx.limits.cache && i < ctx.kept.length - 1) { for (const s of ctx.kept.splice(0, i + 1)) s.mem = null; break; } } return b; }

// Unpacks at most `max` bytes and stops there, so a small file that swells to gigabytes never gets the chance.
async function inflate(src, at, packed, max, ctx) {
  if (ctx.inflated > allowed(ctx)) fail(FAR);
  if (typeof DecompressionStream === 'undefined') fail('This browser can\'t open packed files. Unpack the zip first, then choose the folder.');
  let ds; try { ds = new DecompressionStream('deflate-raw'); } catch { fail('This browser can\'t open packed files. Unpack the zip first, then choose the folder.'); }
  const w = ds.writable.getWriter(), r = ds.readable.getReader(), parts = []; let n = 0, stop = false, ended = false; w.closed.catch(() => {}); r.closed.catch(() => {});
  (async () => { try { for (let o = 0; o < packed && !stop; o += 1 << 18) { const b = await src.read(at + o, Math.min(1 << 18, packed - o)); if (stop) return; await w.write(b); } if (!stop) await w.close(); } catch (e) { if (!stop) w.abort(e).catch(() => {}); } })();
  try { while (n < max) { const { done, value } = await r.read(); if (done) { ended = true; break; } parts.push(value); n += value.length; ctx.inflated += value.length; if (ctx.inflated > allowed(ctx)) fail(FAR); } }
  catch (e) { if (e instanceof Why) throw e; fail(CUT); }
  finally { stop = true; if (!ended) { r.cancel().catch(() => {}); w.abort().catch(() => {}); } }
  const out = new Uint8Array(Math.min(n, max)); let i = 0; for (const p of parts) { out.set(p.subarray(0, out.length - i), i); i += p.length; if (i >= out.length) break; } return out;
}
let crcTable; function crc32(b) { if (!crcTable) { crcTable = new Int32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; crcTable[i] = c; } } let c = -1; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ c >>> 8; return ~c >>> 0; }

// ---------- zip ----------
const le = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
async function readZip(src, ctx) {
  const n = Math.min(src.size, 65557), tail = await take(src, src.size - n, n), v = le(tail), base = src.size - n; let e = n - 22;
  while (e >= 0 && !(v.getUint32(e, true) === 0x06054b50 && e + 22 + v.getUint16(e + 20, true) <= n)) e--;
  if (e < 0) fail('The zip is cut off or damaged. Copy or download it again.');
  let count = v.getUint16(e + 10, true), size = v.getUint32(e + 12, true), at = v.getUint32(e + 16, true), end = base + e;
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) { // big zips keep the real numbers in a second record
    if (e >= 20 && v.getUint32(e - 20, true) === 0x07064b50) { let p = Number(v.getBigUint64(e - 12, true)); const b = le(await take(src, p, 56)); if (b.getUint32(0, true) !== 0x06064b50) fail(CUT); count = Number(b.getBigUint64(32, true)); size = Number(b.getBigUint64(40, true)); at = Number(b.getBigUint64(48, true)); end = p; }
  }
  const shift = end - size - at; if (!(shift >= 0) || size > 1e8 || count * 46 > size) fail('The zip is cut off or damaged. Copy or download it again.'); // shift: something was put in front of the zip
  const dir = await take(src, at + shift, size), d = le(dir), out = []; let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > size || d.getUint32(p, true) !== 0x02014b50) fail('The zip is cut off or damaged. Copy or download it again.');
    const flags = d.getUint16(p + 8, true), method = d.getUint16(p + 10, true), crc = d.getUint32(p + 16, true), a = d.getUint16(p + 28, true), x = d.getUint16(p + 30, true), c = d.getUint16(p + 32, true); let packed = d.getUint32(p + 20, true), full = d.getUint32(p + 24, true), local = d.getUint32(p + 42, true);
    if (p + 46 + a + x + c > size) fail('The zip is cut off or damaged. Copy or download it again.');
    const name = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + a));
    for (let q = p + 46 + a, stop = q + x; q + 4 <= stop;) { const id = d.getUint16(q, true), len = d.getUint16(q + 2, true); if (id === 1) { let z = q + 4; const big = old => { if (old !== 0xffffffff || z + 8 > Math.min(stop, q + 4 + len)) return old; z += 8; return Number(d.getBigUint64(z - 8, true)); }; full = big(full); packed = big(packed); local = big(local); } q += 4 + len; }
    p += 46 + a + x + c; if (name.endsWith('/')) continue;
    out.push({ name, src: zipEntry(src, { flags, method, crc, packed, full, local: local + shift }, ctx) });
  }
  return out;
}
function zipEntry(zip, e, ctx) {
  let start = -1;
  const open = async () => { if (start >= 0) return; if (e.flags & 1) fail('This zip is locked with a password. Unpack it first, then choose the folder.'); if (e.method !== 0 && e.method !== 8) fail('Packed in a way this page can\'t open. Unpack the zip first, then choose the folder.'); if (e.full > ctx.limits.entry) fail('This file is far too big to open here.');
    const h = le(await take(zip, e.local, 30)); if (h.getUint32(0, true) !== 0x04034b50) fail(CUT); const s = e.local + 30 + h.getUint16(26, true) + h.getUint16(28, true); if (s + e.packed > zip.size || (!e.method && e.packed !== e.full)) fail(CUT); start = s; };
  const src = { size: e.full,
    async read(at, n) { if (src.mem) return src.mem.subarray(at, at + n); await open(); n = Math.min(n, e.full - at); if (n <= 0) return new Uint8Array(0); if (!e.method && (at === 0 || e.full > 64e6)) return take(zip, start + at, n); if (at === 0 && n < e.full) { const b = await inflate(zip, start, e.packed, n, ctx); if (b.length < n) fail(CUT); return b; } return (await whole(src, ctx)).subarray(at, at + n); },
    async all() { await open(); work(ctx, e.full); const b = e.method ? await inflate(zip, start, e.packed, e.full + 1, ctx) : await take(zip, start, e.full); if (b.length !== e.full || crc32(b) !== e.crc) fail(CUT); return b; } };
  return src;
}

// ---------- the DICOM header ----------
// Only these are read. s: short text, n: numbers written as text, u: 16-bit numbers, l: 32-bit number, d: 64-bit number, q: a list of further elements.
const WANT = new Map([[0x00020010, 'syntax', 's'], [0x00020002, 'cls0', 's'], [0x00080016, 'cls', 's'], [0x00080018, 'uid', 's'], [0x00080060, 'modality', 's'], [0x00180050, 'thick', 'n'], [0x00180088, 'gap', 'n'], [0x00180086, 'echo', 'n'], [0x00180081, 'echoTime', 'n'], [0x00189082, 'echoTime', 'd'],
  [0x0020000d, 'study', 's'], [0x0020000e, 'series', 's'], [0x00200011, 'number', 'n'], [0x00200012, 'acq', 'n'], [0x00200013, 'inst', 'n'], [0x00200032, 'ipp', 'n'], [0x00200037, 'iop', 'n'], [0x00200100, 'time', 'n'], [0x00201041, 'loc', 'n'], [0x00209128, 'time', 'l'],
  [0x00280002, 'samples', 'u'], [0x00280004, 'photo', 's'], [0x00280008, 'frames', 'n'], [0x00280010, 'rows', 'u'], [0x00280011, 'cols', 'u'], [0x00280030, 'spacing', 'n'], [0x00280100, 'alloc', 'u'], [0x00280101, 'stored', 'u'], [0x00280102, 'high', 'u'], [0x00280103, 'signed', 'u'], [0x00280120, 'pad', 'u'], [0x00280121, 'padTo', 'u'], [0x00281050, 'wc', 'n'], [0x00281051, 'ww', 'n'], [0x00281052, 'inter', 'n'], [0x00281053, 'slope', 'n'],
  [0x52009229, 'shared', 'q'], [0x52009230, 'each', 'q'], [0x00209113, 'place', 'q'], [0x00209116, 'turn', 'q'], [0x00289110, 'measures', 'q'], [0x00289145, 'values', 'q'], [0x00209111, 'content', 'q'], [0x00189114, 'echoes', 'q']].map(([t, k, y]) => [t, [k, y]]));
const PRIVATE = new Map([[0x00080005, 'charset'], [0x00100010, 'name'], [0x00100020, 'id'], [0x00100030, 'birthDate'], [0x00100040, 'sex'], [0x00101010, 'age'], [0x00080020, 'date'], [0x00080050, 'accession'], [0x00080080, 'place'], [0x00080090, 'doctor'], [0x00081030, 'study'], [0x0008103e, 'series']]);
const LONG = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'SV', 'UC', 'UN', 'UR', 'UT', 'UV']), KNOWN = new Set([...LONG, 'AE', 'AS', 'AT', 'CS', 'DA', 'DS', 'DT', 'FL', 'FD', 'IS', 'LO', 'LT', 'PN', 'SH', 'SL', 'SS', 'ST', 'TM', 'UI', 'UL', 'US']);
const NONE = 0xffffffff, ITEM = 0xfffee000, ITEM_END = 0xfffee00d, LIST_END = 0xfffee0dd, PIXELS = 0x7fe00010, MORE = Symbol();
const ascii = (b, a, n) => { let s = ''; for (let i = a, e = Math.min(a + n, a + 4096); i < e; i++) if (b[i]) s += String.fromCharCode(b[i]); return s.trim(); };
const numbers = s => s.split('\\').map(t => t.trim() === '' ? NaN : Number(t));

// d: { b, v, size, be, implicit, priv }. `end` is where the present level stops. Leaves with the position after it, or with d.pixels set.
function walk(d, pos, end, into, depth, open, implicit, group = 0) {
  if (depth > 12) fail(CUT); const { b, v, be } = d, have = b.length, big = !be;
  while (pos < end) {
    if (pos + 8 > end) fail(CUT); if (pos + 12 > have && have < d.size) throw MORE;
    const g = v.getUint16(pos, big), tag = (g << 16 | v.getUint16(pos + 2, big)) >>> 0; if (group && g !== group) return pos;
    if (tag === ITEM_END && open) return pos + 8; if (g === 0xfffe) fail(CUT);
    let vr = '', len, p = pos + 8;
    if (implicit) len = v.getUint32(pos + 4, big);
    else { vr = String.fromCharCode(b[pos + 4], b[pos + 5]); if (!KNOWN.has(vr)) fail(CUT); if (LONG.has(vr)) { if (pos + 12 > end) fail(CUT); len = v.getUint32(pos + 8, big); p = pos + 12; } else len = v.getUint16(pos + 6, big); }
    if (tag === PIXELS && !depth) { d.pixels = { at: p, len, vr }; return p; }
    if (depth === 0 && g > 0x7fe0) return pos; // past the place where the picture would be
    const want = into && WANT.get(tag), list = want && want[1] === 'q' ? (into[want[0]] ||= []) : null;
    if (len === NONE) { pos = tag === PIXELS ? skipPieces(d, p, end) : items(d, p, end, true, list, depth, implicit || vr === 'UN'); continue; }
    if (!depth && d.priv && PRIVATE.has(tag)) d.priv[PRIVATE.get(tag)] = b.slice(p, p + Math.min(len, 1024)); // before any check: a name cut in half counts too
    const next = p + len; if (next > end) fail(CUT); if (next > have) throw MORE;
    if (list) items(d, p, next, false, list, depth, implicit || vr === 'UN');
    else if (want) { const [key, kind] = want; if (kind === 's') into[key] = ascii(b, p, len); else if (kind === 'n') into[key] = numbers(ascii(b, p, len)); else if (kind === 'u' && len >= 2) into[key] = v.getUint16(p, big); else if (kind === 'l' && len >= 4) into[key] = [v.getUint32(p, big)]; else if (kind === 'd' && len >= 8) into[key] = [v.getFloat64(p, big)]; }
    pos = next;
  }
  if (open) fail(CUT); return pos;
}
function items(d, pos, end, open, list, depth, implicit) {
  const { b, v, be } = d;
  while (open || pos < end) {
    if (pos + 8 > end) fail(CUT); if (pos + 8 > b.length) throw MORE;
    const tag = (v.getUint16(pos, !be) << 16 | v.getUint16(pos + 2, !be)) >>> 0, len = v.getUint32(pos + 4, !be); pos += 8;
    if (tag === LIST_END && open) return pos; if (tag !== ITEM) fail(CUT);
    const o = list ? {} : null; if (list) { if (list.length >= LIMITS.files) fail('Far too many pictures in one file.'); list.push(o); }
    if (len === NONE) pos = walk(d, pos, end, o, depth + 1, true, implicit);
    else { const next = pos + len; if (next > end) fail(CUT); if (next > b.length) throw MORE; if (o) walk(d, pos, next, o, depth + 1, false, implicit); pos = next; }
  }
  return pos;
}
function skipPieces(d, pos, end) { for (;;) { if (pos + 8 > end) fail(CUT); if (pos + 8 > d.b.length) throw MORE; const tag = (d.v.getUint16(pos, !d.be) << 16 | d.v.getUint16(pos + 2, !d.be)) >>> 0, len = d.v.getUint32(pos + 4, !d.be); pos += 8; if (tag === LIST_END) return pos; if (tag !== ITEM || len === NONE || pos + len > end) fail(CUT); pos += len; } }
const vrAt = (b, p) => KNOWN.has(String.fromCharCode(b[p + 4], b[p + 5]));

function parse(b, size, priv) { // the start of a file -> its header; throws MORE when the start was too short. `priv` is filled on the way
  const h = {}, d = { b, v: le(b), size, be: false, priv, pixels: null }; let pos = 0, sure = false;
  if (b.length >= 132 && b[128] === 68 && b[129] === 73 && b[130] === 67 && b[131] === 77) { pos = 132; sure = true; }
  if (pos + 8 > b.length) fail(sure ? CUT : NOT);
  if (d.v.getUint16(pos, true) === 2 && vrAt(b, pos)) { try { pos = walk(d, pos, size, h, 0, false, false, 2); } catch (e) { if (e instanceof Why && !sure) fail(NOT); throw e; } sure = true; }
  const first = pos + 8 <= b.length ? d.v.getUint16(pos, true) : 0, ts = h.syntax || '';
  if (ts === '1.2.840.10008.1.2.1.99') return { h, d, deflatedAt: pos };
  d.be = ts === '1.2.840.10008.1.2.2' || (!ts && (first === 0x0800 || first === 0x0200) && vrAt(b, pos));
  if (!sure && !d.be && !(first === 8 && d.v.getUint16(pos + 2, true) <= 0x70)) fail(NOT);
  const implicit = !vrAt(b, pos); // what the bytes say counts for more than what the header claims
  try { walk(d, pos, size, h, 0, false, implicit); } catch (e) { if (e instanceof Why && !sure) fail(NOT); throw e; }
  if (!sure && !d.pixels && !h.cls && !h.modality) fail(NOT); return { h, d };
}
async function readHeader(src, ctx, name, priv) {
  if (!src.size) fail('The file is empty.');
  for (let n = 1 << 16; ; n *= 16) {
    work(ctx, Math.min(n, src.size)); const b = n >= src.size ? await whole(src, ctx) : await take(src, 0, n); let r;
    if (n === 1 << 16) { const s = le(b), sig = b.length > 3 ? s.getUint32(0, true) : 0; if (sig === 0x04034b50 || sig === 0x06054b50 || /\.zip$/i.test(name)) return { zip: true }; }
    try { r = parse(b, src.size, priv); } catch (e) { if (e !== MORE) throw e; if (n >= src.size) fail(CUT); continue; }
    if (r.deflatedAt === undefined) return { ...r, src };
    let inner; const at = r.deflatedAt, len = src.size - at, max = ctx.limits.entry + 1;
    try { inner = await inflate(src, at, len, max, ctx); } catch (e) { if (ctx.inflated > allowed(ctx) || len < 2 || (await take(src, src.size - 1, 1))[0]) throw e; inner = await inflate(src, at, len - 1, max, ctx); } // an odd length is filled up with a zero
    if (inner.length === max) fail('This file is far too big to open here.');
    const head = new Uint8Array(inner.length + 132); head.set([68, 73, 67, 77], 128); head.set(inner, 132); // the rest is an ordinary explicit file
    const again = parse(head, head.length, priv); return { ...again, src: fromBytes(head) };
  }
}

// ---------- is it a picture this page can use? ----------
const OTHER = { US: 'An ultrasound', IVUS: 'An ultrasound', CR: 'A flat X-ray picture', DX: 'A flat X-ray picture', DR: 'A flat X-ray picture', RG: 'A flat X-ray picture', XA: 'An X-ray film', RF: 'An X-ray film', MG: 'A breast X-ray', PT: 'A PET scan', NM: 'A nuclear scan', SR: 'A written report', DOC: 'A written report', PR: 'Display settings', KO: 'A list of marked pictures', SEG: 'Drawn outlines', RTSTRUCT: 'Drawn outlines', RTPLAN: 'A treatment plan', RTDOSE: 'A treatment plan', ES: 'A camera picture', XC: 'A camera picture', SM: 'A microscope picture', ECG: 'A heart trace' };
const TS = '1.2.840.10008.1.2', JPEGS = new Set(['50', '51', '57', '70'].map(n => TS + '.4.' + n));
const CT = /^1\.2\.840\.10008\.5\.1\.4\.1\.1\.2(\.|$)/, MR = /^1\.2\.840\.10008\.5\.1\.4\.1\.1\.4(\.|$)/;
const turn = p => [p[0], p[2], -p[1]]; // DICOM's left, back, head -> our left, up, front
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const triple = p => Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(v => Number.isFinite(v) && Math.abs(v) < 1e5);
const num = (a, ok = () => true) => Array.isArray(a) && Number.isFinite(a[0]) && ok(a[0]) ? a[0] : null, width = v => v > 1e-3 && v < 100;

function facts(file, ctx) { // header -> the pictures in it
  const { h, d } = file, cls = h.cls || h.cls0 || '', mod = (h.modality || '').toUpperCase();
  if (cls === '1.2.840.10008.1.3.10') fail('The table of contents of the disc, not a picture.');
  if (Object.hasOwn(OTHER, mod)) fail(`${OTHER[mod]}. This page only opens CT and MRI scans.`);
  if (!d.pixels) fail('No picture inside, only text.');
  if (mod && mod !== 'CT' && mod !== 'MR') fail('Not a CT or MRI scan. This page only opens those two.');
  if ((h.samples || 1) !== 1 || !/^(MONOCHROME[12])?$/.test(h.photo || '')) fail('A colour picture, such as a report page. This page needs the grey pictures of the scan.');
  const ts = h.syntax || '', packed = d.pixels.len === NONE;
  if (ts.startsWith(TS + '.4.') && !JPEGS.has(ts)) { const n = +ts.slice(TS.length + 3).split('.')[0]; fail(n === 80 || n === 81 ? 'Packed as JPEG-LS, which this page can\'t open yet.' : (n >= 90 && n <= 93) || n >= 200 ? 'Packed as JPEG 2000, which this page can\'t open yet.' : n >= 100 && n < 110 ? 'A film. This page needs single pictures.' : 'Packed in an old way that this page can\'t open.'); }
  const { rows, cols, alloc } = h; if (!(rows > 1 && cols > 1)) fail(CUT); if (rows > ctx.limits.side || cols > ctx.limits.side) fail('The pictures are far too big for a CT or MRI scan.');
  if (alloc !== 8 && alloc !== 16) fail('The pictures are stored in an unusual way that this page can\'t open.');
  const stored = h.stored || alloc, high = h.high ?? stored - 1; if (stored > alloc || high >= alloc || high + 1 < stored) fail(CUT);
  const frames = num(h.frames) ?? 1; if (!(frames >= 1 && Number.isInteger(frames))) fail(CUT); if (frames > ctx.limits.files) fail('Far too many pictures in one file.');
  const need = rows * cols * alloc / 8 * frames; if (!packed && (d.pixels.at + need > file.src.size || d.pixels.len < need)) fail(CUT);
  const shared = h.shared?.[0] || {}, kind = mod || (CT.test(cls) ? 'CT' : MR.test(cls) ? 'MR' : num(h.inter) < -500 ? 'CT' : 'MR');
  Object.assign(file, { kind, rows, cols, alloc, stored, high, frames, packed, signed: h.signed === 1, flip: h.photo === 'MONOCHROME1' && kind === 'MR', rle: ts === TS + '.5', be: d.be, swap: d.be && alloc === 8 && d.pixels.vr === 'OW', pixels: d.pixels, pad: h.pad === undefined ? null : [h.pad, h.padTo ?? h.pad].map(v => h.signed === 1 ? v << 16 >> 16 : v).sort((a, b) => a - b), h: null, d: null });
  const out = [];
  for (let f = 0; f < frames; f++) {
    const one = h.each?.[f] || {}, from = (box, key) => one[box]?.[0]?.[key] ?? shared[box]?.[0]?.[key], iop = from('turn', 'iop') || h.iop, ipp = from('place', 'ipp') || (frames === 1 ? h.ipp : null), sp = from('measures', 'spacing') || h.spacing;
    let r = null, c = null; if (triple(iop) && triple(iop.slice(3))) { r = turn(iop); c = turn(iop.slice(3)); const a = Math.hypot(...r), b = Math.hypot(...c); if (a > 0.5 && b > 0.5 && a < 2 && b < 2) { r = r.map(v => v / a); c = c.map(v => v / b); const k = dot(r, c); if (Math.abs(k) > 0.05) r = c = null; else { c = c.map((v, i) => v - k * r[i]); const l = Math.hypot(...c); c = c.map(v => v / l); } } else r = c = null; }
    const sized = Array.isArray(sp) && width(sp[0]) && width(sp[1] ?? sp[0]), slope = num(from('values', 'slope')) ?? num(h.slope), inter = num(from('values', 'inter')) ?? num(h.inter);
    out.push({ file, f, r: r || [1, 0, 0], c: c || [0, 0, -1], turned: !!r, ipp: triple(ipp) ? turn(ipp) : null, py: sized ? sp[0] : 1, px: sized ? sp[1] ?? sp[0] : 1, sized, step: num(h.gap, width) ?? num(from('measures', 'thick') || h.thick, width), slope: slope && Math.abs(slope) < 1e6 ? slope : 1, inter: inter !== null && Math.abs(inter) < 1e6 ? inter : kind === 'CT' && !file.signed ? -1024 : 0, bare: kind === 'CT' && inter === null,
      series: h.series || `${h.study || ''}/${num(h.number) ?? ''}`, number: num(h.number, v => Number.isInteger(v) && v >= 0 && v < 1e6), inst: num(h.inst) ?? 0, loc: num(h.loc), rank: [num(h.echo) ?? 0, num(from('echoes', 'echoTime') || h.echoTime) ?? 0, num(from('content', 'time') || h.time) ?? 0, num(h.acq) ?? 0], window: num(h.wc) !== null && num(h.ww, v => v > 0) !== null ? [h.wc[0], h.ww[0]] : null });
  }
  return out;
}

// ---------- unpacking one picture ----------
export function decodeRle(b, count, bytes) { // PS3.5 annex G: one run-length list for the high bytes, one for the low
  if (b.length < 64) fail(CUT); const v = le(b), n = v.getUint32(0, true); if (n !== bytes) fail(CUT);
  const out = new Uint16Array(count);
  for (let s = 0; s < n; s++) {
    let p = v.getUint32(4 + 4 * s, true), i = 0; const end = s + 1 < n ? v.getUint32(8 + 4 * s, true) : b.length, up = 8 * (n - 1 - s); if (p < 64 || end > b.length || p > end) fail(CUT);
    while (i < count) { if (p >= end) fail(CUT); const c = b[p++]; if (c < 128) { const m = Math.min(c + 1, count - i); if (p + m > end) fail(CUT); for (let k = 0; k < m; k++) out[i++] |= b[p + k] << up; p += c + 1; } else if (c > 128) { if (p >= end) fail(CUT); const x = b[p++] << up, stop = Math.min(count, i + 257 - c); while (i < stop) out[i++] |= x; } }
  }
  return out;
}

const ZIGZAG = new Uint8Array(64); { let x = 0, y = 0, up = true; for (let i = 0; i < 64; i++) { ZIGZAG[i] = y * 8 + x; if (up) { if (x === 7) { y++; up = false; } else if (!y) { x++; up = false; } else { x++; y--; } } else if (y === 7) { x++; up = true; } else if (!x) { y++; up = true; } else { x--; y++; } } }
const [K1, K2, K3, K4, K5, K6, K7] = [1, 2, 3, 4, 5, 6, 7].map(i => Math.cos(i * Math.PI / 16) / 2);
function wave(f, i, s) { // eight numbers back from their waves (T.81 A.3.3), one row or column in place
  const a = f[i], b = f[i + s], c = f[i + 2 * s], d = f[i + 3 * s], e = f[i + 4 * s], g = f[i + 5 * s], h = f[i + 6 * s], j = f[i + 7 * s];
  if (!b && !c && !d && !e && !g && !h && !j) { const v = a * K4; for (let k = 0; k < 8; k++) f[i + k * s] = v; return; }
  const p = (a + e) * K4, q = (a - e) * K4, r = c * K2 + h * K6, t = c * K6 - h * K2, e0 = p + r, e1 = q + t, e2 = q - t, e3 = p - r, o0 = b * K1 + d * K3 + g * K5 + j * K7, o1 = b * K3 - d * K7 - g * K1 - j * K5, o2 = b * K5 - d * K1 + g * K7 + j * K3, o3 = b * K7 - d * K5 + g * K3 - j * K1;
  f[i] = e0 + o0; f[i + s] = e1 + o1; f[i + 2 * s] = e2 + o2; f[i + 3 * s] = e3 + o3; f[i + 4 * s] = e3 - o3; f[i + 5 * s] = e2 - o2; f[i + 6 * s] = e1 - o1; f[i + 7 * s] = e0 - o0;
}
function huffman(b, p, end) { // -> table and the position after it
  if (p + 16 > end) fail(CUT); let n = 0, code = 0; const last = new Int32Array(17).fill(-1), off = new Int32Array(17), quick = new Uint16Array(512); for (let i = 0; i < 16; i++) n += b[p + i]; if (n > 256 || p + 16 + n > end) fail(CUT);
  const sym = b.slice(p + 16, p + 16 + n); let k = 0;
  for (let l = 1; l <= 16; l++) { const c = b[p + l - 1]; off[l] = k - code; if (code + c > 1 << l) fail(CUT); for (let i = 0; i < c; i++, k++, code++) if (l <= 9) quick.fill(l << 8 | sym[k], code << 9 - l, code + 1 << 9 - l); if (c) last[l] = code - 1; code <<= 1; }
  return { sym, last, off, quick, next: p + 16 + n };
}
// JPEG with one grey channel: baseline and extended (8 and 12 bit), and lossless (process 14, every predictor). -> { data: Uint16Array, bits, width, height }
export function decodeJpeg(b, wantW, wantH) {
  if (b[0] !== 255 || b[1] !== 0xd8) fail(CUT); const len = b.length, q = [], dc = [], ac = []; let p = 2, sof = 0, bits = 0, w = 0, h = 0, tq = 0, id = 0, every = 0;
  const word = i => b[i] << 8 | b[i + 1];
  for (;;) {
    if (p + 4 > len || b[p] !== 255) fail(CUT); while (b[p + 1] === 255) p++; const m = b[p + 1]; p += 2; if (m === 1 || (m >= 0xd0 && m <= 0xd8)) continue; if (m === 0xd9 || p + 2 > len) fail(CUT);
    const n = word(p), end = p + n; let i = p + 2; if (n < 2 || end > len) fail(CUT);
    if (m === 0xdb) while (i < end) { const t = b[i++], wide = t >> 4, size = wide ? 128 : 64; if (wide > 1 || (t & 15) > 3 || i + size > end) fail(CUT); const z = q[t & 15] = new Float64Array(64); for (let k = 0; k < 64; k++) z[ZIGZAG[k]] = wide ? word(i + 2 * k) : b[i + k]; i += size; }
    else if (m === 0xc4) while (i < end) { const t = b[i++]; if (t > 0x1f || (t & 15) > 3) fail(CUT); i = ((t >> 4 ? ac : dc)[t & 15] = huffman(b, i, end)).next; }
    else if (m === 0xc0 || m === 0xc1 || m === 0xc3) { if (n < 11 || sof) fail(CUT); sof = m; bits = b[i]; h = word(i + 1); w = word(i + 3); if (b[i + 5] !== 1) fail('A colour picture, such as a report page. This page needs the grey pictures of the scan.'); id = b[i + 6]; tq = b[i + 8]; if (!w || !h || (wantW && (w !== wantW || h !== wantH))) fail(CUT); if (m === 0xc3 ? bits < 2 || bits > 16 : bits !== 8 && !(bits === 12 && m === 0xc1)) fail(CUT); }
    else if (m >= 0xc2 && m <= 0xcf && m !== 0xc8 && m !== 0xcc) fail('Packed in an old way that this page can\'t open.'); else if (m === 0xf7) fail('Packed as JPEG-LS, which this page can\'t open yet.');
    else if (m === 0xdd) { if (n < 4) fail(CUT); every = word(i); }
    else if (m === 0xda) { if (!sof || n < 8 || b[i] !== 1 || b[i + 1] !== id) fail(CUT); return { data: scan(end, b[i + 2], b[i + 3], b[i + 5] & 15), bits, width: w, height: h }; }
    p = end;
  }
  function scan(at, tables, sel, point) {
    let acc = 0, n = 0, fake = 0; const D = dc[tables >> 4], A = ac[tables & 15], out = new Uint16Array(w * h); if (!D) fail(CUT);
    // past the end of the data zeros are handed out, and counted: using one of them means the picture is cut off
    const fill = () => { while (n <= 24) { let c = 0; if (at >= len) fake += 8; else if ((c = b[at]) === 255) { if (b[at + 1] === 0) at += 2; else { c = 0; fake += 8; } } else at++; acc = acc << 8 | c; n += 8; } };
    const get = s => { if (n < s) fill(); n -= s; return acc >>> n & (1 << s) - 1; };
    const symbol = t => { if (n < 16) fill(); const e = t.quick[acc >>> n - 9 & 511]; if (e) { n -= e >> 8; return e & 255; } for (let l = 10; l <= 16; l++) { const c = acc >>> n - l & (1 << l) - 1; if (c <= t.last[l]) { n -= l; return t.sym[c + t.off[l]]; } } return fail(CUT); };
    const signed = s => { const v = get(s); return v < 1 << s - 1 ? v - (1 << s) + 1 : v; };
    const spent = () => { if (n < fake) fail(CUT); }; let mark = 0;
    const restart = () => { spent(); acc = n = fake = 0; while (at + 1 < len && !(b[at] === 255 && b[at + 1] !== 0 && b[at + 1] !== 255)) at++; if (b[at + 1] !== 0xd0 + (mark++ & 7)) fail(CUT); at += 2; };
    if (sof === 0xc3) {
      if (sel < 1 || sel > 7 || point >= bits || every % w) fail(CUT); const lines = every / w, start = 1 << bits - point - 1; let first = 0;
      for (let y = 0, i = 0; y < h; y++) {
        if (lines && y && y % lines === 0) { restart(); first = y; }
        for (let x = 0; x < w; x++, i++) {
          let v; if (y === first) v = x ? out[i - 1] : start; else if (!x) v = out[i - w];
          else switch (sel) { case 1: v = out[i - 1]; break; case 2: v = out[i - w]; break; case 3: v = out[i - w - 1]; break; case 4: v = out[i - 1] + out[i - w] - out[i - w - 1]; break; case 5: v = out[i - 1] + (out[i - w] - out[i - w - 1] >> 1); break; case 6: v = out[i - w] + (out[i - 1] - out[i - w - 1] >> 1); break; default: v = out[i - 1] + out[i - w] >> 1; }
          const s = symbol(D); if (s) { if (s > 16) fail(CUT); v += s === 16 ? 32768 : signed(s); } out[i] = v;
        }
        spent();
      }
      if (point) for (let i = 0; i < out.length; i++) out[i] <<= point; return out;
    }
    const Q = q[tq]; if (!A || !Q) fail(CUT); const f = new Float64Array(64), half = 1 << bits - 1, top = (1 << bits) - 1; let last = 0, count = 0;
    for (let by = 0; by < h; by += 8) for (let bx = 0; bx < w; bx += 8) {
      if (every && count && count % every === 0) { restart(); last = 0; } count++; f.fill(0);
      const s = symbol(D); if (s > 15) fail(CUT); if (s) last += signed(s); f[0] = last * Q[0]; let any = false;
      for (let k = 1; k < 64; k++) { const t = symbol(A), size = t & 15; if (!size) { if (t !== 0xf0) break; k += 15; continue; } k += t >> 4; if (k > 63) fail(CUT); const z = ZIGZAG[k]; f[z] = signed(size) * Q[z]; any = true; }
      spent(); if (any) { for (let k = 0; k < 8; k++) wave(f, k, 8); for (let k = 0; k < 64; k += 8) wave(f, k, 1); } else f.fill(f[0] / 8);
      const ye = Math.min(8, h - by), xe = Math.min(8, w - bx); for (let y = 0; y < ye; y++) for (let x = 0, o = (by + y) * w + bx; x < xe; x++) { const v = Math.round(f[y * 8 + x]) + half; out[o + x] = v < 0 ? 0 : v > top ? top : v; }
    }
    return out;
  }
}

function pieces(b, at, frames, rle) { // where each packed picture lies: PS3.5 A.4
  const v = le(b), list = []; let p = at, table = null;
  for (;;) { if (p + 8 > b.length) { if (list.length >= frames) break; fail(CUT); } const tag = (v.getUint16(p, true) << 16 | v.getUint16(p + 2, true)) >>> 0, n = v.getUint32(p + 4, true); if (tag === LIST_END) break; if (tag !== ITEM || p + 8 + n > b.length) fail(CUT); if (!table) table = [p + 8, n]; else list.push([p + 8, n, p]); p += 8 + n; }
  if (!list.length || list.length < frames) fail(CUT); if (frames === 1) return [list]; if (list.length === frames) return list.map(x => [x]);
  const out = [], zero = list[0][2];
  if (table[1] === 4 * frames) { let k = 0; for (let f = 0; f < frames; f++) { const from = zero + v.getUint32(table[0] + 4 * f, true), to = f + 1 < frames ? zero + v.getUint32(table[0] + 4 * f + 4, true) : Infinity, mine = []; while (k < list.length && list[k][2] < to) mine.push(list[k++]); if (!mine.length || mine[0][2] !== from) fail(CUT); out.push(mine); } return out; }
  if (rle) fail(CUT); for (const x of list) { if (b[x[0]] === 255 && b[x[0] + 1] === 0xd8) out.push([x]); else if (out.length) out.at(-1).push(x); else fail(CUT); } if (out.length !== frames) fail(CUT); return out;
}
// one picture as real values (HU for CT, plain brightness for MR), into `out`
async function values(pic, out, ctx) {
  const file = pic.file, { rows, cols, alloc, stored, signed, be } = file, n = rows * cols; let raw, high = file.high;
  if (file.packed) {
    const b = await whole(file.src, ctx); file.parts ||= pieces(b, file.pixels.at, file.frames, file.rle); const list = file.parts[pic.f]; let one = b.subarray(list[0][0], list[0][0] + list[0][1]);
    if (list.length > 1) { one = new Uint8Array(list.reduce((s, x) => s + x[1], 0)); let i = 0; for (const [a, l] of list) { one.set(b.subarray(a, a + l), i); i += l; } }
    if (file.rle || one[0] !== 255) raw = decodeRle(one, n, alloc / 8); else { const j = decodeJpeg(one, cols, rows); raw = j.data; if (j.bits <= stored) high = stored - 1; }
  } else {
    const size = n * alloc / 8, off = pic.f * size, k = file.swap ? off & 1 : 0, b = await take(file.src, file.pixels.at + off - k, file.swap ? size + k + 1 & ~1 : size);
    if (alloc === 8) { raw = b; if (file.swap) { raw = new Uint8Array(n); for (let i = 0; i < n; i++) raw[i] = b[i + k ^ 1]; } // big-endian words hold their bytes the other way round
    }
    else { const c = b.byteOffset & 1 || be ? b.slice() : b; if (be) for (let i = 0; i < c.length; i += 2) { const t = c[i]; c[i] = c[i + 1]; c[i + 1] = t; } raw = new Uint16Array(c.buffer, c.byteOffset, n); }
  }
  const shift = high + 1 - stored, mask = 2 ** stored - 1, sign = signed ? 2 ** (stored - 1) : Infinity, whole2 = 2 ** stored, { slope, inter } = pic, ct = file.kind === 'CT', [lo, hi] = file.pad || [1, 0], air = ct ? -1024 : file.flip ? -(mask * slope + inter) : inter;
  for (let i = 0; i < n; i++) { let v = raw[i] >> shift & mask; if (v >= sign) v -= whole2; if (v >= lo && v <= hi) { out[i] = air; continue; } v = v * slope + inter; out[i] = ct ? v < -1024 ? -1024 : v > 3056 ? 3056 : v : file.flip ? -v : v; }
}

// ---------- pictures -> stacks ----------
// One series may hold every place several times: two echoes, several moments. These take such a series apart. A picture that is missing from
// one set must stay a gap there, so a picture is never put in a set just because the place is free. `list` is sorted along the body.
const RANKS = 4; // rank: echo number, echo time, moment, acquisition number
const middle = l => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0;
function apart(list, most, byNumber) { // -> { sets: [{ pics, note }], loose: pictures that could belong to several sets }
  const spots = []; for (const p of list) { const l = spots.at(-1); if (l && p.s - l[0].s < 0.01) l.push(p); else spots.push([p]); p.spot = spots.length - 1; }
  if (spots.length < 3) return null; if (spots.length === list.length) return { sets: [{ pics: list }], loose: [] };
  // what tells pictures of one place apart, unless it is a number that is different for nearly every picture
  let by = [], groups = [list]; for (let i = 0; i < RANKS; i++) if (spots.some(l => l.some(p => p.rank[i] !== l[0].rank[i]))) { const m = new Map(), f = [...by, i]; for (const p of list) { const k = f.map(j => p.rank[j]).join('|'); if (m.has(k)) m.get(k).push(p); else m.set(k, [p]); } if (m.size * 3 <= list.length) { by = f; groups = [...m.values()]; } }
  groups.sort((a, b) => { for (const i of by) if (a[0].rank[i] !== b[0].rank[i]) return a[0].rank[i] - b[0].rank[i]; return 0; });
  const sets = [], rest = [], loose = [];
  for (const g of groups) {
    const r = deal(g, byNumber), key = by.filter(i => i < 3).map(i => g[0].rank[i]).join('|'); loose.push(...r.loose);
    for (const pics of r.sets) { // a further run of the scanner that carries on where another stopped belongs to it; one over the same places does not
      let into = null, twice = []; for (let i = Math.min(sets.length, most) - 1; i >= 0 && !into; i--) if (sets[i].key === key) { twice = pics.filter(p => sets[i].at.has(p.spot)); if (twice.length <= Math.min(pics.length, sets[i].pics.length) / 2) into = sets[i]; }
      if (!into) { sets.push({ key, pics, at: new Set(pics.map(p => p.spot)), note: r.mixed && 'Some places had more than one picture, and the files don\'t say which belong together. One was chosen for each place.' }); continue; }
      for (const p of pics) if (!into.at.has(p.spot)) { into.at.add(p.spot); into.pics.push(p); } into.pics.sort((a, b) => a.s - b.s); into.note ||= 'Put together from several runs of the scanner, so parts may look a little different.'; if (twice.length) rest.push({ pics: twice });
    }
  }
  return { sets: [...sets, ...rest], loose };
}
// Nothing but the order is left to go by: the first picture of each place is one set, the second another. Where a place has fewer, the picture
// numbers of the places around it show whose picture it is.
function deal(list, byNumber) {
  const spots = []; for (const p of list) if (spots.at(-1)?.[0].spot === p.spot) spots.at(-1).push(p); else spots.push([p]);
  for (const l of spots) l.sort((a, b) => { for (let i = 0; i < RANKS; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i] - b.rank[i]; return byNumber(a, b); });
  const n = spots.reduce((m, l) => Math.max(m, l.length), 0), sets = Array.from({ length: n }, () => []), loose = [], full = []; spots.forEach((l, i) => { if (l.length === n) full.push(i); });
  if (n === 1 || full.length < Math.max(2, spots.length / 2)) { for (const l of spots) l.forEach((p, j) => sets[j].push(p)); return { sets, loose, mixed: n > 1 && full.length < spots.length }; }
  const all = sets.map((_, j) => full.map(i => spots[i][j].inst)), range = all.map(l => l.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, -Infinity])), rough = 3 * Math.max(...all.map(l => middle(l.slice(2).map((v, k) => Math.abs(l[k + 1] - (l[k] + v) / 2))))); let next = 0;
  spots.forEach((l, i) => {
    if (l.length === n) { next++; l.forEach((p, j) => sets[j].push(p)); return; }
    const k = Math.max(0, Math.min(full.length - 2, next - 1)), t = (i - full[k]) / (full[k + 1] - full[k]), mine = l.map(p => {
      const inside = range.flatMap(([a, b], j) => p.inst >= a && p.inst <= b ? [j] : []); if (inside.length === 1) return inside[0];
      let best = -1, d1 = Infinity, d2 = Infinity; all.forEach((v, j) => { const d = Math.abs(p.inst - (v[k] + t * (v[k + 1] - v[k]))); if (d < d1) { d2 = d1; d1 = d; best = j; } else if (d < d2) d2 = d; }); return d1 * 2 < d2 && d2 - d1 > rough ? best : -1; });
    l.forEach((p, a) => { if (mine[a] < 0 || mine.some((j, b) => b !== a && j === mine[a])) loose.push(p); else sets[mine[a]].push(p); });
  });
  return { sets: sets.filter(x => x.length), loose };
}
function stacks(pics, skip, ctx) {
  const boxes = new Map();
  for (const p of pics) { const key = [p.series, p.file.kind, p.file.cols, p.file.rows, p.px.toFixed(3), p.py.toFixed(3), !!p.ipp].join('|'); let dirs = boxes.get(key); if (!dirs) boxes.set(key, dirs = []); let g = dirs.find(d => dot(d.r, p.r) > 0.9995 && dot(d.c, p.c) > 0.9995); if (!g) dirs.push(g = { r: p.r, c: p.c, pics: [] }); g.pics.push(p); }
  const out = [], drop = (list, why) => { for (const f of new Set(list.map(p => p.file))) skip(f.name, why); };
  for (const { r, c, pics: list } of [...boxes.values()].flat()) {
    const n = cross(r, c), notes = []; if (list.length < 3) { drop(list, LONELY); continue; }
    const byNumber = (a, b) => a.inst - b.inst || a.file.order - b.file.order || a.f - b.f;
    if (list[0].ipp) for (const p of list) p.s = dot(p.ipp, n);
    else { list.sort(byNumber); const known = list.every(p => p.loc !== null) && new Set(list.map(p => p.loc)).size > list.length / 2, step = list[0].step || 1; list.forEach((p, i) => { p.s = known ? p.loc : i * step; p.ipp = n.map(v => v * p.s); }); notes.push('The files don\'t say where each picture sits. The order and the spacing are a guess.'); }
    if (!list[0].turned) notes.push('The files don\'t say how the body lay, so left and right may be swapped.');
    if (!list[0].sized) notes.push('The files don\'t give a size, so measurements are not reliable.');
    if (list[0].bare) notes.push('The files don\'t say how to read the densities. The usual rule was used.');
    list.sort((a, b) => a.s - b.s || byNumber(a, b));
    const parts = apart(list, ctx.limits.copies, byNumber); if (!parts) { drop(list, 'All these pictures show the same place, so there is nothing to stack.'); continue; }
    if (parts.loose.length) drop(parts.loose, 'There are several pictures of this place, and the files don\'t say which scan this one belongs to.');
    parts.sets.forEach(({ pics: set, note }, i) => {
      if (i >= ctx.limits.copies || set.length < 3) return drop(set, 'Another picture of a place that is already in the scan.');
      const gaps = set.slice(1).map((p, k) => p.s - set[k].s), dz = [...gaps].sort((a, b) => a - b)[gaps.length >> 1], far = Math.max(50, 10 * dz); let from = 0;
      for (let k = 1; k <= set.length; k++) if (k === set.length || gaps[k - 1] > far) { const part = set.slice(from, k); from = k; if (part.length < 3) drop(part, 'Far away from the other pictures of this scan.'); else out.push({ r, c, n, pics: part, notes: note ? [...notes, note] : notes, copy: i }); }
    });
  }
  return out;
}

// ---------- a stack -> even cubes ----------
// Shrinks a picture by averaging: every new pixel is the mean of the area it covers, so thin bone does not flicker away.
function shrinker(w, h, W, H) {
  const make = (n, N) => { const s = n / N, a = new Int32Array(N + 1), list = []; for (let i = 0; i < N; i++) { const lo = i * s, hi = Math.min(n, lo + s); for (let k = Math.floor(lo + 1e-9); k < hi - 1e-9; k++) list.push(k, (Math.min(hi, k + 1) - Math.max(lo, k)) / s); a[i + 1] = list.length; } return { a, l: Float64Array.from(list) }; };
  if (w === W && h === H) return (src, dst) => { for (let i = 0; i < src.length; i++) dst[i] += src[i]; };
  const X = make(w, W), Y = make(h, H), row = new Float64Array(W);
  return (src, dst) => { for (let j = 0; j < H; j++) for (let k = Y.a[j]; k < Y.a[j + 1]; k += 2) { const o = Y.l[k] * w, f = Y.l[k + 1]; for (let i = 0; i < W; i++) { let s = 0; for (let m = X.a[i]; m < X.a[i + 1]; m += 2) s += src[o + X.l[m]] * X.l[m + 1]; row[i] = s; } const d = j * W; for (let i = 0; i < W; i++) dst[d + i] += row[i] * f; } };
}
async function build(stack, maxVoxels, ctx, skip, tell) {
  const { r, c, n } = stack, notes = [...stack.notes]; let pics = stack.pics; const { file, px, py } = pics[0], w = file.cols, h = file.rows, kind = file.kind;
  const spread = list => { const g = list.slice(1).map((p, i) => p.s - list[i].s); return { g, dz: [...g].sort((a, b) => a - b)[g.length >> 1] }; }; let { dz } = spread(pics);
  const bounds = list => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const p of list) for (const x of [-0.5, w - 0.5]) for (const y of [-0.5, h - 0.5]) for (const z of [-dz / 2, dz / 2]) for (let i = 0; i < 3; i++) { const v = p.ipp[i] + r[i] * x * px + c[i] * y * py + n[i] * z; if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v; } return { lo, size: hi.map((v, i) => v - lo[i]) }; };
  const fit = size => { if (!size.every(v => v > 0 && v < ctx.limits.extent)) fail(TWISTED); const at = v => size.map(s => Math.max(1, Math.round(s / v - 1e-6))), fine = Math.min(px, py, dz); let v = Math.max(fine, Math.cbrt(size[0] * size[1] * size[2] / maxVoxels) * 0.98, Math.max(...size) / ctx.limits.dim); for (;;) { const d = at(v); if (d[0] * d[1] * d[2] <= maxVoxels && Math.max(...d) <= ctx.limits.dim) return { v, d, fine }; v *= 1.003; } };
  const rough = fit(bounds(pics).size).v, W = px < rough ? Math.max(1, Math.round(w * px / rough)) : w, H = py < rough ? Math.max(1, Math.round(h * py / rough)) : h, kz = Math.max(1, Math.round(rough / dz)), add = shrinker(w, h, W, H), one = new Float32Array(w * h);
  // unpack, shrink, and average neighbours where there are more pictures than cubes
  const slabs = [], good = []; let cur = null; const close = () => { if (!cur) return; for (let i = 0; i < cur.a.length; i++) cur.a[i] /= cur.m; cur.s /= cur.m; cur.u /= cur.m; cur.v /= cur.m; slabs.push(cur); cur = null; };
  for (let k = 0; k < pics.length; k++) {
    const p = pics[k]; await ctx.breathe(); tell(0.85 * k / pics.length);
    try { await values(p, one, ctx); } catch (e) { skip(p.file.name, plain(e)); continue; }
    if (cur && (cur.m >= kz || p.s - cur.to > 1.5 * dz)) close(); cur ||= { a: new Float32Array(W * H), m: 0, s: 0, u: 0, v: 0, to: 0 };
    add(one, cur.a); cur.m++; cur.s += p.s; cur.u += dot(p.ipp, r); cur.v += dot(p.ipp, c); cur.to = p.s; good.push(p);
  }
  close(); if (good.length < 3) { for (const p of good) skip(p.file.name, 'The other pictures of this scan could not be read.'); return null; }
  pics = good; const { g, dz: step } = spread(pics); dz = step; const missing = g.reduce((s, v) => s + (v > 1.5 * dz ? Math.round(v / dz) - 1 : 0), 0);
  if (missing) notes.push(`About ${missing} picture${missing > 1 ? 's are' : ' is'} missing. The gap is filled in from the pictures next to it.`); else if (Math.max(...g) > 1.1 * Math.min(...g)) notes.push('The pictures are not evenly spaced; the space between them is filled in.');
  const { lo, size } = bounds(pics), { v: voxel, d: dims, fine } = fit(size); if (voxel > fine * 1.02) notes.push(`Made smaller so the phone can hold it: cubes of ${voxel.toFixed(1)} mm instead of ${fine.toFixed(1)} mm.`);
  // MR brightness has no unit: the darkest hundredth is black, the brightest hundredth white
  let low = -1024, gain = 1 / 16;
  if (kind === 'MR') { const total = slabs.length * W * H, jump = Math.max(1, Math.floor(total / 1e6)) | 1, pick = new Float32Array(Math.ceil(total / jump)); let k = 0; for (let i = 0; i < total; i += jump) pick[k++] = slabs[Math.floor(i / (W * H))].a[i % (W * H)]; pick.sort(); let a = pick[Math.round((k - 1) * 0.01)], b = pick[Math.round((k - 1) * 0.99)]; if (!(b > a)) { a = pick[0]; b = pick[k - 1]; } if (!(b > a)) notes.push('Every picture is blank.'); low = a; gain = b > a ? 255 / (b - a) : 0; }
  const [nx, ny, nz] = dims, out = new Uint8Array(nx * ny * nz), start = lo.map((v, i) => v + size[i] / 2 - dims[i] * voxel / 2), S = slabs.map(s => s.s), K = S.length, near = pics[0].s - dz / 2 - 1e-6, last = pics.at(-1).s + dz / 2 + 1e-6, fx = W / w, fy = H / h, dU = r[0] * voxel / px * fx, dV = c[0] * voxel / py * fy; let k = 0;
  for (let z = 0, o = 0; z < nz; z++) {
    if (!(z & 3)) { await ctx.breathe(); tell(0.85 + 0.15 * z / nz); }
    for (let y = 0; y < ny; y++) {
      const p = [start[0] + voxel / 2, start[1] + (y + 0.5) * voxel, start[2] + (z + 0.5) * voxel], s0 = dot(p, n), u0 = dot(p, r), v0 = dot(p, c), ds = n[0] * voxel;
      for (let x = 0; x < nx; x++, o++) {
        const s = s0 + x * ds; if (s < near || s > last) continue;
        while (k < K - 2 && s >= S[k + 1]) k++; while (k > 0 && s < S[k]) k--;
        const A = slabs[k], B = K > 1 ? slabs[k + 1] : A; let t = K > 1 ? (s - S[k]) / (S[k + 1] - S[k]) : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        let u = ((u0 - A.u - t * (B.u - A.u)) / px + 0.5) * fx - 0.5 + x * dU, v = ((v0 - A.v - t * (B.v - A.v)) / py + 0.5) * fy - 0.5 + x * dV;
        if (u < -0.5 - 1e-6 || v < -0.5 - 1e-6 || u > W - 0.5 + 1e-6 || v > H - 0.5 + 1e-6) continue;
        u = u < 0 ? 0 : u > W - 1 ? W - 1 : u; v = v < 0 ? 0 : v > H - 1 ? H - 1 : v; const i = u | 0, j = v | 0, e = u - i, f = v - j, q = j * W + i, q1 = i < W - 1 ? q + 1 : q, d = j < H - 1 ? W : 0, a = A.a, b = B.a;
        let m = (a[q] * (1 - e) + a[q1] * e) * (1 - f) + (a[q + d] * (1 - e) + a[q1 + d] * e) * f; if (t > 0) m += t * ((b[q] * (1 - e) + b[q1] * e) * (1 - f) + (b[q + d] * (1 - e) + b[q1 + d] * e) * f - m);
        m = (m - low) * gain + 0.5; out[o] = m < 0 ? 0 : m > 255 ? 255 : m;
      }
    }
  }
  const straight = [r, c, n].every(v => Math.max(...v.map(Math.abs)) > 0.995), axis = n.map(Math.abs).reduce((b, v, i, a) => v > a[b] ? i : b, 0), cube = voxel / 10, sized = pics[0].sized;
  const ends = pics.at(-1).s - pics[0].s, along = pics.at(-1).ipp.map((v, i) => (v - pics[0].ipp[i]) / ends); // along: from one picture to the next, per mm; leans when the scanner did
  const plane = straight ? ['sagittal', 'axial', 'coronal'][axis] : 'tilted', size3 = dims.map(d => d * cube), win = pics[0].window;
  return { id: 'own-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), v => v.toString(16).padStart(2, '0')).join(''), title: '', about: `${pics.length} pictures from ${{ axial: 'bottom to top', coronal: 'back to front', sagittal: 'side to side', tilted: 'a tilted stack' }[plane]}, ${dz.toFixed(1)} mm apart.`, kind, dims, voxel: cube, origin: size3.map(v => -v / 2), size: size3, file: null, bytes: out.length, style: null, labels: [], ct: kind === 'CT' ? out : null, mr: kind === 'MR' ? out : null, label: null,
    series: { number: pics[0].number, pictures: pics.length, rows: h, cols: w, pixel: [py, px], apart: dz, plane, axis, across: n, along, missing, shrunk: voxel > fine * 1.02, sizeKnown: sized, turnKnown: pics[0].turned, window: kind === 'CT' ? win : null }, notes, reversed: false };
}

// ---------- names in `skipped` ----------
const JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i, base = s => String(s ?? '').split(/[\\/]/).filter(Boolean).pop()?.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || 'File';
const CHARSETS = { 'ISO_IR 192': 'utf-8', GB18030: 'gb18030', GBK: 'gbk', 'ISO_IR 101': 'iso-8859-2', 'ISO_IR 109': 'iso-8859-3', 'ISO_IR 110': 'iso-8859-4', 'ISO_IR 144': 'iso-8859-5', 'ISO_IR 127': 'iso-8859-6', 'ISO_IR 126': 'iso-8859-7', 'ISO_IR 138': 'iso-8859-8', 'ISO_IR 148': 'windows-1254', 'ISO_IR 166': 'windows-874', 'ISO_IR 13': 'shift_jis' };
function open(priv) { const cs = priv.charset ? ascii(priv.charset, 0, priv.charset.length).split('\\')[0] : ''; let t; try { t = new TextDecoder(CHARSETS[cs] || 'windows-1252'); } catch { t = new TextDecoder(); } const o = {}; for (const [k, v] of Object.entries(priv)) if (k !== 'charset') o[k] = t.decode(v).replace(/[\u0000-\u001f]/g, ' ').trim(); return o; }
const bare = s => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(), squash = s => bare(s).replace(/[^\p{L}\p{N}]/gu, '');
// Nobody can list every way to write a person's name, so it goes the other way round: only these words, and one short number, may be shown.
const HARMLESS = new Set('autorun ct copy dcm dicom dicomdir disc file files folder i im image images img index info letter licence license localiser localizer mr mri note notes picture pictures readme report scan scans scout series slice slices survey version viewer z zip'.split(' ')), ENDS = new Set('bmp csv dcm doc docx exe gif gz heic htm html ima img inf ini jpeg jpg json mov mp4 pdf png rar rtf tif tiff txt xls xlsx xml zip'.split(' '));
function shown(name, i, words, over) { // a file name that can't point to anyone, or "File 3 (pdf)"
  const held = w => over || words.has(w) || [...words].some(v => v.length > 2 && w.includes(v)), [, stem, end = ''] = /^(.*?)(?:\.([a-z0-9]{2,4}))?$/i.exec(name) || [0, name], last = end.toLowerCase(), known = ENDS.has(last) && !held(last), parts = bare(stem).match(/[a-z]+|\d+|[^a-z\d\s_.()-]+/g) || [], digits = parts.filter(p => /^\d/.test(p));
  const fine = parts.length > 0 && (known || !end) && digits.length <= 1 && digits.every(d => d.length <= 5 && !/^(19|20)\d\d$/.test(d)) && parts.every(p => (/^\d/.test(p) ? digits.length < parts.length : HARMLESS.has(p)) && !held(p)) && !held(squash(stem));
  return fine ? name : `File ${i}${known ? ` (${last})` : ''}`;
}
function remember(priv, words) { if (words.size > 300) return; const o = open(priv); for (const p of (o.name || '').split(/[\^=\s,.-]+/)) words.add(squash(p)); for (const k of ['name', 'id', 'birthDate', 'accession', 'study', 'series', 'place', 'doctor']) if (o[k]) words.add(squash(o[k])); words.delete('');
  const born = /^(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(squash(o.birthDate || '')); if (born) { const [, c, y, m, d] = born; for (const w of [c + y, d + m, m + d, d + m + y, m + d + y, y + m + d]) words.add(w); } }

// files: File (or Blob with a name), or { name, bytes }, or { name, blob }.  progress(share from 0 to 1, what is going on)
export async function readScans(files, { keepDetails = false, maxVoxels = 12e6, progress, limits } = {}) {
  const lost = [], words = new Set(), pics = [], seen = new Set(), given = Array.from(files || []); let at = 0, rested = Date.now(), order = 0;
  const ctx = { limits: { ...LIMITS, ...limits }, given: 0, inflated: 0, worked: 0, kept: [], breathe: async () => { if (Date.now() - rested > 120) { await new Promise(r => setTimeout(r)); rested = Date.now(); } } };
  const tell = (v, what) => { at = Math.max(at, Math.min(1, v)); try { progress?.(at, what); } catch {} }, skip = (name, why) => lost.push([name, why]);
  maxVoxels = Number.isFinite(maxVoxels) ? Math.max(64, Math.min(maxVoxels, 1e8)) : 12e6;
  async function look(name, src, inZip, share) {
    const priv = {};
    if (order++ >= ctx.limits.files) { if (order === ctx.limits.files + 2) skip(name, `Only the first ${ctx.limits.files} files are read.`); return; }
    await ctx.breathe();
    try {
      const r = await readHeader(src, ctx, name, priv);
      if (r.zip) { if (inZip) fail('A zip inside a zip. Unpack it first.'); const list = await readZip(src, ctx); if (!list.length) fail('The zip is empty.'); for (let i = 0; i < list.length; i++) { if (order > ctx.limits.files + 2) break; tell(share(i / list.length), 'Reading the files'); if (!JUNK.test(list[i].name)) await look(list[i].name, list[i].src, true, share); } return; }
      const file = { name, order, src: r.src, h: r.h, d: r.d }, uid = r.h.uid; if (keepDetails) file.details = open(priv);
      const id = uid && [uid, r.h.inst, r.h.ipp, r.h.iop, r.h.loc].join('|'); const found = facts(file, ctx); if (id) { if (seen.has(id)) fail('The same picture was already read.'); seen.add(id); }
      if (pics.length + found.length > ctx.limits.files) fail('Too many pictures at once.'); for (const p of found) pics.push(p);
    } catch (e) { skip(name, plain(e)); } finally { remember(priv, words); }
  }
  tell(0, 'Reading the files');
  for (let i = 0; i < given.length; i++) {
    const f = given[i], name = f?.webkitRelativePath || f?.name || 'File', share = v => 0.3 * (i + v) / given.length; tell(share(0), 'Reading the files'); if (order > ctx.limits.files + 1) break; if (JUNK.test(name)) continue;
    let src; const raw = typeof f?.bytes === 'function' ? f : f?.bytes ?? f?.blob ?? f; // newer browsers give every File a bytes() of its own
    if (raw instanceof ArrayBuffer) src = fromBytes(new Uint8Array(raw)); else if (ArrayBuffer.isView(raw)) src = fromBytes(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)); else if (typeof raw?.slice === 'function' && typeof raw.size === 'number') src = fromBlob(raw); else { skip(name, 'The phone could not open this file.'); continue; }
    ctx.given += src.size || 0; await look(name, src, false, share);
  }
  let list = stacks(pics, skip, ctx); const small = (s, why) => { for (const f of new Set(s.pics.map(p => p.file))) skip(f.name, why); };
  const biggest = [...list].sort((a, b) => b.pics.length - a.pics.length); let sum = 0; const keep = new Set(), most = Math.min(ctx.limits.pixels, 1e8 + 40 * ctx.given); for (const s of biggest) { const n = s.pics.length * s.pics[0].file.rows * s.pics[0].file.cols; if (keep.size >= ctx.limits.scans) small(s, `Only the ${ctx.limits.scans} biggest scans are opened at once.`); else if (sum + n > most) small(s, 'Too much at once. Choose fewer files.'); else { keep.add(s); sum += n; } }
  list = list.filter(s => keep.has(s)).sort((a, b) => (a.pics[0].number ?? 1e9) - (b.pics[0].number ?? 1e9) || a.copy - b.copy || a.pics[0].file.order - b.pics[0].file.order);
  const scans = []; let done = 0;
  for (const s of list) {
    const n = s.pics.length * s.pics[0].file.rows * s.pics[0].file.cols, what = list.length > 1 ? `Building scan ${list.indexOf(s) + 1} of ${list.length}` : 'Building the scan';
    try { const scan = await build(s, maxVoxels, ctx, skip, v => tell(0.3 + 0.7 * (done + v * n) / sum, what)); if (scan) { scan.details = null; if (keepDetails) scan.details = s.pics[0].file.details; scans.push(scan); } } catch (e) { small(s, plain(e)); }
    done += n;
  }
  const count = { CT: 0, MR: 0 }, of = k => scans.filter(s => s.kind === k).length; for (const s of scans) { const word = s.kind === 'CT' ? 'CT scan' : 'MRI scan'; s.title = s.details?.series || (of(s.kind) > 1 ? `${word} ${++count[s.kind]}` : word); }
  tell(1, 'Done'); for (const s of ctx.kept) s.mem = null;
  // One line per file and reason.
  const once = new Set(), skipped = []; lost.forEach(([full, why]) => { const key = full + '\n' + why; if (once.has(key)) return; once.add(key); const name = base(full); skipped.push({ name: keepDetails ? name : shown(name, once.size, words, words.size > 300), why }); });
  if (!scans.length && !skipped.length && given.length) skipped.push({ name: 'These files', why: NOT });
  return { scans, skipped };
}

// The pictures in the other order: the body mirrored along the line it was stacked on. The one given stays as it was.
// A straight stack is mirrored cube by cube. In a tilted or leaning one every cube is looked up between others, which softens it a little; so the
// last one is remembered, and turning it over again gives back exactly what there was.
let turned = null;
export function reverse(scan) {
  const { dims, voxel, origin, series } = scan, [nx, ny, nz] = dims, axis = series?.axis ?? 1, out = (p, at) => ({ ...scan, ...p, labels: (scan.labels || []).map(l => l.at ? { ...l, at: at(l.at) } : l), reversed: !scan.reversed }), sums = p => [p.ct, p.mr, p.label].map(a => a ? crc32(a) : 0).join();
  const n = series?.across, along = series?.along, mid = origin.map((v, i) => v + dims[i] * voxel / 2), slant = triple(n) && triple(along) && Math.abs(dot(n, along) - 1) < 1e-3, turn = p => { const t = 2 * dot(p.map((v, i) => v - mid[i]), n); return p.map((v, i) => v - t * along[i]); }, mirror = p => p.map((v, i) => i === axis ? 2 * mid[i] - v : v);
  let far = 0; if (slant) for (let k = 0; k < 8; k++) { const p = mid.map((v, i) => v + (k >> i & 1 ? 1 : -1) * dims[i] * voxel / 2), a = turn(p), b = mirror(p); far = Math.max(far, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
  if (far < voxel / 2) {
    const flip = a => { if (!a) return null; const o = new Uint8Array(a.length); for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) { const from = ((axis === 2 ? nz - 1 - z : z) * ny + (axis === 1 ? ny - 1 - y : y)) * nx; if (axis) o.set(a.subarray(from, from + nx), i); else for (let x = 0; x < nx; x++) o[i + x] = a[from + nx - 1 - x]; i += nx; } return o; };
    return out({ ct: flip(scan.ct), mr: flip(scan.mr), label: flip(scan.label) }, mirror);
  }
  if (turned && scan.reversed !== turned.reversed && turned.sums === sums(scan) && turned.dims.join() === dims.join()) { const { ct, mr, label } = turned; return out({ ct: ct && ct.slice(), mr: mr && mr.slice(), label: label && label.slice() }, turn); }
  const step = [0, 1, 2].map(i => (i ? 0 : 1) - 2 * n[0] * along[i]), row = nx * ny;
  const look = (a, whole) => { // whole: part numbers, which can't be mixed
    if (!a) return null; const o = new Uint8Array(a.length);
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
      const [px, py, pz] = turn([0, y, z].map((v, k) => origin[k] + (v + 0.5) * voxel)).map((v, k) => (v - origin[k]) / voxel - 0.5);
      for (let x = 0; x < nx; x++, i++) {
        let u = px + x * step[0], v = py + x * step[1], w = pz + x * step[2]; if (!(u >= -0.5 && v >= -0.5 && w >= -0.5 && u <= nx - 0.5 && v <= ny - 0.5 && w <= nz - 0.5)) continue;
        u = u < 0 ? 0 : u > nx - 1 ? nx - 1 : u; v = v < 0 ? 0 : v > ny - 1 ? ny - 1 : v; w = w < 0 ? 0 : w > nz - 1 ? nz - 1 : w; if (whole) { o[i] = a[(Math.round(w) * ny + Math.round(v)) * nx + Math.round(u)]; continue; }
        const U = u | 0, V = v | 0, W = w | 0, e = u - U, f = v - V, g = w - W, q = (W * ny + V) * nx + U, dx = U < nx - 1 ? 1 : 0, dy = V < ny - 1 ? nx : 0, dz = W < nz - 1 ? row : 0;
        const near = (a[q] * (1 - e) + a[q + dx] * e) * (1 - f) + (a[q + dy] * (1 - e) + a[q + dy + dx] * e) * f, q2 = q + dz, next = (a[q2] * (1 - e) + a[q2 + dx] * e) * (1 - f) + (a[q2 + dy] * (1 - e) + a[q2 + dy + dx] * e) * f; o[i] = near + (next - near) * g + 0.5;
      }
    }
    return o;
  };
  const done = out({ ct: look(scan.ct), mr: look(scan.mr), label: look(scan.label, true) }, turn); turned = { ct: scan.ct, mr: scan.mr, label: scan.label, dims, reversed: scan.reversed, sums: sums(done) }; return done;
}

// The same as readScans, off the main thread, so the page keeps moving. `signal` stops it. Without workers it runs here.
export function readScansInWorker(files, { progress, signal, ...options } = {}) {
  const list = Array.from(files || [], f => f?.webkitRelativePath ? { name: f.webkitRelativePath, blob: f } : f), stopped = () => Object.assign(new Error('Stopped.'), { name: 'AbortError' });
  if (signal?.aborted) return Promise.reject(stopped());
  let w; try { w = new Worker(new URL('./dicom-worker.js', import.meta.url), { type: 'module' }); } catch { return readScans(list, { ...options, progress }); }
  return new Promise((yes, no) => {
    let heard = false; const end = () => { w.terminate(); signal?.removeEventListener('abort', halt); }, halt = () => { end(); no(stopped()); }; signal?.addEventListener('abort', halt);
    w.onmessage = ({ data }) => { heard = true; if (data.type === 'progress') { try { progress?.(data.value, data.text); } catch {} } else if (data.type === 'done') { end(); yes(data.result); } else if (data.type === 'error') { end(); no(new Error(data.why)); } };
    // a worker that never started: do the work here. One that died half-way most likely ran out of memory.
    w.onerror = e => { e.preventDefault?.(); end(); if (heard) no(new Error('Reading stopped half-way, most likely because the phone ran out of memory. Choose fewer files.')); else readScans(list, { ...options, progress }).then(yes, no); };
    w.postMessage({ type: 'read', files: list, options });
  });
}
