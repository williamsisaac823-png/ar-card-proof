// From one area of a person to another on the cutting page: the whole man, his head, his chest ... The person stays, only the scan that is cut changes. This file fetches the closer scan, flies the view there,
// and hands over from one scan to the other without a jump. section.js draws every picture and asks step() first; the way of the flight is flight() in section-areas.js.
//
// What a move looks like:
//   from the whole body       the view goes there at once, on the scan that is there; when the closer one has come it fades in, in the very same place, with the same cut
//   back to the whole body    knife off: at once. Knife on: first the whole scan with the same cut, then the view goes out, so the cut never leaves the picture
//   from the head to a knee   knife off: at once, on the person's own skin. Knife on: the body closes, the view goes there, and it opens again in the new place
//   the older looks           know no skin around the scan: from one area to another the pictures fade into each other
//   in the room               the phone is the eye, so nothing can fly there: the person stays until the closer scan has come, then his head, his chest ... comes to the phone (changed() in section-room.js)
// While the one long step runs (the scan goes into the graphics chip) the picture stands still and stays. The scan before is freed in that step. The model is loaded once for all areas.
import * as THREE from 'three';
import { createCutter, viewOf } from './cutter.js';
import { isArea } from './section-figure.js';
import { flight } from './section-areas.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), wait = ms => new Promise(r => setTimeout(r, ms)), stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });
const inBox = (points, o, s) => { const out = []; for (let i = 0; i < points.length; i += 3) if ([0, 1, 2].every(k => points[i + k] >= o[k] && points[i + k] <= o[k] + s[k])) out.push(points[i], points[i + 1], points[i + 2]); return Float32Array.from(out); };

