import { Vector3, MathUtils } from "three";
import { TRACK_HALF_W } from "../rendering/lunar-race-track.mjs";

const { clamp, damp } = MathUtils;
const EDGE = TRACK_HALF_W - 1.18;
const WIDTH = 2.14, LENGTH = 3.36;
export const TEST_FLEET = [
  { name: "FALCON-12", chassis: "falcon", color: 0xc9ced2, hull: 0xc6cdd1, stripe: 0x27405a, baseSpeed: 24.4, grid: -3.1, startOffset: 7 },
  { name: "TITAN-88", chassis: "titan", color: 0xdd8849, hull: 0xbc6636, stripe: 0xe0dcd0, baseSpeed: 25, grid: 3.1, startOffset: 13 },
  { name: "UFO-X00", chassis: "ufo", color: 0x86abca, hull: 0x344e67, stripe: 0xca804c, baseSpeed: 25.6, grid: 0.2, startOffset: 19 },
];
export const BARRIERS = [
  { u: 0.11, lat: -3.4, kind: "laser" },
  { u: 0.19, lat: 0.0, kind: "pillar" },
  { u: 0.27, lat: 3.1, kind: "laser" },
  { u: 0.36, lat: 0.0, kind: "pillar" },
  { u: 0.54, lat: -3.0, kind: "laser" },
  { u: 0.68, lat: 0.0, kind: "pillar" },
  { u: 0.76, lat: 3.2, kind: "laser" },
  { u: 0.91, lat: 0.0, kind: "pillar" },
];

export function resetPilot(rv) {
  Object.assign(rv, {
    dist: rv.startOffset, lat: rv.grid, speed: 0, lateral: 0, aim: rv.grid,
    headingYaw: 0, pitch: 0, roll: 0, braking: false, impactCooldown: 0,
    hitCooldown: 0, kdTimer: 0, kdHeight: 0, kdSpin: 0,
    kdSide: 1, kdStartLat: rv.grid, kdTargetLat: rv.grid,
    aiBoosting: false, aiNitroTimer: 0, aiNitroCooldown: 3.2 + rv.idx * 2.3, respawnGrace: 0,
  });
}

// Keep odometers unwrapped for scoring, wrap only physical separation.
export function lapGap(delta, length) {
  return delta - length * Math.round(delta / length);
}

const frame = { p: new Vector3(), T: new Vector3(), R: new Vector3(), U: new Vector3() };
function curvature(track, s) {
  track.sampleAtDist(s, frame);
  // The inside of a turn changes sides on the inverted deck.
  return frame.curv * Math.cos(frame.roll ?? 0);
}

// Follow a bend inside at its apex but use the outside for entry and exit.
// Samples are spaced in metres rather than curve indices (nonuniform arcs).
export function apexLine(track, s) {
  const bend = curvature(track, s);
  const flanks = curvature(track, s - 22) + curvature(track, s + 22);
  return 3.85 * Math.tanh(54 * (bend - 0.44 * flanks));
}

