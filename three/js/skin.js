// Living skin, wet eyes, soft hair and cloth, and the studio light they stand in. Nothing here comes from a file: the surroundings, the pores,
// the shade under the lids and the shadow under the feet are all worked out when a person is loaded.
//
//   const light = studioLight(renderer, scene, { strength: 1, room: false });   light.dispose();
//       soft studio surroundings, a warm key lamp from the upper left, a cool fill, a rim from behind, and film-like tones. room: true over a camera picture.
//   const p = dressPerson(gltf.scene, { tone: 'medium', quality: 1, who: 'man' });
//       turns the GLB's materials (known by name: skin, skin_head, eye, cornea, lashes, brows, hair, cloth) into living ones, one per mesh.
//   const h = dressOrgan(gltf.scene, { quality: 1 });
//       the same light for an organ on its own (the heart): soft shadows in its chambers, a wet coat, light through thin leaflets. h.quality, h.tint, h.dispose as below.
//   p.tone('light' | 'medium' | 'dark');  p.quality(0 | 1 | 2);  p.tint(mesh or node name, colour, 0..1);  p.ready (a promise: the pictures of the tone are in);  p.dispose();
//
// For the page:
// - Clipping planes: set renderer.localClippingEnabled = true and material.clippingPlanes on every material as usual. The shadows ignore the cut on purpose (clipShadows stays false here): the skin that
//   is left looks exactly as before, and a moving knife costs nothing extra. So cut faces should have receiveShadow = false, or the part that was taken away shades them.
// - Marking a region: p.tint('knee', '#ff5a3c', 1), or colour and emissive on that mesh's own material, as the bone cards do.
// - Leave transparent, depthWrite and opacity of the _context meshes alone (cornea, hair, lashes need theirs).
// - The meshes called _context_ground and _context_hair_soft are extras made here (userData.extra); they never answer a raycaster.
// - renderOrder of the solid parts is set here before every picture (nearest first, all below 0). A part that has a renderOrder of its own before it is dressed is left alone.
// - Several GLBs, turned, scaled or placed anywhere: fine. Sizes in millimetres are worked out from the scale of the scene.
import * as THREE from 'three';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------------------------------------------------------------------------------------------------------------------------
// The studio. Every lamp is written once, as a function of direction. The reflections on skin, hair and cloth read it from a small blurred
// copy; the wet eye asks the function itself, so its highlight has a clean edge however close you go.
// ---------------------------------------------------------------------------------------------------------------------------
const KEY = V3(-0.60, 0.60, 0.72).normalize(), RIM = V3(0.60, 0.52, -0.92).normalize();
const STUDIO = /* glsl */`
float softbox( vec3 d, vec3 c, vec2 size, float edge ) { // a lamp with a flat face, seen from the person: c = its middle, size = half its width and height (tangent of the angle)
  float z = dot( d, c ); if ( z <= 0.0 ) return 0.0; vec3 u = normalize( cross( vec3( 0.0, 1.0, 0.0 ), c ) ), v = cross( c, u ); vec2 p = abs( vec2( dot( d, u ), dot( d, v ) ) / z );
  vec2 q = 1.0 - smoothstep( size - edge, size + edge, p ); return q.x * q.y;
}
vec3 studio( vec3 d, float lamps, float edge ) { // lamps: 0 = without the key and the rim, which are real lights with shadows
  vec3 c = mix( vec3( 0.060, 0.052, 0.050 ), vec3( 0.085, 0.105, 0.135 ), smoothstep( -0.7, 0.9, d.y ) );                     // the dark room, a little warmer below
  c += vec3( 0.27, 0.185, 0.135 ) * smoothstep( -0.15, -0.95, d.y );                                                      // light coming back from the floor
  c += vec3( 0.74, 0.70, 0.70 ) * 1.12 * softbox( d, normalize( vec3( 0.86, 0.12, 0.62 ) ), vec2( 0.80, 1.0 ), 0.34 );     // fill: big, nearly neutral, from the right
  c += vec3( 1.00, 0.97, 0.94 ) * 1.5 * softbox( d, normalize( vec3( 0.0, 1.0, 0.12 ) ), vec2( 0.75, 0.5 ), 0.25 );        // overhead, for the hair and the shoulders
  c += vec3( 1.00, 0.86, 0.72 ) * 2.6 * softbox( d, normalize( vec3( -0.80, 0.24, -0.62 ) ), vec2( 0.20, 0.95 ), 0.10 );   // a narrow warm strip behind, on the key's side
  if ( lamps > 0.0 ) {
    c += vec3( 1.00, 0.93, 0.84 ) * 17.0 * lamps * softbox( d, vec3( ${KEY.toArray().map(x => x.toFixed(5)).join(', ')} ), vec2( 0.30, 0.38 ), edge );
    c += vec3( 0.86, 0.93, 1.00 ) * 12.0 * lamps * softbox( d, vec3( ${RIM.toArray().map(x => x.toFixed(5)).join(', ')} ), vec2( 0.20, 0.60 ), edge );
  }
  return c;
}`;

// Film-like tones. Each colour bends over softly near white, and part of the bend is taken from the brightest colour alone, so bright skin stays skin
// instead of going grey or yellow. Dark parts keep a little more colour than three's own curves leave them.
const TONES = /* glsl */`vec3 filmCurve( vec3 x ) { return x * ( 1.85 * x + 0.13 ) / ( x * ( 1.75 * x + 0.62 ) + 0.115 ); }
vec3 CustomToneMapping( vec3 color ) {
  color = max( color * toneMappingExposure, vec3( 0.0 ) ); float m = max( max( color.r, color.g ), max( color.b, 1e-5 ) );
  vec3 each = filmCurve( color ), whole = color * ( filmCurve( vec3( m ) ).r / m ); return clamp( mix( each, whole, 0.38 ), 0.0, 1.0 );
}`;
function installTones() { const k = 'tonemapping_pars_fragment', was = 'vec3 CustomToneMapping( vec3 color ) { return color; }'; if (THREE.ShaderChunk[k].includes(was)) THREE.ShaderChunk[k] = THREE.ShaderChunk[k].replace(was, TONES); }

function surroundings(renderer) {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(10, 48, 32), m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, toneMapped: false, vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: `varying vec3 vD; ${STUDIO} void main() { gl_FragColor = vec4( studio( normalize( vD ), 0.0, 0.1 ), 1.0 ); }` });
  s.add(new THREE.Mesh(g, m)); const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(s, 0, 0.1, 50); pm.dispose(); g.dispose(); m.dispose(); return env;
}

// The same surroundings as nine numbers per colour: how much soft light a matt surface gets, facing any way, without looking anything up.
const SKY = { value: Array.from({ length: 9 }, (_, i) => V3().setScalar(i ? 0 : 0.7)) };
function sky(renderer) {
  const W = 64, H = 32, t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }), s = new THREE.Scene(), g = new THREE.PlaneGeometry(2, 2), px = new Uint8Array(W * H * 4), was = renderer.getRenderTarget(), out = Array.from({ length: 9 }, () => [0, 0, 0]);
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 vP; void main() { vP = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: `varying vec2 vP; ${STUDIO} void main() { float a = vP.x * 6.2831853, t = vP.y * 3.14159265; gl_FragColor = vec4( studio( vec3( sin( t ) * cos( a ), cos( t ), sin( t ) * sin( a ) ), 0.0, 0.1 ) / 3.0, 1.0 ); }` });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; s.add(q); renderer.setRenderTarget(t); renderer.render(s, new THREE.Camera()); renderer.readRenderTargetPixels(t, 0, 0, W, H, px); renderer.setRenderTarget(was); t.dispose(); g.dispose(); m.dispose();
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = (i + 0.5) / W * 2 * Math.PI, e = (j + 0.5) / H * Math.PI, x = Math.sin(e) * Math.cos(a), y = Math.cos(e), z = Math.sin(e) * Math.sin(a), w = Math.sin(e) * 2 * Math.PI * Math.PI / (W * H) * 3 / 255, o = (j * W + i) * 4;
    [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)].forEach((b, k) => { for (let c = 0; c < 3; c++) out[k][c] += px[o + c] * w * b; }); }
  out.forEach((v, k) => SKY.value[k].fromArray(v));
}

const people = new Set(), LAMP = 0.30; // LAMP: how wide the key looks from the person; wide = soft shadows
function depthPicture(size, compare = THREE.LessEqualCompare) { const t = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); t.compareFunction = compare; t.minFilter = t.magFilter = THREE.LinearFilter; return t; }
const NOTHING = depthPicture(1, THREE.AlwaysCompare); // stands in where no lamp has drawn a shadow picture: nothing is in the way
function shadowPicture(l) { const n = l.shadow.mapSize.x, t = new THREE.WebGLRenderTarget(n, n, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depthPicture(n) }); t.texture.name = `${l.name}.shadowMap`; return t; }

export function studioLight(renderer, scene, { strength = 1, room = false } = {}) {
  installTones(); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 0.56 * strength;
  const shadowsWere = renderer.shadowMap.enabled; renderer.shadowMap.enabled = true;
  const env = surroundings(renderer), g = new THREE.Group(); sky(renderer); scene.environment = env.texture; g.name = 'studio light';
  const key = new THREE.DirectionalLight(new THREE.Color(1.0, 0.92, 0.83), 5.0), rim = new THREE.DirectionalLight(new THREE.Color(0.82, 0.91, 1.0), 6.0);
  key.name = 'key'; rim.name = 'rim'; key.position.copy(KEY); rim.position.copy(RIM); g.add(key, key.target, rim, rim.target); scene.add(g);
  for (const l of [key, rim]) { l.shadow.mapSize.setScalar(l === key ? 1536 : 1024); l.shadow.autoUpdate = false; l.shadow.camera.near = 0; }
  const chained = scene.onBeforeRender, last = new Float64Array(64), next = new Float64Array(64), M = new THREE.Matrix4(), box = new THREE.Box3(), c = V3(), p = V3(), q = V3(), r = V3(), u = V3(), v = V3(), look = V3();

  // Before every picture: the two shadow pictures are laid over exactly what the camera sees of the person, so a close look at a nose gets a sharp
  // nose shadow and not a blurry cut-out of one for the whole body. They are only drawn again when something has moved.
  function before(R, S, cam) {
    chained?.apply(scene, arguments); const mine = [...people].filter(x => x.inScene(scene)); const on = mine.length > 0 && !scene.overrideMaterial;
    if (key.castShadow !== on) key.castShadow = rim.castShadow = on; if (!on) return;
    let n = 0; const mix = a => { for (let i = 0; i < a.length; i++) { next[n % 64] = next[n % 64] * 1.000173 + a[i] * (1 + (n % 7) * 0.31); n++; } }; next.fill(0);
    box.makeEmpty(); let scale = 1; for (const x of mine) { box.union(x.worldBox()); scale = x.scale; mix(x.root.matrixWorld.elements); mix([x.version, x.seen()]); }
    box.getCenter(c); const all = box.getSize(p).length() / 2; mix(cam.matrixWorld.elements); mix(cam.projectionMatrix.elements);
    // the corners of what is in view, between the front and the back of the person
    cam.getWorldDirection(look); for (const x of mine) x.arrange(look); const at = q.copy(c).sub(p.setFromMatrixPosition(cam.matrixWorld)).dot(look), deep = Math.min(all, box.getSize(p).x + p.z), pts = []; M.copy(cam.projectionMatrix).invert();
    for (const z of [at - deep * 0.5, at + deep * 0.5]) for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const f = r.set(x, y, 0.5).applyMatrix4(M).applyMatrix4(cam.matrixWorld), o = p.setFromMatrixPosition(cam.matrixWorld); f.sub(o); const k = Math.max(z, 1e-3) / Math.max(1e-6, f.dot(look)); pts.push(o.clone().addScaledVector(f, k)); }
    const fine = mine.some(x => x.quality > 1) ? 2048 : 1536; if (key.shadow.mapSize.x !== fine) { key.shadow.mapSize.setScalar(fine); key.shadow.map?.dispose(); key.shadow.map = null; }
    for (const l of [key, rim]) if (!l.shadow.map) { l.shadow.map = shadowPicture(l); last.fill(0); }
    for (const x of mine) x.uniforms.uDepth.value = [key.shadow.map.depthTexture, rim.shadow.map.depthTexture];
    for (const l of [key, rim]) {
      const d = l === key ? KEY : RIM; u.set(0, 1, 0).cross(d).normalize(); v.copy(d).cross(u); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const P of pts) { const x = P.dot(u), y = P.dot(v); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const cx = c.dot(u), cy = c.dot(v); x0 = clamp(x0, cx - all, cx + all); x1 = clamp(x1, cx - all, cx + all); y0 = clamp(y0, cy - all, cy + all); y1 = clamp(y1, cy - all, cy + all);
      const half = clamp(Math.max(x1 - x0, y1 - y0) / 2 + 0.03 * scale, 0.05 * scale, all * 1.02), step = 2 * half / l.shadow.mapSize.x, mx = Math.round((x0 + x1) / 2 / step) * step, my = Math.round((y0 + y1) / 2 / step) * step; // moved in whole dots, so edges do not crawl
      const mid = q.set(0, 0, 0).addScaledVector(u, mx).addScaledVector(v, my).addScaledVector(d, c.dot(d)), S = l.shadow.camera, far = all * 2.1;
      l.target.position.copy(mid); l.position.copy(mid).addScaledVector(d, all * 1.05); l.target.updateMatrixWorld(); l.updateMatrixWorld(); S.left = S.bottom = -half; S.right = S.top = half; S.near = 0; S.far = far; S.updateProjectionMatrix(); l.shadow.normalBias = 0.0016 * scale;
      for (const x of mine) (l === key ? x.uniforms.uKeyShade : x.uniforms.uRimShade).value.set(scale / (2 * half), scale / far, LAMP, 1.2 * step / scale);
    }
    let same = true; for (let i = 0; i < 64; i++) if (next[i] !== last[i]) { same = false; break; } if (!same) { key.shadow.needsUpdate = rim.shadow.needsUpdate = true; last.set(next); }
    for (const x of mine) if (x.floor) x.floor.material.uniforms.uMap.value = x.floor.userData.floors[room ? 1 : 0];
  }
  scene.onBeforeRender = before;
  return { key, rim, env: env.texture, dispose() { if (scene.onBeforeRender === before) scene.onBeforeRender = chained; scene.remove(g); if (scene.environment === env.texture) scene.environment = null; env.dispose(); for (const x of people) if (x.uniforms.uDepth.value[0] === key.shadow.map?.depthTexture) x.uniforms.uDepth.value = [NOTHING, NOTHING]; key.shadow.map?.dispose(); rim.shadow.map?.dispose(); key.dispose(); rim.dispose(); renderer.shadowMap.enabled = shadowsWere; } };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Pieces of drawing code that skin, eyes, hair and cloth share
