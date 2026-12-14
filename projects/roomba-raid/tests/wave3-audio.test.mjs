import test from "node:test";
import assert from "node:assert/strict";
import { enterGame } from "./run-fixture.mjs";

// Separate audio and JS clocks. Keep future starts and stop overrides observable:
// a disconnected but still scheduled source should also fail the lifecycle test.
function soundcheck(map = "kitchen") {
  const jobs = new Map(), notes = [];
  let id = 0, contexts = 0;
  function param() {
    return {
      value: 0, targets: [],
      setValueAtTime(value, time) { this.value = value; this.at = time; },
      exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {},
      setTargetAtTime(value) { this.targets.push(value); },
    };
  }
  function node() { return { connect() {}, disconnect() { this.cut = true; } }; }
  class AudioContext {
    constructor() { contexts++; }
    state = "running"; currentTime = 0; sampleRate = 8000; destination = node();
    createGain() { return { ...node(), gain: param() }; }
    createDynamicsCompressor() { return { ...node(), threshold: {}, knee: {}, attack: {}, release: {}, ratio: {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(this.sampleRate) }; }
    createConvolver() { return node(); }
    createBiquadFilter() { return { ...node(), frequency: param(), Q: {} }; }
    createBufferSource() {
      const ctx = this;
      return {
        ...node(),
        start(at = ctx.currentTime) { this.at = at; notes.push(this); },
        stop(at = ctx.currentTime) { this.until = at; },
      };
    }
    createOscillator() { return { ...this.createBufferSource(), frequency: param() }; }
  }
  const f = enterGame({ selectedMap: map, bestStars: 3, totalKills: 200 }, false, 1, {
    AudioContext,
    setTimeout(fn, ms) { if (ms < 200) jobs.set(++id, fn); return id; },
    clearTimeout(key) { jobs.delete(key); },
  });
  const { sfx, run } = f.game;
  run.enemies.length = run.props.length = run.poops.length = 0;
  run.barrels.length = 0;
  run.spawnAcc = 999;
  function tick(at) {
    assert.equal(jobs.size, 1);
    sfx.ctx.currentTime = at;
    const [[key, fn]] = jobs;
    jobs.delete(key);
    for (const note of notes) if (!note.cut && note.until <= at) note.onended?.();
    fn();
  }
  return { ...f, sfx, jobs, notes, tick, contexts: () => contexts };
}

test("audio clock schedules ahead, stays on the room grid through jitter and skips stale steps", () => {
  const { sfx, tick, notes } = soundcheck();
  const beat = 60 / 116, first = notes[0].at;
  assert.ok(first > 0 && first < .1);
  const grid = [];
  const step = sfx.playBgmStep.bind(sfx);
  sfx.playBgmStep = (n, at) => {
    assert.ok(at >= sfx.ctx.currentTime && at - sfx.ctx.currentTime <= .15);
    grid.push(n);
    const pos = (at - first) * 4 / beat;
    assert.ok(Math.abs(pos - Math.round(pos)) < 1e-6);
    assert.equal(Math.round(pos) % 128, n);
    step(n, at);
  };
  for (let i = 1; i <= 400; i++) tick(i * .049 + Math.sin(i * 2) * .008);
  assert.ok(grid.length >= 148);
  assert.deepEqual(grid.slice(0, 128), Array.from({length:128}, (_,i)=>(i+1)%128));
  const before = grid.length;
  tick(35);
  assert.ok(grid.length - before <= 1, "no catch-up burst");
  tick(35.09);
  assert.ok(grid.length > before);
});

test("stealth, pursuit and dock are beat-quantized; unlocking the dock isn't contact", () => {
  const { sfx, game, tick, notes } = soundcheck();
  const s = game.run;
  s.dock.active = true;
  game.update(.01);
  const follow = (from, end) => { for (let i = from; i <= end; i++) tick(i / 20); };
  follow(1, 11);
  assert.equal(sfx.layer, "stealth");
  game.spawnEnemy("mop",{x:600,y:300});
  game.update(.01);
  assert.equal(sfx.pendingLayer, "chase");
  s.enemies.at(-1).stun = 1;
  game.update(.01);
  assert.equal(sfx.pendingLayer, "stealth");
  s.wave = 4;
  game.update(.01);
  follow(12, 15);
  assert.equal(sfx.layer, "stealth");
  const chased = notes.length;
  follow(16, 23);
  assert.equal(sfx.layer, "chase");
  assert.ok(notes.slice(chased).some(n => !n.frequency && !n.loop), "brush stroke");
  Object.assign(s.player, s.layout.dockPos);
  game.update(.05);
  const docked = notes.length;
  follow(24, 36);
  assert.equal(sfx.layer, "dock");
  assert.ok(notes.slice(docked).some(n => n.frequency?.value === 86), "pulse");
  s.player.x += 120;
  game.update(.01);
  assert.ok(s.dock.progress > 0, "residual charge is not current contact");
  follow(37, 49);
  assert.equal(sfx.layer, "chase");
});

test("20 pause/background/mute/revive cycles: one clock, same bedroom, voices and tails cut", () => {
  const { sfx, game, jobs, get, notes, handlers, document, contexts } = soundcheck("study");
  const silent = () => {
    assert.equal(jobs.size, 0);
    assert.ok(notes.length && notes.every(n => n.cut && n.until <= sfx.ctx.currentTime));
    notes.length = 0;
  };
  const active = () => {
    assert.equal(jobs.size, 1);
    assert.equal(sfx.roomTheme, "bedroom");
    assert.ok(notes.length);
  };
  const hide = flag => { document.hidden = flag; handlers.visibilitychange(); };
  const mute = () => get("btn-mute").onclick({target:get("btn-mute")});
  for (let cycle = 0; cycle < 20; cycle++) {
    if (cycle) get("btn-play").onclick();
    active();
    game.update(.02);
    sfx.playUnboxingFanfare();
    const oldRoom = sfx.reverb;
    const [late] = jobs.values();
    get("btn-pause").onclick();
    silent();
    assert.ok(oldRoom.cut);
    hide(true); hide(false);
    assert.equal(jobs.size, 0, "visibility cannot unpause");
    get("btn-resume").onclick();
    late(); // The previous generation's queued callback may still fire.
    active();
    hide(true);
    silent();
    sfx.playXp();
    mute(); hide(false);
    assert.equal(jobs.size, 0, "visibility cannot unmute");
    assert.equal(notes.length, 0);
    mute();
    active();
    mute(); silent();
    mute(); active();
    game.finishRun(false);
    assert.equal(jobs.size, 0);
    const defeat = notes.slice();
    get("btn-res-ad").onclick();
    get("ad-sim-done").onclick();
    assert.ok(defeat.every(n => n.cut));
    active();
    game.finishRun(true);
    get("btn-res-lobby").onclick();
    silent();
  }
  assert.equal(contexts(), 1);
});

test("no audio backend or denied AudioContext: play, dock, pause, resume and settle normally", () => {
  for (const AudioContext of [undefined, class { constructor() { throw new Error("disabled"); } }]) {
    const { game, get } = enterGame({}, false, 1, { AudioContext });
    assert.equal(game.sfx.bgmRunning, false);
    const s = game.run;
    s.dock.active = true;
    Object.assign(s.player, s.layout.dockPos);
    game.update(.01);
    get("btn-pause").onclick();
    get("btn-resume").onclick();
    assert.equal(s.phase, "playing");
    s.dock.progress = .999;
    game.update(.01);
    assert.equal(s.phase, "ended");
  }
});

test("cat lock warns before the slam; dock edges and real unboxing have distinct one-shot cues", () => {
  const { game, sfx, notes, get } = soundcheck();
  const s = game.run, p = s.player;
  s.enemies.length = 0;
  const calls = [];
  for (const key of ["playCatLock","playCatSlam","playDockEnter","playDockLeave","playCratePop"]) {
    const play = sfx[key].bind(sfx);
    sfx[key] = () => {
      const first = notes.length;
      play();
      calls.push([key, notes.slice(first).map(n => n.frequency?.value).join(",")]);
    };
  }
  const paw = { x:p.x, y:p.y, radius:76, phase:"chase", timer:.01, lockDur:.65 };
  s.catPaws.push(paw);
  game.update(.02);
  assert.equal(paw.phase, "lock");
  assert.equal(sfx.pendingLayer, "chase");
  assert.equal(calls[0][0], "playCatLock");
  for (let i=0; i<14; i++) game.update(.05);
  assert.equal(calls[1][0], "playCatSlam");
  assert.equal(sfx.pendingLayer, "stealth");
  s.dock.active = true;
  Object.assign(p, s.layout.dockPos);
  game.update(.01); game.update(.01);
  p.x += 120;
  game.update(.01); game.update(.01);
  s.crates.push({x:p.x,y:p.y,minVal:600,progress:.9999,tickAcc:0});
  game.update(.02);
  assert.equal(get("reward-popup").hidden, false);
  assert.deepEqual(calls.map(c=>c[0]),["playCatLock","playCatSlam","playDockEnter","playDockLeave","playCratePop"]);
  assert.equal(new Set(calls.map(c=>c[1])).size, 5);
});

test("motor glides with speed and actual load, a coin shower becomes a limited rising phrase", () => {
  const { game, notes, sfx, tick } = soundcheck();
  const s = game.run, p = s.player;
  s.keys.add("ArrowRight");
  game.update(.02);
  const motor = notes.find(n => n.frequency && n.until == null);
  assert.ok(motor);
  const initial = motor.frequency.targets.at(-1);
  tick(.08);
  game.update(.05);
  const fast = motor.frequency.targets.at(-1);
  assert.ok(fast > initial);
  const from = notes.length;
  tick(.16);
  for (let i=0; i<50; i++) s.gems.push({kind:"coin",x:p.x,y:p.y,val:1});
  game.update(.016);
  assert.equal(s.looseCoins,50);
  assert.ok(motor.frequency.targets.at(-1) > fast);
  for(let i=4; i<10; i++) tick(i*.06);
  const tones = notes.slice(from).map(n=>n.frequency?.value).filter(f=>[587.33,659.25,783.99,880,1046.5].includes(f));
  assert.deepEqual(tones,[587.33,659.25,783.99,880]);
  assert.ok(sfx.voices.size < 20);
});
