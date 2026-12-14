import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const source = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("extraction renders single-lane telemetry and reuses visor glass for its four decision surfaces", () => {
  const js = source("src/simulation/lunar-extraction.mjs");
  assert.doesNotMatch(js, /spawnFloatingNumber|injectExtractionStyles|runSimulatedRV|REWARDED VIDEO|No-Ads \$3\.99/);
  assert.match(js, /class="ext-draft-shell visor-dialog"/);
  assert.equal(js.match(/class="ext-card visor-dialog"/g)?.length, 3);
  const css = source("src/ui/lunar-extraction-visor.css");
  assert.match(css, /body\[data-mission="extraction"\] #hud \.telemetry\s*\{[^}]*background:\s*none/);
  assert.match(css, /\.ext-combo-bar[^{}]*\{[^}]*repeating-linear-gradient/);
  assert.match(css, /\.ext-res-bar[^{}]*\{[^}]*repeating-linear-gradient/);
  assert.match(css, /\.ext-showroom-tag/);
  assert.match(css, /\.ext-spec-chart/);
  assert.doesNotMatch(css, /@import|url\(https?:/);
});

test("race slope and propulsion callouts preserve readable one-line labels", () => {
  const css = source("src/ui/lunar-race-terminal.mjs");
  assert.match(css, /\.race-slope-tag\s*\{\s*white-space:nowrap/);
  assert.match(css, /\.race-controls-hint span:last-child\s*\{\s*white-space:nowrap/);
});
