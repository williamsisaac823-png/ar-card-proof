// Icons and the little how-to drawings of Air slice, all drawn here as thin lines.
const svg = (box, body) => `<svg viewBox="0 0 ${box}" aria-hidden="true">${body}</svg>`;
const skull = '<path d="M5 11a7 7 0 0 1 14 0c0 2-.7 3.2-2 4v3.500a1.5 1.5 0 0 1-1.5 1.500h-7A1.5 1.5 0 0 1 7 18.500V15c-1.3-.8-2-2-2-4Z"/><circle cx="9.3" cy="11.5" r="1.7"/><circle cx="14.7" cy="11.5" r="1.7"/><path d="M10.5 20v-2.500M13.5 20v-2.5"/>';
export const ICON = {
  off: svg('24 24', `<g transform="translate(-1.5 5) scale(.78)">${skull}</g><path d="M17 11 21.5 6.500M17.5 6h4.500v4.5"/>`),
  back: svg('24 24', `<g transform="translate(-1.5 5) scale(.78)">${skull}</g><path d="M22 5.5 17.5 10M17 5.500V10.500h5"/>`),
  slice: svg('24 24', '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M4 12h16" stroke-dasharray="2.5 2.5"/>'),
  knife: svg('24 24', '<path d="M4 16.5 13 4l7 3.500L11 20Z"/><path d="M7 12.3 14 16M10 8.200l7 3.600M8.5 5.800l0 0M8.5 10.3 15.5 13.800M16.5 5.8 7.5 18.2"/>'),
  box: svg('24 24', '<path d="M12 3 20 7.500v9L12 21l-8-4.500v-9Z"/><path d="M4 7.5 12 12l8-4.500M12 12v9"/>'),
  names: svg('24 24', '<path d="M3 7h7M3 11h5M10 9h4l4 6"/><circle cx="19.5" cy="17" r="1.5"/>'),
  x: svg('24 24', '<path d="m6 6 12 12M18 6 6 18"/>'), help: svg('24 24', '<path d="M9 9.200a3 3 0 1 1 4.5 2.600c-1 .6-1.5 1.2-1.5 2.4"/><path d="M12 17.500v.01"/>'),
  follow: svg('24 24', '<path d="M7 11V8a5 5 0 0 1 9.5-2"/><path d="M5 11h14v9H5Z"/>'), stuck: svg('24 24', '<path d="M7 11V8a5 5 0 0 1 10 0v3"/><path d="M5 11h14v9H5Z"/>'),
};
// A hand as thick rounded strokes with a dark core: only its outline is left. Order matters: later fingers lie on top.
const hand = (parts, move = '') => `<g transform="${move}" stroke-linecap="round" stroke-linejoin="round"><g stroke="currentColor">${parts.map(([d, w]) => `<path d="${d}" stroke-width="${w}"/>`).join('')}</g><g stroke="#0b1017">${parts.map(([d, w]) => `<path d="${d}" stroke-width="${w - 2.6}"/>`).join('')}</g></g>`;
const PINCH = [['M34 58 33 46', 15], ['M38 41 41 27 36 19', 8], ['M34 40 34 24 28 15', 8], ['M29 40 26 24 17 17', 8], ['M31 48 20 38 14 24', 8.5], ['M34 46 33 42', 17]];
const FLAT = [['M30 60 30 46', 14], ['M22 40 18 18', 7.5], ['M28 38 27 11', 7.5], ['M34 38 36 12', 7.5], ['M39 41 44 19', 7], ['M26 50 14 42 9 33', 7.5], ['M27 43 34 44', 20]];
const ELL = [['M36 60 36 48', 14], ['M41 44 34 40', 8], ['M42 49 34 47', 8], ['M28 42 27 10', 8], ['M31 50 16 46 6 43', 8], ['M34 46 34 48', 19]];
const head = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})">${skull}</g>`;
export const HOW = {
  pull: svg('92 68', `${head(2, 1, 1.650)}${hand(PINCH, 'translate(40 14) scale(.8)')}<path d="M62 14h20M76 8l6 6-6 6"/>`),
  knife: svg('92 68', `${head(0, 12, 1.750)}${hand(FLAT, 'translate(46 6) scale(.86)')}<path d="M33 6 57 14v44L33 62Z" stroke-dasharray="3 3"/>`),
  ell: svg('92 68', `${hand(ELL, 'translate(0 4)')}<path d="M56 24 72 17l16 7v22l-16 8-16-8Z"/><path d="M56 24l16 8 16-8M72 32v22"/>`),
  frame: svg('92 68', `${hand(PINCH, 'translate(-6 26) scale(.62)')}${hand(PINCH, 'translate(98 -6) scale(-.62 .62)')}<path d="M6 8h78v30H6Z" stroke-dasharray="3 3"/><path d="M3 5h6v6H3ZM81 35h6v6h-6Z"/>`),
  touch: svg('92 68', `${head(8, 4, 1.9)}<circle cx="64" cy="26" r="6"/><circle cx="64" cy="26" r="11" stroke-dasharray="2 3"/><path d="M64 44v16M59 55l5 5 5-5M64 8V2"/>`),
};
