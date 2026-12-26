// The thin lines of Air slice: frame, the square on the face, knife grid, glass box, hand marks and the lines to the name tags. Also what is seen in the square, and the soft cut-outs of the hands, so a hand in front of the skull stays in front.
import * as THREE from 'three';
import { toPage, fromPage, out, corners, handle, quad, onto, WALLS, FOOT } from './air-space.js';
const BONE = '243,236,221', V = (x, y, z) => new THREE.Vector3(x, y, z), TIPS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

export function createLines(canvas) {
  const c = canvas.getContext('2d'); let W = 0, H = 0;
  const line = (pts, a = 0.6, w = 1, close = false) => { c.strokeStyle = `rgba(${BONE},${a})`; c.lineWidth = w; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); if (close) c.closePath(); c.stroke(); };
  const words = (t, x, y, a = 0.9, align = 'left') => { c.font = '13px "Atkinson Hyperlegible", system-ui, sans-serif'; c.textAlign = align; c.fillStyle = `rgba(${BONE},${a})`; c.shadowColor = '#000'; c.shadowBlur = 4; c.fillText(t, x, y); c.shadowBlur = 0; };
  const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
  return {
    begin(w, h) { const d = Math.min(devicePixelRatio, 2); W = w; H = h; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); } c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, w, h); },
    // the frame: guide lines across the whole picture with small steps, four corner squares, and where each hand is, in percent of the picture
    frame(a, b, live, k = 1, safe = 0) {
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), g = (live ? 0.3 : 0.14) * k; for (const x of [x0, x1]) line([{ x, y: 0 }, { x, y: H }], g); for (const y of [y0, y1]) line([{ x: 0, y }, { x: W, y }], g);
      c.strokeStyle = `rgba(${BONE},${g * 1.3})`; c.beginPath(); for (let x = x0 % 24; x < W; x += 24) for (const y of [y0, y1]) { c.moveTo(x, y - 2.5); c.lineTo(x, y + 2.5); } for (let y = y0 % 24; y < H; y += 24) for (const x of [x0, x1]) { c.moveTo(x - 2.5, y); c.lineTo(x + 2.5, y); } c.stroke();
      line([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], 0.62 * k, 1, true); for (const p of [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]) { const on = live && [a, b].some(q => q.x === p.x && q.y === p.y), s = on ? 8 : 5; c.fillStyle = on ? `rgba(${BONE},.8)` : 'rgba(5,7,11,.7)'; c.fillRect(p.x - s, p.y - s, 2 * s, 2 * s); line([{ x: p.x - s, y: p.y - s }, { x: p.x + s, y: p.y - s }, { x: p.x + s, y: p.y + s }, { x: p.x - s, y: p.y + s }], 0.9 * k, 1, true); }
      if (live) for (const p of [a, b]) { const right = p.x > W - 96, x = right ? p.x - 14 : p.x + 14, y = p.y + (p.y > H - 60 ? -26 : 24); words(`x ${(p.x / W * 100).toFixed(1)}`, x, y, 0.95, right ? 'right' : 'left'); words(`y ${(100 - p.y / H * 100).toFixed(1)}`, x, y + 15, 0.95, right ? 'right' : 'left'); }
    },
    // the square on the face: one thin clean edge, and a bracket at each corner, where a finger can take it. hot: the corner that is held, -1 for the middle
    square(Q, hot = null, a = 1) {
      const all = (w, ink) => { c.strokeStyle = ink; c.lineWidth = w; c.beginPath(); Q.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath(); c.stroke(); }; c.lineJoin = c.lineCap = 'round';
      all(4, `rgba(5,7,11,${0.3 * a})`); all(hot === -1 ? 2.6 : 1.6, `rgba(${BONE},${0.92 * a})`);
      Q.forEach((p, i) => { const on = hot === i, to = q => lerp(p, q, Math.min(0.3, (on ? 24 : 16) / Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)))); line([to(Q[(i + 3) % 4]), p, to(Q[(i + 1) % 4])], a, on ? 6.5 : 4.5); }); c.lineJoin = 'miter'; c.lineCap = 'butt';
    },
    // the knife: a square net lying in the cutting plane. at, n: camera space. half: half its width in centimetres
    knife(v, at, n, half, a = 1) {
      const up = Math.abs(n.y) > 0.9 ? V(0, 0, 1) : V(0, 1, 0), u = up.clone().cross(n).normalize(), w = n.clone().cross(u), P = (i, j) => { const p = at.clone().addScaledVector(u, i * half).addScaledVector(w, j * half); p.z = Math.min(p.z, -4); return toPage(v, p); };
      for (let i = -7; i <= 7; i++) { const s = i / 8; line([P(s, -1), P(s, 1)], 0.17 * a); line([P(-1, s), P(1, s)], 0.17 * a); } line([P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], 0.75 * a, 1.2, true);
    },
    box(v, P, B, box, lit, a = 1) {
      const put = p => toPage(v, out(P, p)), q = (x, y, z) => V(x ? B.max.x : B.min.x, y ? B.max.y : B.min.y, z ? B.max.z : B.min.z), C = [...Array(8)].map((_, i) => q(i & 1, i >> 1 & 1, i >> 2)), O = C.map(p => out(P, p)), S = O.map(p => toPage(v, p)), far = O.reduce((s, p) => s + p.z, 0) / 8;
      for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) line([S[i], S[j]], ((O[i].z + O[j].z) / 2 > far ? 0.7 : 0.26) * a);
      for (let i = 1; i < 8; i++) { const k = i / 8, x = B.min.x + (B.max.x - B.min.x) * k, z = B.min.z + (B.max.z - B.min.z) * k; line([put(V(x, B.min.y, B.min.z)), put(V(x, B.min.y, B.max.z))], 0.2 * a); line([put(V(B.min.x, B.min.y, z)), put(V(B.max.x, B.min.y, z))], 0.2 * a); }
      for (const id of WALLS) { const Q = corners(B, id, box.side_, box[id]).map(put), on = lit === id, h = handle(Q), s = on ? 9 : 7; if (on || box[id] > 0.02) { if (on) { c.fillStyle = `rgba(${BONE},${0.07 * a})`; c.beginPath(); Q.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.fill(); c.shadowColor = `rgba(${BONE},.9)`; c.shadowBlur = 9; } line(Q, (on ? 1 : 0.6) * a, on ? 2.6 : 1.1, true); c.shadowBlur = 0; }
        c.fillStyle = on ? `rgba(${BONE},${a})` : `rgba(5,7,11,${0.66 * a})`; c.fillRect(h.x - s, h.y - s, 2 * s, 2 * s); line([{ x: h.x - s, y: h.y - s }, { x: h.x + s, y: h.y - s }, { x: h.x + s, y: h.y + s }, { x: h.x - s, y: h.y + s }], a, 1.3, true); }
    },
    // where each hand is felt: a small square between thumb and finger that closes as they do
    hands(list) { for (const h of list) { if (h.role === 'knife') continue; const s = 13 - 6 * h.pinch, on = h.role && h.role !== 'air', a = 0.4 + 0.6 * h.pinch, L = s * 0.55; if (h.role) { c.fillStyle = `rgba(${BONE},${on ? 0.85 : 0.4})`; c.fillRect(h.x - s + 2, h.y - s + 2, 2 * s - 4, 2 * s - 4); } for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) line([{ x: h.x + i * s, y: h.y + j * (s - L) }, { x: h.x + i * s, y: h.y + j * s }, { x: h.x + i * (s - L), y: h.y + j * s }], a, 1.3); } },
    ell(screen, k) { const f = (i, j) => line([screen[i], lerp(screen[i], screen[j], k)], 0.95, 3); f(5, 8); f(2, 4); line([screen[5], screen[2]], 0.6, 3); },
    leads(tags) { for (const t of tags) { const e = t.at ? 0 : t.side < 0 ? 7 : -7, y = t.ey; c.globalAlpha = t.a; line([{ x: t.ex, y }, { x: t.ex + e, y }, { x: t.x, y: t.y }], 0.85); c.fillStyle = '#05070b'; c.beginPath(); c.arc(t.x, t.y, 3.4, 0, 7); c.fill(); c.strokeStyle = `rgb(${BONE})`; c.lineWidth = 1.3; c.stroke(); c.globalAlpha = 1; } },
    line,
  };
}