// ---------------------------------------------------------------------------------------------------------------------------
const LIB = /* glsl */`
uniform vec4 uKeyShade, uRimShade; // shadow picture: how much of it one metre is, how much of its depth one metre is, width of the lamp, smallest blur in metres
uniform vec3 uSky[ 9 ]; vec3 skyLight( vec3 n ) { return shGetIrradianceAt( inverseTransformDirection( n, viewMatrix ), uSky ) * RECIPROCAL_PI; }
float corner4() { vec2 o = mod( floor( gl_FragCoord.xy ), 2.0 ); return o.x + o.y * 2.0; }
float block4() { vec2 o = mod( floor( gl_FragCoord.xy * 0.5 ), 2.0 ); return abs( o.x * 3.0 - o.y * 2.0 ); } // which of four neighbouring blocks: 0 3 / 2 1
float quadTurn() { return corner4() * 1.5707963; } // the four dots of a little block look in four different directions, the same way in every block: no speckle ...
// ... and they share what they found. Many graphics cards work out dFdx and dFdy from one row and one column of the block only, so a plain "half a step to the
// neighbour" goes wrong in one of the four. Here each looks at values that are zero in every other dot, which gives the neighbours themselves, on any card.
float quadMean( float s ) { vec2 o = mod( floor( gl_FragCoord.xy ), 2.0 ); vec4 m = vec4( 1.0 - o, o ) * s; vec2 x = abs( dFdx( m.xz ) ), y = abs( dFdy( m.yw ) ); return ( x.x + x.y + y.x + y.y ) * 0.25; } // for numbers from 0 up
vec2 quadMean2( vec2 s ) { vec2 o = mod( floor( gl_FragCoord.xy ), 2.0 ); vec4 x = abs( dFdx( vec4( s * ( 1.0 - o.x ), s * o.x ) ) ), y = abs( dFdy( vec4( s * ( 1.0 - o.y ), s * o.y ) ) ); return ( x.xy + x.zw + y.xy + y.zw ) * 0.25; }
vec3 ramp( vec3 x, vec3 s ) { vec3 a = max( x + 2.0 * s, 0.0 ); return mix( a * a / ( 8.0 * s ), x, step( 2.0 * s, x ) ); } // light falling off round an edge, softened by s
float ramp1( float x, float s ) { float a = max( x + 2.0 * s, 0.0 ); return x > 2.0 * s ? x : a * a / ( 8.0 * s ); }
float shine( vec3 n, vec3 l, vec3 v, float r ) { vec3 h = normalize( l + v ); float nh = saturate( dot( n, h ) ), lh = saturate( dot( l, h ) ), a = r * r, a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0; return a2 / ( 4.0 * PI * d * d * max( 0.1, lh * lh ) * ( r + 0.5 ) ); }
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  #define SHADED
  #ifdef WETCOAT
    #define FINE 0.35
  #else
    #define FINE 1.0
  #endif
  uniform highp sampler2DShadow uDepth[ 2 ];
  #ifdef WINDOWS // says the same as the line below it, in the one form that Direct3D takes without a warning
    #define FREE( m, p ) textureGrad( m, p, vec2( 0.0 ), vec2( 0.0 ) )
  #else
    #define FREE( m, p ) textureLod( m, p, 0.0 )
  #endif
  float nearest( sampler2D m, vec2 p ) { return unpackRGBAToDepth( textureLod( m, p, 0.0 ) ); }
  // How much of a big lamp a spot can see. First: how far off is whatever stands between here and the lamp. Then a blur as wide as that makes it: a nose has
  // a crisp shadow at its wing and a soft one on the cheek. tilt: how the surface itself runs through the shadow picture, so it never shades itself.
  const mat2 GOLD = mat2( - 0.7373689, 0.6754903, - 0.6754903, - 0.7373689 ), RING = mat2( cos( 6.2831853 / float( LOOKS ) ), sin( 6.2831853 / float( LOOKS ) ), - sin( 6.2831853 / float( LOOKS ) ), cos( 6.2831853 / float( LOOKS ) ) );
  // slack: past its own edge a rounded part lies in its own way by about as much as it bends: that is not a shadow, the soft falloff looks after it
  float slack( vec2 tilt, vec4 k, float nl, float bend ) { return min( 0.045, FINE * mix( 0.0028, 0.0009, smoothstep( 0.0, 0.35, nl ) ) + 3.0 * max( 0.0, 0.04 - nl ) / max( bend, 7.0 ) ) * k.y + k.w * k.x * length( tilt ); }
  // metres to the things in the way (summed up), and how many were found. It looks twice as far out as the blur will reach, so nothing comes as a surprise,
  // and more closely near the middle. Something near by but beside the cone of light from the lamp to here does not count: it takes no light away.
  vec2 seek( sampler2D m, vec3 c, vec2 tilt, vec4 k, float turn, float reach ) {
    float b = block4(), part = turn * 0.1591549 + b * 0.0625 + 0.03125; turn += b * 0.3927; vec2 a = vec2( cos( turn ), sin( turn ) ), g = vec2( 0.0 );
    for ( int i = 0; i < SEEK; i ++ ) { float f = ( float( i ) + part ) / float( SEEK ), r = 2.0 * reach * f * f; vec2 o = a * ( r * k.x ); a = GOLD * a; float d = ( c.z + dot( tilt, o ) - nearest( m, c.xy + o ) ) / k.y; if ( d > 0.0 ) g += vec2( d, 1.0 ) * clamp( 2.0 - r / ( k.z * d + 0.0006 ), 0.0, 1.0 ); }
    return g;
  }
  // low: a look far from the middle only counts what stands far enough off to be inside the cone of light there. Else a curved chest would shade itself.
  float soften( highp sampler2DShadow m, vec3 c, vec2 tilt, vec4 k, float turn, float reach, vec2 g ) {
    if ( g.y < 0.004 ) return 1.0; float lit = 0.0, least = max( FINE * 0.0011, k.w ), w = clamp( g.x / g.y * k.z, least, max( least, reach ) ), low = 0.5 * ( w - least ) / k.z * k.y, t = turn / float( LOOKS ), doubt = 1.0 - smoothstep( 0.0, 0.25, g.y ); w *= k.x; // doubt: hardly one look met something, so stay close to full light
    vec2 a = vec2( cos( t ), sin( t ) ) * ( w * 0.93 ); for ( int i = 0; i < LOOKS; i ++ ) { lit += FREE( m, vec3( c.xy + a, c.z + dot( tilt, a ) - low ) ); a = RING * a; }
    if ( lit < 0.01 || ( lit > float( LOOKS ) - 0.01 && g.y < 1.0 ) ) return max( step( 1.0, lit ), doubt ); // all looks round the rim agree: no edge here, done
    a = vec2( cos( turn ), sin( turn ) ) * ( w * 0.86 ); lit *= 0.351 * float( BLUR ) / float( LOOKS ); for ( int i = 0; i < BLUR; i ++ ) { float f = sqrt( ( float( i ) + 0.5 ) / float( BLUR ) ); vec2 o = a * f; a = GOLD * a; lit += FREE( m, vec3( c.xy + o, c.z + dot( tilt, o ) - low * f ) ); }
    return mix( lit / ( 1.351 * float( BLUR ) ), 1.0, doubt ); // the ring stands for the outer quarter of the lamp, the rest for what is inside it
  }
  // both steps, for a lamp i; ask is false where the lamp cannot reach anyway. The sharing has to stand outside every if.
  #define SHADOW( lit, m, dm, c0, tilt, k, reach, nl, bend, ask ) { vec2 gg = vec2( 0.0 ); vec3 cc = vec3( ( c0 ).xy, ( c0 ).z - slack( tilt, k, nl, bend ) ); if ( ask ) gg = seek( m, cc, tilt, k, turn, reach ); gg = quadMean2( gg ); lit = 0.0; if ( ask ) lit = soften( dm, cc, tilt, k, turn, reach, gg ); lit = quadMean( lit ); }
  // How much red light comes through the flesh between here and where it went in: looked at in a few spots, spread as wide as light spreads inside.
  // A look that finds no flesh at all has missed the body and does not count, or a glowing line would run along every arm. On an organ it does count: the rim of a valve leaflet glows.
  float flesh( sampler2D m, vec3 c, vec4 k, float turn ) {
    float sum = 0.0, low = 1.0; vec2 a = vec2( cos( turn ), sin( turn ) ) * 0.0038 * k.x;
    for ( int i = 0; i < 4; i ++ ) { float z = max( 0.0, c.z - nearest( m, c.xy + a * ( ( float( i ) + turn * 0.1591549 + 0.125 ) * 0.25 ) ) ) * 1000.0 / k.y; if ( z > 0.4 ) low = min( low, exp( - 0.30 * z ) ); sum += exp( - 0.30 * z ) * ( FINE < 1.0 ? 1.0 : smoothstep( 0.4, 1.6, z ) ) * ( 1.0 - smoothstep( 14.0, 22.0, z ) ); a = GOLD * a; }
    return FINE < 1.0 ? sum * 0.25 : min( sum * 0.25, 1.3 * low ); // thin on every side, as an ear is; the edge of the jaw is thin on one side only and must not glow
  }
  vec2 slope( vec3 n, vec3 l, vec4 k ) { // the surface as a plane in the shadow picture
    vec3 u = normalize( cross( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz, l ) ), v = cross( l, u ); float z = max( dot( n, l ), 0.07 ); return clamp( vec2( dot( n, u ), dot( n, v ) ) / z, -14.0, 14.0 ) * k.y / k.x;
  }
#endif
`;

