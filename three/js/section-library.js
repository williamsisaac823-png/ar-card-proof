// The list of bodies: the built-in bodies, the student's own scans, sorting, press-and-hold for more, and bringing in DICOM files.
import { el, esc, icon, hold, menu, row, toggle } from './section-ui.js';
import { t, number, bytes } from './section-words.js';
import { upLink, gearButton } from './shell.js';
import { SORTS, sortScans } from './tf.js';
import { bodyOf, isArea } from './section-figure.js';
import { TILES } from './section-areas.js';
import { readScansInWorker, reverse } from './dicom.js';

const newId = () => 'own-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
const cm = s => s.map(v => number(v, v < 10 ? 1 : 0)).join(' × ') + ' cm';

// app: { ui, sheet, toast, prefs, store, shelf, builtin(): entries | null, previews, open(id), snapshot(scan) -> data URL, help(), pageName(), fromAr, reloadList() }
export function createLibrary(app) {
  let node = null, bar = null, own = [], turn = 0, shownAt = -1e9; const waiting = new Map(); // deletes that can still be undone
  const picture = s => s.preview || app.previews[s.id] || '', thumb = s => { const p = picture(s), n = TILES.indexOf(s.id); return n >= 0 && app.strip ? `<span class="thumb strip" style="--n:${n};background-image:url(${esc(app.strip)})"></span>` : `<span class="thumb">${p ? `<img alt="" src="${esc(p)}">` : icon('slice')}</span>`; };
  const line = s => { const size = s.size || s.dims.map(d => d * s.voxel); return `${s.kind === 'model' ? t('model') : s.kind === 'MR' ? t('mr') : t('ct')} · ${cm(size)}`; };
  const all = () => [...(app.builtin() || []), ...own], find = id => all().find(s => s.id === id);

  function item(s) {
    const sub = s.kind === 'model' ? s.about : s.kept === false ? t('notKept') : s.series?.pictures ? `${t('pictures')}: ${number(s.series.pictures)}` : '';
    const n = el(`<li class="item film" data-id="${esc(s.id)}"><button class="open">${thumb(s)}<span><b>${esc(s.title)}</b><small>${esc(line(s))}</small>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button><button class="sq dots" aria-label="${esc(t('optionsFor', { name: s.title }))}" aria-haspopup="menu">${icon('more')}</button></li>`);
    const b = n.querySelector('.open'), d = n.querySelector('.dots'), more = () => options(s, d); b.addEventListener('click', () => app.open(s.id)); hold(b, more); d.addEventListener('click', more); return n;
  }
  function options(s, anchor) {
    const mine = s.kind !== 'model';
    menu(app.ui, anchor, [{ head: s.title }, { ic: 'next', text: t('open'), do: () => app.open(s.id) }, { ic: 'info', text: t('info'), do: () => info(s) }, ...(mine ? [{ ic: 'flip', text: t('reverse'), do: () => turnOver(s) }] : []), '-', { ic: 'bin', text: t('delete'), danger: true, do: () => remove(s) }], { label: t('optionsFor', { name: s.title }) });
  }
  function remove(s) {
    if (s.kind === 'model') { app.prefs.set('hidden', [...new Set([...app.prefs.hidden, s.id])]); draw(); app.toast.show(t('deleted', { name: s.title }), { action: t('undo'), onAction: () => { app.prefs.set('hidden', app.prefs.hidden.filter(x => x !== s.id)); draw(); } }); return; }
    waiting.set(s.id, s); draw(); const gone = async () => { if (!waiting.delete(s.id)) return; app.store.forget(s.id); await app.shelf.remove(s.id); await refresh(); };
    app.toast.show(t('deleted', { name: s.title }), { action: t('undo'), onAction: () => { waiting.delete(s.id); draw(); }, onGone: gone, ms: 7000 });
  }
  async function turnOver(s) {
    if (s.busy) return; s.busy = true; app.toast.show(t('working'), { ms: 60000 });
    try { const scan = await app.shelf.get(s.id); if (!scan) throw 0; const r = reverse(scan); r.preview = app.snapshot(r) || s.preview; const p = await app.shelf.put(r); await refresh(); app.toast.show(p === 'full' ? t('full') : t('reversed'), { action: t('undo'), onAction: () => turnOver(own.find(x => x.id === s.id) || s) }); }
    catch { app.toast.show(t('gone'), { bad: true }); } finally { s.busy = false; }
  }
  function info(s) {
    const mine = s.kind !== 'model', size = s.size || s.dims.map(d => d * s.voxel), se = s.series, rows = [[t('kind'), s.kind === 'model' ? t('model') : s.kind === 'MR' ? t('mr') : t('ct')], [t('size'), cm(size)], [t('cube'), number(s.voxel * 10, 2) + ' mm']];
    if (s.bytes) rows.push([t('space'), bytes(s.bytes)]);
    if (mine) { if (se?.pictures) rows.push([t('pictures'), number(se.pictures)]); if (se?.shrunk) rows.push([t('shrunk'), t('shrunkYes')]); if (s.added) rows.push([t('added'), new Date(s.added).toLocaleDateString()]); rows.push([t('details'), s.details ? '' : t('detailsOff')]); if (s.details) for (const [k, v] of Object.entries(s.details).filter(e => e[1]).slice(0, 14)) rows.push([k, String(v).slice(0, 80)]); }
    const body = el(`<div>${mine ? `<label class="quiet">${esc(t('rename'))}<input class="field" maxlength="60" value="${esc(s.title)}"></label>` : `<p>${esc(s.about)}</p>`}<p class="quiet">${esc([!mine && s.labels ? t('partsN', { n: s.labels.length }) : '', t('cubes', { a: s.dims[0], b: s.dims[1], c: s.dims[2] })].filter(Boolean).join(' · '))}</p><dl class="facts2">${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>${s.kept === false ? `<p class="note">${esc(t('notKept'))}</p>` : ''}${se && !se.sizeKnown ? `<p class="note">${esc(t('sizeGuess'))}</p>` : ''}${se && !se.turnKnown ? `<p class="note">${esc(t('turnGuess'))}</p>` : ''}<p class="quiet">${esc(t('honest'))}</p>${bodyOf(s) ? `<p class="quiet">${esc(t('madeFrom'))}</p>` : ''}</div>`);
    body.querySelector('input')?.addEventListener('change', async e => { const title = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 60) || s.title; e.target.value = title; s.title = title; await app.shelf.note(s.id, { title }); await refresh(); });
    app.sheet.show({ id: 'info', title: s.title, body });
  }
  function importer() {
    const files = el('<input type="file" multiple hidden>'), folder = el('<input type="file" multiple hidden>'), can = 'webkitdirectory' in folder; if (can) folder.webkitdirectory = true;
    const body = el(`<div><p>${esc(t('impText'))}</p></div>`), b1 = el(`<button class="wide-btn go">${icon('file')}${esc(t('impFiles'))}</button>`), b2 = el(`<button class="wide-btn">${icon('folder')}${esc(t('impFolder'))}</button>`);
    b1.addEventListener('click', () => files.click()); b2.addEventListener('click', () => folder.click()); for (const f of [files, folder]) f.addEventListener('change', () => { if (f.files.length) read([...f.files]); f.value = ''; });
    const box = el('<div class="box"></div>'); box.append(toggle(t('impHide'), t('impHideSub'), app.store.settings.removeDetails, v => app.store.set('removeDetails', v)));
    body.append(b1, ...(can ? [b2] : []), files, folder, box, el(`<p class="quiet">${esc(t('impTip'))}</p>`), el(`<p class="quiet">${esc(t('impBig'))}</p>`)); app.sheet.show({ id: 'import', title: t('importLong'), body, cls: 'tall', right: { text: t('cancel'), do: () => app.sheet.close() } });
  }
  async function read(list) {
    const my = ++turn, stop = new AbortController(), body = el(`<div><p role="status">${esc(t('impNow'))}</p><div class="wait" style="position:static;transform:none;width:auto"><div class="bar2"><i></i></div></div></div>`), bar = body.querySelector('i');
    const quit = () => { stop.abort(); if (my === turn) turn++; }; app.sheet.show({ id: 'reading', title: t('importLong'), body, cls: 'tall', right: { text: t('impStop'), do: () => { quit(); app.sheet.close(); } }, dismiss: () => { quit(); app.sheet.close(); }, onLeave: quit });
    try {
      const out = await readScansInWorker(list, { signal: stop.signal, keepDetails: !app.store.settings.removeDetails, progress: v => { bar.style.width = Math.round(v * 100) + '%'; } }); if (my !== turn) return;
      const added = []; let trouble = null;
      for (const s of out.scans) { const scan = { ...s, id: newId(), added: Date.now(), bytes: (s.ct?.length || 0) + (s.mr?.length || 0), label: null, labels: [] }; scan.preview = app.snapshot(scan); trouble = await app.shelf.put(scan) || trouble; added.push(scan); if (my !== turn) { await refresh(); return; } await new Promise(r => setTimeout(r)); }
      app.sheet.page.onLeave = null; await refresh(); result(added, out.skipped, trouble);
    } catch (e) { if (my !== turn || e?.name === 'AbortError') return; app.sheet.page.onLeave = null; result([], [{ name: '', why: String(e?.message || e) }], null, true); }
  }
  function result(added, skipped, trouble, failed) {
    const body = el('<div></div>'); if (!added.length) body.append(el(`<div><p><b>${esc(t(failed ? 'impFail' : 'impNone'))}</b></p><p class="quiet">${esc(t('impNoneSub'))}</p></div>`));
    if (trouble) body.append(el(`<p class="note">${esc(t(trouble))}</p>`));
    if (added.length) { const u = el('<ul class="items" style="padding:0"></ul>'); added.forEach(s => { const i = item({ ...s, kept: !trouble }); i.querySelector('.dots').remove(); i.querySelector('.open').addEventListener('click', () => app.sheet.close(true)); u.append(i); }); body.append(u); if (!trouble && app.shelf.safe === false) body.append(el(`<p class="quiet">${esc(t('weekNote'))}</p>`)); for (const n of new Set(added.flatMap(s => (s.notes || []).map(x => typeof x === 'string' ? x : x?.text || '')).filter(Boolean))) body.append(el(`<p class="quiet">${esc(n)}</p>`)); }
    if (skipped.length) { body.append(el(`<h3>${esc(t('impSkipped'))}</h3>`)); const u = el('<ul class="lines2"></ul>'); skipped.slice(0, 40).forEach(s => u.append(el(`<li><b>${esc(s.name)}</b><small>${esc(s.why)}</small></li>`))); if (skipped.length > 40) u.append(el(`<li><small>${esc(t('impMany', { n: skipped.length - 40 }))}</small></li>`)); body.append(u); }
    if (!added.length) { const b = el(`<button class="wide-btn go">${esc(t('impAgain'))}</button>`); b.addEventListener('click', importer); body.append(b); }
    app.sheet.show({ id: 'imported', title: added.length ? t('impOk') : t('importLong'), body, cls: 'tall' });
  }
  function draw() {
    if (!node) return; drawBar(); const y = node.scrollTop, list = app.builtin(), hidden = new Set(app.prefs.hidden), all = sortScans((list || []).filter(s => !hidden.has(s.id) && !isArea(s)), app.store.sort), /* an area of a person (man-head ...) is no row of its own: it is reached inside the person */ lifelike = all.filter(bodyOf), study = all.filter(s => !bodyOf(s)), rows = l => { const u = el('<ul class="items"></ul>'); l.forEach(s => u.append(item(s))); return u; }, mine = sortScans(own.filter(s => !waiting.has(s.id)), app.store.sort);
    node.replaceChildren(
      el(`<p class="lead">${esc(t('lead'))}</p>`), ...(app.noGl ? [el(`<p class="note" role="alert">${esc(t('noGl'))}</p>`)] : []), ...(app.shelf.lost ? [el(`<p class="note">${esc(t('shelfLost'))}</p>`)] : app.shelf.blocked || app.store.problem === 'blocked' ? [el(`<p class="note">${esc(t('blocked'))}</p>`)] : []),
      el(`<div class="lib-h"><h2>${esc(t(lifelike.length ? 'realistic' : 'builtin'))}</h2>${all.length + mine.length > 1 ? `<button class="pill chip" data-a="sort" aria-haspopup="menu">${icon('sort')}<span>${esc(t('sort'))}</span></button>` : ''}</div>`), ...(all.length ? [el('<div class="rail"></div>')] : [])); // (no list, no bodies: nothing to sort, and no film for the light to shine through)
    if (lifelike.length) { node.append(rows(lifelike)); if (study.length) node.append(el(`<div class="lib-h"><h2>${esc(t('study'))}</h2></div>`), el('<div class="rail"></div>'), rows(study)); } else node.append(rows(study)); // the man, the woman and the heart stand first; without them the list is the one it always was
    if (!list) { const w = el(app.listFailed ? `<div class="empty"><p>${esc(t('listFail'))}</p><button class="btn go">${esc(t('again'))}</button></div>` : `<p class="quiet" role="status">${esc(t('working'))}</p>`); w.querySelector('button')?.addEventListener('click', () => app.reloadList()); node.append(w); }
    if (list?.some(s => hidden.has(s.id))) { const w = el(`<div class="empty" style="margin-top:8px"><p>${esc(t('samplesGone'))}</p><button class="btn">${esc(t('samplesBack'))}</button></div>`); w.querySelector('button').addEventListener('click', bringBack); node.append(w); }
    node.append(el(`<div class="lib-h"><h2>${esc(t('yours'))}</h2><button class="pill go" data-a="import">${icon('add')}<span>${esc(t('import'))}</span></button></div>`));
    if (mine.length) { const m = el('<ul class="items"></ul>'); mine.forEach(s => m.append(item(s))); node.append(m); if (app.shelf.safe === false && mine.some(s => s.kept)) node.append(el(`<p class="fine">${esc(t('weekNote'))}</p>`)); } else node.append(el(`<div class="empty"><p style="margin:0">${esc(t('emptyYours'))}</p></div>`));
    node.append(el(`<p class="fine">${esc(t('honest'))}</p>`)); node.scrollTop = y;
  }
  // The top bar, the same as on every page: the one back button (up to this page's choice on the home), the name, Help, Settings.
  function drawBar() { const name = app.pageName(); bar.innerHTML = `${upLink()}<h1 class="name${name.length > 16 ? ' two' : ''}">${esc(name)}</h1><button class="sq" type="button" data-a="help" aria-label="${esc(t('help'))}">${icon('help')}</button>${gearButton()}`; }
  function bringBack() { app.prefs.set('hidden', []); draw(); app.toast.show(t('samplesBackDone')); }
  async function refresh() { own = await app.shelf.list(); draw(); }
  function show() {
    if (!node) { node = el('<section class="lib"></section>'); bar = el('<header class="top lib-top"></header>'); app.ui.append(bar, node);
      bar.addEventListener('click', e => { if (e.target.closest('a.up')) { if (performance.now() - shownAt < 700) e.preventDefault(); /* the second tap of a double tap on Back in an open body must not also leave the page */ } else if (e.target.closest('[data-a=help]')) app.help(); });
      node.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; ({ import: importer, sort: () => menu(app.ui, b, SORTS.map(s => ({ text: t('sort_' + s.id), on: app.store.sort === s.id, do: () => { app.store.setSort(s.id); draw(); } })), { label: t('sort') }) })[b.dataset.a]?.(); });
      node.addEventListener('dragover', e => e.preventDefault()); node.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length) read([...e.dataTransfer.files]); }); }
    if (node.hidden) shownAt = performance.now(); node.hidden = bar.hidden = false; draw(); refresh();
  }
  return { show, hide() { if (node) node.hidden = bar.hidden = true; }, draw, refresh, find, read, info, bringBack, get own() { return own; }, get visible() { return !!node && !node.hidden; } };
}
