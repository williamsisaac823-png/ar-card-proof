// A few questions about the hand. Pure: the page draws them.
// ask: the question. pick: answers, the first one is right (they are mixed before they are shown). tap: the part to tap. act: do this first; seen(pose, pinched) says it was done. show: the pose played when there is no camera.
const D = 180 / Math.PI, bent = f => (f.f + f.p + f.d) * D;
export const QUESTIONS = [
  { id: 'oppose', view: 'muscles', act: 'Touch your thumb to your little finger.', show: 'little', seen: (P, n) => n[3] > 0.5, ask: 'Which movement is that?', pick: ['Opposition', 'Extension', 'Supination'], why: 'Opposition: the thumb crosses the palm to meet a fingertip.' },
  { id: 'fist', view: 'muscles', act: 'Make a fist.', show: 'fist', seen: P => P.finger.every(f => bent(f) > 150), ask: 'What did your fingers do?', pick: ['Flexion', 'Extension', 'Abduction'], why: 'Flexion is bending a joint. In a fist every finger joint is flexed.' },
  { id: 'spread', view: 'muscles', act: 'Spread your fingers wide.', show: 'spread', seen: P => (P.finger[0].a - P.finger[3].a) * D > 22 && P.finger.every(f => bent(f) < 80), ask: 'Moving away from the middle finger is called…', pick: ['Abduction', 'Adduction', 'Opposition'], why: 'Abduction is moving away. Adduction is adding back together.' },
  { id: 'spreaders', view: 'muscles', ask: 'Which muscles spread the fingers?', pick: ['Dorsal interossei', 'Palmar interossei', 'Lumbricals'], why: 'Dorsal ABduct, palmar ADduct. Many students say DAB and PAD.', light: ['dorsal-interosseous-1', 'dorsal-interosseous-2', 'dorsal-interosseous-3', 'dorsal-interosseous-4'] },
  { id: 'opponens', view: 'muscles', ask: 'Which muscle brings the thumb across to the little finger?', pick: ['Opponens pollicis', 'Extensor pollicis longus', 'Pronator quadratus'], why: 'Opponens pollicis lies deep in the thumb pad. The median nerve drives it.', light: ['opponens-pollicis'] },
  { id: 'fingertip', view: 'tendons', ask: 'Only one of these muscles bends the last joint of a finger. Which?', pick: ['Flexor digitorum profundus', 'Flexor digitorum superficialis', 'Extensor digitorum'], why: 'Profundus reaches the last bone. Superficialis stops at the middle one.', light: ['flexor-digitorum-profundus'] },
  { id: 'straight', view: 'tendons', ask: 'Which muscle straightens the four fingers?', pick: ['Extensor digitorum', 'Flexor digitorum profundus', 'Adductor pollicis'], why: 'Its tendons run over the back of the hand. You can see them when you lift your fingers.', light: ['extensor-digitorum'] },
  { id: 'scaphoid', view: 'bones', tap: 'scaphoid', ask: 'Tap the scaphoid.', why: 'It sits below the thumb and is the wrist bone that breaks most often.' },
  { id: 'capitate', view: 'bones', tap: 'capitate', ask: 'Tap the capitate.', why: 'The largest wrist bone, in the middle, below the middle finger.' },
  { id: 'thumbbones', view: 'bones', ask: 'How many phalanges does the thumb have?', pick: ['Two', 'Three', 'One'], why: 'The thumb has a proximal and a distal phalanx. The other fingers have three.' },
  { id: 'carpal', view: 'bones', ask: 'How many bones are in the wrist (the carpals)?', pick: ['Eight', 'Five', 'Fourteen'], why: 'Eight carpals in two rows of four. Five metacarpals make the palm.' },
];
export const mixed = (list, rand = Math.random) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export function createQuiz({ rand = Math.random, many = 5 } = {}) {
  const acts = mixed(QUESTIONS.filter(q => q.act), rand), taps = mixed(QUESTIONS.filter(q => q.tap), rand), rest = mixed(QUESTIONS.filter(q => !q.act && !q.tap), rand), list = [acts[0], rest[0], taps[0], acts[1], rest[1]].slice(0, many); let at = 0, right = 0, stage, tried = null, options = [], first = true;
  const begin = () => { const q = list[at]; tried = null; first = true; stage = !q ? 'end' : q.act ? 'act' : 'ask'; options = q?.pick ? mixed(q.pick, rand) : []; }; begin();
  return {
    get q() { return list[at]; }, get stage() { return stage; }, get options() { return options; }, get tried() { return tried; }, get right() { return right; }, get at() { return at; }, get many() { return list.length; },
    did() { if (stage === 'act') stage = 'ask'; }, // the movement was made
    answer(a) { if (stage !== 'ask') return null; const q = list[at], ok = q.tap ? a === q.tap : a === q.pick[0]; tried = a; if (ok && first) right++; if (!ok && q.tap && first) { first = false; return false; } stage = 'told'; return ok; }, // a wrong tap may be tried once more, without a point
    get ok() { const q = list[at]; return q && (q.tap ? tried === q.tap : tried === q.pick?.[0]); },
    next() { if (stage !== 'told') return; at++; begin(); },
  };
}