// ---------- skin ----------
const SKIN_PARS = /* glsl */`
varying vec2 vSkin; // how strongly the surface bends (1 / metres), and how finely the picture lies on it
uniform sampler2D uPore; uniform vec4 uSkin; uniform vec3 uScatter, uToneMul;
#ifdef WETCOAT
  uniform float uWet;
#endif
vec3 through( float red ) { return vec3( red, 0.82 * pow( red, 3.27 ), 0.66 * pow( red, 5.5 ) ); } // light that has come through flesh: red goes furthest, green and blue fade three and five times as fast
`;
const SKIN_MAPS = /* glsl */`
  diffuseColor.rgb *= uToneMul;
  vec3 nShape = normal; vec2 gx = dFdx( vMapUv ), gy = dFdy( vMapUv );
  vec2 fineN = vec2( 0.0 ); float pit = 0.0;
  #if QUALITY > 0 && ! defined( WETCOAT )
    float dot1 = max( length( gx ), length( gy ) ) * exp2( - vSkin.y ); // metres one dot of the screen covers here
    if ( dot1 < 0.00042 ) { // pores: a tile that keeps its size in millimetres wherever the picture is stretched
      float s = 6.95 - vSkin.y, l = floor( s ), f = s - l, k0 = exp2( l ), k1 = k0 * 2.0;
      float mip = 0.5 * log2( max( dot( gx, gx ), dot( gy, gy ) ) + 1e-20 ) + 9.0 + l; vec4 t = mix( textureLod( uPore, vMapUv * k0, mip ), textureLod( uPore, vMapUv * k1 + 0.37, mip + 1.0 ), f ); float near = 1.0 - smoothstep( 0.00024, 0.00042, dot1 ); fineN = ( t.xy * 2.0 - 1.0 ) * uSkin.x * near; pit = t.z * near;
    }
  #endif
  #ifdef USE_NORMALMAP_TANGENTSPACE
    vec2 mHigh = ( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0 ) * normalScale, mLow = ( texture2D( normalMap, vNormalMapUv, 2.6 ).xy * 2.0 - 1.0 ) * normalScale;
    vec3 nHigh = normalize( tbn * vec3( mHigh + fineN, 1.0 ) ), nLow = normalize( tbn * vec3( mLow, 1.0 ) );
  #else
    vec3 nHigh = nShape, nLow = nShape;
  #endif
  normal = nHigh;
`;
const SKIN_LIGHT = /* glsl */`
  vec3 V = normalize( vViewPosition ); float nv = saturate( dot( nHigh, V ) ), turn = quadTurn();
  float ao = 1.0;
  #ifdef USE_AOMAP
    ao = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
  #endif
  diffuseColor.rgb *= 1.0 - pit * vec3( 0.12, 0.18, 0.21 ); vec3 skin = diffuseColor.rgb, warmAo = max( vec3( ao ), ( ( ao * ( 2.0404 * skin - 0.3324 ) + ( - 4.7951 * skin + 0.6417 ) ) * ao + ( 2.7552 * skin + 0.6903 ) ) * ao ); // shade in a fold of skin is red, not grey: light bounces inside it
  float rough = clamp( roughnessFactor + pit * 0.14, 0.16, 1.0 ), bend = vSkin.x;
  vec3 soft = clamp( uScatter * bend, vec3( 0.030, 0.018, 0.012 ), vec3( 0.62, 0.34, 0.22 ) );
  vec3 dDiff = vec3( 0.0 ), dSpec = vec3( 0.0 ), glow = vec3( 0.0 ); float F0 = 0.028;
  #ifdef WETCOAT
    vec3 film = normalize( nLow + 0.7 * nHigh ), wet = vec3( 0.0 ); float hid = 0.0; // water fills the finest hollows, so it lies smoother than what is under it
  #endif
  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    { vec3 L = directionalLights[ i ].direction, C = directionalLights[ i ].color; float nl = dot( nShape, L ), lit = 1.0, red = 0.0;
      #if defined( SHADED ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX < 2 )
        { vec4 k = UNROLLED_LOOP_INDEX == 0 ? uKeyShade : uRimShade; vec3 c = vDirectionalShadowCoord[ i ].xyz;
          vec2 tilt = slope( nShape, L, k ); bool ask = nl > - 2.0 * soft.x - 0.12; float reach = ( UNROLLED_LOOP_INDEX == 0 ? 0.025 : 0.012 ) * ( FINE < 1.0 ? 0.6 : 1.0 ); SHADOW( lit, directionalShadowMap[ i ], uDepth[ i ], c, tilt, k, reach, nl, bend, ask )
          #if QUALITY > 0
            if ( nl < - 0.13 ) red = flesh( directionalShadowMap[ i ], c, k, turn ); red = quadMean( red );
          #endif
        }
      #endif
      vec3 fall = ramp( vec3( dot( nLow, L ), dot( normalize( nLow + nHigh ), L ), dot( nHigh, L ) ), soft ), litC = lit + lit * ( 1.0 - lit ) * vec3( 1.0, 0.24, 0.0 ); // the edge of a shadow is red for the same reason a fingertip is
      dDiff += C * fall * litC;
      glow += C * through( red ) * smoothstep( 0.14, 0.72, - nl ) * uSkin.w; // only what comes from behind
      float s = shine( nHigh, L, V, min( 1.0, rough * 1.10 + 0.04 ) ) * 0.78 + shine( nHigh, L, V, max( 0.22, rough * 0.68 ) ) * 0.22; // two layers: a wide sheen, and a little that is tighter. More of the tight one looks oiled, less looks powdered
      dSpec += C * s * saturate( dot( nHigh, L ) ) * lit;
      #ifdef WETCOAT
        wet += C * shine( film, L, V, 0.17 ) * saturate( dot( film, L ) ) * lit * ( 0.022 + 0.7 * pow( 1.0 - saturate( dot( L, normalize( L + V ) ) ), 5.0 ) ); if ( UNROLLED_LOOP_INDEX == 0 ) hid = 1.0 - lit * smoothstep( - 0.12, 0.35, nl ); // softly: a side that turns away from the lamp is not inside a chamber
      #endif
    }
  }
  #pragma unroll_loop_end
  #endif
  dDiff = max( dDiff, dDiff.r * vec3( 0.0, 0.62, 0.50 ) ); // red never runs further ahead than this under a lamp so wide, or a fold like the eyelid looks painted
  vec3 around = skyLight( normalize( nLow + nHigh ) ), mirror = vec3( 0.0 );
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    vec2 ab = DFGApprox( nHigh, V, rough ); mirror = getIBLRadiance( V, nHigh, rough * 0.92 ) * ( F0 * ab.x + 0.55 * ab.y );
  #endif
  around += ambientLightColor * RECIPROCAL_PI;
  #ifdef WETCOAT
    around = mix( around, around * skin * 1.3 / max( max( skin.r, skin.g ), max( skin.b, 0.02 ) ), 0.65 * max( hid, 1.0 - ao ) ); // inside a chamber the light comes back from walls of the same colour
  #else
    around *= mix( vec3( 1.0 ), pow( ( skin + 0.01 ) / ( max( skin.r, max( skin.g, skin.b ) ) + 0.01 ), vec3( 0.28 ) ), exp2( - 1.2 * dDiff.g ) ); // in shade more of the light has been through skin before, so shade is warm and not grey
  #endif
  float hidden = saturate( pow( nv + ao, exp2( - 16.0 * rough - 1.0 ) ) - 1.0 + ao ), pores = 1.0 - pit * 0.55;
  vec3 fuzz = around * pow( 1.0 - saturate( dot( nShape, V ) ), 3.0 ) * uSkin.z; // the fine down on skin catches light at the outline
  reflectedLight.directDiffuse = skin * ( dDiff * RECIPROCAL_PI * mix( vec3( 1.0 ), warmAo, 0.6 ) + glow * RECIPROCAL_PI );
  reflectedLight.indirectDiffuse = skin * ( around + fuzz ) * warmAo;
  reflectedLight.directSpecular = dSpec * F0 * uSkin.y * pores * mix( 1.0, ao, 0.7 );
  reflectedLight.indirectSpecular = mirror * uSkin.y * hidden * pores;
  #ifdef WETCOAT
    float edge = 0.022 + 0.4 * pow( 1.0 - saturate( dot( film, V ) ), 5.0 ), some = 1.0 - smoothstep( 0.45, 0.95, roughnessFactor ); // rough places are drier
    reflectedLight.directSpecular += wet * some * uWet * mix( 1.0, ao, 0.7 );
    #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
      reflectedLight.indirectSpecular += getIBLRadiance( V, film, 0.13 ) * edge * some * uWet * hidden;
    #endif
  #endif
  totalEmissiveRadiance *= skin * 0.8 + 0.7 * pow( 1.0 - nv, 2.5 );
`;

