import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { generateRoomLayout } from "../src/room-layout.mjs";
import { hashSeed, createRng } from "../src/platform.mjs";
import {
  drawLivingFloor, drawLivingSolid, drawCoffeeUnderlay, drawCoffeeCover, drawDockPlate,
} from "../src/living-room.mjs";

function room(seed) {
  const layout = generateRoomLayout("living", createRng(hashSeed("living_" + seed)));
  const table = layout.hiddenZones.find(z => z.kind === "coffee_table");
  const spot = layout.nativeSpots.find(s => s.x === table.x + table.w / 2 && s.y === table.y + table.h / 2);
  return { layout, table, spot, player: { ...layout.startPos, r: 23 } };
}

// Record final canvas draw commands, not the internal coordinates of baked art.
function canvasProbe(log = []) {
  const gradient = () => ({ addColorStop() {} });
  return new Proxy({
    globalAlpha: 1, createLinearGradient: gradient, createRadialGradient: gradient,
    createPattern: () => ({}), measureText: () => ({ width: 32 }),
  }, {
    get: (object, name) => name in object ? object[name] : (...args) => log.push([name, ...args]),
  });
}

const surfaces = [];
before(() => {
  globalThis.Path2D = class {};
  globalThis.document = { createElement() {
    const canvas = { getContext: () => canvasProbe() };
    surfaces.push(canvas);
    return canvas;
  } };
});
after(() => { delete globalThis.Path2D; delete globalThis.document; });

test("living room cache stays bounded across daily seeds, including the missing sofa on #7", () => {
  const ctx = canvasProbe();
  let initial;
  for (const seed of [1, 3, 7, 2, 1]) {
    const { layout, table, spot, player } = room(seed);
    const original = structuredClone(layout);
    drawLivingFloor(ctx, layout, seed);
    for (const ob of layout.obstacles) drawLivingSolid(ctx, ob, seed);
    drawCoffeeUnderlay(ctx, table);
    drawCoffeeCover(ctx, table, player, spot, seed);
    drawDockPlate(ctx, { ...layout.dockPos, radius: 72, progress: seed / 10 }, seed);
    assert.deepEqual(layout, original);
    initial ??= surfaces.length;
    assert.ok(initial > 0 && initial <= 10);
    assert.equal(surfaces.length, initial, "no new bitmaps when a layout changes");
    assert.ok(surfaces.reduce((n, canvas) => n + canvas.width * canvas.height, 0) <= 2_500_000);
  }
});

test("coffee table has a visible cue ABOVE the opaque cover and removes it on search", () => {
  const { table, player, spot } = room(1);
  const calls = [];
  const ctx = canvasProbe(calls);
  drawCoffeeCover(ctx, table, player, spot, 0);
  const tableAt = calls.findIndex(([op]) => op === "drawImage");
  assert.ok(tableAt >= 0);
  assert.ok(calls.slice(tableAt + 1).some(([op]) => op === "fill"));
  calls.length = 0;
  drawCoffeeCover(ctx, table, player, { ...spot, searched: true }, 0);
  assert.ok(!calls.slice(calls.findIndex(([op]) => op === "drawImage") + 1).some(([op]) => op === "fill"));
});

test("coffee table shows actual 66-unit search range and doesn't claim a decaying search is active", () => {
  const { table, spot } = room(3);
  for (const [dx, active] of [[65.9, true], [66, false], [70, false]]) {
    const calls = [];
    drawCoffeeCover(canvasProbe(calls), table, { x: spot.x + dx, y: spot.y, r: 23 }, { ...spot, progress: 0.5 }, 0);
    assert.ok(calls.some(([op, x, y, radius]) => op === "arc" && radius === 66), "draw true search radius");
    assert.equal(calls.some(([op, text]) => op === "fillText" && text.includes("1.1s")), active);
  }
});

test("dock contact strip fills in sequence, including fractional charge", () => {
  const pad = { x:420, y:1820, radius:72 };
  const charges = [];
  for (const progress of [0, .125, .5, 1]) {
    const calls = [];
    drawDockPlate(canvasProbe(calls), { ...pad, progress }, 0);
    const contacts = calls.filter(([op, x, y, width, height]) =>
      op === "fillRect" && height > 2 && width <= 16);
    charges.push(contacts.map(([, , , width]) => width));
  }
  assert.deepEqual(charges[0], []);
  assert.deepEqual(charges[1], [16, 8]);
  assert.deepEqual(charges[2], Array(6).fill(16));
  assert.deepEqual(charges[3], Array(12).fill(16));
});

test("living blue seams distinguish nearby treasure from a search already in progress", async () => {
  const { drawLivingSeam } = await import("../src/living-room.mjs");
  const { layout, player } = room(1);
  const spot = layout.nativeSpots.find(s => s.tier === "blue");
  const calls = [];
  drawLivingSeam(canvasProbe(calls), player, spot, 0);
  assert.ok(!calls.some(([op]) => op === "fillText"), "no timer from spawn");
  drawLivingSeam(canvasProbe(calls), { ...player, x:spot.x, y:spot.y }, { ...spot, progress:.7 }, 0);
  assert.ok(calls.some(([op, s]) => op === "fillText" && s.includes("0.3s")));
});
