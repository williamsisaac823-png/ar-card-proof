// Live hand: hold up a hand and a detailed one copies it. This file is the page: buttons, words, and the loop that joins camera, pose and drawing.
import { icon, upLink, gearButton, page, settings } from './shell.js';
import { VIEWS } from './hand-views.js';
import { createLive, createSettle, wristTurn, POSES, TIPS } from './hand-pose.js';
import { flat, unflat } from './hand-rig.js';
import { ONE, RAD, DEG, clamp, qmul, slerp, spin, turn } from './hand-math.js';
import { createTracker, advice } from './hand-track.js';
import { createWork, USUAL, about } from './hand-work.js';
import { createNames } from './hand-names.js';
import { createQuiz } from './hand-quiz.js';
import { createPace } from './hand-pace.js';

const $ = (s, r = document) => r.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ui = $('#ui'), view = $('#view'), calm = matchMedia('(prefers-reduced-motion:reduce)'), RAYS = ['Whole hand', 'Thumb', 'Index', 'Middle', 'Ring', 'Little'], PICKS = [['open', 'Open'], ['fist', 'Fist'], ['pinch', 'Pinch'], ['point', 'Point'], ['thumb', 'Thumbs up'], ['spread', 'Spread'], ['little', 'Thumb to little']];
const G = { lock: '<path d="M7 11V8a5 5 0 0110 0v3M5.5 11h13v9.5h-13z"/>', skin: '<path d="M12 3.5c4.5 5 6.5 8 6.5 11a6.5 6.5 0 01-13 0c0-3 2-6 6.5-11zM12 8v12.5"/>', stop: '<path d="M8.5 5.5v13M15.5 5.5v13"/>', quiz: '<path d="M4.5 5h15v11h-8l-4 3.5V16h-3zM10 8.700a2.100 2.100 0 113 1.700c-.7.5-1 .8-1 1.5M12 13.700v.1"/>' }, own = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${G[n]}</svg>`;
ui.innerHTML = `
<section class="start" id="start"><h1>Live hand</h1><p>Hold your hand up to the camera. Its bones, muscles and tendons move with you.</p><p class="err" id="err" role="alert" hidden></p>
<button class="go" id="reload" type="button" hidden>Reload</button><button class="go" id="go" type="button">Turn on the camera</button><button class="plain" id="without" type="button">Use it without a camera</button>
<p class="fine">The camera picture stays on your phone. Nothing is saved or sent. <a href="./#credits">Credits</a></p></section>
<header class="top">${upLink('./#hands')}<h1 class="name">Live hand</h1><button class="sq" id="flip" type="button" hidden>${icon('flip')}</button>${gearButton()}</header>
<div class="slot" id="slot" role="status"></div>
<div class="dock" id="dock"><div class="bends" id="bends" hidden></div><div class="poses" id="poses" role="group" aria-label="Poses" hidden>${PICKS.map(([k, n]) => `<button type="button" data-pose="${k}" aria-pressed="false">${n}</button>`).join('')}</div>
<div class="row"><canvas id="small" width="240" height="180" aria-label="Small camera picture" hidden></canvas><button class="chip shows" id="shows" type="button" aria-expanded="false" aria-controls="lists"><span></span>${icon('next')}</button></div>
<div class="opts" id="opts" hidden></div>
<div class="tools" role="group" aria-label="Tools"><button type="button" id="b-names">${icon('names')}Names</button><button type="button" id="b-lock" aria-label="Lock forearm">${own('lock')}Lock arm</button><button type="button" id="b-glass" aria-label="See-through skin">${own('skin')}See skin</button><button type="button" id="b-stop">${own('stop')}<span>Freeze</span></button><button type="button" id="b-quiz">${own('quiz')}Quiz</button></div></div>
<div class="lists" id="lists" hidden><section role="group" aria-label="Show"><h2>Show</h2>${Object.entries(VIEWS).map(([k, v]) => `<button type="button" data-view="${k}">${v.name}</button>`).join('')}</section><section role="group" aria-label="Part of the hand"><h2>Part of the hand</h2>${RAYS.map((n, i) => `<button type="button" data-ray="${i}">${n}</button>`).join('')}</section></div>`;
document.body.classList.add('starting');

let draw = null, names = null, live = null, work = createWork(), quiz = null, camera = false, begun = false, frozen = false, locked = null, glass = false, card = -1, nameOn = true, quality = 1, ray = 0, what = 'muscles', seenAt = -9, ever = false, pick = 'open', slotKey = '', busy = 0, starts = 0, dead = false, comes = 0, coming = false;
const STOPPED = 'The camera stopped. Turn it on again.', track = createTracker({ small: $('#small'), onLost: () => { if (!document.hidden && !coming) fail(STOPPED); }, onTrouble: () => fail('The hand finder stopped. Check the internet and try again.') });
const now = () => performance.now() / 1000, PALM = spin([0, 1, 0], Math.PI), set = {}; // set: the poses to pick, with pinches closed
// what is on the screen now (cur) follows what is wanted (want), a few hundredths of a second behind
const cur = { v: null, q: [...PALM], x: 0, y: 0, k: 14, wrist: [...ONE] }, want = { v: null, q: [...PALM], x: 0.5, y: 0.5, size: 0, pinched: [0, 0, 0, 0], sure: [true, true, true, true], flip: false }, look = { q: [...ONE], drag: false, free: 0 };
const say = (t, ms = 2200) => { $('.toast')?.remove(); const e = document.createElement('div'); e.className = 'toast'; e.setAttribute('role', 'status'); e.textContent = t; ui.append(e); setTimeout(() => e.remove(), ms); };
const press = (el, on) => el.setAttribute('aria-pressed', !!on);

// ---------- the start ----------
const pace = createPace(); // makes the picture softer when that keeps it quick
const shared = page({ names: { first: true, set: on => { nameOn = on; press($('#b-names'), on); if (!on) names?.clear(); } }, quality: { first: 1, set: q => { quality = q; pace.reset(now()); fit(); } } }); nameOn = shared.names(); quality = shared.quality(); press($('#b-names'), nameOn);
const dpr = () => Math.min(devicePixelRatio || 1, [1.35, 1.8, 2][quality]) * [1, 0.8, 0.64, 0.52][pace.soft];
function fit() { if (!draw) return; draw.size(innerWidth, innerHeight, Math.max(0.7, dpr())); draw.setQuality(pace.soft > 2 ? 0 : quality); }
const opened = (async () => {
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('webgl');
  const { createDrawing } = await import('./hand-draw.js'); // loaded here, so that the page can say so when the 3D library does not come
  draw = await createDrawing(view, { quality }); live = createLive(draw.rig, draw.info.rig.palm); names = createNames(draw, $('#tags'), $('#leads'), i => openCard(i));
  const close = createSettle(draw.rig, draw.info.rig.palm); for (const k in POSES) { close.pinched.fill(0); let P = POSES[k]; for (let i = 0; i < 6; i++) P = close(POSES[k], TIPS[k] || null); set[k] = { v: flat(P), pinched: TIPS[k] ? TIPS[k].map(x => x < 1 ? 1 : 0) : [0, 0, 0, 0] }; }
  cur.v = [...set.rest.v]; want.v = [...set.rest.v]; fit(); await draw.look('muscles'); requestAnimationFrame(loop);
})();
opened.catch(e => fail(e.message === 'webgl' ? 'This browser cannot draw the hand. Update it, or try another one.' : 'The hand did not load. Check the internet, then tap Reload.', true));
view.addEventListener('webglcontextlost', e => { e.preventDefault(); fail('The picture stopped. Tap Reload to go on.', true); });
// dead: nothing on this page can go on, only Reload helps, and no later message may hide that
function fail(text, over) {
  if (dead && !over) return; dead = !!over; const e = $('#err'); e.textContent = text; e.hidden = false; starts++; busy = 0; if (camera || track.on) track.stop(); camera = false;
  if (quiz) { const [v, r, g] = quizBack; leaveQuiz(); if (!dead) show(v, g, r); } home(true);
}
function home(on) { begun = !on; $('#start').hidden = !on; document.body.classList.toggle('starting', on); if (on) $('#flip').hidden = true; fresh(); }
function fresh() { const a = $('#go'), b = $('#without'); a.textContent = 'Turn on the camera'; b.textContent = 'Use it without a camera'; a.disabled = b.disabled = false; a.hidden = b.hidden = dead; $('#reload').hidden = !dead; }
$('#reload').onclick = () => location.reload();
const WHY = { NotAllowedError: 'The camera is not allowed for this page. Tap the page menu in the address bar, open Website Settings, set Camera to Allow, and try again.', NotFoundError: 'No camera was found on this device.', NotReadableError: 'Another app is using the camera. Close it and try again.' };
// every start has a number. A newer choice raises it, and an older start that is still waiting ends without a sound
$('#go').onclick = async () => {
  if (busy) return; const me = ++starts, old = () => me !== starts, b = $('#go'); fresh(); busy = 1; b.disabled = true; $('#err').hidden = true; b.textContent = 'Loading the hand…'; const ready = track.ready(); ready.catch(() => {});
  try { await opened; } catch { return; } if (old()) return; // its own message is up
  b.textContent = 'Starting the camera…'; let on; try { on = await track.start(true); } catch (e) { if (!old()) fail(WHY[e.name] || 'The camera did not start. Try again.'); return; } if (old()) return; if (!on) return fail(STOPPED);
  b.textContent = 'Loading the hand finder…'; try { await ready; } catch { if (!old()) fail('The hand finder did not load. Check the internet and try again.'); return; } if (old()) return; if (!track.on) return fail(STOPPED);
  busy = 0; camera = true; ever = false; seenAt = -9; startWith();
};
$('#without').onclick = async () => { const me = ++starts, b = $('#without'); busy = 0; track.stop(); fresh(); $('#err').hidden = true; b.disabled = true; b.textContent = 'Loading the hand…'; try { await opened; } catch { return; } if (me !== starts) return; camera = false; startWith(); choosePose('open'); };
// back on the page: the camera goes on, or the first screen says that it stopped
async function comeBack() { if (!camera || !begun || busy || coming || document.hidden || fed) return; const me = ++comes; coming = true; try { await track.resume(); } catch {} if (me !== comes) return; coming = false; if (!track.on && camera && begun) fail(STOPPED); }
function startWith() { home(false); $('#small').hidden = !camera; $('#poses').hidden = camera; const f = $('#flip'); f.hidden = false; f.setAttribute('aria-label', camera ? 'Use the other camera' : 'Turn the hand over'); live.reset(); work.reset(); slotKey = ''; freeze(false); look.q = [...ONE]; look.turn = 0; view.focus({ preventScroll: true }); }
$('#flip').onclick = async () => { if (!camera) { look.turn = (look.turn || 0) + Math.PI; return; } if (busy) return; busy = 1; const me = starts; ever = false; seenAt = -9; live.reset(); try { await track.start(!track.front); } catch { if (me !== starts) return; say('That camera did not start.'); try { await track.start(true); } catch { if (me === starts) fail('The camera did not start. Try again.'); return; } } if (me !== starts) return; busy = 0; if (!track.on) comeBack(); };

// ---------- the buttons ----------
$('#b-names').onclick = () => { nameOn = !nameOn; press($('#b-names'), nameOn); settings.set('names', nameOn); if (!nameOn) names.clear(); };
$('#b-lock').onclick = () => { locked = locked ? null : turn(cur.q, draw.rig.axis); press($('#b-lock'), locked); if (locked) say('The forearm stays. Bend your wrist.'); };
$('#b-glass').onclick = () => show(what, !glass);
$('#b-stop').onclick = () => freeze(!frozen);
function freeze(on) { frozen = on; press($('#b-stop'), on); $('#b-stop span').textContent = on ? 'Frozen' : 'Freeze'; if (on) say('Frozen. Drag to turn it.'); }
$('#b-quiz').onclick = () => startQuiz();
let showing = 0; const lists = $('#lists'), shows = $('#shows'); function panel(on) { lists.hidden = !on; shows.setAttribute('aria-expanded', on); }
shows.onclick = () => panel(lists.hidden);
async function show(v, g = glass, r = ray) { const old = [what, glass, ray], me = ++showing; [what, glass, ray] = [v, g, r]; labels(); shows.setAttribute('aria-busy', 'true'); try { await draw.look(v, g, r); } catch { say('That layer did not load. Check the internet.'); if (me === showing) { [what, glass, ray] = old; labels(); } return false; } finally { shows.removeAttribute('aria-busy'); } if (me !== showing) return true; names.clear(); if (card >= 0 && !draw.shown(card)) closeCard(); labels(); return true; }
function labels() { press($('#b-glass'), glass); $('span', shows).innerHTML = `${VIEWS[what].name}<em${ray ? '' : ' class="all"'}> · ${RAYS[ray]}</em>`; shows.setAttribute('aria-label', `Showing ${VIEWS[what].name}, ${RAYS[ray]}. Change`); lists.querySelectorAll('[data-view]').forEach(b => press(b, b.dataset.view === what)); lists.querySelectorAll('[data-ray]').forEach(b => press(b, +b.dataset.ray === ray)); $('#bends').hidden = !ray || !!quiz; bends(true); }
lists.onclick = async e => { const b = e.target.closest('button'); if (!b) return; await show(b.dataset.view || what, glass, b.dataset.ray ? +b.dataset.ray : ray); if (innerWidth < 900 || innerHeight <= 500) { panel(false); shows.focus({ preventScroll: true }); } };
labels();
function choosePose(k) { pick = k; $('#poses').querySelectorAll('button').forEach(b => press(b, b.dataset.pose === k)); if (frozen) freeze(false); }
$('#poses').onclick = e => { const k = e.target.closest('[data-pose]')?.dataset.pose; if (k) choosePose(k); };

// ---------- the words: one place, one thing at a time ----------
const slot = $('#slot');
function words(key, html, full) { if (key === slotKey) return; slotKey = key; slot.innerHTML = html; slot.classList.toggle('full', !!full); }
function openCard(i) { if (quiz) return; card = i; draw.choose(i); if (camera && !frozen) card = i; }
function closeCard() { card = -1; draw?.choose(-1); }
const hear = t => { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = 0.8; speechSynthesis.speak(u); } catch {} };
slot.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b) return; if (b.dataset.do === 'close') quiz ? endQuiz() : closeCard(); else if (b.dataset.do === 'camera') comeBack(); else if (b.dataset.do === 'hear') hear(draw.parts[card].name); });
const X = l => `<button class="sq" type="button" data-do="close" aria-label="${l}">${icon('close')}</button>`;
function talk(t) {
  if (!begun) return; if (quiz) return askWords();
  if (card >= 0) { const p = draw.parts[card]; return words('card' + card, `<div class="head"><div><h2>${esc(p.name)}</h2>${p.latin && p.latin !== p.name ? `<small lang="la">${esc(p.latin)}</small>` : ''}</div>${X('Close')}</div><p class="what">${esc(p.what)}${p.nerve ? ` Nerve: ${esc(p.nerve)}.` : ''}</p><button class="say" type="button" data-do="hear">Hear it<i>${esc(p.say)}</i></button>`, true); }
  if (camera && !frozen && track.paused) return words('camera-paused', '<p class="big">The camera is paused</p><p class="sub">A call or another app may be using it. It goes on by itself when they let go.</p><button class="say" type="button" data-do="camera">Turn it on again</button>', true);
  if (camera && !frozen && track.mending) return words('help-mend', '<p class="big">One moment</p><p class="sub">The hand finder stopped. It is starting again.</p>');
  if (camera && !frozen && t - seenAt > (ever ? 0.6 : 0)) { const [a, b] = advice({ light: track.light, hand: ever ? track.lastHand : null, ever }); return words('help' + a, `<p class="big">${a}</p><p class="sub">${b}</p>`); }
  const m = work.now; if (m) return words('work' + m.id + m.plain + m.says, `<p class="big">${esc(m.plain)}: <i>${esc(m.term.toLowerCase())}</i></p><p class="sub">Muscles for this: ${esc(m.says)}</p>`);
  words('hint' + camera + frozen, frozen ? '<p class="sub">Frozen. Drag to turn it, tap a part to learn it.</p>' : camera ? '<p class="sub">Bend, spread or pinch. Tap a part to learn it.</p>' : '<p class="sub">Pick a pose. Drag to turn it, tap a part to learn it.</p>');
}
// ---------- the angles of one finger ----------
let bendT = 0; const shownBend = {};
function bends(now0) {
  const el = $('#bends'); if (!draw || !ray || quiz) return; const v = want.v, k = (ray - 2) * 4, J = ray === 1 ? [['Knuckle', v[19], 'm'], ['End joint', v[20], 'i']] : [['Knuckle', v[k], 'f'], ['Middle joint', v[k + 2], 'p'], ['End joint', v[k + 3], 'd']], ok = ray === 1 || want.sure[ray - 2];
  const html = `${J.map(([n, a, u]) => { const id = ray + u, deg = a * DEG; if (shownBend[id] === undefined || Math.abs(deg - shownBend[id]) > 3.6) shownBend[id] = about(a); const d = shownBend[id], pc = x => clamp(x / 120 * 100, 0, 100); return `<div class="${ok ? '' : 'dimmed'}"><span>${n}</span><b>${ok ? `about ${Math.max(0, d)}°` : 'hidden'}</b><i><u style="left:${pc(USUAL[u][0])}%;width:${pc(USUAL[u][1] - USUAL[u][0])}%"></u>${ok ? `<s style="width:${pc(d)}%"></s>` : ''}</i></div>`; }).join('')}<p>Blue band: a usual full bend. A rough guide, not for diagnosis.</p>`; if (now0 || el._h !== html) { el.innerHTML = html; el._h = html; }
}

// ---------- the quiz ----------
let quizBack = null;
async function startQuiz() { closeCard(); panel(false); quizBack = [what, ray, glass]; quiz = createQuiz(); document.body.classList.add('quizzing'); if (frozen) freeze(false); names.clear(); $('.tools').hidden = true; shows.hidden = true; $('#poses').hidden = true; $('#bends').hidden = true; await step1(); }
function leaveQuiz() { quiz = null; quizHold = 0; document.body.classList.remove('quizzing'); $('#opts').hidden = true; $('.tools').hidden = false; shows.hidden = false; $('#poses').hidden = camera; draw.choose(-1); work.reset(); slotKey = ''; labels(); }
async function endQuiz() { const [v, r, g] = quizBack; leaveQuiz(); if (!camera) choosePose('open'); await show(v, g, r); slotKey = ''; }
async function step1() { slotKey = ''; draw.choose(-1); if (quiz.q) { await show(quiz.q.view, false, 0); if (!camera) choosePose('open'); } if (quiz) options(); }
function askWords() {
  const { q, stage, at, many, right } = quiz, head = t => `<div class="head"><div><span class="count">${stage === 'end' ? 'Quiz' : `Question ${at + 1} of ${many}`}</span><h2>${t}</h2></div>${X('Stop the quiz')}</div>`;
  if (stage === 'end') return words('q-end', head(`${right} of ${many} right`) + `<p class="what">${right === many ? 'All of them. Well done.' : 'Go again and the questions change.'}</p>`, true);
  if (stage === 'act') return words('q-act' + at + (camera && track.paused), head(esc(q.act)) + `<p class="what">${camera && track.paused ? 'The camera is paused. A call or another app may be using it.' : camera ? 'Do it in front of the camera.' : 'Tap “Show me” and watch the hand.'}</p>`, true);
  if (stage === 'ask') return words('q-ask' + at + quiz.tried, head(esc(q.ask)) + (quiz.tried ? `<p class="what no">That is the ${esc(draw.parts.find(p => p.id === quiz.tried)?.name.toLowerCase() || 'wrong part')}. Try once more.</p>` : q.tap ? '<p class="what">Tap it on the hand.</p>' : ''), true);
  words('q-told' + at, head(quiz.ok ? '<span class="yes">Right</span>' : `<span class="no">Not quite</span>`) + `<p class="what">${esc(q.why)}</p>`, true);
}
function options() {
  const o = $('#opts'), { q, stage } = quiz; o.hidden = stage === 'ask' && !!q.tap; const last = quiz.at + 1 === quiz.many;
  o.innerHTML = stage === 'end' ? '<button class="go" type="button" data-q="again">Go again</button><button class="plain" type="button" data-q="stop">Back to the hand</button>' : stage === 'act' ? `<button class="${camera ? 'plain' : 'go'}" type="button" data-q="show">${camera ? 'I did it' : 'Show me'}</button>` : stage === 'told' ? (q.pick ? quiz.options.map(a => `<button type="button" disabled class="${a === q.pick[0] ? 'right' : a === quiz.tried ? 'wrong' : ''}">${esc(a)}</button>`).join('') : '') + `<button class="go" type="button" data-q="next">${last ? 'See how you did' : 'Next'}</button>` : quiz.options.map(a => `<button type="button" data-a="${esc(a)}">${esc(a)}</button>`).join('');
  if (stage === 'told') { const i = q.tap ? draw.index(q.tap) : -1; if (i >= 0) draw.choose(i); }
}
$('#opts').onclick = async e => { const b = e.target.closest('button'); if (!b || !quiz) return; const d = b.dataset; if (d.a) { quiz.answer(d.a); options(); } else if (d.q === 'show') { if (!camera) { choosePose(quiz.q.show); await new Promise(r => setTimeout(r, 900)); if (!quiz) return; } quiz.did(); options(); } else if (d.q === 'next') { quiz.next(); await step1(); } else if (d.q === 'again') { quiz = createQuiz(); await step1(); } else if (d.q === 'stop') endQuiz(); };

// ---------- fingers and mouse on the hand: drag turns, tap names ----------
let down = null;
view.addEventListener('pointerdown', e => { if (down) return; down = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: 0 }; view.setPointerCapture?.(e.pointerId); if (innerWidth < 900 || innerHeight <= 500) panel(false); });
const turnBy = (dx, dy) => { const s = draw.st.flip ? -1 : 1; look.q = qmul(qmul(spin([0, 1, 0], dx * s), spin([1, 0, 0], dy)), look.q); };
view.addEventListener('pointermove', e => { if (!down || e.pointerId !== down.id || !draw) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; down.x = e.clientX; down.y = e.clientY; down.far = Math.max(down.far, Math.hypot(e.clientX - down.x0, e.clientY - down.y0)); if (down.far > 7) { look.drag = true; look.turn = 0; turnBy(dx * 0.009, dy * 0.009); } });
const up = e => { if (!down || e.pointerId !== down.id) return; const tap = down.far <= 7 && e.type === 'pointerup'; down = null; look.drag = false; look.free = now(); if (tap && draw && begun) tapped(e.clientX, e.clientY); }; view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
function tapped(x, y) { const i = draw.under(x, y, 12); if (quiz) { if (quiz.stage === 'ask' && quiz.q.tap && i >= 0) { quiz.answer(draw.parts[i].id); options(); } return; } if (i < 0 || i === card) closeCard(); else openCard(i); }
view.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key]; if (k && draw) { e.preventDefault(); look.free = now(); turnBy(...k); } });
addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (!lists.hidden) { panel(false); shows.focus(); } else if (quiz) endQuiz(); else closeCard(); });

// ---------- a look at the camera, or a made-up hand from a check ----------
function take(h, t) {
  if (h === undefined) return; if (!h) { if (t - seenAt > 0.3) live.reset(true); return; }
  const r = live.see(h, t); if (!r) return; if (t - seenAt > 0.3) { cur.fast = 1; } seenAt = t; ever = true; if (frozen) return;
  want.v = flat(r.pose); want.q = r.q; want.flip = r.right !== track.front; want.x = track.front ? 1 - r.place.x : r.place.x; want.y = r.place.y; want.size = r.place.size; want.pinched = r.pinched; want.sure = r.sure; work.see(r.pose, t, r.pinched);
  if (quiz?.stage === 'act' && quiz.q.seen(r.pose, r.pinched)) { quizHold += 1; if (quizHold > 6) { quizHold = 0; quiz.did(); options(); } } else quizHold = 0;
}
let quizHold = 0, fed = false;
// the free space for the hand: between the words and the buttons
function box() {
  const W = innerWidth, H = innerHeight, side = H <= 500 && W >= 560, wide = W >= 900 && !side; if (!begun) return { l: 10, r: W - 10, t: 64, b: H * 0.52, side, wide };
  const s = slot.getBoundingClientRect(), d = $('#dock').getBoundingClientRect(), t = $('.top').getBoundingClientRect().bottom + 6;
  if (side) { const o = $(quiz ? '#opts' : '.tools').getBoundingClientRect(); return { l: (quiz ? s.right + 6 : Math.max(s.right, d.right) + 14), r: o.width ? o.left - 8 : $('.top').lastElementChild.getBoundingClientRect().right, t: 56, b: H - 8, side, wide }; } // measured, because a phone on its side keeps both ends free for its rounded corners
  return { l: wide ? 20 : 8, r: W - (wide ? 210 : 8), t: Math.max(t + 62, slotKey[0] === 'c' || slotKey[0] === 'q' ? s.bottom + 8 : 0), b: Math.min(d.top - 8, H - 16), side, wide };
}
// ---------- every picture ----------
let last = 0, aim = null, space = null;
function loop(ms) {
  requestAnimationFrame(loop); const t = ms / 1000, dt = clamp(t - last, 0.001, 0.1), rawDt = ms - last * 1000; last = t;
  const T = now(); if (camera && begun && !fed) take(track.read(performance.now()), T);
  const here = camera && T - seenAt < 0.3, idle = !begun || (camera && !here && !frozen), hold = camera && T - seenAt < 0.32; let tau = 0.036; if (camera && !here && !frozen) work.reset(); // no hand, no muscles at work
  if (!camera && begun) { const s = set[pick]; want.v = s.v; want.pinched = s.pinched; want.q = PALM; want.flip = false; want.x = want.y = 0.5; want.size = 0; want.sure = [true, true, true, true]; tau = 0.13; }
  else if (idle && !hold) { const w = calm.matches ? 0 : Math.sin(T * 0.8), P = set.rest.v; want.v = calm.matches ? P : P.map((x, i) => i < 16 && i % 4 !== 1 ? x * (1 + 0.16 * Math.sin(T * 1.1 + Math.floor(i / 4) * 0.5)) : x); want.q = qmul(spin([0, 1, 0], 0.32 * w + 0.12), PALM); want.x = want.y = 0.5; want.size = 0; want.pinched = [0, 0, 0, 0]; tau = 0.22; }
  if (cur.fast) { tau = 0.012; cur.fast = 0; }
  if (frozen && want.held) { want.v = want.held.v; want.q = want.held.q; } want.held = frozen ? want.held || { v: want.v, q: want.q } : null;
  const a = 1 - Math.exp(-dt / tau); if (want.flip !== draw.st.flip) { if (locked) locked = [-locked[0], locked[1], locked[2]]; draw.st.flip = want.flip; cur.q = [...want.q]; } cur.v = cur.v.map((x, i) => x + (want.v[i] - x) * a); cur.q = slerp(cur.q, want.q, a);
  if (look.turn) { const s = Math.sign(look.turn) * Math.min(Math.abs(look.turn), dt * 7); look.turn -= s; if (Math.abs(look.turn) < 1e-3) look.turn = 0; look.q = qmul(spin([0, 1, 0], s), look.q); }
  if (camera && !frozen && !look.drag && T - look.free > 0.7) look.q = slerp(look.q, ONE, 1 - Math.exp(-dt / 0.18));
  const arm = locked && begun ? wristTurn(draw.rig, cur.q, locked) : { q: ONE }; cur.wrist = slerp(cur.wrist, arm.q, 1 - Math.exp(-dt / 0.06)); const P = unflat(cur.v, cur.wrist), W = draw.setPose(P), q = draw.st.q = qmul(look.q, cur.q);
  if (!camera && begun) { want.shown = P; work.see(P, T, Math.max(...cur.v.map((x, i) => Math.abs(x - want.v[i]))) < 0.12 ? want.pinched : [0, 0, 0, 0]); }
  // stay quick: softer when the pictures come too slowly for a while. Before the drawing: a new size empties the canvas, and it would be shown empty
  if (begun && pace.frame(rawDt, T, camera ? 0.6 * track.stats.ms : 0)) fit();
  place(W, q, dt); draw.work(quiz ? (quiz.stage === 'told' && quiz.q.light ? quiz.q.light.map(i => [i, 1]) : []) : begun && work.now ? work.now.does : []);
  draw.poll(); draw.render(dt, ms); talk(T); if (T - bendT > 0.15) { bendT = T; bends(); }
  const b = aim, side = b.side; if (begun && nameOn && !quiz && (here || !idle)) { const wide = b.wide, m = $('#small'), low = wide && camera ? innerHeight - 190 : b.b; names.pick(ms, wide ? 4 : 2); names.layout({ l: { x: side ? space.l : wide ? 24 : 10, t: b.t, b: low }, r: { x: side ? innerWidth - space.r : wide ? 222 : 10, t: b.t, b: b.b } }, dt); } else if (names.live.size) names.clear();
}
let armLen = 7.6; // a forearm that comes in from the side may run off the edge of the picture
// size and place: the whole hand always inside the free space
function place(W, q, dt) {
  const st = draw.st, b = space = box(); aim ||= { ...b }; const e = 1 - Math.exp(-dt / 0.16); for (const k of ['l', 'r', 't', 'b']) aim[k] += (b[k] - aim[k]) * e; aim.side = b.side; aim.wide = b.wide;
  const all = draw.points(), lie = turn(q, turn(P0(W), draw.rig.axis)); armLen += (7.6 - 4.2 * clamp(Math.abs(lie[0]) * 1.5 - 0.6, 0, 1) - armLen) * e; const arm = turn(P0(W), draw.rig.axis).map(x => x * armLen), pts = ray ? [all[ray * 4 - 3].map(x => x * (ray > 1 ? 0.3 : 0.75)), ...all.slice(ray * 4 - 3, ray * 4 + 1)] : [...all, arm], R = pts.map(p => { const r = turn(q, p); return [st.flip ? -r[0] : r[0], r[1]]; }), x0 = Math.min(...R.map(p => p[0])) - 1.2, x1 = Math.max(...R.map(p => p[0])) + 1.2, y0 = Math.min(...R.map(p => p[1])) - 1, y1 = Math.max(...R.map(p => p[1])) + 1.2;
  const bw = aim.r - aim.l, bh = aim.b - aim.t, near = want.size ? clamp(0.88 + (want.size - 0.12) * 0.5, 0.85, 1.08) : 1, most = Math.min(bh / (ray ? 14.5 : 24.5), bw / (ray ? 8.5 : 14)) * near, k = Math.min(most, bw / (x1 - x0), bh / (y1 - y0)); cur.k += (k - cur.k) * (cur.first ? 1 - Math.exp(-dt / 0.2) : 1); st.k = Math.min(cur.k, bw / (x1 - x0) * 1.03, bh / (y1 - y0) * 1.03);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, px = (aim.l + aim.r) / 2 + (want.x - 0.5) * bw * 0.6, py = (aim.t + aim.b) / 2 + (want.y - 0.5) * bh * 0.6, hw = (x1 - x0) / 2 * st.k, hh = (y1 - y0) / 2 * st.k, X = clamp(px, Math.min(aim.l + hw, (aim.l + aim.r) / 2), Math.max(aim.r - hw, (aim.l + aim.r) / 2)), Y = clamp(py, Math.min(aim.t + hh, (aim.t + aim.b) / 2), Math.max(aim.b - hh, (aim.t + aim.b) / 2));
  const wx = (X - st.W / 2) / st.k - cx, wy = (st.H / 2 - Y) / st.k - cy, s = cur.first ? 1 - Math.exp(-dt / 0.06) : 1; cur.x += (wx - cur.x) * s; cur.y += (wy - cur.y) * s; st.at = [cur.x, cur.y]; cur.first = 1;
}
const P0 = () => cur.wrist;
addEventListener('resize', () => { fit(); aim = null; cur.first = 0; });
document.addEventListener('visibilitychange', () => { if (document.hidden) return pace.pause(now()); pace.reset(now()); fit(); comeBack(); });
addEventListener('pagehide', () => { comes++; coming = false; track.stop(); }); // whoever leaves the page has left the camera too
addEventListener('pageshow', e => { if (e.persisted) comeBack(); });
// for the checks: a made-up hand instead of the camera, and what the page is doing
window.__hand = { feed(h, t) { fed = true; if (!camera) { camera = true; startWith(); } take(h, t ?? now()); return live.right; }, unfeed() { fed = false; }, get draw() { return draw; }, get live() { return live; }, get track() { return track; }, get work() { return work.now; }, get names() { return names; }, get quiz() { return quiz; }, cur, want, show, freeze, choosePose, look, get state() { return { begun, camera, frozen, locked: !!locked, glass, what, ray, card: card >= 0 ? draw.parts[card].id : null, nameOn, soft: pace.soft, dead, k: draw.st.k, flip: draw.st.flip, box: aim, tags: [...names.live.keys()].map(i => draw.parts[i].id), slot: slot.textContent, frame: pace.middle, track: track.stats }; } };