// ---------- eyes ----------
const EYE_PARS = /* glsl */`
varying vec4 vEye; varying vec3 vEyeV, vEyeL, vEyeF; uniform sampler2D uLids; uniform vec4 uIris; uniform float uDarkEye; uniform vec4 uIrisUv[ 2 ];
${STUDIO}
vec2 lids( vec3 p, float side ) { vec2 q = clamp( p.xy * 0.42 + 0.5, 0.004, 0.996 ); return texture2D( uLids, vec2( ( q.x + side ) * 0.5, q.y ) ).rg * 8.0; } // millimetres to the upper and to the lower lid
vec3 wetLight( vec3 r, float edge ) { return studio( inverseTransformDirection( r, viewMatrix ), 2.0, edge ) * smoothstep( - 0.25, 0.2, dot( r, normalize( vEyeF ) ) ); } // an eye sits in a head: it mirrors what is before the face, never the lamp behind it
`;
const EYE_LIGHT = /* glsl */`
  vec3 V = normalize( vViewPosition ); float side = step( 0.5, vEye.w ), turn = quadTurn(); vec2 lid = lids( vEye.xyz, side ); float rr = length( vEye.xy );
  float under = smoothstep( - 0.4, 3.2, lid.x ), over = smoothstep( - 0.6, 1.6, lid.y ), shade = mix( 0.36, 1.0, under ) * mix( 0.72, 1.0, over ); // the lids keep light off the ball
  vec3 ball = diffuseColor.rgb; float inIris = 1.0 - smoothstep( uIris.x * 0.94, uIris.x * 1.06, rr );
  ball = mix( ball, dot( ball, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.70, 0.31, 0.15 ), inIris * uDarkEye ); // a dark skin comes with dark brown eyes
  vec3 sum = vec3( 0.0 ); float lit0 = 1.0;
  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    { vec3 L = directionalLights[ i ].direction, C = directionalLights[ i ].color; float lit = 1.0, nl = dot( normal, L );
      #if defined( SHADED ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX < 2 )
        { vec4 k = UNROLLED_LOOP_INDEX == 0 ? uKeyShade : uRimShade; vec2 tilt = slope( normal, L, k ); bool ask = nl > - 0.4; SHADOW( lit, directionalShadowMap[ i ], uDepth[ i ], vDirectionalShadowCoord[ i ].xyz, tilt, k, 0.014, nl, 80.0, ask ) if ( UNROLLED_LOOP_INDEX == 0 ) lit0 = lit; }
      #endif
      vec3 white = ramp( vec3( nl ), vec3( 0.30, 0.22, 0.18 ) ) * ( lit + lit * ( 1.0 - lit ) * vec3( 0.7, 0.2, 0.0 ) );
      // the clear front bends the light down onto the far side of the iris: it glows opposite the lamp
      float far = UNROLLED_LOOP_INDEX == 0 ? dot( vEye.xy / max( uIris.x, 0.01 ), - normalize( vEyeL.xy + 1e-4 ) ) : 0.0; vec3 iris = vec3( max( 0.0, nl ) * ( 0.42 + 0.75 * smoothstep( - 0.3, 1.0, far ) ) * lit );
      sum += C * mix( white, iris, inIris ) * RECIPROCAL_PI;
    }
  }
  #pragma unroll_loop_end
  #endif
  vec3 around = ambientLightColor * RECIPROCAL_PI + skyLight( normal );
  float ring = smoothstep( uIris.x * 0.72, uIris.x, rr ) * ( 1.0 - smoothstep( uIris.x, uIris.x * 1.12, rr ) ); ball *= 1.0 - 0.45 * ring; // the dark, soft rim of the iris
  ball *= mix( vec3( 1.12, 1.01, 0.92 ) * min( 1.0, 0.33 / max( 0.01, dot( ball, vec3( 0.3, 0.6, 0.1 ) ) ) ), vec3( 0.40 ), inIris ); ball = mix( ball, ball * vec3( 0.95, 0.66, 0.60 ), ( 1.0 - inIris ) * max( smoothstep( 1.6, 0.1, min( lid.x, lid.y ) ), 0.8 * smoothstep( 6.0, 2.0, lid.x + lid.y ) ) ); // white of the eye: never white, and pinker toward the lids
  reflectedLight.directDiffuse = ball * sum * shade; reflectedLight.indirectDiffuse = ball * around * shade;
  totalEmissiveRadiance *= ball;
  #ifdef WET
    { vec3 n = normal; float f = 0.022 + 0.6 * pow( 1.0 - saturate( dot( n, V ) ), 5.0 ); reflectedLight.directSpecular = wetLight( reflect( - V, n ), 0.02 ) * f * shade * mix( 0.25, 1.0, lit0 ); }
  #endif
  { // the wet line along the lower lid: a thin edge of tears that turns upward and catches the lamps
    float t = smoothstep( 0.62, 0.16, lid.y ) * smoothstep( 0.8, 2.4, lid.x ); vec3 up = normalize( ( viewMatrix * vec4( 0.0, 0.75, 0.35, 0.0 ) ).xyz + V * 0.45 ); vec3 n = normalize( mix( normal, up, 0.75 ) );
    reflectedLight.indirectSpecular = wetLight( reflect( - V, n ), 0.12 ) * t * 0.045 * mix( 0.4, 1.0, lit0 );
  }
`;
const CORNEA_LIGHT = /* glsl */`
  vec3 V = normalize( vViewPosition ); float side = step( 0.5, vEye.w ), turn = quadTurn(); vec2 lid = lids( vEye.xyz, side ); vec3 n = normal; float lit = 1.0;
  #if defined( SHADED ) && NUM_DIR_LIGHTS > 0
    { vec3 L = directionalLights[ 0 ].direction; vec2 tilt = slope( n, L, uKeyShade ); float nl = dot( n, L ); SHADOW( lit, directionalShadowMap[ 0 ], uDepth[ 0 ], vDirectionalShadowCoord[ 0 ].xyz, tilt, uKeyShade, 0.014, nl, 80.0, true ) }
  #endif
  float f = 0.022 + 0.55 * pow( 1.0 - saturate( dot( n, V ) ), 5.0 ), open = smoothstep( 0.0, 1.6, lid.x ) * smoothstep( - 0.1, 0.5, lid.y ); // under the lids the wet ball mirrors lashes and skin, not the lamps
  vec3 r = reflect( - V, n ); reflectedLight.directSpecular = wetLight( r, 0.025 ) * f * mix( 0.12, 1.0, open ) * mix( 0.3, 1.0, lit ); reflectedLight.directDiffuse = vec3( 0.0 );
`;

// ---------- hair, brows, lashes ----------
const HAIR_PARS = /* glsl */`
varying vec3 vAlong; varying float vDeep; uniform vec4 uHair; uniform vec3 uHairMul, uStrand; uniform sampler2D uStrands;
float strand( vec3 t, vec3 l, vec3 v, float p ) { vec3 h = normalize( l + v ); float th = dot( t, h ), s = sqrt( max( 0.0, 1.0 - th * th ) ); return smoothstep( - 1.0, 0.0, th ) * pow( s, p ); }
`;
const HAIR_LIGHT = /* glsl */`
  vec3 V = normalize( vViewPosition ), T = normalize( vAlong - normal * dot( vAlong, normal ) + 1e-5 ), hair = diffuseColor.rgb * uHairMul; float turn = quadTurn();
  float tone = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ), wob = clamp( tone / max( uHair.w, 0.004 ) - 1.0, - 1.0, 1.5 ) * 0.10; // each strand sits a little differently: the picture says which is which ...
  #ifdef USE_MAP
    vec2 st = ( texture2D( uStrands, vMapUv * uStrand.xy ).rg - 0.5 ) * uStrand.z; wob += st.x * 0.34 + st.y * 0.16; hair *= max( 0.2, 1.0 + st.x * 0.9 + st.y * 0.35 ); // ... and close up, where the picture runs out, a fine pattern of single strands does
  #else
    vec2 st = vec2( 0.0 );
  #endif
  vec3 T1 = normalize( T + normal * ( 0.10 + wob ) ), T2 = normalize( T + normal * ( - 0.14 + wob * 1.6 ) ), sum = vec3( 0.0 ), sh1 = vec3( 0.0 ), sh2 = vec3( 0.0 ), thruL = vec3( 0.0 );
  float ao = 1.0;
  #ifdef USE_AOMAP
    ao = texture2D( aoMap, vAoMapUv ).r;
  #endif
  ao *= mix( 1.0, 0.30, vDeep );
  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    { vec3 L = directionalLights[ i ].direction, C = directionalLights[ i ].color; float nl = dot( normal, L ), lit = 1.0;
      #if defined( SHADED ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX < 2 )
        { vec4 k = UNROLLED_LOOP_INDEX == 0 ? uKeyShade : uRimShade; vec3 c = vDirectionalShadowCoord[ i ].xyz - vec3( 0.0, 0.0, 0.004 * k.y ); SHADOW( lit, directionalShadowMap[ i ], uDepth[ i ], c, vec2( 0.0 ), k, 0.014, 1.0, 80.0, true ) }
      #endif
      float w = ramp1( nl, 0.32 ), tl = dot( T, L ), kk = sqrt( max( 0.0, 1.0 - tl * tl ) ); sum += C * mix( w, w * kk, 0.5 ) * lit;
      float gate = smoothstep( - 0.25, 0.35, nl ) * lit; sh1 += C * strand( T1, L, V, uHair.y ) * gate; sh2 += C * strand( T2, L, V, uHair.z ) * gate;
      thruL += C * pow( saturate( dot( - L, V ) ), 6.0 ) * lit * kk;
    }
  }
  #pragma unroll_loop_end
  #endif
  vec3 around = ambientLightColor * RECIPROCAL_PI + skyLight( normal ), mir = vec3( 0.0 );
  #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
    vec3 bent = normalize( cross( cross( T1, V ), T1 ) ); mir = getIBLRadiance( V, normalize( mix( normal, bent, 0.7 ) ), 0.42 );
  #endif
  reflectedLight.directDiffuse = hair * sum * RECIPROCAL_PI * 0.9 * mix( 1.0, ao, 0.5 ); reflectedLight.indirectDiffuse = hair * around * ao;
  reflectedLight.directSpecular = ( sh1 * 0.022 + sh2 * sqrt( hair ) * 0.075 + thruL * sqrt( hair ) * 0.25 ) * uHair.x * ao * ( 0.55 + 0.45 * saturate( tone / max( uHair.w, 0.004 ) ) ) * max( 0.1, 1.0 + 1.5 * st.x );
  reflectedLight.indirectSpecular = mir * ( 0.004 + 0.11 * hair ) * uHair.x * ao;
  totalEmissiveRadiance *= hair;
`;

// ---------- cloth ----------
const CLOTH_LIGHT = /* glsl */`
  vec3 V = normalize( vViewPosition ), stuff = diffuseColor.rgb; float turn = quadTurn(), ao = 1.0, nv = saturate( dot( normal, V ) );
  #ifdef USE_AOMAP
    ao = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
  #endif
  vec3 sum = vec3( 0.0 ), edge = vec3( 0.0 );
  #if NUM_DIR_LIGHTS > 0
  #pragma unroll_loop_start
  for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
    { vec3 L = directionalLights[ i ].direction, C = directionalLights[ i ].color; float nl = dot( normal, L ), lit = 1.0;
      #if defined( SHADED ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS ) && ( UNROLLED_LOOP_INDEX < 2 )
        { vec4 k = UNROLLED_LOOP_INDEX == 0 ? uKeyShade : uRimShade; vec2 tilt = slope( nonPerturbedNormal, L, k ); bool ask = nl > - 0.3; float reach = UNROLLED_LOOP_INDEX == 0 ? 0.025 : 0.012; SHADOW( lit, directionalShadowMap[ i ], uDepth[ i ], vDirectionalShadowCoord[ i ].xyz, tilt, k, reach, nl, 9.0, ask ) }
      #endif
      sum += C * ramp1( nl, 0.12 ) * lit; vec3 h = normalize( L + V ); float sn = sqrt( max( 0.0, 1.0 - pow2( dot( normal, h ) ) ) ); edge += C * sn * sn * sn * saturate( nl ) * lit * 0.05;
    }
  }
  #pragma unroll_loop_end
  #endif
  vec3 around = ambientLightColor * RECIPROCAL_PI + skyLight( normal );
  reflectedLight.directDiffuse = stuff * sum * RECIPROCAL_PI * mix( 1.0, ao, 0.6 ); reflectedLight.indirectDiffuse = stuff * around * ( 1.0 + 0.9 * pow( 1.0 - nv, 3.0 ) ) * ao;
  reflectedLight.directSpecular = edge * ( 0.3 + stuff ); totalEmissiveRadiance *= stuff;
`;

// Swaps three's own light for ours. If a piece of three's code is not where we expect it, say so instead of drawing nonsense.
function patch(m, name, { pars, vars = '', vert = '', maps, light, uniforms, defines }) {
  Object.assign(m.defines ||= {}, defines, /Windows/.test(globalThis.navigator?.userAgent) ? { WINDOWS: 1 } : {}); m.userData.uniforms = uniforms; Object.defineProperty(m, 'clipShadows', { get: () => false, set() {} }); // light coming in through a cut would make the hollow skin glow like a lantern
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms); const put = (where, a, b) => { if (!s[where].includes(a)) console.warn('skin: three changed, cannot find', a); s[where] = s[where].replace(a, b); };
    put('vertexShader', '#include <common>', '#include <common>\n' + vars); if (vert) put('vertexShader', '#include <fog_vertex>', vert + '\n#include <fog_vertex>');
    put('fragmentShader', '#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + LIB + pars);
    if (maps) put('fragmentShader', '#include <normal_fragment_maps>', maps);
    put('fragmentShader', '#include <lights_physical_fragment>', ''); if (defines.FRINGE) put('fragmentShader', '#include <alphatest_fragment>', '#include <alphatest_fragment>\n if ( diffuseColor.a >= 0.55 ) discard;'); put('fragmentShader', '#include <lights_fragment_begin>', light); put('fragmentShader', '#include <lights_fragment_maps>', ''); put('fragmentShader', '#include <lights_fragment_end>', ''); put('fragmentShader', '#include <aomap_fragment>', '');
  };
  m.customProgramCacheKey = () => `people-${name}-${JSON.stringify(m.defines)}`; return m;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Things worked out from the shape when a person is loaded
