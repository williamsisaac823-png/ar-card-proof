// Where the tracker's hands are on the page. The tracker gives each point as a fraction of the camera picture (0 to 1).
// The page shows that picture scaled to cover the screen, centred, and flipped like a mirror for the selfie camera.
// Sums only, no camera: the tests push recorded hands through exactly what the phone runs.
const outside = p => p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1;

export function toPage(result, { W, H, vw, vh, mirrored }) {
  const k = Math.max(W / vw, H / vh), w = vw * k, h = vh * k, ox = (W - w) / 2, oy = (H - h) / 2;
  return (result.landmarks || []).map((L, i) => ({
    score: (result.handednesses?.[i] || result.handedness?.[i])?.[0]?.score ?? 1,
    clipped: outside(L[4]) || outside(L[8]), // a fingertip outside the picture is the tracker's guess, not something it saw
    screen: L.map(p => ({ x: mirrored ? W - (ox + p.x * w) : ox + p.x * w, y: oy + p.y * h })),
    world: result.worldLandmarks[i].map(p => ({ x: mirrored ? -p.x : p.x, y: p.y, z: p.z })),
  }));
}
