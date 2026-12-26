// Picking a point on 200,000 triangles, up to 17 times per pinch: skip whole runs of triangles whose box the ray misses. Used by specimen.js (the bones) and dressed.js (the people and the heart).
import * as THREE from 'three';

const RUN = 96, inv = new THREE.Matrix4(), ray = new THREE.Ray(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), hitAt = new THREE.Vector3();
export function quickPick(mesh) {
  const g = mesh.geometry, p = g.attributes.position, idx = g.index.array, n = Math.ceil(idx.length / (RUN * 3)), box = new Float32Array(n * 6);
  for (let r = 0; r < n; r++) { let a = 1e9, b = 1e9, c = 1e9, d = -1e9, e = -1e9, f = -1e9; for (let i = r * RUN * 3, z = Math.min(idx.length, i + RUN * 3); i < z; i++) { const v = idx[i], x = p.getX(v), y = p.getY(v), w = p.getZ(v); if (x < a) a = x; if (x > d) d = x; if (y < b) b = y; if (y > e) e = y; if (w < c) c = w; if (w > f) f = w; } box.set([a, b, c, d, e, f], r * 6); }
  mesh.raycast = (rc, hits) => {
    inv.copy(mesh.matrixWorld).invert(); ray.copy(rc.ray).applyMatrix4(inv); const o = ray.origin, q = ray.direction, ix = 1 / q.x, iy = 1 / q.y, iz = 1 / q.z; let best = Infinity, bi = -1; const at = new THREE.Vector3();
    for (let r = 0; r < n; r++) {
      const k = r * 6, x0 = (box[k] - o.x) * ix, x1 = (box[k + 3] - o.x) * ix, y0 = (box[k + 1] - o.y) * iy, y1 = (box[k + 4] - o.y) * iy, z0 = (box[k + 2] - o.z) * iz, z1 = (box[k + 5] - o.z) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)); if (far < Math.max(0, near)) continue;
      for (let i = r * RUN * 3, z = Math.min(idx.length, i + RUN * 3); i < z; i += 3) { if (!ray.intersectTriangle(va.fromBufferAttribute(p, idx[i]), vb.fromBufferAttribute(p, idx[i + 1]), vc.fromBufferAttribute(p, idx[i + 2]), true, hitAt)) continue; const d = hitAt.distanceToSquared(o); if (d < best) { best = d; bi = i / 3; at.copy(hitAt); } }
    }
    if (bi < 0) return; const point = at.applyMatrix4(mesh.matrixWorld), distance = rc.ray.origin.distanceTo(point); if (distance >= rc.near && distance <= rc.far) hits.push({ distance, point, object: mesh, faceIndex: bi });
  };
}
