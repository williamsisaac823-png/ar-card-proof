// Draws the live hand: loads the layers, bends them with dual quaternions on the graphics chip, and lights them.
// Units are centimetres; the camera looks straight at the hand and never moves. A right hand, or a mirror, is the same model flipped.
import * as THREE from 'three';
import { createRig } from './hand-rig.js';
import { add, mul, turn, qmul, clamp } from './hand-math.js';
import { VIEWS, shows } from './hand-views.js';

const hex = h => [16, 8, 0].map(s => ((h >> s & 255) / 255) ** 2.2);
// colour and shine of the main tissue, then of the second one (cartilage on bone, tendon on muscle); thread, pits, skin-like glow
const STUFF = {
  bone: [0xeadfc4, 0.52, 0xc9dbe4, 0.2, 0, 1, 0], muscle: [0xa8201d, 0.3, 0xe3e4e0, 0.3, 1, 0, 0], hoop: [0xd9dad2, 0.36, 0xd9dad2, 0.36, 0.7, 0, 0], ligament: [0xdcd8c8, 0.42, 0xdcd8c8, 0.42, 0.35, 0, 0],
  nerve: [0xf0c93c, 0.38, 0xf0c93c, 0.38, 0, 0, 0], artery: [0xc4161c, 0.24, 0xc4161c, 0.24, 0, 0, 0], vein: [0x2f56b5, 0.26, 0x2f56b5, 0.26, 0, 0, 0], nail: [0xdfa893, 0.2, 0xdfa893, 0.2, 0, 0, 0.7], skin: [0xd59a78, 0.46, 0xd59a78, 0.46, 0, 0, 1], fat: [0xecc26a, 0.3, 0xecc26a, 0.3, 0, 0, 0.6],
};
const HEAD = `precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;`;
const VERT = `${HEAD}
in vec4 aPos; in vec4 aNor; in vec4 aJoint; in vec4 aWeight; in vec4 aMix;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform mat4 uShadowM; uniform vec4 uDQ[42]; uniform vec3 uLo, uSpan; uniform sampler2D uPart; uniform float uRay;
out vec3 vRest, vWorld, vN; out vec4 vFib; out vec4 vMix; flat out vec4 vState; flat out int vPart; out float vHide; out vec4 vSh;
vec3 un(vec2 e){ vec3 v = vec3(e, 1. - abs(e.x) - abs(e.y)); if (v.z < 0.) v.xy = (1. - abs(v.yx)) * vec2(v.x >= 0. ? 1. : -1., v.y >= 0. ? 1. : -1.); return normalize(v); }
vec3 spin(vec4 q, vec3 v){ return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  int id = int(aPos.w * 65535. + .5); vec4 st = texelFetch(uPart, ivec2(id, 0), 0); vState = st; vPart = id;
  if (st.x < .01) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec3 p = uLo + aPos.xyz * uSpan, n = un(aNor.xy), f = un(aNor.zw); vRest = p; vMix = aMix;
  p += n * st.w * (1. - aMix.y) * (1. - step(.5, aMix.w)); // a working muscle gets a little thicker
  ivec4 j = ivec4(aJoint + .5); vec4 w = aWeight; vec4 r0 = uDQ[j.x * 2], r = r0 * w.x, d = uDQ[j.x * 2 + 1] * w.x;
  for (int k = 1; k < 4; k++) { float g = w[k]; if (g <= 0.) continue; vec4 q = uDQ[j[k] * 2]; if (dot(q, r0) < 0.) g = -g; r += q * g; d += uDQ[j[k] * 2 + 1] * g; }
  float l = length(r); r /= l; d /= l;
  p = spin(r, p) + 2. * (r.w * d.xyz - d.w * r.xyz + cross(r.xyz, d.xyz)); n = spin(r, n);
  vec4 W = modelMatrix * vec4(p, 1.); vWorld = W.xyz; vN = mat3(modelMatrix) * n; vFib = vec4(f, st.x);
  vHide = uRay > .5 && abs(aMix.z * 255. - uRay) > .5 ? 1. : 0.;
  vSh = uShadowM * W; gl_Position = projectionMatrix * viewMatrix * W;
}`;
const FRAG = `${HEAD}
in vec3 vRest, vWorld, vN; in vec4 vFib; in vec4 vMix; flat in vec4 vState; flat in int vPart; in float vHide; in vec4 vSh; out vec4 oCol;
uniform sampler2D uPart, uShadow; uniform sampler3D uNoise; uniform vec3 uEye; uniform float uCut, uGhost, uBelly, uSoft, uTime, uShOn, uFine;
const vec3 KEY = normalize(vec3(-.42, .62, .72)), RIM = normalize(vec3(.78, .34, -.55)), RIM2 = normalize(vec3(-.85, -.12, -.5));
const mat3 TILT = mat3(.80, .36, -.48, -.60, .48, -.64, 0., .80, .60); float noise(vec3 p){ p = TILT * p * 32. + .5; vec3 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return texture(uNoise, (i + f - .5) / 32.).r; }
float ggx(float nh, float a){ float a2 = a * a, d = nh * nh * (a2 - 1.) + 1.; return a2 / (3.1416 * d * d); }
float shine(vec3 n, vec3 v, vec3 l, float rough){ vec3 h = normalize(l + v); float nl = max(dot(n, l), 0.), nv = max(dot(n, v), .05), a = rough * rough, k = a * .5; return ggx(max(dot(n, h), 0.), a) * nl / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k) + 1e-4); }
// the room it stands in: dark, with a big soft lamp above and a cool strip behind
vec3 room(vec3 r, float rough){ float w = mix(.05, .5, rough); vec3 c = mix(vec3(.012, .02, .034), vec3(.10, .13, .17), smoothstep(-.7, 1., r.y)); c += vec3(1.25, 1.18, 1.06) * smoothstep(.80 - w, .93 + w * .4, dot(r, KEY)) * (1. - rough * .55); c += vec3(.42, .60, .9) * smoothstep(.72 - w, .97, dot(r, RIM)) * .8; return c; }
float lit(vec3 n){ if (uShOn < .5) return 1.; vec3 s = vSh.xyz / vSh.w * .5 + .5; if (any(lessThan(s.xy, vec2(0.))) || any(greaterThan(s.xy, vec2(1.)))) return 1.; float b = .0022 + .004 * (1. - max(dot(n, KEY), 0.)), o = 0., px = 1.7 / float(textureSize(uShadow, 0).x); float a = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283; vec2 c = vec2(cos(a), sin(a)); mat2 R = mat2(c.x, c.y, -c.y, c.x);
  vec2 K[6] = vec2[6](vec2(.3, .1), vec2(-.5, .6), vec2(.1, -.9), vec2(.95, .35), vec2(-.85, -.4), vec2(.35, .9)); for (int i = 0; i < 6; i++) o += step(s.z - b, texture(uShadow, s.xy + R * K[i] * px).r); return o / 6.; }
void main(){
  if (vHide > .5 || (uCut > -50. && vRest.y < uCut)) discard; vec4 A = texelFetch(uPart, ivec2(vPart, 1), 0), B = texelFetch(uPart, ivec2(vPart, 2), 0), K = texelFetch(uPart, ivec2(vPart, 3), 0); vec3 cen = texelFetch(uPart, ivec2(vPart, 4), 0).xyz;
  vec3 n = normalize(vN), v = normalize(uEye - vWorld); float nv0 = dot(n, v); if (nv0 < -.3) n = -n; else if (nv0 < 0.) n = normalize(n - 1.02 * nv0 * v);
  float cap = step(.5, vMix.w), ao = vMix.x, m = vMix.y, h = 0.; vec3 f = normalize(vFib.xyz), r = vRest - cen, q = r - f * dot(r, f) * .975;
  // threads along the fibres, two sizes; pits on bone; pores on skin
  float t1 = noise(q * .24 + .13), t2 = noise(q * .60 + .71), s1 = noise(vRest * .11), s2 = noise(vRest * .42 + .3);
  float mm = uBelly < .5 && K.x > .9 ? smoothstep(.45, .6, m) : K.x > .9 ? smoothstep(.34, .72, m + (t1 - .5) * .75) : smoothstep(.25, .75, m + (s1 - .5) * .5); if (uBelly < .5 && K.x > .9 && mm < .5) discard;
  float thread = t1 * .6 + t2 * .4; vec3 col = mix(A.rgb, B.rgb, mm); float rough = mix(A.a, B.a, mm);
  if (K.x > 0.) { float d = mix(1., .28, mm) * K.x; col *= mix(1., .62 + .76 * thread, d); if (K.x > .9) { col = mix(col, vec3(.86, .52, .46) * (.35 + .5 * ao), (1. - mm) * smoothstep(.56, .80, t2) * .30); } h += (t1 * .55 + t2 * .3) * mix(.040, .010, mm) * K.x; rough += (t2 - .5) * .14; }
  if (K.y > 0.) { float pit = smoothstep(.63, .8, s2) * (1. - mm); col *= 1. - .16 * pit; col = mix(col, col * vec3(.80, .66, .47), (1. - mm) * clamp((1. - ao) * .75 + (s1 - .5) * .5, 0., .7)); h -= pit * .010 * (1. - mm); h += (s1 - .5) * .020 * (1. - mm); }
  if (K.z > .55) { float f2 = noise(vRest * .85); if (K.z > .9) { col = mix(col, col * vec3(1.12, .72, .66), clamp((1. - ao) * .9 + (s1 - .5) * .7 + smoothstep(11., 17., vRest.y) * .25, 0., .8)); h += (s2 - .5) * .010 + (f2 - .5) * .006; } else if (K.z < .65) { float lob = noise(vRest * .13 + .4); col *= .72 + .56 * lob; col = mix(col, vec3(.9, .45, .2), .25 * smoothstep(.5, .3, lob)); h += lob * .10; } }
  if (cap > .5) { float g = noise(vRest * 1.3); col = mix(col * (.55 + .5 * g), col * vec3(.82, .55, .4), K.y); rough = .4; h = g * .02; }
  // the bumps turn the surface a little (Mikkelsen's way, from the change across the screen)
  if (uFine > .5) { vec3 dx = dFdx(vWorld), dy = dFdy(vWorld), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); vec3 b = abs(det) * n - g * 1.6; float l = length(b); if (l > 1e-12) n = mix(n, b / l, .85); n = normalize(n); }
  rough = clamp(rough, .14, .9); float nl = dot(n, KEY), sh = lit(n), nv = clamp(dot(n, v), 0., 1.), fr = pow(1. - nv, 5.), soft = K.z; ao = mix(1., ao, .95); float ao2 = ao * ao * .55 + ao * .45;
  vec3 wrap = mix(vec3(max(nl, 0.)), max((vec3(nl) + vec3(.55, .28, .18)) / vec3(1.55, 1.28, 1.18), 0.), max(soft, K.y * .25 + K.x * .15)); vec3 shc = mix(vec3(sh), pow(vec3(sh), vec3(.45, .85, 1.)), soft * .8);
  vec3 key = vec3(1.95, 1.86, 1.70) * wrap * shc, sky = mix(vec3(.10, .13, .19), vec3(.48, .53, .60), n.y * .5 + .5) + vec3(.30) * max(n.z, 0.);
  vec3 c = col * (key + sky * ao2 + vec3(.30, .50, .85) * max(dot(n, RIM), 0.) * 1.5 * ao + vec3(.20, .30, .55) * max(dot(n, RIM2), 0.) * ao);
  float F0 = mix(.035, .05, K.x), sp = mix(shine(n, v, KEY, rough), shine(n, v, KEY, rough * .55), K.x * .45 * (1. - mm)); c += vec3(2.6, 2.5, 2.3) * sp * sh * (F0 + fr) * 1.7 + vec3(.5, .75, 1.2) * shine(n, v, RIM, max(rough, .3)) * (F0 + .4 * fr) * 3. * ao;
  c += room(reflect(-v, n), rough) * (F0 + (1. - F0) * fr * (1. - rough) ) * (K.x > .9 || K.y > .5 ? 1.5 : 1.) * ao2 * mix(.55, 1., sh);
  c += col * vec3(1., .35, .2) * soft * pow(1. - nv, 2.) * .22;
  // working: lights up from inside, along the threads. chosen: the one coral thing
  float go = vState.y, pulse = .82 + .18 * sin(uTime * 4.2 - vRest.y * .8); if (go > .001) { vec3 e = mix(vec3(1., .40, .16), vec3(.55, .85, 1.), mm); c = mix(c, c * 1.25 + e * (.30 + .75 * pow(1. - nv, 2.) + .35 * thread) * pulse, go); }
  float ch = vState.z; if (ch > .001) c = mix(c, c * .45 + vec3(1., .19, .07) * (.42 + .5 * max(nl, 0.) * sh + .7 * pow(1. - nv, 2.5)), ch * .85); if (ch < -.001) c = mix(c, vec3(dot(c, vec3(.3, .5, .2))) * vec3(.42, .5, .62), -ch * .8);
  c *= .50; c = (c * (2.51 * c * .62 + .03)) / (c * (2.43 * c * .62 + .59) + .14) * 1.0; c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)); float a = vState.x;
  if (uGhost > .5) { float e = pow(1. - nv, 2.2); a = (.05 + .62 * e) * vState.x; c = mix(vec3(.50, .68, .86), c, .35) * (.75 + .5 * e); if (K.z > .65 && K.z < .75) a = .22; }
  c *= .16 + .84 * smoothstep(-9.1 + 1.6 * (1. - uBelly), -6.2 + 2. * (1. - uBelly), vRest.y); // the forearm sinks into the dark
  oCol = vec4(c, a);
}`;
const DEPTH = `${HEAD} in float vHide; in vec3 vRest; in vec4 vMix; flat in int vPart; uniform float uBelly, uCut; uniform sampler2D uPart; void main(){ if (vHide > .5 || vRest.y < uCut) discard; if (uBelly < .5 && vMix.y < .5 && texelFetch(uPart, ivec2(vPart, 3), 0).x > .9) discard; }`;
const IDS = `${HEAD} in float vHide; in vec3 vRest; in vec4 vMix; flat in int vPart; uniform float uBelly, uCut; uniform sampler2D uPart; out vec4 oCol; void main(){ if (vHide > .5 || vRest.y < uCut) discard; if (uBelly < .5 && vMix.y < .5 && texelFetch(uPart, ivec2(vPart, 3), 0).x > .9) discard; oCol = vec4(float(vPart + 1) / 255., vMix.y, vMix.z, 1.); }`;
const BACK = `${HEAD} in vec2 vUv; uniform vec2 uAt; uniform float uAsp; out vec4 oCol; void main(){ vec2 d = (vUv - uAt) * vec2(uAsp, 1.); float g = exp(-dot(d, d) * 5.5); vec3 c = mix(vec3(.020, .034, .056), vec3(.060, .108, .166), g); c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9, 78.2))) * 43758.5) - .5) / 255.; oCol = vec4(c, 1.); }`;

