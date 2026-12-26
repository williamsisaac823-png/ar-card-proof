// Everything the student reads and presses: the top bar, the card picker, name tags, notes and the quiz. Knows nothing about cameras.
// The look is in css/app.css (shared) and css/cards.css. The back button, the settings button and the icons come from shell.js.
import { PLATE } from './specimen.js';
import { icon, PATHS, upLink, gearButton } from './shell.js';
import { calm } from './names.js';

PATHS.heart = 'M12 20.2C7 16.4 3.6 13.2 3.6 9.3 3.6 6.7 5.6 4.8 8 4.8c1.7 0 3.2 .9 4 2.4 .8-1.5 2.3-2.4 4-2.4 2.4 0 4.4 1.9 4.4 4.5 0 3.9-3.4 7.1-8.4 10.9z';
// The cards that came last. They hang first in the picker, marked "New" until each has been opened once on this phone, and have small pictures of their own: img/cards-new.webp, made by tools/viewer/pictures.mjs in this order.
const NEW = ['man', 'woman', 'heart'], ICON = { man: 'person', woman: 'person', heart: 'heart' }, openedKey = id => 'anatomy.opened.card.' + id;
// "Region" eleven times on one screen is noise: on the picture a region is "Femoral", "Digital (hand)"; the note, the quiz and a screen reader have the whole name.
const short = n => n.replace(/ region( of the (\w+))?$/, (m, a, of) => of ? ` (${of})` : '');
const MANY = 20; // a card with more parts than this shows only the names that fit calmly (names.js)
// To read more about the cards that came last: one page of an open textbook each, linked in a quiet line at the end of every note. (Only linked: nothing of it is in here.) It opens beside the app, so the card, and the room, stay as they are.
const BOOK = 'https://openstax.org/books/anatomy-and-physiology-2e/pages/', WORDS = ['1-6-anatomical-terminology', 'words for the body'], READ = { heart: ['19-1-heart-anatomy', 'the heart'], man: WORDS, woman: WORDS };

const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'ar-cards-progress-v1';
// A long name stands on two lines, broken at the space nearest its middle: its tag is only as wide as it has to be, and hides less of the model.
const fold = s => { let at = 0; if (s.length > 11) for (let i = s.indexOf(' '); i > 0; i = s.indexOf(' ', i + 1)) if (!at || Math.max(i, s.length - i - 1) < Math.max(at, s.length - at - 1)) at = i; return at ? `${esc(s.slice(0, at))} <br>${esc(s.slice(at + 1))}` : esc(s); };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Finds the row (t.want) for each tag of one side. They keep the order of their dots, `gap` px apart, and together take the rows that cost least, in px:
// how far a tag is from its own dot (t.a.y) and from where it is now (t.y), how much of the model it hides, and each spot to keep clear that it lies on.
// Sideways, all is measured from the tags' own edge of the screen: t.reach, clear ([x, y, cost]) and model (where it begins, for every 12 px of height).
function rows(L, top, bottom, gap, clear, model, solid = 1) { // solid: how much it matters that a name lies on the model
  const g = Math.max(1, Math.min(gap, (bottom - top) / L.length)), step = g / 11, n = Math.max(1, Math.floor((bottom - top - g) / step + 1e-6) + 1), came = []; let sum = null;
  for (const t of L) { // sum[k]: the least that the tags up to this one cost with this one on row k; came: the row of the one before it
    const was = sum, from = []; sum = []; let low = was ? Infinity : 0, at = 0;
    for (let k = 0; k < n; k++) {
      const y = top + g / 2 + k * step; if (was && was[k - 11] < low) low = was[at = k - 11];
      let c = low + Math.abs(y - t.a.y) + (t.y == null ? 0 : Math.abs(y - (t.for || t).y) * 0.8);
      for (const d of clear) if (d[0] < t.reach && Math.abs(d[1] - y) < 22) c += d[2];
      if (model) for (let b = Math.floor((y - 18) / 12); b <= (y + 18) / 12; b++) c += solid * Math.max(0, t.reach - (model[b] ?? Infinity));
      sum.push(c); from.push(at);
    }
    came.push(from);
  }
  let k = sum.indexOf(Math.min(...sum)); for (let i = L.length - 1; i >= 0; i--) { L[i].want = top + g / 2 + k * step; k = came[i][k]; }
}

