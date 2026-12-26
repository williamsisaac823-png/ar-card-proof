// The three small flat views: the picture of the slice through the middle of the cut, the letters, the cut's outline and an arrow for where you look.
import { FLAT } from './cutter.js';
import { icon, el, esc } from './section-ui.js';
import { bytesOf } from './section-figure.js';
const NAMES = ['axial', 'coronal', 'sagittal'];
export function createLocators({ root, t, onTap }) {
  const box = el(`<nav class="loc" aria-label="${esc(t('flat'))}">${NAMES.map(n => `<button data-n="${n}" aria-pressed="false" aria-label="${esc(t(n))}: ${esc(t('flatTap'))}"><canvas></canvas><span>${esc(t(n))}</span></button>`).join('')}<p>${esc(t('flatHelp'))}</p></nav>`); root.append(box);
  const views = NAMES.map(name => { const b = box.querySelector(`[data-n=${name}]`), c = b.querySelector('canvas'); b.addEventListener('click', () => onTap(name)); return { name, b, c, pic: document.createElement('canvas'), key: '' }; });
  let light = null; const N = 84;
  // brightness for the small pictures: soft tissue grey, bone white, the same whatever the big picture's colours are
  const grey = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) { const hu = i * 16 - 1024; grey[i] = hu < -400 ? 0 : hu < 150 ? 38 + (hu + 400) / 550 * 92 : 130 + (hu - 150) / 1100 * 125; }
  function picture(v, scan, cutter, mr) {
    const f = FLAT[v.name], pl = cutter.flatPlane(v.name), at = pl.d.toFixed(2) + (mr ? 'm' : 'c') + scan.id; if (v.key === at) return; v.key = at;
    const { width, height } = cutter.locator(v.name), k = N / Math.max(width, height), w = Math.max(8, Math.round(width * k)), h = Math.max(8, Math.round(height * k)), im = new ImageData(w, h), d = im.data, only = !scan.ct && !scan.mr, src = only ? scan.label : mr && scan.mr ? scan.mr : scan.ct || scan.mr, shade = only && bytesOf(scan)[mr ? 'mr' : 'ct'], tone = only ? shade.map(b => mr ? b : grey[b]) : src === scan.mr ? null : grey, [a, b, c] = scan.dims, o = scan.origin, vx = scan.voxel, m = cutter.pivot, z = pl.d - m.dot(f.toward);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = ((x + 0.5) / w - 0.5) * width, q = (0.5 - (y + 0.5) / h) * height, i = Math.floor((m.x + f.right.x * p + f.up.x * q + f.toward.x * z - o[0]) / vx), j = Math.floor((m.y + f.right.y * p + f.up.y * q + f.toward.y * z - o[1]) / vx), l = Math.floor((m.z + f.right.z * p + f.up.z * q + f.toward.z * z - o[2]) / vx);
      const g = i < 0 || j < 0 || l < 0 || i >= a || j >= b || l >= c ? 0 : src[i + a * (j + b * l)], e = 4 * (x + w * y), s = tone ? tone[g] : g; d[e] = s * 0.94; d[e + 1] = s * 0.97; d[e + 2] = s; d[e + 3] = 255;
    }
    v.pic.width = w; v.pic.height = h; v.pic.getContext('2d').putImageData(im, 0, 0);
  }
  function draw(v, cutter) {
    const W = v.b.clientWidth, H = v.b.clientHeight, r = Math.min(3, devicePixelRatio || 1); if (!W) return; if (v.c.width !== Math.round(W * r)) { v.c.width = Math.round(W * r); v.c.height = Math.round(H * r); }
    const g = v.c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    const l = cutter.locator(v.name), k = Math.min((W - 40) / l.width, (H - 46) / l.height), w = l.width * k, h = l.height * k, mid = Math.max(W / 2, Math.min(64, W - w / 2 - 19)), x = mid - w / 2, y = 17 + (H - 46 - h) / 2;
    g.fillStyle = '#050b12'; g.fillRect(x, y, w, h); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.globalAlpha = 0.92; g.drawImage(v.pic, x, y, w, h); g.globalAlpha = 1;
    g.fillStyle = '#e8eef4'; g.font = '700 13px "Atkinson Hyperlegible",system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(l.letters.top, mid, y - 8.5); g.fillText(l.letters.bottom, mid, y + h + 9.5); g.fillText(l.letters.left, x - 9.5, y + h / 2); g.fillText(l.letters.right, x + w + 9.5, y + h / 2);
    if (l.poly.length) { g.beginPath(); l.poly.forEach(([a, b], i) => g[i ? 'lineTo' : 'moveTo'](x + a * w, y + b * h)); g.closePath(); g.fillStyle = '#4c93f530'; g.fill(); g.lineWidth = 2; g.lineJoin = 'round'; g.strokeStyle = '#78b2ff'; g.stroke(); }
    if (!cutter.on) return; const ax = x + Math.min(1, Math.max(0, l.arrow.x)) * w, ay = y + Math.min(1, Math.max(0, l.arrow.y)) * h; g.save(); g.translate(ax, ay); g.fillStyle = '#fff'; g.strokeStyle = '#0a141f'; g.lineWidth = 1.5;
    if (l.arrow.dir === 'side') { g.rotate(l.arrow.angle); g.beginPath(); g.moveTo(-3, 0); g.lineTo(-13, -5.5); g.lineTo(-13, 5.5); g.closePath(); g.stroke(); g.fill(); g.beginPath(); g.moveTo(0, 0); g.lineTo(9, 0); g.strokeStyle = '#78b2ff'; g.lineWidth = 2; g.stroke(); }
    else { g.beginPath(); g.arc(0, 0, 4.5, 0, 7); g.stroke(); g.fill(); if (l.arrow.dir === 'away') { g.beginPath(); g.moveTo(-2, -2); g.lineTo(2, 2); g.moveTo(2, -2); g.lineTo(-2, 2); g.lineWidth = 1.4; g.stroke(); } } g.restore();
  }
  return {
    box,
    update(scan, cutter, mr) { for (const v of views) { picture(v, scan, cutter, mr); draw(v, cutter); const on = cutter.flat === v.name; if (v.on !== on) { v.on = on; v.b.setAttribute('aria-pressed', on); v.b.querySelector('.ic')?.remove(); if (on) v.b.append(el(icon('lock'))); } } },
    reset() { views.forEach(v => { v.key = ''; }); },
  };
}
