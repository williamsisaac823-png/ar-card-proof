// The man, the woman and the heart, for every page: load one, dress it (skin.js), mark a region, open the heart, free it again. And the switch between the light of the bones and the studio light.
//
//   isPerson(id)   isOrgan(id)   isDressed(id): one of the two. Everything else is an old card: specimen.js and look.js.
//
//   const d = await loadDressed({ id, base: 'models/', entry, renderer, tone: 'medium', quality: 1, ground: true, progress(0..1), signal });
//       entry: its lines in models/index.json (fetched if left out). With a renderer the pictures go to the graphics chip one by one before this answers, so the first picture does not stutter.
//       It answers when the pictures of the skin tone are there too. Called off through signal: an AbortError, and nothing is left behind.
//   d.root         Object3D in card space (metres, origin in the middle). Its place, turn and size belong to the page: root.position.copy(d.atlas) puts it in atlas space for flesh.js
//   d.entry  d.atlas (Vector3 or null)  d.size (Vector3, metres)
//   d.parts        Map: part id -> its meshes, <id> and <id>__lid together. Landmarks have none, so they are not in it
//   d.partOf(o)    the part an object belongs to, or null (hair, eyes, clothes, shadow and other helpers)
//   d.meshes(id, { open })   what is to be seen of a part with the heart open (or closed; left out: as it is now). [] = nothing, so no name and no question for it
//   d.hit(raycaster)         { part, point (world), mesh } or null. Hair, eyes and brows let it through to the region they lie on; an open heart's front wall and hidden parts do not answer
//   d.tone(name)   'light' | 'medium' | 'dark'; a promise.   d.ready: the same promise.   d.quality(0 | 1 | 2)
//   d.mark(id, colour, 0..1)   each part has its own mark; 0 undoes it, d.mark(null) undoes all, to the last bit
//   d.canOpen   d.open(0..1)   d.opened   at 0 whole, at 1 the front wall is gone and costs nothing, between them it slides forward and fades. Give k evenly over about 0.7 s, or jump from 0 to 1 for "reduce motion"
//   d.warm(scene, camera)      once, after the first picture (needs the renderer given to loadDressed): prepares what opening needs, so that it does not stutter the first time
//   d.dispose()    geometries, materials, pictures, helpers: all of it, also from the scene
//
//   const light = studio(renderer, scene, { room: false, strength: 1 });
//   light.living(true)    the studio light, for people and the heart.   light.living(false): the light the page had before, exactly.   light.on
//   light.again()         after the graphics memory was lost and the page (stage.js, onRestore) has made its own light again.   light.dispose() = living(false)
//
// Dressing comes last. Never give a dressed mesh another material and never clone one: it would lose its light. Leave opacity, transparent and depthWrite of everything called _context_ alone.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { dressPerson, dressOrgan, studioLight } from './skin.js';
import { quickPick } from './pick.js';

const PEOPLE = ['man', 'woman'], ORGANS = ['heart'], GLOW = '#ff5a3c';
export const isPerson = id => PEOPLE.includes(id), isOrgan = id => ORGANS.includes(id), isDressed = id => isPerson(id) || isOrgan(id);

// How far a lid has slid and how solid it still is, k of the way through the opening. It sets off gently, so nothing jerks, and is still nearly solid while it starts to move.
const soft = x => x * x * (3 - 2 * x), part01 = k => k > 0 ? Math.min(1, k) : 0;
export const lidAt = k => { k = part01(k); return { move: soft(k), alpha: 1 - soft(part01((k - 0.15) / 0.85)) }; };

