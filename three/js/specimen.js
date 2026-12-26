// The 3D model of one card. `root` carries where it is, how it is turned and how big it is (scale 1 = longest side is 1 unit).
// The surface (colour, bumps, shine) is baked into the GLB by tools/build-models.mjs; this file adds grain for close-ups, tints and picking.
// The man, the woman and the heart are made and lit another way: dressed.js loads them and figure.js says what a card wants to know of them. Here they answer to the same calls as the bones, so a page need not ask which it is.
// It never keeps one of them once another card is on show, and nothing of theirs (light, tones, pictures) is left when a bone comes back.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { quickPick } from './pick.js'; // quick taps
import { isDressed, loadDressed, studio } from './dressed.js';
import { figure } from './figure.js';

// Colour plate: a colour per part, so neighbours can be told apart and matched to their name tag.
export const PLATE = ['#e8b04b', '#5fa8d3', '#c86f8d', '#7fb069', '#b48ee0', '#e07a4f', '#4fb3a5', '#d9c25a', '#7d8fe0', '#d88fb5', '#8fbf9f', '#c99867', '#6cc3e0', '#b5b06a'];
const PICKED = new THREE.Color('#ff5a3c'), WHITE = new THREE.Color('#ffffff');
const KEEP = 2; // cards kept in memory: each one holds about 65 MB of pictures on the graphics chip, and iPhones close a page that takes too much
// grain: how deep the fine detail is; fibres: threads instead of grain; coat: a thin wet film
const LOOK = {
  bone: { grain: 0.34 }, tooth: { grain: 0.06 }, cartilage: { grain: 0.10 }, disc: { grain: 0.14, fibres: 1 }, ligament: { grain: 0.4, fibres: 1 }, membrane: { grain: 0.3, fibres: 1 },
  tendon: { grain: 0.4, fibres: 1, coat: 0.15 }, muscle: { grain: 0.5, fibres: 1, coat: 0.3 }, brain: { grain: 0.12, coat: 0.4 }, nerve: { grain: 0.12, coat: 0.25 }, vessel: { grain: 0.05, coat: 0.4 },
};

// One small repeating tile of fine relief (red, green: grain; blue: threads; alpha: grain height). A phone zooms in further than a
// 2048 picture can follow; this keeps the surface sharp there and fades out by itself from afar.
let tile = null;
function detail() {
  if (tile) return tile; const n = 256, h = new Float32Array(n * n), t = new Float32Array(n * n); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const add = (out, cx, cy, amp) => { // smooth noise that repeats after cx by cy cells
    const g = Float32Array.from({ length: cx * cy }, rnd), e = f => f * f * (3 - 2 * f);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * cx, v = y / n * cy, i = u | 0, j = v | 0, a = e(u - i), b = e(v - j), i2 = (i + 1) % cx, j2 = (j + 1) % cy; out[y * n + x] += amp * ((g[j * cx + i] * (1 - a) + g[j * cx + i2] * a) * (1 - b) + (g[j2 * cx + i] * (1 - a) + g[j2 * cx + i2] * a) * b - 0.5); }
  };
  add(h, 12, 12, 1); add(h, 25, 25, 0.8); add(h, 53, 53, 0.55); add(h, 101, 101, 0.3); add(t, 14, 1, 1); add(t, 31, 2, 0.8); add(t, 67, 3, 0.5); add(t, 120, 6, 0.25);
  const px = new Uint8Array(n * n * 4), at = (a, x, y) => a[((y + n) % n) * n + (x + n) % n], byte = v => Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * v)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) px.set([byte((at(h, x - 1, y) - at(h, x + 1, y)) * 1.6), byte((at(h, x, y - 1) - at(h, x, y + 1)) * 1.6), byte((at(t, x - 1, y) - at(t, x + 1, y)) * 1.6), byte(at(h, x, y) * 0.8)], (y * n + x) * 4);
  tile = new THREE.DataTexture(px, n, n); tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.magFilter = THREE.LinearFilter; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.generateMipmaps = true; tile.anisotropy = 4; tile.needsUpdate = true; return tile;
}

