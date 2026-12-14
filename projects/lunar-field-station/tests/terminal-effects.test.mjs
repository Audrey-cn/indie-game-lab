import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createCaptionMux } from "../src/ui/lunar-terminal.mjs";
import { surveyTicks, ballisticHeight } from "../src/rendering/lunar-field-optics.mjs";

test("cinematic wins the bottom lane, and a queued radio message resumes without overlap", () => {
  const body = { dataset: {} }, radio = { dataset: {} }, cine = { dataset: {} };
  const render = createCaptionMux(body, radio, cine);
  render(true,false);
  assert.equal(radio.hidden,false);
  assert.equal(cine.hidden,true);
  render(true,true);
  assert.equal(radio.hidden,true);
  assert.equal(radio.dataset.show,"false");
  assert.equal(cine.hidden,false);
  assert.equal(body.dataset.campRadio,"false");
  render(true,false);
  assert.equal(radio.hidden,false);
  assert.equal(cine.hidden,true);
  render(false,false);
  assert.equal(radio.hidden,true);
  assert.equal(cine.hidden,true);
});

test("navigation geometry is unfilled titanium survey marks with gaps", () => {
  const marks = surveyTicks(0.9,{count:16});
  assert.ok(marks.isLineSegments);
  assert.equal(marks.material.blending,1);
  assert.equal(marks.geometry.attributes.position.count,32);
  for(const x of marks.geometry.attributes.position.array) assert.ok(Number.isFinite(x));
  assert.equal(ballisticHeight(0, 1.0, 1), 0.19);
});

test("terminal retains stable mode selectors and neutral shared styling", () => {
  const html=readFileSync(new URL("../src/core/lunar-shell.html",import.meta.url),"utf8");
  const css=readFileSync(new URL("../src/ui/lunar-terminal.css",import.meta.url),"utf8");
  for(const [id,n] of [["start-campaign","01"],["start-extraction","02"],["start-race","03"]]) {
    assert.match(html,new RegExp('id="'+id+'"[^>]*data-mode-code="'+n+'"'));
  }
  assert.match(css,/data-camp-cine="true"[^{}]*#camp-radio-card[^{}]*\{[^}]*visibility:\s*hidden/);
});

test("the actual telescope and seismometer no longer build a world-space selection ring or diamond", () => {
  const telescope=readFileSync(new URL("../src/ui/lunar-earth-observatory.mjs",import.meta.url),"utf8").split("const channels")[0];
  const scan=readFileSync(new URL("../src/world/lunar-survey.mjs",import.meta.url),"utf8");
  assert.doesNotMatch(telescope, /RingGeometry|OctahedronGeometry/);
  assert.doesNotMatch(scan, /RingGeometry|OctahedronGeometry/);
  assert.match(telescope, /marks\s*=\s*surveyTicks/);
  assert.match(telescope, /rayMat\s*=\s*softBeam/);
  assert.match(scan, /fanMat\s*=\s*softBeam/);
});

test("landing and extraction use particle fans without a filled shockwave disc", () => {
  for(const name of ["lunar-campaign-plus","lunar-extraction"]) {
    const src=readFileSync(new URL(`../src/simulation/${name}.mjs`,import.meta.url),"utf8");
    assert.match(src, /groundDustFan\(\{/);
    assert.doesNotMatch(src, /new THREE\.(?:RingGeometry|TorusGeometry)/);
  }
});
