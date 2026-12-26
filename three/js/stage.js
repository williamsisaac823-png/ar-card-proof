// Two places the model can live. Both answer to the same small interface:
//   { kind, scene, camera, renderer, canvas, video, mirrored, room, stop() }  and call onFrame(dt, now) every frame. room: drawn over a camera picture.
// flat: our own scene over the selfie camera, or over a plain backdrop when there is no camera.
// room: the 8th Wall XR engine works out where the phone is, so the model stays put while you walk.
import * as THREE from 'three';
import { applyLook } from './look.js'; // studio light, reflections and film-like tones: the same on every page

// Quality, from the Settings sheet: the most picture points drawn for one point of the screen. 0 fast, 1 balanced (as it always was), 2 smooth.
export const sharp = q => q === 0 ? 1 : Math.min(devicePixelRatio, q === 2 ? 3 : 2);

export async function openCamera(facing) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera here'), { kind: 'nocamera' });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } });
  const video = document.createElement('video');
  video.playsInline = true; video.muted = true; video.srcObject = stream;
  // Kept in the page (tiny, invisible): Safari stops feeding frames to a video that is not in the document.
  video.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:0;top:0';
  document.body.append(video);
  const close = () => { stream.getTracks().forEach(t => t.stop()); video.srcObject = null; video.remove(); };
  try { await video.play(); } catch (e) { close(); throw e; }
  return { video, close, dead: () => stream.getVideoTracks().every(t => t.readyState === 'ended') };
}

// lens: the page itself magnifies and slides the picture (the Viewer), so the stage leaves the camera's zoom and offset alone.
// onFrame may answer false: nothing changed, so nothing is drawn and the phone stays cool.
export async function flatStage({ canvas, backdrop, withCamera, onFrame, lens = false, quality = 1 }) {
  let cam = withCamera ? await openCamera('user') : null; // first, so a refused camera leaves nothing behind
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(sharp(quality));
  const scene = new THREE.Scene(); let look = applyLook(renderer, scene, { room: !!cam }), gone = false;
  const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 60);
  const bg = backdrop.getContext('2d');
  const stage = { kind: 'flat', scene, camera, renderer, canvas, video: cam?.video || null, mirrored: !!cam, room: !!cam, covered: 0, lens };
  // A phone may take the graphics memory away: the picture is gone, and the page says so (onLost). When it gives it back, the picture comes again. The reflections live only there, so they are made again.
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!gone) stage.onLost?.(); });
  canvas.addEventListener('webglcontextrestored', () => { if (gone) return; look.dispose(); look = applyLook(renderer, scene, { room: !!cam }); stage.onRestore?.(); });
  let shift = 0; // and shrinks to fit what is left
  const fit = () => { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.position.set(0, 0, 3.2); camera.updateProjectionMatrix(); const r = Math.min(devicePixelRatio, 1.5); backdrop.width = w * r; backdrop.height = h * r; };
  fit(); addEventListener('resize', fit);
  stage.setQuality = q => { if (q === quality || gone) return; quality = q; renderer.setPixelRatio(sharp(q)); fit(); }; // live; the page draws one new picture
  let last = performance.now();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    const v = stage.video;
    if (v && v.videoWidth) {
      const W = backdrop.width, H = backdrop.height, k = Math.max(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k;
      bg.setTransform(-1, 0, 0, 1, W, 0); bg.drawImage(v, (W - w) / 2, (H - h) / 2, w, h); // mirrored, like a mirror
    }
    if (!lens) { // the model slides up when a note covers the bottom of the screen
      const f = 1 - Math.exp(-dt / 0.12), free = innerHeight - 64 - stage.covered; shift += ((stage.covered ? stage.covered / 2 - 32 : 0) - shift) * f;
      const z = camera.zoom + ((stage.covered ? Math.min(1, free / innerHeight * 1.45) : 1) - camera.zoom) * f; if (Math.abs(z - camera.zoom) > 1e-4) { camera.zoom = z; camera.updateProjectionMatrix(); }
      if (Math.abs(shift) > 0.5) camera.setViewOffset(innerWidth, innerHeight, 0, shift, innerWidth, innerHeight); else if (camera.view?.enabled) camera.clearViewOffset();
    }
    if (onFrame(dt, now) !== false) renderer.render(scene, camera);
  });
  stage.stop = () => { gone = true; renderer.setAnimationLoop(null); removeEventListener('resize', fit); cam?.close(); look.dispose(); renderer.dispose(); renderer.forceContextLoss(); }; // Safari allows few live 3D canvases
  stage.pause = () => {}; stage.resume = async () => { if (!cam) return; if (cam.dead()) { cam.close(); cam = await openCamera('user'); stage.video = cam.video; } else await cam.video.play(); };
  return stage;
}

