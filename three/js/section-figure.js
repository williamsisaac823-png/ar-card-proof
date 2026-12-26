// The three bodies with an outside of their own, the man, the woman and the heart: what the cutting page has to know about them. Pure: no page, no three.js. Tested in tools/section/figure.test.mjs.
import { valuesOf, toByte } from './values.js';

// a scan, or its line in vol/index.json -> the id of the model that is its outside, or null. Only with a model the look "Real" is offered.
export const bodyOf = s => s?.person || (s?.id === 'heart' ? 'heart' : null);
export const isArea = s => !!s?.person && s.id !== s.person; // the head, the chest... of a person: the model reaches over the edge of the scan
// The name of a look, as a key of the word table. The man, the woman and the heart have a look "Real" of their own, and the older "Real tissue" beside it would leave a beginner guessing: so there it is called what it shows,
// the muscles of a person (skin and fat are away, see below) and the tissue of the heart. scan: one that is offered Real, or null.
export const lookName = (style, scan) => style !== 'tissue' || !bodyOf(scan) ? 'st_' + style : scan.person ? 'st_tissue_person' : 'st_tissue_heart';

// ---------- never bare: the one place that says what the older looks may show of a person ----------
// The scans of the two people know no clothes. A look that draws them solid leaves out the skin, the fat and what lies outside under the clothes, and shows a figure of muscles and bones.
// Whoever draws a scan with `person` in the older looks asks covered(). section-body.js does, for everything the page draws.
const UNDER = /\b(penis|glans|foreskin|prepuce|scrot\w*|test(is|es|icles?)|epididym\w*|vulva\w*|labi(a|um)-(maj|min)\w*|clitor\w*|mons-pubis|vestib\w*-of-the-vagina|corpus-(cavernosum|spongiosum)|mammary\w*|milk-ducts?|breasts?|nipples?|areola\w*)\b/;
export const bareParts = scan => new Set(!scan?.person ? [] : (scan.labels || []).filter(l => l.group === 'skin' || l.group === 'fat' || UNDER.test(l.id || '')).map(l => l.i));

// Would this colour table draw the skin as something solid? table: 256 times r g b opacity, the opacity for one millimetre. The way in: from air to skin over 4 mm, 3 mm of skin, over 4 mm into 8 mm of fat.
const skin = valuesOf({ group: 'skin', id: 'skin' }), fat = valuesOf({ group: 'fat', id: 'fat' }), EDGE = 4;
export function solidSkin(table, channel = 'ct') {
  if (!table) return true; const s = skin[channel === 'mr' ? 'mr' : 'ct'], f = fat[channel === 'mr' ? 'mr' : 'ct']; let clear = 1; const go = (v, mm) => { clear *= (1 - Math.min(0.996, table[Math.round(v) * 4 + 3] / 255)) ** mm; };
  for (let k = 0; k < 64; k++) go(s * (k + 0.5) / 64, EDGE / 64); go(s, 3); for (let k = 0; k < 64; k++) go(s + (f - s) * (k + 0.5) / 64, EDGE / 64); go(f, 8); return clear < 0.6;
}
const CLEAR = ['glow', 'grey']; // looks that are glass from outside. Every other one counts as solid, also one that is added later
const solidLook = o => o.style ? !CLEAR.includes(o.style) : solidSkin(o.table, o.channel);
// what the student has hidden, and what this look must not show. o: { style, from (while one look fades into the next), channel, table } -> a new Set
export function covered(scan, o, hide) {
  const all = new Set(hide || []); if (scan?.person && (solidLook(o) || o.from !== undefined && solidLook({ ...o, style: o.from }))) for (const i of bareParts(scan)) all.add(i); return all;
}

