// What makes the model look like a real object: studio light, reflections, film-like tones, and the soft shadow under it.
// Shared by the pages and tools/preview.html, so a screenshot shows what the phone shows.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// room: the model is drawn over a live camera picture. Nothing here ever sets scene.background, so the picture stays as it is.
export function applyLook(renderer, scene, { room = false } = {}) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = room ? 0.84 : 0.78;
  const pm = new THREE.PMREMGenerator(renderer), studio = new RoomEnvironment(renderer), env = pm.fromScene(studio, 0.04);
  studio.dispose?.(); pm.dispose(); scene.environment = env.texture;
  const key = new THREE.DirectionalLight(0xfff1dc, room ? 2.3 : 2.5), rim = new THREE.DirectionalLight(0xe4ecff, 0.95), lights = new THREE.Group();
  key.position.set(-1.6, 2.6, 2.6); rim.position.set(2.2, 1.4, -2.4); lights.add(key, rim); scene.add(lights);
  return { key, rim, dispose() { scene.remove(lights); if (scene.environment === env.texture) scene.environment = null; env.dispose(); } };
}

// A soft round contact shadow, 1 unit across, lying flat. Scale it to the model's width and put it on the surface under it.
export function groundShadow() {
  const n = 128, px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const d = Math.min(1, Math.hypot(x - 63.5, y - 63.5) / 62), a = (1 - d) ** 2 * (1 + 2 * d); px[(y * n + x) * 4 + 3] = Math.round(178 * a * a ** 0.25); }
  const map = new THREE.DataTexture(px, n, n); map.magFilter = map.minFilter = THREE.LinearFilter; map.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = -1; return m;
}