const here = () => globalThis.document?.baseURI || 'http://localhost/', stopped = () => Object.assign(new Error('stopped'), { name: 'AbortError' });
const pictures = m => Object.values(m).filter(v => v?.isTexture), frame = () => new Promise(ok => { const t = setTimeout(ok, 60); globalThis.requestAnimationFrame?.(() => { clearTimeout(t); ok(); }); });
// everything a loaded file holds. (An ImageBitmap keeps its memory until it is closed.)
function contents(scene) { const geo = new Set(), mats = new Set(), pics = new Set(); scene.traverse(o => { if (!o.isMesh) return; geo.add(o.geometry); for (const m of [o.material].flat()) { mats.add(m); pictures(m).forEach(t => pics.add(t)); } }); return { pics, free() { for (const x of [...geo, ...mats, ...pics]) x.dispose(); for (const t of pics) t.source?.data?.close?.(); } }; }

async function bytesOf(url, id, total, progress, signal) {
  const r = await fetch(url, { signal }); if (!r.ok) throw new Error(`${id}: the model could not be loaded (${r.status})`); total ||= +r.headers.get('content-length') || 0;
  if (!r.body?.getReader) return r.arrayBuffer(); const reader = r.body.getReader(), list = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; list.push(value); n += value.length; if (total) progress?.(Math.min(1, n / total)); }
  const all = new Uint8Array(n); let at = 0; for (const v of list) { all.set(v, at); at += v.length; } return all.buffer;
}

