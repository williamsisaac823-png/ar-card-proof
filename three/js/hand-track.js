// The camera and the hand tracker. Everything stays on the phone: no picture is saved or sent.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14', MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const LINES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
export function createTracker({ small, onLost, onTrouble }) {
  const video = document.createElement('video'); video.playsInline = true; video.muted = true; video.setAttribute('playsinline', ''); const cx = small.getContext('2d', { willReadFrequently: true }); let tracker = null, stream = null, front = true, last = -1, stampAt = 0, light = 128, lightAt = 0, seenAt = 0, lastHand = null, skip = 0, number = 0, mutedAt = 0, bad = 0, mended = 0, mending = false; const stats = { ms: 0, n: 0 };
  let making = null, again = 0, delegate = new URLSearchParams(location.search).get('delegate') === 'cpu' ? ['CPU'] : ['GPU', 'CPU'];
  function ready() { return making ||= (async () => { const V = await import(LIB + '/vision_bundle.mjs' + (again ? '?again=' + again : '')), files = await V.FilesetResolver.forVisionTasks(LIB + '/wasm'); let err; for (const d of delegate) try { tracker = await V.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.45, minHandPresenceConfidence: 0.45, minTrackingConfidence: 0.45 }); stats.by = d; return; } catch (e) { err = e; } throw err; })().catch(e => { making = null; again++; throw e; }); } // a browser may remember that a file failed: the next try asks under a new address
  // the tracker fails on picture after picture (its own graphics may be gone): make a new one, on the processor this time
  function mend() { bad = 0; try { tracker.close(); } catch {} tracker = null; making = null; delegate = ['CPU']; if (mended++) { mended = 0; return onTrouble?.(); } mending = true; ready().catch(() => onTrouble?.()).finally(() => { mending = false; }); }
  const quit = s => s?.getTracks().forEach(t => t.stop());
  // -> true: the camera runs. false: something newer (stop, or another start) came in between, and this camera is off again
  async function start(wantFront = front) {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera'), { name: 'NotFoundError' }); const me = ++number, late = () => me !== number; quit(stream); stream = null; lastHand = null;
    const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: wantFront ? 'user' : { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60, min: 15 } } }).catch(e => { if (e.name === 'OverconstrainedError' && !late()) return navigator.mediaDevices.getUserMedia({ audio: false, video: true }); throw e; });
    if (late()) { quit(got); return false; } stream = got; front = wantFront; last = -1; mutedAt = performance.now(); const eye = got.getVideoTracks()[0]; eye.addEventListener('ended', () => { if (stream === got) onLost?.(); }); eye.addEventListener('mute', () => { mutedAt = performance.now(); });
    video.srcObject = got; try { await video.play(); } catch (e) { if (late()) return false; quit(got); stream = null; throw e; } return !late();
  }
  // back on the page after it was hidden or left. The same camera goes on if it can, because asking for it again may bring up the question for permission
  async function resume() {
    if (!stream) return start(front); const s = stream, eye = s.getVideoTracks()[0]; if (eye.muted && eye.readyState !== 'ended') await new Promise(r => { const t = setTimeout(r, 1200); eye.addEventListener('unmute', () => { clearTimeout(t); r(); }, { once: true }); }); if (s !== stream) return !!stream;
    if (eye.muted || eye.readyState === 'ended') return start(front); try { await video.play(); return true; } catch { return s === stream ? start(front) : !!stream; }
  }
  function stop() { number++; quit(stream); stream = null; video.srcObject = null; cx.clearRect(0, 0, small.width, small.height); lastHand = null; }
  // one look, when the camera has a new picture. -> undefined: nothing new; null: no hand; else the hand
  function read(now) {
    if (!stream || video.readyState < 2 || !video.videoWidth || video.currentTime === last) return undefined; if (stats.ms > 30 && ++skip % 2) return undefined; last = video.currentTime; const vw = video.videoWidth, vh = video.videoHeight; paint(vw, vh, now); if (!tracker) return undefined; const t0 = performance.now(); stampAt = Math.max(stampAt + 1, Math.round(now)); let r; try { r = tracker.detectForVideo(video, stampAt); } catch (e) { stats.trouble = String(e).slice(0, 120); if (++bad >= 10) mend(); return undefined; } bad = 0;
    stats.ms += (performance.now() - t0 - stats.ms) * 0.1; stats.n++; const lm = r.landmarks?.[0], w = r.worldLandmarks?.[0], h = (r.handednesses || r.handedness)?.[0]?.[0]; if (lm) lines(lm); if (!lm || !w) return null; seenAt = now;
    return lastHand = { world: w, screen: lm, label: h?.categoryName, score: h?.score, ratio: vw / vh };
  }
  // the small picture: like a mirror for the selfie camera. It is drawn before the search, so that it goes on when the search fails
  const mirror = () => { if (front) { cx.translate(small.width, 0); cx.scale(-1, 1); } };
  function paint(vw, vh, now) {
    const W = small.width, H = Math.round(W * vh / vw); if (small.height !== H) { small.height = H; small.style.aspectRatio = `${vw}/${vh}`; } cx.save(); mirror(); cx.drawImage(video, 0, 0, W, H); cx.restore(); if (now - lightAt > 500) { lightAt = now; try { const d = cx.getImageData(0, 0, W, H).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 164) { s += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; n++; } light = s / n; } catch {} }
  }
  // the tracker's lines over it
  function lines(lm) {
    const W = small.width, H = small.height; cx.save(); mirror(); cx.lineCap = 'round'; for (const [w, c] of [[5, '#0d1b2acc'], [2.4, '#d9e8f2']]) { cx.lineWidth = w; cx.strokeStyle = c; cx.beginPath(); for (const [a, b] of LINES) { cx.moveTo(lm[a].x * W, lm[a].y * H); cx.lineTo(lm[b].x * W, lm[b].y * H); } cx.stroke(); } cx.fillStyle = '#ff5a3c'; for (const i of [4, 8, 12, 16, 20]) { cx.beginPath(); cx.arc(lm[i].x * W, lm[i].y * H, 3.4, 0, 7); cx.fill(); } cx.restore();
  }
  return { ready, start, stop, resume, read, video, stats, get front() { return front; }, get on() { return !!stream && stream.getVideoTracks()[0].readyState !== 'ended'; }, get mending() { return mending; }, /* a call, or another app, has the camera: the picture stands still */ get paused() { return !!stream?.getVideoTracks()[0].muted && performance.now() - mutedAt > 600; }, get light() { return light; }, get seenAt() { return seenAt; }, get lastHand() { return lastHand; } };
}
// What to do when no hand is found, told from the light and from where the hand was last. Pure.
export function advice({ light = 128, hand = null, ever = false } = {}) {
  if (light < 38) return ['Too dark to see your hand', 'Turn on a light, or face a window.'];
  if (hand) { const x = hand.screen.map(p => p.x), y = hand.screen.map(p => p.y), w = Math.max(...x) - Math.min(...x), h = Math.max(...y) - Math.min(...y), out = Math.min(...x) < 0.02 || Math.max(...x) > 0.98 || Math.min(...y) < 0.02 || Math.max(...y) > 0.98; if (Math.max(w, h) > 0.85) return ['Too close', 'Move your hand back, about as far as your elbow.']; if (out) return ['Your hand left the picture', 'Bring it back to the middle of the small picture.']; if (Math.max(w, h) < 0.13) return ['Too far away', 'Bring your hand closer.']; }
  return ever ? ['Lost your hand', 'Hold it up again, fingers apart, palm or back to the camera.'] : ['Show your whole hand', 'Hold it up an arm’s length away, fingers apart.'];
}
export const outside = hand => { const o = hand.screen.filter(p => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1).length; return o > 2; };
