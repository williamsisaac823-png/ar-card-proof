// The thin lines of Air slice: frame, knife grid, glass box, hand marks and the lines to the name tags. Also the soft cut-outs of the hands, so a hand in front of the skull stays in front.
import * as THREE from 'three';
import { toPage, out, corners, handle, WALLS } from './air-space.js';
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

// Paints the hands, cut out of the same camera picture, over the skull. small: the mask is made at a third of the size, and growing it back makes its edge soft.
export function createHandMask(canvas) {
  const m = document.createElement('canvas'), mc = m.getContext('2d'), c = canvas.getContext('2d'); let used = false;
  return (film, v, scale, mirror, hands) => {
    const w = Math.round(v.W), h = Math.round(v.H); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; used = false; } if (!hands.length) { if (used) c.clearRect(0, 0, w, h); used = false; return; }
    const k = 1 / 3, mw = Math.ceil(w * k), mh = Math.ceil(h * k); if (m.width !== mw || m.height !== mh) { m.width = mw; m.height = mh; } mc.setTransform(k, 0, 0, k, 0, 0); mc.clearRect(0, 0, w, h); mc.lineCap = mc.lineJoin = 'round'; mc.strokeStyle = mc.fillStyle = '#fff';
    for (const g of hands) { const s = g.screen, holding = g.role === 'skull' || g.role === 'jaw', draw = (list, wide, a) => { mc.globalAlpha = a; mc.lineWidth = wide; mc.beginPath(); for (const f of list) f.forEach((i, n) => n ? mc.lineTo(s[i].x, s[i].y) : mc.moveTo(s[i].x, s[i].y)); mc.stroke(); };
      if (holding) { const two = [TIPS[0], TIPS[1]]; draw(two, g.size * 0.27, 0.4); draw(two, g.size * 0.18, 0.9); } // the hand reaches round the skull: thumb and first finger in front, the rest behind the glass
      else { const all = [...TIPS, [0, 1, 5, 9, 13, 17, 0], [0, 9], [0, 13]]; draw(all, g.size * 0.30, 0.4); mc.globalAlpha = 1; mc.beginPath(); [0, 1, 5, 9, 13, 17].forEach((i, n) => n ? mc.lineTo(s[i].x, s[i].y) : mc.moveTo(s[i].x, s[i].y)); mc.fill(); draw(all, g.size * 0.19, 1); } }
    mc.globalAlpha = 1; c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); c.imageSmoothingEnabled = true; c.drawImage(m, 0, 0, w, h); c.globalCompositeOperation = 'source-in';
    const fw = film.width * scale, fh = film.height * scale; if (mirror) c.setTransform(-1, 0, 0, 1, w, 0); c.drawImage(film, (w - fw) / 2, (h - fh) / 2, fw, fh); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(5,7,11,.2)'; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over'; used = true;
  };
}
