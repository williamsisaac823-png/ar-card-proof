// True size: how many CSS pixels make one centimetre on this screen. A page cannot ask the phone, so iPhones and iPads are
// looked up by the size and sharpness of their screen, and anyone can check with a bank card. Pure: no page, tested in node.
const INCH = 2.54;
export const CARD = { w: 8.56, h: 5.398 }; // a bank card, centimetres
// [short side, long side, pixels per point, real pixels per inch, real pixels across the short side]
const SCREENS = [
  [320, 568, 2, 326, 640], [375, 667, 2, 326, 750], [414, 736, 3, 401, 1080], [414, 896, 2, 326, 828],
  [375, 812, 3, 458, 1125, true],                   // X, XS, 11 Pro. The two minis answer the same and are 8% smaller: hence not sure, and the card check
  [414, 896, 3, 458, 1242], [390, 844, 3, 460, 1170], [428, 926, 3, 458, 1284], [393, 852, 3, 460, 1179], [430, 932, 3, 460, 1290],
  [402, 874, 3, 460, 1206], [440, 956, 3, 460, 1320], [420, 912, 3, 460, 1260],
  [744, 1133, 2, 326, 1488], [768, 1024, 2, 264, 1536], [810, 1080, 2, 264, 1620], [834, 1112, 2, 264, 1668], [834, 1194, 2, 264, 1668], [834, 1210, 2, 264, 1668],
  [820, 1180, 2, 264, 1640], [1024, 1366, 2, 264, 2048], [1032, 1376, 2, 264, 2064],
];
// { value: CSS pixels per centimetre, known: the screen was in the table, and only one kind of phone has it }
export function guessPxPerCm({ width, height, dpr = 1, touch = false }) {
  const s = Math.min(width, height), l = Math.max(width, height), r = Math.round(dpr);
  const hit = touch && SCREENS.find(x => x[0] === s && x[1] === l && x[2] === r);
  if (hit) return { value: hit[3] / (hit[4] / hit[0]) / INCH, known: !hit[5] };
  return { value: (touch ? 160 : 96) / INCH, known: false }; // other phones aim at 160 points an inch, computers at 96
}
export const fromCard = px => px / CARD.h;                    // the card stands upright: a phone is not as wide as its long side
export const sane = v => Number.isFinite(v) && v >= 25 && v <= 120;
// The step a percentage button shows: whole numbers, and 1:1 within half a percent.
export const percent = (pxPerCm, truth) => { const p = pxPerCm / truth * 100; return Math.abs(p - 100) < 0.5 ? 100 : p < 10 ? Math.round(p * 10) / 10 : Math.round(p); };
export const clampScale = (v, fit, truth) => Math.min(Math.max(truth * 4, fit * 8), Math.max(Math.min(fit * 0.4, truth * 0.05), v));

// How sharp to draw while things move. The phone gives a picture every 17 ms, or every 33 ms in Low Power Mode, and that is not the drawing's fault. So the
// pace is judged against the quickest rhythm seen lately (beat), which may slowly grow. call(gap in ms) -> the share of full size to draw at.
export function createPace({ k = 0.55, low = 0.2, high = 0.8 } = {}) {
  let pace = 20, beat = 17;
  const f = gap => {
    if (!(gap > 0) || gap > 250) return k; pace = pace * 0.85 + gap * 0.15; beat = Math.min(beat * 1.01, Math.max(gap, 8), 34);
    if (pace > 36 && pace > beat * 1.15) k = Math.max(low, k * 0.95); else if (pace < beat * 1.06) k = Math.min(high, k * 1.015); return k;
  };
  Object.defineProperties(f, { k: { get: () => k }, pace: { get: () => pace } }); return f;
}