// Safari only shows its motion question from inside a tap, so this must be the first thing the Start button does.
export async function askMotion() {
  for (const E of [window.DeviceMotionEvent, window.DeviceOrientationEvent]) {
    if (E && typeof E.requestPermission === 'function') {
      const a = await E.requestPermission();
      if (a !== 'granted') throw Object.assign(new Error('motion refused'), { kind: 'motion' });
    }
  }
}

const engine = () => window.XR8 ? Promise.resolve(window.XR8) : new Promise((ok, no) => {
  const t = setTimeout(() => no(Object.assign(new Error('the room tracker did not load'), { kind: 'engine' })), 30000);
  addEventListener('xrloaded', () => { clearTimeout(t); ok(window.XR8); }, { once: true });
});

// metres: a person who stands on the floor in true size needs real metres. Asked for them, the engine first wants the phone moved a little (it says LIMITED until it knows).
// Without, it counts in its own units, with the phone 1.6 above the floor at the start: near enough for the cards, which are sized by eye.
export async function roomStage({ canvas, onFrame, onStatus, quality = 1, metres = false }) {
  const XR8 = await engine();
  window.THREE = { ...THREE }; // the engine builds its scene with the page's three.js
  if (XR8.loadChunk) await XR8.loadChunk('slam');
  const fit = () => { const r = sharp(quality); canvas.width = Math.round(innerWidth * r); canvas.height = Math.round(innerHeight * r); };
  fit(); addEventListener('resize', fit);
  const stage = { kind: 'room', canvas, video: null, mirrored: false, room: true, metres, tracking: 'INITIALIZING', setQuality(q) { if (q === quality) return; quality = q; fit(); } };
  XR8.XrController.configure({ disableWorldTracking: false, scale: metres ? 'absolute' : 'responsive' });
  let last = performance.now(), look = null;
  await new Promise((ok, no) => {
    const fail = (kind, e) => no(Object.assign(e instanceof Error ? e : new Error(String(e?.message || e || kind)), { kind }));
    XR8.clearCameraPipelineModules();
    XR8.addCameraPipelineModules([
      XR8.GlTextureRenderer.pipelineModule(), XR8.Threejs.pipelineModule(), XR8.XrController.pipelineModule(),
      {
        name: 'ar-cards',
        listeners: [{ event: 'reality.trackingstatus', process: ({ detail }) => { stage.tracking = detail.status === 'NORMAL' ? 'NORMAL' : (detail.reason || 'LIMITED'); onStatus(stage.tracking); } }],
        onCameraStatusChange: ({ status, video }) => { if (video) stage.video = video; if (status === 'failed') fail('camera'); },
        onStart: () => {
          const { scene, camera, renderer } = XR8.Threejs.xrScene();
          Object.assign(stage, { scene, camera, renderer }); look = applyLook(renderer, scene, { room: true });
          camera.position.set(0, 1.6, 0); // the floor or table is y = 0
          XR8.XrController.updateCameraProjectionMatrix({ origin: camera.position, facing: camera.quaternion });
          ok();
        },
        onUpdate: () => { if (!stage.camera) return; const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; onFrame(dt, now); },
        onException: e => { console.error('room tracker', e); fail('engine', e); stage.tracking = 'ERROR'; onStatus('ERROR'); },
      },
    ]);
    XR8.run({ canvas, allowedDevices: XR8.XrConfig.device()[new URLSearchParams(location.search).has('anydevice') ? 'ANY' : 'MOBILE_AND_HEADSETS'] });
  }).catch(e => { try { XR8.stop(); } catch {} removeEventListener('resize', fit); throw e; });
  // Height of whatever is in the middle of the picture: a table above the floor, say. Median of recent hits, so one stray point does not matter.
  const seen = []; stage.surfaceHeight = now => {
    try { for (const h of XR8.XrController.hitTest(0.5, 0.5, ['FEATURE_POINT'])) if (h.position && Number.isFinite(h.position.y)) seen.push({ t: now, y: h.position.y }); } catch {}
    while (seen.length && (now - seen[0].t > 900 || seen.length > 90)) seen.shift();
    if (seen.length < 6) return 0; const y = seen.map(s => s.y).sort((a, b) => a - b)[seen.length >> 1]; return y > 0.12 && y < stage.camera.position.y - 0.15 ? y : 0;
  };
  stage.pause = () => { if (!XR8.isPaused?.()) XR8.pause(); }; stage.resume = async () => { if (XR8.isPaused?.()) XR8.resume(); await stage.video?.play?.(); };
  stage.recenter = () => XR8.XrController.recenter();
  let gone = false; canvas.addEventListener('webglcontextlost', () => { if (!gone) stage.onLost?.(); }); // (here the engine draws the camera picture as well: it does not come back by itself)
  stage.stop = () => { gone = true; removeEventListener('resize', fit); look?.dispose(); XR8.stop(); XR8.clearCameraPipelineModules(); };
  return stage;
}