function surface(atlas, kind) {
  const l = LOOK[kind] || LOOK.bone, m = l.coat ? new THREE.MeshPhysicalMaterial({ clearcoat: l.coat, clearcoatRoughness: 0.32 }) : new THREE.MeshStandardMaterial();
  Object.assign(m, { name: 'atlas', map: atlas.map, normalMap: atlas.normalMap, aoMap: atlas.aoMap, roughnessMap: atlas.roughnessMap, metalness: 0, roughness: 1, envMapIntensity: 0.9 });
  if (!atlas.map) return Object.assign(m, { roughness: 0.7, color: new THREE.Color('#e9dfc8') });
  m.normalScale.copy(atlas.normalScale); // the loader flips y here; without it every pit turns into a pimple
  for (const t of [m.map, m.normalMap, m.aoMap]) t.anisotropy = 4;
  const grain = { value: l.grain }, rate = { value: (atlas.userData.perMetre || 1.4) / 0.014 }, fibres = l.fibres ? 1 : 0;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { grainMap: { value: detail() }, grain, grainRate: rate });
    const put = (a, b) => { if (!s.fragmentShader.includes(a)) console.warn('look: shader changed', a); s.fragmentShader = s.fragmentShader.replace(a, b); };
    put('#include <common>', '#include <common>\nuniform sampler2D grainMap; uniform float grain, grainRate;');
    put('#include <map_fragment>', `#include <map_fragment>
      vec4 fine = texture2D( grainMap, vMapUv * grainRate ) * 2.0 - 1.0; ${fibres ? 'vec2 fineN = vec2( fine.b, 0.0 ); float fineH = fine.b * 0.6;' : 'vec2 fineN = fine.rg; float fineH = fine.a;'}
      diffuseColor.rgb *= 1.0 + fineH * grain * 0.45;`);
    put('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n      roughnessFactor = clamp( roughnessFactor - fineH * grain * 0.25, 0.08, 1.0 );');
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy = mapN.xy * normalScale + fineN * grain;'));
    // the glow keeps the surface: it follows the colour of the bone and is strongest at the rim. Crevices also lose some of the direct light.
    put('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n      totalEmissiveRadiance *= diffuseColor.rgb * 0.8 + 0.9 * pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 2.5 );');
    put('#include <aomap_fragment>', '#include <aomap_fragment>\n      float shade = mix( 1.0, ambientOcclusion, 0.55 ); reflectedLight.directDiffuse *= shade; reflectedLight.directSpecular *= shade;');
  };
  m.customProgramCacheKey = () => 'ar-cards-' + fibres; return m;
}

// n points spread evenly over the whole surface of a model: x, y, z, one after another, in the space `scene` stands in.
// The Viewer keeps one of them on screen, so the model cannot be lost off the edge however far in it is magnified.
// Every n-th part of the total area gets one point, so a big smooth stretch of bone gets as many as a patch of fine detail.
const SPREAD = 4096, R1 = 0.7548776662466927, R2 = 0.5698402909980532; // (two numbers that never repeat: they scatter the points inside a triangle)
export function spread(scene, n = SPREAD, only = null) { // only: a list of meshes, where not all of them are the model (the shadow under a person's feet is not)
  const meshes = only ? [...only] : [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), va = new THREE.Vector3(), out = new Float32Array(n * 3); let total = 0, sum = 0, j = 0;
  if (!only) scene.traverse(o => { if (o.isMesh && o.geometry?.attributes.position) meshes.push(o); });
  const walk = cb => { // every triangle: its first corner in a, its two edges from there in b and c; cb gets its area in the model
    for (const m of meshes) {
      const p = m.geometry.attributes.position, ix = m.geometry.index?.array, z = ix ? ix.length : p.count, k = Math.cbrt(Math.abs(m.matrixWorld.determinant())) ** 2 / 2;
      for (let i = 0; i + 2 < z; i += 3) { a.fromBufferAttribute(p, ix ? ix[i] : i); b.fromBufferAttribute(p, ix ? ix[i + 1] : i + 1).sub(a); c.fromBufferAttribute(p, ix ? ix[i + 2] : i + 2).sub(a); cb(va.crossVectors(b, c).length() * k, m); }
    }
  };
  walk(area => { total += area; });
  walk((area, m) => {
    for (sum += area; j < n && sum >= (j + 0.5) * total / n; j++) { let u = j * R1 % 1, v = j * R2 % 1; if (u + v > 1) { u = 1 - u; v = 1 - v; } va.copy(a).addScaledVector(b, u).addScaledVector(c, v).applyMatrix4(m.matrixWorld).toArray(out, 3 * j); }
  });
  return out.subarray(0, 3 * j);
}

