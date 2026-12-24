// Draws the X-ray: the camera picture, the darkened body, the glowing layers of the head and the body, and the hand bones. Knows nothing about buttons or trackers.
import * as THREE from 'three';
import { GRID, SLIDE } from './fit.js';
import { HAND } from './handbones.js';
import { LIMBS, axes, thicken } from './bodyfit.js';

export const REGIONS = ['head', 'chest', 'belly', 'hips', 'arms', 'hands', 'legs', 'feet'];
export const LAYERS = { bones: ['Bones', '#b9deff'], muscles: ['Muscles', '#ff3b30'], organs: ['Organs', '#ff9d5c'], arteries: ['Arteries', '#ff1f1f'], veins: ['Veins', '#2f66ff'], nerves: ['Nerves', '#ffc62e'], brain: ['Brain', '#ff5c80'], eyes: ['Eyes', '#6fe3ff'], hands: ['Hands', '#e9f4ff'] };
// rim: how tightly the glow hugs the edges. edge and body: how bright the edges and the flat parts are.
const LOOK = { bones: { rim: 2.9, edge: 0.62, body: 0.018 }, muscles: { rim: 1.9, edge: 0.4, body: 0.07 }, arteries: { rim: 0.9, edge: 0.4, body: 0.34 }, veins: { rim: 0.9, edge: 0.5, body: 0.4 }, nerves: { rim: 0.9, edge: 0.4, body: 0.24 }, brain: { rim: 1.5, edge: 0.34, body: 0.10, side: THREE.FrontSide }, eyes: { rim: 1.8, edge: 0.6, body: 0.08 }, organs: { rim: 1.6, edge: 0.5, body: 0.12, side: THREE.FrontSide }, hands: { rim: 1.7, edge: 0.95, body: 0.10 } };
// With many layers on, each one gives up some of its light so the picture does not go white; the brain and the skull, which cover the most, give up the most.
const CROWD = { bones: 0.42, organs: 0.5, muscles: 0.62, arteries: 0.35, veins: 0.25, nerves: 0.55, brain: 0.62, eyes: 0.3 };
const PLACE = `
uniform highp sampler3D uWarp; uniform vec3 uLo, uSize, uHinge, uSlide, uGridLo, uGridSize; uniform float uJaw;
attribute vec3 pos; attribute vec3 nor; attribute vec2 meta;
vec3 rest(){ return uLo + pos * uSize; }
vec3 bend(vec3 p){ return texture(uWarp, (clamp((p - uGridLo) / uGridSize, 0., 1.) * (vec3(${GRID.n.join('.,')}.) - 1.) + .5) / vec3(${GRID.n.join('.,')}.)).xyz; }
vec3 jaw(vec3 p, float a){ float s = sin(a), c = cos(a); vec2 q = p.yz - uHinge.yz; return vec3(p.x, uHinge.y + q.x*c - q.y*s, uHinge.z + q.x*s + q.y*c) + uSlide * a; }
vec3 turn(vec3 n, float a){ float s = sin(a), c = cos(a); return vec3(n.x, n.y*c - n.z*s, n.y*s + n.z*c); }`;
const SHOWN = `
uniform float uHeadOn; uniform int uArea; uniform float uCut, uSoft, uFloor; uniform vec3 uLens; uniform float uSide;
uniform float uBelow, uBodyOn;
// The outline changes hands at one height on the neck, so the two never lie on top of each other.
bool mine(vec3 p){ float m = uFloor - 1.6; return uBelow > .5 ? (uHeadOn < .5 || p.y < m) : (uBodyOn < .5 || p.y >= m); }
float cutTo(vec3 p){ float a = 1.;
  if (uArea == 1) a *= smoothstep(-uSoft, uSoft, p.x - uCut); else if (uArea == 2) a *= smoothstep(-uSoft, uSoft, uCut - p.x);
  else if (uArea == 3) a *= smoothstep(-uSoft, uSoft, p.y - uCut); else if (uArea == 4) a *= smoothstep(-uSoft, uSoft, uCut - p.y);
  else if (uArea == 5) a *= 1. - smoothstep(uLens.z * .93, uLens.z, distance(gl_FragCoord.xy, uLens.xy)); return a; }
float shown(vec3 p){ float a = smoothstep(uFloor - 3.2, uFloor, p.y); if (uBelow > .5) a = 1. - a * uHeadOn; return a * cutTo(p); }
float skinShown(vec3 p){ return (uBelow > .5 || uBodyOn > .5 ? 1. : smoothstep(uFloor - 3.2, uFloor, p.y)) * cutTo(p); }`;
const screenBlend = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor }; // light added to light, never past white

