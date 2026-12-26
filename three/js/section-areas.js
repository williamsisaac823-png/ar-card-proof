// The areas of a person (the whole body, the head, the chest ...), the blood in the heart, and the way the view flies from one place of a body to another. Pure: no page, no three.js. Tested in tools/section/areas.test.mjs.
import { bodyOf, isArea } from './section-figure.js';

// The row under a person, in this order. The scans are called <person> and <person>-<area>; only those in the list (vol/index.json) come into the row.
export const AREAS = ['whole', 'head', 'chest', 'belly', 'hand', 'knee'];
export const areaOf = s => !s?.person ? null : s.id === s.person ? 'whole' : s.id.startsWith(s.person + '-') ? s.id.slice(s.person.length + 1) : null;
// list: the lines of vol/index.json, scan: the one on show -> [{ id, area }]. Nothing to choose from: []
export function areasOf(list, scan) {
  if (!scan?.person) return []; const all = (list || []).filter(s => s.person === scan.person).map(s => ({ id: s.id, area: areaOf(s) })).filter(a => AREAS.includes(a.area)).sort((a, b) => AREAS.indexOf(a.area) - AREAS.indexOf(b.area)); return all.length > 1 ? all : [];
}
// Find looks for a part in the whole person, wherever the student is: what is not in the scan on show, with the place that shows it. Parts of the whole body are looked at there; the small ones that only a closer scan has, in the area
// where they lie furthest from the edge of the picture (the gallbladder: belly, although the chest has a piece of it too). -> [{ id, area, labels }], the whole body first, no part twice
export function elsewhere(list, scan) {
  const here = new Set((scan?.labels || []).map(l => l.id)), best = new Map(), of = areasOf(list, scan).filter(a => a.id !== scan.id).map(a => ({ ...a, s: list.find(s => s.id === a.id) })), room = (s, at) => Math.min(...at.map((v, i) => { const long = s.dims[i] * s.voxel, d = v - s.origin[i]; return Math.min(d, long - d); }));
  for (const { id, area, s } of of) for (const l of s.labels || []) { if (here.has(l.id)) continue; const r = area === 'whole' ? Infinity : room(s, l.at), was = best.get(l.id); if (!was || r > was.r) best.set(l.id, { id, r }); }
  return of.map(({ id, area, s }) => ({ id, area, labels: (s.labels || []).filter(l => best.get(l.id)?.id === id) })).filter(a => a.labels.length);
}
// The name of a body: the man, the woman and the heart are named in the student's language, with the area behind it. Every other title is shown as it stands in the list. t: the word table
export function titleOf(s, t) { const b = bodyOf(s), a = areaOf(s); return !b ? s.title : t('b_' + b) + (!a || a === 'whole' ? '' : ` · ${AREAS.includes(a) ? t('a_' + a) : s.title}`); }
// Every built-in body then says its name and its line in the language of the page, everywhere, also after a change of language: the lines of the list and the open scan answer title and about anew each time.
const STUDY = ['head', 'chest', 'belly', 'knee', 'hand', 'body']; // the older models: a name and a line of their own, the simple names are those of the areas
export function speak(s, t) {
  const b = bodyOf(s), m = !b && s.kind === 'model' && !s.own && STUDY.includes(s.id) ? s.id : null; if (!b && !m) return s; s.plain ||= { title: s.title, about: s.about }; const get = (k, f) => Object.defineProperty(s, k, { get: f, enumerable: true, configurable: true }); get('title', () => m ? t((['belly', 'body'].includes(m) ? 'm_' : 'a_') + m) : titleOf({ id: s.id, person: s.person, title: s.plain.title }, t)); get('about', () => t(m ? 'ab_m_' + m : isArea(s) ? 'ab_area' : 'ab_' + b)); return s;
}
// The place of a body in the strip of small pictures for the list (img/section-new.webp, made by tools/section/section-page.mjs --previews=new).
export const TILES = ['man', 'woman', 'heart'];
// The parts that go when the heart is shown without its blood: their numbers, or [] when the scan has none.
export const bloodOf = scan => (scan?.labels || []).filter(l => /^blood(-|$)/.test(l.id || '') && scan.id === 'heart').map(l => l.i);

// ---------- the flight ----------
// A view is { x, y, w }: the spot in the middle of the picture and how much of the body the picture shows, all in cm. flight(a, b) is the calmest way from one to the other: going far it rises first and comes down again,
// so the body never rushes past (the way of J. van Wijk and W. Nuij, 2003). -> at(k) for k from 0 to 1, with at.long: how far it is, for the eye. A trip of at.long * 300 ms looks unhurried.
const R = 1.35;
export function flight(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), mix = (x, y, k) => x + (y - x) * k; let at, long;
  if (d < 1e-3 * Math.min(a.w, b.w)) { const s = Math.log(b.w / a.w); long = Math.abs(s) / R; at = k => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: a.w * Math.exp(k * s) }); }
  else {
    const g = R ** 4 * d * d, turn = w => (b.w * b.w - a.w * a.w + w * g) / (2 * (w > 0 ? a.w : b.w) * R * R * d), r0 = -Math.asinh(turn(1)), r1 = -Math.asinh(turn(-1)); long = (r1 - r0) / R;
    at = k => { if (k <= 0) return { ...a }; if (k >= 1) return { ...b }; const r = R * k * long + r0, u = a.w / (R * R * d) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0)); return { x: a.x + u * dx, y: a.y + u * dy, w: a.w * Math.cosh(r0) / Math.cosh(r) }; };
  }
  return Object.assign(at, { long });
}
