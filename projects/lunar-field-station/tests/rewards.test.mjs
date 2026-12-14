// Run with node --test tests/rewards.test.mjs (CHROME_PATH may point to any Chromium).
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

// Exercise real modes, DOM buttons and localStorage without a GPU or a network server.
let browser, page;
const key = "selene-extraction-v2";
const now = 1_800_000_000_000;
const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
async function reload(seed) {
  if (seed) await page.evaluate(({ key, seed }) => localStorage.setItem(key, JSON.stringify(seed)), { key, seed });
  await page.reload();
  await page.evaluate(() => {
    const { THREE, createExtractionMode } = modes;
    window.options = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), t: (_, en) => en };
    window.playing = true;
    window.extraction = createExtractionMode({ ...options, height: () => 0, isPlaying: () => window.playing });
  });
}

before(async () => {
  const bundle = await build({
    stdin: {
      contents: `export * as THREE from "three";
        export { createExtractionMode } from "./src/simulation/lunar-extraction.mjs";
        export { createOrbitalRaceMode } from "./src/simulation/lunar-race.mjs";`,
      resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    },
    bundle: true, globalName: "modes", write: false, loader: { ".webp": "dataurl", ".jpg": "dataurl" },
  });
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  page = await browser.newPage({ offline: true });
  await page.route("http://lunar.test/**", route => route.fulfill({ contentType: "text/html", body: "<body></body>" }));
  await page.addInitScript(timestamp => { Date.now = () => timestamp; }, now);
  await page.addInitScript({ content: bundle.outputFiles[0].text + "\nwindow.modes = modes;" });
  await page.goto("http://lunar.test/");
});
after(async () => { await browser?.close(); });

async function finishRace() {
  await reload({ coins: 10, lastTimestamp: now });
  await page.evaluate(() => {
    const { THREE, createOrbitalRaceMode } = modes;
    const rover = () => ({
      rover: new THREE.Group(), setChassis() {},
      wheelHubs: Array.from({ length: 6 }, () => ({ x: 0, z: 0, hub: new THREE.Group() })),
    });
    window.race = createOrbitalRaceMode({
      ...options, roverRig: rover(), createRivalRover: rover, onFinishCoins: extraction.awardExternalCoins,
    });
    race.start();
    window.tick = () => race.update(0.05, 0, { throttle: 0, steer: 0 });
    for (let i = 0; i < 70; i++) tick();
    race.triggerFinishForTest();
    tick();
  });
  const finish = await saved();
  assert.ok(finish.coins > 10);
  await page.evaluate(() => {
    // Stunts during the celebration are not part of the paid finish-line result.
    race.triggerRampJumpForTest();
  });
  const reward = await page.evaluate(() => {
    for (let i = 0; i < 60; i++) tick();
    return Number(document.querySelector(".race-podium-stat:last-child strong").textContent.match(/\d+/)[0]);
  });
  assert.equal(finish.coins, 10 + reward);
  assert.equal(finish.totalBanked, reward);
  assert.match(await page.locator(".race-podium-card").textContent(), /0 Stunts/);
  return finish;
}

test("reload on podium without navigation retains credits", async () => {
  const finish = await finishRace();
  await reload();
  assert.equal(await page.evaluate(() => extraction.bankCoins), finish.coins);
});

test("podium navigation cannot bank twice", async () => {
  const finish = await finishRace();
  await page.evaluate(() => document.querySelector("#race-menu").click());
  assert.deepEqual(await saved(), finish);
  await reload();
  assert.equal(await page.evaluate(() => extraction.bankCoins), finish.coins);
});

for (const multiplier of [1, 2]) {
  test(`offline yield survives start and reload, then pays exactly once at ×${multiplier}`, async () => {
    await reload({ coins: 12, lastTimestamp: now - 5 * 60_000, noAdsPass: true });
    await page.evaluate(() => extraction.start({}));
    assert.equal((await saved()).pendingOfflineYield, 80);
    await reload();
    await page.evaluate(mult => {
      extraction.start({});
      extraction.openGarage();
      const claim = document.querySelector("#ext-off-" + mult + "x");
      extraction.openGarage();
      document.querySelector("#ext-off-" + mult + "x").click();
      claim.click(); // stale listener from the previous render
    }, multiplier);
    assert.equal((await saved()).coins, 12 + 80 * multiplier);
    assert.equal((await saved()).rvOffers, multiplier === 2 ? 1 : 0);
    await reload();
    await page.evaluate(() => extraction.openGarage());
    assert.equal(await page.locator("#ext-off-1x").count(), 0);
  });
}

test("offline accrual respects the cap and clock rollback, even if an external reward saves first", async () => {
  for (const [minutes, pending, expected] of [[1, 48, 68], [10, 100, 260], [-5, 32, 32], [0.9, 0, 0]]) {
    await reload({ lastTimestamp: now - minutes * 60_000, pendingOfflineYield: pending, levels: { battery: 2 } });
    await page.evaluate(() => extraction.awardExternalCoins(15));
    assert.equal((await saved()).pendingOfflineYield, expected);
  }
});

test("mining input cannot advance an active vein while paused", async () => {
  await reload({ lastTimestamp: now });
  const result = await page.evaluate(() => {
    const state = { grounded: true, hits: 0 };
    extraction.start(state);
    const node = extraction.nodes[0];
    Object.assign(state, { x: node.x, z: node.z });
    extraction.update(state, 0.01, 0, new modes.THREE.Vector3());
    const before = node.progress;
    window.playing = false;
    const accepted = extraction.triggerCritAttempt();
    document.querySelector("#ext-crit-btn").click();
    const unchanged = node.progress === before;
    window.playing = true;
    return [accepted, unchanged, extraction.triggerCritAttempt()];
  });
  assert.deepEqual(result, [false, true, true]);
});