export async function createDrawing(canvas, { base = 'hand/', quality = 1 } = {}) {
  const info = await (await fetch(base + 'hand.json')).json(), rig = createRig(info), parts = info.parts, NP = parts.length, span = info.hi.map((h, i) => h - info.lo[i]);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: new URLSearchParams(location.search).has('keep') }); gl.outputColorSpace = THREE.LinearSRGBColorSpace; gl.autoClear = false;
  const data = new Float32Array(NP * 5 * 4), tex = new THREE.DataTexture(data, NP, 5, THREE.RGBAFormat, THREE.FloatType); const row = (r, i, v) => data.set(v, (r * NP + i) * 4);
  parts.forEach((p, i) => { const [a, ra, b, rb, th, pit, glow] = STUFF[p.kind]; row(1, i, [...hex(a), ra]); row(2, i, [...hex(b), rb]); row(3, i, [th, pit, glow, p.kind === 'skin' || p.kind === 'fat' ? 1 : 0]); });
  // smooth noise that repeats without a seam
  const S = 32, nd = new Uint8Array(S ** 3); { const r = new Float32Array(S ** 3); let s = 7; for (let i = 0; i < r.length; i++) { s = (s * 16807) % 2147483647; r[i] = s / 2147483647; } const at = (x, y, z) => r[(x & 31) + (y & 31) * S + (z & 31) * S * S]; for (let z = 0, i = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++, i++) nd[i] = 255 * clamp(0.5 + (at(x, y, z) * 0.5 + (at(x + 1, y, z) + at(x - 1, y, z) + at(x, y + 1, z) + at(x, y - 1, z) + at(x, y, z + 1) + at(x, y, z - 1)) / 12 - 0.5) * 1.7, 0, 1); }
  const noise = new THREE.Data3DTexture(nd, S, S, S); noise.format = THREE.RedFormat; noise.type = THREE.UnsignedByteType; noise.minFilter = noise.magFilter = THREE.LinearFilter; noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping; noise.unpackAlignment = 1; noise.needsUpdate = true;
  const shadow = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType) }), dq = new Float32Array(rig.N * 8), dqs = Array.from({ length: 42 }, () => new THREE.Vector4(0, 0, 0, 1));
  const U = { uDQ: { value: dqs }, uLo: { value: new THREE.Vector3(...info.lo) }, uSpan: { value: new THREE.Vector3(...span) }, uPart: { value: tex }, uRay: { value: 0 }, uCut: { value: -99 }, uShadowM: { value: new THREE.Matrix4() }, uShadow: { value: shadow.depthTexture }, uNoise: { value: noise }, uEye: { value: new THREE.Vector3() }, uBelly: { value: 1 }, uTime: { value: 0 }, uShOn: { value: 1 }, uFine: { value: 1 }, uSoft: { value: 0 } };
  const mat = (fragmentShader, o = {}, u = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms: { ...U, uGhost: { value: 0 }, ...u }, side: THREE.DoubleSide, ...o });
  const solid = mat(FRAG), ghost = mat(FRAG, { transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, side: THREE.FrontSide }, { uGhost: { value: 1 } }), pre = mat(DEPTH, { colorWrite: false, side: THREE.FrontSide }), deep = mat(DEPTH, { side: THREE.DoubleSide, uniforms: undefined }), ids = mat(IDS); deep.uniforms = { ...U }; deep.uniforms.uShadow = { value: null };
  const scene = new THREE.Scene(), group = new THREE.Group(), cam = new THREE.PerspectiveCamera(20, 1, 10, 400), sun = new THREE.OrthographicCamera(-16, 16, 16, -16, 1, 80); scene.matrixWorldAutoUpdate = true; group.matrixAutoUpdate = false; scene.add(group);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: `${HEAD} in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`, fragmentShader: BACK, depthTest: false, depthWrite: false, uniforms: { uAt: { value: new THREE.Vector2(0.5, 0.55) }, uAsp: { value: 1 } } })); back.frustumCulled = false; const backScene = new THREE.Scene(); backScene.add(back);
  const files = {}, loading = {}, cen = new Float32Array(NP * 3);
  // ---------- one layer from its file ----------
  function load(name) {
    return loading[name] ||= (async () => {
      const r = await fetch(`${base}${name}.bin`); if (!r.ok) throw new Error('layer ' + name); const b = await r.arrayBuffer(), { points: n, tris } = info.layers[name], g = new THREE.BufferGeometry(); let o = 0; const next = (T, k, c) => { const a = new T(b, o, k * c); o += a.byteLength; return a; };
      const pos = next(Uint16Array, n, 4), nor = next(Int8Array, n, 4), jt = next(Uint8Array, n, 4), wt = next(Uint8Array, n, 4), mx = next(Uint8Array, n, 4), idx = next(Uint16Array, tris, 3);
      g.setAttribute('aPos', new THREE.BufferAttribute(pos, 4, true)); g.setAttribute('aNor', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aJoint', new THREE.BufferAttribute(jt, 4)); g.setAttribute('aWeight', new THREE.BufferAttribute(wt, 4, true)); g.setAttribute('aMix', new THREE.BufferAttribute(mx, 4, true)); g.setIndex(new THREE.BufferAttribute(idx, 1));
      const sum = new Float64Array(NP * 4); for (let i = 0; i < n; i++) { const p = pos[i * 4 + 3]; for (let k = 0; k < 3; k++) sum[p * 4 + k] += info.lo[k] + pos[i * 4 + k] / 65535 * span[k]; sum[p * 4 + 3]++; } for (let p = 0; p < NP; p++) if (sum[p * 4 + 3]) { const c = [0, 1, 2].map(k => sum[p * 4 + k] / sum[p * 4 + 3]); row(4, p, [...c, 0]); cen.set(c, p * 3); }
      const mesh = new THREE.Mesh(g, solid); mesh.frustumCulled = false; mesh.visible = false; mesh.name = name; group.add(mesh); const f = { mesh, pos, jt, wt, mx }; if (name === 'skin') { const a = new THREE.Mesh(g, pre), c = new THREE.Mesh(g, ghost); a.renderOrder = 5; c.renderOrder = 6; a.frustumCulled = c.frustumCulled = false; a.visible = c.visible = false; group.add(a, c); f.pre = a; f.ghost = c; } files[name] = f; return f;
    })().catch(e => { delete loading[name]; throw e; });
  }
  // ---------- state ----------
  const st = { view: 'muscles', glass: false, ray: 0, chosen: -1, W: 393, H: 660, dpr: 2, k: 18, q: [0, 0, 0, 1], flip: false, at: [0, 0], ready: false }, show = new Float32Array(NP), go = new Float32Array(NP), goal = new Float32Array(NP), pick = new Float32Array(NP), DIST = 85; let W = rig.place(rig.rest), idT = null, idN = 0, wait = null, lastIds = null, fine = quality;
  const need = () => [...new Set([...VIEWS[st.view].files, ...(st.glass ? ['skin', ...(st.view === 'skin' ? VIEWS.muscles.files : [])] : [])])];
  async function look(view, glass = st.glass, ray = st.ray) { const old = [st.view, st.glass, st.ray]; [st.view, st.glass, st.ray] = [view, glass, ray]; try { await Promise.all(need().map(load)); } catch (e) { [st.view, st.glass, st.ray] = old; throw e; } if (st.view !== view) return; st.ready = true; idN = 99; }
  const shown = i => shows(st.view, st.glass, parts[i]);
  function size(w, h, dpr) { st.W = w; st.H = h; st.dpr = dpr; gl.setPixelRatio(dpr); gl.setSize(w, h, false); }
  function setQuality(q) { fine = q; U.uShOn.value = q > 0 ? 1 : 0; U.uFine.value = q > 0 ? 1 : 0; const s = q > 1 ? 2048 : 1024; if (shadow.width !== s) shadow.setSize(s, s); }
  setQuality(quality);
  // where things are: hand space -> world (centimetres, middle of the screen is 0,0) -> the page's pixels
  const world = p => { const r = turn(st.q, p); return [(st.flip ? -r[0] : r[0]) + st.at[0], r[1] + st.at[1], r[2]]; }, screen = p => { const w = world(p), d = DIST / (DIST - w[2]); return [st.W / 2 + w[0] * d * st.k, st.H / 2 - w[1] * d * st.k, w[2]]; };
  const lp = [0, 0, 0]; // one point of a layer, bent the same way the graphics chip does it
  function point(name, i) { const f = files[name]; if (!f) return null; const p = [0, 1, 2].map(k => info.lo[k] + f.pos[i * 4 + k] / 65535 * span[k]), r = [0, 0, 0, 0], d = [0, 0, 0, 0], a = f.jt[i * 4] * 8; for (let k = 0; k < 4; k++) { const j = f.jt[i * 4 + k] * 8; let w = f.wt[i * 4 + k] / 255; if (!w) continue; if (dq[j] * dq[a] + dq[j + 1] * dq[a + 1] + dq[j + 2] * dq[a + 2] + dq[j + 3] * dq[a + 3] < 0) w = -w; for (let c = 0; c < 4; c++) { r[c] += dq[j + c] * w; d[c] += dq[j + 4 + c] * w; } } const l = Math.hypot(...r); for (let c = 0; c < 4; c++) { r[c] /= l; d[c] /= l; } const t = [2 * (r[3] * d[0] - d[3] * r[0] + r[1] * d[2] - r[2] * d[1]), 2 * (r[3] * d[1] - d[3] * r[1] + r[2] * d[0] - r[0] * d[2]), 2 * (r[3] * d[2] - d[3] * r[2] + r[0] * d[1] - r[1] * d[0])]; return add(turn(r, p), t); }
  const setPose = P => { W = rig.place(P); rig.skin(W, dq); for (let i = 0; i < 42; i++) dqs[i].fromArray(dq, i * 4); return W; };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), L = new THREE.Vector3(-0.42, 0.62, 0.72).normalize();
  function render(dt, now) {
    if (!st.ready) return false; const belly = VIEWS[st.view].belly ?? 1, k = 1 - Math.exp(-dt / 0.12), any = st.chosen >= 0;
    parts.forEach((p, i) => { show[i] = shown(i) ? 1 : 0; go[i] += (goal[i] - go[i]) * k; const c = !any ? 0 : i === st.chosen ? 1 : p.kind === 'skin' ? 0 : -0.75; pick[i] += (c - pick[i]) * k; row(0, i, [show[i], go[i], pick[i], p.kind === 'muscle' ? go[i] * (p.small ? 0.07 : 0.03) : 0]); }); tex.needsUpdate = true;
    U.uRay.value = st.ray; U.uCut.value = st.ray > 1 ? 2.2 : st.ray ? 0.9 : -99; U.uBelly.value = belly; U.uTime.value = now / 1000 % 1000; Q.set(...st.q); M.compose(new THREE.Vector3(0, 0, 0), Q, new THREE.Vector3(1, 1, 1)); group.matrix.makeTranslation(st.at[0], st.at[1], 0).multiply(new THREE.Matrix4().makeScale(st.flip ? -1 : 1, 1, 1)).multiply(M); group.matrixWorldNeedsUpdate = true;
    cam.fov = 2 * Math.atan(st.H / (2 * st.k * DIST)) * 180 / Math.PI; cam.aspect = st.W / st.H; cam.position.set(0, 0, DIST); cam.updateProjectionMatrix(); U.uEye.value.copy(cam.position);
    const use = need(), covered = st.view === 'skin' && !st.glass, meshes = Object.entries(files); for (const [n, f] of meshes) { const skin = n === 'skin'; f.mesh.visible = use.includes(n) && !(skin && st.glass && st.view !== 'fat') ; if (skin) { f.pre.visible = f.ghost.visible = false; } }
    const S0 = files.skin; if (S0 && st.view === 'fat' && st.glass) { S0.mesh.visible = true; }
    // the shadow the lamp throws: from the lamp, into a picture of depths
    if (U.uShOn.value) { const c = new THREE.Vector3(...world([0, 6, -1])); sun.position.copy(c).addScaledVector(L, 40); sun.lookAt(c); sun.updateMatrixWorld(); U.uShadowM.value.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse.copy(sun.matrixWorld).invert()); scene.overrideMaterial = deep; gl.setRenderTarget(shadow); gl.clear(); gl.render(scene, sun); scene.overrideMaterial = null; gl.setRenderTarget(null); }
    back.material.uniforms.uAsp.value = st.W / st.H; back.material.uniforms.uAt.value.set(0.5 + st.at[0] * st.k / st.W, 0.5 + (st.at[1] + 4) * st.k / st.H); gl.clear(); gl.render(backScene, cam);
    if (st.glass && S0) { if (st.view === 'fat') { ghostOnly('fat'); gl.render(scene, cam); ghostOnly('skin'); } else { hide('skin'); gl.render(scene, cam); restore(); } const vis = meshes.map(([, f]) => f.mesh.visible); meshes.forEach(([, f]) => { f.mesh.visible = false; }); if (st.view !== 'fat') onlyKinds(['skin', 'nail']); S0.pre.visible = S0.ghost.visible = true; gl.render(scene, cam); S0.pre.visible = S0.ghost.visible = false; meshes.forEach(([, f], i) => { f.mesh.visible = vis[i]; }); restore(); } else gl.render(scene, cam);
    if (++idN > 6) { idN = 0; readIds(); }
    return true;
  }
  const push = () => { tex.needsUpdate = true; }, onlyKinds = ks => { parts.forEach((p, i) => { data[i * 4] = ks.includes(p.kind) ? 1 : 0; }); push(); }, ghostOnly = w => onlyKinds(w === 'fat' ? ['fat'] : ['skin', 'nail']), hide = () => { parts.forEach((p, i) => { if (p.kind === 'skin' || p.kind === 'nail') data[i * 4] = 0; }); push(); }, restore = () => { parts.forEach((p, i) => { data[i * 4] = show[i]; }); push(); };
  // ---------- which part is seen where: a small picture of part numbers, fetched without waiting for the graphics chip ----------
  function drawIds() {
    const w = Math.max(64, Math.round(st.W / 3)), h = Math.max(64, Math.round(st.H / 3)); if (!idT || idT.width !== w || idT.height !== h) { idT?.dispose(); idT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
    if (st.glass) hide(); scene.overrideMaterial = ids; const S0 = files.skin, sv = S0?.mesh.visible; gl.setRenderTarget(idT); gl.setClearColor(0, 0); gl.clear(); gl.render(scene, cam); scene.overrideMaterial = null; if (S0) S0.mesh.visible = sv; if (st.glass) restore(); return [w, h];
  }
  function readIds() {
    if (wait) return; const g = gl.getContext(), [w, h] = drawIds(), buf = g.createBuffer(); g.bindBuffer(g.PIXEL_PACK_BUFFER, buf); g.bufferData(g.PIXEL_PACK_BUFFER, w * h * 4, g.STREAM_READ); g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, 0); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); gl.setRenderTarget(null); const sync = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0); g.flush(); wait = { sync, buf, w, h, key: st.view + st.glass + st.ray, n: 0 };
  }
  function poll() { if (!wait) return; const g = gl.getContext(), s = g.clientWaitSync(wait.sync, 0, 0); if (s === g.TIMEOUT_EXPIRED && wait.n++ < 200) return; const { w, h, key, buf } = wait, px = new Uint8Array(w * h * 4); g.bindBuffer(g.PIXEL_PACK_BUFFER, buf); g.getBufferSubData(g.PIXEL_PACK_BUFFER, 0, px); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); g.deleteBuffer(buf); g.deleteSync(wait.sync); wait = null; if (key !== st.view + st.glass + st.ray) return; const n = new Uint32Array(NP), sx = new Float64Array(NP), sy = new Float64Array(NP); for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) if (px[i]) { const v = px[i] - 1; n[v]++; sx[v] += k; sy[v] += j; } lastIds = { px, w, h, n, sx, sy, stamp: performance.now() }; }
  // which part is under a place on the page (with a little reach, for a finger), right now
  function under(x, y, reach = 9) { const [w, h] = drawIds(), px = new Uint8Array(w * h * 4); gl.readRenderTargetPixels(idT, 0, 0, w, h, px); gl.setRenderTarget(null); let best = -1, bd = 1e9; const R = Math.ceil(reach / 3), cx = Math.floor(x / st.W * w), cy = Math.floor((1 - y / st.H) * h); for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const a = cx + i, b = cy + j; if (a < 0 || b < 0 || a >= w || b >= h) continue; const v = px[(b * w + a) * 4]; if (!v) continue; const thin = ['nerve', 'artery', 'vein', 'ligament'].includes(parts[v - 1].kind) ? 0.5 : 1, d = (Math.hypot(i, j) + 0.01) * thin; if (d < bd) { bd = d; best = v - 1; } } return best; }
  return { info, rig, parts, st, look, load, size, setQuality, setPose, render, poll, under, world, screen, point, points: () => rig.points(W), shown, get ids() { return lastIds; }, get W() { return W; }, choose(i) { st.chosen = i; }, work(ids) { goal.fill(0); for (const [id, v] of ids) { const i = parts.findIndex(p => p.id === id); if (i >= 0) goal[i] = v; } }, index: id => parts.findIndex(p => p.id === id), files, gl, cen, need };
}
