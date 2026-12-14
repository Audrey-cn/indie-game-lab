import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { MAPS, SKINS } from "../src/config.mjs";
import { createRng, hashSeed } from "../src/platform.mjs";
import { generateRoomLayout, clampToRoom } from "../src/room-layout.mjs";

// Flood-fill on a 20px grid with the largest normal body. Check edge
// midpoints too, so a route cannot jump over a blocked cell.
function canReachDock(layout) {
  const radius = Math.max(...SKINS.map((s) => Math.round(23 * s.scale)));
  function clear(x, y) {
    const point = { x, y };
    clampToRoom(layout, point, radius);
    return point.x === x && point.y === y;
  }
  const { startPos, dockPos } = layout;
  if (!clear(dockPos.x, dockPos.y) || !clear(startPos.x, startPos.y)) return false;
  const queue = [startPos];
  const seen = new Set([startPos.x + startPos.y * layout.width]);
  for (const { x, y } of queue) {
    if (Math.hypot(x - dockPos.x, y - dockPos.y) <= 72) return true;
    for (const [dx, dy] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
      const key = (x + dx) + (y + dy) * layout.width;
      if (seen.has(key) || !clear(x + dx, y + dy) || !clear(x + dx / 2, y + dy / 2)) continue;
      seen.add(key);
      queue.push({ x: x + dx, y: y + dy });
    }
  }
  return false;
}

for (const { id } of MAPS) {
  for (const variant of [0, 1, 2]) {
    test(`${id} floor ${variant + 1}: spawn to dock`, () => {
      for (const seed of [1, 2, 3]) {
        const rng = createRng(hashSeed(`${id}_${seed}`));
        rng(); // override the variant only, keep seeded furniture jitter
        let first = true;
        const layout = generateRoomLayout(id, () => {
          if (!first) return rng();
          first = false;
          return (variant + 0.5) / 3;
        });
        assert.ok(canReachDock(layout), `unreachable: seed ${seed}`);
      }
    });
  }
}

// Bundle the real entry point with test-only accessors; no production hooks,
// external assets, wall-clock timers or browser needed.
const src = new URL("../src/", import.meta.url);
const { outputFiles } = await build({
  stdin: {
    contents: (await readFile(new URL("main.mjs", src), "utf8")) +
      "\nglobalThis.game = { get run() { return state; }, save, finishRun };",
    resolveDir: fileURLToPath(src),
  },
  loader: { ".webp": "empty" },
  bundle: true, write: false, format: "iife",
});

