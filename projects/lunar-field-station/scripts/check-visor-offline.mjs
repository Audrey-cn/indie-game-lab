// Run against the actual release artifact: CHROME_PATH=/path/to/chromium node scripts/check-visor-offline.mjs
// VISOR_SHOTS may point to a temporary directory for visual review (not part of the build).
// VISOR_SMOKE=1 verifies the rendered race and campaign entry without waiting for cinematic timers;
// omit it for the complete flow (settled podium and active visor after the opening radio exchange).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const sizes = [
  { name: "desktop", w: 1440, h: 900, touch: false },
  { name: "portrait", w: 390, h: 844, touch: true },
  { name: "landscape", w: 844, h: 390, touch: true },
].filter(value => !process.env.VISOR_SCREEN || value.name === process.env.VISOR_SCREEN);
const target = new URL("../index.html", import.meta.url).href;
const shotPath = process.env.VISOR_SHOTS;
const smoke = process.env.VISOR_SMOKE === "1";
if (shotPath) await mkdir(shotPath, { recursive: true });

for (const { name, w, h, touch } of sizes) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: Number(process.env.VISOR_DPR || 1), hasTouch: touch, isMobile: touch, offline: true, reducedMotion: "reduce" });
    page.setDefaultTimeout(90000);
    const errors = [], external = [];
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => { if (/^https?:/i.test(req.url())) external.push(req.url()); });
    await page.addInitScript(() => {
      const telemetry = window.__visorGl = { draws: 0, links: 0 };
      const programs = new Set();
      window.__visorCheckPrograms = context => {
        const failures = [];
        for (const program of programs) {
          if (context.isProgram(program) && !context.getProgramParameter(program, context.LINK_STATUS)) {
            failures.push(context.getProgramInfoLog(program) || "link failure");
          }
        }
        return failures;
      };
      const gl = WebGL2RenderingContext.prototype;
      for (const name of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
        const original = gl[name];
        gl[name] = function(...args) { ++telemetry.draws; return original.apply(this, args); };
      }
      const link = gl.linkProgram;
      gl.linkProgram = function(program) {
        link.call(this, program);
        ++telemetry.links;
        programs.add(program);
      };
    });
    console.log(`${name}: opening offline artifact`);
    await page.goto(target, { waitUntil: "commit" });
    await page.waitForFunction(() => document.body?.dataset.boot === "ready" && window.__visorGl?.draws > 0);
    const shot = async stage => {
      console.log(`${name}: ${stage}`);
      if (shotPath) await page.screenshot({ path: resolve(shotPath, `${name}-${stage}.png`), timeout: 90000, scale: "css" });
    };
    const click = selector => page.locator(selector).evaluate(el => el.click());
    const visible = selector => page.locator(selector).waitFor({ state: "visible" });
    const rect = selector => page.locator(selector).boundingBox();
    const css = (selector, property) => page.locator(selector).evaluate((el, key) => getComputedStyle(el).getPropertyValue(key), property);
    const intersects = (a, b) => a && b && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
    const inView = async selector => {
      await visible(selector);
      const box = await rect(selector);
      assert.ok(box && box.width > 1 && box.height > 1 && box.x >= -1 && box.y >= -1 && box.x + box.width <= w + 1 && box.y + box.height <= h + 1, `${name}: ${selector} out of bounds ${JSON.stringify(box)}`);
      return box;
    };
    const disjoint = async (first, second) => {
      const a = await inView(first), b = await inView(second);
      assert.ok(!intersects(a,b), `${name}: overlap ${first} ${JSON.stringify(a)} / ${second} ${JSON.stringify(b)}`);
    };
    const modalFits = async (panel, action) => {
      await inView(panel);
      assert.equal(await css(panel, "border-radius"), "0px");
      assert.ok(await page.locator(panel).evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${name}: ${panel} horizontal overflow`);
      const control = page.locator(action);
      await control.evaluate(el => el.scrollIntoView({block:"nearest",inline:"nearest"}));
      await inView(action); // compact dialogs can scroll; no CTA is clipped out of reach.
    };

    assert.equal(await page.evaluate(() => window.innerWidth), w, "opening overflows the layout viewport");
    assert.equal(await css(".briefing","background-color"), "rgba(0, 0, 0, 0)");
    const title = await inView(".briefing");
    const footer = await inView(".title-telemetry");
    await disjoint(".briefing", ".title-telemetry");
    if (!touch) {
      assert.ok((title.width * title.height + footer.width * footer.height) / (w * h) <= .15, "opening typography covers more than 15% of the desktop");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement.id), "start-campaign");
    }
    for (const selector of ["#start-campaign","#start-extraction","#start-race","#settings-open","#manual-open"]) await inView(selector);
    await shot("opening");
    // Keep the cloud software-rendered race/campaign responsive at full CSS viewport size.
    await page.evaluate(() => window.__lunarDebug.setTier("low"));
    await click("#settings-open");
    await modalFits("#settings", "#settings .visor-primary");
    await shot("settings");
    await click("#settings .visor-primary");
    await click("#manual-open");
    await modalFits("#manual", "#manual .visor-primary");
    await shot("manual");
    await click("#manual .visor-primary");

    await click("#start-race");
    await modalFits(".race-podium-card", "#race-map-cancel");
    await shot("map");
    await click('[data-map-idx="0"]');
    await visible("#race-hud");
    const beforeRace = await page.evaluate(() => window.__visorGl.draws);
    await page.waitForFunction(before => window.__visorGl.draws > before, beforeRace);
    for (const selector of [".race-top-left",".race-top-right",".race-bottom-dash","#race-map-btn","#race-quit"]) await inView(selector);
    await disjoint(".race-top-left",".race-top-right");
    assert.equal(await css(".race-pos-badge","background-color"),"rgba(0, 0, 0, 0)");
    assert.equal(await css(".race-bottom-dash","background-color"),"rgba(0, 0, 0, 0)");
    if (touch) {
      await disjoint(".race-mobile-btns",".race-bottom-dash");
      await disjoint(".race-bottom-dash","#joystick");
      assert.equal(await css(".controls","background-color"),"rgba(0, 0, 0, 0)");
    }
    await shot("race");
    if (smoke) await click("#race-quit");
    else {
      await page.waitForFunction(() => window.__lunarModes.race.countdown <= 0, null, { timeout: 240000 });
      await page.evaluate(() => window.__lunarModes.triggerFinish());
      await modalFits(".race-podium-card", "#race-menu");
      await shot("podium");
      await click("#race-menu");
    }
    await visible("#start-campaign");

    await click("#start-campaign");
    const beforeCampaign = await page.evaluate(() => window.__visorGl.draws);
    await page.waitForFunction(before => window.__visorGl.draws > before, beforeCampaign);
    if (smoke) {
      await page.waitForFunction(() => document.body.dataset.campPlus === "true");
      assert.ok(!(await page.locator(".camp-cine-stamp").isVisible() && await page.locator("#camp-radio-card").isVisible()));
      await shot("campaign-entry");
    } else {
      await page.waitForFunction(() => document.body.dataset.campCine !== "true" && document.body.dataset.campRadio !== "true" && document.body.dataset.campPlus === "true", null, { timeout: 240000 });
      await inView("#visor-compass");
      await disjoint("#visor-compass", "#pause");
      await disjoint("#visor-compass", ".hud-metrics");
      await disjoint(".camp-sonar-bar", ".hud-metrics");
      await disjoint(".hud-metrics", "#pause");
      assert.equal(await css("#camp-sonar-btn","pointer-events"), "auto");
      await disjoint(".visor-drive", "#radar");
      if (touch) await disjoint(".visor-drive", "#joystick");
      assert.equal(await css(".telemetry", "background-color"), "rgba(0, 0, 0, 0)");
      const tape = await page.locator("#visor-compass").evaluate(el => ({
        ink: el.getContext("2d").getImageData(0, 0, el.width, el.height).data.some((v, i) => (i % 4) === 3 && v > 0),
        label: el.getAttribute("aria-label"),
      }));
      assert.ok(tape.ink && tape.label);
      await shot("explore");
    }
    const gl = await page.evaluate(() => {
      const context = document.querySelector("#viewport canvas").getContext("webgl2");
      return { version: context.getParameter(context.VERSION), error: context.getError(), failed: window.__visorCheckPrograms(context), ...window.__visorGl };
    });
    assert.match(gl.version, /^WebGL 2\.0/);
    assert.equal(gl.error, 0);
    assert.ok(gl.draws > 0 && gl.links > 0);
    assert.deepEqual(gl.failed, []);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(JSON.stringify({ name,w,h,flow:smoke ? "entry" : "complete",gl,consoleErrors:errors.length,externalRequests:external.length }));
  } finally {
    await browser.close();
  }
}