function glass(m, on, f) {
  if (!on && !m.transparent) return; const to = on ? 0.1 : 1; m.opacity += (to - m.opacity) * f; const solid = !on && m.opacity > 0.97;
  if (solid) m.opacity = 1; if (m.transparent === solid) { m.transparent = !solid; m.needsUpdate = true; } m.depthWrite = solid;
}

// How a person fills the free screen: tall, so taller than a bone card, seen from as far away for her size as every card (lens: the picture is magnified, the camera does not come nearer), and close enough for a face or a hand.
const FIT = { w: 0.64, h: 0.54, lens: 1, max: 6 }, TALL = { w: 0.86, h: 0.7, lens: 0.7 / 0.54, max: 10 };

// tone(), quality(): what the student chose, asked when a person is loaded.
export function createSpecimen(base = './models/', { tone = () => 'medium', quality = () => 1 } = {}) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.visible = false;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, toneMapped: false })); pin.renderOrder = 5; pin.visible = false; body.add(pin);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff5a3c', depthTest: false, transparent: true, opacity: 0.55, toneMapped: false })); halo.renderOrder = 4; pin.add(halo);
  let index = null, gen = 0, now = null; // now = { card, info, parts: Map(id -> {meshes, plate, natural}), k }, and fig for a dressed one (figure.js)
  let place = null, light = null, call = null; // place: the stage it is drawn on.  light: the studio light, which only a dressed one switches on.  call: the load that is under way { id, stop }
  let picked = null, plate = 0, plateTo = 0;
  const forget = p => p.then(g => { const t = new Set(); g.scene.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [o.material, o.userData.study]) if (m) { for (const v of Object.values(m)) if (v?.isTexture) t.add(v); m.dispose(); } }); t.forEach(x => { x.dispose(); x.source?.data?.close?.(); }); }).catch(() => {});

  const fetchBone = (id, signal) => fetch(`${base}${id}.glb`, { signal }).then(r => { if (!r.ok) throw new Error(`${id}: the model could not be loaded (${r.status})`); return r.arrayBuffer(); }).then(b => loader.parseAsync(b, base));
  // What is on show goes. A dressed one is freed there and then; a bone stays in the cache (KEEP), unless a dressed one is coming: that needs the room.
  function clear(all) {
    if (now) { body.remove(now.scene); if (now.fig) { now.fig.dispose(); light?.living(false); } now = null; picked = null; pin.visible = false; }
    if (all) { for (const p of cache.values()) forget(p); cache.clear(); }
  }
  // A dressed one. The card before stays on the screen until the file is here; then it is freed before the new one is unpacked, so a phone never holds both.
  async function loadFigure(card, mine, signal, progress) {
    const say = v => { if (mine !== gen) return; if (v >= 0.8) clear(true); progress?.(v); };
    const t = tone(), q = quality(), d = await loadDressed({ id: card.id, base, entry: index[card.id], tone: t, quality: q, signal, progress: v => say(Math.min(v, 0.88)) }); let sent = null;
    try { while (place && place !== sent) { sent = place; await d.send(place.renderer, v => say(0.88 + 0.12 * v), signal); } } catch (e) { d.dispose(); throw e; } // its pictures go to the graphics chip one by one; the page may have moved to another stage meanwhile
    if (mine !== gen || signal.aborted) { d.dispose(); return false; }
    const fig = figure(d, card), points = spread(null, SPREAD, fig.surfaces); clear(true); if (t !== tone()) d.tone(tone()); if (q !== quality()) d.quality(quality()); // (changed while it loaded)
    light?.living(true); body.add(d.root); now = { card, info: index[card.id], parts: fig.parts, scene: d.root, k: fig.k, inside: new Set(), points, fig, drawn: 0 }; if (d.canOpen) { fig.open(true); now.openPoints = spread(null, SPREAD, fig.left()); fig.open(false); } self.pinSize(1); root.visible = true; return true;
  }

  async function loadBone(card, mine, signal) {
    let got = cache.get(card.id); if (!got) { call.fetching = true; got = fetchBone(card.id, signal).catch(e => { if (cache.get(card.id) === got) cache.delete(card.id); throw e; }); } cache.delete(card.id); cache.set(card.id, got); // newest last
    const own = call, g = (await got).scene; own.fetching = false;
    if (mine !== gen) return false; // another card was picked while this one was loading
    clear(false);
    const info = index[card.id], k = 1 / Math.max(...info.size), kinds = info.tissue || {};
    g.scale.setScalar(k);
    const paint = (m, c) => { const o = m.userData.study ||= surface(m.material, kinds[m.name] || kinds[m.parent?.name]); if (!m.userData.quick) { m.userData.quick = true; quickPick(m); } o.color.copy(c); o.emissive.setScalar(0); o.aoMapIntensity = 1; o.opacity = 1; o.depthWrite = true; if (o.transparent) { o.transparent = false; o.needsUpdate = true; } m.material = o; };
    const parts = new Map();
    card.parts.forEach((p, i) => { const node = g.getObjectByName(p.id), meshes = []; node?.traverse(o => { if (o.isMesh) meshes.push(o); }); parts.set(p.id, { meshes, red: /muscle|brain/.test(kinds[p.id]), plate: new THREE.Color(PLATE[i % PLATE.length]).lerp(WHITE, 0.12), natural: new THREE.Color().setScalar(1 - (i * 7 % 5) * 0.012) }); });
    const ctx = g.getObjectByName('_context'), bone = new THREE.Color().setScalar(0.94);
    for (const [id, p] of parts) p.meshes.forEach(m => { paint(m, p.natural); m.userData.part = id; });
    ctx?.traverse(o => { if (o.isMesh) paint(o, bone); });
    g.updateMatrixWorld(true); const inside = new Set(); // parts another part covers: picking one turns the rest to glass
    { const all = new THREE.Box3(), one = new THREE.Box3(); // how big each part is and where its middle is, for the Viewer's "show me this part"
      for (const p of parts.values()) { all.makeEmpty(); for (const m of p.meshes) { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); all.union(one.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld)); } if (!all.isEmpty()) p.extent = { centre: all.getCenter(new THREE.Vector3()), half: all.getSize(new THREE.Vector3()).multiplyScalar(0.5).toArray() }; } }
    { const rc = new THREE.Raycaster(), P = new THREE.Vector3(), N = new THREE.Vector3(), R = Math.max(...info.size) * k * 2;
      for (const p of card.parts) { const a = info.parts[p.id]; if (a?.hidden) { inside.add(p.id); continue; } if (!a || p.landmark || !parts.get(p.id).meshes.length) continue; P.fromArray(a.anchor).applyMatrix4(g.matrixWorld); N.fromArray(a.normal).normalize(); rc.set(P.clone().addScaledVector(N, R), N.negate()); const h = rc.intersectObject(g, true)[0]; if (h && h.object.userData.part !== p.id && h.distance < R - 0.02) inside.add(p.id); } }
    body.add(g); now = { card, info, parts, scene: g, k, ctx, bone, inside, points: g.userData.points ||= spread(g) }; picked = null; pin.visible = false; self.pinSize(1); root.visible = true;
    for (const [id, p] of cache) if (cache.size > KEEP && id !== card.id) { cache.delete(id); forget(p); }
    return true;
  }

  const spot = id => now ? now.fig ? now.fig.at(id) : now.info.parts[id] : null; // where the label of a part points, as the model is now
  const self = {
    root,
    get card() { return now?.card || null; },
    // progress(0..1): only a dressed one says how far it is; the bones are small.  Answers false when another card was picked meanwhile: that load is called off.
    async load(card, { progress } = {}) {
      const mine = ++gen; if (call) { call.stop.abort(); if (call.fetching) { const p = cache.get(call.id); cache.delete(call.id); if (p) forget(p); } call = null; }
      if (now?.fig && now.card === card) return true; const stop = new AbortController(), own = call = { id: card.id, stop };
      try {
        index ||= await fetch(base + 'index.json').then(r => { if (!r.ok) throw new Error('models list: ' + r.status); return r.json(); });
        if (mine !== gen) return false; return await (isDressed(card.id) ? loadFigure(card, mine, stop.signal, progress) : loadBone(card, mine, stop.signal));
      } catch (e) { if (mine !== gen) return false; throw e; } finally { if (call === own) call = null; }
    },
    // The stage it is drawn on ({ renderer, scene, room: over a camera picture }), told by the page each time it has made one; null just before the page stops it. The studio light belongs to the stage, the model does not.
    stand(s) {
      light?.dispose(); light = null; place = s; if (!s) return; light = studio(s.renderer, s.scene, { room: !!s.room }); const f = now?.fig; if (!f) return;
      light.living(true); root.visible = false; now.drawn = 0; f.d.send(s.renderer).then(() => { if (now?.fig === f && place === s) root.visible = true; }); // its pictures go to the new chip one by one, not all in the first picture
    },
    relight() { light?.again(); }, // the phone took the graphics memory away and gave it back, and stage.js has made the bones' light anew
    tone(t) { return now?.fig?.person ? now.fig.d.tone(t) : Promise.resolve(); },
    quality(q) { now?.fig?.d.quality(q); },
    get dressed() { return !!now?.fig; }, get person() { return !!now?.fig?.person; },
    get figure() { return now?.fig || null; }, // figure.js: .d is the dressed model itself
    // The heart can be opened. open(on): the front wall comes off in 0.7 s (atOnce: "reduce motion"), and what has a name, a turn and a question changes at once. opened: what the student chose. moving: the wall is on its way.
    get canOpen() { return !!(now?.fig?.d.canOpen && now.card.open); }, get opened() { return !!now?.fig?.opened; }, get moving() { return !!now?.fig?.moving; },
    open(on, atOnce) { if (!self.canOpen) return; now.fig.open(on, atOnce); if (picked) self.select(picked); },
    get metres() { return now ? Math.max(...now.info.size) : 1; }, // the longest side in real life: the scale at which it is true size
    get fit() { return now?.fig?.person ? TALL : FIT; },
    ground(on) { now?.fig?.ground(on); }, // the shadow under a person's feet: only where there is something to stand on
    shows: id => now ? now.fig ? now.fig.shows(id) : true : false, // can this part be seen as the model is now? What cannot has no name, no turn and no question
    height: () => now ? now.info.size[1] * now.k : 1,
    width: () => now ? now.info.size[0] * now.k : 1,
    points: () => now ? self.opened && now.openPoints || now.points : null, // the model's shape, for the Viewer: points spread over its surface, in the space of `root`
    // In the model's own space (the space of `root`, before it is placed, turned and sized):
    // where a part's label spot is, and the box round the part ({ centre, half: [x, y, z] }). A landmark is a spot on a bone with no shape
    // of its own, so it has no box: { centre, radius }, wide enough to show the bone round it.
    local(id, out) { const a = spot(id); return a ? out.fromArray(a.anchor).multiplyScalar(now.k) : null; },
    // at: the spot that was touched. Of a part there are two of (a hand of a person) the box is round the one it lies on.
    extent(id, at) { if (now?.fig) return now.fig.extent(id, at); const e = now?.parts.get(id)?.extent; if (e) return e; const a = now?.info.parts[id]; return a ? { centre: new THREE.Vector3().fromArray(a.anchor).multiplyScalar(now.k), radius: 0.14 } : null; },
    pinSize(k) { pin.scale.setScalar(k * (now?.fig ? now.fig.person ? 0.45 : 0.75 : 1)); }, // the Viewer magnifies the picture: this keeps the marker of the chosen part from growing over what it marks
    select(id) { picked = id; pin.visible = false; const a = id && spot(id), glows = now?.fig && now.parts.get(id)?.meshes.length && !now.fig.faint(id); if (a && !glows) { // (a region of a person glows as a whole: the marker is for a spot, for what lies under clothes or hair, and for the heart)
      pin.position.fromArray(a.anchor).multiplyScalar(now.k); pin.visible = true; } },
    colours(on) { plateTo = on ? 1 : 0; },
    get inside() { return now ? [...now.inside] : []; },
    update(dt) {
      if (!now) return; if (now.fig) { now.fig.update(dt, picked); if (++now.drawn === 4 && self.canOpen && !self.opened && place) now.fig.d.warm(place.scene, place.camera); return; } // (the first pictures are out: what opening needs is made ready, so it does not stutter)
      plate += (plateTo - plate) * (1 - Math.exp(-dt / 0.15));
      const glassy = !!picked && now.inside.has(picked), f = 1 - Math.exp(-dt / 0.09), t = self._t ||= new THREE.Color(), e = self._e ||= new THREE.Color();
      for (const [id, p] of now.parts) {
        t.copy(p.natural).lerp(p.plate, plate * 0.72); e.setScalar(0); const me = id === picked;
        const deep = me && glassy, red = me && p.red; // a part deep inside sits in baked shadow, and red on red needs more glow
        if (picked) { if (me) { t.copy(WHITE).lerp(PICKED, 0.7); e.copy(PICKED).multiplyScalar(deep ? 1.3 : red ? 0.95 : 0.4); } else if (!glassy) t.multiplyScalar(0.42); }
        p.meshes.forEach(m => { m.material.color.lerp(t, f); m.material.emissive.lerp(e, f); m.material.aoMapIntensity += ((deep ? 0.25 : 1) - m.material.aoMapIntensity) * f; glass(m.material, glassy && !me, f); });
      }
      now.ctx?.traverse(o => { if (o.isMesh) o.material.color.lerp(t.copy(now.bone).multiplyScalar(picked && !glassy ? 0.42 : 1), f), glass(o.material, glassy, f); });
    },
    // where a label line should touch, and which way that spot faces, in the world
    anchor(id, p, n) { const a = spot(id); if (!a) return false; p.fromArray(a.anchor).multiplyScalar(now.k).applyMatrix4(root.matrixWorld); n.fromArray(a.normal).applyQuaternion(root.quaternion); return true; },
    get startView() { return self.opened && now.info.openView || now?.info.startView || null; }, // degrees the viewer moves round and up; an open heart is looked at from a little above
    bestView: id => now?.fig?.view(id) || null, // the same, for one part of a dressed one
    anchorNormal: id => spot(id)?.normal || null,
    corners(cb, p) { if (!now) return; const [x, y, z] = now.info.size; for (let i = 0; i < 8; i++) cb(p.set(i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z).multiplyScalar(now.k / 2).applyMatrix4(root.matrixWorld)); },
    pick(r) { if (!now) return null; if (now.fig) return now.fig.hit(r); const h = r.intersectObject(now.scene, true)[0]; return h ? { part: h.object.userData.part || null, point: h.point } : null; },
  };
  return self;
}
