// The looks page: one 3D skull, four screens, three looks. A look is a set of screen templates here, its styles in css/looks.css,
// and a "ramp": the four colours, dark to light, that the light on the model is turned into.
import * as THREE from 'three';
import { createSpecimen } from './specimen.js';
import { applyLook } from './look.js';

const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const stage = $('#stage'), over = $('.over', stage), flood = $('.flood', stage), canvas = $('#view'), glow = $('#glow'), toast = $('#toast'), about = $('#about');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const cards = (await fetch('data/cards.json').then(r => r.json())).cards.slice(0, 10); // the ten cards these looks were drawn with: each has a small picture of its own here
const skull = cards[0], part = id => skull.parts.find(p => p.id === id);
const TAGS = ['frontal-bone', 'zygomatic-bones', 'mandible'];

const state = { look: 'a', step: 'home', part: 'zygomatic-bones', band: 'bones', tries: [], thread: [], yaw: 0.5, tilt: 0.06 };

// ---------- the quiz question (answers and explanations follow the notes in cards.json) ----------
const MARKED = 'maxillae';
const ANSWERS = [
  { id: 'mandible', mark: 'close', say: 'Close. The mandible is the lower jaw. This one is the upper jaw and holds the upper teeth.' },
  { id: 'maxillae', mark: 'right', say: 'Yes. Two maxillae join in the middle to form the upper jaw. They hold the upper teeth.' },
  { id: 'zygomatic-bones', mark: 'wrong', say: 'Not this one. The zygomatic bones are the cheekbones, further out to the sides.' },
  { id: 'nasal-bones', mark: 'wrong', say: 'Not this one. The nasal bones are two small bones higher up, at the bridge of the nose.' },
];
const answer = id => ANSWERS.find(a => a.id === id), solved = () => state.tries.includes(MARKED);

