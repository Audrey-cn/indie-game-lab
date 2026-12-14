import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const shell = () => read("src/core/lunar-shell.html");

test("the title uses open mission rows and a telemetry rail while keeping stable controls", () => {
  const html = shell();
  assert.match(html, /class="title-telemetry"/);
  assert.match(html, /id="title-sun-elevation"/);
  for (const [name, number] of [["campaign", "01"], ["extraction", "02"], ["race", "03"]]) {
    assert.match(html, new RegExp('id="start-' + name + '"[^>]*data-mode-code="' + number + '"[^>]*aria-describedby="mission-'));
  }
  const css = read("src/ui/lunar-visor.css");
  assert.match(css, /\.briefing\s*\{[^}]*background:\s*(?:none|transparent)/);
  assert.match(css, /outline-offset/);
  assert.doesNotMatch(css, /@import|url\(https?:/);
});

test("settings, manual, circuit selector, and podium use the same glass component", () => {
  for (const id of ["settings", "manual"]) assert.match(shell(), new RegExp('<dialog id="' + id + '" class="visor-dialog"'));
  const race = read("src/simulation/lunar-race.mjs");
  assert.equal(race.match(/class="race-podium-card visor-dialog"/g)?.length, 2);
  assert.match(race, /race-nitro-track" role="meter"/);
  const css = read("src/ui/lunar-visor.css");
  assert.match(css, /--visor-glass-fallback:/);
  assert.match(css, /@supports \(backdrop-filter: blur\(1px\)\)/);
  assert.match(css, /\.visor-dialog[^{}]*\{[^}]*max-block-size/);
});

test("title scrim is clipped to its viewport and race touch controls never restore the obsolete slab", () => {
  const css = read("src/ui/lunar-visor.css");
  const race = read("src/ui/lunar-race-terminal.mjs");
  assert.match(css, /#overlay\s*\{[^}]*overflow:\s*clip/);
  assert.match(css, /dialog\.visor-dialog\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0/);
  assert.match(race, /body\[data-mission="race"\] \.controls\s*\{[^}]*background:\s*none/);
  const terminal = read("src/ui/lunar-terminal.css");
  assert.doesNotMatch(terminal, /:where\(body\) :is\([^)]*\.controls/);
  assert.match(race, /\.race-nitro-track\s*\{[^}]*height:\s*4px/);
});
