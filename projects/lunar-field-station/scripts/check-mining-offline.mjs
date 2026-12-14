// npm run build:qa && CHROME_PATH=/path/to/chromium node scripts/check-mining-offline.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { installCampaignClock } from "./lunar-campaign-qa.mjs";
import { applyRouteKeys, routeCommand, surveyRouteTargets } from "./lunar-survey-qa.mjs";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"],
});
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 420 }, offline: true });
  const errors = [], external = [];
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", req => { if (/^https?:/.test(req.url())) external.push(req.url()); });
  await installCampaignClock(page, 1000 / 16);
  await page.goto(new URL("../lunar-qa.html", import.meta.url).href);
  await page.waitForFunction(() => window.__lunarQA && document.querySelector("#boot-meter").value >= 94,
    null, { polling: 50, timeout: 90000 });
  await page.evaluate(() => {
    window.__lunarDebug.setTier("low");
    window.__lunarCampaignAdvance(5);
    document.querySelector("#start-campaign").click();
  });
  const advance = n => page.evaluate(count => window.__lunarCampaignAdvance(count), n);
  const held = new Set(), targets = surveyRouteTargets();
  const press = (...keys) => applyRouteKeys(page, held, { keys });
  let frame = await advance(2);
  for (let i = 0; i < 30 && !frame.scanHold; i++) {
    const command = routeCommand(frame, targets);
    await applyRouteKeys(page, held, command);
    frame = await advance(Math.round(command.interval * 16));
  }
  console.log("At ore", frame.z, frame.scanIndex, frame.phase, frame.cameraDetail);
  assert.equal(frame.scanIndex, 0);
  assert.ok(frame.scanHold);
  frame = await advance(19);
  assert.equal(frame.cameraDetail, "sample:0");
  const beforeCancel = frame.oreFractures[0];
  await page.keyboard.press("Escape");
  frame = await advance(8);
  assert.equal(frame.cameraDetail, null);
  assert.equal(frame.paused, false);
  assert.equal(frame.scanHold, false);
  await press("Space");
  frame = await advance(8);
  assert.equal(frame.oreFractures[0], beforeCancel);
  await press("Space", "e");
  for (let i = 0; i < 20 && frame.oreFractures[0] < 0.53; i++) frame = await advance(4);
  console.log("Cutting", frame.oreFractures, frame.cameraDetail, frame.miningChips);
  assert.ok(frame.oreFractures[0] > 0.5 && frame.miningChips > 6);
  assert.equal(frame.cameraDetail, "sample:0");
  for (let i = 0; i < 16 && !frame.collected; i++) frame = await advance(3);
  assert.equal(frame.mask, 1);
  assert.equal(frame.oreRemains[0], true);
  console.log("Recovered", frame.mask, frame.oreRemains, frame.sampleInTransit);
  assert.ok(frame.sampleInTransit);
  await press("w");
  frame = await advance(4);
  assert.equal(frame.cameraDetail, null);
  assert.ok(frame.speed > 0.01);
  await press("Space");
  frame = await advance(40);
  assert.equal(frame.storedSamples, 1);
  assert.equal(frame.stowingSample, false);
  assert.ok(frame.oreRemains[0]);
  await press();
  await page.evaluate(() => window.__lunarQAStart("campaign"));
  frame = await advance(3);
  assert.ok(frame.oreRemains.every(value => !value));
  assert.equal(frame.storedSamples, 0);
  const levels = await page.evaluate(async () => {
    const wav = atob(await window.__lunarQARenderAudio(Array.from({ length: 96 }, (_, i) => ({
      active: i < 80, scan: i >= 16 && i < 32, scanProgress: 0.57, stored: i >= 32 ? 1 : 0,
      earth: i >= 32 ? 1 : 0, soundEnabled: false, musicEnabled: i < 48 || i >= 64,
    })), 16));
    const data = new DataView(Uint8Array.from(wav, c => c.charCodeAt(0)).buffer);
    return Array.from({length: 6}, (_, i) => {
      let energy = 0;
      for (let j = 4800; j < 48000; j++) energy += data.getInt16(44 + (48000 * i + j) * 4, true) ** 2;
      return Math.round(Math.sqrt(energy / 43200));
    });
  });
  console.log("Music RMS: cruise / cut / stored+Earth / mute / resume / pause", levels);
  assert.ok(levels[0] > 0 && levels[1] > 0 && levels[2] > 0 && levels[4] > 0);
  assert.equal(levels[3], 0);
  assert.equal(levels[5], 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Offline WebGL2 / interrupted ore / stow / rematch / WebAudio OK; zero console errors or HTTP requests");
} finally {
  await browser.close();
}
