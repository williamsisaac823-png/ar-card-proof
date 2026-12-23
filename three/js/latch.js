// When does a hand count as pinching? One small rule, in whole numbers only, so the very same rule can be written
// in Rattle and proved there. gestures.js feeds it once per camera picture, per hand.
//   ratio  thumb tip to index tip, in thousandths of a hand size (0 = touching)
//   fast   1 while the hand is moving quickly (a wider gap is then needed to let go, so a fast drag is not dropped)
//   dt     milliseconds since the last picture
// It closes at once below closeNow, or after closeFrames pictures in a row below close. It opens at once above openNow,
// or after openFrames pictures in a row above open. A hand missing from the pictures stays pinched until the time
// between those pictures adds up to more than graceMs, then lets go. (No pictures at all is the page's job to notice.)
export const LATCH = { close: 300, closeNow: 220, open: 450, openFast: 600, openNow: 900, closeFrames: 2, openFrames: 2, graceMs: 300 };
export const fresh = () => ({ held: 0, below: 0, above: 0, lostMs: 0 });

export function step(s, present, ratio, fast, dt, c = LATCH) {
  let { held, below, above, lostMs } = s;
  if (!present) {
    below = 0; above = 0;
    if (held) { lostMs = Math.min(60000, lostMs + dt); if (lostMs > c.graceMs) { held = 0; lostMs = 0; } }
    return { held, below, above, lostMs };
  }
  lostMs = 0;
  if (!held) {
    above = 0;
    if (ratio < c.closeNow) { held = 1; below = 0; }
    else if (ratio < c.close) { below += 1; if (below >= c.closeFrames) { held = 1; below = 0; } }
    else below = 0;
  } else {
    below = 0;
    if (ratio > c.openNow) { held = 0; above = 0; }
    else if (ratio > (fast ? c.openFast : c.open)) { above += 1; if (above >= c.openFrames) { held = 0; above = 0; } }
    else above = 0;
  }
  return { held, below, above, lostMs };
}