// What is seen in the square. A cut is flat, so volume.js draws it only once, straight from the front, on a sheet of its own. That sheet is then laid into the head, picture after picture: a head that moves costs next to nothing.
// Only a new depth or other colours ask for a new sheet: a plain one while they still change, and a fine one as soon as they rest. Each holds only what the square shows, and a little round it. When the square is moved past that, the whole cut is drawn once.
// It is seen only where there is something at that depth. Where the cut has not come yet, where the head has ended already, and everywhere outside the square, not one dot of the person is touched: there is the normal face, never a dark hole.
// real (air-real.js): the sheet comes from there instead, drawn on the side, and lands a moment after it was asked for. So the square always shows the last one that came, at the depth it was made for. Its own soft edge is where the cut ends, and nothing is drawn further than two millimetres from where this head has something. draw(...) says null as long as none has come
// draw(v, vol, P, W, z, o): z is how deep the cut lies. vol: cut there and coloured, but not turned. o: { pick: the label of the part to colour blue, 0 for none, look: a word that is new whenever the colours are, now: the time, fine: 1, or less on a slow phone: how sharp it is while it changes, still: dots for a pixel at rest, quality: the page's own, calm: 0 to 1, how far the colours are toned down: less red, and fat like cream instead of yellow. Only with real: show: 0 to 1, how far it has come up over what was there, hold: it keeps the sheet it has and asks for none }
const seen = real => `precision highp float; precision highp int; uniform sampler2D uSheet, uCut; uniform mat3 uRay; uniform vec3 uO, uDark; uniform vec2 uFrom, uSize, uZ; uniform vec4 uPatch, uSquare; uniform vec2 uPart, uLean; uniform float uCalm${real ? ', uShow' : ''}; out vec4 frag; vec3 d;
vec2 at(float z){ return uO.xy + d.xy * ((z - uO.z) / d.z); } // where this dot looks, on a flat sheet at depth z in the head
vec2 lean(vec2 p){ return vec2(p.x * uLean.x + p.y * uLean.y, p.y * uLean.x - p.x * uLean.y); }
float beside(vec2 p){ vec2 q = abs(p) - uSquare.zw + .15; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .15; } // centimetres to the edge of the square, less than 0 inside
vec3 calm(vec3 c){ float y = clamp(min(c.r, c.g) - c.b, 0., 1.); return mix(vec3(dot(c, vec3(.30, .59, .11))), c, .7) + y * vec3(.024, .016, .28); }
vec2 on(vec2 p){ vec2 t = (p - uFrom) / uSize; return any(lessThan(t, vec2(0))) || any(greaterThan(t, vec2(1))) ? vec2(0) : textureLod(uCut, t, 0.).rg; }
vec2 cut(vec2 p){ vec2 v = vec2(0); for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) v += on(p + .13 * vec2(i, j)) * float((2 - abs(i)) * (2 - abs(j))); return v / 16.; } // x: is there anything at this depth, y: is it the chosen part. A soft look at small steps, so the border is a line and not a stair
void main(){
  d = uRay * vec3(gl_FragCoord.xy, 1.); float e = beside(lean(at(uZ.x) - uSquare.xy)), inside = clamp(.5 - e / max(fwidth(e), 1e-5), 0., 1.); if (inside <= 0.) discard;
  vec2 q = at(uZ.y), p = (q - uPatch.xy) / uPatch.zw, m = cut(q); ${real ? `vec4 s = textureLod(uSheet, p * uPart, 0.); float some = s.a * uShow * smoothstep(0., .25, m.x) ` : 'float some = smoothstep(.4, .6, m.x) '}* smoothstep(0., ${FOOT}, (q.y - uFrom.y) / uSize.y); /* the model ends in the neck: there it fades */ if (some <= 0. || any(lessThan(p, vec2(0))) || any(greaterThan(p, vec2(1)))) discard;
  ${real ? 'vec3 c = s.rgb / max(s.a, .004);' : 'vec4 s = textureLod(uSheet, p * uPart, 0.); vec3 c = mix(s.rgb, calm(s.rgb), uCalm) + uDark * (1. - s.a);'}
  float part = smoothstep(.38, .55, m.y); c = mix(c, vec3(.35, .75, 1.), .42 * part + .4 * part * (1. - smoothstep(.55, .85, m.y))); // the chosen part, with a brighter rim: the same blue as on a slice of the skull
  float deep = clamp(uZ.x - uZ.y, 0., 3.), soft = .08 + .20 * deep; c *= 1. - .72 * smoothstep(-soft, soft * .5, beside(lean(at(uZ.x - deep) - uSquare.xy) + vec2(0, .16 * deep))); // the rim throws a shadow in, most from above: this is what makes it a hole and not a sticker
  frag = vec4(c, 1.) * inside * some;
}`;
export function createSquare(gl, scan, real = null) {
  const [nx, ny, nz] = scan.dims, [ox, oy, oz] = scan.origin, whole = [ox, oy, ox + nx * scan.voxel, oy + ny * scan.voxel], n = nx * ny, cut = new THREE.DataTexture(new Uint8Array(2 * n), nx, ny, THREE.RGFormat, THREE.UnsignedByteType), sheet = real ? null : new THREE.WebGLRenderTarget(64, 64, { depthBuffer: false }), lim = (x, a, b) => Math.min(b, Math.max(a, x));
  cut.minFilter = cut.magFilter = THREE.LinearFilter; cut.unpackAlignment = 1; const U = { uSheet: sheet?.texture || null, uCut: cut, uRay: new THREE.Matrix3(), uO: V(0, 0, 0), uFrom: new THREE.Vector2(ox, oy), uSize: new THREE.Vector2(nx, ny).multiplyScalar(scan.voxel), uZ: new THREE.Vector2(), uDark: V(0.035, 0.055, 0.085), uPatch: new THREE.Vector4(), uSquare: new THREE.Vector4(), uPart: new THREE.Vector2(), uLean: new THREE.Vector2(), uCalm: 1, uShow: 1 }; for (const k in U) U[k] = { value: U[k] };
  const page = new THREE.Scene(), eye = new THREE.OrthographicCamera(), flat = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: seen(real), depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, ...(real && { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }) })); flat.frustumCulled = false; page.add(flat); eye.position.z = 50;
  let layer = '', word = '', since = 0, busy = false, made = {}, asked = {}, pic = null;
  function make(vol, box, per) { // box: from where to where in the head, per: dots for a centimetre
    const [x0, y0, x1, y1] = box, w = Math.max(1, Math.round((x1 - x0) * per)), h = Math.max(1, Math.round((y1 - y0) * per)), up = x => Math.ceil(x / 128) * 128; if (sheet.width < w || sheet.height < h) sheet.setSize(Math.max(sheet.width, up(w)), Math.max(sheet.height, up(h))); sheet.viewport.set(0, 0, w, h); // it grows in big steps, so a square that is pulled does not ask for new room every time
    Object.assign(eye, { left: x0, bottom: y0, right: x1, top: y1 }); eye.updateProjectionMatrix(); gl.setRenderTarget(sheet); gl.clear(); vol.scale(1); vol.render(null, eye); gl.setRenderTarget(null); U.uPatch.value.set(x0, y0, x1 - x0, y1 - y0); U.uPart.value.set(w / sheet.width, h / sheet.height); made = { word, busy, box, per };
  }
  function came({ z, box, w, h, word, dots }) { // a sheet has come: its dots go into a picture that only ever grows, in big steps
    const up = x => Math.ceil(x / 128) * 128, old = pic?.image, g = gl.getContext(); if (!old || old.width < w || old.height < h) { pic?.dispose(); const W = up(Math.max(w, old?.width || 0)), H = up(Math.max(h, old?.height || 0)); pic = new THREE.DataTexture(new Uint8Array(4 * W * H), W, H); pic.minFilter = pic.magFilter = THREE.LinearFilter; pic.needsUpdate = true; gl.initTexture(pic); pic.image.data = null; U.uSheet.value = pic; }
    gl.state.bindTexture(g.TEXTURE_2D, gl.properties.get(pic).__webglTexture); g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); g.pixelStorei(g.UNPACK_ALIGNMENT, 4); g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, dots); gl.state.unbindTexture();
    U.uPatch.value.set(box[0], box[1], box[2] - box[0], box[3] - box[1]); U.uPart.value.set(w / pic.image.width, h / pic.image.height); made = { z, box, w, h, word };
  }
  return { get size() { return real ? [made.w || 0, made.h || 0] : [sheet.viewport.z, sheet.viewport.w]; }, get busy() { return busy; }, get made() { return made; }, forget() { made = {}; asked = {}; }, warm() { gl.compile(page, eye); }, dispose() { cut.dispose(); sheet?.dispose(); pic?.dispose(); flat.geometry.dispose(); flat.material.dispose(); }, draw(v, vol, P, W, z, { pick = 0, look, now, fine, still, quality, calm, show = 1, hold = false }) {
    const Q = quad(v, P, W), X = Q.map(q => v.m < 0 ? v.W - q.x : q.x), Y = Q.map(q => q.y), l = lim(Math.floor(Math.min(...X)) - 2, 0, v.W), r = lim(Math.ceil(Math.max(...X)) + 2, 0, v.W), t = lim(Math.floor(Math.min(...Y)) - 2, 0, v.H), b = lim(Math.ceil(Math.max(...Y)) + 2, 0, v.H), w = r - l, h = b - t; if (w < 2 || h < 2) { gl.setRenderTarget(null); if (show === 1) gl.clear(); return Q; } // out of the picture: nothing of it stays behind
    const name = look + ' ' + z.toFixed(3), S = Q.map(q => onto(v, P, q.x, q.y, z)), part = m => [0, 1, 2, 3].map(i => { const all = S.map(s => s.getComponent(i % 2)); return lim(i < 2 ? Math.min(...all) - m : Math.max(...all) + m, whole[i % 2], whole[i % 2 + 2]); }), px = v.F * P.s / Math.max(1, -out(P, V(W.x, W.y, z)).z), room = B => (B[2] - B[0]) * (B[3] - B[1]) || 1; if (name !== word) { word = name; since = now; } busy = now - since < 90; if (real && !hold) { const got = real.take(); if (got && got.word === asked.word) came(got); }
    const last = real ? asked : made, old = last.word !== word, near = part(busy ? 0.5 : 1.2), per = busy ? fine * Math.min(px, Math.sqrt(4e4 / room(near))) : Math.min(px * still, Math.sqrt(5e5 / room(whole))), more = () => old || part(0).some((x, i) => i < 2 ? x < last.box[i] - 1e-6 : x > last.box[i] + 1e-6) || !busy && (last.busy || Math.abs(Math.log(per / last.per)) > 0.3), box = busy || old || last.busy ? near : whole;
    if (!real) { vol.look({ quality: busy ? 0 : quality }); if (more()) make(vol, box, per); }
    else { if (!hold && !real.waiting && more() && real.ask({ z, box, w: Math.max(1, Math.round((box[2] - box[0]) * per)), h: Math.max(1, Math.round((box[3] - box[1]) * per)), word })) asked = { word, busy, box, per }; if (!made.box) return null; z = made.z; }
    const at = Math.min(nz - 1, Math.max(0, Math.floor((z - oz) / scan.voxel))); if (at + ' ' + pick !== layer) { layer = at + ' ' + pick; const o = at * n, d = cut.image.data; for (let i = 0; i < n; i++) { const l = scan.label[o + i]; d[2 * i] = l ? 255 : 0; d[2 * i + 1] = pick && l === pick ? 255 : 0; } cut.needsUpdate = true; }
    const dot = gl.getPixelRatio(), turn = P.q.clone().invert(), a = fromPage({ ...v, m: 1 }, 0, v.H, -1).applyQuaternion(turn), dx = V(1 / v.F / dot, 0, 0).applyQuaternion(turn), dy = V(0, 1 / v.F / dot, 0).applyQuaternion(turn); U.uRay.value.set(dx.x, dy.x, a.x, dx.y, dy.y, a.y, dx.z, dy.z, a.z); U.uO.value.copy(P.p).negate().applyQuaternion(turn).divideScalar(P.s);
    U.uZ.value.set(W.z, z); U.uSquare.value.set(W.x, W.y, W.w / 2, W.h / 2); U.uLean.value.set(Math.cos(W.a), Math.sin(W.a)); U.uCalm.value = calm; U.uShow.value = show; gl.setViewport(l, v.H - b, w, h); gl.render(page, eye); gl.setViewport(0, 0, v.W, v.H); return Q;
  } };
}

