import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stellarBandNormal, STAR_DENSITY, spaceShader, terraceRelief } from "../src/rendering/lunar-deepspace.mjs";
const source = name => readFileSync(new URL("../src/" + name, import.meta.url), "utf8");

test("deep-space layers grow by tier with no extra sky render pass", () => {
  assert.ok(STAR_DENSITY.low < STAR_DENSITY.balanced && STAR_DENSITY.balanced < STAR_DENSITY.high);
  assert.ok(Math.abs(Math.hypot(...stellarBandNormal) - 1) < 1e-6);
  assert.match(spaceShader, /exp2\(-1\.32877 \* magnitude\)/);
  assert.match(spaceShader, /stellarTemperature/);
  assert.match(spaceShader, /darkLane/);
  const sky = source("rendering/three-visuals.mjs");
  assert.equal(sky.match(/createSky\(sun\)/g)?.length, 1);
  assert.match(sky, /spaceRadiance\(ray, skyExposure, awayFromSun\)/);
});

test("crater slumps have discrete bounded shelves and leave tops and floors unchanged", () => {
  assert.equal(terraceRelief(0.2, 0, 0.4), 0);
  assert.equal(terraceRelief(1.1, 0, 0.4), 0);
  const samples = Array.from({length:80}, (_, i) => terraceRelief(0.39+i*0.0065, 0.27, 0.15));
  assert.ok(samples.some(value => Math.abs(value) > 0.006));
  assert.ok(samples.every(value => Math.abs(value) <= 0.036 && Number.isFinite(value)));
  assert.notEqual(terraceRelief(0.71, 0, 0.15), terraceRelief(0.71, 1.3, 0.15));
  const backdrop = source("rendering/three-visuals.mjs");
  assert.match(backdrop, /nearMask \* outerMask \* THREE\.MathUtils\.lerp\(native, grade, graded\)/);
  assert.match(backdrop, /terraceRelief\(distance/);
});

test("distant relief derivatives and grazing light share the existing terrain material", () => {
  const optics = source("rendering/lunar-cinematic.mjs");
  assert.match(optics, /dFdx\(lunarFrostRelief\)/);
  assert.match(optics, /lunarDunePhase/);
  assert.match(optics, /duneAA/);
  assert.match(optics, /lunarGrazingRim/);
  assert.match(source("core/lunar-game.mjs"), /backdrop\.userData\.setTier\(tier\)/);
});
