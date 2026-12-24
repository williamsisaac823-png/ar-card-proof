// The small building blocks of the Sections page: icons, sliders, switches, the sheet, the short message with Undo, press-and-hold.
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const el = h => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const P = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', down: 'M6 9.5l6 6 6-6', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  look: 'M4 8h7M17 8h3M4 16h3M13 16h7M14 5.4a2.6 2.6 0 100 5.2 2.6 2.6 0 000-5.2zM10 13.4a2.6 2.6 0 100 5.2 2.6 2.6 0 000-5.2z',
  slice: 'M4 17.5L16.5 5c1.7 1.8 1.7 4.2 0 6L10 17.5zM4 20.500h16', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3', unlock: 'M6 11h12v9H6zM8.5 11V7.500a3.5 3.5 0 016.7-1.4',
  ruler: 'M3.5 15.500l12-12 5 5-12 12zM7 12l2 2M10 9l2.6 2.600M13 6l2 2', solid: 'M5 5h14v14H5zM5 14l9-9M5 19L19 5M10 19l9-9', names: 'M4 5h8l8 8-7 7-9-8zM8 8.800v.1',
  size: 'M4 10V4h6M20 14v6h-6M4 4l6.5 6.500M20 20l-6.5-6.5', find: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.500L20.5 20.5', room: 'M12 3.500l7 4v8l-7 4-7-4v-8zM5 7.500l7 4 7-4M12 11.500v8',
  undo: 'M8.5 5L4.5 9l4 4M5 9h9a5 5 0 010 10h-4', redo: 'M15.5 5l4 4-4 4M19 9h-9a5 5 0 000 10h4', bin: 'M5 7h14M9.5 7V4.500h5V7M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5', reset: 'M5 5v5h5M5.5 10A7.5 7.5 0 1112 19.5',
  sort: 'M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3', add: 'M12 4v11M7.5 10.500L12 15l4.5-4.500M4.5 19.500h15', folder: 'M3.5 6.500h6l2 2.500h9v10h-17z', file: 'M6 3.500h8l4 4v13H6zM14 3.500v4h4',
  gear: 'M18.4 10.3L20.9 10.5L20.9 13.5L18.4 13.7L17.7 15.3L19.3 17.2L17.2 19.3L15.3 17.7L13.7 18.4L13.5 20.9L10.5 20.9L10.3 18.4L8.7 17.7L6.8 19.3L4.7 17.2L6.3 15.3L5.6 13.7L3.1 13.5L3.1 10.5L5.6 10.3L6.3 8.7L4.7 6.8L6.8 4.7L8.7 6.3L10.3 5.6L10.5 3.1L13.5 3.1L13.7 5.6L15.3 6.3L17.2 4.7L19.3 6.8L17.7 8.7zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z', help: 'M12 3.500a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM9.7 9.500a2.4 2.4 0 114 1.800c-1 .8-1.7 1.3-1.7 2.400M12 16.800v.1',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.500v2M12 19.500v2M2.5 12h2M19.5 12h2M5.3 5.300l1.4 1.400M17.3 17.300l1.4 1.400M5.3 18.700l1.4-1.400M17.3 6.700l1.4-1.4', speed: 'M4 17a8.5 8.5 0 1116 0M12 15l4-5', info: 'M12 3.500a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 11v5.500M12 7.600v.1', flip: 'M8 4L4.5 7.5 8 11M4.5 7.500H15M16 13l3.5 3.500L16 20M19.5 16.500H9', eye: 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12zM12 9.300a2.7 2.7 0 100 5.4 2.7 2.7 0 000-5.400z', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', edit: 'M4 20l1-4.500L16.5 4l3.5 3.500L8.5 19z',
};
export const icon = (n, cls = '') => n === 'more' ? `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g></svg>` : `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;

// Press and hold (also a right click, and the menu key). A hold swallows the click that follows it.
export function hold(node, fn) {
  let timer = 0, x = 0, y = 0, held = false; const stop = () => { clearTimeout(timer); timer = 0; };
  node.addEventListener('pointerdown', e => { held = false; x = e.clientX; y = e.clientY; stop(); if (e.button) return; timer = setTimeout(() => { held = true; timer = 0; navigator.vibrate?.(8); fn(e); }, 480); });
  node.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 9) stop(); });
  for (const k of ['pointerup', 'pointercancel', 'pointerleave']) node.addEventListener(k, stop);
  node.addEventListener('contextmenu', e => { e.preventDefault(); if (!held && !timer) { held = true; fn(e); } });
  node.addEventListener('click', e => { if (held) { held = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}

// One or two knobs on a line. Our own, because a finger must be able to grab the line anywhere, and the phone's own slider lets it grab only the knob.
export function slider({ label, min, max, step = 1, value, format = v => v, onInput, onDone, start, end, hideLabel, names }) {
  const two = Array.isArray(value); let v = two ? [...value] : [value], grab = -1, from = '';
  const n = el(`<div class="sl${hideLabel ? ' bare' : ''}"><div class="sl-t"${hideLabel ? ' hidden' : ''}><b>${esc(label)}</b><output></output></div><div class="sl-r">${start ? `<small>${esc(start)}</small>` : ''}<div class="sl-l"><i></i>${v.map((_, i) => `<span class="kn" role="slider" tabindex="0" aria-label="${esc(two ? names?.[i] || label : label)}"></span>`).join('')}</div>${end ? `<small>${esc(end)}</small>` : ''}</div></div>`);
  const line = n.querySelector('.sl-l'), fill = line.querySelector('i'), knobs = [...line.querySelectorAll('.kn')], out = n.querySelector('output'), at = x => (x - min) / (max - min);
  const paint = () => { knobs.forEach((k, i) => { k.style.left = clamp(at(v[i]), 0, 1) * 100 + '%'; k.setAttribute('aria-valuemin', min); k.setAttribute('aria-valuemax', max); k.setAttribute('aria-valuenow', +(+v[i]).toFixed(3)); k.setAttribute('aria-valuetext', two ? format([v[i], v[i]], true) : format(v[i])); }); const a = two ? clamp(at(v[0]), 0, 1) : 0, b = clamp(at(v.at(-1)), 0, 1); fill.style.left = a * 100 + '%'; fill.style.width = (b - a) * 100 + '%'; out.textContent = format(two ? v : v[0]); };
  const put = (i, x, live = true) => { const gap = two ? step : 0; x = clamp(Math.round((x - min) / step) * step + min, two && i ? v[0] + gap : min, two && !i ? v[1] - gap : max); if (x === v[i]) return; v[i] = x; paint(); if (live) onInput?.(two ? [...v] : x); };
  const where = e => { const r = line.getBoundingClientRect(); return min + clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min); };
  line.addEventListener('pointerdown', e => { if (grab >= 0 || e.button) return; e.preventDefault(); const x = where(e); grab = two && Math.abs(x - v[1]) < Math.abs(x - v[0]) ? 1 : 0; if (two && v[0] === v[1]) grab = x > v[0] ? 1 : 0; from = String(v); line.setPointerCapture(e.pointerId); knobs[grab].focus({ preventScroll: true }); n.classList.add('held'); if (Math.abs(x - v[grab]) / (max - min) * line.offsetWidth > 22) put(grab, x); else line._off = v[grab] - x; });
  line.addEventListener('pointermove', e => { if (grab >= 0) put(grab, where(e) + (line._off || 0)); });
  const up = () => { if (grab < 0) return; grab = -1; line._off = 0; n.classList.remove('held'); if (String(v) !== from) onDone?.(two ? [...v] : v[0]); }; line.addEventListener('pointerup', up); line.addEventListener('pointercancel', up);
  knobs.forEach((k, i) => k.addEventListener('keydown', e => { const big = (max - min) / 10, d = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -big, PageUp: big }[e.key]; const to = e.key === 'Home' ? min : e.key === 'End' ? max : d === undefined ? null : v[i] + d * (e.shiftKey ? 5 : 1); if (to === null) return; e.preventDefault(); e.stopPropagation(); put(i, to); onDone?.(two ? [...v] : v[0]); }));
  n.set = x => { const nx = two ? [...x] : [x]; if (grab < 0 && String(nx) !== String(v)) { v = nx; paint(); } }; n.get = () => two ? [...v] : v[0]; Object.defineProperty(n, 'busy', { get: () => grab >= 0 });
  paint(); return n;
}
export function toggle(label, sub, on, change) {
  const b = el(`<button class="sw" role="switch" aria-checked="${!!on}"><span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><i></i></button>`);
  b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', v); change(v); }); b.set = v => b.setAttribute('aria-checked', !!v); return b;
}
// A row that opens something.
export function row({ ic, art, title, sub, danger, go = true, onClick }) { const b = el(`<button class="rw${danger ? ' danger' : ''}">${art || (ic ? icon(ic) : '')}<span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${go ? icon('next', 'nx') : ''}</button>`); b.addEventListener('click', onClick); return b; }
export function segments(options, value, change, label) { // [[value, text], ...]
  const n = el(`<div class="sg" role="group" aria-label="${esc(label || '')}">${options.map(([v, s]) => `<button data-v="${esc(v)}" aria-pressed="${v === value}">${esc(s)}</button>`).join('')}</div>`);
  n.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; n.set(b.dataset.v); change(options.find(o => String(o[0]) === b.dataset.v)[0]); }); n.set = v => n.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === String(v))); return n;
}

// The sheet: one at a time, from the bottom on a phone and at the side on a wide screen. Pages inside it can go back to the page before.
export function createSheet(root, { onChange, words }) {
  const box = el('<section class="sh" role="dialog" aria-modal="false" hidden><button class="grip"><i></i></button><header><div class="l"></div><h2 tabindex="-1"></h2><div class="r"></div></header><div class="bd"></div></section>'); root.append(box);
  const [L, H, R, B] = ['.l', 'h2', '.r', '.bd'].map(s => box.querySelector(s)), grip = box.querySelector('.grip'); let now = null, opener = null;
  const btn = (o, side) => { const b = el(`<button class="tx${o.strong ? ' strong' : ''}">${side === 'l' && o.back ? icon('back') : ''}<span>${esc(o.text)}</span></button>`); b.addEventListener('click', o.do); return b; };
  function show(p) { // { id, title, left, right, body: node, onClose, tall, keep }
    if (!now) opener = document.activeElement; else if (now !== p) { const was = now; now = null; was.onLeave?.(); }
    now = p; box.hidden = false; box.className = `sh ${p.cls || ''}`; box.dataset.id = p.id; box.setAttribute('aria-label', p.title); H.textContent = p.title; grip.setAttribute('aria-label', words('close'));
    L.replaceChildren(...(p.left ? [btn(p.left, 'l')] : [])); R.replaceChildren(btn(p.right || { text: words('done'), strong: true, do: () => close() }, 'r')); B.replaceChildren(p.body); B.scrollTop = p.scroll || 0; H.focus({ preventScroll: true }); onChange?.(p.id);
  }
  function close(silent) { if (!now) return; const p = now; now = null; box.hidden = true; box.style.transform = ''; p.onLeave?.(); p.onClose?.(); if (!silent) { onChange?.(null); if (opener?.isConnected) opener.focus({ preventScroll: true }); } }
  let y0 = null; grip.addEventListener('pointerdown', e => { y0 = e.clientY; grip.setPointerCapture(e.pointerId); }); grip.addEventListener('pointermove', e => { if (y0 !== null) box.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`; });
  const drop = e => { if (y0 === null) return; const d = e.clientY - y0; y0 = null; box.style.transform = ''; if (d > 60 && e.type === 'pointerup') dismiss(); }; grip.addEventListener('pointerup', drop); grip.addEventListener('pointercancel', drop); grip.addEventListener('click', e => { if (!e.detail || Math.abs(e.clientY - (grip.getBoundingClientRect().y + 12)) < 24) dismiss(); });
  function dismiss() { if (now?.dismiss) now.dismiss(); else close(); }
  return { show, close, dismiss, box, body: B, get id() { return now?.id || null; }, get page() { return now; } };
}
// A small menu above a button.
export function menu(root, anchor, items, { label, onClose } = {}) {
  root.querySelector('.mn')?.close(); const n = el(`<div class="mn" role="menu" aria-label="${esc(label || '')}"></div>`);
  for (const it of items) { if (it === '-') { n.append(el('<hr>')); continue; } if (it.head) { n.append(el(`<p>${esc(it.head)}</p>`)); continue; } const b = el(`<button role="${it.on === undefined ? 'menuitem' : 'menuitemradio'}"${it.on === undefined ? '' : ` aria-checked="${it.on}"`}${it.off ? ' disabled' : ''} class="${it.danger ? 'danger' : ''}">${it.ic ? icon(it.ic) : it.on === undefined ? '' : it.on ? icon('check') : '<svg class="ic"></svg>'}<span>${esc(it.text)}</span>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</button>`); b.addEventListener('click', () => { n.close(); it.do(); }); n.append(b); }
  const away = e => { // a tap beside the menu only closes it: it does not also press what lies there
    if (n.contains(e.target)) return; n.close(); if (e.target.id === 'view') { e.preventDefault(); e.stopPropagation(); return; } if (!anchor.contains(e.target)) return; e.preventDefault(); e.stopPropagation();
    const eat = x => { stop(); x.stopPropagation(); x.preventDefault(); }, stop = () => { removeEventListener('click', eat, true); removeEventListener('pointerdown', stop, true); }; addEventListener('click', eat, true); setTimeout(() => addEventListener('pointerdown', stop, true)); setTimeout(stop, 700); // the click may never come, if the finger slides off
  };
  const keys = e => { const all = [...n.querySelectorAll('button:not(:disabled)')], i = all.indexOf(document.activeElement); if (e.key === 'Escape') { e.stopPropagation(); n.close(); anchor.focus?.(); } else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); all[(i + 1) % all.length].focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); all[(i - 1 + all.length) % all.length].focus(); } };
  n.close = () => { n.remove(); removeEventListener('pointerdown', away, true); removeEventListener('keydown', keys, true); anchor.setAttribute?.('aria-expanded', 'false'); onClose?.(); }; root.append(n); anchor.setAttribute?.('aria-expanded', 'true');
  const a = anchor.getBoundingClientRect(), w = n.offsetWidth, h = n.offsetHeight; n.style.left = clamp(a.left + a.width / 2 - w / 2, 8, innerWidth - w - 8) + 'px'; n.style.top = (a.top > innerHeight / 2 ? Math.max(8, a.top - h - 10) : Math.min(innerHeight - h - 8, a.bottom + 8)) + 'px';
  addEventListener('pointerdown', away, true); addEventListener('keydown', keys, true); n.querySelector('button:not(:disabled)')?.focus({ preventScroll: true }); return n;
}
export function createToast(root) {
  const n = el('<div class="ts" role="status" hidden></div>'); let timer = 0, done = null; root.append(n);
  const hide = () => { clearTimeout(timer); n.hidden = true; const d = done; done = null; d?.(); };
  return { show(text, { action, onAction, ms = 5200, onGone, bad } = {}) { hide(); n.className = 'ts' + (bad ? ' bad' : ''); n.replaceChildren(el(`<span>${esc(text)}</span>`)); done = onGone || null; if (action) { const b = el(`<button>${esc(action)}</button>`); b.addEventListener('click', () => { done = null; hide(); onAction(); }); n.append(b); } n.hidden = false; timer = setTimeout(hide, ms); }, hide, get text() { return n.hidden ? '' : n.firstElementChild?.textContent || ''; } };
}
