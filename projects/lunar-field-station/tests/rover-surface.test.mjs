import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createLunarRover } from "../src/world/lunar-rover.mjs";
import { createLunarDust } from "../src/rendering/lunar-dust.mjs";
import { createLunarTracks } from "../src/rendering/lunar-tracks.mjs";
import { LUNAR_GRAVITY } from "../src/simulation/lunar-rules.mjs";

// Use real Three geometry and transforms offline. Only the texture rasterizer
// is stubbed; a WebGL2 render is still required to check GLSL compilation.
function buildRig() {
  const pixels = (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) });
  const context = new Proxy({
    getImageData: (x, y, w, h) => pixels(w, h), createImageData: pixels,
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
  }, { get: (target, key) => target[key] ?? (() => {}) });
  const original = [globalThis.document, globalThis.ImageData];
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  globalThis.ImageData = class {};
  try { return createLunarRover(); }
  finally { [globalThis.document, globalThis.ImageData] = original; }
}

const shaderFor = material => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test("moving hardware shares one abrasion mask; boost and scan do not add floating annuli", () => {
  const { rover, setBoostVisual, setVisualEvolution } = buildRig();
  const masks = new Set();
  for (const name of ["rear-wheel-mudguard", "rolling-tread", "rolling-wheel", "suspension-trailing-link", "sampler-mast-hinge"]) {
    let count = 0;
    rover.getObjectByName(name).traverse(part => {
      if (!part.material) return;
      const shader = shaderFor(part.material);
      if (!shader.uniforms.roverDustMask) return;
      masks.add(shader.uniforms.roverDustMask.value);
      assert.match(shader.fragmentShader, /scratch/);
      assert.match(shader.fragmentShader, /lowerPanels/);
      count++;
    });
    assert.ok(count, name);
  }
  assert.equal(masks.size, 1);
  setBoostVisual(true, 0.1, 1, true);
  setVisualEvolution({ shield: 1, stuntGlow: 1, shockwave: true, dt: 0.1 });
  rover.traverse(o => assert.ok(!(o.geometry?.type === "RingGeometry" && o.material.transparent), o.name));
});

test("contact rebound and braking are bounded, visual-only, and reset with the original one-argument API", () => {
  const { rover, wheelHubs, updateSuspension } = buildRig();
  const staticLoads = Object.freeze(Array(6).fill(1));
  const shell = rover.getObjectByName("sprung-chassis");
  const originalPose = rover.quaternion.clone();
  const wheelHeights = wheelHubs.map(w => w.mount.position.y);
  for (let i = 0; i < 18; i++) updateSuspension(staticLoads, 1 / 60, 4, true, true);
  assert.ok(shell.rotation.x < -0.01 && shell.rotation.x > -0.04);
  const pitch = shell.rotation.x;
  updateSuspension(staticLoads, 0, 4, false, true);
  assert.equal(shell.rotation.x, pitch);
  updateSuspension(staticLoads);
  assert.equal(shell.rotation.x, 0);
  for (let i = 0; i < 8; i++) updateSuspension([3, 2, 1, 3, 2, 1], 1 / 60, 2, false, true);
  assert.ok(shell.position.y > 0 && shell.position.y < 0.04);
  for (let i = 0; i < 120; i++) updateSuspension(staticLoads, 1 / 60, 0, false, true);
  assert.ok(Math.abs(shell.position.y) < 1e-5 && Math.abs(shell.rotation.x) < 1e-5);
  assert.ok(rover.quaternion.equals(originalPose));
  assert.deepEqual(wheelHubs.map(w => w.mount.position.y), wheelHeights);
});

test("a low speed launch ejects ballistic fines; reverse keeps each fan outboard", () => {
  const scene = new THREE.Scene();
  const dust = createLunarDust(scene, () => 0);
  const input = { x: 0, y: 0, z: 0, vx: 0, vz: 0, side: 1 };
  assert.equal(dust.emit({ ...input, brake: 1 }, 0.05), 0);
  const grains = scene.getObjectByName("ballistic regolith grains").geometry.attributes.position;
  const eject = data => {
    dust.reset();
    for (let i = 0; i < 24; i++) dust.emit({ ...input, ...data }, 1 / 60);
    dust.update(0.01);
    return dust.counts();
  };
  assert.ok(eject({ vz: -0.17, spin: 0.04 }).grains > 0);
  const coast = eject({ vz: 2 }).grains;
  assert.ok(eject({ vz: 2, brake: 1 }).grains > coast);
  const turn = eject({ vz: 2, slip: 0.9 });
  assert.ok(turn.grains > coast && turn.chips > 0);
  let outboard = 0;
  for (let i = 0; i < turn.grains; i++) outboard += grains.getX(i);
  assert.ok(outboard > 0);
  const y0 = grains.getY(0);
  dust.update(0.04);
  const y1 = grains.getY(0);
  dust.update(0.04);
  assert.ok(Math.abs((grains.getY(0) - 2 * y1 + y0) / 0.04 ** 2 + LUNAR_GRAVITY) < 1e-4);
  dust.reset();
  assert.equal(dust.counts().grains + dust.counts().chips, 0);
});

test("dual sparse tracks stamp packed bands and modeled cleats, never bridge a teleport", () => {
  const material = new THREE.MeshStandardMaterial();
  const tracks = createLunarTracks(material);
  const shader = shaderFor(material);
  assert.match(shader.fragmentShader, /dFdx\(trackRelief\)/);
  for (const x of [-0.64, 0.64]) {
    for (const z of [0.2, 0.82, 10]) tracks.record(x, { x, z }, { heading: 0 });
  }
  tracks.flush();
  assert.equal(tracks.counts().allocatedTiles, 2);
  assert.ok(tracks.counts().stamps >= 12);
  const packed = shader.uniforms.lunarTrackPages.value.image.data;
  for (let i = 0; i < 3; i++) assert.ok(packed.some((value, k) => k % 3 === i && value > 0));
  tracks.reset();
  assert.equal(shader.uniforms.lunarTrackActive.value, false);
});