// ---------------------------------------------------------------------------------------------------------------------------
let tile = null; // one small repeating picture of skin relief: x and y of the slope, how deep, and a second, coarser depth
function pores(n = 512) {
  if (tile) return tile; let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, h = new Float32Array(n * n), deep = new Float32Array(n * n);
  function cells(c) { // for every dot: how far to the nearest and to the second nearest of c x c scattered points, and which one it was
    const P = new Float32Array(c * c * 2), near = new Float32Array(n * n), gap = new Float32Array(n * n), id = new Uint16Array(n * n); for (let i = 0; i < P.length; i++) P[i] = 0.5 + (rnd() - 0.5) * 0.95;
    for (let y = 0; y < n; y++) { const v = y / n * c, j = v | 0; for (let x = 0; x < n; x++) { const u = x / n * c, i = x * c / n | 0; let a = 99, b = 99, best = 0;
      for (let q = j - 1; q <= j + 1; q++) { const row = ((q + c) % c) * c; for (let p = i - 1; p <= i + 1; p++) { const k = row + (p + c) % c, dx = p + P[k * 2] - u, dy = q + P[k * 2 + 1] - v, d = dx * dx + dy * dy; if (d < a) { b = a; a = d; best = k; } else if (d < b) b = d; } }
      const o = y * n + x; near[o] = Math.sqrt(a); gap[o] = Math.sqrt(b) - near[o]; id[o] = best; } }
    return { near, gap, id }; }
  const big = cells(17), small = cells(41), size = Float32Array.from({ length: 41 * 41 }, () => rnd()), open = size.map((z, k) => { const x = k % 41, y = Math.floor(k / 41); for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) if ((q || p) && size[(y + q + 41) % 41 * 41 + (x + p + 41) % 41] > z) return 0; return z; }); // an open pore never sits right beside another one
  for (let k = 0; k < n * n; k++) { const z = size[small.id[k]], line = Math.exp(-((big.gap[k] / 0.11) ** 2)) * 0.40 * (0.4 + 1.2 * z), fine = Math.exp(-((small.gap[k] / 0.17) ** 2)) * 0.26, o = open[small.id[k]], hole = o > 0.72 ? Math.exp(-((small.near[k] / (0.05 + 0.30 * o)) ** 2)) * (0.32 + 2.6 * (o - 0.72)) : 0; h[k] = -(line + fine + hole); deep[k] = Math.min(1, hole + line * 0.7 + fine * 0.45); }
  const px = new Uint8Array(n * n * 4), m = n - 1, byte = v => Math.max(0, Math.min(255, Math.round(127.5 + 191 * v)));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = y * n + x; px[o * 4] = byte(h[y * n + ((x - 1) & m)] - h[y * n + ((x + 1) & m)]); px[o * 4 + 1] = byte(h[((y - 1) & m) * n + x] - h[((y + 1) & m) * n + x]); px[o * 4 + 2] = Math.round(deep[o] * 255); px[o * 4 + 3] = 255; }
  tile = new THREE.DataTexture(px, n, n); tile.name = 'pores'; tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.magFilter = THREE.LinearFilter; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.generateMipmaps = true; tile.anisotropy = 4; tile.needsUpdate = true; return tile;
}

// Fine strands for the hair: 256 lines side by side, each a little lighter or darker and lying a little differently along its way; the second number changes in tufts.
let lines = null;
function strandTile(w = 256, h = 64) {
  if (lines) return lines; let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, K = 6, px = new Uint8Array(w * h * 4), own = Float32Array.from({ length: w * K }, rnd), tuft = Float32Array.from({ length: 32 * K }, rnd), base = Float32Array.from({ length: w }, rnd), sm = x => x * x * (3 - 2 * x);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = y / h * K, j = Math.floor(t), f = sm(t - j), j2 = (j + 1) % K, u = x / w * 32, i = Math.floor(u), g = sm(u - i), i2 = (i + 1) % 32, at = (a, b) => tuft[b * 32 + a], o = (y * w + x) * 4;
    px[o] = 255 * clamp(0.65 * base[x] + 0.35 * (own[j * w + x] * (1 - f) + own[j2 * w + x] * f), 0, 1); px[o + 1] = 255 * ((at(i, j) * (1 - g) + at(i2, j) * g) * (1 - f) + (at(i, j2) * (1 - g) + at(i2, j2) * g) * f); px[o + 3] = 255; }
  lines = new THREE.DataTexture(px, w, h); lines.name = 'strands'; lines.wrapS = lines.wrapT = THREE.RepeatWrapping; lines.magFilter = THREE.LinearFilter; lines.minFilter = THREE.LinearMipmapLinearFilter; lines.generateMipmaps = true; lines.anisotropy = 8; lines.needsUpdate = true; return lines;
}

// All meshes of one kind as one list of points in the person's own space (metres), points that lie on each other joined, so the seams
// between regions and in the picture map never show in anything worked out from it.
function gather(root, meshes) {
  const inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(), N3 = new THREE.Matrix3(), a = V3(); let count = 0; for (const m of meshes) count += m.geometry.attributes.position.count;
  const P = new Float32Array(count * 3), N = new Float32Array(count * 3), id = new Uint32Array(count), from = []; let n = 0, o = 0; const size = 1 << Math.ceil(Math.log2(count * 2 + 16)), slot = new Int32Array(size).fill(-1), Q = 8000;
  for (const m of meshes) { const p = m.geometry.attributes.position, q = m.geometry.attributes.normal; M.multiplyMatrices(inv, m.matrixWorld); N3.getNormalMatrix(M); from.push(o);
    for (let i = 0; i < p.count; i++, o++) { a.fromBufferAttribute(p, i).applyMatrix4(M); const x = Math.round(a.x * Q), y = Math.round(a.y * Q), z = Math.round(a.z * Q); let k = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
      for (;;) { const s = slot[k]; if (s < 0) { slot[k] = n; P.set([a.x, a.y, a.z], n * 3); id[o] = n++; break; } if (Math.abs(P[s * 3] - a.x) < 6e-5 && Math.abs(P[s * 3 + 1] - a.y) < 6e-5 && Math.abs(P[s * 3 + 2] - a.z) < 6e-5) { id[o] = s; break; } k = (k + 1) & (size - 1); }
      a.fromBufferAttribute(q, i).applyMatrix3(N3).normalize(); const s = id[o] * 3; N[s] += a.x; N[s + 1] += a.y; N[s + 2] += a.z; } }
  for (let i = 0; i < n; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
  return { P: P.subarray(0, n * 3), N: N.subarray(0, n * 3), id, from, n };
}
const corner = (g, i) => g.index ? g.index.getX(i) : i, corners = g => g.index ? g.index.count : g.attributes.position.count;

// The file holds flat triangles; the light already treats them as round, but an outline would still show corners. Here every edge that bows away from the true
// surface by more than `most` metres gets a point in its middle, moved out onto the curve that the two normals describe. Both sides of an edge read the same joined
// points, so nothing opens between regions. A geometry is changed in place and only once; how a finger is picked, tinted or cut stays the same.
const GET = ['getX', 'getY', 'getZ'];
function rounder(root, meshes, most, rounds = 2) {
  meshes = meshes.filter(m => m.geometry.index && !m.geometry.userData.round); if (!meshes.length) return; const inv = root.matrixWorld.clone().invert();
  for (let round = 0; round < rounds; round++) {
    const { P, N, id, from } = gather(root, meshes); let more = 0;
    meshes.forEach((m, mi) => {
      const g = m.geometry, o = from[mi], x = g.index.array, n = g.attributes.position.count, p = g.attributes.position, q = g.attributes.normal, uv = g.attributes.uv, back = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld).invert()), at = new Map(), pos = [], nor = [], tex = [], out = [], v = V3(), k = V3();
      const mid = (i, j) => { if (id[o + i] > id[o + j]) [i, j] = [j, i]; const key = i * n + j, had = at.get(key); if (had !== undefined) return had; const a = id[o + i] * 3, b = id[o + j] * 3, dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2], l2 = dx * dx + dy * dy + dz * dz; let r = -1;
        const wa = (dx * N[a] + dy * N[a + 1] + dz * N[a + 2]) / 8, wb = (dx * N[b] + dy * N[b + 1] + dz * N[b + 2]) / 8; v.set(wb * N[b] - wa * N[a], wb * N[b + 1] - wa * N[a + 1], wb * N[b + 2] - wa * N[a + 2]); const l = v.length();
        if (l > most && (l > 3 * most || l > 0.03 * Math.sqrt(l2)) && l2 > 1e-7 && N[a] * N[b] + N[a + 1] * N[b + 1] + N[a + 2] * N[b + 2] > 0.1) {
          v.multiplyScalar(Math.min(1, 0.13 * Math.sqrt(l2) / l)).applyMatrix3(back); r = n + pos.length / 3; pos.push((p.getX(i) + p.getX(j)) / 2 + v.x, (p.getY(i) + p.getY(j)) / 2 + v.y, (p.getZ(i) + p.getZ(j)) / 2 + v.z);
          v.set(q.getX(i) + q.getX(j), q.getY(i) + q.getY(j), q.getZ(i) + q.getZ(j)); k.set(p.getX(j) - p.getX(i), p.getY(j) - p.getY(i), p.getZ(j) - p.getZ(i)); v.addScaledVector(k, -0.5 * v.dot(k) / k.lengthSq()).normalize(); nor.push(v.x, v.y, v.z); if (uv) tex.push((uv.getX(i) + uv.getX(j)) / 2, (uv.getY(i) + uv.getY(j)) / 2); }
        at.set(key, r); return r; };
      for (let t = 0; t < x.length; t += 3) { let a = x[t], b = x[t + 1], c = x[t + 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); const s = (ab >= 0) + (bc >= 0) + (ca >= 0);
        if (!s) out.push(a, b, c); else if (s === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        else { while (s === 1 ? ab < 0 : ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab]; if (s === 1) out.push(a, ab, c, ab, b, c); else out.push(ab, b, bc, a, ab, bc, a, bc, c); } }
      if (!pos.length) return; more += pos.length; const total = n + pos.length / 3, join = (old, add, size) => { const f = new Float32Array(total * size); for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) f[i * size + c] = old[GET[c]](i); f.set(add, n * size); return new THREE.BufferAttribute(f, size); };
      g.setAttribute('position', join(p, pos, 3)); g.setAttribute('normal', join(q, nor, 3)); if (uv) g.setAttribute('uv', join(uv, tex, 2)); g.setIndex(new THREE.BufferAttribute(total < 65535 ? new Uint16Array(out) : new Uint32Array(out), 1)); g.boundingBox = g.boundingSphere = null;
    });
    if (!more) break;
  }
  for (const m of meshes) m.geometry.userData.round = true;
}

// How strongly skin bends at every point, and how many picture widths fit in a metre there. The second one is kept apart on the two sides of a seam of the
// picture map: the picture may lie there at quite different sizes, and an average would make the pores beside every seam far too big.
function skinShape(root, meshes) {
  const { P, N, id, from, n } = gather(root, meshes), K = new Float32Array(n), W = new Float32Array(n), flat = new Float32Array(id.length), real = new Float32Array(id.length), area = new Float32Array(n), edges = [];
  meshes.forEach((m, mi) => { const g = m.geometry, uv = g.attributes.uv, o = from[mi], z = corners(g);
    for (let t = 0; t + 2 < z; t += 3) { const ia = corner(g, t), ib = corner(g, t + 1), ic = corner(g, t + 2), a = id[o + ia], b = id[o + ib], c = id[o + ic]; if (a === b || b === c || a === c) continue;
      for (const [i, j] of [[a, b], [b, c], [c, a]]) { const dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2], l2 = dx * dx + dy * dy + dz * dz; if (l2 < 1e-12) continue; const k = ((N[j * 3] - N[i * 3]) * dx + (N[j * 3 + 1] - N[i * 3 + 1]) * dy + (N[j * 3 + 2] - N[i * 3 + 2]) * dz) / l2; K[i] += k; K[j] += k; W[i]++; W[j]++; edges.push(i, j); }
      const ex = P[b * 3] - P[a * 3], ey = P[b * 3 + 1] - P[a * 3 + 1], ez = P[b * 3 + 2] - P[a * 3 + 2], fx = P[c * 3] - P[a * 3], fy = P[c * 3 + 1] - P[a * 3 + 1], fz = P[c * 3 + 2] - P[a * 3 + 2], B = Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx); area[a] += B / 6; area[b] += B / 6; area[c] += B / 6;
      if (uv) { const A = Math.abs((uv.getX(ib) - uv.getX(ia)) * (uv.getY(ic) - uv.getY(ia)) - (uv.getY(ib) - uv.getY(ia)) * (uv.getX(ic) - uv.getX(ia))); for (const i of [ia, ib, ic]) { flat[o + i] += A; real[o + i] += B; } } } });
  for (let i = 0; i < n; i++) { K[i] = Math.abs(K[i] / Math.max(1, W[i])); }
  const S = new Float32Array(n), C = new Float32Array(n); for (let round = 0; round < 3; round++) { S.set(K); C.fill(1); for (let e = 0; e < edges.length; e += 2) { const i = edges[e], j = edges[e + 1]; S[i] += K[j]; S[j] += K[i]; C[i]++; C[j]++; } for (let i = 0; i < n; i++) K[i] = S[i] / C[i]; }
  meshes.forEach((m, mi) => { const c = m.geometry.attributes.position.count, a = new Float32Array(c * 2); for (let i = 0; i < c; i++) { const s = from[mi] + i; a[i * 2] = K[id[s]]; a[i * 2 + 1] = flat[s] > 0 && real[s] > 0 ? 0.5 * Math.log2(flat[s] / real[s]) : 0; } m.geometry.setAttribute('skinShape', new THREE.BufferAttribute(a, 2)); });
  return { P, N, n, edges, area };
}