export async function createDrawing(canvas, base = 'xray/') {
  const [info, bin] = await Promise.all([fetch(base + 'head.json').then(r => { if (!r.ok) throw new Error('head.json'); return r.json(); }), fetch(base + 'head.bin').then(r => { if (!r.ok) throw new Error('head.bin'); return r.arrayBuffer(); })]);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); let sharp = Math.min(devicePixelRatio, 1.6), cap = sharp; gl.setPixelRatio(sharp); // 1.6 on a phone is about as fine as the camera picture itself gl.autoClear = false; gl.outputColorSpace = THREE.LinearSRGBColorSpace;
  const scene = new THREE.Scene(), head = new THREE.Group(), cam = new THREE.PerspectiveCamera(50, 1, 1, 400), v3 = a => new THREE.Vector3(...a); head.matrixAutoUpdate = false; scene.add(head);

  const half = new Uint16Array(GRID.n[0] * GRID.n[1] * GRID.n[2] * 4), warpNow = new Float32Array(half.length / 4 * 3), grid = new THREE.Data3DTexture(half, ...GRID.n); Object.assign(grid, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, unpackAlignment: 1 }); grid.needsUpdate = true;
  const shared = { uWarp: { value: grid }, uHinge: { value: v3(info.hinge) }, uSlide: { value: v3(SLIDE) }, uGridLo: { value: v3(GRID.lo) }, uGridSize: { value: v3(GRID.hi.map((h, i) => h - GRID.lo[i])) }, uJaw: { value: 0 }, uArea: { value: 0 }, uCut: { value: 0 }, uSoft: { value: 0.35 }, uFloor: { value: -11.2 }, uLens: { value: new THREE.Vector3() }, uSide: { value: 1 }, uGlow: { value: 1 }, uDark: { value: 0.6 }, uSolid: { value: 0 }, uHeadOn: { value: 1 }, uBodyOn: { value: 0 }, uRegions: { value: 255 }, uPicking: { value: 0 }, uPick: { value: null } };
  const picks = new Uint8Array(256 * 16), pickTex = new THREE.DataTexture(picks, 256, 16, THREE.RedFormat, THREE.UnsignedByteType); Object.assign(pickTex, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, unpackAlignment: 1 }); pickTex.needsUpdate = true; shared.uPick.value = pickTex; const rows = {}; // which single parts are picked: one row for each layer, head and body apart

  // ---------- the camera picture
  const film = new THREE.Texture(); Object.assign(film, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: film }, s: { value: new THREE.Vector2(1, 1) } }, vertexShader: 'varying vec2 u; uniform vec2 s; void main(){ u = .5 + position.xy * .5 * s; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t, u).rgb, 1.); }' })); back.frustumCulled = false; back.renderOrder = -10; back.visible = false; scene.add(back);

  // ---------- the head
  const geometry = l => { const g = new THREE.BufferGeometry(), ib = b => new THREE.InterleavedBuffer(b, 0); const u16 = new Uint16Array(bin, l.v, l.verts * 6), i8 = new Int8Array(bin, l.v, l.verts * 12), u8 = new Uint8Array(bin, l.v, l.verts * 12); const a = ib(u16), b = ib(i8), c = ib(u8); a.stride = 6; b.stride = 12; c.stride = 12; a.count = b.count = c.count = l.verts;
    g.setAttribute('pos', new THREE.InterleavedBufferAttribute(a, 3, 0, true)); g.setAttribute('nor', new THREE.InterleavedBufferAttribute(b, 3, 6, true)); g.setAttribute('meta', new THREE.InterleavedBufferAttribute(c, 2, 9, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, l.i, l.tris * 3), 1)); return g; };
  const layers = {}, glow = (id, extra = {}, vertex, more = '') => { const k = LOOK[id]; return new THREE.ShaderMaterial({ side: k.side ?? THREE.DoubleSide, transparent: true, depthWrite: false, depthTest: false, ...screenBlend, uniforms: { ...shared, uBelow: { value: 0 }, uRow: { value: 15 }, uLo: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3(1, 1, 1) }, uColor: { value: new THREE.Color().setStyle(LAYERS[id][1], THREE.LinearSRGBColorSpace) }, uRim: { value: k.rim }, uEdge: { value: k.edge }, uBody: { value: k.body }, uOn: { value: 1 }, uSel: { value: -1 }, uShare: { value: 1 }, ...extra },
    vertexShader: vertex || `${PLACE} uniform int uRegions, uRow; uniform float uPicking; uniform sampler2D uPick; varying vec3 vN, vV, vP; varying float vPart, vOn; void main(){ vOn = uPicking > .5 ? texelFetch(uPick, ivec2(int(meta.x * 255. + .5), uRow), 0).r : float(uRegions & 1); vec3 p = rest(); float a = uJaw * meta.y; vPart = floor(meta.x * 255. + .5); vec3 q = jaw(p, a) + bend(p); vec4 c = modelViewMatrix * vec4(q, 1.); vP = p; vV = -c.xyz; vN = normalMatrix * turn(nor, a); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `precision highp float; varying vec3 vN, vV, vP; varying float vPart, vOn; uniform vec3 uColor; uniform float uRim, uEdge, uBody, uOn, uSel, uGlow, uShare, uSolid; ${SHOWN}
      void main(){ float a = ${more || 'shown(vP)'} * uOn * vOn; if (a < .004) discard; vec3 n = normalize(vN), v = normalize(vV); float f = abs(dot(n, v)); vec3 col = uColor; float pick = 1.;
        if (uSel >= 0.) { if (abs(vPart - uSel) < .5) { col = vec3(1., .42, .28); pick = 2.1; } else pick = .4; }
        if (uSolid > .5) { float lit = .32 + .5 * f + .3 * max(0., dot(n * sign(dot(n, v)), normalize(vec3(-.4, .8, .6)))); if (a < .5) discard; gl_FragColor = vec4(mix(col, vec3(1.), .12) * lit * (uSel >= 0. && pick < 1. ? .6 : 1.), 1.); return; }
        float e = uBody + uEdge * pow(1. - f, uRim); gl_FragColor = vec4(col * e * a * pick * uGlow * uShare, 1.); }` }); };
  for (const id of Object.keys(LAYERS)) { if (id === 'hands' || id === 'organs') continue; const l = info.layers[id === 'bones' ? 'skull' : id], m = new THREE.Mesh(geometry(l), glow(id)); m.material.uniforms.uLo.value.fromArray(l.lo); m.material.uniforms.uSize.value.set(l.hi[0] - l.lo[0], l.hi[1] - l.lo[1], l.hi[2] - l.lo[2]); m.frustumCulled = false; m.renderOrder = 5; head.add(m); rows[id] = m.material.uniforms.uRow.value = Object.keys(rows).length; layers[id] = { mesh: m, body: null, on: 1, want: 1 }; } layers.organs = { mesh: null, body: null, on: 1, want: 1 };
  // the head's own outline: first its depth alone, then once over it to darken the face and add the blue edge
  const sg = geometry(info.layers.skin), box = { uLo: { value: v3(info.layers.skin.lo) }, uSize: { value: v3(info.layers.skin.hi.map((h, i) => h - info.layers.skin.lo[i])) } };
  const skinVertex = `${PLACE} varying float vOn; uniform int uRegions; varying vec3 vN, vV, vP; void main(){ vec3 p = rest(); float a = uJaw * meta.y; vec4 c = modelViewMatrix * vec4(jaw(p, a) + bend(p), 1.); vP = p; vV = -c.xyz; vN = normalMatrix * turn(nor, a); vOn = float(uRegions & 1); gl_Position = projectionMatrix * c; }`;
  const skin = mat => { const m = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: { ...shared, ...box, uBelow: { value: 0 }, uOn: { value: 1 } }, vertexShader: skinVertex, ...mat })); m.frustumCulled = false; head.add(m); return m; };
  const depth = skin({ colorWrite: false, fragmentShader: `precision highp float; varying vec3 vP; ${SHOWN} void main(){ if (!mine(vP)) discard; gl_FragColor = vec4(1.); }` }), front = { depthFunc: THREE.EqualDepth, depthWrite: false, transparent: true };
  const shade = skin({ ...front, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, fragmentShader: `precision highp float; varying vec3 vN, vV, vP; varying float vOn; uniform float uDark, uOn; ${SHOWN} void main(){ if (!mine(vP)) discard; float f = abs(dot(normalize(vN), normalize(vV))), a = skinShown(vP) * uOn * vOn * smoothstep(.02, .5, f); gl_FragColor = vec4(mix(vec3(1.), vec3(.05, .07, .13), uDark * a), 1.); }` });
  const rim = skin({ ...front, ...screenBlend, fragmentShader: `precision highp float; varying vec3 vN, vV, vP; varying float vOn; uniform float uGlow, uOn; ${SHOWN} void main(){ if (!mine(vP)) discard; float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(.10, .34, 1.) * pow(1. - f, 2.2) * .85 * skinShown(vP) * uOn * vOn * uGlow, 1.); }` });
  depth.renderOrder = 1; shade.renderOrder = 2; rim.renderOrder = 3; const wipe = new THREE.Mesh(new THREE.PlaneGeometry(1e-4, 1e-4), new THREE.MeshBasicMaterial({ transparent: true, colorWrite: false, depthWrite: false, depthTest: false })); wipe.frustumCulled = false; wipe.renderOrder = 4; wipe.position.z = -50; scene.add(wipe); wipe.onAfterRender = () => { gl.state.buffers.depth.setMask(true); gl.clearDepth(); }; // solid layers must not be hidden by the skin

  // ---------- the hands: 20 bones each, every bone moved on its own
  const hl = info.layers.hand, hg = geometry(hl), hands = [0, 1].map(() => { const u = { uBone: { value: Array.from({ length: HAND.bones }, () => new THREE.Matrix4()) } }, m = new THREE.Mesh(hg, glow('hands', u, `uniform mat4 uBone[${HAND.bones}]; uniform vec3 uLo, uSize; attribute vec3 pos, nor; attribute vec2 meta; varying vec3 vN, vV, vP; varying float vPart, vOn; uniform int uRegions, uRow; uniform float uPicking; uniform sampler2D uPick; void main(){ float b = floor(meta.x * 255. + .5); mat4 B = uBone[int(b)]; vec4 c = viewMatrix * B * vec4(uLo + pos * uSize, 1.); vP = vec3(0.); vOn = 1.; vPart = b < .5 ? 0. : (b < 1.5 || abs(b - 4.) < .5 || abs(b - 8.) < .5 || abs(b - 12.) < .5 || abs(b - 16.) < .5) ? 1. : 2.; vOn = uPicking > .5 ? texelFetch(uPick, ivec2(int(vPart + .5), uRow), 0).r : float((uRegions >> 5) & 1); vV = -c.xyz; vN = mat3(viewMatrix) * mat3(B) * nor; gl_Position = projectionMatrix * c; }`, '1.')); m.material.uniforms.uLo.value.fromArray(hl.lo); m.material.uniforms.uSize.value.set(...hl.hi.map((h, i) => h - hl.lo[i])); m.frustumCulled = false; m.renderOrder = 6; m.visible = false; m.material.uniforms.uRow.value = 14; scene.add(m); return { mesh: m, on: 0 }; }); rows.hand = 14;

  // ---------- the body below the head. Three sets of limbs: bones and organs keep the person's frame, muscles and vessels take some of the limb's thickness, the outline takes all of it.
  let body = null; const sets = [0, 1, 2].map(() => Array.from({ length: LIMBS }, () => new THREE.Matrix4())), seen = new Float32Array(LIMBS).fill(0), seenBones = new Float32Array(LIMBS).fill(0), bodyGroup = new THREE.Group(); bodyGroup.visible = false; scene.add(bodyGroup);
  const BODYVERT = `uniform mat4 uLimb[${LIMBS}]; uniform float uSeen[${LIMBS}]; uniform vec3 uLo, uSize; uniform int uRegions, uRow; uniform float uPicking; uniform sampler2D uPick; attribute vec3 pos, nor; attribute vec2 meta; attribute vec4 lim, wgt; varying vec3 vN, vV, vP; varying float vPart, vOn;
    void main(){ vec4 p = vec4(uLo + pos * uSize, 1.); mat4 M = mat4(0.); float s = 0.; for (int i = 0; i < 4; i++) { int b = int(lim[i] + .5); M += uLimb[b] * wgt[i]; s += uSeen[b] * wgt[i]; } vec4 c = viewMatrix * M * p; vP = p.xyz; vV = -c.xyz; vN = mat3(viewMatrix) * mat3(M) * nor; vPart = floor(meta.x * 255. + .5);
      vOn = s * (uPicking > .5 && uRow >= 0 ? texelFetch(uPick, ivec2(int(vPart + .5), uRow), 0).r : float((uRegions >> int(meta.y * 255. + .5)) & 1)); gl_Position = projectionMatrix * c; }`;
  async function addBody() {
    const [bi, bb] = await Promise.all([fetch(base + 'body.json').then(r => { if (!r.ok) throw new Error('body.json'); return r.json(); }), fetch(base + 'body.bin').then(r => { if (!r.ok) throw new Error('body.bin'); return r.arrayBuffer(); })]);
    const geo = l => { const g = new THREE.BufferGeometry(), at = (A, stride) => { const b = new THREE.InterleavedBuffer(new A(bb, l.v, l.verts * 20 / A.BYTES_PER_ELEMENT), stride); return b; }, a = at(Uint16Array, 10), b = at(Int8Array, 20), c = at(Uint8Array, 20); for (const [n, d, k, o, norm] of [['pos', a, 3, 0, true], ['nor', b, 3, 6, true], ['meta', c, 2, 9, true], ['lim', c, 4, 12, false], ['wgt', c, 4, 16, true]]) g.setAttribute(n, new THREE.InterleavedBufferAttribute(d, k, o, norm)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bb, l.i, l.tris * 3), 1)); return g; };
    const dims = (u, l) => { u.uLo.value.fromArray(l.lo); u.uSize.value.set(...l.hi.map((h, i) => h - l.lo[i])); };
    for (const [id, l] of Object.entries(bi.layers)) { if (id === 'skin') continue; const m = new THREE.Mesh(geo(l), glow(id, { uLimb: { value: sets[id === 'bones' || id === 'organs' ? 0 : 1] }, uSeen: { value: id === 'bones' ? seenBones : seen } }, BODYVERT)), u = m.material.uniforms; dims(u, l); u.uBelow.value = 1; m.frustumCulled = false; m.renderOrder = 5; bodyGroup.add(m); rows['body-' + id] = u.uRow.value = Object.keys(rows).length; layers[id].body = m; if (solid) solidify(m, true); }
    const l = bi.layers.skin, sg2 = geo(l), skin2 = mat => { const m = new THREE.Mesh(sg2, new THREE.ShaderMaterial({ uniforms: { ...shared, uBelow: { value: 1 }, uRow: { value: -1 }, uOn: { value: 1 }, uLo: { value: new THREE.Vector3() }, uSize: { value: new THREE.Vector3() }, uLimb: { value: sets[2] }, uSeen: { value: seen } }, vertexShader: BODYVERT, ...mat })); dims(m.material.uniforms, l); m.frustumCulled = false; bodyGroup.add(m); return m; };
    const only = 'if (vOn < .02 || !mine(vP)) discard; ', V = 'varying vec3 vN, vV, vP; varying float vPart, vOn;', same = { depthFunc: THREE.EqualDepth, depthWrite: false, transparent: true };
    skin2({ colorWrite: false, fragmentShader: `precision highp float; ${V} ${SHOWN} void main(){ ${only} gl_FragColor = vec4(1.); }` }).renderOrder = 1;
    skin2({ ...same, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, fragmentShader: `precision highp float; ${V} uniform float uDark; ${SHOWN} void main(){ ${only} float f = abs(dot(normalize(vN), normalize(vV))), a = skinShown(vP) * vOn * smoothstep(.02, .5, f); gl_FragColor = vec4(mix(vec3(1.), vec3(.05, .07, .13), uDark * a), 1.); }` }).renderOrder = 2;
    skin2({ ...same, ...screenBlend, fragmentShader: `precision highp float; ${V} uniform float uGlow; ${SHOWN} void main(){ ${only} float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vec3(.10, .34, 1.) * pow(1. - f, 2.2) * .85 * skinShown(vP) * vOn * uGlow, 1.); }` }).renderOrder = 3;
    body = { info: bi, ax: axes(bi) }; return bi;
  }
  const solidify = (mesh, on) => { const m = mesh.material; m.blending = on ? THREE.NoBlending : THREE.CustomBlending; m.depthTest = m.depthWrite = on; m.needsUpdate = true; };
  // fit: what createBodyFit gave. headM: the head's own place ({m, t}), so the neck bends between the two. skip: hands drawn from the hand tracker instead.
  function pose(fit, headM, skip = [false, false]) { bodyGroup.visible = !!body && !!fit && Math.max(...fit.seen) > 0.02; shared.uBodyOn.value = bodyGroup.visible && fit.seen[1] > 0.3 ? 1 : 0; if (!bodyGroup.visible) return; const L = [...fit.limbs]; if (headM) L[2] = headM; body.limbs = L; const g = fit.girth;
    L.forEach((l, i) => { const G = g?.[i] || 1; [l, G === 1 ? l : thicken(l, { dir: body.ax.dir[i], at: body.ax.at[i] }, 1 + (G - 1) * 0.6), G === 1 ? l : thicken(l, { dir: body.ax.dir[i], at: body.ax.at[i] }, G)].forEach((q, s) => sets[s][i].set(q.m[0][0], q.m[1][0], q.m[2][0], q.t[0], q.m[0][1], q.m[1][1], q.m[2][1], q.t[1], q.m[0][2], q.m[1][2], q.m[2][2], q.t[2], 0, 0, 0, 1)); seen[i] = fit.seen[i]; seenBones[i] = (i === 6 && skip[0]) || (i === 13 && skip[1]) ? 0 : seen[i]; }); }

  let from = null, to = null, mix = 1, W = 0, H = 0, solid = false, dirty = true;
  const fill = () => { const h = THREE.DataUtils.toHalfFloat; for (let i = 0, j = 0; j < warpNow.length; i += 4, j += 3) { half[i] = h(warpNow[j]); half[i + 1] = h(warpNow[j + 1]); half[i + 2] = h(warpNow[j + 2]); } grid.needsUpdate = true; };
  fill();
  return {
    info, gl, scene, cam, head, layers, hands, shared, addBody, pose, get body() { return body; }, get bodyShown() { return bodyGroup.visible; },
    // list: [[row name, part number], ...] or null for no picking
    pick(list) { shared.uPicking.value = list ? 1 : 0; picks.fill(0); for (const [r, k] of list || []) if (rows[r] !== undefined) picks[rows[r] * 256 + k] = 255; pickTex.needsUpdate = true; },
    size(w, h) { if (w === W && h === H) return; W = w; H = h; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); },
    // the newest camera picture. It must be a frozen copy, the one the trackers read, never the running video: then the bones never trail behind the face.
    picture(src, w, h) { if (src.width !== w || src.height !== h) { src.width = w; src.height = h; film.dispose(); } film.image = src; film.needsUpdate = true; back.visible = true; const k = Math.max(W / w, H / h); back.material.uniforms.s.value.set(W / (w * k), H / (h * k)); return k; },
    view(f, scale) { const fov = 2 * Math.atan(H / 2 / (f * scale)) * 180 / Math.PI; if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix(); } },
    bend(data, now) { from = warpNow.slice(); to = data; mix = now ? 1 : 0; if (now) { warpNow.set(to); fill(); } },
    solid(on) { if (on === solid) return; solid = on; shared.uSolid.value = +on; for (const l of [...Object.values(layers).flatMap(l => [l.mesh, l.body]), ...hands.map(h => h.mesh)]) if (l) solidify(l, on); },
    get isSolid() { return solid; },
    // one step less sharp; false when it is already as soft as it should get
    softer() { if (sharp <= 1) return false; sharp = Math.max(1, sharp - 0.3); gl.setPixelRatio(sharp); return true; },
    // the sharpest it may draw (Settings, Quality). A slow phone still gets softer() below it. Asking for the same again changes nothing.
    sharpness(most) { most = +most > 0 ? +most : 1; if (most === cap) return sharp; cap = sharp = most; gl.setPixelRatio(sharp); return sharp; },
    get moving() { return mix < 1 || Object.values(layers).some(l => l.on !== l.want); },
    render(dt) {
      if (mix < 1) { mix = Math.min(1, mix + dt / 0.7); const e = mix * mix * (3 - 2 * mix); for (let i = 0; i < warpNow.length; i++) warpNow[i] = from[i] + (to[i] - from[i]) * e; fill(); }
      let n = 0; for (const l of Object.values(layers)) { l.on += (l.want - l.on) * (1 - Math.exp(-dt / 0.09)); if (Math.abs(l.want - l.on) < 0.01) l.on = l.want; for (const m of [l.mesh, l.body]) if (m) { m.visible = l.on > 0.01; m.material.uniforms.uOn.value = solid ? +(l.want > 0) : l.on; } n += l.want; }
      for (const [id, l] of Object.entries(layers)) { const share = n > 1 ? 1 - Math.min(1, (n - 1) / 5) * CROWD[id] : shared.uPicking.value ? 1.8 : 1.15; for (const m of [l.mesh, l.body]) if (m) { const u = m.material.uniforms.uShare; u.value += (share - u.value) * (1 - Math.exp(-dt / 0.12)); } }
      gl.clear(); gl.render(scene, cam);
    },
  };
}
