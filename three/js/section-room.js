// In your room: the body stands on the floor or a table, or floats in front of you, in its real size, and the phone is the knife.
// Finding out where the phone is comes from stage.js and the room tracker, which is only fetched when this screen opens.
// The knife is a plane parallel to the screen, a set distance ahead of the phone; cutter.js calls that distance `reach`.
//
// Real size. The tracker normally answers in its own units, with the first camera 1.6 units up. Asked for scale 'absolute' it answers in metres,
// once the phone has been moved a little (it says LIMITED until then). stage.js asks for the normal kind, so its request is changed on the way.
import * as THREE from 'three';
import { roomStage, askMotion } from './stage.js';
import { groundShadow } from './look.js';
import { createVolume } from './volume.js';
import { viewOf, placeGroup } from './cutter.js';
import { el, esc, icon, clamp } from './section-ui.js';
import { createPace } from './section-size.js';

const ENGINE = 'https://cdn.jsdelivr.net/npm/@8thwall/engine-binary@1.0.0/dist/xr.js', UP = new THREE.Vector3(0, 1, 0), V = () => new THREE.Vector3();
function fetchEngine() { if (window.XR8 || document.querySelector('script[data-room]')) return; const s = document.createElement('script'); s.src = ENGINE; s.async = true; s.crossOrigin = 'anonymous'; s.dataset.preloadChunks = 'slam'; s.dataset.room = '1'; s.onerror = () => s.remove(); document.head.append(s); }
const ready = () => window.XR8 ? Promise.resolve(window.XR8) : new Promise((ok, no) => { const wait = setTimeout(() => no(Object.assign(new Error('the room tracker did not load'), { kind: 'engine' })), 30000); addEventListener('xrloaded', () => { clearTimeout(wait); ok(window.XR8); }, { once: true }); });

export function openRoom(h) {
  const { S, ui, view, t, number } = h; view.blocked = true; fetchEngine();
  const n = el(`<section class="full start solid" role="dialog" aria-label="${esc(t('rTitle'))}"><h1>${esc(t('rTitle'))}</h1><ol>${[['find', 'r1'], ['room', 'r2'], ['slice', 'r3']].map(([i, k]) => `<li>${icon(i)}<span>${esc(t(k))}</span></li>`).join('')}</ol><p class="note err" role="alert" hidden></p><button class="wide-btn go">${esc(t('rGo'))}</button><p class="quiet">${esc(t('rCamNote'))}</p><p class="credit fine" lang="en">Room tracking: XR Engine by Niantic Spatial, Inc., © 2026, all rights reserved, provided without warranty under the <a href="https://github.com/8thwall/engine/blob/main/LICENSE">XR Engine License Agreement</a>. <a href="./#credits">All credits</a></p></section>`);
  const go = n.querySelector('.go'), err = n.querySelector('.note'), gone = () => { left = true; shut(); }, shut = () => { n.remove(); view.blocked = false; view.intro = null; document.body.classList.remove('first'); removeEventListener('hashchange', gone); }; let busy = false, left = false; ui.append(n); go.focus({ preventScroll: true });
  // This screen has no back button of its own: the top bar stays above it, and its Back (view.intro) returns to the body on the screen.
  document.body.classList.add('first'); view.intro = () => { gone(); if (!S.renderer) h.back(); }; addEventListener('hashchange', gone);
  go.addEventListener('click', async () => {
    if (busy) return; busy = true; go.disabled = true; go.textContent = t('rStarting'); err.hidden = true; let room = null;
    try { fetchEngine(); await askMotion(); room = await start(h, () => left); if (left) { room?.stop(); return; } shut(); room.begin(); }
    catch (e) { console.warn('room', e); if (left) return; S.room = null; err.textContent = t({ motion: 'rMotion', NotAllowedError: 'rBlocked', nocamera: 'rNoCam', engine: 'rEngine' }[e.kind] || { NotAllowedError: 'rBlocked' }[e.name] || 'rCamera'); err.hidden = false; }
    finally { busy = false; go.disabled = false; go.textContent = t('rGo'); }
  });
}