// Paints the hands, cut out of the same camera picture, over the skull. inside: only within these corners, and not darkened (the square on the face). small: the mask is made at a third of the size, and growing it back makes its edge soft.
export function createHandMask(canvas) {
  const m = document.createElement('canvas'), mc = m.getContext('2d'), c = canvas.getContext('2d'); let used = false;
  return (film, v, scale, mirror, hands, inside = null) => {
    const w = Math.round(v.W), h = Math.round(v.H); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; used = false; } if (!hands.length) { if (used) c.clearRect(0, 0, w, h); used = false; return; }
    const k = 1 / 3, mw = Math.ceil(w * k), mh = Math.ceil(h * k); if (m.width !== mw || m.height !== mh) { m.width = mw; m.height = mh; } mc.setTransform(k, 0, 0, k, 0, 0); mc.clearRect(0, 0, w, h); mc.lineCap = mc.lineJoin = 'round'; mc.strokeStyle = mc.fillStyle = '#fff';
    for (const g of hands) { const s = g.screen, holding = g.role === 'skull' || g.role === 'jaw', draw = (list, wide, a) => { mc.globalAlpha = a; mc.lineWidth = wide; mc.beginPath(); for (const f of list) f.forEach((i, n) => n ? mc.lineTo(s[i].x, s[i].y) : mc.moveTo(s[i].x, s[i].y)); mc.stroke(); };
      if (holding) { const two = [TIPS[0], TIPS[1]]; draw(two, g.size * 0.27, 0.4); draw(two, g.size * 0.18, 0.9); } // the hand reaches round the skull: thumb and first finger in front, the rest behind the glass
      else { const all = [...TIPS, [0, 1, 5, 9, 13, 17, 0], [0, 9], [0, 13]]; draw(all, g.size * 0.30, 0.4); mc.globalAlpha = 1; mc.beginPath(); [0, 1, 5, 9, 13, 17].forEach((i, n) => n ? mc.lineTo(s[i].x, s[i].y) : mc.moveTo(s[i].x, s[i].y)); mc.fill(); draw(all, g.size * 0.19, 1); } }
    mc.globalAlpha = 1; c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); if (inside) { c.save(); c.beginPath(); inside.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.clip(); } c.imageSmoothingEnabled = true; c.drawImage(m, 0, 0, w, h); c.globalCompositeOperation = 'source-in';
    const fw = film.width * scale, fh = film.height * scale; if (mirror) c.setTransform(-1, 0, 0, 1, w, 0); c.drawImage(film, (w - fw) / 2, (h - fh) / 2, fw, fh); c.setTransform(1, 0, 0, 1, 0, 0); if (!inside) { c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(5,7,11,.2)'; c.fillRect(0, 0, w, h); } c.globalCompositeOperation = 'source-over'; if (inside) c.restore(); used = true;
  };
}
