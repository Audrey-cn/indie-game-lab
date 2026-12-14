import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = name => readFileSync(new URL("../src/" + name, import.meta.url), "utf8");
test("the storybook stage keeps original action IDs and separates safety from haul value", () => {
  const shell = src("shell.html");
  assert.match(shell, /id="book-stage"/);
  assert.match(shell, /id="btn-play"[^>]*>开始这晚的清扫/);
  assert.match(shell, /id="hud-safe-value"/);
  assert.match(shell, /id="hud-dock"/);
  assert.match(shell, /id="receipt-state"/);
  for (const key of ["btn-clone","btn-giant","btn-overdrive","btn-pause","btn-mute","game-canvas","hud-hp","hud-val"]) {
    assert.equal(shell.split(`id="${key}"`).length,2,key);
  }
  const code = src("main.mjs");
  assert.match(code,/receiptState\.textContent = preview \?/);
  assert.match(code,/hud\.safeValue[^;]*getSafeBoxValueAndItems\(\)/);
});

test("the rolling spring and intake curve preserve world positions and turn off in reduced motion", async () => {
  const { createBookMotion, intakePoint } = await import("../src/book-motion.mjs");
  const read = createBookMotion();
  const player = Object.freeze({ x:40,y:20,vx:0,vy:0,facing:0,r:23 });
  const rest = read(player,1/60,false);
  const moving = Object.freeze({...player,vx:245,facing:1.1});
  const travel = read(moving,1/60,false);
  const reduced = read(moving,1/60,true);
  assert.equal(rest.stretch,1);
  assert.ok(travel.stretch>1 && travel.stretch<=1.09);
  assert.ok(Math.abs(travel.sway)<=.24);
  assert.equal(reduced.stretch,1);
  assert.equal(reduced.sway,0);
  assert.deepEqual(player, {x:40,y:20,vx:0,vy:0,facing:0,r:23});
  const mote = Object.freeze({x:114,y:44});
  const a=intakePoint(mote,moving,0), b=intakePoint(mote,moving,.5), c=intakePoint(mote,moving,1);
  assert.deepEqual(a,{x:114,y:44});
  assert.ok(Math.abs((a.x-c.x)*(b.y-c.y)-(a.y-c.y)*(b.x-c.x))>1);
  assert.ok(Math.hypot(c.x-moving.x,c.y-moving.y)<moving.r);
  assert.deepEqual(mote,{x:114,y:44});
});

test("motion is seeded only by visual time and cannot steal the gameplay RNG", async () => {
  const { bookShake, pawContactTime } = await import("../src/book-motion.mjs");
  assert.deepEqual(bookShake(.8,.5,true),{x:0,y:0});
  assert.deepEqual(bookShake(.8,.5,false),bookShake(.8,.5,false));
  assert.ok(Math.hypot(...Object.values(bookShake(.8,.55,false)))<5);
  assert.equal(pawContactTime(.07,false),pawContactTime(.10,false));
});
