import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { installRegolithOptics, LUNAR_LENS } from "../src/rendering/lunar-cinematic.mjs";

test("regolith adds frost as a single material without touching geometry or alpha", () => {
  const m = new THREE.MeshStandardMaterial();
  const controls = installRegolithOptics(m);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  m.onBeforeCompile(shader, null);
  assert.match(shader.fragmentShader, /lunarFrost/);
  assert.match(shader.fragmentShader, /lunarRegolithDiffuse/);
  assert.match(shader.fragmentShader, /dFdx\(lunarFrostRelief\)/);
  assert.doesNotMatch(shader.fragmentShader, /discard\s*;/);
  assert.equal(m.transparent, false);
  controls.setBiome("cryo");
  assert.equal(shader.uniforms.lunarCryo.value, 1);
  controls.setBiome("basalt");
  assert.equal(shader.uniforms.lunarCryo.value, 0);
  for (const [tier, level] of [["low", 0], ["balanced", 1], ["high", 2]]) {
    controls.setTier(tier);
    assert.equal(shader.uniforms.lunarOpticsTier.value, level);
  }
});

test("cinematic lens bounds keep key, fill and shadow tuning independent of physics", () => {
  assert.ok(LUNAR_LENS.key > LUNAR_LENS.earthshine * 8);
  assert.ok(LUNAR_LENS.earthshine > 0.1);
  assert.ok(LUNAR_LENS.exposure >= 0.8 && LUNAR_LENS.exposure <= 1.15);
  assert.ok(LUNAR_LENS.solarRadius <= 0.009);
});


test("published single HTML stays under 2.3 MB with no fetched entry assets", () => {
  const bytes = readFileSync(new URL("../index.html", import.meta.url));
  assert.ok(bytes.length < 2_300_000);
  const html = bytes.toString("utf8").replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>");
  const assets = [...html.matchAll(/<(?:script|link|img|audio|video|source|iframe)\b[^>]*?\b(?:src|href|poster)\s*=\s*["']([^"']*)/gi)]
    .map(m => m[1]).filter(url => url && !url.startsWith("data:") && !url.startsWith("#"));
  assert.deepEqual(assets, []);
});
