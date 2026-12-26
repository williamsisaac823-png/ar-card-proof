// The look "Real" on the cutting page: the man, the woman or the heart with their own outside, drawn by flesh.js, in the studio light of dressed.js. section-body.js decides when this one draws and when volume.js does;
// nobody else should need it. It answers to the same calls as volume.js, in the same units (the scan's own centimetres), and adds what Real needs:
//
//   await r.load(id, { entry, tone, quality, progress, signal })   the outside: a model from models/. Asked for the one it has already, it answers at once
//   await r.warm(camera)      builds the drawing programs in the background: once while things load, once after set
//   r.set(scan)               one to three seconds of work in one go: say so on the page first. The scan needs its part numbers only
//   r.tone(name)              the skin tone of the settings
//
// The body stands in a studio of its own (stage), apart from whatever the page draws. The picture goes into a buffer first and from there onto the page: so it can be drawn small while things move, has smooth
// edges on a canvas made without them, and lies over a camera picture just as well. The lamps of the studio hang still. "Where the light comes from" turns the camera and the body in it together.
import * as THREE from 'three';
import { createFlesh } from './flesh.js';
import { loadDressed, studio } from './dressed.js';
import { bodyOf, isArea, slicePlane, piecesOf, partOfPiece } from './section-figure.js';
import { labelAt } from './section-regions.js';
import { apart } from './section-legs.js';
import { quickPick } from './pick.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), FIRST = V(-0.45, 0.7, 0.75).normalize(); // where the page's own light stands before anyone moves it: the studio as it is
const SKIN = { light: '#d8a78c', medium: '#b98668', dark: '#7d5642' }; // the thin line of skin at the edge of a cut, one for each skin tone
const isCloth = m => /clothes/.test(m.name + m.parent.name);
// The thighs of a person keep clear of the middle, so that a sideways cut there shows no piece of one (section-legs.js, in the scan's centimetres). Done once, before anything of the model has gone to the graphics chip.
function clearMiddle(d) {
  const p = V(), M = new THREE.Matrix4(), box = new THREE.Box3(), space = m => { m.updateWorldMatrix(true, false); return M.makeScale(100, 100, 100).multiply(m.matrixWorld); }, skin = d.parts.get('pubic'); if (!skin) return;
  let crotch = Infinity; for (const m of skin) { const a = m.geometry.attributes.position; space(m); for (let i = 0; i < a.count; i++) crotch = Math.min(crotch, p.fromBufferAttribute(a, i).applyMatrix4(M).y); }
  const list = []; d.root.traverse(m => {
    if (!m.isMesh || !m.geometry.index) return; const cloth = isCloth(m), { position: a, normal: b } = m.geometry.attributes; if (!cloth && !d.partOf(m) || !b) return;
    space(m); m.geometry.boundingBox || m.geometry.computeBoundingBox(); box.copy(m.geometry.boundingBox).applyMatrix4(M); if (box.min.y > crotch || box.max.y < crotch - 20 || box.min.x > 3 || box.max.x < -3) return; // not near the thighs
    const pos = new Float32Array(a.count * 3), nor = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(M).toArray(pos, i * 3); p.fromBufferAttribute(b, i).toArray(nor, i * 3); } list.push({ m, cloth, pos, was: pos.slice(), nor, index: m.geometry.index.array });
  });
  if (!apart(list, crotch)) return;
  for (const { m, pos, was, nor } of list) { const { position: a, normal: b } = m.geometry.attributes; space(m); M.invert(); for (let i = 0; i < a.count; i++) if (pos[i * 3] !== was[i * 3]) { p.fromArray(pos, i * 3).applyMatrix4(M); a.setXYZ(i, p.x, p.y, p.z); b.setXYZ(i, nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); } a.needsUpdate = b.needsUpdate = true; quickPick(m); }
}
const COPY = `precision highp float; uniform sampler2D uIn; uniform vec4 uView; uniform vec2 uUsed, uFull; out vec4 frag;
void main(){ vec2 p = (gl_FragCoord.xy - uView.xy) / uView.zw * uUsed; vec4 s = textureLod(uIn, clamp(p, vec2(.5), uUsed - .5) / uFull, 0.); if (s.a < .002) discard; frag = s; }`;