function start(initial = {}, failWrite = false) {
  const elements = new Map();
  const handlers = {};
  const noop = () => {};
  const context = {
    save: noop, restore: noop, setTransform: noop, arc: noop, beginPath: noop,
    fillRect: noop, fill: noop, createRadialGradient: () => ({ addColorStop: noop }),
  };
  function element() {
    const classes = new Set();
    return {
      children: [], style: {}, hidden: true, classList: {
        add: (v) => classes.add(v), remove: (v) => classes.delete(v),
        contains: (v) => classes.has(v), toggle: noop,
      },
      set innerHTML(value) { this.children = []; },
      appendChild(child) { this.children.push(child); },
      getBoundingClientRect: () => ({ left: 5, top: 10, width: 240, height: 240 }),
      getContext: () => context,
      addEventListener: (name, fn) => { handlers[name] = fn; },
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  let disk = JSON.stringify(initial);
  const sandbox = {
    structuredClone, URLSearchParams, Image: class {},
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop, requestAnimationFrame: noop,
    window: { location: { search: "?seed=1" }, addEventListener: element().addEventListener },
    document: { getElementById: get, createElement: element, querySelector: get, querySelectorAll: () => [] },
    localStorage: {
      getItem: () => disk, setItem(key, value) {
        if (failWrite) throw new Error("quota");
        disk = value;
      },
    },
  };
  runInNewContext(outputFiles[0].text, sandbox);
  get("btn-play").onclick();
  const { game } = sandbox;
  Object.assign(game.run, {
    kills: 4, coresEarned: 1, bagLoot: [{ lootId: "catcan", value: 100 }],
    cleanTracker: { percent: 80 }, looseCoins: 20,
  });
  return { game, get, handlers, saved: () => JSON.parse(disk) };
}

test("defeat is preview only; revive, extract and repeat callback credit once", () => {
  const { game, get, saved } = start({ extractStreak: 1 });
  const before = saved();
  game.finishRun(false);
  assert.deepEqual(saved(), before);
  assert.equal(get("res-chests").children.length, 0);
  assert.equal(get("btn-res-share-poster").hidden, true);
  get("btn-res-ad").onclick();
  const revive = get("ad-sim-done").onclick;
  revive();
  assert.equal(game.run.phase, "playing");
  assert.deepEqual(saved(), before);
  game.finishRun(true);
  game.finishRun(true);
  revive(); // duplicate, now stale
  assert.equal(game.run.phase, "ended");
  const s = saved();
  assert.equal(s.runsPlayed, 1);
  assert.equal(s.totalKills, 4);
  assert.equal(s.goldCores, 1);
  assert.equal(s.coins, 150);
  assert.equal(s.totalExtracted, 150);
  assert.equal(s.extractStreak, 2);
  assert.equal(s.museum.catcan, 1);
  assert.equal(get("res-chests").children.length, 2);
  get("btn-res-ad").onclick();
  const double = get("ad-sim-done").onclick;
  double();
  double();
  assert.equal(saved().coins, 300);
});

test("declining revive commits insured items once; old callbacks cannot affect a new daily run", () => {
  const { game, get, saved } = start({ extractStreak: 2 });
  game.finishRun(false);
  get("btn-res-ad").onclick();
  const revive = get("ad-sim-done").onclick;
  get("btn-res-lobby").onclick();
  assert.equal(saved().runsPlayed, 1);
  assert.equal(saved().coins, 100);
  assert.equal(saved().extractStreak, 0);
  assert.equal(saved().museum.catcan, 1);
  assert.equal(get("res-chests").children.length, 2);
  const chest = get("res-chests").children[1];
  chest.onclick();
  chest.onclick();
  assert.equal(saved().goldCores, 2);
  get("btn-res-lobby").onclick();
  assert.equal(get("lobby-shell").hidden, false);
  get("btn-play").onclick();
  game.finishRun(false);
  revive();
  assert.notEqual(game.run.phase, "playing");
  get("btn-res-lobby").onclick();
  assert.equal(saved().runsPlayed, 2);
});

test("restarting directly settles the pending loss before replacing the run", () => {
  const { game, get, saved } = start();
  game.finishRun(false);
  get("btn-play").onclick();
  assert.equal(game.run.phase, "playing");
  assert.equal(saved().runsPlayed, 1);
  assert.equal(saved().coins, 100);
  assert.equal(saved().totalKills, 4);
});

test("second defeat after revival banks only one loss", () => {
  const { game, get, saved } = start();
  game.finishRun(false);
  get("btn-res-ad").onclick();
  get("ad-sim-done").onclick();
  game.finishRun(false);
  assert.equal(saved().coins, 100);
  assert.equal(saved().totalExtracted, 100);
  assert.equal(saved().totalKills, 4);
  assert.equal(saved().goldCores, 1);
  assert.equal(saved().runsPlayed, 1);
  assert.equal(get("btn-res-ad").hidden, true);
});

test("bad fields fall back without dropping valid progress", () => {
  const { game: { save } } = start({
    accOwned: {}, skinsOwned: ["cat", 42, "cat"], equippedAcc: 4, equippedSkin: "cat",
    coins: 750, bestStars: 2, runsPlayed: -1, goldCores: "1", safeBoxSlots: 99,
    talentActive: { thunder: { 1: "th_dmg", 2: 42 }, greed: "bad" },
    talentLevels: { th_dmg: 3, th_haste: "bad" }, museum: { catcan: 2, ring: "bad" },
  });
  assert.ok(save.accOwned.includes("ahoge"));
  assert.equal(save.equippedAcc, "ahoge");
  assert.deepEqual(Array.from(save.skinsOwned), ["classic", "cat"]);
  assert.equal(save.equippedSkin, "cat");
  assert.equal(save.coins, 750);
  assert.equal(save.bestStars, 2);
  assert.equal(save.runsPlayed, 0);
  assert.equal(save.goldCores, 0);
  assert.equal(save.safeBoxSlots, 1);
  assert.equal(save.talentActive.thunder[1], "th_dmg");
  assert.equal(save.talentActive.thunder[2], null);
  assert.equal(save.talentActive.greed[1], null);
  assert.equal(save.talentLevels.th_dmg, 3);
  assert.equal(save.talentLevels.th_haste, undefined);
  assert.equal(save.museum.catcan, 2);
  assert.equal(save.museum.ring, undefined);
  assert.equal(start({ coins: 888, skinsOwned: {} }).game.save.coins, 888);
});

test("valid fractional insured value survives storage alongside integer counters", () => {
  const { game } = start({ coins: 5000.5, totalExtracted: 5000.5, runsPlayed: 1.5 });
  assert.equal(game.save.coins, 5000.5);
  assert.equal(game.save.totalExtracted, 5000.5);
  assert.equal(game.save.runsPlayed, 0);
});

test("blocked writes leave play available with a visible warning", () => {
  const { game, get } = start({}, true);
  game.finishRun(true);
  assert.equal(game.save.runsPlayed, 1);
  assert.equal(get("save-warning").hidden, false);
  assert.match(get("receipt-state").textContent, /存档写入失败/);
});

test("short viewport scales to logical canvas; second pointer cannot steal control", () => {
  const { game, handlers } = start();
  const joy = game.run.joy;
  handlers.pointerdown({ pointerId: 3, clientX: 125, clientY: 130 });
  assert.equal(joy.ox, 160);
  assert.equal(joy.oy, 240);
  handlers.pointerdown({ pointerId: 4, clientX: 5, clientY: 10 });
  handlers.pointerup({ pointerId: 4 });
  assert.equal(joy.id, 3);
  assert.ok(joy.active);
  handlers.pointermove({ pointerId: 3, clientX: 125, clientY: 150 });
  assert.equal(joy.cy, 280);
  handlers.pointercancel({ pointerId: 3 });
  assert.ok(!joy.active);
});
