// PROTOTYPE - throwaway.
export const SKULL = 'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/ScatteringSkull/glTF-Binary/ScatteringSkull.glb';
// The sample skull's glass-like material renders black without an environment: swap in plain bone.
export function bone(THREE, g){ g.traverse(o=>{ if(o.isMesh){ const m=o.material; o.material=new THREE.MeshStandardMaterial({color:0xe6d9b8,roughness:.75,metalness:0,normalMap:m.normalMap||null,map:m.map||null,aoMap:m.aoMap||null}); } }); return g; }