// Which way the strands run in every corner of a hair picture: across them the picture changes quickly, along them hardly. 32 x 32 answers (du, dv).
function strandWay(image) {
  const S = 32, D = 512, w = D / S, out = new Float32Array(S * S * 2); for (let i = 0; i < S * S; i++) out[i * 2 + 1] = 1; if (!image) return out;
  try { const c = document.createElement('canvas'); c.width = c.height = D; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0, D, D); const d = g.getImageData(0, 0, D, D).data, L = new Float32Array(D * D), J = new Float32Array(S * S * 3), B = new Float32Array(S * S * 3);
    for (let i = 0; i < D * D; i++) L[i] = d[i * 4 + 3] < 60 ? -1 : d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1;
    for (let y = 1; y < D - 1; y++) for (let x = 1; x < D - 1; x++) { const o = y * D + x, a = L[o - 1], b = L[o + 1], e = L[o - D], f = L[o + D]; if (a < 0 || b < 0 || e < 0 || f < 0) continue; const gx = b - a, gy = f - e, k = (Math.floor(y / w) * S + Math.floor(x / w)) * 3; J[k] += gx * gx; J[k + 1] += gy * gy; J[k + 2] += gx * gy; }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) for (let q = Math.max(0, y - 1); q <= Math.min(S - 1, y + 1); q++) for (let p = Math.max(0, x - 1); p <= Math.min(S - 1, x + 1); p++) for (let k = 0; k < 3; k++) B[(y * S + x) * 3 + k] += J[(q * S + p) * 3 + k];
    for (let i = 0; i < S * S; i++) { const [xx, yy, xy] = [B[i * 3], B[i * 3 + 1], B[i * 3 + 2]], sure = Math.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-3); if (sure < 0.12) continue; const t = 0.5 * Math.atan2(2 * xy, xx - yy); let u = -Math.sin(t), v = Math.cos(t); if (v < 0) { u = -u; v = -v; } out[i * 2] = u; out[i * 2 + 1] = v; }
  } catch { /* a picture that may not be read: up and down it is */ } return out;
}
// the direction hair runs at every point of the head: the way of the strands in the picture, laid on the shape
function hairShape(mesh, image) {
  const g = mesh.geometry, p = g.attributes.position, uv = g.attributes.uv, T = new Float32Array(p.count * 3), a = V3(), b = V3(), c = V3(), z = corners(g), way = strandWay(image), at = x => Math.min(31, Math.floor((x - Math.floor(x)) * 32)); let wide = 0, long = 0, sum = 0; if (!uv) { g.setAttribute('along', new THREE.BufferAttribute(T.fill(0).map((_, i) => i % 3 === 1 ? -1 : 0), 3)); return [0, 0]; }
  for (let t = 0; t + 2 < z; t += 3) { const i = corner(g, t), j = corner(g, t + 1), k = corner(g, t + 2); a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j).sub(a); c.fromBufferAttribute(p, k).sub(a); const u1 = uv.getX(j) - uv.getX(i), v1 = uv.getY(j) - uv.getY(i), u2 = uv.getX(k) - uv.getX(i), v2 = uv.getY(k) - uv.getY(i), det = u1 * v2 - u2 * v1; if (Math.abs(det) < 1e-12) continue;
    const s = Math.sign(det), ux = b.x * v2 - c.x * v1, uy = b.y * v2 - c.y * v1, uz = b.z * v2 - c.z * v1, vx = c.x * u1 - b.x * u2, vy = c.y * u1 - b.y * u2, vz = c.z * u1 - b.z * u2, o = (at((uv.getY(i) + uv.getY(j) + uv.getY(k)) / 3) * 32 + at((uv.getX(i) + uv.getX(j) + uv.getX(k)) / 3)) * 2, du = way[o] * s, dv = way[o + 1] * s;
    wide += Math.hypot(ux, uy, uz); long += Math.hypot(vx, vy, vz); sum += Math.abs(det); for (const q of [i, j, k]) { T[q * 3] += ux * du + vx * dv; T[q * 3 + 1] += uy * du + vy * dv; T[q * 3 + 2] += uz * du + vz * dv; } }
  for (let i = 0; i < p.count; i++) { const l = Math.hypot(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]); if (l > 0) { T[i * 3] /= l; T[i * 3 + 1] /= l; T[i * 3 + 2] /= l; } else T[i * 3 + 1] = -1; } g.setAttribute('along', new THREE.BufferAttribute(T, 3));
  return sum > 0 ? [wide / sum, long / sum] : [0, 0]; // how many metres of head one whole picture covers, across the strands and along them
}

// how deep every spot of the hair lies under the outermost hair, 0 to 1: seen from the middle of the head, or below that from the line down through it
function hairDepth(root, meshes) {
  const { P, id, from, n } = gather(root, meshes), A = 64, E = 48, far = new Float32Array(A * E), where = new Int32Array(n), r = new Float32Array(n); let top = -Infinity, low = Infinity, cx = 0, cz = 0, k = 0;
  for (let i = 0; i < n; i++) { top = Math.max(top, P[i * 3 + 1]); low = Math.min(low, P[i * 3 + 1]); } for (let i = 0; i < n; i++) if (P[i * 3 + 1] > top - 0.13) { cx += P[i * 3]; cz += P[i * 3 + 2]; k++; } cx /= k; cz /= k; const cy = top - 0.125;
  for (let i = 0; i < n; i++) { const x = P[i * 3] - cx, y = P[i * 3 + 1] - cy, z = P[i * 3 + 2] - cz, flat = Math.hypot(x, z), a = Math.min(A - 1, Math.floor((Math.atan2(z, x) / Math.PI + 1) / 2 * A)), up = y >= 0, e = up ? Math.min(23, Math.floor(Math.atan2(y, flat) / (Math.PI / 2) * 24)) : 24 + Math.min(23, Math.floor(y / Math.min(-0.01, low - cy) * 24)); r[i] = up ? Math.hypot(flat, y) : flat; where[i] = e * A + a; far[where[i]] = Math.max(far[where[i]], r[i]); }
  const wide = far.slice(); for (let e = 0; e < E; e++) for (let a = 0; a < A; a++) { let s = 0, w = 0; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const E2 = e + q; if (E2 < 0 || E2 >= E || (e < 24) !== (E2 < 24)) continue; const v = far[E2 * A + (a + p + A) % A]; if (v > 0) { s += v; w++; } } wide[e * A + a] = w ? s / w : 0; }
  meshes.forEach((m, mi) => { const c = m.geometry.attributes.position.count, d = new Float32Array(c); for (let i = 0; i < c; i++) { const s = id[from[mi] + i]; d[i] = clamp((wide[where[s]] - r[s] - 0.001) / 0.016, 0, 1); } m.geometry.setAttribute('deep', new THREE.BufferAttribute(d, 1)); });
}

// the two eyeballs: middle, size, and how far every spot of the front is from the upper and the lower lid
function eyeShape(root, eyes, corneas, skin) {
  const { P, id, from } = gather(root, [...eyes, ...corneas]), split = gather(root, eyes); let mx = 0; for (let i = 0; i < P.length; i += 3) mx += P[i]; mx /= P.length / 3; const balls = [];
  for (const s of [0, 1]) { const pts = []; for (let i = 0; i < split.n; i++) if ((split.P[i * 3] > mx) === (s === 1)) pts.push([split.P[i * 3], split.P[i * 3 + 1], split.P[i * 3 + 2]]); if (pts.length < 8) { balls.push(null); continue; }
    let use = pts, c = null, r = 0; for (let round = 0; round < 3; round++) { const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], B = [0, 0, 0, 0], m = pts[0]; // best ball through the points
      for (const p of use) { const q = [p[0] - m[0], p[1] - m[1], p[2] - m[2], 1], w = q[0] * q[0] + q[1] * q[1] + q[2] * q[2]; for (let i = 0; i < 4; i++) { B[i] += q[i] * w; for (let j = 0; j < 4; j++) A[i][j] += q[i] * q[j]; } }
      for (let i = 0; i < 4; i++) { let k = i; for (let j = i; j < 4; j++) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j; [A[i], A[k]] = [A[k], A[i]]; [B[i], B[k]] = [B[k], B[i]]; const d = A[i][i] || 1e-12; for (let j = 0; j < 4; j++) if (j !== i) { const f = A[j][i] / d; for (let l = i; l < 4; l++) A[j][l] -= f * A[i][l]; B[j] -= f * B[i]; } }
      const e = B.map((b, i) => b / (A[i][i] || 1e-12)); c = [e[0] / 2 + m[0], e[1] / 2 + m[1], e[2] / 2 + m[2]]; r = Math.sqrt(Math.max(1e-9, e[3] + (e[0] ** 2 + e[1] ** 2 + e[2] ** 2) / 4)); const keep = pts.filter(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) / r - 1) < 0.045); if (keep.length > 12) use = keep; else break; }
    const core = pts.filter(p => p[2] > c[2] && Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.25 * r).map(p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) / r); balls.push({ c, r, flat: core.length ? core.reduce((a, b) => a + b, 0) / core.length < 0.94 : false }); }
  const S = 128, map = new Uint8Array(S * 2 * S * 4).fill(255);
  balls.forEach((b, s) => { if (!b) return; const { c, r } = b, Pk = skin.P, A = 120, rim = new Array(A).fill(null); // the opening as one sees it from the front: in every direction round the middle of the pupil, the first bit of flesh that stands before the ball or beside it
    const take = (x, y, z) => { const d = Math.hypot(x, y, z), q = Math.hypot(x, y); if (d > 1.8 || d < 0.96 || z < 0) return; const a = Math.floor((Math.atan2(y, x) / Math.PI + 1) / 2 * A) % A; if (!rim[a] || q < rim[a][3]) rim[a] = [x, y, Math.sqrt(Math.max(0, 1 - q * q)), q]; };
    const near = i => Math.abs(Pk[i * 3] - c[0]) < 1.9 * r && Math.abs(Pk[i * 3 + 1] - c[1]) < 1.9 * r && Pk[i * 3 + 2] > c[2] - 0.1 * r;
    for (let e = 0; e < skin.edges.length; e += 2) { const i = skin.edges[e], j = skin.edges[e + 1]; if (i > j || !near(i) || !near(j)) continue; for (let f = 0; f < 1; f += 0.2) take((Pk[i * 3] * (1 - f) + Pk[j * 3] * f - c[0]) / r, (Pk[i * 3 + 1] * (1 - f) + Pk[j * 3 + 1] * f - c[1]) / r, (Pk[i * 3 + 2] * (1 - f) + Pk[j * 3 + 2] * f - c[2]) / r); }
    const have = rim.map((p, i) => p && i).filter(i => i !== null && rim[i]); if (have.length < 8) return; const line = []; have.forEach((i, k) => { const next = have[(k + 1) % have.length], hop = (next - i + A) % A, p = rim[i], q = hop > 6 ? p : rim[next]; for (let f = 0; f < 1; f += 0.34 / Math.min(hop || 1, 6)) line.push(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f); });
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = ((i + 0.5) / S - 0.5) / 0.42, y = ((j + 0.5) / S - 0.5) / 0.42, q = x * x + y * y; let up = 9, low = 9; { const z = Math.sqrt(Math.max(0, 1 - q)); /* outside the ball too: the tear corner lies there */ for (let e = 0; e < line.length; e += 3) { const dx = line[e] - x, dy = line[e + 1] - y, dz = line[e + 2] - z, d2 = dx * dx + dy * dy + dz * dz; if (dy > 0) { if (d2 < up) up = d2; } else if (d2 < low) low = d2; } } const o = (j * S * 2 + i + s * S) * 4; map[o] = Math.min(255, Math.sqrt(up) * r * 1000 / 8 * 255); map[o + 1] = Math.min(255, Math.sqrt(low) * r * 1000 / 8 * 255); } });
  for (let round = 0; round < 3; round++) { const was = map.slice(); for (let j = 0; j < S; j++) for (let i = 0; i < S * 2; i++) for (let k = 0; k < 2; k++) { let sum = 0; const half = i < S ? 0 : S; for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) sum += was[(clamp(j + q, 0, S - 1) * S * 2 + clamp(i + p, half, half + S - 1)) * 4 + k]; map[(j * S * 2 + i) * 4 + k] = sum / 9; } } // no steps where the nearest lid changes from the upper to the lower one
  const tex = new THREE.DataTexture(map, S * 2, S); tex.name = 'lids'; tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
  [...eyes, ...corneas].forEach((m, mi) => { const c = m.geometry.attributes.position.count, a = new Float32Array(c * 4); for (let i = 0; i < c; i++) { const k = id[from[mi] + i], s = P[k * 3] > mx ? 1 : 0, b = balls[s] || balls[1 - s]; a.set([(P[k * 3] - b.c[0]) / b.r, (P[k * 3 + 1] - b.c[1]) / b.r, (P[k * 3 + 2] - b.c[2]) / b.r, s], i * 4); } m.geometry.setAttribute('eyeAt', new THREE.BufferAttribute(a, 4)); });
  return { balls, tex };
}
// how wide the iris is in the picture of the eye, as a share of the ball: from the middle outward, where it turns from iris to white
function irisSize(eyes, image) {
  try { const s = 256, c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0, s, s); const d = g.getImageData(0, 0, s, s).data, sum = new Float32Array(40), n = new Float32Array(40);
    for (const m of eyes) { const a = m.geometry.attributes.eyeAt, uv = m.geometry.attributes.uv; if (!uv) continue; const z = corners(m.geometry); for (let t = 0; t + 2 < z; t += 3) for (const [u, v, w] of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [.33, .33, .34], [.5, .5, 0], [0, .5, .5], [.5, 0, .5]]) { const i = corner(m.geometry, t), j = corner(m.geometry, t + 1), k = corner(m.geometry, t + 2), Z = a.getZ(i) * u + a.getZ(j) * v + a.getZ(k) * w; if (Z < 0.3) continue; const r = Math.hypot(a.getX(i) * u + a.getX(j) * v + a.getX(k) * w, a.getY(i) * u + a.getY(j) * v + a.getY(k) * w), b = Math.floor(r * 40); if (b > 39) continue; const x = uv.getX(i) * u + uv.getX(j) * v + uv.getX(k) * w, y = uv.getY(i) * u + uv.getY(j) * v + uv.getY(k) * w, o = (clamp(Math.floor((y % 1 + 1) % 1 * s), 0, s - 1) * s + clamp(Math.floor((x % 1 + 1) % 1 * s), 0, s - 1)) * 4; sum[b] += d[o] * 0.3 + d[o + 1] * 0.6 + d[o + 2] * 0.1; n[b]++; } }
    let best = 0, at = 0.46; const f = i => n[i] ? sum[i] / n[i] : NaN; for (let i = 10; i < 26; i++) { const step = f(i + 1) - f(i - 1); if (step > best) { best = step; at = (i + 0.5) / 40; } } return best > 12 ? at : 0.46; } catch { return 0.46; }
}