async function start(h, gone) {
  const { S, view, t, number } = h, XR8 = await ready(); if (gone()) return null; let metres = false, known = false; // known: the tracker has found its feet, so its metres can be trusted
  const xc = XR8.XrController, was = xc.configure; try { xc.configure = o => was.call(xc, { ...o, scale: 'absolute' }); metres = xc.configure !== was; } catch { /* stays in its own units: the page then says the size is a guess */ }
  h.stopLoop(); let stage = null, vol = null, live = false, api = null; const pose = { p: V().set(0, 1.2, -0.6), yaw: 0, s: 1 }, shown = { p: V(), yaw: 0, s: 1, set: false };
  let floor = 0, onSurface = false, floating = false, placed = false, reach = 0.25, t0 = performance.now(), overAt = 0; const A = V(), D = V(), shadow = groundShadow(), size = S.scan.size, tall = size[1] / 100, Q = new THREE.Quaternion(), big = Math.max(...size) / 100;
  const pace = createPace({ k: 0.4, low: 0.16, high: 0.7 }), facing = p => Math.atan2(S.camera.position.x - p.x, S.camera.position.z - p.z);
  function aim() { // where the body would go if you tapped now
    const cam = stage.camera; cam.getWorldPosition(A); cam.getWorldDirection(D); floor += ((stage.surfaceHeight?.(performance.now()) || 0) - floor) * 0.12; if (floor < 0.02) floor = 0;
    const d = D.y < -0.1 && A.y - floor > 0.1 ? (floor - A.y) / D.y : Infinity; onSurface = d < 5; pose.s = 1;
    if (onSurface) { pose.p.copy(A).addScaledVector(D, Math.max(d, big * 0.6)); pose.p.y = floor + tall / 2; } else { pose.p.copy(A).addScaledVector(D, Math.max(0.6, big * 1.1)); } pose.yaw = facing(pose.p) + 0.3;
  }
  function advice() {
    if (stage.tracking === 'ERROR') return t('rError'); if (stage.tracking !== 'NORMAL' && performance.now() - t0 > 1200) return t(metres && !placed ? 'rScale' : 'rSlow'); if (!placed) return onSurface ? '' : t('rTilt');
    A.copy(shown.p).applyMatrix4(stage.camera.matrixWorldInverse); if (A.z > 0.1 && A.length() > big) return t('rGone'); const s = h.app.sheet.id ? null : A.clone().applyMatrix4(stage.camera.projectionMatrix); if (s && A.z < 0 && Math.abs(s.x) > 1.25) return t(s.x < 0 ? 'rLeft' : 'rRight'); return S.cutter.on && !S.through && !(h.app.prefs.did & 16) ? t('rPush') : '';
  }
  function frame(dt, now) {
    if (!vol || !S.scan) return; if (metres && !known && stage?.tracking === 'NORMAL') { known = true; if (live) view.tools(); } const cam = stage.camera; cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    if (live && !placed) aim(); const f = shown.set ? 1 - Math.exp(-dt / 0.08) : 1; shown.set = live; shown.p.lerp(pose.p, f); shown.yaw += Math.atan2(Math.sin(pose.yaw - shown.yaw), Math.cos(pose.yaw - shown.yaw)) * f; shown.s += (pose.s - shown.s) * f;
    const g = vol.group; g.quaternion.setFromAxisAngle(UP, shown.yaw); g.scale.setScalar(0.01 * shown.s); g.position.copy(placeGroup(g.quaternion, shown.p, 0.01 * shown.s, S.cutter.pivot)); g.updateMatrixWorld(true);
    shadow.visible = live && !floating && (onSurface || placed) && shown.p.y - tall * shown.s / 2 - floor < 0.6; if (shadow.visible) { shadow.position.set(shown.p.x, floor + 0.003, shown.p.z); shadow.scale.setScalar(shown.s * Math.max(size[0], size[2]) / 100 * 1.6); }
    vol.scale(pace(dt * 1000)); // the picture gets smaller when the phone cannot keep up
    if (placed) { h.knife(); if (S.through) h.app.prefs.did & 16 || h.app.prefs.set('did', h.app.prefs.did | 16); } else vol.cuts([]);
    if (live) { h.overlay(now, now - overAt > 140, dt); if (now - overAt > 140) overAt = now; const s = advice(); if (view.hint && (view.hint.textContent !== s || view.hint.hidden !== !s)) { view.hint.hidden = !s; view.hint.textContent = s; } }
  }
  h.closeDesk(); view.placing = true; const canvas = h.freshCanvas(); let ended = false;
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (ended || S.room !== api) return; h.back(); h.app.toast.show(t('lost')); }); // the phone took the graphics memory back: go on with the body on the screen
  try { stage = await roomStage({ canvas, onFrame: frame, onStatus: () => {} }); } catch (e) { view.placing = false; h.back(); throw e; } finally { try { xc.configure = was; } catch { /* nothing to undo */ } }
  if (gone()) { stage.stop(); return null; }
  document.body.classList.add('in-room'); S.renderer = stage.renderer; S.camera = stage.camera; vol = S.vol = createVolume(stage.renderer); vol.set(S.scan); stage.scene.add(shadow); stage.scene.onAfterRender = () => { if (vol && live) vol.render(null, stage.camera); }; // after the camera picture and the shadow, in the same frame
  const awake = () => navigator.wakeLock?.request('screen').catch(() => {}), seen = () => { if (document.hidden) stage.pause?.(); else { awake(); Promise.resolve(stage.resume?.()).catch(() => {}); } }; document.addEventListener('visibilitychange', seen);
  function choose() { // the two buttons while the spot is being picked
    view.placing = true; placed = floating = false; view.tools(); const b = el(`<div style="width:100%;max-width:420px;display:grid;gap:8px"><button class="wide-btn go">${esc(t('rPut'))}</button><button class="wide-btn">${esc(t('rFloat'))}</button></div>`), [put, float] = b.querySelectorAll('button'), end = () => { b.remove(); view.placing = false; placed = true; S.cutter.reset(); S.through = false; view.tools(); h.label(); h.setLook({}); };
    put.addEventListener('click', () => { if (!onSurface) floating = true; end(); }); float.addEventListener('click', () => { const cam = stage.camera; cam.getWorldPosition(A); cam.getWorldDirection(D); D.y = 0; if (D.lengthSq() < 0.01) D.set(0, 0, -1); D.normalize(); pose.p.copy(A).addScaledVector(D, Math.max(0.45, big * 0.5 + 0.32)); pose.p.y = Math.max(big > 1 ? tall / 2 : 0.3, A.y - 0.12); pose.yaw = facing(pose.p) + 0.3; floating = true; end(); }); view.foot.append(b); h.layout();
  }
  api = {
    get reach() { return placed ? reach : undefined; }, get pose() { return pose; }, get shown() { return shown; }, stage, get placed() { return placed; }, get metres() { return metres; }, get pace() { return pace.pace; }, get k() { return pace.k; },
    begin() { S.room = api; live = true; t0 = performance.now(); awake(); h.setLook({}); view.build(); choose(); },
    knifeCm(v) { if (v === undefined) return reach * 100; reach = clamp(v, 5, 60) / 100; return v; },
    move() { S.cutter.reset(); if (S.sel) { S.sel = 0; view.cardBox?.remove(); view.cardBox = null; h.setLook({}); } h.app.sheet.close(true); choose(); },
    drag(dx) { if (placed) pose.yaw += dx * 0.011; },
    pinch(r, dx, dy) { if (!placed) return; const was = pose.s; pose.s = clamp(pose.s * r, 0.1, 8); if (Math.abs(pose.s - 1) < 0.03 && Math.abs(was - 1) < 0.03) pose.s = r > 0.997 && r < 1.003 ? 1 : pose.s; if (!floating) pose.p.y += tall * (pose.s - was) / 2; A.copy(shown.p).applyMatrix4(stage.camera.matrixWorldInverse); const m = Math.max(0.2, -A.z) / (stage.camera.projectionMatrix.elements[5] * innerHeight / 2); D.setFromMatrixColumn(stage.camera.matrixWorld, 0); D.y = 0; pose.p.addScaledVector(D.normalize(), dx * m); if (Math.abs(dy) > 0.2) { pose.p.y -= dy * m; floating = true; } h.label(); },
    trueSize() { const was = pose.s; pose.s = 1; if (!floating) pose.p.y += tall * (1 - was) / 2; h.label(); },
    sizeText: () => !known ? t('rSizeNo') : Math.abs(pose.s - 1) < 0.005 ? `1:1 ${t('rSizeOk').toLowerCase()}` : number(pose.s * 100) + ' %', get resized() { return Math.abs(pose.s - 1) >= 0.005; },
    letGo() { S.cutter.update({ view: viewOf(stage.camera, vol.group) }); }, // forgets how far cutTo had pushed the knife
    cutTo(p) { const c = S.cutter; if (c.locked) c.locked = false; c.update({ view: viewOf(stage.camera, vol.group), reach }); const n = c.plane.n; c.slide(n.dot(c.pivot) - n.dot(p) - c.depth, 1); c.locked = true; },
    stop() { ended = true; live = false; document.removeEventListener('visibilitychange', seen); if (vol) { vol.dispose(); vol = null; } shadow.geometry?.dispose(); try { stage.scene.onAfterRender = () => {}; stage.stop(); } catch (e) { console.warn('room stop', e); } const v = stage.video; v?.srcObject?.getTracks?.().forEach(x => x.stop()); document.getElementById('view').replaceWith(Object.assign(document.createElement('canvas'), { id: 'view' })); },
  };
  return api;
}
