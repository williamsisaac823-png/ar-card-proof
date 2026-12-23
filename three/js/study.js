// Everything the student reads and presses: the card picker, name tags, notes and the quiz. Knows nothing about cameras.
import { PLATE } from './specimen.js';

const $ = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstElementChild; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'ar-cards-progress-v1';
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function createStudy({ root, cards, onCard, onPick, onTags, onQuizPart, partsText = on => on ? 'Hide parts' : 'Parts' }) {
  // progress stays on this phone: { cardId: { partId: 1 knew | 0 missed } }
  let saved = {}; try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && typeof s === 'object') saved = s; } catch {}
  const mark = (c, p, v) => { (saved[c] ||= {})[p] = v; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const score = c => c.parts.filter(p => saved[c.id]?.[p.id] === 1).length;

  const el = {
    top: $(`<header class="top"><a class="chip" href="./" aria-label="Back to all versions">&#8592;</a><button class="chip card-name" data-act="deck"></button><button class="chip" data-act="quiz">Quiz</button></header>`),
    lines: $('<canvas class="lines"></canvas>'), tags: $('<div class="tags"></div>'),
    parts: $('<button class="parts" data-act="parts" hidden>Parts</button>'),
    coach: $('<div class="coach" role="status" hidden></div>'),
    sheet: $('<section class="sheet" hidden></section>'),
    deck: $('<section class="deck" hidden></section>'),
  };
  root.append(el.lines, el.tags, el.parts, el.coach, el.top, el.sheet, el.deck);
  const lx = el.lines.getContext('2d');
  let card = null, sel = null, tagsOn = false, quiz = null, tags = [];

  const sheet = html => { el.sheet.innerHTML = html || ''; el.sheet.hidden = !html; el.sheet.scrollTop = 0; more(el.sheet, el.sheet.querySelector('.two')); };
  // A hand in the air cannot scroll, so text that does not fit gets a button that pages through it.
  const more = (box, row) => { if (row && box.scrollHeight > box.clientHeight + 6) row.append($('<button data-act="more">More</button>')); };
  const page = () => { const b = el.deck.hidden ? el.sheet : el.deck, end = b.scrollTop + b.clientHeight >= b.scrollHeight - 6; b.scrollTo({ top: end ? 0 : b.scrollTop + b.clientHeight * 0.55, behavior: 'smooth' }); };
  const say = p => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(p.name); u.rate = 0.8; u.lang = 'en-US'; speechSynthesis.speak(u); } catch {} };

  function setTags(on) { tagsOn = on; el.parts.textContent = partsText(on); el.parts.setAttribute('aria-pressed', on); el.tags.classList.toggle('on', on); onTags(on); }
  function note(id) {
    const i = card.parts.findIndex(p => p.id === id); if (i < 0) return close();
    sel = id; const p = card.parts[i];
    sheet(`<div class="row"><h2>${esc(p.name)}</h2><button class="x" data-act="close" aria-label="Close">&#215;</button></div>
      <button class="say" data-act="say">Hear it <i>${esc(p.say)}</i></button>
      <dl><dt>What it is</dt><dd>${esc(p.what)}</dd><dt>What it does</dt><dd>${esc(p.does)}</dd><dt>Remember</dt><dd>${esc(p.remember)}</dd></dl>
      <div class="row two"><button data-act="prev">Back</button><button data-act="next">Next part</button></div>`);
    tags.forEach(t => t.el.classList.toggle('sel', t.id === id)); onPick(id);
  }
  function close() { sel = null; quiz = null; sheet(''); el.top.querySelector('[data-act=quiz]').textContent = 'Quiz'; tags.forEach(t => t.el.classList.remove('sel')); onPick(null); }

  function startQuiz(only) {
    const s = saved[card.id] || {}, rank = p => s[p.id] === 0 ? 0 : s[p.id] === 1 ? 2 : 1; // missed ones first, then new ones
    const order = shuffle((only || card.parts).slice()).sort((a, b) => rank(a) - rank(b));
    setTags(false); quiz = { order, i: 0, missed: [], shown: false }; el.top.querySelector('[data-act=quiz]').textContent = 'End quiz'; ask();
  }
  function ask() {
    const q = quiz, p = q.order[q.i];
    if (!p) {
      const n = q.order.length, k = n - q.missed.length;
      sheet(`<h2>You knew ${k} of ${n}</h2><p>${q.missed.length ? 'Look again at: ' + q.missed.map(m => esc(m.name)).join(', ') + '.' : 'Every part on this card. Try the next one.'}</p>
        <div class="row two">${q.missed.length ? '<button data-act="again">Redo the missed</button>' : '<button data-act="deck">Pick a card</button>'}<button data-act="close">Done</button></div>`);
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
    el.deck.hidden = !open; if (!open) return;
    el.deck.innerHTML = `<div class="row"><h2>Pick a card</h2><button class="x" data-act="deckclose" aria-label="Close">&#215;</button></div><div class="grid">${cards.map(c => `<button data-card="${esc(c.id)}" class="${c === card ? 'on' : ''}"><b>${esc(c.title)}</b><span>${score(c)} of ${c.parts.length} known</span></button>`).join('')}</div>`; more(el.deck, el.deck.querySelector('.row'));
  }

  const acts = {
    deck: () => { if (quiz) close(); deck(el.deck.hidden); }, deckclose: () => deck(false),
    quiz: () => { deck(false); quiz ? close() : startQuiz(); }, parts: () => { if (quiz) close(); setTags(!tagsOn); if (!tagsOn && sel) close(); },
    close, say: () => { const p = card.parts.find(p => p.id === sel); p && say(p); },
    more: page, prev: () => step(-1), next: () => step(1), show: () => { if (quiz) { quiz.shown = true; quiz.at = performance.now(); ask(); } },
    knew: () => answer(true), missed: () => answer(false), again: () => startQuiz(quiz.missed),
  };
  const step = d => { const n = card.parts.length, i = card.parts.findIndex(p => p.id === sel); note(card.parts[(i + d + n) % n].id); };
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.act) acts[b.dataset.act]?.(); else if (b.dataset.tag) { quiz = null; note(b.dataset.tag); } else if (b.dataset.card) { deck(false); onCard(cards.find(c => c.id === b.dataset.card)); }
  });

  return {
    el, note, close, get selected() { return sel; }, get quizzing() { return !!quiz; }, get tagsOn() { return tagsOn; }, get deckOpen() { return !el.deck.hidden; },
    showParts() { el.parts.hidden = false; },
    coach(t) { if (el.coach.textContent !== (t || '')) el.coach.textContent = t || ''; el.coach.hidden = !t; },
    setCard(c) {
      card = c; close(); el.top.querySelector('.card-name').innerHTML = `${esc(c.title)} <small>${c.number}/${cards.length}</small>`;
      el.tags.replaceChildren(); tags = c.parts.map((p, i) => { const b = $(`<button class="tag" data-tag="${esc(p.id)}"><i style="background:${PLATE[i % PLATE.length]}"></i>${esc(p.name)}</button>`); el.tags.append(b); return { id: p.id, el: b, side: 0, y: null, show: false, w: 0 }; });
      setTags(tagsOn);
    },
    // covered = how many pixels at the bottom a note is using
    covered: () => el.sheet.hidden ? 0 : innerHeight - el.sheet.getBoundingClientRect().top,
    // point(id) -> { x, y, facing } on screen, or null. mid = the model's centre x. low = pixels at the bottom that buttons use.
    layout(point, mid, dt, low = 84) {
      const W = innerWidth, H = innerHeight, r = Math.min(devicePixelRatio, 2);
      if (el.lines.width !== Math.round(W * r) || el.lines.height !== Math.round(H * r)) { el.lines.width = Math.round(W * r); el.lines.height = Math.round(H * r); }
      lx.setTransform(r, 0, 0, r, 0, 0); lx.clearRect(0, 0, W, H); if (!tagsOn || !card) return;
      const top = el.top.getBoundingClientRect().bottom + 12, bottom = H - Math.max(this.covered(), low) - 12, gap = 40, room = Math.max(1, Math.floor((bottom - top) / gap));
      const side = { '-1': [], '1': [] };
      for (const t of tags) {
        const a = t.a = point(t.id); // hide what is on the far side; two limits so a tag does not flicker at the edge
        t.show = !!a && a.facing > (t.show ? -0.32 : -0.08) && a.x > -W * 0.25 && a.x < W * 1.25 && a.y > -H * 0.1 && a.y < H * 1.1;
        t.el.classList.toggle('show', t.show); if (!t.show) { t.y = null; t.side = 0; continue; }
        t.rank = a.x + (t.side || 0) * 18; // a tag needs a clear reason to change sides
      }
      // Split them evenly: the leftmost half goes left. Points far out on one side stay there while it has room.
      const shown = tags.filter(t => t.show).sort((a, b) => a.rank - b.rank); let cut = Math.ceil(shown.length / 2);
      const wantLeft = shown.filter(t => t.rank < mid).length; cut = Math.min(room, Math.max(shown.length - room, Math.round((cut * 2 + wantLeft) / 3)));
      shown.forEach((t, i) => { t.side = i < cut ? -1 : 1; side[t.side].push(t); });
      const f = 1 - Math.exp(-dt / 0.08);
      for (const s of [-1, 1]) {
        const L = side[s].sort((a, b) => a.a.y - b.a.y); const g = Math.min(gap, (bottom - top) / Math.max(1, L.length));
        let y = top + g / 2; for (const t of L) { t.want = Math.max(y, t.a.y); y = t.want + g; }
        y = bottom - g / 2; for (let i = L.length - 1; i >= 0; i--) { L[i].want = Math.min(L[i].want, y); y = L[i].want - g; }
        for (const t of L) {
          t.y = t.y == null ? t.want : t.y + (t.want - t.y) * f; t.w ||= t.el.offsetWidth; const x = s < 0 ? 8 : W - 8 - t.w;
          t.el.style.transform = `translate(${x}px,${t.y - 18}px)`;
          const ex = s < 0 ? x + t.w : x, hot = t.id === sel; lx.strokeStyle = hot ? '#ff5a3c' : '#fff'; lx.lineWidth = hot ? 2.5 : 1.4; lx.beginPath(); lx.moveTo(ex, t.y); lx.lineTo(ex - s * 10, t.y); lx.lineTo(t.a.x, t.a.y); lx.stroke();
          lx.fillStyle = hot ? '#ff5a3c' : '#fff'; lx.beginPath(); lx.arc(t.a.x, t.a.y, hot ? 4.5 : 3, 0, 7); lx.fill();
        }
      }
    },
  };
}