export async function loadDressed({ id, base = 'models/', entry, renderer = null, tone = 'medium', quality = 1, ground = true, progress, signal } = {}) {
  if (signal?.aborted) throw stopped(); const home = new URL(base, here()).href, off = new Promise((_, no) => signal?.addEventListener('abort', () => no(stopped()), { once: true })); off.catch(() => {});
  if (!entry) { const r = await fetch(home + 'index.json', { signal }); entry = r.ok ? (await r.json())[id] : null; if (!entry) throw new Error(`${id}: not in the list of models`); }
  const file = await bytesOf(`${home}${id}.glb`, id, entry.bytes, v => progress?.(v * 0.8), signal), { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(file, home);
  if (signal?.aborted) { contents(scene).free(); throw stopped(); }
  const d = dress(scene, { id, entry, tone, quality, ground, people: home + 'people/' });
  try { await Promise.race([d.ready, off]); progress?.(0.88); if (renderer) await d.send(renderer, v => progress?.(0.88 + v * 0.12), signal); if (signal?.aborted) throw stopped(); progress?.(1); return d; } catch (e) { d.dispose(); throw e; }
}

// The same for a model that is loaded already (loadDressed, and the tests).
export function dress(scene, { id, entry = {}, tone = 'medium', quality = 1, ground = true, people = new URL('models/people/', here()).href } = {}) {
  const root = new THREE.Group(), file = contents(scene), parts = new Map(), owner = new Map(), lids = []; root.name = id; root.add(scene); scene.updateMatrixWorld(true);
  const own = new Set(); scene.traverse(o => o.isMesh && own.add(o)); let dead = false, opened = 0, renderer = null;
  // The name of a node is in its userData too; the pieces of a node with several materials have only a made-up name. A part can also be a node with named pieces under it (the neck lies on two pictures): the list of models knows which name is the part.
  const nameOf = o => o.userData.name || o.name, bare = o => nameOf(o).replace(/__lid$/, ''), listed = m => { for (let x = m; x && x !== scene; x = x.parent) if (Object.hasOwn(entry.parts || {}, bare(x))) return x; return null; };
  const whole = new THREE.Box3().setFromObject(scene), size = whole.getSize(new THREE.Vector3()), slide = 0.2 * Math.max(size.x, size.y, size.z); // the front wall comes off in one piece, forward
  for (const m of own) {
    const node = listed(m) || (!m.userData.name && m.parent !== scene && m.parent.userData.name ? m.parent : m), name = nameOf(node); let helper = !name; for (let x = m; x && x !== scene; x = x.parent) if (/^_/.test(nameOf(x))) helper = true;
    if (m.geometry.index) quickPick(m); if (helper) continue; const part = bare(node); owner.set(node, part); if (parts.has(part)) parts.get(part).push(m); else parts.set(part, [m]);
    if (/__lid$/.test(name)) { let l = lids.find(l => l.node === node); if (!l) lids.push(l = { node, at: node.position.clone(), meshes: [] }); l.meshes.push(m); const ray = m.raycast; m.raycast = (r, hits) => { if (opened < 1) ray.call(m, r, hits); }; }
  }
  const p = isPerson(id) ? dressPerson(scene, { who: id, tone, quality, ground, base: people }) : dressOrgan(scene, { quality }), tiles = new Set(p.uniforms.uDepth?.value);
  const plain = new Map(), marked = new Set(); for (const list of parts.values()) for (const m of list) plain.set(m, { colour: m.material.color.clone(), glow: m.material.emissive.clone() }); for (const l of lids) l.was = l.meshes.map(({ material: x, castShadow }) => ({ clear: x.transparent, alpha: x.opacity, shade: castShadow }));
  const inUse = () => { const s = new Set(); scene.traverse(o => { if (o.isMesh) pictures(o.material).forEach(t => s.add(t)); }); return s; };
  const visible = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };

  // The pictures of a tone are two, one of the body and one of the head. If only one comes, skin.js puts the pictures of the file back. That counts as not loaded, and so does one picture on both: the pictures of the file come back at once, the tone is asked for once more, and if that is no better the tone before stays.
  const skins = [...plain.keys()].filter(m => /^skin/.test(m.material.name)), face = skins.find(m => /head/.test(m.material.name)), body = skins.find(m => !/head/.test(m.material.name)), two = !!face && !!body && face.material.map !== body.material.map; let kept = 'medium', turnNo = 0;
  const wholeTone = async (t, mine, again) => {
    await p.ready; if (dead || mine !== turnNo) return; if (!two || face.material.map !== body.material.map && (t === 'medium' || !file.pics.has(face.material.map))) { kept = t; return; } p.tone('medium');
    if (again) { p.tone(t); return wholeTone(t, mine, false); } const before = kept; kept = 'medium'; if (before !== 'medium') { p.tone(before); return wholeTone(before, mine, false); }
  };

  const d = {
    root, entry, parts, size: entry.size ? new THREE.Vector3(...entry.size) : size, atlas: entry.atlas ? new THREE.Vector3(...entry.atlas) : null, ready: null,
    partOf(o) { for (; o && o !== root; o = o.parent) { if (o.userData.extra) return null; if (owner.has(o)) return owner.get(o); } return null; },
    meshes(part, { open = opened > 0 } = {}) { const list = parts.get(part) || []; return open && lids.length ? list.filter(m => !lids.some(l => l.meshes.includes(m))) : list.slice(); },
    hit(rc) {
      const all = rc.intersectObject(root, true).filter(h => visible(h.object)), first = all[0]; if (!first) return null; const k = Math.cbrt(Math.abs(root.matrixWorld.determinant())) || 1, h = all.find(h => d.partOf(h.object)), found = h && { part: d.partOf(h.object), point: h.point, mesh: h.object };
      if (h && h.distance - first.distance < 0.04 * k) return found; const at = root.worldToLocal(first.point.clone()), a = new THREE.Vector3(); let best = null, near = 0.06; // an eyeball, or hair that stands off: nothing right behind it
      for (const [part, { anchor } = {}] of Object.entries(entry.parts || {})) if (anchor && parts.has(part) && a.fromArray(anchor).distanceTo(at) < near) { near = a.distanceTo(at); best = part; } return best ? { part: best, point: first.point, mesh: parts.get(best)[0] } : found || null;
    },
    // Pictures of another tone that are not on show give back their place on the graphics chip (their files stay in memory).
    tone(t) { if (!p.tone || dead) return Promise.resolve(); p.tone(t); return d.ready = wholeTone(t, ++turnNo, true).then(() => { if (dead) return; const now = inUse(); for (const x of file.pics) if (!now.has(x)) x.dispose(); }); },
    quality(q) { p.quality(q); },
    mark(part, colour = GLOW, amount = 1) {
      if (part == null) { for (const x of [...marked]) d.mark(x, colour, 0); return; } const list = parts.get(part); if (!list || dead) return; if (amount > 0) marked.add(part); else marked.delete(part);
      for (const m of list) { const w = plain.get(m), { color, emissive } = m.material; if (amount > 0) { p.tint(m, colour, Math.min(1, amount)); color.multiply(w.colour); emissive.add(w.glow); } else { color.copy(w.colour); emissive.copy(w.glow); } } // tint counts from white: times the part's own colour there is no jump at the end of a fade
    },
    canOpen: lids.length > 0, get opened() { return opened; },
    open(k) {
      k = d.canOpen && !dead ? part01(k) : 0; if (k === opened) return; const turn = !k !== !opened, { move, alpha } = lidAt(k); opened = k;
      for (const l of lids) { l.node.visible = k < 1; l.node.position.copy(l.at); l.node.position.z += slide * move; l.meshes.forEach((m, i) => { const w = l.was[i], x = m.material, clear = w.clear || k > 0; x.opacity = w.alpha * alpha; m.castShadow = w.shade && !k; if (x.transparent !== clear) { x.transparent = clear; x.needsUpdate = true; } }); }
      if (turn) scene.position.z = k ? 1e-7 : 0; // The lids stop casting shadows as soon as they move: light falls into the chambers while they still hide them, not with a jump at the end. The shadows are drawn anew only when something has moved, and this tenth of a micrometre says so.
    },
    warm(world, camera) { const m = lids[0]?.meshes[0], x = m?.material; if (!x || !renderer || opened || dead) return; x.transparent = true; x.needsUpdate = true; renderer.compile(m, camera, world); x.transparent = lids[0].was[0].clear; x.needsUpdate = true; }, // (all lids are one kind, so one is enough)
    async send(r, progress, signal) { renderer = r; const list = [...inUse()]; for (let i = 0; i < list.length; i++) { if (signal?.aborted || dead) return; r.initTexture(list[i]); progress?.((i + 1) / list.length); await frame(); } },
    dispose() {
      if (dead) return; dead = true; scene.traverse(o => { const u = o.isMesh && o.material.userData?.uniforms; for (const n of ['uPore', 'uStrands']) if (u?.[n]?.value) tiles.add(u[n].value); }); // small patterns skin.js shares between all people; they are sent again when the next one needs them
      p.dispose(); root.removeFromParent(); root.clear(); file.free(); tiles.forEach(t => t.dispose()); renderer = null; parts.clear(); owner.clear(); plain.clear(); marked.clear(); lids.length = 0;
    },
  };
  d.ready = p.tone ? wholeTone(tone, turnNo, true) : Promise.resolve(); return d;
}

