// Run after npm run build. Browser tooling is optional and never bundled.
// Example: CHROME_PATH=/path/to/chromium PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs npm run qa:wave1
import assert from "node:assert/strict";
import {mkdirSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {pathToFileURL} from "node:url";
const picker = process.env.PLAYWRIGHT_MODULE;
const playwright = picker && isAbsolute(picker) ? pathToFileURL(picker).href : picker || "playwright-core";
const {chromium} = await import(playwright).catch(error => {
  throw new Error("Install Playwright separately or set PLAYWRIGHT_MODULE to its entry file.", {cause:error});
});
const artifact = new URL("../index.html", import.meta.url);
const shots=process.env.RW_SHOTS;
if(shots)mkdirSync(shots,{recursive:true});
const shapes=[['desktop',1440,900,false],['portrait',390,844,true],['short',360,480,true],['landscape',844,390,true]];
await (async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try {
    for (const [name,width,height,touch] of shapes.filter(x=>!process.env.RW_VIEW||x[0]===process.env.RW_VIEW)) {
      const ctx=await b.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,offline:true,reducedMotion:'reduce'});
      const p=await ctx.newPage(); const errors=[], net=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
      p.on('request',req=>{if(/^https?:/.test(req.url()))net.push(req.url());});
      await p.addInitScript(()=>{
        const key='roomba_raid_save_v1';
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
          coins:17321, goldCores:2, skinsOwned:['classic','cat'], equippedSkin:'cat',
          museum:{catcan:2}, runsPlayed:4, bestStars:2, safeBoxSlots:2,
        }));
      });
      const good=async (sel)=>{
        const el=p.locator(sel);
        await el.waitFor({state:'visible'});
        const r=await el.boundingBox();
        assert(r && r.x>=-1 && r.y>=-1 && r.width>0 && r.height>0 && r.x+r.width<=width+1 && r.y+r.height<=height+1,[name,sel,JSON.stringify(r)].join(' '));
        return r;
      };
      const overlaps=(a,b)=>Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x)>1 && Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y)>1;
      const noOverflow=async sel=>assert(await p.locator(sel).evaluate(n=>n.scrollWidth<=n.clientWidth+1),name+' clipped '+sel);
      for (const seed of (name==='portrait'?[1,3,7]:[1])) {
        const url = new URL(artifact);
        url.searchParams.set('seed',seed);
        await p.goto(url.href);
        await good('#btn-play'); await good('.nav-bar');
        assert.equal(await p.locator('#btn-play').innerText(),'开始这晚的清扫');
        assert.match(await p.locator('#top-coins').innerText(),/17[,\s]?321/);
        await p.locator('[data-nav="garage"]').click();
        assert.equal(await p.locator('#skin-grid .skin-card.equipped').count(),1);
        await p.locator('[data-nav="home"]').click();
        await noOverflow('.play-cta-row');
        if(shots) await p.screenshot({path:join(shots,name+'-'+seed+'-cover.png')});
        await p.locator('#btn-play').click();
        const hud=await good('#hud');
        const briefing=await good('#briefing-banner');
        assert(!overlaps(hud,briefing),name+' briefing obscures telemetry '+JSON.stringify({hud,briefing}));
        for(const sel of ['#hud-life','#hud-dock','#hud-safe-value','#btn-pause','#btn-overdrive'])await good(sel);
        for(const sel of ['.hp-wrap','.hud-dock','.hud-safe-reading'])await noOverflow(sel);
        assert(!overlaps(await good('.hud-dock'),await good('.hud-safe-reading')),name+' role overlap');
        assert(!overlaps(await good('#hud'),await good('#btn-overdrive')),name+' HUD control overlap');
        const priority=await p.locator('#toast').evaluate(n=>{
          n.textContent='猫爪警报！现在可以撤离。';
          n.hidden=false;
          const brief=getComputedStyle(document.getElementById('briefing-banner'));
          return brief.display==='none' || brief.visibility==='hidden';
        });
        assert(priority,name+' alert should take priority over briefing');
        assert(!overlaps(await good('#toast'),hud),name+' alert obscures telemetry');
        await p.locator('#toast').evaluate(n=>{n.hidden=true;});
        await p.waitForTimeout(2600);
        if(shots) await p.screenshot({path:join(shots,name+'-'+seed+'-field.png')});
        await p.locator('#btn-pause').click();
        await good('#btn-resume');
        await p.locator('#btn-resume').click();
        await good('#hud');
      }
      const canvas=await p.locator('#game-canvas').evaluate(c=>({type:c.getContext('2d').constructor.name,w:c.width,h:c.height}));
      if(name==='desktop') {
        assert(canvas.w>=500,'desktop should no longer be boxed at 480');
        await good('.book-aside');
      }
      assert.deepEqual(net,[]); assert.deepEqual(errors,[]);
      console.log(JSON.stringify({name,width,height,canvas,requests:net.length,errors:errors.length}));
      await ctx.close();
    }
  }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
