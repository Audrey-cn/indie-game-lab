// npm run qa:extraction (set CHROME_PATH to use an installed Chromium).
// Exercises the shipped single file. EX_SCREEN selects one CSS viewport; EX_SHOTS optionally captures frames.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const target = new URL("../index.html", import.meta.url).href;
const sizes = [
  { name:"desktop", width:1440, height:900, touch:false },
  { name:"portrait", width:390, height:844, touch:true },
  { name:"landscape", width:844, height:390, touch:true },
];
const shots = process.env.EX_SHOTS;
if (shots) await mkdir(shots,{recursive:true});
const dpr = +process.env.EX_DPR || 1;
for (const { name,width,height,touch } of sizes.filter(x => !process.env.EX_SCREEN || x.name === process.env.EX_SCREEN)) {
  const browser = await chromium.launch({
    executablePath:process.env.CHROME_PATH || undefined,
    args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport:{width,height}, isMobile:touch, hasTouch:touch,
      deviceScaleFactor:dpr, offline:true, reducedMotion:"reduce" });
    page.setDefaultTimeout(150000);
    const errors=[], requests=[];
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => { if (/^https?:/i.test(req.url())) requests.push(req.url()); });
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype;
      const programs = new Set();
      window.__exDraws = 0;
      for (const key of ["drawArrays","drawElements","drawArraysInstanced","drawElementsInstanced"]) {
        const original = gl[key];
        gl[key] = function(...args) { ++window.__exDraws; return original.apply(this,args); };
      }
      const link = gl.linkProgram;
      gl.linkProgram = function(p) { programs.add(p); return link.call(this,p); };
      window.__exInspectGL = () => {
        const ctx = document.querySelector("#viewport canvas").getContext("webgl2");
        return {draws:window.__exDraws, links:programs.size, version:ctx.getParameter(ctx.VERSION),
          error:ctx.getError(), badPrograms:[...programs].filter(p => ctx.isProgram(p) && !ctx.getProgramParameter(p,ctx.LINK_STATUS)).map(p => ctx.getProgramInfoLog(p))};
      };
    });
    console.log(`${name}: booting actual offline file`);
    await page.goto(target,{waitUntil:"commit"});
    await page.waitForFunction(() => document.body?.dataset.boot === "ready" && window.__exDraws > 0);
    await page.evaluate(() => window.__lunarDebug.setTier("low"));
    const inView = async selector => {
      const op = page.locator(selector);
      await op.waitFor({state:"visible"});
      const r = await op.boundingBox();
      assert.ok(r?.height > 0 && r.width > 0 && r.x >= -1 && r.y >= -1 && r.x+r.width <= width+1 && r.y+r.height <= height+1,
        `${name}: ${selector} out of viewport: ${JSON.stringify(r)}`);
      return r;
    };
    const overlaps = (a,b) => Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1 && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
    const css = (selector, key) => page.locator(selector).evaluate((e,k)=>getComputedStyle(e).getPropertyValue(k),key);
    const shot = async stage => {
      console.log(`${name}: ${stage}`);
      if (shots) await page.screenshot({path:resolve(shots,`${name}-${stage}.png`),scale:"css",timeout:150000});
    };
    const beforeEntry = await page.evaluate(()=>window.__exDraws);
    await page.locator("#start-extraction").evaluate(el=>el.click());
    await page.waitForFunction(before => window.__lunarModes.extraction.active && window.__exDraws > before,beforeEntry);
    assert.equal(await page.evaluate(()=>innerWidth),width);
    const heading=await inView(".ext-top-row");
    const right=await inView("#hud .telemetry");
    assert.ok(!overlaps(heading,right),`${name}: telemetry overlap ${JSON.stringify([heading,right])}`);
    assert.equal(await css("#hud .telemetry","background-color"),"rgba(0, 0, 0, 0)");
    assert.equal(await css(".ext-zone-pill","background-color"),"rgba(0, 0, 0, 0)");
    assert.equal(await css(".controls","background-color"),"rgba(0, 0, 0, 0)");
    await shot("field");
    await page.evaluate(() => window.__lunarModes.openHangar());
    const card = page.locator("#ext-modal-backdrop .ext-card.visor-dialog");
    await inView("#ext-modal-backdrop .ext-card.visor-dialog");
    assert.equal(await css("#ext-modal-backdrop .ext-card.visor-dialog","border-radius"),"0px");
    assert.ok(await card.evaluate(e=>e.scrollWidth <= e.clientWidth + 1), `${name}: hangar has horizontal overflow`);
    assert.equal(await card.locator(".ext-spec-chart").count(),4);
    await shot("bay");
    await page.locator("#ext-next-run").evaluate(e=>e.scrollIntoView({block:"nearest"}));
    await inView("#ext-next-run");
    await inView("#ext-back-menu");
    await page.locator("#ext-back-menu").evaluate(e=>e.click());
    await inView("#start-extraction");
    const gl=await page.evaluate(()=>window.__exInspectGL());
    assert.match(gl.version,/^WebGL 2\.0/);
    assert.ok(gl.draws > beforeEntry && gl.links > 0);
    assert.deepEqual(gl.badPrograms,[]);
    assert.equal(gl.error,0);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requests,[]);
    console.log(JSON.stringify({name,width,height,gl,externalRequests:requests.length,consoleOrPageErrors:errors.length}));
  } finally { await browser.close(); }
}
