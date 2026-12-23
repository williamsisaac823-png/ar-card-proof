// The 3D model of one card. `root` carries where it is, how it is turned and how big it is (scale 1 = longest side is 1 unit).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const NATURAL = { Skeletal: '#e9dfc8', Muscular: '#b4483f', Nervous: '#e2a9a0' };
// Colour plate: a colour per part, so neighbours can be told apart and matched to their name tag.
export const PLATE = ['#e8b04b', '#5fa8d3', '#c86f8d', '#7fb069', '#b48ee0', '#e07a4f', '#4fb3a5', '#d9c25a', '#7d8fe0', '#d88fb5', '#8fbf9f', '#c99867', '#6cc3e0', '#b5b06a'];
const PICKED = new THREE.Color('#ff5a3c');

function glass(m, on, f) {
  if (!on && !m.transparent) return; const to = on ? 0.16 : 1; m.opacity += (to - m.opacity) * f; const solid = !on && m.opacity > 0.97;
  if (solid) m.opacity = 1; if (m.transparent === solid) { m.transparent = !solid; m.needsUpdate = true; } m.depthWrite = solid;
}

export function createSpecimen(base = './models/') {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); root.visible = false;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false })); pin.renderOrder = 5; pin.visible = false; body.add(pin);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.023, 16, 12), new THREE.MeshBasicMaterial({ color: '#ff5a3c', depthTest: false, transparent: true, opacity: 0.55 })); halo.renderOrder = 4; pin.add(halo);
  let index = null, gen = 0, now = null; // now = { card, info, parts: Map(id -> {meshes, plate, natural}), k }
  let picked = null, plate = 0, plateTo = 0;

  const self = {
    root,
    get card() { return now?.card || null; },
    async load(card) {
      const mine = ++gen;
      index ||= await fetch(base + 'index.json').then(r => { if (!r.ok) throw new Error('models list: ' + r.status); return r.json(); });
      if (!cache.has(card.id)) cache.set(card.id, loader.loadAsync(`${base}${card.id}.glb`).catch(e => { cache.delete(card.id); throw e; }));
      const g = (await cache.get(card.id)).scene;
      if (mine !== gen) return false; // another card was picked while this one was loading
      if (now) body.remove(now.scene);
      const info = index[card.id], k = 1 / Math.max(...info.size), natural = new THREE.Color(NATURAL[card.system] || NATURAL.Skeletal);
      g.scale.setScalar(k);
      const parts = new Map();
      card.parts.forEach((p, i) => { const node = g.getObjectByName(p.id), meshes = []; node?.traverse(o => { if (o.isMesh) meshes.push(o); }); parts.set(p.id, { meshes, plate: new THREE.Color(PLATE[i % PLATE.length]), natural: natural.clone().offsetHSL(0, 0, ((i * 7) % 5 - 2) * 0.012) }); });
      const ctx = g.getObjectByName('_context'), bone = new THREE.Color(NATURAL.Skeletal).multiplyScalar(0.8);
      const paint = (m, c) => { const o = m.userData.study ||= new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 }); o.color.copy(c); o.opacity = 1; o.depthWrite = true; if (o.transparent) { o.transparent = false; o.needsUpdate = true; } m.material = o; };
      for (const [id, p] of parts) p.meshes.forEach(m => { paint(m, p.natural); m.userData.part = id; });
      ctx?.traverse(o => { if (o.isMesh) paint(o, bone); });
      g.updateMatrixWorld(true); const inside = new Set(); // parts another part covers: picking one turns the rest to glass
      { const rc = new THREE.Raycaster(), P = new THREE.Vector3(), N = new THREE.Vector3(), R = Math.max(...info.size) * k * 2;
        for (const p of card.parts) { const a = info.parts[p.id]; if (a?.hidden) { inside.add(p.id); continue; } if (!a || p.landmark || !parts.get(p.id).meshes.length) continue; P.fromArray(a.anchor).applyMatrix4(g.matrixWorld); N.fromArray(a.normal).normalize(); rc.set(P.clone().addScaledVector(N, R), N.negate()); const h = rc.intersectObject(g, true)[0]; if (h && h.object.userData.part !== p.id && h.distance < R - 0.02) inside.add(p.id); } }
      body.add(g); now = { card, info, parts, scene: g, k, ctx, bone, inside }; picked = null; pin.visible = false; root.visible = true;
      return true;
    },
    height: () => now ? now.info.size[1] * now.k : 1,
    width: () => now ? now.info.size[0] * now.k : 1,
    select(id) { picked = id; pin.visible = false; const a = id && now?.info.parts[id]; if (a) { pin.position.fromArray(a.anchor).multiplyScalar(now.k); pin.visible = true; } },
    colours(on) { plateTo = on ? 1 : 0; },
    get inside() { return now ? [...now.inside] : []; },
    update(dt) {
      if (!now) return; plate += (plateTo - plate) * (1 - Math.exp(-dt / 0.15));
      const glassy = !!picked && now.inside.has(picked), f = 1 - Math.exp(-dt / 0.09), t = self._t ||= new THREE.Color();
      for (const [id, p] of now.parts) { t.copy(p.natural).lerp(p.plate, plate * 0.8); if (picked) id === picked ? t.copy(PICKED) : t.multiplyScalar(0.62); p.meshes.forEach(m => { m.material.color.lerp(t, f); glass(m.material, glassy && id !== picked, f); }); }
      now.ctx?.traverse(o => { if (o.isMesh) o.material.color.lerp(t.copy(now.bone).multiplyScalar(picked ? 0.62 : 1), f), glass(o.material, glassy, f); });
    },
    // where a label line should touch, and which way that spot faces, in the world
    anchor(id, p, n) { const a = now?.info.parts[id]; if (!a) return false; p.fromArray(a.anchor).multiplyScalar(now.k).applyMatrix4(root.matrixWorld); n.fromArray(a.normal).applyQuaternion(root.quaternion); return true; },
    get startView() { return now?.info.startView || null; }, // degrees the viewer moves round and up
    anchorNormal: id => now?.info.parts[id]?.normal || null,
    corners(cb, p) { if (!now) return; const [x, y, z] = now.info.size; for (let i = 0; i < 8; i++) cb(p.set(i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z).multiplyScalar(now.k / 2).applyMatrix4(root.matrixWorld)); },
    pick(ray) { if (!now) return null; const h = ray.intersectObject(now.scene, true)[0]; return h ? { part: h.object.userData.part || null, point: h.point } : null; },
  };
  return self;
}
