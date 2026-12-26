// The man, the woman and the heart as a card. dressed.js loads, dresses and frees them; this file says what a card page wants to know of one: what can be seen and named, how big each part is, what glows.
// specimen.js uses it, so the pages talk to one thing (specimen) whatever is on show. No page, no light and no camera in here.
//
//   const f = figure(d, card);   d: from loadDressed, not yet put anywhere. It is scaled so that its longest side is 1, as every card is.
//   f.person  f.metres (its longest side in metres)  f.parts (id -> { meshes, size, boxes })  f.surfaces (what the page may count as "the model": skin, clothes, hair, no shadow)
//   f.open(on, atOnce)   the heart: its front wall comes off (0.7 s, worked out in update), or goes back on. Names, notes and questions follow at once, so f.opened says what the student chose, not how far the wall is.  f.moving: it is on its way
//   f.at(id)             where the label of a part points, and from where it is seen best: { anchor, normal, view }, as in the list of models. With the heart open a label that pointed at the front wall points at what is left of its part
//   f.shows(id)          can this part be seen now, so has it a name, a turn with "Next part" and a question? (a part inside the heart only while it is open; what is all front wall, or a spot on it, only while it is closed)
//   f.extent(id, at)     the box round it. A part there are two of is boxed on one side only: the side of the spot that was touched, or of its label spot
//   f.faint(id)          its glow alone does not show it well, so the page puts its marker on it: what lies mostly under clothes or hair, and all of the heart, where red lies on red and many parts are as thin as a thread
//   f.hit(raycaster)     as d.hit; what cannot be named now has part: null (the front wall while it comes off, a look into the closed heart through a vessel). And hair or cloth with no skin behind it (the ends of long hair) belongs to the nearest part, so a tap on the person always finds something
//   f.view(id)           from where a part is seen best: { yaw, pitch } in degrees, how far you walk round and up (as startView)
//   f.update(dt, id)     the chosen part glows, the rest steps back a little.  f.ground(on): the shadow under the feet
import * as THREE from 'three';
import { isPerson } from './dressed.js';
import { under, colours } from './worn.js';

// the names the lists of parts use for a side to look from: turn, height
const VIEW = { front: [0, 0], left34: [35, 8], right34: [-35, 8], left: [82, 0], right: [-82, 0], back: [180, 0], back34: [145, 8], leftback34: [145, 5], rightback34: [-145, 5], high: [0, 42], low: [0, -55], top: [0, 85], openleft: [50, 30], openright: [-45, 30] };
const GLOW = '#ff5a3c', DIM = '#000000', V = () => new THREE.Vector3(), OPENING = 0.7; // seconds
// What the colour of the cloth and of the hair is multiplied with over the chosen part. (Hair is dark, so it takes more.)
const WORN = { cloth: [2.1, 0.42, 0.28], hair: [6, 1.5, 0.9] };
// from where a region that is mostly under cloth or hair may be looked at, and how much each side is liked
const ROUND = { front: 1, back: 1, left34: 0.95, right34: 0.95, back34: 0.9, rightback34: 0.9, left: 0.9, right: 0.9 };
// which side shows a part of the open heart best: how much each side is liked. The first is the open view itself
const SIDES = { open: 1, high: 0.8, openleft: 0.75, openright: 0.75, front: 0.7, left34: 0.7, right34: 0.7, left: 0.45, right: 0.45, back: 0.45, low: 0.4 }, RAD = Math.PI / 180;