// The shadow under the feet: how much of the light from above every spot of the floor loses to the soles, the ankles and the legs. Each point of the skin
// stands for its bit of surface; the feet are summed up on a fine grid, everything higher on a coarse one.
function footShadow(skin) {
  const { P, N, n, area } = skin; let y0 = Infinity, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, top = -Infinity, high = 0; for (let i = 0; i < n; i++) { y0 = Math.min(y0, P[i * 3 + 1]); top = Math.max(top, P[i * 3 + 1]); }
  for (let i = 0; i < n; i++) { const h = P[i * 3 + 1] - y0; if (h < 0.12) { x0 = Math.min(x0, P[i * 3]); x1 = Math.max(x1, P[i * 3]); z0 = Math.min(z0, P[i * 3 + 2]); z1 = Math.max(z1, P[i * 3 + 2]); } if (h >= 0.05 && h < 0.9) high++; } if (top - y0 < 0.5) return null;
  const S = 160, C = 40, half = Math.max(x1 - x0, z1 - z0) / 2 + 0.42, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, near = new Float32Array(S * S), far = new Float32Array(C * C), every = Math.max(1, Math.round(high / 2200));
  function put(to, G, i, reach, k) { const size = 2 * half / G, h = Math.max(0.0035, P[i * 3 + 1] - y0), gx = (P[i * 3] - cx + half) / size, gz = (P[i * 3 + 2] - cz + half) / size, R = reach / size, nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], w = area[i] * h / Math.PI * k;
    for (let q = Math.max(0, Math.floor(gz - R)); q <= Math.min(G - 1, gz + R); q++) for (let p = Math.max(0, Math.floor(gx - R)); p <= Math.min(G - 1, gx + R); p++) { const dx = (p + 0.5 - gx) * size, dz = (q + 0.5 - gz) * size, f = nx * dx + nz * dz - ny * h; if (f <= 0) continue; const l = h * h + dx * dx + dz * dz; to[q * G + p] += w * f / (l * l); } }
  for (let i = 0, k = 0; i < n; i++) { const h = P[i * 3 + 1] - y0; if (h < 0.05) put(near, S, i, Math.min(0.16, h * 3.5 + 0.014), 1); else if (h < 0.9 && k++ % every === 0) put(far, C, i, 9, every); }
  const coarse = (x, z) => { const a = clamp(x * C - 0.5, 0, C - 1.001), b = clamp(z * C - 0.5, 0, C - 1.001), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j; return (far[j * C + i] * (1 - u) + far[j * C + i + 1] * u) * (1 - v) + (far[(j + 1) * C + i] * (1 - u) + far[(j + 1) * C + i + 1] * u) * v; };
  const px = new Uint8Array(S * S * 4), studio = new Uint8Array(S * S * 4); for (let q = 0; q < S; q++) for (let p = 0; p < S; p++) { let sum = 0, w = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const i = p + a, j = q + b; if (i < 0 || j < 0 || i >= S || j >= S) continue; const k = (2 - Math.abs(a)) * (2 - Math.abs(b)); sum += Math.min(1, near[j * S + i]) * k; w += k; }
    const u = (p + 0.5) / S, v = (q + 0.5) / S, d = Math.hypot(u * 2 - 1, v * 2 - 1), a = Math.min(1, sum / w + coarse(u, v)), fade = clamp((1 - d) / 0.4, 0, 1), f = fade * fade * (3 - 2 * fade), o = (q * S + p) * 4, dark = 0.92 * a * f, pool = 0.42 * Math.exp(-((d / 0.50) ** 2)) * f, A = 1 - (1 - dark) * (1 - pool), lit = A > 0 ? pool * (1 - dark) / A : 0;
    px.set([0, 0, 0, Math.round(255 * dark)], o); studio.set([Math.round(98 * lit), Math.round(134 * lit), Math.round(170 * lit), Math.round(255 * A)], o); }
  const [bare, t] = [px, studio].map(d => { const t = new THREE.DataTexture(d, S, S); t.name = 'ground'; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; });
  const g = new THREE.PlaneGeometry(2 * half, 2 * half); g.rotateX(-Math.PI / 2); g.scale(1, 1, -1); const u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, (g.attributes.position.getX(i) / half + 1) / 2, (g.attributes.position.getZ(i) / half + 1) / 2);
  const s = new THREE.ShaderMaterial({ name: 'ground', uniforms: { uMap: { value: t } }, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }', fragmentShader: 'uniform sampler2D uMap; varying vec2 vAt; void main() { gl_FragColor = texture2D( uMap, vAt );\n #include <colorspace_fragment>\n }' }); // knows nothing of clipping planes: the floor is never cut
  s.color = new THREE.Color(1, 1, 1); s.emissive = new THREE.Color(0, 0, 0); s.userData.uniforms = s.uniforms; const m = new THREE.Mesh(g, s); m.position.set(cx, y0 + 0.0008, cz); m.name = '_context_ground'; m.renderOrder = -1; m.raycast = () => {}; m.userData.floors = [t, bare]; m.userData.extra = true; return m;
}

// ---------------------------------------------------------------------------------------------------------------------------
const lampUniforms = () => ({ uSky: SKY, uKeyShade: { value: new THREE.Vector4(1, 1, LAMP, 0) }, uRimShade: { value: new THREE.Vector4(1, 1, LAMP, 0) }, uDepth: { value: [NOTHING, NOTHING] } });
const defs = q => ({ QUALITY: q, SEEK: [6, 9, 16][q], LOOKS: [5, 8, 8][q], BLUR: [6, 11, 28][q] }), hairDefs = q => ({ QUALITY: q, SEEK: [4, 5, 9][q], LOOKS: [4, 5, 8][q], BLUR: [3, 5, 12][q] }), WHITE = new THREE.Color(1, 1, 1);
const standard = (made, src, more) => { const m = new THREE.MeshStandardMaterial({ name: src.name, color: src.color?.clone(), map: src.map, metalness: 0, roughness: src.roughness ?? 1, side: src.side, ...more }); made.add(m); return m; };
// what the lamps need to know: where it stands, how big a metre is there, and what of it can be seen (and so throws a shadow)
function stand(root, uniforms, casters, floor, quality) {
  const local = new THREE.Box3(), world = new THREE.Box3(), one = new THREE.Box3(), inv = root.matrixWorld.clone().invert(), M = new THREE.Matrix4(); for (const o of casters) { o.geometry.computeBoundingBox(); local.union(one.copy(o.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, o.matrixWorld))); }
  const shown = o => { for (; o && o !== root; o = o.parent) if (!o.visible) return false; return true; };
  // What is nearest to the eye is drawn first, so whatever it hides costs nothing: a closed heart takes half the time. Glassy parts keep their own place, and so does anything that was given one.
  const solid = casters.filter(o => o.renderOrder === 0), near = new Map(), arrange = d => {
    for (const o of solid) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); const { min, max } = o.geometry.boundingBox, e = o.matrixWorld.elements, along = j => d.x * e[j] + d.y * e[j + 1] + d.z * e[j + 2], x = along(0), y = along(4), z = along(8); near.set(o, along(12) + Math.min(x * min.x, x * max.x) + Math.min(y * min.y, y * max.y) + Math.min(z * min.z, z * max.z)); }
    solid.sort((a, b) => near.get(a) - near.get(b)).forEach((o, i) => { o.renderOrder = o.material.transparent ? 0 : i - solid.length; });
  };
  const me = { root, uniforms, floor, quality, local, arrange, version: 0, get scale() { return Math.cbrt(Math.abs(root.matrixWorld.determinant())) || 1; }, inScene(s) { let o = root; while (o.parent) o = o.parent; return o === s && root.visible; }, worldBox: () => world.copy(local).applyMatrix4(root.matrixWorld), seen() { let n = 0; for (let i = 0; i < casters.length; i++) if (shown(casters[i])) n += (i + 1) * (i + 7); return n; } };
  people.add(me); return me;
}
const setQuality = (me, made, q) => { q = clamp(Math.round(q), 0, 2); for (const m of made) if (m.defines && 'QUALITY' in m.defines) { Object.assign(m.defines, (m.userData.defs || defs)(q)); m.needsUpdate = true; } me.quality = q; me.version++; };
function tint(root, x, colour = '#ff5a3c', amount = 1) { const c = new THREE.Color(colour), o = typeof x === 'string' ? root.getObjectByName(x) : x, list = []; if (o?.isMesh) list.push(o); else o?.traverse(m => { if (m.isMesh && m.material?.emissive) list.push(m); }); for (const m of list) { m.material.color.copy(WHITE).lerp(c, 0.55 * amount); m.material.emissive.copy(c).multiplyScalar(0.42 * amount); } }
const undress = was => { for (const [o, w] of was) { o.material = w.material; o.castShadow = w.cast; o.receiveShadow = w.receive; o.renderOrder = w.order; } };

