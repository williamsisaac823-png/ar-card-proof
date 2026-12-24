// Colours for a scan: the ready-made presets, the table the renderer reads, the preset editor with undo, and what the page remembers.
// Pure, no page. Tested in node by tools/section/tf.test.mjs.
//
// A preset: { id, name, group: 'CT'|'MRI'|'Classic'|'Yours', channel: 'ct'|'mr', window: [lo, hi], points: [[hu, alpha]...], colours: [[hu, '#rrggbb']...] }
//   hu      Hounsfield units for CT (air -1000, water 0, bone from about 200); the plain 0..255 brightness for MR
//   alpha   0..1, how much 0.1 cm of it hides what is behind
//   Points and colours lie inside the window, in order, never two on one spot. Before the first and after the last one the end value goes on.
//   The window is a frame the curve hangs in: moving or stretching the window moves and stretches the curve with it.

// The lowest and highest value of each channel.
export const RANGE = Object.freeze({ ct: Object.freeze([-1024, 3056]), mr: Object.freeze([0, 255]) });
const NARROWEST = { ct: 32, mr: 2 }, GAP = 1, MOST = 32; // the smallest window (two byte steps); the nearest two points may be dragged; the most points
const GROUPS = ['CT', 'MRI', 'Classic', 'Yours'], ok = Number.isFinite, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), copy = v => JSON.parse(JSON.stringify(v));

// toHU(byte) -> HU of a CT byte.   toByte(hu) -> the nearest byte, 0..255.
export const toHU = v => v * 16 - 1024;
export const toByte = hu => clamp(Math.round((hu + 1024) / 16), 0, 255);