export function drivePilot(rv, track, dt, cruise, obstacles, rivals, player) {
  const bend = curvature(track, rv.dist);
  const ahead = curvature(track, rv.dist + 13);
  const line = apexLine(track, rv.dist + 0.23 * rv.speed);
  const peak = Math.max(Math.abs(bend), Math.abs(ahead));
  let speed = cruise * (1 - clamp((peak - 0.01) * 5.2, 0, 0.27));
  rv.impactCooldown = Math.max(0, rv.impactCooldown - dt);

  // Build forbidden lateral intervals only for traffic inside the closing
  // horizon. Prefer keeping the chosen passing side until the rear clears.
  const hazards = [];
  for (const ob of obstacles) {
    if (!ob.active) continue;
    const d = lapGap(ob.dist - rv.dist, track.totalLen);
    if (d < -4 || d > 10 + rv.speed * 1.12) continue;
    hazards.push({ lat: ob.lat, width: ob.halfW + 1.45, weight: 180, d });
  }
  function watch(car) {
    if (!car || car === rv || car.kdTimer > 0) return;
    const d = lapGap(car.dist - rv.dist, track.totalLen);
    const closing = Math.max(rv.speed, speed) - car.speed;
    if (d < -4.1 || d > 5.8 + Math.max(0, closing) * 1.18) return;
    const lat = car.lat + clamp((car.lateral || 0) * 0.15, -0.6, 0.6);
    hazards.push({ lat, width: WIDTH + 0.46, weight: 72, near: Math.abs(d) < 4.3 });
    if (d > 0 && d < LENGTH + Math.max(0, closing) * 0.45 && Math.abs(rv.lat - car.lat) < WIDTH)
      speed = Math.min(speed, car.speed + Math.max(0, d - LENGTH) * 1.3);
  }
  for (const car of rivals) watch(car);
  watch(player);

  let target = line;
  if (hazards.length) {
    let best = Infinity;
    // A minimum-distance solution is either the preferred line or an
    // interval edge; there are no fixed lanes to jump between.
    function consider(x) {
      if (Math.abs(x) > EDGE) return;
      let cost = Math.abs(x - line) + Math.abs(x - rv.lat) * 0.75 + Math.abs(x - rv.aim) * 0.6;
      for (const h of hazards) cost += h.weight * Math.max(0, h.width - Math.abs(h.lat - x));
      if (cost < best) { best = cost; target = x; }
    }
    consider(line);
    for (const h of hazards) {
      consider(h.lat - h.width);
      consider(h.lat + h.width);
    }
  }

  // Yield before the throat if the escape route crosses a neighbour.
  for (const b of hazards) {
    if (b.d > 0 && b.d < 4 + rv.speed && Math.abs(rv.lat - b.lat) < b.width) {
      const boxed = hazards.some(h => h.near && Math.abs(h.lat - target) < h.width + Math.abs(target - rv.lat) * 0.45);
      if (boxed) speed = Math.min(speed, Math.max(4, b.d - 4));
    }
  }
  rv.aim = target;
  const lastSpeed = rv.speed, lastLateral = rv.lateral;
  rv.speed += clamp((speed - rv.speed) * 3.8, -19, rv.aiBoosting ? 16 : 12) * dt;
  rv.dist += rv.speed * dt;
  const steering = clamp((target - rv.lat) * 4.7, -7.8, 7.8);
  rv.lateral = damp(rv.lateral, steering, 14, dt);
  rv.lat = clamp(rv.lat + rv.lateral * dt, -EDGE, EDGE);
  const acceleration = (rv.speed - lastSpeed) / Math.max(0.001, dt);
  const lateralG = rv.speed ** 2 * bend + (rv.lateral - lastLateral) / Math.max(0.001, dt);
  rv.headingYaw = damp(rv.headingYaw, -Math.atan2(rv.lateral, Math.max(18, rv.speed)), 10, dt);
  rv.pitch = damp(rv.pitch, clamp(acceleration * 0.0033, -0.054, 0.04), 9, dt);
  rv.roll = damp(rv.roll, clamp(lateralG * 0.0045, -0.092, 0.092), 7.5, dt);
  rv.braking = acceleration < -1.15;
}

// Resolve residual contact front-to-back. Pin the player, barriers and each
// settled rover in turn. Project along the shortest available side or drop
// just behind a blocker; never push a car through a wall or ahead in rank.
export function resolveTraffic(rivals, length, obstacles, player, onHit) {
  const cars = rivals.filter(c => c.kdTimer <= 0).sort((a,b) => b.dist - a.dist);
  for (let i = 0; i < cars.length; ++i) {
    const car = cars[i], bodies = [];
    function add(body, w = WIDTH, l = LENGTH) {
      const ahead = lapGap(body.dist - car.dist, length);
      if (Math.abs(ahead) < l * 5) bodies.push({ body, x: body.lat, s: ahead, w, l });
    }
    for (const ob of obstacles) if (ob.active) add(ob, ob.halfW + 1.12, 3.05);
    if (player) add(player, 1.8, 2.75);
    for (let j = 0; j < i; j++) add(cars[j]);
    const hit = bodies.find(b => Math.abs(b.x - car.lat) < b.w && Math.abs(b.s) < b.l);
    if (!hit) continue;
    let cost = Infinity, x = car.lat, s = 0;
    function fit(lat, back) {
      if (Math.abs(lat) > EDGE || back > 0) return;
      const score = Math.abs(lat - car.lat) + Math.abs(back);
      if (score >= cost || bodies.some(b => Math.abs(b.x - lat) < b.w && Math.abs(b.s - back) < b.l)) return;
      cost = score; x = lat; s = back;
    }
    for (const b of bodies) {
      fit(b.x - b.w - 0.02, 0);
      fit(b.x + b.w + 0.02, 0);
      fit(car.lat, b.s - b.l - 0.02);
      // A diagonal correction can clear two bumpers without snapping a lane sideways.
      for (const c of bodies) if (c !== b) {
        fit(c.x - c.w - 0.02, b.s - b.l - 0.02);
        fit(c.x + c.w + 0.02, b.s - b.l - 0.02);
      }
    }
    if (s < 0) {
      const impulse = Math.max(0, car.speed - (hit.body.speed ?? 0)) * 0.62;
      car.speed = Math.max(0, car.speed - impulse);
      if (hit.body !== player && hit.body.speed != null) hit.body.speed += impulse * 0.45;
      car.braking = true;
    } else {
      const kick = Math.sign(x - car.lat) * 2.25;
      car.lateral = kick;
      if (hit.body !== player && hit.body.lateral != null) hit.body.lateral -= kick * 0.6;
    }
    car.lat = x;
    car.dist += s;
    if (car.impactCooldown <= 0 && hit.body !== player) {
      onHit?.(car);
      car.impactCooldown = 0.32;
    }
  }
}