// The cloth and the hair of a person, each with the region under every point of it (worn.js) and a colour of its own for every point: 1 until a region is marked. (The soft ends of the hair are a second mesh on the same shape.)
function wear(d, card, k) {
  const all = card.parts.flatMap((p, i) => (d.parts.get(p.id) || []).map(m => [m, i])), world = m => { const at = m.geometry.attributes.position, e = m.matrixWorld.elements, out = new Float32Array(3 * at.count); for (let i = 0; i < at.count; i++) { const x = at.getX(i), y = at.getY(i), z = at.getZ(i); for (let c = 0; c < 3; c++) out[3 * i + c] = e[c] * x + e[4 + c] * y + e[8 + c] * z + e[12 + c]; } return out; };
  let n = 0, j = 0; for (const [m] of all) n += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; const seeds = { at: new Float32Array(3 * n), part: new Uint16Array(n), area: new Float32Array(n) };
  for (const [m, part] of all) { const P = world(m), ix = m.geometry.index?.array, end = ix ? ix.length : P.length / 3;
    for (let i = 0; i + 2 < end; i += 3, j++) { const a = 3 * (ix ? ix[i] : i), b = 3 * (ix ? ix[i + 1] : i + 1), c = 3 * (ix ? ix[i + 2] : i + 2), ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2]; seeds.part[j] = part; seeds.area[j] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); for (let q = 0; q < 3; q++) seeds.at[3 * j + q] = (P[a + q] + P[b + q] + P[c + q]) / 3; } }
  const out = []; d.root.traverse(o => { const tint = o.isMesh && !o.userData.extra && !d.partOf(o) && WORN[o.material.name]; if (!tint) return; const at = world(o), colour = new THREE.BufferAttribute(new Float32Array(at.length).fill(1), 3).setUsage(THREE.DynamicDrawUsage); o.geometry.setAttribute('color', colour); for (const m of [o, ...o.children.filter(c => c.isMesh)]) { m.material.vertexColors = true; m.material.needsUpdate = true; }
    out.push({ tint, colour, marks: new Map(), over: under(at, seeds, { cell: 0.01 * k, soft: 0.008 * k, far: 0.06 * k }) }); });
  return { cloth: out, skin: seeds.at };
}