// page, what the page lends: S, still (reduced motion), entry(id), fetch(entry, { signal, progress }) -> scan, use(scan, ready), adopt(scan): the page takes the new scan over in the same place, draw(): one full picture now,
//   busy(on): says that it works, for the room, where nothing else does, fit(), margin(), painted(), wake(ms), mark(): where we are has changed, arrived(id), failed(entry, error, again)
// go(id, then): then is what the student wants to see there. It runs on arrival, also when it took a second try
export function createMove(page) {
  const { S, still } = page; let going = null, fly = null, late = [], veil = null;
  const setView = (at, k) => { S.mid = at; S.pan.x = S.pan.y = S.shown.x = S.shown.y = 0; S.shown.k = k; S.cutter.scale.set(k / S.cutter.scale.device * 100); };
  // The spot of the body that is in the middle of the picture now. From here on S.mid says it, and the shift of two fingers is 0.
  function settle() { const k = S.shown.k, at = (S.mid || S.cutter.pivot).clone().add(V(-S.shown.x / k, S.shown.y / k).applyQuaternion(S.q.clone().invert())); setView(at, k); return at; }
  // Where the view comes to rest on a scan: its middle, and the scale that fits it. The points on the outside of the body say how big it is in there, before the scan has come.
  function rest(e) {
    const size = e.size || e.dims.map(d => d * e.voxel), all = e.id === S.scan.id ? S.edge : S.vol.real ? S.vol.edge({ origin: e.origin, size }) : isArea(S.scan) ? [] : inBox(S.edge, e.origin, size), c = createCutter(size, e.origin, { edge: all.length > 60 ? all : null });
    c.scale.device = S.cutter.scale.device; c.update({ view: viewOf(S.camera, S.vol.group) }); return { at: c.pivot, k: c.scale.fit(S.free.x1 - S.free.x0, S.free.y1 - S.free.y0, page.margin()) };
  }
  function flyTo(e, pause = 0) { // -> true when the view is there, false when another flight took over
    fly?.done(false); const { at, k } = rest(e), from = settle(), far = at.distanceTo(from), W = Math.min(S.free.x1 - S.free.x0, S.free.y1 - S.free.y0), way = flight({ x: 0, y: 0, w: W / S.shown.k }, { x: far, y: 0, w: W / k }); if (going) going.k = k;
    if (still.matches || way.long < 0.02) { setView(at, k); page.mark(); page.wake(300); return Promise.resolve(true); }
    return new Promise(r => { fly = { t0: performance.now() + pause, ms: Math.min(1250, Math.max(500, way.long * 460)), way, from, at, k, W, far, done(ok) { fly = null; r(ok); } }; page.wake(300); });
  }

  // One picture over the other: the last picture of the scan before lies on top and goes, the new one comes up under it. What both of them show does not flicker.
  function lift() { if (!veil) return; veil.remove(); veil.width = 0; veil = null; } // (Safari keeps the memory of a big canvas until it is made small)
  function cover() { lift(); page.draw(); const c = S.renderer.domElement, n = veil = document.createElement('canvas'); n.className = 'was'; n.setAttribute('aria-hidden', 'true'); n.width = c.width; n.height = c.height; n.getContext('2d').drawImage(c, 0, 0); c.after(n); }
  function uncover(ms = 460) {
    const n = veil; if (!n) return; if (still.matches || !n.animate) { lift(); return; } const end = () => { if (n === veil) lift(); };
    S.renderer.domElement.animate([{ opacity: 0 }, { opacity: 1 }], ms * 0.5); n.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: ms, fill: 'forwards' }).finished.then(end, end); setTimeout(end, ms + 300); page.wake(ms);
  }
  const alone = on => { if (S.vol.real && isArea(S.scan) && S.vol.crop() !== on) { S.vol.crop(on); return true; } return false; }; // the area alone, or the whole person around it

  async function go(id, then) {
    const e = page.entry(id); if (!e || !S.scan) return; if (id === (going?.id || S.scan.id)) { if (then) { if (going) going.then = then; else then(); } return; } if (S.room) return inRoom(e, then); if (going?.hold) { going.next = [id, then]; return; } // the one long step is running: afterwards
    going?.stop.abort(); const mine = going = { id, then, stop: new AbortController(), hold: false, share: 0, t0: performance.now(), k: 0 }, check = () => { if (going !== mine || !S.scan) throw stopped(); }; page.mark();
    try {
      while (S.swap) { await wait(60); check(); }
      const back = id === S.scan.id, area = isArea(S.scan), cut = S.cutter.on && S.cutter.through(), now = back || !area || S.vol.real && (!cut || isArea(e)); // now: may the view go at once, on the scan that is there?
      const load = back ? null : page.fetch(e, { signal: mine.stop.signal, progress(v) { mine.share = v; page.mark(); } }); load?.catch(() => {}); let there = null;
      if (now) { const opens = area && S.vol.real && S.vol.crop(); if (opens) { cover(); alone(false); S.closed = cut; page.draw(); uncover(300); } there = flyTo(e, opens ? 90 : 0); }
      if (back) { await there; check(); if (area && S.vol.real) { cover(); alone(true); S.closed = false; page.draw(); uncover(360); } }
      else {
        const scan = await load; check(); if (there) { await there; check(); await wait(20); check(); }
        const kept = !mine.k || S.pan.x || S.pan.y || Math.abs(S.cutter.scale.pxPerCm / mine.k - 1) > 1e-6; // two fingers have been at it while the scan was coming: the view stays as it is
        await page.use(scan, async () => { check(); cover(); mine.hold = true; await page.painted(); }); check(); if (!there) settle(); S.closed = false; page.adopt(scan); mine.hold = false;
        if (there) { S.mid = null; if (!kept) page.fit(); } else if (isArea(scan)) { S.mid = null; page.fit(); S.shown.k *= 0.9; } // (an older look: the new area comes up a little closer)
        page.draw(); uncover(); if (!there && !isArea(scan)) { await wait(still.matches ? 0 : 160); check(); await flyTo(scan); check(); }
      }
      S.mid = null; if (id === S.scan.id && (back || !isArea(S.scan) && !there)) page.fit(); const next = mine.next; end(); page.arrived(id); if (next) go(...next); else mine.then?.();
    } catch (x) {
      if (going !== mine || !S.scan) return; // called off by another move, or the body is closed
      if (x?.name !== 'AbortError') console.warn('area', x); mine.hold = false; mine.t0 = -1e9; if (S.vol.scan !== S.scan) S.vol.set(S.scan); S.closed = false; page.adopt(S.scan); lift(); mine.id = S.scan.id; page.mark(); await flyTo(S.scan); if (going !== mine || !S.scan) return;
      alone(true); S.mid = null; page.fit(); end(); page.failed(e, x, () => go(id, mine.then));
    }
  }
  async function inRoom(e, then) {
    if (going?.hold) return; const id = e.id, back = id === S.scan.id; going?.stop.abort(); if (back) { end(); return; } const mine = going = { id, then, stop: new AbortController(), hold: false, share: 0, t0: performance.now(), k: 0 }, room = S.room, check = () => { if (going !== mine || S.room !== room) throw stopped(); }; page.mark();
    try {
      while (S.swap) { await wait(60); check(); } const scan = await page.fetch(e, { signal: mine.stop.signal, progress(v) { mine.share = v; page.mark(); } }); check();
      await page.use(scan, async () => { check(); page.busy(true); mine.hold = true; await page.painted(); }); check(); page.adopt(scan); room.changed(); end(); page.arrived(id); mine.then?.();
    } catch (x) {
      if (going !== mine || S.room !== room) return; if (x?.name !== 'AbortError') console.warn('area', x); if (S.vol.scan !== S.scan) { S.vol.set(S.scan); page.adopt(S.scan); } end(); page.failed(e, x, () => go(id, mine.then)); return;
    } finally { page.busy(false); }
  }
  function end() { going = null; S.closed = false; page.mark(); const l = late; late = []; for (const f of l) f(); page.wake(300); }

  return {
    go, get going() { return !!going; }, get id() { return going?.id || null; }, get share() { return going?.share || 0; }, get flying() { return !!fly; },
    get hold() { return !!going?.hold; },                                                     // nothing is drawn now: the old picture stays
    get quiet() { return !!going && (!!fly || S.closed || performance.now() - going.t0 < 2500); }, // no names on the way
    // Called for every picture, before it is drawn. -> does the view move?
    step(now) { if (!fly || !S.scan) return false; const f = fly, k = Math.min(1, Math.max(0, (now - f.t0) / f.ms)), v = f.way(k * k * (3 - 2 * k)); if (k >= 1) { setView(f.at, f.k); f.done(true); } else setView(f.far > 1e-6 ? f.from.clone().lerp(f.at, v.x / f.far) : f.at, f.W / v.w); return true; },
    after(f) { if (going) late.push(f); else f(); },                                          // for what has to wait until the view is there
    stop() { const g = going; going = null; late = []; g?.stop.abort(); fly?.done(false); lift(); S.closed = false; S.mid = null; },
  };
}
