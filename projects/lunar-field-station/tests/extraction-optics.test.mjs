import assert from "node:assert/strict";
import test from "node:test";
import { createExtractionOptics, resonanceShard } from "../src/rendering/lunar-extraction-optics.mjs";
import { ballisticHeight } from "../src/rendering/lunar-field-optics.mjs";
import * as THREE from "three";

test("recovery light stays on the physical receiver; dust lifts only on an armed approach", () => {
  const group = new THREE.Group();
  const terminal = new THREE.Vector3(2.75, 1.4, 0.85);
  const fx = createExtractionOptics(group, terminal, () => 0.35);
  const column = group.getObjectByName("recovery uplink");
  const dust = group.getObjectByName("pad regolith");
  fx.tick(0.02, 1, false, -1);
  assert.ok(!column.visible && !dust.visible);
  fx.tick(0.02, 2, true, 20);
  assert.ok(column.visible && !dust.visible);
  assert.equal(column.material.depthWrite, false);
  assert.equal(column.material.blending, THREE.AdditiveBlending);
  const bottom = new THREE.Vector3(0, -column.geometry.parameters.height / 2, 0);
  assert.ok(column.localToWorld(bottom).distanceTo(terminal) < 1e-6);
  const distant = column.material.uniforms.gain.value;
  fx.tick(0.02, 3, true, 0.5);
  assert.ok(column.material.uniforms.gain.value > distant);
  assert.ok(dust.visible && dust.material.uniforms.uPower.value > 0);
  assert.ok(dust.position.y >= 0.35 && dust.position.y < 0.45);
  // A single long frame can cross the entire approach; recovery still lights on that frame.
  fx.reset();
  fx.tick(0.03, 4, true, -0.12);
  assert.ok(dust.visible && dust.material.uniforms.uAge.value > 0.18);
  fx.reset();
  assert.ok(!column.visible && !dust.visible);
});

test("a calibrated cut produces one local, short-lived arc with reusable geometry", () => {
  const group = new THREE.Group();
  const fx = createExtractionOptics(group, null, () => 0);
  const arc = group.getObjectByName("resonance micro-arc");
  const origin = new THREE.Vector3(-8, 0.2, 17);
  assert.ok(arc.isLineSegments && !arc.visible);
  const original = arc.geometry;
  fx.resonate(origin);
  assert.ok(arc.visible && arc.position.distanceTo(new THREE.Vector3(-8, 0.65, 17)) < 1e-6);
  assert.equal(origin.y, 0.2);
  const peak = arc.material.opacity;
  fx.tick(0.1, 1, false, 8);
  assert.ok(arc.material.opacity < peak && arc.material.opacity > 0);
  fx.tick(0.2, 1.2, false, 8);
  assert.equal(arc.visible, false);
  fx.resonate(origin);
  assert.equal(arc.geometry, original);
  assert.equal(arc.material.opacity, peak);
  fx.reset();
  assert.equal(arc.visible, false);
});

test("calibrated fragments leave the laser focus and land after a lunar ballistic arc", () => {
  const origin = new THREE.Vector3(18, -0.4, 6);
  for (let i = 0; i < 18; i++) {
    const s = resonanceShard(origin, 0x9d8772, i);
    assert.equal(s.colorHex, 0x9d8772);
    assert.ok(Math.hypot(s.x - origin.x, s.z - origin.z) < 0.1);
    assert.ok(Math.hypot(s.vx, s.vz) > 0 && s.vy > 0);
    assert.ok(ballisticHeight(s.y, s.vy, s.vy / 1.62) > s.y);
    assert.ok(Math.abs(ballisticHeight(s.y, s.vy, s.duration) - origin.y) < 1e-6);
  }
});