export function figure(d, card) {
  const info = d.entry, metres = Math.max(d.size.x, d.size.y, d.size.z), k = 1 / metres, person = isPerson(card.id), of = new Map(card.parts.map(p => [p.id, p])), parts = new Map(), spots = new Map(), covered = new Set(), veil = new Map(), now = new Map();
  d.root.scale.setScalar(k); d.root.updateMatrixWorld(true);
  const a = V(), b = V(), c = V(), e = V();
  for (const p of card.parts) { // its box, for "show me this part", and its area, which says who is named first
    const meshes = d.parts.get(p.id) || [], boxes = [new THREE.Box3(), new THREE.Box3()], some = []; let area = 0; // the body's right, its left
    for (const m of meshes) {
      m.userData.part = p.id; const at = m.geometry.attributes.position, ix = m.geometry.index?.array, n = ix ? ix.length : at.count, step = 3 * Math.max(1, Math.floor(n / 9000)); // (every few triangles will do)
      for (let i = 0; i + 2 < n; i += step) {
        a.fromBufferAttribute(at, ix ? ix[i] : i).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(at, ix ? ix[i + 1] : i + 1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(at, ix ? ix[i + 2] : i + 2).applyMatrix4(m.matrixWorld);
        if (some.length < 8000) some.push((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3); const box = boxes[p.sided && a.x > 0 ? 1 : 0]; box.expandByPoint(a); box.expandByPoint(b); box.expandByPoint(c); area += e.crossVectors(b.sub(a), c.sub(a)).length() * step / 6;
      }
    }
    spots.set(p.id, some); parts.set(p.id, { meshes, size: Math.sqrt(area / (p.sided ? 2 : 1)), boxes: boxes.filter(x => !x.isEmpty()).map(x => ({ centre: x.getCenter(V()), half: x.getSize(V()).multiplyScalar(0.5).toArray() })) });
  }
  if (person) { // what is under cloth or hair? A dozen spots of each part, looked at from outside
    const rc = new THREE.Raycaster(), cover = []; d.root.traverse(o => { if (o.isMesh && !o.userData.extra && !d.partOf(o)) cover.push(o); }); rc.near = 0; rc.far = 0.025;
    for (const p of card.parts) { const at = info.parts[p.id], some = spots.get(p.id); if (!at || !some.length) continue; let hid = 0, n = 0; b.fromArray(at.normal).normalize();
      for (let i = 0; i < 12; i++, n++) { const j = 3 * Math.floor(some.length / 3 * (i + 0.5) / 12); a.fromArray(some, j); c.set(a.x, 0, a.z).addScaledVector(b, 0.05).normalize(); rc.set(e.copy(a).addScaledVector(c, 0.02), c.negate()); if (rc.intersectObjects(cover, false)[0]) hid++; } // (out from the middle line of the body: near enough for cloth, which lies close)
      veil.set(p.id, hid / n); if (hid > n * 0.6) covered.add(p.id); }
  }
  // spots spread over some meshes: where, and which way they face (only before the card is put anywhere)
  const pieces = (meshes, most) => { const out = []; for (const m of meshes) { const at = m.geometry.attributes.position, ix = m.geometry.index?.array, n = ix ? ix.length : at.count, step = 3 * Math.max(1, Math.floor(n * meshes.length / 3 / most)); for (let i = 0; i + 2 < n; i += step) { a.fromBufferAttribute(at, ix ? ix[i] : i).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(at, ix ? ix[i + 1] : i + 1).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(at, ix ? ix[i + 2] : i + 2).applyMatrix4(m.matrixWorld); const n = V().crossVectors(e.copy(b).sub(a), c.clone().sub(a)), size = n.length() / 2; out.push({ p: a.clone().add(b).add(c).divideScalar(3), n: n.normalize(), size }); } } return out; };
  // The open heart. A label that touches the front wall would point into the air once the wall is off: it moves to the middle of the biggest piece of its part that can be seen then. A spot (landmark) on the wall goes with it.
  const sideOf = name => name === 'open' && info.openView ? info.openView : VIEW[name] ? { yaw: VIEW[name][0], pitch: VIEW[name][1] } : null, toward = ({ yaw, pitch }) => V().set(Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), Math.cos(yaw * RAD) * Math.cos(pitch * RAD));
  const ray = new THREE.Raycaster(), clear = (x, to, among) => { if (x.n.dot(to) < 0.2) return false; ray.set(e.copy(x.p).addScaledVector(to, 2), c.copy(to).negate()); const h = ray.intersectObjects(among, false)[0]; return !!h && h.distance > 2 - 0.004; }; // is that spot seen from there, with nothing in front of it?
  const moved = new Map(), gone = new Set(), openBox = new Map(), rest = id => d.meshes(id, { open: true });
  if (d.canOpen) {
    const left = card.parts.flatMap(p => rest(p.id)), from = Object.entries(SIDES).map(([name, liked]) => ({ name, liked, to: toward(sideOf(name)) }));
    const far = (list, q) => list.reduce((s, x) => Math.min(s, x.p.distanceToSquared(q)), Infinity);
    for (const p of card.parts) {
      const at = info.parts[p.id], on = p.landmark?.on || p.id, all = d.meshes(on, { open: false }), still = rest(on), wall = all.filter(m => !still.includes(m)); if (!at || !wall.length || !still.length) continue;
      if (!p.landmark) { const box = new THREE.Box3(); for (const m of still) box.union(new THREE.Box3().setFromObject(m)); openBox.set(p.id, [{ centre: box.getCenter(V()), half: box.getSize(V()).multiplyScalar(0.5).toArray() }]); }
      const spot = V().fromArray(at.anchor).multiplyScalar(k); if (far(pieces(wall, 3000), spot) >= far(pieces(still, 3000), spot)) continue; if (p.landmark) { gone.add(p.id); continue; }
      let best = null; const list = pieces(still, 160);
      for (const s of from) { const seen = list.filter(x => clear(x, s.to, left)), score = seen.length * s.liked; if (score > (best?.score || 0)) best = { score, seen, side: s.name, to: s.to }; }
      if (!best) continue; let top = -1, mid = null; for (const x of best.seen) { let n = 0; for (const y of best.seen) n += Math.exp(-x.p.distanceToSquared(y.p) / 0.03); n *= 0.3 + x.n.dot(best.to); if (n > top) { top = n; mid = x; } } // (the one with the most others round it, facing you)
      moved.set(p.id, { anchor: mid.p.clone().divideScalar(k).toArray(), normal: mid.n.toArray(), view: best.side });
    }
  }
  // A region that lies under cloth or hair. The cloth takes its colour, so the field is the whole region, but the model has its label spot on the strip of bare skin beside the cloth: it goes to the middle of the field, and you look at it from where most of the field is seen.
  const { cloth: worn, skin } = person ? wear(d, card, k) : { cloth: [] }, sides = new Map(), number = new Map(card.parts.map((p, i) => [p.id, i]));
  for (const p of card.parts) {
    const at = info.parts[p.id]; if (!at || !(veil.get(p.id) >= 0.3)) continue; const list = pieces(parts.get(p.id).meshes, 300), every = parts.get(p.id).meshes.reduce((s, m) => s + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0) / list.length, spot = V().fromArray(at.anchor).multiplyScalar(k), side = x => x.p.x * spot.x < 0 ? 1 : 0; // (side: the one of its label spot, or the other)
    // Does something else hang in front of a spot, seen from there (an arm before the hip)? On a net of 12 mm across the view: how near to the eye the skin comes in each hole.
    const free = (name, to) => { const net = 0.012 * k, h = V().set(to.z, 0, -to.x).normalize(), u = V().crossVectors(to, h), hole = (x, y, z) => ((Math.floor((u.x * x + u.y * y + u.z * z) / net) & 255) << 8) + (Math.floor((h.x * x + h.z * z) / net) & 255); let near = sides.get(name); if (!near) { sides.set(name, near = new Float32Array(65536).fill(-Infinity)); for (let i = 0; i < skin.length; i += 3) { const x = skin[i], y = skin[i + 1], z = skin[i + 2], at = hole(x, y, z), d = to.x * x + to.y * y + to.z * z; if (d > near[at]) near[at] = d; } } return x => near[hole(x.p.x, x.p.y, x.p.z)] - x.p.dot(to) < 0.03 * k; };
    // How much of it is seen from a side of the person, as the eye has it: what faces you counts most, what is seen edge on hardly at all.
    const seen = name => { const to = toward(sideOf(name)), by = [0, 0], open = free(name, to); for (const x of list) if (open(x)) by[side(x)] += x.size * Math.max(0, x.n.dot(to) - 0.15); return { name, to, open, by, n: ROUND[name] * (by[0] + by[1]) }; };
    let from = Object.keys(ROUND).map(seen).reduce((a, b) => b.n > a.n * 1.05 ? b : a); if (ROUND[at.view] && from.name !== at.view) { const was = seen(at.view); if (was.n > 0.8 * from.n) from = was; } const { to, open } = from, other = p.sided && from.by[1] > 1.3 * from.by[0] ? 1 : 0;
    const field = list.filter(x => x.n.dot(to) > 0.2 && open(x) && !(p.sided && side(x) !== other)), flat = q => { const d = q.dot(to); return [q.x - to.x * d, q.y - to.y * d, q.z - to.z * d]; }, at2 = field.map(x => flat(x.p)), wide = 0.12 * every * field.reduce((s, x) => s + x.size * x.n.dot(to), 0), round = q => { let s = 0; for (let i = 0; i < field.length; i++) s += field[i].size * field[i].n.dot(to) * Math.exp(-((at2[i][0] - q[0]) ** 2 + (at2[i][1] - q[1]) ** 2 + (at2[i][2] - q[2]) ** 2) / wide); return s; };
    let top = 0, mid = null; for (let i = 0; i < field.length; i++) { const n = round(at2[i]); if (n > top) { top = n; mid = field[i]; } } if (mid && (from.name !== at.view || other || round(flat(spot)) < 0.9 * top)) moved.set(p.id, { anchor: mid.p.clone().divideScalar(k).toArray(), normal: mid.n.toArray(), view: from.name });
  }
  let want = 0, now01 = 0; const spotOf = id => (want || person) && moved.get(id) || info.parts[id]; // want: as the student wants it.  now01: how far the wall is
  const surfaces = []; d.root.traverse(o => { if (o.isMesh && !o.userData.extra) surfaces.push(o); });
  const cover = person ? surfaces.filter(o => !d.partOf(o)) : [], ends = person ? card.parts.filter(p => info.parts[p.id]?.anchor).map(p => [p.id, V().fromArray(info.parts[p.id].anchor), !!p.sided]) : [];
  let floor = null; d.root.traverse(o => { if (o.name === '_context_ground') floor = o; });
  const dim = person ? 0.18 : 0.62; // skin keeps most of its light, so a person stays a person; red on red needs more

  return {
    d, k, metres, person, parts, surfaces, info, faint: id => !person || covered.has(id),
    get opened() { return !!want; }, get moving() { return now01 !== want; }, at: spotOf,
    left: () => want ? surfaces.filter(o => !d.partOf(o) || rest(d.partOf(o)).includes(o)) : surfaces, // what is there of the model as the student wants it
    open(on, atOnce) { if (!d.canOpen) return; want = on ? 1 : 0; if (atOnce) d.open(now01 = want); },
    shows(id) { const p = of.get(id); if (!p || !info.parts[id] || (p.inside && !want) || (want && gone.has(id))) return false; return d.meshes(p.landmark ? p.landmark.on : id, { open: !!want }).length > 0; },
    extent(id, at) {
      const x = spotOf(id)?.anchor, boxes = want && openBox.get(id) || parts.get(id)?.boxes || []; if (!x) return null; if (!boxes.length) return { centre: V().fromArray(x).multiplyScalar(k), radius: 0.14 };
      const spot = at || a.fromArray(x).multiplyScalar(k); return boxes.length > 1 && Math.abs(boxes[1].centre.x - spot.x) < Math.abs(boxes[0].centre.x - spot.x) ? boxes[1] : boxes[0];
    },
    hit(rc) {
      const h = d.hit(rc); if (h && !person && !this.shows(h.part)) h.part = null; if (h || !person) return h; const first = rc.intersectObjects(cover, false)[0]; if (!first) return null;
      const at = d.root.worldToLocal(first.point.clone()); let best = null, near = Infinity; // (a part there are two of has its label spot on one side: the other side counts as well)
      for (const [id, spot, sided] of ends) { const far = Math.hypot(sided ? Math.abs(at.x) - Math.abs(spot.x) : at.x - spot.x, at.y - spot.y, at.z - spot.z); if (far < near) { near = far; best = id; } }
      return best ? { part: best, point: first.point, mesh: first.object } : null;
    },
    view(id) { return sideOf(spotOf(id)?.view); },
    ground(on) { if (floor) floor.visible = !!on; },
    update(dt, picked) {
      if (now01 !== want) d.open(now01 = want ? Math.min(1, now01 + dt / OPENING) : Math.max(0, now01 - dt / OPENING));
      const f = 1 - Math.exp(-dt / 0.09);
      for (const id of parts.keys()) { const to = !picked ? 0 : id === picked ? 1 : -dim, was = now.get(id) || 0; if (was === to) continue; let v = was + (to - was) * f; if (Math.abs(v - to) < 0.01) v = to; now.set(id, v); d.mark(id, v > 0 ? GLOW : DIM, Math.abs(v));
        const q = number.get(id); for (const w of worn) { if (v > 0) w.marks.set(q, { tint: w.tint, k: v }); else if (!w.marks.delete(q)) continue; const on = w.over.of(q); if (on.length) { colours(w.over, w.marks, w.colour.array, on); w.colour.needsUpdate = true; } } } // (the cloth over it goes red with it; it is never dimmed)
    },
    dispose() { now.clear(); parts.clear(); sides.clear(); worn.length = 0; surfaces.length = 0; d.dispose(); },
  };
}