// ---------- what else is in the tool ----------
const ICON = {
  ar: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4M12 8l4 2.2v4.4L12 17l-4-2.4v-4.4z"/>',
  hands: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.500V4a1.500 1.500 0 0 1 3 0v7M14 11V5.500a1.500 1.500 0 0 1 3 0V15a6 6 0 0 1-6 6c-2.500 0-4-1-5.300-3.200L3.600 14a1.500 1.500 0 0 1 2.500-1.600L8 14.500"/>',
  both: '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M8 20H5a1 1 0 0 1-1-1v-3M20 16v3a1 1 0 0 1-1 1h-3M9.500 13V9a1.200 1.200 0 0 1 2.400 0v3V8.200a1.200 1.200 0 0 1 2.400 0V13a3.500 3.500 0 0 1-3.500 3.600c-1.600 0-2.500-.8-3.300-2.200"/>',
  xray: '<path d="M12 3c-4 0-7 2.700-7 6.500 0 2.300 1 3.800 2.500 4.900V17h9v-2.600C18 13.300 19 11.800 19 9.500 19 5.700 16 3 12 3zM9 10h.01M15 10h.01M10 17v3M14 17v3"/>',
  slice: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM3 15.500L21 8.500"/>',
  air: '<path d="M4 19L19 4M14 4h5v5M4 10c2-1.500 4-1.500 6 0M14 15c2-1.500 4-1.500 6 0"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', tick: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', cross: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>', near: '<path d="M5 10c2.300-2.200 4.700-2.200 7 0s4.700 2.200 7 0M5 16c2.300-2.200 4.700-2.200 7 0s4.700 2.200 7 0"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const MODES = [['ar', 'AR', 'Stand the model on your table'], ['hands', 'Hands', 'Move it with your hands in the air'], ['both', 'AR + hands', 'Pick it up in your own room'], ['xray', 'X-Ray', 'See inside your own face and body'], ['slice', 'Sections', 'Slice a body at any angle'], ['air', 'Air slice', 'Cut a skull with your hand']];
const markIcon = m => icon(m === 'right' ? 'tick' : m === 'close' ? 'near' : 'cross');
const pic = i => `<i class="pic" style="--n:${i}"></i>`;
const go = (step, label, cls = '') => `<button class="${cls}" data-go="${step}">${label}</button>`;
const again = cls => `<button class="${cls}" data-again>Ask me again</button>`;

// ---------- the three looks ----------
const LOOKS = {
  a: {
    name: 'X-ray film',
    idea: 'Every card is an X-ray, and the note is a strip of film held up to a light box.',
    colours: [['Navy film', '#0d1b2a'], ['Film edge', '#2d4763'], ['Dry bone', '#f3ecdd'], ['Light box', '#d9e8f2'], ['Working blue', '#1d6fe0'], ['Coral, this part only', '#ff5a3c']],
    type: [['Bricolage Grotesque', 'Titles and names', "700 25px 'Bricolage Grotesque'"], ['Atkinson Hyperlegible', 'Notes and buttons. Drawn to keep similar letters apart.', "400 19px 'Atkinson Hyperlegible'"]],
    good: ['Dark and calm, so it is easy on the eyes in bed.', 'One warm colour on the whole screen, so the chosen part is never in doubt.', 'Closest to what is already built.'],
    cost: ['Every card is the same navy, so colour does not tell you which body system you are in.', 'Dark cards use a lot of ink when printed.'],
    ramp: ['#0a1828', '#2f5273', '#9fb8ca', '#f8f2e4'], picked: ['#7a1a0c', '#e8452a', '#ff6446', '#ffb49d'], levels: [0.12, 0.98], soft: 0.5, rim: 0.5, rimPow: 2.4, keep: 0.06, dim: 0.86,
    key: [[-1.8, 2.6, 2.2], 1.9], back: [[2.4, 1.2, -2.2], 2.2],
    home: () => `<div class="scroll"><h1>Skull is on the light box</h1><div class="rail"></div><div class="films">${cards.map((c, i) => `<button class="film" data-card="${c.id}">${i || !ready ? pic(i) : `<i class="pic shot">${shoot('a', { part: null, yaw: 0.5, tilt: 0.05, w: 520, h: 520, ppu: 0.86, at: [0.5, 0.5] }).html}</i>`}<span><b>${c.title}</b><small>${c.parts.length} parts</small></span></button>`).join('')}</div>
      <h2>More ways to look</h2><div class="modes">${MODES.map(m => `<button data-mode>${icon(m[0])}<span><b>${m[1]}</b><small>${m[2]}</small></span></button>`).join('')}</div></div>`,
    model: () => `<header>${go('home', icon('back'), 'sq" aria-label="Back to the cards')}<h1>Skull</h1>${go('quiz', 'Quiz', 'go')}</header><div class="free"></div>${lines()}<div class="side" data-x="-1">Right</div><div class="side" data-x="1">Left</div>
      <section class="box" aria-live="polite">${LOOKS.a.note()}</section>`,
    note() { const p = part(state.part); return `<div class="strip"><div class="nm"><h2>${p.name}</h2><span>${p.say}</span></div><p>${p.what} ${p.does}</p><p class="hook">${p.remember}</p></div>`; },
    quiz() {
      const last = answer(state.tries.at(-1));
      return `<header>${go('model', icon('back'), 'sq" aria-label="Back to the model')}<h1>Skull quiz</h1></header><div class="free"></div>
      <section class="box"><div class="strip"><h2>Which bone is glowing?</h2><div class="answers">${ANSWERS.map(a => opt(a)).join('')}</div>${last ? `<p class="say" role="status">${last.say}</p>${solved() ? again('go') : ''}` : '<p class="say">Turn the skull if you need a better view.</p>'}</div></section>`;
    },
    card(shot) { return `<div class="desk"><article class="print"><div class="sheet">${shot.html}${leaders(shot)}<h1>Skull</h1><p>Name these six bones</p><b class="r">R</b></div></article>${caption('The front. The six names go on the back.')}</div>`; },
    shot: { part: null, yaw: 0.52, tilt: 0.05, w: 600, h: 660, ppu: 0.86, at: [0.5, 0.5] },
  },
  b: {
    name: 'Every system has its colour',
    idea: 'Each body system owns one strong colour, and that colour fills the screen while you are in it.',
    colours: [['Bone yellow', '#ffc917'], ['Muscle pink', '#ff9dba'], ['Nerve blue', '#2a45d8'], ['Blood red', '#d3222f'], ['Black, this part only', '#111111'], ['White', '#ffffff']],
    type: [['Archivo, heaviest weight', 'Names and titles, as big as they fit', "900 27px 'Archivo'"], ['Archivo, medium', 'Notes and buttons', "500 19px 'Archivo'"]],
    good: ['You know which body system you are in before you read a word.', 'Big type and flat shapes are quick to read at arm’s length.', 'Printed cards sort themselves by colour.'],
    cost: ['It is the brightest of the three, which is a lot of light in a dark room.', 'Only four colours are planned. Every new body system would need its own.', 'The flat drawing hides some of the fine bone texture.'],
    ramp: ['#8a5a00', '#e09a00', '#ffeeb0', '#ffffff'], picked: ['#000000', '#0c0c0c', '#161616', '#3c3c3c'], levels: [0.06, 0.94], soft: 0.04, rim: 0, rimPow: 2, keep: 0, dim: 1,
    key: [[-2.6, 2.4, 1.8], 2.7], back: [[2.2, 1.4, -2.4], 0.2],
    home: () => `<div class="scroll"><h1>Pick a system</h1>${SYSTEMS.map(s => { const list = cards.filter(c => c.system === s.of), open = state.band === s.id; return `<section class="band ${s.id}${open ? ' open' : ''}"><button class="hd" data-band="${s.id}" aria-expanded="${open}"><b>${s.name}</b><span>${list.length ? list.length + (list.length > 1 ? ' cards' : ' card') : 'No card yet'}</span></button>${open ? `<div class="tiles">${list.map(c => `<button data-card="${c.id}">${pic(cards.indexOf(c))}<b>${c.title}</b></button>`).join('') || '<p>For now, find vessels and the heart in X-Ray.</p>'}</div>` : ''}</section>`; }).join('')}
      <section class="modes"><h2>Other ways in</h2>${MODES.map(m => `<button data-mode>${icon(m[0])}<span><b>${m[1]}</b><small>${m[2]}</small></span></button>`).join('')}</section></div>`,
    model: () => `<header>${go('home', icon('back'), 'sq" aria-label="Back to the systems')}<h1 class="word">Skull</h1>${go('quiz', 'Quiz', 'go')}</header><div class="free"></div>${lines()}<section class="note" aria-live="polite">${LOOKS.b.note()}</section>`,
    note() { const p = part(state.part); return `<div class="nm"><h2>${p.name}</h2></div><div class="tx"><p class="sd">Say it: <b>${p.say}</b></p><p>${p.what} ${p.does}</p><p class="hook">${p.remember}</p></div>`; },
    quiz() {
      const last = answer(state.tries.at(-1));
      return `<header>${go('model', icon('back'), 'sq" aria-label="Back to the model')}</header><div class="free"></div><section class="ask"><h1>Which bone is black?</h1><p class="say" role="status">${last ? last.say : 'Turn the skull if you need a better view.'}</p><div class="answers">${ANSWERS.map(a => opt(a)).join('')}</div>${solved() ? again('go') : ''}</section>`;
    },
    card(shot) { return `<div class="desk"><article class="print"><div class="word">Skull</div>${shot.html}<p>What is the black bone?</p><footer><b>Skeleton</b><b>1</b></footer></article>${caption('The front. The answer goes on the back.')}</div>`; },
    shot: { part: 'mandible', yaw: 0.62, tilt: 0.04, w: 640, h: 580, ppu: 0.88, at: [0.5, 0.5] },
  },
  c: {
    name: 'Late-night text thread',
    idea: 'You ask about a part and it texts you back, one short message at a time.',
    colours: [['Night', '#1c0f17'], ['Plum', '#2e1a27'], ['Dusk, their bubble', '#3a2632'], ['Blush, your bubble', '#f2789f'], ['Milk', '#f7eaf0'], ['Fig, right', '#2f8a5c'], ['Honey, close', '#e0a93f']],
    type: [['Rubik', 'Titles, names and buttons', "700 25px 'Rubik'"], ['Your phone’s own font', 'The messages, so they read like real texts', '400 19px -apple-system, system-ui, sans-serif']],
    good: ['Notes come in small pieces, so there is never a wall of text.', 'Everyone already knows how a text thread works.', 'Warm and dark, so it suits a late evening.'],
    cost: ['The thread takes room, so the model is smaller while you read.', 'Finding an old note means scrolling back.', 'Waiting for a reply is a little slower than seeing the whole note at once.'],
    ramp: ['#23101b', '#7d4a60', '#dcb4b8', '#fff4ea'], picked: ['#6a1a3c', '#cf4377', '#f2789f', '#ffbfd2'], levels: [0.04, 0.86], soft: 0.5, rim: 0.2, rimPow: 3, keep: 0.4, dim: 0.86,
    key: [[-1.4, -0.4, 3], 2.3], back: [[2.2, 2.2, -1.6], 2.4],
    home: () => `<div class="scroll"><h1>Messages</h1><div class="pins">${MODES.map(m => `<button data-mode><i>${icon(m[0])}</i><b>${m[1]}</b></button>`).join('')}</div>
      <div class="chats">${cards.map((c, i) => `<button data-card="${c.id}"><i class="face">${pic(i)}</i><span><b>${c.title}</b><small>${c.parts[HOOK[i]].remember}</small></span><em>${c.parts.length} parts</em></button>`).join('')}</div></div>`,
    model: () => `<header>${go('home', icon('back'), 'sq" aria-label="Back to messages')}<i class="face">${pic(0)}</i><h1>Skull<small>14 parts</small></h1></header><div class="free"></div>${lines()}
      <section class="thread" aria-live="polite" tabindex="0" aria-label="Messages">${state.thread.map(bubble).join('')}</section><div class="replies"><button data-remember>How do I remember it?</button>${go('quiz', 'Quiz me')}</div>`,
    quiz() {
      const s = shoot('c', { part: MARKED, yaw: Math.max(-0.9, Math.min(0.9, state.yaw)), tilt: state.tilt, w: 640, h: 620, ppu: 0.86, at: [0.5, 0.5] });
      const left = ANSWERS.filter(a => !state.tries.includes(a.id));
      return `<header>${go('model', icon('back'), 'sq" aria-label="Back to the skull thread')}<i class="face">${pic(0)}</i><h1>Skull<small>Quiz</small></h1></header>
      <section class="thread quiz" aria-live="polite" tabindex="0" aria-label="Messages"><div class="msg photo${state.tries.length ? ' little' : ''}">${s.html}</div><p class="msg">Which bone is pink?</p>${state.tries.map(id => { const a = answer(id); return bubble({ me: true, mark: a.mark, text: part(id).name }) + (state.waiting === id ? dots : bubble({ text: a.say })); }).join('')}</section>
      <div class="replies answers">${solved() ? again('') : left.map(a => `<button data-answer="${a.id}">${part(a.id).name}</button>`).join('')}</div>`;
    },
    card(shot) { return `<div class="desk"><article class="print"><header><h1>Skull</h1><b>1</b></header><div class="photo">${shot.html}</div><p class="q">What is the pink bone?</p><p class="wait"><i></i><i></i><i></i></p></article>${caption('The front. The reply is on the back.')}</div>`; },
    shot: { part: 'frontal-bone', yaw: 0.5, tilt: 0.05, w: 600, h: 620, ppu: 0.88, at: [0.5, 0.5] },
  },
};
const SYSTEMS = [{ id: 'bones', name: 'Skeleton', of: 'Skeletal' }, { id: 'muscle', name: 'Muscle', of: 'Muscular' }, { id: 'nerve', name: 'Nerves and brain', of: 'Nervous' }, { id: 'blood', name: 'Vessels and heart', of: 'Vessels' }];
const HOOK = [13, 0, 0, 0, 0, 0, 0, 0, 0, 0]; // which part's memory hook shows as the last message of each thread
const dots = '<p class="msg typing" aria-label="Typing"><i></i><i></i><i></i></p>';

function lines() { return `<svg class="lines" aria-hidden="true">${TAGS.map(() => '<g><path/><circle r="4"/></g>').join('')}</svg>${TAGS.map(id => `<button class="tag" data-part="${id}" aria-pressed="${id === state.part}"><span>${part(id).name}</span></button>`).join('')}`; }
function opt(a) { const hit = state.tries.includes(a.id); return `<button data-answer="${a.id}" class="${hit ? a.mark : ''}" ${hit || solved() ? 'disabled' : ''}><span>${part(a.id).name}</span>${hit ? `<em>${markIcon(a.mark)}${a.mark === 'right' ? 'Right' : a.mark === 'close' ? 'Close' : 'No'}</em>` : ''}</button>`; }
function bubble(m) { return m.typing ? dots : m.me ? `<p class="msg me ${m.mark || ''}">${m.mark ? markIcon(m.mark) : ''}${m.text}</p>` : `<p class="msg">${m.say ? `<b>${m.say}</b>` : ''}${m.text}</p>`; }
function caption(t) { return `<p class="cap">${t}<br>63 by 88 mm, the size of a playing card.</p>`; }
// numbered lines on the printed film: spot on the bone, then a number at the edge of the picture
function leaders(s) {
  const list = ['frontal-bone', 'temporal-bones', 'zygomatic-bones', 'nasal-bones', 'maxillae', 'mandible'].map(id => ({ id, ...s.at(id) }));
  const L = list.filter(p => p.x < 0.5).sort((a, b) => a.y - b.y), R = list.filter(p => p.x >= 0.5).sort((a, b) => a.y - b.y); let n = 0, out = '';
  for (const [side, x] of [[L, 0.055], [R, 0.945]]) { side.forEach((p, i) => { p.ly = Math.max(p.y + (i - (side.length - 1) / 2) * 0.05, (side[i - 1]?.ly ?? -1) + 0.125); p.lx = x; }); }
  for (const p of [...L, ...R]) { n++; const X = p.x * 600, Y = p.y * 660, x = p.lx * 600, y = p.ly * 660; out += `<path d="M${x} ${y}L${X} ${Y}"/><circle class="d" cx="${X}" cy="${Y}" r="6"/><circle class="n" cx="${x}" cy="${y}" r="25"/><text x="${x}" y="${y + 11}">${n}</text>`; }
  return `<svg class="lead" viewBox="0 0 600 660" aria-hidden="true">${out}</svg>`;
}

// ---------- the model ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(22, 1, 0.1, 30), DIST = 4.6, UNIT = 2 * DIST * Math.tan(11 * Math.PI / 180);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); camera.position.z = DIST;
const light = applyLook(renderer, scene), spec = createSpecimen(); scene.add(spec.root);
const U = { ramp: { value: [0, 1, 2, 3].map(() => new THREE.Color()) }, picked: { value: [0, 1, 2, 3].map(() => new THREE.Color()) }, levels: { value: new THREE.Vector2(0, 1) }, soft: { value: 0.5 }, rim: { value: 0 }, rimPow: { value: 2 }, keep: { value: 0 }, dim: { value: 1 } };
let meshes = [], ready = false, failed = false;

// Turns the light that falls on the bone into the look's four colours. Done last, on the finished picture colour, so the colours are exact.
function inkUp(m) {
  const before = m.onBeforeCompile, pick = { value: 0 };
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); for (const k in U) s.uniforms['k_' + k] = U[k]; s.uniforms.k_pick = pick;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 k_ramp[4], k_picked[4]; uniform vec2 k_levels; uniform float k_soft, k_rim, k_rimPow, k_keep, k_dim, k_pick;')
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
      { float L = clamp( ( dot( gl_FragColor.rgb, vec3( .3, .59, .11 ) ) - k_levels.x ) / ( k_levels.y - k_levels.x ), 0.0, 1.0 );
        L = clamp( L + k_rim * pow( 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 ), k_rimPow ), 0.0, 0.9999 ) * 3.0;
        int i = int( L ); float s = max( k_soft, fwidth( L ) ), f = smoothstep( 0.5 - s, 0.5 + s, L - float( i ) );
        vec3 plain = mix( mix( k_ramp[ i ], k_ramp[ i + 1 ], f ), gl_FragColor.rgb, k_keep ) * k_dim;
        gl_FragColor.rgb = mix( plain, mix( k_picked[ i ], k_picked[ i + 1 ], f ), k_pick ); }`);
  };
  m.customProgramCacheKey = () => 'looks'; m.needsUpdate = true; return pick;
}
const raw = (c, hex) => { const n = parseInt(hex.slice(1), 16); c.r = (n >> 16) / 255; c.g = (n >> 8 & 255) / 255; c.b = (n & 255) / 255; }; // as it looks on screen, not converted to linear light
function dress(id, marked) {
  const L = LOOKS[id]; L.ramp.forEach((h, i) => raw(U.ramp.value[i], h)); L.picked.forEach((h, i) => raw(U.picked.value[i], h));
  U.levels.value.set(...L.levels); for (const k of ['soft', 'rim', 'rimPow', 'keep']) U[k].value = L[k]; U.dim.value = marked ? L.dim : 1;
  light.key.position.set(...L.key[0]); light.key.intensity = L.key[1]; light.rim.position.set(...L.back[0]); light.rim.intensity = L.back[1];
  for (const m of meshes) m.pick.value = m.id === marked ? 1 : 0;
}
const marked = () => state.step === 'quiz' ? MARKED : state.part;

// Where the skull goes: the middle of the space the screen leaves free.
const eye = { x: 0, y: 0, ppu: 0 }, goal = { x: 0, y: 0, ppu: 0 }; let W = 0, H = 0, spin = 0, awake = false;
function measure(jump) {
  const f = $('.free', over); if (!f) return; const a = stage.getBoundingClientRect(), r = f.getBoundingClientRect(), k = 0.87;
  W = a.width; H = a.height; goal.x = r.left - a.left + r.width / 2; goal.y = r.top - a.top + r.height / 2; goal.ppu = Math.min(r.height * k, r.width * 0.98);
  if (jump || still || !eye.ppu) Object.assign(eye, goal);
  const w = Math.round(W * renderer.getPixelRatio()), h = Math.round(H * renderer.getPixelRatio()); if (canvas.width !== w || canvas.height !== h) renderer.setSize(W, H, false); wake();
}
function aim(w, h, x, y, ppu, yaw, tilt) { camera.aspect = w / h; camera.zoom = UNIT * ppu / h; camera.setViewOffset(w, h, w / 2 - x, h / 2 - y, w, h); camera.updateProjectionMatrix(); spec.root.rotation.set(tilt, yaw, 0, 'XYZ'); spec.root.updateMatrixWorld(true); }
const P = new THREE.Vector3(), N = new THREE.Vector3(), M = new THREE.Vector3();
function spot(id, w, h) { // where a part's label touches, on the side of the head that faces us
  const l = spec.local(id, P); if (!l) return null; const n = N.fromArray(spec.anchorNormal(id)); let best = null;
  for (const s of part(id).sided ? [1, -1] : [1]) { const a = M.set(l.x * s, l.y, l.z).applyMatrix4(spec.root.matrixWorld), face = new THREE.Vector3(n.x * s, n.y, n.z).applyQuaternion(spec.root.quaternion).z; if (!best || face > best.face) { const q = a.clone().project(camera); best = { face, x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h }; } }
  return best;
}
function shoot(look, o) { // a clean picture of the model, taken from the same canvas
  const key = JSON.stringify([look, o]); if (shoot.memo.has(key)) return shoot.memo.get(key);
  if (!ready) return { html: '<span class="soon"></span>', at: () => ({ x: 0.5, y: 0.5 }) };
  const pr = renderer.getPixelRatio(); renderer.setPixelRatio(1); renderer.setSize(o.w, o.h, false); dress(look, o.part);
  const x = o.w * o.at[0], y = o.h * o.at[1]; aim(o.w, o.h, x, y, Math.min(o.w, o.h) * o.ppu, o.yaw, o.tilt); renderer.render(scene, camera);
  const c = document.createElement('canvas'); c.width = o.w; c.height = o.h; c.getContext('2d').drawImage(canvas, 0, 0);
  const pts = {}; for (const p of skull.parts) { const s = spot(p.id, o.w, o.h); if (s) pts[p.id] = { x: s.x / o.w, y: s.y / o.h }; }
  renderer.setPixelRatio(pr); renderer.setSize(W || 393, H || 640, false); dress(state.look, marked()); wake();
  const out = { html: `<img src="${c.toDataURL('image/png')}" width="${o.w}" height="${o.h}" alt="${o.part ? 'Skull with one bone marked' : 'Skull, seen from the front and a little to one side'}">`, at: id => pts[id] };
  shoot.memo.set(key, out); if (shoot.memo.size > 12) shoot.memo.delete(shoot.memo.keys().next().value); return out;
}
shoot.memo = new Map();

function draw() {
  awake = false; const live = state.step === 'model' || (state.step === 'quiz' && state.look !== 'c'); if (!live || !ready || !W) return;
  let moving = false;
  if (!grip && Math.abs(spin) > 0.0004) { state.yaw += spin; spin *= 0.93; moving = true; }
  for (const k of ['x', 'y', 'ppu']) { eye[k] += (goal[k] - eye[k]) * 0.22; if (Math.abs(goal[k] - eye[k]) > 0.3) moving = true; else eye[k] = goal[k]; }
  aim(W, H, eye.x, eye.y, eye.ppu, state.yaw, state.tilt);
  const show = marked();
  if (state.look === 'a') { // the chosen part on its own first: blurred behind the picture, it is the light that shines out of it
    for (const m of meshes) m.o.visible = m.id === show; renderer.render(scene, camera); const g = glow.getContext('2d'), w = Math.round(W / 3), h = Math.round(H / 3); if (glow.width !== w || glow.height !== h) { glow.width = w; glow.height = h; }
    g.clearRect(0, 0, w, h); g.drawImage(canvas, 0, 0, w, h); for (const m of meshes) m.o.visible = true;
  }
  renderer.render(scene, camera); if (state.step === 'model') labels(); if (moving) wake();
}
function wake() { if (!awake) { awake = true; requestAnimationFrame(draw); } }

const sideOf = {};
function labels() {
  const f = $('.free', over), a = stage.getBoundingClientRect(), r = f.getBoundingClientRect(), top = r.top - a.top + 4, low = r.bottom - a.top - 4, tags = $$('.tag', over), gs = $$('.lines g', over), used = { l: [], r: [] };
  TAGS.forEach((id, i) => {
    const s = spot(id, W, H), t = tags[i], g = gs[i], on = s && s.face > 0.12; t.classList.toggle('off', !on); g.style.display = on ? '' : 'none'; if (!on) return;
    const d = s.x - eye.x; let side = sideOf[id] || (d < 0 ? 'l' : 'r'); if (d < -14) side = 'l'; if (d > 14) side = 'r'; if (used[side].length && Math.abs(d) < eye.ppu * 0.12) side = side === 'l' ? 'r' : 'l'; sideOf[id] = side;
    const w = t.offsetWidth, h = t.offsetHeight, lift = [-0.13, 0.02, 0.06][i] * eye.ppu; let y = Math.max(top + h / 2, Math.min(low - h / 2, s.y + lift)); for (const u of used[side]) if (Math.abs(u - y) < h) y = u + h; used[side].push(y);
    const x = side === 'l' ? 10 : W - 10 - w; t.style.transform = `translate(${x}px,${y - h / 2}px)`; t.dataset.side = side;
    const x1 = side === 'l' ? x + w - 1 : x + 1; $('path', g).setAttribute('d', `M${x1} ${y}L${s.x} ${s.y}`); $('circle', g).setAttribute('cx', s.x); $('circle', g).setAttribute('cy', s.y); g.classList.toggle('on', id === state.part);
  });
  for (const e of $$('.side', over)) { P.set(+e.dataset.x * 0.5, -0.36, 0.05).applyMatrix4(spec.root.matrixWorld).project(camera); let x = (P.x + 1) / 2 * W, out = 0, y = Math.min(low - 26, (1 - P.y) / 2 * H); for (const u of used[x < eye.x ? 'l' : 'r']) if (Math.abs(y + 10 - u) < 36) { y = u - 50; out = 0.6; } const seen = Math.abs(x - eye.x); if (seen > eye.ppu * 0.3 && seen < eye.ppu * out) x = eye.x + Math.sign(x - eye.x) * eye.ppu * out; e.style.opacity = seen > eye.ppu * 0.3 ? 1 : 0; e.style.transform = `translate(${Math.max(14, Math.min(W - 60, x - 20))}px,${y}px)`; }
}

// one finger turns it; a short still touch picks the bone under it
let grip = null; const rc = new THREE.Raycaster();
canvas.addEventListener('pointerdown', e => { if (grip) return; grip = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: e.timeStamp, far: 0 }; spin = 0; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => { if (grip?.id !== e.pointerId) return; const dx = e.clientX - grip.x, dy = e.clientY - grip.y; grip.x = e.clientX; grip.y = e.clientY; grip.far = Math.max(grip.far, Math.hypot(e.clientX - grip.x0, e.clientY - grip.y0)); if (grip.far < 6) return; state.yaw += dx * 0.0095; state.tilt = Math.max(-0.7, Math.min(0.9, state.tilt + dy * 0.007)); spin = still ? 0 : dx * 0.0045; grip.last = e.timeStamp; wake(); });
const drop = e => { if (grip?.id !== e.pointerId) return; const g = grip; grip = null; if (e.timeStamp - (g.last || 0) > 90) spin = 0; if (e.type === 'pointerup' && g.far < 8 && e.timeStamp - g.t < 450 && state.step === 'model' && ready) { const a = stage.getBoundingClientRect(); rc.setFromCamera(new THREE.Vector2((e.clientX - a.left) / W * 2 - 1, 1 - (e.clientY - a.top) / H * 2), camera); const h = spec.pick(rc); if (h?.part) choose(h.part); } wake(); };
canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);
canvas.tabIndex = 0; canvas.addEventListener('keydown', e => { const k = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] }[e.key]; if (!k) return; e.preventDefault(); state.yaw += k[0]; state.tilt = Math.max(-0.7, Math.min(0.9, state.tilt + k[1])); wake(); });

// ---------- what happens when something is pressed ----------
let timers = []; const later = (f, ms) => timers.push(setTimeout(f, still ? 0 : ms));
const settle = () => { timers.forEach(clearTimeout); timers = []; state.waiting = null; const open = state.thread.filter(m => m.typing); for (const m of open) Object.assign(m, { typing: false }); };
const texts = p => [{ me: true, text: p.name }, { say: p.say, text: p.what }, { text: p.does }];
state.thread = texts(part(state.part));

function choose(id) {
  const same = id === state.part; settle(); state.part = id; const p = part(id);
  if (!same) state.thread = [...state.thread.slice(-7), ...texts(p)];
  dress(state.look, marked()); for (const t of $$('.tag', over)) t.setAttribute('aria-pressed', t.dataset.part === id);
  if (state.look === 'c') { if (!same) reply(2); } else { const n = $(state.look === 'a' ? '.box' : '.note', over); n.innerHTML = LOOKS[state.look].note(); n.scrollTop = 0; n.classList.remove('in'); void n.offsetWidth; n.classList.add('in'); measure(); }
  wake();
}
function reply(n) { // the last n messages arrive one at a time, after the typing dots
  const list = state.thread.slice(-n); list.forEach(m => { m.typing = true; }); const box = $('.thread', over), show = k => { box.innerHTML = state.thread.filter(m => !m.typing || m === list[k]).map(bubble).join(''); box.lastElementChild.classList.add('new'); bottom(); };
  list.forEach((m, k) => { later(() => show(k), k * 850 + 120); later(() => { m.typing = false; show(k); }, k * 850 + 760); });
}
const bottom = () => { const t = $('.thread', over); if (t) t.scrollTop = t.scrollHeight; };

function paint() {
  settle(); const { look, step } = state, L = LOOKS[look]; stage.dataset.look = look; stage.dataset.step = step;
  over.className = `over scr ${step}`;  over.innerHTML = step === 'card' ? L.card(shoot(look, L.shot)) : L[step]();
  if (!ready && step !== 'home') over.insertAdjacentHTML('beforeend', `<p class="load" role="status">${failed ? 'The skull did not load. Check your connection. <button data-reload>Try again</button>' : 'Loading the skull'}</p>`);
  for (const b of $$('.steps button')) b.dataset.step === step ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'); for (const b of $$('.switch [data-look]')) b.setAttribute('aria-pressed', b.dataset.look === look);
  history.replaceState(null, '', `#${look}-${step}`); if (ready) dress(look, marked()); measure(true); bottom();
}
function flash(t) { toast.textContent = t; toast.hidden = false; clearTimeout(flash.t); flash.t = setTimeout(() => { toast.hidden = true; }, 2600); }
function pour(x, y, then) { // look B: the colour spreads from the finger until it fills the screen
  if (still) return then(); const a = stage.getBoundingClientRect(); flood.style.setProperty('--x', x - a.left + 'px'); flood.style.setProperty('--y', y - a.top + 'px'); flood.hidden = false; flood.className = 'flood go';
  later(() => { then(); flood.className = 'flood gone'; setTimeout(() => { flood.hidden = true; }, 200); }, 420);
}
function openAbout() {
  const L = LOOKS[state.look], li = a => a.map(t => `<li>${t}</li>`).join('');
  about.innerHTML = `<form method="dialog"><button aria-label="Close">${icon('close')}</button></form><h2 id="about-title">${state.look.toUpperCase()}. ${L.name}</h2><p class="idea">${L.idea}</p>
    <h3>Colours</h3><ul class="sw">${L.colours.map(c => `<li><i style="background:${c[1]}"></i>${c[0]}</li>`).join('')}</ul><h3>Typefaces</h3><ul class="ty">${L.type.map(t => `<li><b style="font:${t[2].replace(/"/g, "'")}">${t[0]}</b><span>${t[1]}</span></li>`).join('')}</ul>
    <h3>What is good about it</h3><ul>${li(L.good)}</ul><h3>What it costs</h3><ul>${li(L.cost)}</ul><p class="credit">3D models: BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International. Simplified and regrouped. The colours and the fine surface detail were generated; they are not scans. <a href="./index.html#credits">All credits</a></p>`; about.showModal(); about.scrollTop = 0;
}
document.addEventListener('click', e => {
  if (e.target === about) return about.close(); const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.step) { state.step = d.step; paint(); } else if (d.look) { state.look = d.look; paint(); } else if ('about' in d) openAbout();
  else if (d.go) { state.step = d.go; paint(); }
  else if (d.card) { if (d.card !== 'skull') return flash('Only the skull opens in this preview.'); const next = () => { state.step = 'model'; paint(); }; state.look === 'b' ? pour(e.clientX || innerWidth / 2, e.clientY || innerHeight / 2, next) : next(); }
  else if ('mode' in d) flash('Only the skull card opens in this preview.');
  else if (d.band) { state.band = state.band === d.band ? '' : d.band; const s = $('.scroll', over).scrollTop; over.innerHTML = LOOKS.b.home(); $('.scroll', over).scrollTop = s; $(`[data-band=${d.band}]`, over).focus({ preventScroll: true }); }
  else if (d.part) choose(d.part);
  else if ('remember' in d) { settle(); state.thread.push({ me: true, text: 'How do I remember it?' }, { text: part(state.part).remember }); reply(1); }
  else if (d.answer) { state.tries.push(d.answer); if (state.look === 'c' && !still) { paint(); state.waiting = d.answer; over.innerHTML = LOOKS.c.quiz(); bottom(); later(() => { state.waiting = null; over.innerHTML = LOOKS.c.quiz(); $('.thread', over).lastElementChild.classList.add('new'); bottom(); }, 900); } else paint(); }
  else if ('again' in d) { state.tries = []; paint(); } else if ('reload' in d) location.reload();
});
new ResizeObserver(() => measure(true)).observe(stage);

const [l0, s0] = location.hash.slice(1).split('-'); if (LOOKS[l0]) state.look = l0; if (['home', 'model', 'quiz', 'card'].includes(s0)) state.step = s0;
paint(); document.fonts?.ready.then(() => measure(true));
async function wear(card) { await spec.load(card); meshes = []; spec.root.traverse(o => { if (o.isMesh && o.material.name === 'atlas') { const m = o.material; o.userData.k ||= inkUp(m); m.color.setScalar(1); m.emissive.setScalar(0); meshes.push({ o, id: o.userData.part, pick: o.userData.k }); } }); }
window.__looks = { state, paint, wake, draw, shoot, wear, cards, renderer, scene, camera, spec, aim, dress, ink: list => list.forEach((h, i) => raw(U.ramp.value[i], h)), LOOKS };
try { await wear(skull); ready = true; } catch (e) { failed = true; console.warn(e); }
paint();