const hexOf = c => { if (typeof c !== 'string') return null; const s = c.trim().toLowerCase(); return /^#[0-9a-f]{6}$/.test(s) ? s : /^#[0-9a-f]{3}$/.test(s) ? '#' + [...s.slice(1)].map(x => x + x).join('') : null; };
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = rgb => '#' + rgb.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const nameOf = s => (typeof s === 'string' ? s : '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40).trim() || 'No name';

// a window inside the channel's range, the right way round and not too narrow, or null
function frame(lo, hi, channel) {
  if (!ok(lo) || !ok(hi)) return null; const [a, b] = RANGE[channel], least = NARROWEST[channel]; if (lo > hi) [lo, hi] = [hi, lo];
  lo = clamp(lo, a, b); hi = clamp(hi, a, b); if (hi - lo < least) { hi = Math.min(b, lo + least); lo = hi - least; } return [lo, hi];
}
// the same curve hung in another window
function carry(p, w) {
  const [a, b] = p.window, k = (w[1] - w[0]) / (b - a), go = ([hu, v]) => [clamp(w[0] + (hu - a) * k, w[0], w[1]), v];
  return { ...p, window: [...w], points: p.points.map(go), colours: p.colours.map(go) };
}
// between the two neighbours of hu in a sorted list: [left, right, share]
function between(list, hu) {
  let i = 0; while (i < list.length && list[i][0] <= hu) i++; if (!i) return [list[0], list[0], 0]; if (i === list.length) return [list[i - 1], list[i - 1], 0];
  return [list[i - 1], list[i], (hu - list[i - 1][0]) / (list[i][0] - list[i - 1][0])];
}
// alphaAt(preset, hu) -> 0..1, the opacity curve.   colourAt(preset, hu) -> [r, g, b], 0..255 (not rounded). For drawing the editor.
export const alphaAt = (p, hu) => { const [a, b, k] = between(p.points, hu); return a[1] + (b[1] - a[1]) * k; };
export const colourAt = (p, hu) => { const [a, b, k] = between(p.colours, hu), x = rgbOf(a[1]), y = rgbOf(b[1]); return x.map((v, i) => v + (y[i] - v) * k); };

// clean(anything) -> a sound preset (a copy), or null if it cannot be one. For everything that comes from outside; the store and the editor use it themselves.
export function clean(p) {
  if (!p || typeof p !== 'object' || !Array.isArray(p.points) || !Array.isArray(p.colours)) return null; const channel = p.channel === 'mr' ? 'mr' : 'ct', [a, b] = RANGE[channel];
  const tidy = (list, value) => { const m = new Map(); for (const e of list.slice(0, 1000)) { const v = Array.isArray(e) && ok(e[0]) ? value(e[1]) : null; if (v !== null) m.set(clamp(e[0], a, b), v); } return [...m].sort((x, y) => x[0] - y[0]).slice(0, MOST); };
  const points = tidy(p.points, v => ok(v) ? clamp(v, 0, 1) : null), colours = tidy(p.colours, hexOf); if (!points.length || !colours.length) return null;
  const at = [...points, ...colours].map(e => e[0]), w = Array.isArray(p.window) && frame(p.window[0], p.window[1], channel) || [Infinity, -Infinity]; // the window grows to hold what is in it
  return { id: typeof p.id === 'string' ? p.id.slice(0, 60) : '', name: nameOf(p.name), group: GROUPS.includes(p.group) ? p.group : 'Yours', channel, window: frame(Math.min(w[0], ...at), Math.max(w[1], ...at), channel), points, colours };
}

// table(preset, windowOverride?) -> Uint8Array(1024): straight rgba for each byte value 0..255, for vol.look({ lut: { table } }).
// windowOverride = [lo, hi] from the window slider: use this and leave preset.window alone, then "reset" is simply no override.
export function table(preset, windowOverride) {
  let p = clean(preset); const out = new Uint8Array(1024); if (!p) return out; const w = Array.isArray(windowOverride) && frame(windowOverride[0], windowOverride[1], p.channel); if (w) p = carry(p, w);
  for (let i = 0; i < 256; i++) { const hu = p.channel === 'ct' ? toHU(i) : i, c = colourAt(p, hu); for (let k = 0; k < 3; k++) out[4 * i + k] = Math.round(c[k]); out[4 * i + 3] = Math.round(255 * alphaAt(p, hu)); }
  return out;
}

// histogram(plane) -> Float32Array(256): the share of the cubes with each byte value (adds up to 1; all 0 without a plane). Goes to editor.fit() and bars().
export function histogram(plane) {
  const n = new Float64Array(256), out = new Float32Array(256); if (!plane?.length) return out; for (let i = 0; i < plane.length; i++) n[plane[i]]++; for (let i = 0; i < 256; i++) out[i] = n[i] / plane.length; return out;
}
const airTo = channel => channel === 'mr' ? 1 : 8; // the first byte value that is not air: brightness 1, or about -900 HU
// bars(histogram, channel) -> Float32Array(256), heights 0..1 to draw behind the curve: air left out, small amounts lifted so that they can be seen.
export function bars(h, channel = 'ct') { const out = new Float32Array(256); let top = 0; for (let i = airTo(channel); i < 256; i++) top = Math.max(top, h?.[i] || 0); if (top) for (let i = airTo(channel); i < 256; i++) out[i] = Math.sqrt((h[i] || 0) / top); return out; }

// forChannel(preset, 'ct'|'mr') -> the preset on that channel. The classic looks are made for CT: use this to put them on an MRI scan.
const EVERYDAY = { ct: [-200, 1000], mr: [20, 230] };
export function forChannel(preset, channel) {
  const p = clean(preset); if (!p || p.channel === channel || !RANGE[channel]) return p; const [a, b] = EVERYDAY[p.channel], [c, d] = EVERYDAY[channel], go = v => c + (v - a) * (d - c) / (b - a);
  return { ...carry(p, frame(go(p.window[0]), go(p.window[1]), channel)), channel };
}

// ---- the presets
const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const make = (id, name, group, channel, points, colours) => ({ id, name, group, channel, window: [points[0][0], points.at(-1)[0]], points, colours });
// a classic look: nine colours worked out by a formula of t = 0..1, on one gentle curve
const classic = (id, name, f) => { const [lo, hi] = [-200, 1000], at = t => lo + (hi - lo) * t; return make(id, name, 'Classic', 'ct', [[lo, 0], [at(0.15), 0.03], [at(0.45), 0.18], [hi, 0.7]], Array.from({ length: 9 }, (_, i) => [at(i / 8), toHex(f(i / 8).map(v => 255 * clamp(v, 0, 1)))])); };
const hue = t => { const h = 4 * (1 - t); return [clamp(2 - h, 0, 1), clamp(h < 2 ? h : 4 - h, 0, 1), clamp(h - 2, 0, 1)]; }; // blue, cyan, green, yellow, red
// violet over teal to straw yellow, in even steps of lightness (OKLCH turned into screen colours)
const dusk = t => {
  const L = 0.27 + 0.63 * t, C = 0.12 + 0.03 * t, h = (305 - 200 * t) * Math.PI / 180, a = C * Math.cos(h), b = C * Math.sin(h);
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map(v => v ** 3);
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(v => v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * v ** (1 / 2.4) - 0.055);
};

// The ready-made looks, in the order to show them. Read only: the editor and the store make copies.
export const PRESETS = freeze([
  make('bone', 'Bone', 'CT', 'ct', [[150, 0], [300, 0.05], [700, 0.25], [1800, 0.7]], [[150, '#8a4b32'], [350, '#d9b38c'], [800, '#efe3cb'], [1800, '#ffffff']]),
  make('bone-solid', 'Bone, solid', 'CT', 'ct', [[180, 0], [280, 0.85], [1800, 1]], [[180, '#b98d68'], [500, '#e4d3b4'], [1200, '#f4ecdc'], [1800, '#ffffff']]),
  make('soft-tissue', 'Soft tissue', 'CT', 'ct', [[-160, 0], [-60, 0.03], [40, 0.16], [240, 0.45]], [[-160, '#6e4a2c'], [-60, '#dcb566'], [40, '#b4574a'], [240, '#f3e0cf']]),
  make('muscle', 'Muscle', 'CT', 'ct', [[-20, 0], [20, 0.06], [55, 0.4], [150, 0.5]], [[-20, '#5a1f1c'], [55, '#a83c34'], [100, '#cf6f5e'], [150, '#efc9b4']]),
  make('vessels', 'Vessels', 'CT', 'ct', [[130, 0], [220, 0.2], [350, 0.55], [700, 0.6]], [[130, '#7c1414'], [250, '#d8362d'], [450, '#f29a72'], [700, '#fbeedd']]),
  make('lungs', 'Lungs', 'CT', 'ct', [[-960, 0], [-850, 0.03], [-650, 0.1], [-450, 0.05], [-300, 0]], [[-960, '#1d3d5c'], [-800, '#4f8fb8'], [-600, '#a9d3e2'], [-300, '#f4d9cf']]),
  make('skin', 'Skin', 'CT', 'ct', [[-500, 0], [-250, 0.35], [-100, 0.85], [100, 0.95]], [[-500, '#a86a4e'], [-150, '#d9a07e'], [100, '#f0c9ab']]),
  make('teeth', 'Teeth', 'CT', 'ct', [[1300, 0], [1700, 0.15], [2200, 0.7], [3000, 1]], [[1300, '#c9a878'], [1900, '#efe2c2'], [2500, '#fdfaf0'], [3000, '#ffffff']]),
  make('mri-grey', 'MRI grey', 'MRI', 'mr', [[12, 0], [50, 0.05], [130, 0.25], [240, 0.6]], [[12, '#050506'], [240, '#fbfaf6']]),
  make('mri-brain', 'MRI brain', 'MRI', 'mr', [[40, 0], [80, 0.05], [130, 0.4], [230, 0.6]], [[40, '#3b1c24'], [100, '#a4606a'], [150, '#e2aba4'], [230, '#fff3e6']]),
  make('mri-fluid', 'MRI bright parts', 'MRI', 'mr', [[120, 0], [170, 0.08], [215, 0.5], [250, 0.8]], [[120, '#12304f'], [180, '#3f8fc4'], [220, '#a5e0ee'], [250, '#ffffff']]),
  classic('grey', 'Grey', t => [t, t, t]),
  classic('inverted-grey', 'Grey, inverted', t => [1 - t, 1 - t, 1 - t]),
  classic('hot', 'Hot', t => [0.06 + 2.6 * t, 2.6 * t - 0.9, 2.8 * t - 1.8]),
  classic('ice', 'Ice', t => [2.4 * t - 1.4, 1.5 * t - 0.3, 0.12 + 1.6 * t]),
  classic('rainbow', 'Rainbow', hue),
  classic('dusk', 'Dusk', dusk),
]);

// ---- the editor
// createEditor(preset) -> one editing session on a copy. The Cancel button simply drops it; Done saves editor.value.
// `i` is a place in value.points or value.colours, counted from 0; it never changes during a drag, because points cannot pass each other.
// A drag, a held stepper button or a colour picker that sends many changes: begin() ... many calls ... end(). That is one undo step. Without begin() every call that changes something is a step.
export function createEditor(preset) {
  let now = clean(preset); if (!now) throw new TypeError('not a preset'); const first = JSON.stringify(now); let past = [], future = [], open = null, selected = 0; // past and future hold JSON
  const state = () => JSON.stringify(now);
  const settle = was => { if (was !== state()) { past.push(was); if (past.length > 200) past.shift(); future = []; } };
  const end = () => { if (open === null) return; const was = open; open = null; settle(was); };
  const change = f => { if (open !== null) f(); else { const was = state(); f(); settle(was); } };
  const load = s => { now = JSON.parse(s); selected = clamp(selected, 0, now.colours.length - 1); };
  const has = (list, i) => Number.isInteger(i) && i >= 0 && i < list.length;
  // where element i may go: not nearer than GAP to its neighbours, not out of the window. In a squeezed curve it may at least stay where it is.
  const place = (list, i, hu) => { const at = list[i][0], lo = i ? Math.min(at, list[i - 1][0] + GAP) : now.window[0], hi = i < list.length - 1 ? Math.max(at, list[i + 1][0] - GAP) : now.window[1]; return clamp(hu, lo, hi); };
  const insert = (list, hu, value) => {
    if (!ok(hu) || list.length >= MOST) return -1; hu = clamp(hu, ...now.window); if (list.some(e => Math.abs(e[0] - hu) < GAP)) return -1;
    const v = value(hu); if (v === null) return -1; let i = list.findIndex(e => e[0] > hu); if (i < 0) i = list.length; change(() => list.splice(i, 0, [hu, v])); return i;
  };
  return {
    get value() { return copy(now); },                                                         // the preset as it is now (a copy)
    get canUndo() { return past.length > 0 || (open !== null && open !== state()); }, get canRedo() { return future.length > 0; }, // for greying out the buttons
    get changed() { return state() !== first; },                                               // anything different from the start: ask before Cancel
    get selected() { return selected; },                                                       // the colour being edited, a place in value.colours
    begin() { end(); open = state(); },                                                        // a finger goes down
    end,                                                                                       // it is lifted: everything since begin() is one step
    cancel() { if (open !== null) { const was = open; open = null; load(was); } },             // the drag was broken off: back to begin()
    undo() { end(); if (!past.length) return false; future.push(state()); load(past.pop()); return true; }, // true if something changed
    redo() { end(); if (!future.length) return false; past.push(state()); load(future.pop()); return true; },
    addPoint(hu, alpha) { return insert(now.points, hu, x => alpha === undefined ? alphaAt(now, x) : ok(alpha) ? clamp(alpha, 0, 1) : null); }, // -> its place, or -1 if there is no room. Without alpha it lands on the curve
    // -> [hu, alpha] where it really went (stopped by its neighbours and the window), or null. Leave alpha out to keep it.
    movePoint(i, hu, alpha) { const l = now.points; if (!has(l, i) || !ok(hu)) return null; const a = ok(alpha) ? clamp(alpha, 0, 1) : l[i][1], x = place(l, i, hu); change(() => { l[i] = [x, a]; }); return [...l[i]]; },
    removePoint(i) { const l = now.points; if (!has(l, i) || l.length <= 2) return false; change(() => l.splice(i, 1)); return true; }, // two always stay
    addColour(hu, hex) { const i = insert(now.colours, hu, x => hex === undefined ? toHex(colourAt(now, x)) : hexOf(hex)); if (i >= 0) selected = i; return i; }, // -> its place (now selected), or -1. Without hex it takes the colour that is there
    moveColour(i, hu) { const l = now.colours; if (!has(l, i) || !ok(hu)) return null; const x = place(l, i, hu); change(() => { l[i] = [x, l[i][1]]; }); return [...l[i]]; }, // -> [hu, hex] or null
    setColour(i, hex) { const l = now.colours, c = hexOf(hex); if (!has(l, i) || !c) return false; change(() => { l[i] = [l[i][0], c]; }); return true; },
    removeColour(i) { const l = now.colours; if (!has(l, i) || l.length <= 1) return false; change(() => l.splice(i, 1)); if (selected > i || selected >= l.length) selected--; return true; }, // one always stays
    select(i) { if (has(now.colours, i)) selected = i; return selected; },                     // a tap on a colour
    step(by) { const n = now.colours.length; selected = ((selected + Math.sign(by || 0)) % n + n) % n; return selected; }, // the next (+1) or previous (-1) colour, round and round
    // -> the window as it became (right way round, inside RANGE, at least 32 HU or 2 brightness steps wide), or null. The curve moves with it.
    setWindow(lo, hi) { const w = frame(lo, hi, now.channel); if (!w) return null; change(() => { now = carry(now, w); }); return [...w]; },
    // The Fit button: the window goes to where the scan has something (without air and the last 1% at each end). -> the window, or null if the scan is empty.
    fit(h) {
      if (!h || h.length < 256) return null; const from = airTo(now.channel), hu = v => now.channel === 'ct' ? toHU(v) : v; let sum = 0; for (let i = from; i < 256; i++) sum += h[i]; if (!(sum > 0)) return null;
      let run = 0, lo = -1, hi = from; for (let i = from; i < 256; i++) { run += h[i]; if (lo < 0 && run >= sum * 0.01) lo = i; if (run >= sum * 0.99) { hi = i; break; } } return this.setWindow(hu(Math.max(lo, from)), hu(hi));
    },
    rename(name) { const n = nameOf(name); change(() => { now.name = n; }); return n; },       // -> the name as kept: one line, at most 40 letters. Put it on the page with textContent
  };
}

// ---- what the page remembers
// The orders of the library: { id, name }, name for the menu.
export const SORTS = freeze([{ id: 'own', name: 'As listed' }, { id: 'name', name: 'Name' }, { id: 'newest', name: 'Newest first' }, { id: 'kind', name: 'Kind' }, { id: 'size', name: 'Biggest first' }]);
// sortScans(list, sort) -> a new sorted list. Reads title, kind, bytes and added (a time in ms; built-in scans have none and come last). Equal ones keep their order.
export function sortScans(list, sort) {
  const text = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'en', { numeric: true, sensitivity: 'base' }), l = Array.isArray(list) ? [...list] : [];
  const by = { name: (a, b) => text(a.title, b.title), newest: (a, b) => (b.added || 0) - (a.added || 0), kind: (a, b) => text(a.kind, b.kind) || text(a.title, b.title), size: (a, b) => (b.bytes || 0) - (a.bytes || 0) }; return Object.hasOwn(by, sort) ? l.sort(by[sort]) : l;
}
// The settings and what they start as. sensitivity 0.3..3 (pinchToSlide's gain), quality 0|1|2 (vol.look), removeDetails = take personal details off on import, welcomed = the welcome screen was seen.
export const SETTINGS = freeze({ sensitivity: 1, removeDetails: true, quality: 1, shadows: true, tips: true, welcomed: false });
const setting = (name, v) => { if (!Object.hasOwn(SETTINGS, name) || typeof v !== typeof SETTINGS[name] || (typeof v === 'number' && !ok(v))) return null; return name === 'sensitivity' ? clamp(v, 0.3, 3) : name === 'quality' ? clamp(Math.round(v), 0, 2) : v; };
const KEY = 'sections.v1', OWN = 100, SCANS = 200, RECENT = 5;

// createStore(storage) -> own presets, recents, the preset of each scan, sort and settings. storage = localStorage, or better () => localStorage, because just naming it can throw.
// It always works for this visit. If saving fails, `problem` says 'full' or 'blocked' (say so on the page); the last good save stays. Everything handed out is a copy.
export function createStore(storage) {
  let disk = null, problem = null; try { disk = typeof storage === 'function' ? storage() : storage; } catch { disk = null; }
  const builtIn = id => PRESETS.find(p => p.id === id), own = [], scans = new Map(), settings = { ...SETTINGS }; let recent = [], sort = 'own', next = 1;
  const find = id => builtIn(id) || own.find(p => p.id === id) || null, number = id => /^mine-\d{1,9}$/.test(id) ? +id.slice(5) : 0;
  // read what is there, piece by piece: a broken piece is left out, the rest is kept
  let r = null; try { r = JSON.parse(disk.getItem(KEY)); } catch { /* nothing readable */ } const list = v => Array.isArray(v) ? v : []; if (!r || typeof r !== 'object') r = {};
  for (const v of list(r.own)) { const p = clean(v); if (p && number(p.id) && !find(p.id) && own.length < OWN) { own.push({ ...p, group: 'Yours' }); next = Math.max(next, number(p.id) + 1); } }
  if (Number.isSafeInteger(r.next)) next = Math.max(next, r.next);
  recent = [...new Set(list(r.recent))].filter(find).slice(0, RECENT); for (const e of list(r.scans).slice(-SCANS)) if (Array.isArray(e) && typeof e[0] === 'string' && find(e[1])) scans.set(e[0], e[1]);
  if (SORTS.some(s => s.id === r.sort)) sort = r.sort; for (const k of Object.keys(SETTINGS)) { const v = r.settings && typeof r.settings === 'object' && Object.hasOwn(r.settings, k) ? setting(k, r.settings[k]) : null; if (v !== null) settings[k] = v; }

  const keep = () => {
    try { disk.setItem(KEY, JSON.stringify({ own, recent, scans: [...scans], sort, settings, next })); problem = null; }
    catch (e) { problem = /quota/i.test(`${e?.name} ${e?.message}`) || e?.code === 22 ? 'full' : 'blocked'; }
  };
  return {
    get problem() { return problem; },                                                         // null | 'full' | 'blocked', as of the last save
    presets() { return copy([...PRESETS, ...own]); }, own() { return copy(own); },              // all of them; only the student's own
    get(id) { const p = find(id); return p ? copy(p) : null; },
    // Done in the editor. An own preset is replaced; anything else becomes a new own one. -> the preset as kept (with its id), or null if it is broken or there are already 100.
    save(preset) {
      const p = clean(preset); if (!p) return null; const i = own.findIndex(o => o.id === p.id); p.group = 'Yours';
      if (i >= 0) own[i] = p; else { if (own.length >= OWN) return null; p.id = `mine-${next++}`; own.push(p); } keep(); return copy(p);
    },
    duplicate(id) { const p = find(id); return p ? this.save({ ...copy(p), id: '', name: `${p.name.slice(0, 35)} copy` }) : null; }, // -> the copy, or null
    remove(id) { const i = own.findIndex(p => p.id === id); if (i < 0) return false; own.splice(i, 1); recent = recent.filter(x => x !== id); for (const [k, v] of scans) if (v === id) scans.delete(k); keep(); return true; }, // own ones only
    use(id, scanId) { if (!find(id)) return; recent = [id, ...recent.filter(x => x !== id)].slice(0, RECENT); if (typeof scanId === 'string') { scans.delete(scanId); scans.set(scanId, id); if (scans.size > SCANS) scans.delete(scans.keys().next().value); } keep(); }, // a preset was picked, on that scan
    recents() { return recent.map(id => copy(find(id))); },                                    // up to 5, newest first
    forScan(scanId) { const id = scans.get(scanId); return id ? copy(find(id)) : null; },       // the preset last used on that scan, or null
    forget(scanId) { if (scans.delete(scanId)) keep(); },                                      // the scan was deleted
    get sort() { return sort; }, setSort(id) { if (SORTS.some(s => s.id === id)) { sort = id; keep(); } return sort; },
    get settings() { return { ...settings }; },
    set(name, value) { const v = setting(name, value); if (v === null) return false; settings[name] = v; keep(); return true; }, // one setting -> false if it is not one or the wrong type
  };
}