test("race creation and browsing the map selector do not allocate race lighting", async () => {
  await reload();
  const result=await page.evaluate(()=>{
    const { THREE, createOrbitalRaceMode }=modes;
    const rover=()=>({rover:new THREE.Group(),setChassis(){},wheelHubs:Array.from({length:6},()=>({x:0,z:0,hub:new THREE.Group()}))});
    let entered=0,exited=0, qualityReady=false;
    const race=createOrbitalRaceMode({
      scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),t:(_,en)=>en,
      roverRig:rover(),createRivalRover:rover,
      getRaceQuality(){if(!qualityReady)throw new Error("cannot read quality during boot");return "low";},
      raceLighting:{setTier(){},enter(){entered++;},exit(){exited++;}},
    });
    race.start("explorer",undefined,{select:true});
    const before=entered;
    qualityReady=true;
    document.querySelector('[data-map-idx="0"]').click();
    const launched=entered;
    race.stop();
    return {before,launched,exited};
  });
  assert.deepEqual(result,{before:0,launched:1,exited:1});
});

test("offline expediter preserves a pending yield until a transfer completes once, and cancels on exit", async () => {
  await reload({ coins: 12, lastTimestamp: now - 5 * 60_000 });
  await page.clock.install();
  await page.evaluate(() => {
    extraction.start({});
    extraction.openGarage();
    const expedite = document.querySelector("#ext-off-2x");
    expedite.click();
    expedite.click();
  });
  assert.equal((await saved()).pendingOfflineYield, 80);
  assert.match(await page.locator("#ext-relay-transfer").textContent(), /ORBITAL RELAY/);
  await page.evaluate(() => extraction.stop());
  await page.clock.runFor(2000);
  assert.equal((await saved()).coins, 12);
  assert.equal((await saved()).pendingOfflineYield, 80);
  await page.evaluate(() => {
    extraction.start({});
    extraction.openGarage();
    const expedite = document.querySelector("#ext-off-2x");
    expedite.click();
    expedite.click();
  });
  await page.clock.runFor(2000);
  assert.equal((await saved()).coins, 172);
  assert.equal((await saved()).pendingOfflineYield, 0);
  assert.equal((await saved()).rvConverts, 1);
  await page.clock.resume();
});

test("the same calibration window applies; a locked frequency opens the first engineering draft", async () => {
  await reload({ lastTimestamp: now });
  const outcome = await page.evaluate(() => {
    const state = { grounded: true, hits: 0, speed: 0, vx: 0, vz: 0, boostCharge: 1 };
    extraction.start(state);
    const node = extraction.nodes[0];
    Object.assign(state, { x: node.x, z: node.z });
    const instrument = document.querySelector("#ext-resonance");
    let accepted = false;
    for (let i = 0; i < 30; i++) {
      extraction.update(state, .03, i * .03, new modes.THREE.Vector3(node.x, 0, node.z));
      if (instrument.dataset.inSweet === "true") {
        accepted = extraction.triggerCritAttempt();
        break;
      }
    }
    return { accepted, harvested: node.harvested, label: instrument.getAttribute("aria-label"),
      arc: options.scene.getObjectByName("resonance micro-arc")?.visible,
      cards: document.querySelectorAll("#ext-modal-backdrop .visor-dialog [data-perk-idx]").length };
  });
  assert.deepEqual(outcome, { accepted: true, harvested: true, label: "Laser resonance calibration", arc: true, cards: 3 });
});

test("recovery shows live range and time, then banks once through the shared decision surface", async () => {
  await reload({ lastTimestamp: now });
  const before = await page.evaluate(() => {
    const { THREE } = modes;
    const state = { grounded:true, hits:0, speed:0, vx:0, vz:0, boostCharge:1 };
    const at = (x,z,dt=.02) => {
      Object.assign(state,{x,z});
      extraction.update(state,dt,1,new THREE.Vector3(x,0,z));
    };
    extraction.start(state);
    const node = extraction.nodes[0];
    for (let i=0;i<45&&!node.harvested;i++) at(node.x,node.z,.12);
    document.querySelector("[data-perk-idx]").click();
    at(11,0);
    at(5,0);
    const clock = document.querySelector("#ext-exit-clock");
    const approach = !clock.hidden && clock.querySelector("output").value;
    at(2.70,0);
    const choice = document.querySelector("#ext-safe-extract");
    const dialog = choice.closest(".visor-dialog");
    const untouched = extraction.bankCoins;
    choice.click();
    const claim = document.querySelector("#ext-claim-1x");
    const rate = document.querySelector(".ext-spec-chart[aria-label='Resonance Drill'] output").value;
    claim.click();
    const bank = extraction.bankCoins;
    claim.click();
    return { approach, dialog:dialog.getAttribute("role"), receipt:dialog.querySelector(".ext-coins").textContent,
      bank, untouched, final:extraction.bankCoins, rate };
  });
  assert.match(before.approach,/^5\.0 m  \/  T−\d+ s$/);
  assert.equal(before.dialog,"dialog");
  assert.match(before.receipt,/^T−\d+ s$/);
  assert.equal(before.rate,"2.85 s");
  assert.equal(before.untouched,0);
  assert.ok(before.bank > 0);
  assert.equal(before.final,before.bank);
});
