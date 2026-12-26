// Keeps the picture quick: when pictures come too slowly for a while it asks for a softer one, and takes the step back if that did not help.
// (A phone that saves its battery shows 30 pictures a second however little there is to draw: softer pictures would only look worse.) Pure, tested in node.
export function createPace({ slow = 22, most = 3, every = 3, gain = 0.85 } = {}) {
  let soft = 0, frames = [], at = 0, before = 0, enough = false; const middle = () => frames.length ? [...frames].sort((a, b) => a - b)[frames.length >> 1] : 0;
  return {
    get soft() { return soft; }, get middle() { return middle(); },
    pause(t) { frames = []; at = t; }, // the pictures so far say nothing about the next ones
    reset(t = 0) { soft = 0; before = 0; enough = false; frames = []; at = t; },
    // ms: since the last picture. other: milliseconds of it that a softer picture cannot save. -> true when the softness changed
    frame(ms, t, other = 0) {
      if (ms >= 250) return false; frames.push(ms); if (frames.length > 90) frames.shift(); if (t - at <= every || frames.length < 60) return false; at = t; const m = middle();
      if (before) { const helped = m <= before * gain; before = 0; if (!helped) { soft--; enough = true; frames = []; return true; } }
      if (enough || soft >= most || m - other <= slow) return false; before = m; soft++; frames = []; return true;
    },
  };
}
