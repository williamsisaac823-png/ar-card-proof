// What is moving, in plain words and in the book's words, and which muscles do it. Pure sums on the pose's angles, tested in node.
import { DEG, clamp } from './hand-math.js';
const F = ['Index finger', 'Middle finger', 'Ring finger', 'Little finger'];
const INTER = [...[1, 2, 3, 4].map(i => 'dorsal-interosseous-' + i), ...[1, 2, 3].map(i => 'palmar-interosseous-' + i)];
// movement -> plain words, the term, one line about the term, the muscles (how strongly they light up)
export const MOVES = {
  flex: { term: 'Flexion', plain: 'Fingers bend', line: 'bending a joint', does: [['flexor-digitorum-profundus', 1], ['flexor-digitorum-superficialis', 1]], says: 'Flexor digitorum superficialis and profundus' },
  // the lumbricals and interossei bend the knuckles but straighten the joints beyond them: they belong to these two, not to a fist
  knuckles: { term: 'Flexion at the knuckles', plain: 'Knuckles bend, fingers stay straight', line: 'bending a joint', does: [...[1, 2, 3, 4].map(i => ['lumbrical-' + i, 1]), ...INTER.map(i => [i, 0.8])], says: 'Lumbricals and interossei' },
  extend: { term: 'Extension', plain: 'Fingers straighten', line: 'straightening a joint', does: [['extensor-digitorum', 1], ['extensor-indicis', 0.8], ['extensor-digiti-minimi', 0.8], ...[1, 2, 3, 4].map(i => ['lumbrical-' + i, 0.35]), ...INTER.map(i => [i, 0.35])], says: 'Extensor digitorum, helped by the lumbricals and interossei' },
  abduct: { term: 'Abduction', plain: 'Fingers spread', line: 'moving away from the middle finger', does: [...[1, 2, 3, 4].map(i => ['dorsal-interosseous-' + i, 1]), ['abductor-digiti-minimi', 1]], says: 'Dorsal interossei and abductor digiti minimi' },
  adduct: { term: 'Adduction', plain: 'Fingers close together', line: 'moving toward the middle finger', does: [1, 2, 3].map(i => ['palmar-interosseous-' + i, 1]), says: 'Palmar interossei' },
  oppose: { term: 'Opposition', plain: 'Thumb meets a finger', line: 'the thumb crosses the palm to a fingertip', does: [['opponens-pollicis', 1], ['abductor-pollicis-brevis', 0.6], ['flexor-pollicis-brevis', 0.6]], says: 'Opponens pollicis' },
  thumbFlex: { term: 'Flexion of the thumb', plain: 'Thumb bends', line: 'bending a joint', does: [['flexor-pollicis-longus', 1], ['flexor-pollicis-brevis', 1]], says: 'Flexor pollicis longus and brevis' },
  thumbExtend: { term: 'Extension of the thumb', plain: 'Thumb straightens', line: 'straightening a joint', does: [['extensor-pollicis-longus', 1], ['extensor-pollicis-brevis', 1]], says: 'Extensor pollicis longus and brevis' },
  // the thumb as a whole: up and down from the palm is abduction and adduction, sideways in the plane of the palm is extension and flexion
  thumbOut: { term: 'Extension of the thumb', plain: 'Thumb moves out to the side', line: 'moving out, in the plane of the palm', does: [['extensor-pollicis-longus', 1], ['extensor-pollicis-brevis', 1], ['abductor-pollicis-longus', 0.6]], says: 'Extensor pollicis longus and brevis, helped by abductor pollicis longus' },
  thumbAcross: { term: 'Flexion of the thumb', plain: 'Thumb slides across the palm', line: 'moving across, in the plane of the palm', does: [['flexor-pollicis-brevis', 1], ['flexor-pollicis-longus', 1]], says: 'Flexor pollicis brevis and longus' },
  thumbAbduct: { term: 'Abduction of the thumb', plain: 'Thumb moves away from the palm', line: 'moving away', does: [['abductor-pollicis-brevis', 1], ['abductor-pollicis-longus', 1]], says: 'Abductor pollicis brevis and longus' },
  thumbAdduct: { term: 'Adduction of the thumb', plain: 'Thumb comes in to the palm', line: 'moving in', does: [['adductor-pollicis', 1]], says: 'Adductor pollicis' },
};
// the thumb's end joint alone: only the long muscles reach it
const END = { thumbFlex: { does: [['flexor-pollicis-longus', 1]], says: 'Flexor pollicis longus' }, thumbExtend: { does: [['extensor-pollicis-longus', 1]], says: 'Extensor pollicis longus' } };
const one = (k, kind, knuckle) => { // one finger on its own. knuckle: that joint bent too
  if (kind === 'flex') return { ...MOVES.flex, plain: F[k] + ' bends', does: [['flexor-digitorum-profundus', 1], ['flexor-digitorum-superficialis', 1], ...(k === 3 && knuckle ? [['flexor-digiti-minimi', 0.9]] : [])], says: MOVES.flex.says + (k === 3 && knuckle ? ', flexor digiti minimi' : '') };
  return { ...MOVES.extend, plain: F[k] + ' straightens', does: [['extensor-digitorum', 1], ...(k === 0 ? [['extensor-indicis', 1]] : k === 3 ? [['extensor-digiti-minimi', 1]] : [])], says: k === 0 ? 'Extensor digitorum and extensor indicis' : k === 3 ? 'Extensor digitorum and extensor digiti minimi' : 'Extensor digitorum' };
};
export function meets(k) { return { ...MOVES.oppose, id: 'oppose', finger: k, plain: `Thumb meets ${F[k].toLowerCase()}`, does: [...MOVES.oppose.does, ...(k === 3 ? [['opponens-digiti-minimi', 1]] : [])], says: k === 3 ? 'Opponens pollicis and opponens digiti minimi' : 'Opponens pollicis' }; }

