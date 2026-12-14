// Run after npm run build. Browser tooling is optional and not bundled.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
const mod = process.env.PLAYWRIGHT_MODULE || "playwright-core";
const {chromium} = await import(isAbsolute(mod) ? pathToFileURL(mod).href : mod);
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
const shots = process.env.RW_SHOTS;
if (shots) mkdirSync(shots, {recursive:true});
try {
  const page = await browser.newPage({offline:true, viewport:{width:390,height:844}, hasTouch:true, isMobile:true});
  const errors = [], net = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", m=>{if(m.type()==="error") errors.push(m.text());});
  page.on("request", r=>{if(/^https?:/.test(r.url())) net.push(r.url());});
  const snap = async name => {if (shots) await page.screenshot({path:join(shots,name+".png")});};
  await page.addInitScript(()=>{
    const key = "roomba_raid_save_v1";
    localStorage.setItem(key,JSON.stringify({
      coins:150000,bestStars:2,totalKills:130,skinsOwned:["classic","gold"],
      accOwned:["none","horns"],talentLevels:{th_dmg:4},
      museum:{earbud:1,remote:1,cash:1,catcan:2,ring:1,duck:1},runsPlayed:3,
    }));
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async()=>{throw Error("denied");}}});
    document.execCommand = ()=>false;
  });
  for(const [i,map] of ["kitchen","study","cat_palace","rooftop"].entries()) {
    const artifact = new URL("../index.html",import.meta.url);
    artifact.search = "?seed=1&map="+map;
    await page.goto(artifact.href);
    await page.waitForSelector("#hall-note");
    if(!i) {
      await snap("morning");
      await page.click("#hall-note");
      assert.equal(await page.locator(".note-line:visible").count(),6);
      assert.ok(await page.locator(".codex-ico").evaluateAll(imgs=>imgs.every(img=>img.src.startsWith("data:"))));
      await page.click('[data-nav="garage"]');
      assert.equal(await page.locator("#garage-shelf .memento:visible").count(),3);
      await snap("shelf");
      await page.click('[data-nav="home"]');
    }
    assert.match(await page.locator(".map-card.active .map-card-name").innerText(),new RegExp("^0"+(i+2)));
    await page.click("#btn-play");
    await page.waitForSelector("#btn-pause");
    await page.waitForTimeout(600);
    await snap(map);
    if(!i) {
      await page.click("#btn-pause");
      await page.click("#btn-quit-run");
      assert.equal(await page.isVisible("#btn-res-share-poster"),false);
      await page.click("#btn-res-lobby");
      await page.click("#btn-res-share-poster");
      await page.waitForSelector("#share-link");
      assert.match(await page.innerText("#share-status"),/请手动复制/);
      const link = page.locator("#share-link");
      await link.click();
      assert.match(await link.inputValue(),/^https:.*seed=1&map=kitchen/);
      assert.ok(await link.evaluate(el=>el.selectionEnd-el.selectionStart===el.value.length));
      await page.locator("#receipt-img").evaluate(img=>img.decode());
      assert.equal(await page.locator("#receipt-img").evaluate(img=>img.naturalWidth),1080);
      await snap("receipt");
      await page.click("#btn-share-close");
      await page.click("#btn-res-lobby");
      await page.waitForSelector("#hall-note");
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(net,[]);
    console.log(map+": offline ok, 0 external requests, 0 console/page errors");
  }
} finally { await browser.close(); }
