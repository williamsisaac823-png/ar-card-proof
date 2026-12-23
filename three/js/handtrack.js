// Finds hands in the camera picture (MediaPipe, on the phone itself: no picture leaves it) and hands them to
// gestures.js in page pixels and metres, already mirrored for a selfie view (handmap.js does the sums).
import { toPage } from './handmap.js';
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// delegate: 'CPU' skips the graphics chip (add ?delegate=cpu to the address if hands are slow to start on a phone)
export async function createHandTracker({ delegate } = {}) {
  const { FilesetResolver, HandLandmarker } = await import(LIB + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(LIB + '/wasm');
  const make = d => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: d }, runningMode: 'VIDEO', numHands: 2 });
  let lm; try { lm = await make(delegate === 'CPU' ? 'CPU' : 'GPU'); } catch { lm = await make('CPU'); }
  let lastTime = -1, lastStamp = 0;
  return {
    // null = no new picture since last time
    detect(video, now, mirrored) {
      if (!video || !video.videoWidth || video.currentTime === lastTime) return null;
      lastTime = video.currentTime; lastStamp = Math.max(lastStamp + 1, Math.round(now));
      return toPage(lm.detectForVideo(video, lastStamp), { W: innerWidth, H: innerHeight, vw: video.videoWidth, vh: video.videoHeight, mirrored });
    },
    close() { lm.close(); },
  };
}