export function createReal(renderer, { room = false } = {}) {
  const group = new THREE.Group(), stage = new THREE.Scene(), stand = new THREE.Group(), eye = new THREE.PerspectiveCamera(), flesh = createFlesh(renderer), light = studio(renderer, stage, { room });
  stand.matrixAutoUpdate = false; stand.add(flesh.group); stage.add(stand); eye.matrixAutoUpdate = eye.matrixWorldAutoUpdate = false; group.name = 'real';
  const state = { hide: null, pick: 0, light: FIRST.clone(), brightness: 1, quality: 1 }, turn = new THREE.Matrix4(), size = new THREE.Vector4(); let scan = null, model = null, next = null, tint = 'medium', share = 1, planes = [], colours = null, target = null, dead = false; // model, next: { id, d }, the outside in use and one that is loaded but not yet in use
  const over = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: COPY, uniforms: { uIn: { value: null }, uView: { value: new THREE.Vector4() }, uUsed: { value: new THREE.Vector2() }, uFull: { value: new THREE.Vector2() } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), over), page = new THREE.Scene(), still = new THREE.Camera(); sheet.frustumCulled = false; page.add(sheet);

  // The studio has its own way of turning light into colours. It holds only while this file draws: the page's own settings come back after every picture.
  const settings = () => [renderer.toneMapping, renderer.toneMappingExposure, renderer.outputColorSpace, renderer.shadowMap.enabled], put = s => { [renderer.toneMapping, renderer.toneMappingExposure, renderer.outputColorSpace, renderer.shadowMap.enabled] = s; }; let ours = null;
  const inStudio = work => { const was = settings(), keep = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), auto = renderer.autoClear, col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(); if (light.on) put(ours); else { light.living(true); ours = settings(); } try { return work(); } finally { put(was); renderer.setRenderTarget(keep, face); renderer.autoClear = auto; renderer.setClearColor(col, al); } };
  // One buffer in full size with four samples a dot. Drawn smaller, only its corner is used: another size for every picture would mean new memory for every picture.
  // three.js colours a picture for the eye only on the canvas and in a buffer that it takes for one of a headset. This one says so, so the same programs draw here and the edges are smoothed after the colouring, as on a canvas.
  function buffer(w, h) {
    if (!target) { target = new THREE.WebGLRenderTarget(w, h, { samples: 4, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, colorSpace: THREE.SRGBColorSpace }); target.isXRRenderTarget = true; target.texture.internalFormat = 'RGBA8'; target.scissorTest = true; } else if (target.width !== w || target.height !== h) target.setSize(w, h);
    renderer.properties.get(target).__ignoreDepthValues = true; return target; // nobody asks how far away things were: not copied, not kept
  }
  function follow(camera) { // the camera and the body as the page has them, turned together until the lamps shine from where the student wants them
    group.updateWorldMatrix(true, false); if (camera) { if (camera.parent === null && camera.matrixWorldAutoUpdate !== false) camera.updateMatrixWorld(); eye.projectionMatrix.copy(camera.projectionMatrix); eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse); eye.matrix.multiplyMatrices(turn, camera.matrixWorld); eye.matrixWorld.copy(eye.matrix); eye.matrixWorldInverse.copy(eye.matrix).invert(); }
    stand.matrix.multiplyMatrices(turn, group.matrixWorld); stand.updateMatrixWorld(true);
  }
  // On a cut flesh.js also draws the edge of a thin garment, and looks 0.6 cm (uDeep) round each dot for it. Where a dot of the picture covers more of the body than that (a person some steps away in the room, a cut seen from
  // its side), it takes the whole sheet for cloth and lays a grey veil over what is behind. The garment is thinner than a dot there, so such a sheet is drawn without it.
  let rows = 1; const P = V(), N = V(), away = new THREE.Vector3();
  function coarse(o, camera) { // may a dot of this sheet be too big? asked at its corners
    const at = o.geometry.attributes.position, many = Math.min(16, o.geometry.drawRange.count / 3 + 2), dot = 2 / (rows * camera.projectionMatrix.elements[5] * o.matrixWorld.getMaxScaleOnAxis()); N.copy(o.material.uniforms.uN.value).transformDirection(o.matrixWorld).transformDirection(camera.matrixWorldInverse);
    for (let i = 0; i < many; i++) { P.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).applyMatrix4(camera.matrixWorldInverse); if (P.z >= 0) continue; const lean = Math.max(0.02, Math.abs(away.copy(P).normalize().dot(N))); if (-P.z * dot * Math.sqrt((1 / lean ** 2 + 1) / 2) > o.material.uniforms.uDeep.value * 0.96) return true; } return false;
  }
  function noVeil() { for (const g of flesh.group.children) for (const o of [g, ...g.children]) if (o.isMesh && /^cut-/.test(o.name) && !o.userData.noVeil) { o.userData.noVeil = true; const aim = o.onBeforeRender, worn = o.material.uniforms.uWorn; let is = worn.value; o.onBeforeRender = (r, s, camera, ...x) => { worn.value = is; aim.call(o, r, s, camera, ...x); is = worn.value; if (is && coarse(o, camera)) worn.value = 0; }; } }
  const seen = i => i > 0 && !state.hide?.has(i);
  function paint() { colours = new Uint8Array(1024); for (const l of scan?.labels || []) if (l.i > 0 && l.i < 256) { const c = parseInt(String(l.color || '#808080').slice(1), 16); colours.set([c >> 16 & 255, c >> 8 & 255, c & 255, seen(l.i) ? 255 : 0], l.i * 4); } }
  function pieces() { // the heart: a hidden part also goes from the outside
    if (!model || !scan || scan.person) return; for (const list of model.d.parts.values()) for (const m of list) m.visible = true; for (const l of scan.labels || []) if (state.hide?.has(l.i)) for (const p of piecesOf(l.id)) for (const m of model.d.parts.get(p) || []) m.visible = false;
  }
  const ray = new THREE.Raycaster(), M = new THREE.Matrix4();
  function behind(r) { // what a finger meets where a hidden piece of the outside used to be
    ray.set(r.origin, r.direction); const kept = h => { const p = h.point.clone().applyMatrix4(M.copy(stand.matrixWorld).invert()); return planes.every(c => p.dot(c.n) <= c.d + 1e-4) && p; };
    for (const h of ray.intersectObject(model.d.root, true)) { let on = true; for (let o = h.object; o; o = o.parent) on &&= o.visible; const p = on && kept(h), label = p && partOfPiece(scan, model.d.partOf(h.object)); if (label) return { p, label, value: 0, onCut: false, region: '', mesh: h.object }; } return null;
  }

  // flesh.js answers "Skin" for a finger on the clothes too, and the point it gives lies on the cloth. Nothing is there to be named, so there it is as if the finger had met nothing.
  function onCloth(h, r) {
    const k = stand.matrixWorld.getMaxScaleOnAxis(), on = []; ray.set(h.p.clone().applyMatrix4(stand.matrixWorld).addScaledVector(r.direction, -0.1 * k), r.direction); ray.far = 0.2 * k; model.d.root.traverse(m => { if (m.isMesh && isCloth(m)) ray.intersectObject(m, false, on); }); ray.far = Infinity; return !!on.length;
  }

  const api = {
    group, get scan() { return scan; }, get state() { return state; }, get model() { return model; },
    async load(id, { entry, base = 'models/', tone = tint, quality = state.quality, progress, signal } = {}) {
      tint = tone; if (model?.id === id && !next) { progress?.(1); return; } const d = await loadDressed({ id, base, entry, renderer, tone, quality, ground: false, progress, signal }); // no floor: the body turns freely in the air
      if (dead) { d.dispose(); throw Object.assign(new Error('stopped'), { name: 'AbortError' }); } next?.d.dispose(); next = { id, d }; if (d.atlas) d.root.position.copy(d.atlas); clearMiddle(d); if (tint !== tone) d.tone(tint);
    },
    // Before set only the cut faces are known, after it the skin too. The studio has to be told first that somebody stands in it, or it builds programs for a body without shadows.
    async warm(camera) { follow(camera); let done; inStudio(() => { if (scan) { stage.onBeforeRender(renderer, stage, eye); renderer.getCurrentViewport(size); renderer.setRenderTarget(buffer(size.z, size.w)); } done = flesh.warm(eye, scan ? stage : null); }); await done; },
    set(s) {
      const old = next && model; if (next) { model = next; next = null; } if (model?.id !== bodyOf(s)) throw new Error('Real: this body has no outside yet, load it first'); flesh.state.hide = null; flesh.state.pick = 0; flesh.state.crop = isArea(s); // the head, the chest: the model goes on behind the edge of the scan, so it is cut off there, flat
      scan = s; planes = []; flesh.cuts([]); group.updateWorldMatrix(true, false); inStudio(() => flesh.set(s, model.d.root)); old?.d.dispose(); state.hide = null; state.pick = 0; api.tone(tint); paint(); api.look({}); return api;
    },
    look(o = {}) {
      const fine = state.quality; for (const k in o) if (k in state && o[k] !== undefined) state[k] = k === 'light' ? o.light.clone().normalize() : o[k]; if ('hide' in o) { state.hide = o.hide?.size ? new Set(o.hide) : null; paint(); pieces(); } if (state.quality !== fine) model?.d.quality(state.quality);
      turn.makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(state.light, FIRST)); flesh.look({ hide: state.hide, pick: seen(state.pick) ? state.pick : 0, light: state.light, brightness: state.brightness }); return api;
    },
    tone(name) { tint = name; flesh.look({ skin: SKIN[name] || SKIN.medium }); return model?.d.tone(name); },
    cuts(list) { planes = (list || []).slice(0, 4); flesh.cuts(planes); return api; },
    crop(on) { if (on !== undefined) flesh.look({ crop: !!on }); return flesh.state.crop; }, // an area of a person: alone, as set() shows it, or with the whole person around it. Only the area can be cut
    scale(k) { share = Math.min(1, Math.max(0.1, +k || 1)); return api; },
    render(scene, camera) {
      if (scene?.isCamera && !camera) { camera = scene; scene = null; } if (scene) renderer.render(scene, camera); if (!scan) return; renderer.getCurrentViewport(size); const w = size.z, h = size.w, W = Math.max(1, Math.round(w * share)), H = Math.max(1, Math.round(h * share)); if (!(w > 0 && h > 0)) return; follow(camera);
      inStudio(() => { const t = buffer(w, h); t.viewport.set(0, 0, W, H); t.scissor.copy(t.viewport); renderer.setRenderTarget(t); renderer.autoClear = true; renderer.setClearColor(0, 0); renderer.toneMappingExposure *= state.brightness; rows = H; noVeil(); flesh.render(stage, eye); });
      const u = over.uniforms, auto = renderer.autoClear; u.uIn.value = target.texture; u.uView.value.copy(size); u.uUsed.value.set(W, H); u.uFull.value.set(w, h); renderer.autoClear = false; renderer.render(page, still); renderer.autoClear = auto;
    },
    pick(r) { if (!scan) return null; follow(); const q = r.clone().applyMatrix4(turn), h = flesh.pick(q); if (!h || h.onCut) return h; return scan.person ? onCloth(h, q) ? null : h : seen(h.label) ? h : behind(q); },
    // points on the outside of the model as x y z after each other, for the knife and for filling the screen: a grid laid over the scan can miss a fingertip or the end of a vein
    edge(within = scan, most = 900) { // within: { origin, size }, a box of the same body, such as an area that is not here yet
      const out = []; if (!scan) return out; group.updateWorldMatrix(true, false); follow(); M.copy(stand.matrixWorld).invert(); const all = []; let n = 0; model.d.root.traverse(o => { if (o.isMesh && o.visible) { all.push(o); n += o.geometry.attributes.position.count; } }); const step = Math.max(1, Math.ceil(n / most)), lo = within.origin, p = V(); let k = 0;
      for (const o of all) { o.updateWorldMatrix(true, false); const a = o.geometry.attributes.position; for (; k < a.count; k += step) { p.fromBufferAttribute(a, k).applyMatrix4(o.matrixWorld).applyMatrix4(M); if (p.toArray().every((v, i) => v > lo[i] && v < lo[i] + within.size[i])) out.push(p.x, p.y, p.z); } k -= a.count; } return out;
    },
    sample(p) { return { value: 0, label: scan ? labelAt(scan, p.x, p.y, p.z) : 0, ct: null, mr: null }; },
    slice(n, d, up, w, h, out) { return scan && slicePlane(scan, colours, n, d, up, w, h, out, V); },
    dispose() { if (dead) return; dead = true; scan = null; flesh.dispose(); for (const m of [model, next]) m?.d.dispose(); model = next = null; light.dispose(); target?.dispose(); target = null; over.dispose(); sheet.geometry.dispose(); group.removeFromParent(); },
  };
  return api;
}
