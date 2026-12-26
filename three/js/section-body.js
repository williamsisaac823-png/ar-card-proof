// What stands on the cutting page: one object that hides which of two renderers draws the body. The page calls it S.vol and talks to it as it always talked to volume.js.
//   the look "Real"        section-real.js: the calm cut of flesh.js with the man, the woman or the heart as its outside. Only for a scan that bodyOf() names.
//   every other look       volume.js, for every scan
// Only one of them exists at a time. use() swaps them: the new one gets ready while the old one still draws, then the old one is freed, then the scan is given to the new one.
//
//   const b = createBody(renderer, { room, tone: () => 'light' | 'medium' | 'dark' });      room: the lamps of the studio for a body that stands in a camera picture
//   b.set(scan)  look(o)  cuts([{ n, d }])  scale(k)  render(scene, camera)  pick(ray)  sample(p)  slice(...)  dispose()  group  scan  state         as in volume.js, whichever of the two draws
//   b.real                        true while Real draws
//   await b.use('real', { scan, id, entry, progress(0..1), signal, ready(), camera })        scan: left out it is the one on show; it may be a promise, then say id, the model (bodyOf). entry: the model's lines in models/index.json.
//   await b.use('old', { scan, ready })                                                       ready(): awaited right before the one long step (1 to 3 s), so that the page can say so and be painted
//   b.tone(name)                  the skin tone, when the setting changes
// After use('real') for another area of the same person the model is kept: only the scan changes. Called off through signal, or by another use() or dispose(): an AbortError, and nothing is left behind.
//
// This is also the one place that keeps a promise: the older looks never draw the bare skin of a person as something solid, whatever the page or a colour table of the student asks for (covered() in section-figure.js).
import * as THREE from 'three';
import { createVolume } from './volume.js';
import { createReal } from './section-real.js';
import { bodyOf, covered } from './section-figure.js';

const stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });
export function createBody(renderer, { room = false, tone = () => 'medium' } = {}) {
  const group = new THREE.Group(); group.name = 'body'; let old = null, real = null, scan = null, planes = [], share = 1, turn = 0, dead = false; const asked = {}; // asked: everything the page has said about the look so far
  const now = () => real || old, begin = () => { old = createVolume(renderer); group.add(old.group); }, drop = x => { if (!x) return; group.remove(x.group); x.dispose(); };
  // to volume.js: what the page asked for, and nothing that shows a person bare
  function dressed(o) {
    const q = { ...o }; if (q.style === 'real') delete q.style; if (q.from === 'real') { delete q.from; delete q.mix; } if (!scan?.person) return q; // (it never fades out of Real: that one is not there any more)
    const s = { ...(old.state || {}), ...q }; if ('style' in q && !('mix' in q)) s.mix = 1; const fading = 'from' in s && s.mix < 1; // (a style without a mix is shown at once)
    q.hide = covered(scan, { style: s.style, from: fading ? s.from : undefined, channel: s.channel, table: (asked.lut || {}).table }, asked.hide); return q;
  }
  const tell = o => { if (real) real.look(o); else old.look(dressed(o)); };
  const all = () => { const { from, mix, ...rest } = asked; return rest; };
  begin();

  const api = {
    group, get scan() { return scan; }, get real() { return !!real; }, get state() { return real ? { ...asked, ...real.state, style: 'real', solid: false, xray: false } : old.state; }, get model() { return real?.model?.d || null; },
    set(s, size) { scan = s; asked.hide = null; asked.pick = 0; if (real) real.set(s); else { old.set(s, size); if (s.person) old.look(dressed({})); } now().cuts(planes); return api; },
    look(o = {}) { Object.assign(asked, o); tell(o); return api; },
    cuts(list) { planes = list || []; now().cuts(planes); return api; },
    scale(k) { share = k; now().scale(k); return api; },
    render(scene, camera) { now().render(scene, camera); },
    pick: ray => now().pick(ray), sample: p => now().sample(p), slice: (...a) => now().slice(...a), warm: camera => now().warm(camera),
    tone(name) { return real?.tone(name); },
    edge: box => real?.edge(box) || [],            // more points on the outside of the body than outside() of section-regions.js finds, for the knife
    crop: on => real ? real.crop(on) : true,   // Real, an area of a person: alone (true), or the whole person around it (false). Without a word: how it is now
    async use(kind, { scan: next = scan, id = bodyOf(next), entry, progress, signal, ready, camera } = {}) {
      const mine = ++turn, check = () => { if (dead || mine !== turn || signal?.aborted) throw stopped(); };
      if (kind !== 'real') { next = await next; check(); await ready?.(); check(); if (real) { drop(real); real = null; begin(); } planes = []; api.set(next); old.look(dressed(all())); old.scale(share); return api; }
      const fresh = real || createReal(renderer, { room });
      try {
        const [s] = await Promise.all([next, fresh.load(id, { entry, tone: tone(), quality: asked.quality, progress, signal }), camera && !real && fresh.warm(camera)]); check(); await ready?.(); check(); next = s;
      } catch (e) { if (fresh !== real) fresh.dispose(); throw e; }
      if (!real) { drop(old); old = null; real = fresh; group.add(real.group); } planes = []; api.set(next); real.look(all()); real.scale(share); if (camera) { await real.warm(camera); check(); } return api;
    },
    dispose() { if (dead) return; dead = true; turn++; drop(real || old); real = null; scan = null; group.removeFromParent(); },
  };
  return api;
}