export function dressOrgan(root, { quality = 1, wet = 1 } = {}) {
  const was = new Map(), made = new Set(), uniforms = { ...lampUniforms(), uSkin: { value: new THREE.Vector4(0, 1.0, 0, 0.12) }, uScatter: { value: V3(0.0014, 0.0007, 0.0005) }, uToneMul: { value: V3(1, 1, 1) }, uWet: { value: wet } };
  root.updateMatrixWorld(true); root.traverse(o => { if (o.isMesh && o.material?.isMeshStandardMaterial) was.set(o, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder }); });
  for (const [o, { material: s }] of was) { skinShape(root, [o]); const m = standard(made, s, { normalMap: s.normalMap, roughnessMap: s.roughnessMap, aoMap: s.aoMap, shadowSide: THREE.FrontSide }); if (s.normalScale) m.normalScale.copy(s.normalScale); for (const t of [m.map, m.normalMap, m.aoMap]) if (t) t.anisotropy = 4;
    o.material = patch(m, 'organ', { pars: SKIN_PARS, vars: 'attribute vec2 skinShape; varying vec2 vSkin;', vert: 'vSkin = skinShape;', maps: SKIN_MAPS, light: SKIN_LIGHT, uniforms, defines: { ...defs(quality), WETCOAT: 1 } }); o.castShadow = o.receiveShadow = true; }
  const me = stand(root, uniforms, [...was.keys()], null, quality);
  return { root, uniforms, ready: Promise.resolve(), quality: q => setQuality(me, made, q), tint: (x, colour, amount) => tint(root, x, colour, amount), dispose() { people.delete(me); undress(was); made.forEach(m => m.dispose()); } };
}

const TONE = { light: [1.10, 1.17, 1.24], medium: [1, 1, 1], dark: [0.42, 0.33, 0.27] }; // only used until (or if) the pictures of a tone cannot be fetched
const HOME = new URL('../models/people/', import.meta.url).href;

export function dressPerson(root, { tone = 'medium', quality = 1, who = null, base = HOME, ground = true } = {}) {
  const all = [], kinds = { skin: [], eye: [], cornea: [], hair: [], brows: [], lashes: [], cloth: [] }, was = new Map(), made = new Set(), extra = [], pics = new Set();
  root.updateMatrixWorld(true); root.traverse(o => { if (!o.isMesh || Array.isArray(o.material)) return; const n = o.material.name || '', k = /^skin/.test(n) ? 'skin' : Object.keys(kinds).find(k => n.startsWith(k)); if (!k) return; all.push(o); kinds[k].push(o); was.set(o, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, order: o.renderOrder }); });
  const uniforms = { ...lampUniforms(), uPore: { value: pores() }, uSkin: { value: new THREE.Vector4(1.0, 1.25, 0.55, 0.32) }, uScatter: { value: V3(0.0042, 0.0018, 0.0011) }, uToneMul: { value: V3(1, 1, 1) }, uHairMul: { value: V3(1, 1, 1) }, uDarkEye: { value: 0 } }; // uSkin: depth of the pores, strength of the shine, down on the outline, light coming through
  if (quality > 0) rounder(root, [...kinds.skin, ...kinds.cloth], 0.00007);
  const skin = kinds.skin.length ? skinShape(root, kinds.skin) : null;
  if (kinds.eye.length && skin) { const e = eyeShape(root, kinds.eye, kinds.cornea, skin); pics.add(e.tex); const map = kinds.eye[0].material.map; Object.assign(uniforms, { uLids: { value: e.tex }, uIris: { value: new THREE.Vector4(map?.image ? irisSize(kinds.eye, map.image) : 0.46, 0, 0, 0) } }); }
  if (kinds.hair.length) hairDepth(root, kinds.hair); for (const o of [...kinds.brows, ...kinds.lashes]) o.geometry.setAttribute('deep', new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count), 1));
  const std = (o, src, more) => standard(made, src, more);
  const EYE_VARS = 'attribute vec4 eyeAt; varying vec4 vEye; varying vec3 vEyeV, vEyeL, vEyeF;', EYE_VERT = `{ mat4 back = inverse( modelMatrix ); vEye = eyeAt; vEyeV = ( back * vec4( cameraPosition, 1.0 ) ).xyz - position; vEyeL = ( back * vec4( ${KEY.toArray().join(', ')}, 0.0 ) ).xyz; vEyeF = ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz; }`;
  const HAIR_VARS = 'attribute vec3 along; attribute float deep; varying vec3 vAlong; varying float vDeep;', HAIR_VERT = 'vAlong = normalize( ( modelViewMatrix * vec4( along, 0.0 ) ).xyz ); vDeep = deep;';

  const dress = {
    skin(o, s) { const m = std(o, s, { normalMap: s.normalMap, roughnessMap: s.roughnessMap, aoMap: s.aoMap, shadowSide: THREE.FrontSide }); if (s.normalScale) m.normalScale.copy(s.normalScale); for (const t of [m.map, m.normalMap, m.aoMap]) if (t) t.anisotropy = 4; return patch(m, 'skin', { pars: SKIN_PARS, vars: 'attribute vec2 skinShape; varying vec2 vSkin;', vert: 'vSkin = skinShape;', maps: SKIN_MAPS, light: SKIN_LIGHT, uniforms, defines: defs(quality) }); },
    eye(o, s) { const m = std(o, s, { roughness: 0.3 }); return patch(m, 'eye', { pars: EYE_PARS, vars: EYE_VARS, vert: EYE_VERT, light: EYE_LIGHT, uniforms, defines: { ...defs(quality), ...(kinds.cornea.length ? {} : { WET: 1 }) } }); },
    cornea(o, s) { const m = std(o, s, { map: null, transparent: true, depthWrite: false, roughness: 0.03, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); m.color.set('#fff'); o.renderOrder = 1; return patch(m, 'cornea', { pars: EYE_PARS, vars: EYE_VARS, vert: EYE_VERT, light: CORNEA_LIGHT, uniforms, defines: defs(quality) }); },
    strands(o, s, k) { const [wide, long] = hairShape(o, s.map?.image), hair = k === 'hair', own = { ...uniforms, uStrands: { value: strandTile() }, uStrand: { value: V3(wide / 0.052, long / 0.13, hair ? 1 : 0) }, uHair: { value: hair ? new THREE.Vector4(1, 130, 26, average(s.map?.image)) : new THREE.Vector4(0.25, 60, 16, average(s.map?.image)) } };
      const m = std(o, s, { aoMap: s.aoMap || null, side: THREE.DoubleSide, forceSinglePass: true, shadowSide: THREE.DoubleSide, ...(hair ? { alphaTest: 0.55 } : { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }) }); if (m.map) m.map.anisotropy = 4;
      const spec = { pars: HAIR_PARS, vars: HAIR_VARS, vert: HAIR_VERT, light: HAIR_LIGHT, uniforms: own, defines: hairDefs(quality) }; patch(m, 'hair', spec); m.userData.defs = hairDefs; if (!hair) { o.renderOrder = k === 'brows' ? 2 : 4; return m; }
      const f = std(o, s, { aoMap: s.aoMap || null, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, alphaTest: 0.02 }); patch(f, 'hair', { ...spec, defines: { ...spec.defines, FRINGE: 1 } }); f.userData.defs = hairDefs; const soft = new THREE.Mesh(o.geometry, f); soft.name = '_context_hair_soft'; soft.renderOrder = 3; soft.raycast = () => {}; soft.receiveShadow = true; soft.castShadow = false; soft.userData.extra = true; o.add(soft); extra.push(soft); return m; },
    cloth(o, s) { const m = std(o, s, { normalMap: s.normalMap, aoMap: s.aoMap, shadowSide: THREE.FrontSide }); if (s.normalScale) m.normalScale.copy(s.normalScale); return patch(m, 'cloth', { pars: '', light: CLOTH_LIGHT, uniforms, defines: defs(quality) }); },
  };
  function average(image) { if (!image) return 0.05; try { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(image, 0, 0, 32, 32); const d = g.getImageData(0, 0, 32, 32).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 90) { s += ((d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1) / 255) ** 2.2; n++; } return n ? s / n : 0.05; } catch { return 0.05; } }
  for (const [k, list] of Object.entries(kinds)) for (const o of list) { const s = was.get(o).material; o.material = k === 'hair' || k === 'brows' || k === 'lashes' ? dress.strands(o, s, k) : dress[k](o, s); o.receiveShadow = true; o.castShadow = k === 'skin' || k === 'hair' || k === 'cloth'; }
  const floor = ground && skin ? footShadow(skin) : null; if (floor) { root.add(floor); extra.push(floor); made.add(floor.material); floor.userData.floors.forEach(t => pics.add(t)); }

  const me = stand(root, uniforms, all.filter(o => o.castShadow), floor, quality);

  // ---------- skin tone ----------
  const own = new Map(); for (const o of kinds.skin) own.set(o, o.material.map); let turnNo = 0, fetched = [], ready = Promise.resolve(); const parts = kinds.skin.some(o => /head/.test(o.material.name)) ? ['body', 'head'] : ['body'], plain = () => { for (const [o, m] of own) o.material.map = m; fetched.forEach(x => x.dispose()); fetched = []; me.version++; };
  const height = me.local.getSize(V3()).y, name = who || root.userData.who || (height > 1.705 ? 'man' : 'woman');
  function setTone(t) {
    const mine = ++turnNo, dark = t === 'dark'; uniforms.uToneMul.value.set(1, 1, 1); uniforms.uHairMul.value.set(...(dark ? [0.24, 0.27, 0.34] : [0.82, 0.75, 0.68])); uniforms.uDarkEye.value = dark ? 1 : 0; uniforms.uSkin.value.y = dark ? 0.95 : 1.15; if (t === 'medium' || !TONE[t]) { plain(); return ready = Promise.resolve(); }
    uniforms.uToneMul.value.set(...TONE[t]); const get = part => new THREE.TextureLoader().loadAsync(`${base}${name}-${t}-${part}.webp`).then(x => { const m = [...own.values()][0]; x.colorSpace = THREE.SRGBColorSpace; x.flipY = false; x.wrapS = m?.wrapS ?? x.wrapS; x.wrapT = m?.wrapT ?? x.wrapT; x.anisotropy = 4; return x; });
    return ready = Promise.allSettled(parts.map(get)).then(all => { const got = all.map(x => x.value); if (mine !== turnNo || got.includes(undefined)) { got.forEach(x => x?.dispose()); if (mine === turnNo) plain(); return; } // one picture of a tone alone is of no use: a head must not wear the picture of the body. Then the simple stand-in above stays, over the model's own pictures
      const [b, h] = got; for (const o of kinds.skin) o.material.map = /head/.test(o.material.name) ? h : b; fetched.forEach(x => x.dispose()); fetched = got; uniforms.uToneMul.value.set(1, 1, 1); me.version++; });
  }
  setTone(tone);

  return {
    root, uniforms, ground: floor, get ready() { return ready; }, tone: setTone,
    quality: q => setQuality(me, made, q),
    tint: (x, colour, amount) => tint(root, x, colour, amount),
    dispose() { people.delete(me); turnNo++; undress(was); extra.forEach(o => o.removeFromParent()); floor?.geometry.dispose(); made.forEach(m => m.dispose()); pics.forEach(t => t.dispose()); fetched.forEach(t => t.dispose()); },
  };
}