export function studio(renderer, scene, { room = false, strength = 1 } = {}) {
  let light = null, was = null;
  const enter = () => { const lamps = []; scene.traverse(o => { if (o.isLight && o.visible) { lamps.push(o); o.visible = false; } }); was = { lamps, env: scene.environment, tones: renderer.toneMapping, bright: renderer.toneMappingExposure, space: renderer.outputColorSpace, shade: renderer.shadowMap.enabled }; light = studioLight(renderer, scene, { room, strength }); };
  const back = () => { Object.assign(renderer, { toneMapping: was.tones, toneMappingExposure: was.bright, outputColorSpace: was.space }); renderer.shadowMap.enabled = was.shade; scene.environment = was.env; };
  const leave = () => { light.dispose(); light = null; back(); for (const l of was.lamps) l.visible = true; was = null; };
  // The page's own light stays in memory while it is off: nothing is worked out again, so what comes back is the very same.
  return { get on() { return !!light; }, living(on) { if (!!on === !!light) return; if (on) enter(); else leave(); }, again() { if (!light) return; light.dispose(); if (renderer.toneMapping === THREE.CustomToneMapping) back(); /* the page has not made its own light anew */ for (const l of was.lamps) l.visible = true; enter(); }, dispose() { if (light) leave(); } };
}