// ---------- questions to a scan that only says which part is where ----------
// The byte a CT and an MRI would show for each part number: the small flat views and the curve behind the window slider need no planes of their own.
const known = new WeakMap();
export function bytesOf(scan) {
  let t = known.get(scan); if (t) return t; t = { ct: new Uint8Array(256).fill(toByte(-1024)), mr: new Uint8Array(256) }; for (const l of scan.labels || []) if (l.i > 0 && l.i < 256) { const v = valuesOf(l); t.ct[l.i] = v.ct; t.mr[l.i] = v.mr; } known.set(scan, t); return t;
}
export const channelsOf = scan => scan.ct || scan.mr ? ['ct', 'mr'].filter(c => scan[c]) : scan.label ? ['ct', 'mr'] : [];
// how often each value comes, as histogram() of tf.js gives it for a plane
export function spreadOf(scan, channel) { const t = bytesOf(scan)[channel], n = new Float64Array(256), out = new Float32Array(256), a = scan.label; for (let i = 0; i < a.length; i++) n[a[i]]++; for (let i = 0; i < 256; i++) out[t[i]] += n[i] / a.length; return out; }

// A flat picture of the parts on a plane, the same answer as slice() of volume.js: seen from the side that n points to, pixel (i, j) lies at o + u * (i + .5) * cm + v * (j + .5) * cm.
// colours: 256 times r g b a. Vectors come and go as { x, y, z }; make(x, y, z) builds the ones of the answer.
export function slicePlane(scan, colours, n, d, up, w, h, out, make) {
  const [X, Y, Z] = scan.dims, vx = scan.voxel, S = scan.dims.map(k => k * vx), O = scan.origin, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(k => k / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const N = unit([n.x, n.y, n.z]), off = a => a.map((k, i) => k - N[i] * dot(a, N)); let v = off([up.x, up.y, up.z]); if (dot(v, v) < 1e-9) v = off(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]); v = unit(v).map(k => -k); const u = unit(cross(N, v)), ext = a => Math.abs(a[0]) * S[0] + Math.abs(a[1]) * S[1] + Math.abs(a[2]) * S[2];
  const cm = Math.max(ext(u) / w, ext(v) / h), mid = O.map((k, i) => k + S[i] / 2), far = d - dot(mid, N), o = mid.map((k, i) => k + N[i] * far - u[i] * w * cm / 2 - v[i] * h * cm / 2), data = out?.length === w * h * 4 ? out : new Uint8ClampedArray(w * h * 4), k = cm / vx, [ox, oy, oz] = o.map((q, i) => (q - O[i]) / vx);
  for (let j = 0, i = 0; j < h; j++) for (let q = 0; q < w; q++, i += 4) { const a = (q + 0.5) * k, b = (j + 0.5) * k, x = Math.floor(ox + u[0] * a + v[0] * b), y = Math.floor(oy + u[1] * a + v[1] * b), z = Math.floor(oz + u[2] * a + v[2] * b), l = x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z ? 0 : scan.label[(z * Y + y) * X + x], c = l * 4; data[i] = colours[c]; data[i + 1] = colours[c + 1]; data[i + 2] = colours[c + 2]; data[i + 3] = l ? colours[c + 3] : 0; }
  return { data, w, h, u: make(...u), v: make(...v), o: make(...o), cm };
}

// ---------- the heart: which pieces of the model belong to a part of its scan. They go when the part is hidden, so that hiding also shows from outside ----------
const PIECES = { 'right-atrium': ['right-atrium', 'right-auricle'], 'left-atrium': ['left-atrium', 'left-auricle'], 'ascending-aorta': ['ascending-aorta', 'aortic-arch', 'arch-branches', 'ligamentum-arteriosum'], 'pulmonary-trunk': ['pulmonary-trunk', 'pulmonary-arteries'], 'coronary-arteries': ['right-coronary-artery', 'left-coronary-artery', 'anterior-interventricular-artery', 'circumflex-artery', 'right-marginal-artery', 'posterior-interventricular-artery'] };
export const piecesOf = id => PIECES[id] || [id];
export const partOfPiece = (scan, piece) => (scan.labels || []).find(l => piecesOf(l.id).includes(piece))?.i || 0;
