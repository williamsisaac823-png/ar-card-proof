// Finds hands in the camera picture (MediaPipe, on the phone itself: no picture leaves it) and hands them to
// gestures.js in page pixels and metres, already mirrored for a selfie view.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export async function createHandTracker() {
  const { FilesetResolver, HandLandmarker } = await import(LIB + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
  const make = delegate => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.55, minHandPresenceConfidence: 0.55, minTrackingConfidence: 0.55 });
  let lm; try { lm = await make('GPU'); } catch { lm = await make('CPU'); }
  let lastTime = -1, lastStamp = 0;
  return {
    // null = no new picture since last time
    detect(video, now, mirrored) {
      if (!video || !video.videoWidth || video.currentTime === lastTime) return null;
      lastTime = video.currentTime; lastStamp = Math.max(lastStamp + 1, Math.round(now));
      const r = lm.detectForVideo(video, lastStamp);
      const W = innerWidth, H = innerHeight, k = Math.max(W / video.videoWidth, H / video.videoHeight), vw = video.videoWidth * k, vh = video.videoHeight * k, ox = (W - vw) / 2, oy = (H - vh) / 2;
      return r.landmarks.map((L, i) => ({
        score: (r.handednesses?.[i] || r.handedness?.[i])?.[0]?.score ?? 1,
        screen: L.map(p => ({ x: mirrored ? W - (ox + p.x * vw) : ox + p.x * vw, y: oy + p.y * vh })),
        world: r.worldLandmarks[i].map(p => ({ x: mirrored ? -p.x : p.x, y: p.y, z: p.z })),
      }));
    },
    close() { lm.close(); },
  };
}
