import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { addEmbeddedRocks, regolithHeight } from "../src/world/lunar-surface.mjs";
import { sampleRenderedGround, clearForClasts } from "../src/world/lunar-clasts.mjs";

const rockField = addEmbeddedRocks(new THREE.Scene(), regolithHeight, { arenaRadius: 37.4, playableLimit: 32 });
const { tallRockFixtures, lowRockSupports, clasts } = rockField.userData;
const matrix = new THREE.Matrix4();

test("breccia, rim talus and local grit stay batched and never mutate physical anchors", () => {
  assert.equal(tallRockFixtures.length, 29);
  assert.equal(lowRockSupports.length, 176);
  const support = JSON.stringify([tallRockFixtures, lowRockSupports]);
  const { grit, talus, contact } = clasts;
  const hero = rockField.children.filter(c => c.name.startsWith("basalt spalls"));
  assert.equal(hero.length, 2);
  assert.ok([...hero, talus, grit].every(c => c.isInstancedMesh));
  assert.equal(rockField.children.length, 10); // baseline eight + local grit + one shared contact pass
  assert.ok(contact.material.transparent && !contact.material.depthWrite);
  assert.equal(rockField.children.filter(c => c.material.transparent).length, 1);
  const counts = ["low", "balanced", "high"].map(t => {
    clasts.setTier(t);
    clasts.update(4.8, -3.6);
    return [talus.count, grit.count, contact.geometry.drawRange.count];
  });
  for (let i = 0; i < 3; i++) assert.ok(counts[0][i] > 0 && counts[0][i] < counts[1][i] && counts[1][i] < counts[2][i]);
  assert.equal(JSON.stringify([tallRockFixtures, lowRockSupports]), support);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  hero[0].material.onBeforeCompile(shader, null);
  assert.match(shader.vertexShader, /instanceMatrix/);
  assert.match(shader.fragmentShader, /dustCap/);
});

test("talus gathers at crater rims / block toes and grit stays world-locked with clear service lanes", () => {
  for (const [x, z] of [[0,0], [0,-6], [-9.17,-7.5], [2.75,-8.35], [13.2,-14], [6.2,7.7], [-20.7,11.4]]) assert.equal(clearForClasts(x,z), false);
  const { grit, talus } = clasts;
  clasts.setTier("high");
  clasts.update(0, 0);
  assert.ok(grit.count > 700);
  let companions = 0;
  for (const bank of [grit, talus]) for (let i = 0; i < bank.count; i++) {
    bank.getMatrixAt(i, matrix);
    const [x, y, z] = matrix.elements.slice(12, 15);
    assert.ok(clearForClasts(x, z));
    assert.ok(y <= regolithHeight(x,z) + 0.0001);
    if (bank === grit) assert.ok(Math.abs(x) <= 10 && Math.abs(z) <= 10);
    if (bank === talus && tallRockFixtures.some(b => Math.hypot(b.x - x, b.z - z) < b.radius + 1.1)) companions++;
  }
  assert.ok(companions > 80);
  const base = grit.instanceMatrix.array.slice(0, grit.count * 16);
  const version = grit.instanceMatrix.version;
  clasts.update(0.25, 0);
  assert.equal(grit.instanceMatrix.version, version);
  clasts.update(-18, 4);
  assert.notDeepEqual(grit.instanceMatrix.array.slice(0, base.length), base);
  clasts.update(0, 0);
  assert.deepEqual(grit.instanceMatrix.array.slice(0, grit.count * 16), base);
});

test("dust contacts follow the rendered triangles, not the higher-frequency analytic height", () => {
  const plane = new THREE.PlaneGeometry(20, 20, 12, 12).rotateX(-Math.PI/2);
  const a = plane.attributes.position;
  for (let i = 0; i < a.count; ++i) {
    const u = a.getX(i) * 0.1, v = a.getZ(i) * 0.1;
    a.setXYZ(i, 10*u*Math.sqrt(1-v*v/2), Math.sin(7*u)*Math.cos(v*12), 10*v*Math.sqrt(1-u*u/2));
  }
  const at = sampleRenderedGround(plane, () => -100);
  const idx = plane.index.array;
  for (let i=0; i<idx.length; i+=3) {
    const center = axis => (a[axis](idx[i]) + a[axis](idx[i+1]) + a[axis](idx[i+2])) / 3;
    assert.ok(Math.abs(at(center("getX"), center("getZ")) - center("getY")) < 0.00001);
  }
  assert.equal(at(30, 30), -100);
});

test("changing density and crossing a tile in the same frame restores the entire talus contact range", () => {
  const { contact, talus, grit } = clasts;
  clasts.setTier("high");
  clasts.update(0,0);
  const geometry = contact.geometry;
  const position = geometry.getAttribute("position");
  const length = 3*(geometry.index.getX(geometry.drawRange.count-1)+1);
  const expected = position.array.slice(0,length);
  const start = length-12*(talus.count+grit.count);
  clasts.setTier("low");
  position.clearUpdateRanges(); // simulate an upload after the low frame
  clasts.setTier("high");
  clasts.update(-8,5); // no render in between
  assert.ok(position.updateRanges.some(r => r.start === start && r.count >= 12*talus.count));
  clasts.update(0,0);
  assert.deepEqual(position.array.slice(0,length),expected);
  position.clearUpdateRanges();
  clasts.update(8,0);
  assert.ok(position.updateRanges.every(r => r.start === start+12*talus.count));
});
