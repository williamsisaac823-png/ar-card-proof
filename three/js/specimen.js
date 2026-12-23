// The 3D model of one card. `root` carries where it is, how it is turned and how big it is (scale 1 = longest side is 1 unit).
// The surface (colour, bumps, shine) is baked into the GLB by tools/build-models.mjs; this file adds grain for close-ups, tints and picking.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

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

// Picking a point on 200,000 triangles, up to 17 times per pinch: skip whole runs of triangles whose box the ray misses.
const RUN = 96, inv = new THREE.Matrix4(), ray = new THREE.Ray(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), hitAt = new THREE.Vector3();
function quickPick(mesh) {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index.array, n = Math.ceil(idx.length / (RUN * 3)), box = new Float32Array(n * 6);
  for (let r = 0; r < n; r++) { let a = 1e9, b = 1e9, c = 1e9, d = -1e9, e = -1e9, f = -1e9; for (let i = r * RUN * 3, z = Math.min(idx.length, i + RUN * 3); i < z; i++) { const v = idx[i], x = p.getX(v), y = p.getY(v), w = p.getZ(v); if (x < a) a = x; if (x > d) d = x; if (y < b) b = y; if (y > e) e = y; if (w < c) c = w; if (w > f) f = w; } box.set([a, b, c, d, e, f], r * 6); }
  mesh.raycast = (rc, hits) => {
    inv.copy(mesh.matrixWorld).invert(); ray.copy(rc.ray).applyMatrix4(inv); const o = ray.origin, q = ray.direction, ix = 1 / q.x, iy = 1 / q.y, iz = 1 / q.z; let best = Infinity, bi = -1; const at = new THREE.Vector3();
    for (let r = 0; r < n; r++) {
      const k = r * 6, x0 = (box[k] - o.x) * ix, x1 = (box[k + 3] - o.x) * ix, y0 = (box[k + 1] - o.y) * iy, y1 = (box[k + 4] - o.y) * iy, z0 = (box[k + 2] - o.z) * iz, z1 = (box[k + 5] - o.z) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)); if (far < Math.max(0, near)) continue;
      for (let i = r * RUN * 3, z = Math.min(idx.length, i + RUN * 3); i < z; i += 3) { if (!ray.intersectTriangle(va.fromBufferAttribute(p, idx[i]), vb.fromBufferAttribute(p, idx[i + 1]), vc.fromBufferAttribute(p, idx[i + 2]), true, hitAt)) continue; const d = hitAt.distanceToSquared(o); if (d < best) { best = d; bi = i / 3; at.copy(hitAt); } }
    }
    if (bi < 0) return; const point = at.applyMatrix4(mesh.matrixWorld), distance = rc.ray.origin.distanceTo(point); if (distance >= rc.near && distance <= rc.far) hits.push({ distance, point, object: mesh, faceIndex: bi });
  };
}

// n points spread evenly over the whole surface of a model: x, y, z, one after another, in the space `scene` stands in.
// The Viewer keeps one of them on screen, so the model cannot be lost off the edge however far in it is magnified.
// Every n-th part of the total area gets one point, so a big smooth stretch of bone gets as many as a patch of fine detail.
const SPREAD = 4096, R1 = 0.7548776662466927, R2 = 0.5698402909980532; // (two numbers that never repeat: they scatter the points inside a triangle)
export function spread(scene, n = SPREAD) {
  const meshes = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), out = new Float32Array(n * 3); let total = 0, sum = 0, j = 0;
  scene.traverse(o => { if (o.isMesh && o.geometry?.attributes.position) meshes.push(o); });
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

export function createSpecimen(base = './models/') {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.visible = false;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, toneMapped: false })); pin.renderOrder = 5; pin.visible = false; body.add(pin);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff5a3c', depthTest: false, transparent: true, opacity: 0.55, toneMapped: false })); halo.renderOrder = 4; pin.add(halo);
  let index = null, gen = 0, now = null; // now = { card, info, parts: Map(id -> {meshes, plate, natural}), k }
  let picked = null, plate = 0, plateTo = 0;
  const forget = p => p.then(g => { const t = new Set(); g.scene.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [o.material, o.userData.study]) if (m) { for (const v of Object.values(m)) if (v?.isTexture) t.add(v); m.dispose(); } }); t.forEach(x => { x.dispose(); x.source?.data?.close?.(); }); }).catch(() => {});

  const self = {
    root,
    get card() { return now?.card || null; },
    async load(card) {
      const mine = ++gen;
      index ||= await fetch(base + 'index.json').then(r => { if (!r.ok) throw new Error('models list: ' + r.status); return r.json(); });
      const got = cache.get(card.id) || loader.loadAsync(`${base}${card.id}.glb`).catch(e => { cache.delete(card.id); throw e; }); cache.delete(card.id); cache.set(card.id, got); // newest last
      const g = (await got).scene;
      if (mine !== gen) return false; // another card was picked while this one was loading
      if (now) body.remove(now.scene);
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
      body.add(g); now = { card, info, parts, scene: g, k, ctx, bone, inside, points: g.userData.points ||= spread(g) }; picked = null; pin.visible = false; root.visible = true;
      for (const [id, p] of cache) if (cache.size > KEEP && id !== card.id) { cache.delete(id); forget(p); }
      return true;
    },
    height: () => now ? now.info.size[1] * now.k : 1,
    width: () => now ? now.info.size[0] * now.k : 1,
    points: () => now ? now.points : null, // the model's shape, for the Viewer: points spread over its surface, in the space of `root`
    // In the model's own space (the space of `root`, before it is placed, turned and sized):
    // where a part's label spot is, and the box round the part ({ centre, half: [x, y, z] }). A landmark is a spot on a bone with no shape
    // of its own, so it has no box: { centre, radius }, wide enough to show the bone round it.
    local(id, out) { const a = now?.info.parts[id]; return a ? out.fromArray(a.anchor).multiplyScalar(now.k) : null; },
    extent(id) { const e = now?.parts.get(id)?.extent; if (e) return e; const a = now?.info.parts[id]; return a ? { centre: new THREE.Vector3().fromArray(a.anchor).multiplyScalar(now.k), radius: 0.14 } : null; },
    pinSize(k) { pin.scale.setScalar(k); }, // the Viewer magnifies the picture: this keeps the marker of the chosen part from growing over what it marks
    select(id) { picked = id; pin.visible = false; const a = id && now?.info.parts[id]; if (a) { pin.position.fromArray(a.anchor).multiplyScalar(now.k); pin.visible = true; } },
    colours(on) { plateTo = on ? 1 : 0; },
    get inside() { return now ? [...now.inside] : []; },
    update(dt) {
      if (!now) return; plate += (plateTo - plate) * (1 - Math.exp(-dt / 0.15));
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
    anchor(id, p, n) { const a = now?.info.parts[id]; if (!a) return false; p.fromArray(a.anchor).multiplyScalar(now.k).applyMatrix4(root.matrixWorld); n.fromArray(a.normal).applyQuaternion(root.quaternion); return true; },
    get startView() { return now?.info.startView || null; }, // degrees the viewer moves round and up
    anchorNormal: id => now?.info.parts[id]?.normal || null,
    corners(cb, p) { if (!now) return; const [x, y, z] = now.info.size; for (let i = 0; i < 8; i++) cb(p.set(i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z).multiplyScalar(now.k / 2).applyMatrix4(root.matrixWorld)); },
    pick(r) { if (!now) return null; const h = r.intersectObject(now.scene, true)[0]; return h ? { part: h.object.userData.part || null, point: h.point } : null; },
  };
  return self;
}
