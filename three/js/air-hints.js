// One hint at a time: the first thing in the present situation that this person has not done yet. Words only.
const LIST = [
  // on your own face. There a finger draws, so the head comes off by a hand at the jaw or by its button
  { id: 'part', on: s => s.where === 'face' && !s.open && s.can, text: 'Draw a square on any part of you: face, arm, chest, belly or leg' },
  { id: 'square', on: s => s.where === 'face' && !s.open, text: 'Pinch with both hands and spread them to open a square. Or draw one with a finger', touch: 'Draw a square on the face with a finger, or tap Slice' },
  { id: 'what', on: s => s.where === 'face' && s.open, text: 'Choose what is inside: the scan, the X-ray, the muscles, the bones' },
  { id: 'deeper', on: s => s.where === 'face' && s.open, text: 'Move the round knob down to slice deeper' },
  { id: 'corner', on: s => s.where === 'face' && s.open, text: 'Drag a corner or the middle to change it. Draw beside it for a new square' },
  { id: 'off', on: s => s.where === 'face' && !s.open, text: 'A finger draws a square. To take the head off, pinch your jaw and pull, or tap Head off', touch: 'A finger draws a square. To take the head off, tap Head off' },
  { id: 'slider', on: s => s.where === 'head' && s.slice, text: 'Pinch the round knob and move it down, or drag it with a finger', touch: 'Drag the round knob down to slice deeper' },
  { id: 'off', on: s => s.where === 'head' && !s.slice, text: 'Pinch your jaw with thumb and finger and pull the skull off, or drag it', touch: 'Drag the skull, or tap Take it off' },
  { id: 'frame', on: s => s.where === 'head' && !s.slice, text: 'Pinch with both hands and spread them to frame a slice, or tap Slice', touch: 'Tap Slice to cut from front to back' },
  { id: 'wall', on: s => s.where === 'off' && s.box, text: 'Pinch a wall of the box and push it in, or drag its square', touch: 'Drag a square to push that wall in' },
  { id: 'knife', on: s => s.where === 'off' && !s.box && s.held, text: 'Your other hand, open and flat, is the knife. Only one hand free? Let go and tap Knife' },
  { id: 'solo', on: s => s.where === 'off' && !s.box && !s.touch && !s.held && s.by === 'hand', text: 'Move your hand to cut deeper. Close it to keep the cut' },
  { id: 'solo', on: s => s.where === 'off' && !s.box && !s.touch && !s.held && s.knife && !s.kept, text: 'Show your open hand to cut, close it to keep the cut' },
  { id: 'again', on: s => s.where === 'off' && !s.box && !s.touch && !s.held && s.kept && s.by === 'still', text: 'The cut stays. Hold up a flat hand for a moment to cut again' },
  { id: 'turn', on: s => s.where === 'off' && !s.box && s.knife && s.by !== 'hand' && !s.held, text: 'Drag beside the skull to turn it under the knife' },
  { id: 'knife', on: s => s.where === 'off' && !s.box && !s.held && !s.knife, text: 'Tap Knife to cut. Drag the skull to move it, two fingers for its size' },
  { id: 'box', on: s => s.where === 'off' && !s.box, text: 'Make an L with thumb and finger for the glass box, or tap Box', touch: 'Tap Box for a glass box with walls you can push in' },
  { id: 'back', on: s => s.where === 'off', text: 'The X puts the skull back on your head', touch: 'The X puts the skull back' },
];
export function createHints(done = [], showMs = 9000) {
  const past = new Set(done), shown = new Map(); let now = null, since = 0;
  return { did(id) { const fresh = !past.has(id); past.add(id); return fresh; }, get done() { return [...past]; },
    text(s, t) {
      if ((s.where === 'head' || s.where === 'face') && !s.face) { now = null; return s.looked > 1500 ? s.can ? 'Show your face, an arm or your whole body' : 'Look at the phone so it can find your face' : ''; }
      const next = LIST.find(h => h.on(s) && !past.has(h.id) && (shown.get(h) || 0) < showMs); if (next !== now) { now = next; since = t; } if (!now) return ''; shown.set(now, (shown.get(now) || 0) + Math.min(500, t - since)); since = t; return s.touch && now.touch || now.text; } };
}
