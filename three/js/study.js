// Everything the student reads and presses: the top bar, the card picker, name tags, notes and the quiz. Knows nothing about cameras.
// The look is in css/app.css (shared) and css/cards.css. The back button, the settings button and the icons come from shell.js.
import { PLATE } from './specimen.js';
import { icon, upLink, gearButton } from './shell.js';

const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'ar-cards-progress-v1';
// A long name stands on two lines, broken at the space nearest its middle: its tag is only as wide as it has to be, and hides less of the model.
const fold = s => { let at = 0; if (s.length > 11) for (let i = s.indexOf(' '); i > 0; i = s.indexOf(' ', i + 1)) if (!at || Math.max(i, s.length - i - 1) < Math.max(at, s.length - at - 1)) at = i; return at ? `${esc(s.slice(0, at))} <br>${esc(s.slice(at + 1))}` : esc(s); };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Finds the row (t.want) for each tag of one side. They keep the order of their dots, `gap` px apart, and together take the rows that cost least, in px:
// how far a tag is from its own dot (t.a.y) and from where it is now (t.y), how much of the model it hides, and each spot to keep clear that it lies on.
// Sideways, all is measured from the tags' own edge of the screen: t.reach, clear ([x, y, cost]) and model (where it begins, for every 12 px of height).
function rows(L, top, bottom, gap, clear, model) {
  const g = Math.max(1, Math.min(gap, (bottom - top) / L.length)), step = g / 11, n = Math.max(1, Math.floor((bottom - top - g) / step + 1e-6) + 1), came = []; let sum = null;
  for (const t of L) { // sum[k]: the least that the tags up to this one cost with this one on row k; came: the row of the one before it
    const was = sum, from = []; sum = []; let low = was ? Infinity : 0, at = 0;
    for (let k = 0; k < n; k++) {
      const y = top + g / 2 + k * step; if (was && was[k - 11] < low) low = was[at = k - 11];
      let c = low + Math.abs(y - t.a.y) + (t.y == null ? 0 : Math.abs(y - t.y) * 0.8);
      for (const d of clear) if (d[0] < t.reach && Math.abs(d[1] - y) < 22) c += d[2];
      if (model) for (let b = Math.floor((y - 18) / 12); b <= (y + 18) / 12; b++) c += Math.max(0, t.reach - (model[b] ?? Infinity));
      sum.push(c); from.push(at);
    }
    came.push(from);
  }
  let k = sum.indexOf(Math.min(...sum)); for (let i = L.length - 1; i >= 0; i--) { L[i].want = top + g / 2 + k * step; k = came[i][k]; }
}