// feed it the angles every picture; it says what moved in the last third of a second, and keeps saying it a moment so that it can be read
export function createWork({ look = 0.34, stay = 2.2 } = {}) {
  let past = [], now = null, until = 0, touch = -1;
  return {
    reset() { past = []; now = null; until = 0; touch = -1; },
    see(P, t, pinched = [0, 0, 0, 0]) {
      const v = { t, knuckle: P.finger.map(f => f.f * DEG), bend: P.finger.map(f => (f.f + f.p + f.d) * DEG), out: (P.finger[0].a - P.finger[3].a) * DEG, m: P.thumb.m * DEG, i: P.thumb.i * DEG, x: P.thumb.x * DEG, z: P.thumb.z * DEG }; if (past.length && t - past[past.length - 1].t > 0.5) { past = [v]; if (t > until) now = null; return now; } // nothing was seen for a while: what lies between is not a movement
      past.push(v); while (past.length > 2 && t - past[1].t >= look) past.shift(); const o = past[0], kn = v.knuckle.map((x, i) => x - o.knuckle[i]);
      let got = null; const k = pinched.indexOf(Math.max(...pinched)), on = pinched[k] > 0.55, d = v.bend.map((b, i) => b - o.bend[i]), up = d.filter(x => x > 26).length, down = d.filter(x => x < -26).length, flat = Math.max(...v.bend) < 95;
      if (on && touch !== k) { touch = k; got = meets(k); } else if (!on && pinched[k] < 0.2) touch = -1;
      if (!got && !on) {
        if (up >= 3) { const curl = v.bend.map((b, i) => b - v.knuckle[i]), straight = d.every((x, i) => curl[i] < 40 && Math.abs(x - kn[i]) < 9); got = straight ? { id: 'knuckles', ...MOVES.knuckles } : { id: 'flex', ...MOVES.flex }; } else if (down >= 3) got = { id: 'extend', ...MOVES.extend };
        else if (up || down) { const i = d.reduce((b, x, j) => Math.abs(x) > Math.abs(d[b]) ? j : b, 0); if (Math.abs(d[i]) > 34) got = { id: d[i] > 0 ? 'flex' : 'extend', finger: i, ...one(i, d[i] > 0 ? 'flex' : 'extend', kn[i] > 15) }; }
        else if (flat && v.out - o.out > 11) got = { id: 'abduct', ...MOVES.abduct }; else if (flat && v.out - o.out < -11) got = { id: 'adduct', ...MOVES.adduct };
        else { const m = v.m - o.m, i = v.i - o.i, b = m + i, end = Math.abs(i) > 0.7 * (Math.abs(m) + Math.abs(i)), x = v.x - o.x, z = v.z - o.z; if (b > 28) got = { id: 'thumbFlex', ...MOVES.thumbFlex, ...(end ? END.thumbFlex : {}) }; else if (b < -28) got = { id: 'thumbExtend', ...MOVES.thumbExtend, ...(end ? END.thumbExtend : {}) }; else if (Math.max(Math.abs(x), Math.abs(z)) > 14) { // one direction has to win clearly, or nothing is said
          if (Math.abs(z) > 1.5 * Math.abs(x)) { if (z > 0) got = { id: 'thumbAbduct', ...MOVES.thumbAbduct }; else if (o.z > 8) got = { id: 'thumbAdduct', ...MOVES.thumbAdduct }; } // back past the palm has no plain name here
          else if (Math.abs(x) > 1.5 * Math.abs(z)) got = x > 0 ? { id: 'thumbOut', ...MOVES.thumbOut } : { id: 'thumbAcross', ...MOVES.thumbAcross }; } }
      }
      if (got && !(now && now.id === 'oppose' && t < until - stay + 0.9 && got.id !== 'oppose')) { const same = now && now.id === got.id && now.finger === got.finger && now.does.length >= got.does.length; /* more joints joined in: name their muscles too */ now = same ? now : { ...got, at: t }; until = t + stay; }
      else if (on && now?.id === 'oppose') until = Math.max(until, t + 0.6);
      if (t > until) now = null; return now;
    },
    get now() { return now; },
  };
}
// How far each joint is bent, for reading: about, to five degrees, with the range that is usual (averages of healthy adults; a student's own hand may differ)
export const USUAL = { f: [80, 90], p: [100, 110], d: [65, 90], m: [50, 60], i: [80, 90] };
export const about = r => { const d = clamp(Math.round(r * DEG / 5) * 5, -30, 120); return d === 0 ? 0 : d; };
