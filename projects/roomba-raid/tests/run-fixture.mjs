import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

// Bundle the real entry point with test-only accessors; no production hooks,
// external assets, wall-clock timers or browser needed.
const src = new URL("../src/", import.meta.url);
const { outputFiles } = await build({
  stdin: {
    contents: (await readFile(new URL("main.mjs", src), "utf8")) +
      "\nglobalThis.game = { get run() { return state; }, save, sfx, spawnParticles, renderGame, finishRun, update, updateWeapons, spawnEnemy, damageEnemy, triggerClone, triggerGiant, triggerHordeSwarm, checkCleanlinessMilestones };",
    resolveDir: fileURLToPath(src),
  },
  loader: { ".webp": "empty" },
  bundle: true, write: false, format: "iife",
});

export function enterGame(initial = {}, failWrite = false, seed = 1, host = {}) {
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
      children: [], dataset: {}, style: {}, hidden: true, classList: {
        add: (v) => classes.add(v), remove: (v) => classes.delete(v),
        contains: (v) => classes.has(v), toggle: (k, enabled) => enabled ? classes.add(k) : classes.delete(k),
      },
      set innerHTML(value) { this.children = []; this.markup = value; },
      appendChild(child) { this.children.push(child); },
      getBoundingClientRect: () => ({ left: 5, top: 10, width: 240, height: 240 }),
      getContext: () => host.canvas?.() || context,
      toDataURL: () => "data:image/png;base64,fixture", select: noop, remove: () => host.removed?.(),
      addEventListener: (name, fn) => { handlers[name] = fn; },
    };
  }
  function get(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  let disk = JSON.stringify(initial);
  const sandbox = {
    structuredClone, URL, URLSearchParams, navigator: { clipboard: host.clipboard }, Image: class {},
    Math: Object.assign(Object.create(Math), {random:()=>.88}),
    Path2D: class {}, performance: {now: () => 1000},
    setTimeout: host.setTimeout || noop, clearTimeout: host.clearTimeout || noop, setInterval: noop, clearInterval: noop, requestAnimationFrame: noop,
    window: { AudioContext: host.AudioContext, location: { href:"file:///personal/path/index.html#private", search: host.search || "?seed=" + seed }, addEventListener: element().addEventListener },
    document: { body: element(), execCommand: host.execCommand, addEventListener: element().addEventListener, getElementById: get, createElement: element, querySelector: get, querySelectorAll: () => [] },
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
  return { game, get, handlers, document: sandbox.document, roll: n => { sandbox.Math.random = () => n; }, saved: () => JSON.parse(disk) };
}