// shows(id): can this part be seen now? A part that cannot (inside a closed heart) has no name, no turn with Next and no question.
// isOpen(): is the heart open? When that changes the page calls changed().
// sizeOf(id): how big a part is (any unit); only a card with very many parts asks: its big parts are named first.  over(): how much it matters that a name lies on the model (1: as on the bones).
// names: are the name tags on at the start.  onNames(on): the student pressed the Names button.  namesIcon: false where the button sits in a row of words.
// The line of a name, for a card with very many parts: from the tag to the dot. x: where the tag begins, y: its middle, s: -1 left, 1 right.
// Where the dot is above or below the name the line leaves it there. Else it goes straight for 10 px and turns; further where a wider name stands between the two and the line can go round it (L: the names of that side, at: where each stands).
const HALF = 18; // a tag is 36 high
function way(t, x, y, s, L, at) {
  const ex = s < 0 ? x + t.w : x, up = Math.sign(t.a.y - y); if ((ex - t.a.x) * s < 14) return [[Math.min(x + t.w - 8, Math.max(x + 8, t.a.x)), y + up * HALF], [t.a.x, t.a.y]];
  const line = out => [[ex, y], [ex - s * out, y], [t.a.x, t.a.y]]; let out = 10; for (const o of L) if (o !== t && o.w + 5 - t.w > out && o.w + 11 - t.w < (ex - t.a.x) * s && crosses(line(out), o, s, at(o))) out = o.w + 5 - t.w; return line(out);
}
// Does that line run behind the name o?
function crosses(line, o, s, y) {
  const [p, q] = line.slice(-2), x0 = s < 0 ? 8 : innerWidth - 8 - o.w, lo = [x0, y - HALF], hi = [x0 + o.w, y + HALF]; let a = 0, b = 1;
  for (const i of [0, 1]) { const d = q[i] - p[i]; if (Math.abs(d) < 1e-6) { if (p[i] <= lo[i] || p[i] >= hi[i]) return false; continue; } const u = (lo[i] - p[i]) / d, v = (hi[i] - p[i]) / d; a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v)); } return b - a > 0.02;
}
// The names of one side stand in the order of their dots. Where the line of one would run behind its neighbour, as if it came out of that, the two change places, if that helps.
function untie(L, s) {
  const at = o => o.want, tangled = () => { let n = 0; for (const t of L) { const l = way(t, s < 0 ? 8 : innerWidth - 8 - t.w, t.want, s, L, at); for (const o of L) if (o !== t && crosses(l, o, s, o.want)) n++; } return n; }, swap = (a, b) => { [a.want, b.want] = [b.want, a.want]; };
  for (const t of L) t.for = null; let n = tangled(); for (let i = 0; n && i + 1 < L.length; i++) { const a = L[i], b = L[i + 1]; swap(a, b); const m = tangled(); if (m < n) { n = m; a.for = b; b.for = a; i++; } else swap(a, b); }
}

