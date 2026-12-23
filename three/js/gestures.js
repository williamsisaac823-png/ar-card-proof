import * as THREE from 'three';

const defaults = {
  close: 0.25, open: 0.46, // Normalized tip gaps to enter and leave a pinch.
  follow: 0.38, // While held, a slightly loose pinch still moves the model; past this it freezes until let go.
  lossMs: 250, // Keep ownership during brief occlusions.
  minCutoff: 1.15, derivativeCutoff: 1.5, // Hz at rest and for speed estimation.
  pointBeta: 0.035, depthBeta: 5, rotationBeta: 2, // Extra Hz per px/s, log-size/s, rad/s.
  rotationZone: 0.055, rotationGain: 1.5, // Radians of slack, then angular multiplier.
  depthZone: 0.045, depthGain: 1.4, // Slack in log magnification, then log-scale gain.
  swingGain: 2.2, // Radians of yaw per relative log magnification between hands.
};
const palm = [0, 5, 9, 13, 17];
const knuckles = palm.slice(1);
const supportingTips = [12, 16, 20];
const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const clamp = THREE.MathUtils.clamp;
const slack = (x, zone) => Math.sign(x) * Math.max(0, Math.abs(x) - zone);
const alpha = (hz, dt) => 1 - 1 / (1 + 2 * Math.PI * hz * dt);
function align(q, ref) {
  if (q.dot(ref) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  return q;
}

// One Euro on R³ or SO(3). Estimate the signed velocity first so alternating
// landmark noise cancels before its magnitude determines the tracking bandwidth.
function filter(beta, cfg, angular = false) {
  const value = angular ? Q() : V(), last = value.clone();
  const velocity = V(), rate = V(), relative = Q();
  let initialized = false;
  return {
    value,
    sample(raw, dt, seed) {
      if (seed || !initialized) {
        initialized = true;
        velocity.set(0, 0, 0);
        value.copy(raw);
      } else {
        if (angular) {
          align(raw, last);
          relative.copy(last).invert().premultiply(raw);
          const sin = Math.hypot(relative.x, relative.y, relative.z);
          rate.set(relative.x, relative.y, relative.z)
            .multiplyScalar(sin > 1e-8 ? 2 * Math.atan2(sin, relative.w) / (sin * dt) : 0);
        } else rate.subVectors(raw, last).divideScalar(dt);
        velocity.lerp(rate, alpha(cfg.derivativeCutoff, dt));
        const a = alpha(cfg.minCutoff + beta * velocity.length(), dt);
        if (angular) value.slerp(raw, a);
        else value.lerp(raw, a);
      }
      last.copy(raw);
    },
  };
}

function measurement() {
  return { center: V(), tip: V(), depth: V(), q: Q(), width: 0, ratio: 1, pose: false };
}
const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const screenDist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

function measure(hand, m, x, y, z, matrix) {
  const s = hand?.screen, w = hand?.world;
  if (s?.length !== 21 || w?.length !== 21) return false;
  for (let i = 0; i < 21; i++) {
    // Also bound finite coordinates before products or differences can overflow.
    if (!(Math.abs(s[i]?.x) < 1e7 && Math.abs(s[i]?.y) < 1e7 &&
          Math.abs(w[i]?.x) < 10 && Math.abs(w[i]?.y) < 10 && Math.abs(w[i]?.z) < 10)) return false;
  }
  m.center.set(0, 0, 0);
  x.set(0, 0, 0);
  for (const i of knuckles) {
    m.center.x += s[i].x / 4;
    m.center.y += s[i].y / 4;
    x.addScaledVector(w[i], 0.25);
  }
  const length = dist(x, w[0]);
  const size = (length + dist(w[5], w[17])) / 2;
  if (size < 0.015) return false;

  // Fit a single px/metre magnification to the projected palm. Long projected
  // spans carry more weight than spans foreshortened by a hand turn.
  let pixels2 = 0, metres2 = 0;
  for (let i = 0; i < palm.length; i++) {
    for (let j = 0; j < i; j++) {
      pixels2 += screenDist(s[palm[i]], s[palm[j]]) ** 2;
      metres2 += screenDist(w[palm[i]], w[palm[j]]) ** 2;
    }
  }
  if (metres2 < 0.0001 || pixels2 < 4) return false;
  const mag = Math.sqrt(pixels2 / metres2);
  m.depth.set(Math.log(mag), 0, 0);
  m.width = mag * size;
  m.tip.set((s[4].x + s[8].x) / 2, (s[4].y + s[8].y) / 2, 0);
  m.ratio = 0.75 * dist(w[4], w[8]) / size + 0.25 * screenDist(s[4], s[8]) / m.width;

  // Curled fingers can stack their tips directly under the thumb in a fist.
  // At least the index or a supporting finger must reach out from the palm.
  let extended = 0;
  for (const tip of supportingTips) {
    if (dist(w[tip], w[0]) > dist(w[tip - 4], w[0]) + 0.18 * size) extended++;
  }
  const reach = dist(w[8], w[0]) - dist(w[5], w[0]);
  const indexLength = dist(w[5], w[6]) + dist(w[6], w[7]) + dist(w[7], w[8]);
  const straightPoint = !extended && dist(w[5], w[8]) > 0.93 * indexLength;
  m.pose = (extended > 0 || reach > 0.2 * size) && !straightPoint;

  y.subVectors(x, w[0]);
  // Average two lateral spans and four longitudinal spans. Convert both axes
  // to viewer space before constructing the right-handed basis.
  x.subVectors(w[5], w[17]).add(z.subVectors(w[9], w[13]));
  x.set(x.x, -x.y, -x.z);
  y.set(y.x, -y.y, -y.z);
  m.oriented = x.length() > 0.25 * size && y.length() > 0.25 * size;
  x.normalize();
  z.crossVectors(x, y.normalize());
  m.oriented &&= z.lengthSq() > 0.09;
  if (m.oriented) {
    z.normalize();
    y.crossVectors(z, x);
    m.q.setFromRotationMatrix(matrix.makeBasis(x, y, z)).normalize();
  }
  return true;
}

function track(cfg) {
  return {
    last: -Infinity, seen: false, held: false, closed: false, pressed: false,
    votes: 0, clear: false, raw: V(), velocity: V(), offset: V(), anchor: V(),
    point: filter(cfg.pointBeta, cfg), palm: filter(cfg.pointBeta, cfg),
    depth: filter(cfg.depthBeta, cfg), orient: filter(cfg.rotationBeta, cfg, true),
    hasFrame: false, cursor: { x: 0, y: 0, pinch: 0, state: 'open' },
  };
}
function forget(t) {
  t.last = -Infinity;
  t.seen = t.held = t.closed = t.pressed = t.hasFrame = false;
  t.votes = 0;
}

export function createGestures(options = {}) {
  const cfg = { ...defaults };
  for (const key of Object.keys(cfg)) {
    if (Number.isFinite(options?.[key]) && options[key] >= 0 && options[key] <= 1e6) cfg[key] = options[key];
  }
  const tracks = [track(cfg), track(cfg)], measurements = [measurement(), measurement()];
  const x = V(), y = V(), z = V(), matrix = new THREE.Matrix4();
  const pair = V(), origin = V(), orientRef = Q(), baseQ = Q(), dq = Q(), turn = Q();
  const delta = { dx: 0, dy: 0, scale: 1, rotation: Q() };
  const press = { x: 0, y: 0 };
  const out = { mode: 'none', cursors: [], press: null, start: false, end: false, delta };
  let mask = 0, paused = false, clock = 0, bx, by, bs, depth0, span0, angle0, depSign;
  let frameReady = false;

  function cost(t, m, now) {
    if (t.last === -Infinity) return 0.99;
    const dt = Math.min(now - t.last, 90);
    const d = x.copy(t.raw).addScaledVector(t.velocity, dt).distanceTo(m.center);
    return d / Math.max(60, 2.4 * Math.max(t.width, m.width) + dt * 0.8);
  }
  function sample(t, m, now, hit) {
    const fresh = t.last === -Infinity, elapsed = now - t.last;
    // A camera stall can omit the update entirely. Learn normal cadence so a
    // consistently low frame rate still tracks motion.
    const gap = !t.seen || elapsed > Math.max(100, 3 * t.cadence);
    t.cadence = fresh ? 16 : (t.cadence + clamp(elapsed, 1, 250)) / 2;
    if (gap) {
      if (t.held) paused = true;
    }
    const ms = clamp(now - t.last, 1, 120);
    if (gap) t.velocity.set(0, 0, 0);
    else t.velocity.lerp(x.subVectors(m.center, t.raw).divideScalar(ms), 0.55);
    t.raw.copy(m.center);
    t.last = now;
    t.seen = true;
    t.width = m.width;
    const dt = ms / 1000;
    t.point.sample(m.tip, dt, gap);
    t.palm.sample(m.center, dt, gap);
    t.depth.sample(m.depth, dt, gap);
    if (m.oriented) t.orient.sample(m.q, dt, gap || !t.hasFrame);
    if (m.oriented || fresh) t.hasFrame = m.oriented;
    // Tight: follow. Loose but steady: still follow. Opening quickly: that is a letting-go, so freeze.
    t.slow = gap || !(t.slow >= 0) ? m.ratio : t.slow + (m.ratio - t.slow) * Math.min(1, dt / 0.35);
    t.clear = m.pose && (m.ratio <= cfg.close || t.held && m.ratio <= cfg.follow && m.ratio - t.slow < 0.07);
    const vote = t.closed ? !m.pose || m.ratio >= cfg.open : t.clear;
    t.votes = vote ? t.votes + 1 : 0;
    if (t.votes >= (t.closed ? 3 : 2)) {
      t.votes = 0;
      t.closed = !t.closed;
      t.pressed = t.held = false;
      if (t.closed) {
        const p = t.point.value;
        const target = hit?.(p.x, p.y);
        t.pressed = target === 'button';
        t.held = target === 'model';
        t.canJoin = target == null;
        if (t.pressed && !out.press) {
          press.x = p.x;
          press.y = p.y;
          out.press = press;
        }
        t.offset.subVectors(p, t.palm.value);
      }
    }
    t.anchor.addVectors(t.palm.value, t.offset);
  }
  function cursorFor(t) {
    const cursor = t.cursor, pos = t.held ? t.anchor : t.point.value;
    cursor.x = pos.x;
    cursor.y = pos.y;
    cursor.state = t.held ? 'holding' : t.pressed ? 'pressed' : t.closed ? 'pinching' : 'open';
    out.cursors.push(cursor);
  }
  const penalty = c => c > 1 ? 3 : c;
  function identity() {
    delta.dx = delta.dy = 0;
    delta.scale = 1;
    delta.rotation.identity();
  }
  function transform(next, rebase) {
    const a = tracks[next === 2 ? 1 : 0], b = tracks[1], two = next === 3;
    const pos = x.copy(a.anchor);
    let depth = a.depth.value.x, span = 1, angle = 0;
    if (two) {
      pos.lerp(b.anchor, 0.5);
      pair.subVectors(b.anchor, a.anchor);
      span = pair.length();
      angle = Math.atan2(pair.y, pair.x);
      depth = b.depth.value.x - depth;
      if (span < 12) { paused = true; return; } // Indeterminate wheel axis.
    }
    if (rebase) {
      origin.copy(pos);
      bx = delta.dx; by = delta.dy; bs = delta.scale;
      baseQ.copy(delta.rotation);
      frameReady = a.hasFrame;
      orientRef.copy(a.orient.value).invert();
      depth0 = depth; span0 = span; angle0 = angle;
      depSign = pair.x < 0 ? -1 : 1;
      return;
    }
    delta.dx = bx + pos.x - origin.x;
    delta.dy = by + pos.y - origin.y;
    const logScale = two ? Math.log(span / span0) : cfg.depthGain * slack(depth - depth0, cfg.depthZone);
    delta.scale = clamp(bs * Math.exp(logScale), 0.35, 3.5);
    if (two) {
      dq.setFromAxisAngle(Z, angle0 - angle)
        .multiply(turn.setFromAxisAngle(Y, -depSign * cfg.swingGain * slack(depth - depth0, cfg.depthZone)));
    } else {
      if (!a.hasFrame) return;
      if (!frameReady) {
        orientRef.copy(a.orient.value).invert();
        frameReady = true;
      }
      dq.copy(a.orient.value).multiply(orientRef);
      const sin = Math.hypot(dq.x, dq.y, dq.z);
      if (sin < 1e-8) dq.identity();
      else {
        y.set(dq.x, dq.y, dq.z).divideScalar(sin);
        dq.setFromAxisAngle(y, cfg.rotationGain * slack(2 * Math.atan2(sin, dq.w), cfg.rotationZone));
      }
    }
    align(dq.multiply(baseQ).normalize(), delta.rotation);
    delta.rotation.copy(dq);
  }
  function update(hands, nowMs, hit) {
    const now = Number.isFinite(nowMs) ? Math.max(clock, nowMs) : clock;
    clock = now;
    out.start = out.end = false;
    out.press = null;
    out.cursors.length = 0;
    let n = 0;
    for (let i = 0; i < Math.min(2, hands?.length || 0); i++) {
      if (measure(hands[i], measurements[n], x, y, z, matrix)) n++;
    }
    for (const t of tracks) if (now - t.last > cfg.lossMs) forget(t);
    const [a, b] = tracks, [u, v] = measurements;
    let first = -1, second = -1;
    if (n) {
      const au = cost(a, u, now), bu = cost(b, u, now);
      if (n === 1) {
        if (Math.min(au, bu) <= 1) first = au <= bu ? 0 : 1;
      } else {
        const av = cost(a, v, now), bv = cost(b, v, now);
        // Prefer the assignment with more plausible matches, then shortest travel.
        const swap = penalty(av) + penalty(bu) < penalty(au) + penalty(bv);
        if ((swap ? bu : au) <= 1) first = swap ? 1 : 0;
        if ((swap ? av : bv) <= 1) second = swap ? 0 : 1;
      }
    }
    for (let i = 0; i < 2; i++) {
      const t = tracks[i];
      t.canJoin = false;
      if (first === i || second === i) {
        const m = first === i ? u : v;
        sample(t, m, now, hit);
        t.cursor.pinch = clamp(1 - m.ratio / Math.max(0.001, cfg.open), 0, 1);
      }
      else { t.seen = false; t.votes = 0; }
    }
    // Resolve simultaneous starts only after both hit tests. A fresh air
    // pinch can join a model hold from either side, independent of slot order.
    if (a.canJoin && b.held) a.held = true;
    if (b.canJoin && a.held) b.held = true;
    if (a.seen) cursorFor(a);
    if (b.seen) cursorFor(b);
    const next = Number(a.held) + 2 * Number(b.held);
    out.start = !mask && !!next;
    out.end = !!mask && !next;
    if (!mask) identity();
    if (next) {
      const clear = (!a.held || a.seen && a.clear) && (!b.held || b.seen && b.clear);
      if (clear) {
        const rebase = paused || mask !== next;
        paused = false;
        transform(next, rebase);
      } else paused = true;
    }
    mask = next;
    out.mode = next === 3 ? 'two' : next ? 'hold' : n ? 'ready' : 'none';
    return out; // Borrowed result, including cursors and quaternion, reused next frame.
  }
  function reset() {
    tracks.forEach(forget);
    mask = clock = 0;
    paused = false;
    identity();
  }
  return { update, reset };
}
