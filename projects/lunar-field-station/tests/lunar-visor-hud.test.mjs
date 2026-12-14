import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { compassFrame, signedBearing } from "../src/ui/lunar-visor-hud.mjs";

const state = {x:0,z:0,yaw:0,mask:0};
const ore = [{x:0,z:-6},{x:3,z:0}];
const read = path => readFileSync(new URL("../src/"+path,import.meta.url),"utf8");

test("visor heading agrees with rover -Z north, clockwise east and rolls smoothly past north", () => {
  for (const [i,cardinal] of ["N","E","S","W"].entries()) {
    const frame = compassFrame({...state,yaw:-i*Math.PI/2},ore,[]);
    assert.equal(frame.heading,i*90);
    assert.equal(frame.ticks.find(t => t.offset === 0).label,cardinal);
  }
  assert.equal(signedBearing(359,1),-2);
  assert.equal(signedBearing(1,359),2);
  const a = compassFrame({...state,yaw:0.001},ore,[]);
  const b = compassFrame({...state,yaw:-0.001},ore,[]);
  assert.ok(Math.abs(a.ticks.find(t=>t.label==="N").offset-b.ticks.find(t=>t.label==="N").offset) < .12);
});

test("compass follows real sample collection, base, and only sonar-revealed, unclaimed relics", () => {
  const relics = [{x:-2,z:0,revealed:true},{x:0,z:-3,revealed:false},{x:5,z:1,revealed:true,collected:true}];
  const {markers} = compassFrame({...state,mask:1},ore,relics);
  assert.deepEqual(markers.filter(m=>m.kind==="sample").map(m=>m.offset),[90]);
  assert.deepEqual(markers.filter(m=>m.kind==="relic").map(m=>m.offset),[-90]);
  assert.equal(markers.find(m=>m.kind==="base").distance,0);
  const east = compassFrame({...state,x:-4,yaw:-Math.PI/2,mask:3},ore,[]);
  assert.equal(east.markers.length,1);
  assert.equal(east.markers[0].offset,0);
  assert.equal(east.markers[0].distance,4);
});

test("the campaign strip has no slab, gives radio and landing exclusive priority, and retains controls", () => {
  const html=read("core/lunar-shell.html"), css=read("ui/lunar-visor-hud.css");
  for (const id of ["visor-compass","timer","speed","score","energy-meter","pause","radar","radar-toggle"]) {
    assert.equal(html.split('id="'+id+'"').length-1,1,id);
  }
  assert.match(css,/\.telemetry\s*\{[^}]*background:\s*none/);
  assert.match(css,/data-camp-radio="true"[^{}]*\.visor-speed[^{}]*#camp-shield-box[^{}]*\{[^}]*visibility:\s*hidden/);
  assert.match(css,/data-camp-cine="true"[^{}]*\.navigation[^{}]*\{[^}]*visibility:\s*hidden/);
  assert.match(css,/\.hud-status\s*\{[^}]*margin-left:\s*auto/);
  assert.match(css,/\.camp-sonar-bar button\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(css,/--visor-mono/);
  assert.doesNotMatch(css,/@import|url\(https?:/);
});

test("the round campaign radar fits corner spawns and restores its logical transform on exit", async () => {
  // The renderer imports Earth and survey assets normally loaded by our HTML packer.
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../src/ui/lunar-radar.mjs", import.meta.url))],
    bundle: true, format: "esm", write: false,
    loader: { ".webp": "dataurl", ".jpg": "dataurl", ".html": "text", ".css": "text" },
  });
  const {createRadarRenderer} = await import("data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
  const transforms = [];
  let x, z;
  const ctx = {
    setTransform: ratio => transforms.push(ratio),
    translate(a, b) { x = a; z = b; },
    clearRect(){}, strokeRect(){}, beginPath(){}, closePath(){}, fillText(){}, fill(){}, stroke(){},
    moveTo(){}, lineTo(){}, rotate(){}, arc(){}, save(){}, restore(){},
  };
  const canvas = { width:130, height:130, getContext:()=>ctx };
  const radar = createRadarRenderer(canvas);
  const frame = mission => radar.draw({
    state: {...state, mission, x:32, z:-32}, crystals:ore, hazard:{x:0,z:0}, motionTime:0,
  });
  frame("campaign");
  frame("campaign");
  assert.ok(Math.hypot(x-65,z-65) + 6.5 < 65);
  assert.equal(canvas.width,260);
  frame("survey");
  assert.equal(canvas.width,130);
  assert.deepEqual([x,z],[118,12]);
  frame("campaign");
  assert.deepEqual(transforms,[2,1,2]);
});