export function createStudy({ root, cards, onCard, onPick, onTags, onQuizPart, onNames, shows = () => true, isOpen = () => false, sizeOf = () => 1, over = () => 1, names = false, namesIcon = true }) {
  // progress stays on this phone: { cardId: { partId: 1 knew | 0 missed } }
  let saved = {}; try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s === 'object') saved = s; } catch {}
  const mark = (c, p, v) => { (saved[c] ||= {})[p] = v; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const seen = {}; const opened = id => { try { return seen[id] || !!localStorage.getItem(openedKey(id)); } catch { return seen[id]; } }, markOpened = id => { seen[id] = true; try { localStorage.setItem(openedKey(id), 1); } catch {} };
  const score = c => c.parts.filter(p => saved[c.id]?.[p.id] === 1).length;

  const el = {
    top: $(`<header class="top over">${upLink()}<span class="name page-name">${esc(document.title.split(' · ')[0])}</span><button class="chip card-name" data-act="deck" aria-expanded="false"></button><button class="go" data-act="quiz">Quiz</button>${gearButton()}</header>`),
    lines: $('<canvas class="lines"></canvas>'), tags: $('<div class="tags"></div>'),
    parts: $(`<button class="chip parts" data-act="parts" aria-pressed="false" hidden>${namesIcon ? icon('names') : ''}Names</button>`),
    coach: $('<div class="coach" role="status" hidden></div>'),
    sheet: $('<section class="sheet" hidden></section>'),
    deck: $('<section class="deck" hidden></section>'),
  };
  root.append(el.lines, el.tags, el.parts, el.coach, el.top, el.sheet, el.deck);
  const lx = el.lines.getContext('2d');
  document.fonts?.ready.then(() => { for (const t of tags) t.w = 0; if (tagsOn) onTags(true); }); // a tag's width is measured once: measure again when the real letters have arrived, and ask for one new picture
  const quizBtn = el.top.querySelector('[data-act=quiz]'), nameBtn = el.top.querySelector('.card-name');
  let card = null, sel = null, quiz = null, tags = [], many = false;
  let wanted = !!names, tagsOn = wanted; // wanted: what the student chose. tagsOn: what shows now (a quiz hides the names for as long as it runs)
  let still = 0; const hold = () => { still = performance.now() + 340; }; // after a tap the tags stand still until a second one can no longer come: none may slide under the finger between the two

  // The note is a strip of film on a lit box: the box is el.sheet (the page measures it), the film inside it scrolls.
  const sheet = html => {
    const fresh = el.sheet.hidden; el.sheet.innerHTML = html ? `<div class="strip">${html}</div>` : ''; el.sheet.hidden = !html; el.sheet.classList.toggle('lamp', fresh && !!html); el.sheet.classList.toggle('whole', !!html && !!READ[card?.id]);
    const s = el.sheet.firstElementChild; if (s) { s.scrollTop = 0; more(s, s.querySelector('.two')); }
  };
  // A hand in the air cannot scroll, so text that does not fit gets a button that pages through it.
  const more = (box, row) => { if (row && box.scrollHeight > box.clientHeight + 6) row.append($('<button data-act="more">More</button>')); };
  const page = () => { const b = el.deck.hidden ? el.sheet.firstElementChild : el.deck; if (!b) return; const end = b.scrollTop + b.clientHeight >= b.scrollHeight - 6; b.scrollTo({ top: end ? 0 : b.scrollTop + b.clientHeight * 0.55, behavior: 'smooth' }); };
  // The everyday word stands with the term wherever the term is said in full: "Antecubital region", "Front of the elbow".
  const titled = p => `<h2>${esc(p.name)}${p.plain ? ` <small>${esc(p.plain)}</small>` : ''}</h2>`, further = () => { const r = READ[card.id]; return r ? `<dt>Read more</dt><dd><a class="read" href="${BOOK}${r[0]}" target="_blank" rel="noopener">OpenStax: ${r[1]}</a></dd>` : ''; };
  const say = p => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(p.name); u.rate = 0.8; u.lang = 'en-US'; speechSynthesis.speak(u); } catch {} };

  function setTags(on) { tagsOn = on; el.parts.setAttribute('aria-pressed', on); el.tags.classList.toggle('on', on); onTags(on); }
  // The student's own choice, from the Names button here or from Settings. Asked for the same thing twice, it does nothing.
  function setNames(on) { on = !!on; if (on && quiz) close(); wanted = on; if (tagsOn === on) return; setTags(on); if (!on && sel && !quiz) close(); }
  function note(id) {
    const i = card.parts.findIndex(p => p.id === id); if (i < 0) return close();
    sel = id; const p = card.parts[i];
    sheet(`<div class="row">${titled(p)}<button class="sq" data-act="close" aria-label="Close">${icon('close')}</button></div>
      <button class="say" data-act="say">Hear it <i>${esc(p.say)}</i></button>
      <dl><dt>What it is</dt><dd>${esc(p.what)}</dd><dt>What it does</dt><dd>${esc(p.does)}</dd><dt>Remember</dt><dd>${esc(p.remember)}</dd>${further()}</dl>
      <div class="row two"><button data-act="prev">Previous</button><button data-act="next">Next part</button></div>`);
    tags.forEach(t => t.el.classList.toggle('sel', t.id === id)); onPick(id);
  }
  function close() {
    const was = quiz; sel = null; quiz = null; sheet(''); quizBtn.textContent = 'Quiz'; quizBtn.classList.remove('quiet'); tags.forEach(t => t.el.classList.remove('sel')); onPick(null);
    if (was && wanted && !tagsOn) setTags(true); // the quiz is over: the names it hid come back
  }

  function startQuiz(only) {
    if (!card || quizBtn.disabled) return; const s = saved[card.id] || {}, rank = p => s[p.id] === 0 ? 0 : s[p.id] === 1 ? 2 : 1; // missed ones first, then new ones
    const order = shuffle((only || card.parts).filter(p => shows(p.id))).sort((a, b) => rank(a) - rank(b));
    if (!order.length) return close(); // (missed ones that cannot be seen any more)
    if (tagsOn) setTags(false); // hidden for the quiz only: the student's choice is not changed
    quiz = { order, i: 0, missed: [], shown: false }; quizBtn.textContent = 'End quiz'; quizBtn.classList.add('quiet'); ask();
  }
  function ask() {
    const q = quiz, p = q.order[q.i];
    if (!p) {
      const n = q.order.length, k = n - q.missed.length;
      sheet(`<h2>You knew ${k} of ${n}</h2><p>${q.missed.length ? 'Look again at: ' + q.missed.map(m => esc(m.name)).join(', ') + '.' : !card.open ? 'Every part on this card. Try the next one.' : isOpen() ? 'Everything you can see in the open heart.' : 'Everything you can see from outside. Open the heart: there is more inside.'}</p>
        <div class="row two">${q.missed.length ? '<button data-act="again">Redo the missed</button>' : '<button data-act="deck">Pick a card</button>'}<button class="go" data-act="close">Done</button></div>`);
      onPick(null); return;
    }
    onQuizPart(p.id);
    sheet(q.shown
      ? `<p class="count">${q.i + 1} of ${q.order.length}</p>${titled(p)}<p>${esc(p.does)}</p><div class="row two"><button class="miss" data-act="missed">Missed it</button><button class="knew" data-act="knew">Knew it</button></div>`
      : `<p class="count">${q.i + 1} of ${q.order.length}</p><h2>What is the red part?</h2><p>Say it out loud, then check.</p><div class="row two"><button class="go" data-act="show">Show the answer</button></div>`);
  }
  function answer(ok) { if (!quiz?.shown || performance.now() - quiz.at < 450) return; // the second half of a double tap is not an answer
    const p = quiz.order[quiz.i]; mark(card.id, p.id, ok ? 1 : 0); if (!ok) quiz.missed.push(p); quiz.i++; quiz.shown = false; ask(); }

  // The heart was opened or closed: other parts can be seen now. A note stays while its part is still there, else it closes. A quiz goes on without the parts that have gone; one that was just being asked gives its turn to the next.
  function changed() {
    if (!quiz) { if (sel && !shows(sel)) close(); return; }
    const q = quiz, now = q.order[q.i]; if (!now) return; const kept = q.order.slice(q.i).filter(p => shows(p.id)); q.order = [...q.order.slice(0, q.i), ...kept]; if (!q.order.length) return close(); if (kept[0] !== now) q.shown = false; ask();
  }

  function deck(open) {
    el.deck.hidden = !open; nameBtn.setAttribute('aria-expanded', !!open); if (!open) return;
    // films hanging from the light rail: the new ones in a row of their own, then the ten; the small pictures of the ten are one sheet, in the order of the cards
    const film = (c, pic, isNew) => `<button class="film${c === card ? ' on' : ''}" data-card="${esc(c.id)}"${c === card ? ' aria-current="true"' : ''}><span><b>${esc(c.title)}</b><small>${score(c)} of ${c.parts.length} known</small></span>${pic}${isNew ? '<i class="new">New</i>' : ''}</button>`;
    const fresh = cards.filter(c => NEW.includes(c.id)), ten = cards.filter(c => !NEW.includes(c.id));
    el.deck.innerHTML = `<div class="row"><h2>Pick a card</h2><button class="sq" data-act="deckclose" aria-label="Close">${icon('close')}</button></div><div class="rail"></div>${fresh.length ? `<div class="grid three">${fresh.map(c => film(c, `<i class="pic own" style="--c:${NEW.indexOf(c.id)}">${icon(ICON[c.id])}</i>`, !opened(c.id))).join('')}</div>` : ''}<div class="grid">${ten.map((c, i) => film(c, `<i class="pic" style="--c:${i % 5};--w:${i / 5 | 0}"></i>`)).join('')}</div>`; more(el.deck, el.deck.querySelector('.row'));
    if (fresh.length) ownPictures();
  }
  // Their pictures may not be there yet: then each film shows its icon on the empty film, and nothing looks broken.
  let own = null; const ownPictures = () => { own ||= new Promise(ok => { const p = new Image(); p.onload = () => ok(true); p.onerror = () => ok(false); p.src = 'img/cards-new.webp'; }); own.then(there => el.deck.classList.toggle('pictures', there)); };

  const acts = {
    deck: () => { if (quiz) close(); deck(el.deck.hidden); }, deckclose: () => deck(false),
    quiz: () => { deck(false); quiz ? close() : startQuiz(); }, parts: () => { setNames(!tagsOn); onNames?.(wanted); },
    close, say: () => { const p = card.parts.find(p => p.id === sel); p && say(p); },
    more: page, prev: () => step(-1), next: () => step(1), show: () => { if (quiz) { quiz.shown = true; quiz.at = performance.now(); ask(); } },
    knew: () => answer(true), missed: () => answer(false), again: () => startQuiz(quiz.missed),
  };
  // What the top bar says of a card. Its number is its place in the list the student picks from.
  const bar = c => { const n = cards.indexOf(c) + 1; nameBtn.innerHTML = c ? `<b>${esc(c.title)}</b><small>${n}/${cards.length}</small>` : '<b>Pick a card</b>'; nameBtn.setAttribute('aria-label', c ? `${c.title}, card ${n} of ${cards.length}. Pick a card` : 'Pick a card'); };
  const step = d => { const n = card.parts.length, i = card.parts.findIndex(p => p.id === sel); for (let k = 1; k <= n; k++) { const p = card.parts[(((i + d * k) % n) + n) % n]; if (shows(p.id)) return note(p.id); } };
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.act) acts[b.dataset.act]?.(); else if (b.dataset.tag) { hold(); quiz = null; note(b.dataset.tag); } else if (b.dataset.card) { deck(false); onCard(cards.find(c => c.id === b.dataset.card)); }
  });

  return {
    el, note, close, changed, setNames, hold, get selected() { return sel; }, get quizzing() { return !!quiz; }, get asked() { return quiz?.order[quiz.i]?.id || null; }, get tagsOn() { return tagsOn; }, get deckOpen() { return !el.deck.hidden; },
    showParts() { el.parts.hidden = false; },
    blank(on) { if (el.tags.hidden !== on) el.tags.hidden = el.lines.hidden = on; }, // no model on the screen just now: no names either
    coach(t) { if (el.coach.textContent !== (t || '')) el.coach.textContent = t || ''; el.coach.hidden = !t; },
    // No card is on the screen: c is on its way, or (null) none is, because it did not load. The bar names it, and there is nothing to ask yet.
    coming(c) { if (!el.sheet.hidden) close(); bar(c); quizBtn.disabled = true; },
    setCard(c) {
      card = c; many = c.parts.length > MANY; if (NEW.includes(c.id)) markOpened(c.id); close(); still = 0; bar(c); quizBtn.disabled = false;
      el.tags.replaceChildren(); tags = c.parts.map((p, i) => { const b = $(`<button class="tag" data-tag="${esc(p.id)}"><span>${many ? '' : `<i style="background:${PLATE[i % PLATE.length]}"></i>`}<b>${p.plain ? esc(short(p.name)) : fold(many ? short(p.name) : p.name)}</b>${p.plain ? `<small>${esc(p.plain)}</small>` : ''}</span></button>`); if (many) b.setAttribute('aria-label', p.plain ? `${p.name}: ${p.plain}` : p.name); el.tags.append(b); return { id: p.id, el: b, side: 0, y: null, show: false, w: 0 }; });
      setTags(tagsOn);
    },
    get lines() { return tagsOn && many ? tags.filter(t => t.show && t.line).map(t => ({ id: t.id, line: t.line, w: t.w, y: t.y, side: t.side })) : []; }, // where they run now (for the checks)
    // covered = how many pixels at the bottom a note is using
    covered: () => el.sheet.hidden ? 0 : innerHeight - el.sheet.getBoundingClientRect().top,
    // A page that knows where the model is drawn puts a function here, and the tags keep off it: { '-1': [], '1': [] }, how far the model stays from the left and from the right edge of the screen, for every 12 px of height.
    outline: null,
    // The same page can know that something lies in front of a part's label spot. dot(id) then gives a place where the part is in sight, in the same form as point(id).
    dot: null,
    // Answers true while a name is still sliding to its place: a page that draws only when something changes draws on.
    // point(id) -> { x, y, facing } on screen, or null. mid = the model's centre x. low = pixels at the bottom that buttons use.
    layout(point, mid, dt, low = 84) {
      const W = innerWidth, H = innerHeight, r = Math.min(devicePixelRatio, 2);
      if (el.lines.width !== Math.round(W * r) || el.lines.height !== Math.round(H * r)) { el.lines.width = Math.round(W * r); el.lines.height = Math.round(H * r); }
      lx.setTransform(r, 0, 0, r, 0, 0); lx.clearRect(0, 0, W, H); if (!tagsOn || !card) return;
      const top = el.top.getBoundingClientRect().bottom + 12, bottom = H - Math.max(this.covered(), low) - 12, gap = 44, held = performance.now() < still;
      const side = { '-1': [], '1': [] };
      for (const t of tags) {
        const a = t.a = (this.dot || point)(t.id); if (held && a && t.show) continue; // it stands still, only its line moves
        // hide what is on the far side; two limits so a tag does not flicker at the edge
        t.show = !held && !!a && shows(t.id) && a.facing > (t.show ? -0.32 : -0.08) && a.x > -W * 0.25 && a.x < W * 1.25 && a.y > -H * 0.1 && a.y < H * 1.1;
        if (many && t.show) t.show = a.x > 4 && a.x < W - 4 && a.y > top - 12 && a.y < bottom + 12 && (a.facing > 0.1 || t.id === sel) && (t.id === sel || Math.min(a.x, W - a.x) > 8 + 0.7 * (t.w ||= t.el.offsetWidth)); // so many parts: only those really in the picture, and not so near the edge that the name would lie on its own dot
      }
      if (many && !held) { const got = calm(tags.filter(t => t.show).map(t => ({ id: t.id, x: t.a.x, y: t.a.y, size: sizeOf(t.id), side: t.side, must: t.id === sel })), { mid, gap, most: Math.min(6, Math.floor((bottom - top) / gap)) }); for (const t of tags) { const s = got.get(t.id) || 0; t.show = !!s; if (s !== t.side) { t.side = s; t.y = null; } } }
      for (const t of tags) { t.el.classList.toggle('show', t.show); if (!t.show) { t.y = null; t.side = 0; t.for = null; } }
      // Split them evenly: the leftmost half goes left. Points far out on one side stay there while it has room.
      // The side a tag has counts, so it needs a clear reason to change; and it is settled here and now, or a tag that has just come would hop over in the next picture.
      const shown = tags.filter(t => t.show), half = Math.ceil(shown.length / 2), room = Math.max(half, Math.floor((bottom - top) / gap));
      for (let i = 0, again = !held && !many; again && i < 4; i++) { // (names.js has given each of its few a side)
        again = false; for (const t of shown) t.rank = t.a.x + t.side * 18;
        const wantLeft = shown.sort((a, b) => a.rank - b.rank).filter(t => t.rank < mid).length, cut = Math.min(room, Math.max(shown.length - room, Math.round((half * 2 + wantLeft) / 3)));
        shown.forEach((t, i) => { const s = i < cut ? -1 : 1; if (t.side !== s) { t.side = s; t.y = null; again = true; } });
      }
      for (const t of shown) { side[t.side].push(t); t.w ||= t.el.offsetWidth; t.reach = t.w + 14; }
      let onTheWay = false; const f = held ? 0 : 1 - Math.exp(-dt / 0.08), model = held ? null : this.outline?.();
      // the line of help, and the Names button where it floats over the model: a name under one of them cannot be read
      const lids = [el.coach, el.parts].filter(e => e.style.visibility !== 'hidden').map(e => e.getBoundingClientRect());
      for (const s of [-1, 1]) {
        const L = side[s].sort((a, b) => a.a.y - b.a.y), from = x => s < 0 ? x : W - x;
        if (L.length && !held) rows(L, top, bottom, gap, [...shown.map(t => [from(t.a.x), t.a.y, 160]), ...lids.flatMap(r => [r.top, r.bottom].map(y => [from(s < 0 ? r.left : r.right), y, 500]))], model?.[s], over()); if (many && L.length && !held) untie(L, s); // (a person fills the screen from edge to edge as soon as you come closer: a name on her arm is better than one far from its dot)
        for (const t of L) {
          t.y = t.y == null ? t.want : t.y + (t.want - t.y) * f; if (!held && Math.abs(t.want - t.y) > 0.5) onTheWay = true; const x = s < 0 ? 8 : W - 8 - t.w;
          t.el.style.transform = `translate(${x}px,${t.y - 22}px)`; // the button is 44 high; the tag drawn inside it is 36
          const ex = s < 0 ? x + t.w : x, hot = t.id === sel; lx.strokeStyle = hot ? '#ff5a3c' : '#d9e8f2'; lx.lineWidth = hot ? 2.5 : 1.4; lx.beginPath();
          if (many) { t.line = way(t, x, t.y, s, L, o => o.y ?? o.want); t.line.slice(0, -1).forEach((p, i) => i ? lx.lineTo(...p) : lx.moveTo(...p)); } else { lx.moveTo(ex, t.y); lx.lineTo(ex - s * 10, t.y); }
          lx.lineTo(t.a.x, t.a.y); lx.stroke();
          lx.fillStyle = hot ? '#ff5a3c' : '#d9e8f2'; lx.beginPath(); lx.arc(t.a.x, t.a.y, hot ? 4.5 : 3, 0, 7); lx.fill();
        }
      }
      return onTheWay;
    },
  };
}
