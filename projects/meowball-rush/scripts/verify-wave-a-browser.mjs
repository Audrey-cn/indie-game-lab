// Optional cloud Chromium QA, using the committed standalone file and no network.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const errors=[], requests=[], maps=[];
try {
  const page=await browser.newPage({viewport:{width:420,height:360}});
  page.setDefaultTimeout(60_000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
  await page.route(/^https?:/,route=>{requests.push(route.request().url());return route.abort()});
  await page.goto(new URL('../index.html', import.meta.url).href);
  const cards=page.locator('#track-cards button');
  const titles=await cards.locator('.tcard-title').allTextContents();
  assert.equal(titles.length,10);
  const click=selector=>page.locator(selector).evaluate(n=>n.click());
  for(let i=0;i<10;i++){
    await cards.nth(i).evaluate(n=>n.click());
    await click('#btn-practice');
    await page.locator('#hud').waitFor({state:'visible'});
    await page.keyboard.down('ArrowUp');
    try {
      await page.waitForFunction(()=>parseInt(document.getElementById('hud-speed').textContent,10)>0);
      maps.push(titles[i]);
    } finally {await page.keyboard.up('ArrowUp')}
    await page.keyboard.press('Escape');
    await page.locator('#pause-screen').waitFor({state:'visible'});
    await click('#btn-pause-lobby');
    await page.locator('#lobby-screen').waitFor({state:'visible'});
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log(JSON.stringify({starts:maps.length,maps,errors,requests}));
}finally{await browser.close()}
