import * as THREE from "three";
import { groundDustFan, MOON_GRAVITY } from "./lunar-field-optics.mjs";
import { softBeam } from "../world/lunar-hero-assets.mjs";

// Match the deck sensor's lock line. Feed the existing 48-instance chip pool;
// the lifetime is the positive root of y = h + vy*t - g*t²/2, not a UI timer.
const FOCUS = 0.45;
export function resonanceShard(origin, colorHex, index) {
  const angle = index * 2.39996323;
  const x = Math.cos(angle), z = Math.sin(angle);
  const speed = 0.34 + (index % 7) * 0.13;
  const vy = 0.32 + (index % 5) * 0.15;
  return {
    x: origin.x + x * 0.035, y: origin.y + FOCUS, z: origin.z + z * 0.035,
    vx: x * speed, vy, vz: z * speed, t: 0, colorHex, splinter: true,
    duration: (vy + Math.sqrt(vy * vy + 2 * MOON_GRAVITY * FOCUS)) / MOON_GRAVITY,
  };
}

function makeArc() {
  const points = [], colors = [];
  // Broken filament paths, cold-white at the common focal point.
  for (let branch = 0; branch < 5; branch++) {
    let last = [0, 0, 0];
    for (let step = 1; step <= 5; step++) {
      const a = branch * 2.4 + Math.sin(step * 3.7 + branch) * 0.26;
      const r = (0.035 + branch * 0.006) * step;
      const next = [r * Math.cos(a), (branch - 2) * step * 0.013 + Math.cos(a * 3) * 0.036, r * Math.sin(a)];
      points.push(...last, ...next);
      const k = 1 - step / 6;
      colors.push(k, k + 0.23, k + 0.75, k * 0.6, k, k + 0.29);
      last = next;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
}

// One receiver shaft, one ballistic fan and one calibration filament batch per
// mode. The gameplay owner supplies eligibility; this never delays a decision.
export function createExtractionOptics(group, dataDestination, height) {
  const arc = makeArc();
  arc.name = "resonance micro-arc";
  const light = softBeam(new THREE.Color().setRGB(0.66, 0.85, 1.12));
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.042, 7, 16, 1, true), light);
  column.name = "recovery uplink";
  column.rotation.z = 0.07;
  const dust = groundDustFan({ count: 84, spread: 0.26 });
  dust.mesh.name = "pad regolith";
  group.add(arc, column, dust.mesh);
  let arcAge, liftAge;

  function reset() {
    arcAge = liftAge = 0;
    arc.visible = column.visible = dust.mesh.visible = false;
    if (dataDestination) column.position.copy(dataDestination);
    else column.position.set(0, height(0, 0) + 0.08, 0);
    column.translateY(column.geometry.parameters.height / 2);
    dust.mesh.position.y = height(0, 0) + 0.03;
  }
  reset();

  function resonate(origin) {
    arcAge = 0;
    arc.position.copy(origin);
    arc.position.y += FOCUS;
    arc.material.opacity = 1;
    arc.rotation.y = 0;
    arc.visible = true;
  }

  function tick(dt, time, armed, distanceToEdge) {
    if (arc.visible) {
      arcAge += dt;
      arc.visible = arcAge < 0.24;
      arc.rotation.y = 0.21 * Math.sin(arcAge * 124);
      arc.material.opacity = Math.max(0, 1 - arcAge / 0.24) ** 2;
    }
    column.visible = armed;
    dust.mesh.visible = armed && distanceToEdge < 4;
    if (!dust.mesh.visible) liftAge = 0;
    if (!armed) return;
    const approach = 1 - THREE.MathUtils.smoothstep(distanceToEdge, 0, 5);
    light.uniforms.gain.value = 0.32 + approach * (0.5 + 0.09 * Math.sin(time * 11));
    if (dust.mesh.visible) {
      liftAge = (liftAge + dt) % 0.8;
      // The dialog pauses the world on entry; leave the grains mid-flight.
      dust.update(distanceToEdge <= 0 ? 0.31 : liftAge, approach * 0.76);
    }
  }

  return { reset, resonate, tick };
}