// names: are the name tags on at the start.  onNames(on): the student pressed the Names button.  namesIcon: false where the button sits in a row of words.
export function createStudy({ root, cards, onCard, onPick, onTags, onQuizPart, onNames, names = false, namesIcon = true }) {
  // progress stays on this phone: { cardId: { partId: 1 knew | 0 missed } }
  let saved = {}; try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s === 'object') saved = s; } catch {}
  const mark = (c, p, v) => { (saved[c] ||= {})[p] = v; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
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
  const quizBtn = el.top.querySelector('[data-act=quiz]');
  let card = null, sel = null, quiz = null, tags = [];
  let wanted = !!names, tagsOn = wanted; // wanted: what the student chose. tagsOn: what shows now (a quiz hides the names for as long as it runs)
  let still = 0; const hold = () => { still = performance.now() + 340; }; // after a tap the tags stand still until a second one can no longer come: none may slide under the finger between the two

  // The note is a strip of film on a lit box: the box is el.sheet (the page measures it), the film inside it scrolls.
  const sheet = html => {
    const fresh = el.sheet.hidden; el.sheet.innerHTML = html ? `<div class="strip">${html}</div>` : ''; el.sheet.hidden = !html; el.sheet.classList.toggle('lamp', fresh && !!html);
    const s = el.sheet.firstElementChild; if (s) { s.scrollTop = 0; more(s, s.querySelector('.two')); }
  };
  // A hand in the air cannot scroll, so text that does not fit gets a button that pages through it.
  const more = (box, row) => { if (row && box.scrollHeight > box.clientHeight + 6) row.append($('<button data-act="more">More</button>')); };
  const page = () => { const b = el.deck.hidden ? el.sheet.firstElementChild : el.deck; if (!b) return; const end = b.scrollTop + b.clientHeight >= b.scrollHeight - 6; b.scrollTo({ top: end ? 0 : b.scrollTop + b.clientHeight * 0.55, behavior: 'smooth' }); };
  const say = p => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(p.name); u.rate = 0.8; u.lang = 'en-US'; speechSynthesis.speak(u); } catch {} };

  function setTags(on) { tagsOn = on; el.parts.setAttribute('aria-pressed', on); el.tags.classList.toggle('on', on); onTags(on); }
  // The student's own choice, from the Names button here or from Settings. Asked for the same thing twice, it does nothing.
  function setNames(on) { on = !!on; if (on && quiz) close(); wanted = on; if (tagsOn === on) return; setTags(on); if (!on && sel && !quiz) close(); }
  function note(id) {
    const i = card.parts.findIndex(p => p.id === id); if (i < 0) return close();
    sel = id; const p = card.parts[i];
    sheet(`<div class="row"><h2>${esc(p.name)}</h2><button class="sq" data-act="close" aria-label="Close">${icon('close')}</button></div>
      <button class="say" data-act="say">Hear it <i>${esc(p.say)}</i></button>
      <dl><dt>What it is</dt><dd>${esc(p.what)}</dd><dt>What it does</dt><dd>${esc(p.does)}</dd><dt>Remember</dt><dd>${esc(p.remember)}</dd></dl>
      <div class="row two"><button data-act="prev">Previous</button><button data-act="next">Next part</button></div>`);
    tags.forEach(t => t.el.classList.toggle('sel', t.id === id)); onPick(id);
  }
  function close() {
    const was = quiz; sel = null; quiz = null; sheet(''); quizBtn.textContent = 'Quiz'; quizBtn.classList.remove('quiet'); tags.forEach(t => t.el.classList.remove('sel')); onPick(null);
    if (was && wanted && !tagsOn) setTags(true); // the quiz is over: the names it hid come back
  }

  function startQuiz(only) {
    const s = saved[card.id] || {}, rank = p => s[p.id] === 0 ? 0 : s[p.id] === 1 ? 2 : 1; // missed ones first, then new ones
    const order = shuffle((only || card.parts).slice()).sort((a, b) => rank(a) - rank(b));
    if (tagsOn) setTags(false); // hidden for the quiz only: the student's choice is not changed
    quiz = { order, i: 0, missed: [], shown: false }; quizBtn.textContent = 'End quiz'; quizBtn.classList.add('quiet'); ask();
  }
  function ask() {
    const q = quiz, p = q.order[q.i];
    if (!p) {
      const n = q.order.length, k = n - q.missed.length;
      sheet(`<h2>You knew ${k} of ${n}</h2><p>${q.missed.length ? 'Look again at: ' + q.missed.map(m => esc(m.name)).join(', ') + '.' : 'Every part on this card. Try the next one.'}</p>
        <div class="row two">${q.missed.length ? '<button data-act="again">Redo the missed</button>' : '<button data-act="deck">Pick a card</button>'}<button class="go" data-act="close">Done</button></div>`);
      onPick(null); return;
    }
    onQuizPart(p.id);
    sheet(q.shown
      ? `<p class="count">${q.i + 1} of ${q.order.length}</p><h2>${esc(p.name)}</h2><p>${esc(p.does)}</p><div class="row two"><button class="miss" data-act="missed">Missed it</button><button class="knew" data-act="knew">Knew it</button></div>`
      : `<p class="count">${q.i + 1} of ${q.order.length}</p><h2>What is the red part?</h2><p>Say it out loud, then check.</p><div class="row two"><button class="go" data-act="show">Show the answer</button></div>`);
  }
  function answer(ok) { if (!quiz?.shown || performance.now() - quiz.at < 450) return; // the second half of a double tap is not an answer
    const p = quiz.order[quiz.i]; mark(card.id, p.id, ok ? 1 : 0); if (!ok) quiz.missed.push(p); quiz.i++; quiz.shown = false; ask(); }

  function deck(open) {
    el.deck.hidden = !open; el.top.querySelector('.card-name').setAttribute('aria-expanded', !!open); if (!open) return;
    // ten films hanging from the light rail; the small pictures are one sheet, in the order of the cards
    el.deck.innerHTML = `<div class="row"><h2>Pick a card</h2><button class="sq" data-act="deckclose" aria-label="Close">${icon('close')}</button></div><div class="rail"></div><div class="grid">${cards.map((c, i) => `<button class="film${c === card ? ' on' : ''}" data-card="${esc(c.id)}"${c === card ? ' aria-current="true"' : ''}><span><b>${esc(c.title)}</b><small>${score(c)} of ${c.parts.length} known</small></span><i class="pic" style="--c:${i % 5};--w:${i / 5 | 0}"></i></button>`).join('')}</div>`; more(el.deck, el.deck.querySelector('.row'));
  }

  const acts = {
    deck: () => { if (quiz) close(); deck(el.deck.hidden); }, deckclose: () => deck(false),
    quiz: () => { deck(false); quiz ? close() : startQuiz(); }, parts: () => { setNames(!tagsOn); onNames?.(wanted); },
    close, say: () => { const p = card.parts.find(p => p.id === sel); p && say(p); },
    more: page, prev: () => step(-1), next: () => step(1), show: () => { if (quiz) { quiz.shown = true; quiz.at = performance.now(); ask(); } },
    knew: () => answer(true), missed: () => answer(false), again: () => startQuiz(quiz.missed),
  };
  const step = d => { const n = card.parts.length, i = card.parts.findIndex(p => p.id === sel); note(card.parts[(i + d + n) % n].id); };
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.act) acts[b.dataset.act]?.(); else if (b.dataset.tag) { hold(); quiz = null; note(b.dataset.tag); } else if (b.dataset.card) { deck(false); onCard(cards.find(c => c.id === b.dataset.card)); }
  });

  return {
    el, note, close, setNames, hold, get selected() { return sel; }, get quizzing() { return !!quiz; }, get tagsOn() { return tagsOn; }, get deckOpen() { return !el.deck.hidden; },
    showParts() { el.parts.hidden = false; },
    coach(t) { if (el.coach.textContent !== (t || '')) el.coach.textContent = t || ''; el.coach.hidden = !t; },
    setCard(c) {
      card = c; close(); still = 0; const name = el.top.querySelector('.card-name'); name.innerHTML = `<b>${esc(c.title)}</b><small>${c.number}/${cards.length}</small>`; name.setAttribute('aria-label', `${c.title}, card ${c.number} of ${cards.length}. Pick a card`);
      el.tags.replaceChildren(); tags = c.parts.map((p, i) => { const b = $(`<button class="tag" data-tag="${esc(p.id)}"><span><i style="background:${PLATE[i % PLATE.length]}"></i><b>${fold(p.name)}</b></span></button>`); el.tags.append(b); return { id: p.id, el: b, side: 0, y: null, show: false, w: 0 }; });
      setTags(tagsOn);
    },
    // covered = how many pixels at the bottom a note is using
    covered: () => el.sheet.hidden ? 0 : innerHeight - el.sheet.getBoundingClientRect().top,
    // A page that knows where the model is drawn puts a function here, and the tags keep off it: { '-1': [], '1': [] }, how far the model stays from the left and from the right edge of the screen, for every 12 px of height.
    outline: null,
    // The same page can know that something lies in front of a part's label spot. dot(id) then gives a place where the part is in sight, in the same form as point(id).
    dot: null,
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
        t.show = !held && !!a && a.facing > (t.show ? -0.32 : -0.08) && a.x > -W * 0.25 && a.x < W * 1.25 && a.y > -H * 0.1 && a.y < H * 1.1;
        t.el.classList.toggle('show', t.show); if (!t.show) { t.y = null; t.side = 0; }
      }
      // Split them evenly: the leftmost half goes left. Points far out on one side stay there while it has room.
      // The side a tag has counts, so it needs a clear reason to change; and it is settled here and now, or a tag that has just come would hop over in the next picture.
      const shown = tags.filter(t => t.show), half = Math.ceil(shown.length / 2), room = Math.max(half, Math.floor((bottom - top) / gap));
      for (let i = 0, again = !held; again && i < 4; i++) {
        again = false; for (const t of shown) t.rank = t.a.x + t.side * 18;
        const wantLeft = shown.sort((a, b) => a.rank - b.rank).filter(t => t.rank < mid).length, cut = Math.min(room, Math.max(shown.length - room, Math.round((half * 2 + wantLeft) / 3)));
        shown.forEach((t, i) => { const s = i < cut ? -1 : 1; if (t.side !== s) { t.side = s; t.y = null; again = true; } });
      }
      for (const t of shown) { side[t.side].push(t); t.w ||= t.el.offsetWidth; t.reach = t.w + 14; }
      const f = held ? 0 : 1 - Math.exp(-dt / 0.08), model = held ? null : this.outline?.();
      // the line of help, and the Names button where it floats over the model: a name under one of them cannot be read
      const lids = [el.coach, el.parts].filter(e => e.style.visibility !== 'hidden').map(e => e.getBoundingClientRect());
      for (const s of [-1, 1]) {
        const L = side[s].sort((a, b) => a.a.y - b.a.y), from = x => s < 0 ? x : W - x;
        if (L.length && !held) rows(L, top, bottom, gap, [...shown.map(t => [from(t.a.x), t.a.y, 160]), ...lids.flatMap(r => [r.top, r.bottom].map(y => [from(s < 0 ? r.left : r.right), y, 500]))], model?.[s]);
        for (const t of L) {
          t.y = t.y == null ? t.want : t.y + (t.want - t.y) * f; const x = s < 0 ? 8 : W - 8 - t.w;
          t.el.style.transform = `translate(${x}px,${t.y - 22}px)`; // the button is 44 high; the tag drawn inside it is 36
          const ex = s < 0 ? x + t.w : x, hot = t.id === sel; lx.strokeStyle = hot ? '#ff5a3c' : '#d9e8f2'; lx.lineWidth = hot ? 2.5 : 1.4; lx.beginPath(); lx.moveTo(ex, t.y); lx.lineTo(ex - s * 10, t.y); lx.lineTo(t.a.x, t.a.y); lx.stroke();
          lx.fillStyle = hot ? '#ff5a3c' : '#d9e8f2'; lx.beginPath(); lx.arc(t.a.x, t.a.y, hot ? 4.5 : 3, 0, 7); lx.fill();
        }
      }
    },
  };
}
