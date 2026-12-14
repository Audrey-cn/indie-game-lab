// Optional browser gate: resolve playwright-core from the host or NODE_PATH.
// CHROMIUM_EXECUTABLE_PATH may point to a local Chromium. No game dependencies.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { stat } from 'node:fs/promises';
import { installVisualQaClock } from './visual-qa-clock.mjs';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const standalone = new URL('../index.html', import.meta.url);
assert((await stat(standalone)).size <= 15_000_000);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({viewport:{width:384,height:240}});
  const errors = [], requests = [];
  page.setDefaultTimeout(60_000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.route(/^https?:/, route => { requests.push(route.request().url()); return route.abort(); });
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const stats = window.webglStats = { draws:0, live:{} };
    for (const type of ['Buffer','Texture','Program','VertexArray']) {
      const create = proto['create'+type], drop = proto['delete'+type], owned = new WeakSet();
      stats.live[type] = 0;
      proto['create'+type] = function(...args) {
        const handle = create.apply(this,args);
        if (handle) { owned.add(handle); stats.live[type]++; }
        return handle;
      };
      proto['delete'+type] = function(handle) {
        if (owned.delete(handle)) stats.live[type]--;
        return drop.call(this,handle);
      };
    }
    for (const method of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']) {
      const draw = proto[method];
      proto[method] = function(...args) { stats.draws++; return draw.apply(this,args); };
    }
  });
  await page.addInitScript(installVisualQaClock);
  await page.goto(standalone.href);
  const click = selector => page.locator(selector).evaluate(button => button.click());
  const read = () => page.evaluate(() => window.webglStats);
  async function run(selector) {
    const before = await read();
    await page.locator(selector).evaluate(button => { window.lockVisualQaClock(14);button.click(); });
    await page.locator('#hud').waitFor({state:'visible'});
    await page.waitForFunction(()=>window.visualQaClockReady());
    await page.keyboard.press('Escape');
    await page.locator('#pause-screen').waitFor({state:'visible'});
    const after = await read();
    assert(after.draws > before.draws && after.live.Buffer > 0, 'stage did not render');
    return after.live;
  }

  await run('#btn-tourney');
  const paused = await read();
  await page.waitForTimeout(450);
  assert.equal((await read()).draws,paused.draws,'postprocessing still running while paused');

  const restarts = [];
  for (let n=0; n<20; n++) restarts.push(await run('#btn-restart-stage'));
  // GPU resources are counted by handle identity, not allocation events or JS heap.
  // Compare identical camera poses; a new stage can warm up additional shared assets.
  for (const sample of restarts.slice(1)) assert.deepEqual(sample,restarts[0]);
  const stages = [];
  // GLB texture decode/upload is asynchronous. A cold map can finish one
  // reusable texture after the first couple of visits on a loaded host.
  // Detect a plateau, then require four equal successive visits per map.
  // Eight cycles is a hard bound: a growing leak cannot pass as warmup.
  const keys = ['Buffer','Texture','Program','VertexArray'];
  const same = (a,b) => keys.every(key => a[key] === b[key]);
  let plateau = false;
  for (let cycle=0; cycle<8 && !plateau; cycle++) {
    for (const selector of ['[data-flagship-track="4"]','#btn-tourney']) {
      await click('#btn-pause-lobby');
      stages.push(await run(selector));
    }
    const tail=stages.slice(-8);
    plateau=tail.length===8 && tail.every((sample,i)=>same(sample,tail[i%2]));
  }
  assert(plateau, 'cross-stage WebGL counters never stabilized: ' + JSON.stringify(stages));
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
  console.log({restarts:restarts.length,steady:restarts[0],stages,pauseDraws:0,errors,requests});
} finally {
  await browser.close();
}
