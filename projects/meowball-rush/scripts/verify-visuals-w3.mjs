// Real WebGL2 draws, including background, shadow and post passes. Optional
// BASELINE_HTML runs the same Stage 01 view against a pre-change artifact.
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { installVisualQaClock } from './visual-qa-clock.mjs';
const baseline=process.env.BASELINE_HTML;
const html=baseline ? pathToFileURL(baseline) : new URL('../index.html', import.meta.url);
const bytes=(await stat(html)).size;
assert(bytes<=15_000_000,'oversize offline release');
const { chromium }=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
 args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[], requests=[];
const bind=async p=>{
 p.setDefaultTimeout(90_000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{
   if(m.type()==='error' || /Unable to load GLB|(?:shader|WebGLProgram).*error/i.test(m.text())) errors.push(m.text());
 });
 await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
};
const metrics=()=> {
 const gl=WebGL2RenderingContext.prototype;
 const live={}, owned={};
 const M=window.visualMeter={live, counter:0, frames:[], instanced:0};
 for(const t of ['Buffer','Texture','Program','VertexArray']){
  live[t]=0;owned[t]=new WeakSet();
  const add=gl['create'+t], drop=gl['delete'+t];
  gl['create'+t]=function(...a){const h=add.apply(this,a);if(h){live[t]++;owned[t].add(h)}return h};
  gl['delete'+t]=function(h){if(owned[t].delete(h))live[t]--;return drop.call(this,h)};
 }
 for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
  const orig=gl[key];
  gl[key]=function(...a){M.counter++;if(key.endsWith('Instanced'))M.instanced++;return orig.apply(this,a)};
 }
 const raf=window.requestAnimationFrame;
 window.requestAnimationFrame=fn=>raf.call(window,t=>{
  const n=M.counter;fn(t);const delta=M.counter-n;
  if(delta>0){M.frames.push(delta);if(M.frames.length>256)M.frames.shift()}
 });
};
try{
 const p=await browser.newPage({viewport:{width:384,height:240},deviceScaleFactor:1});
 await bind(p);
 await p.addInitScript(installVisualQaClock);
 await p.addInitScript(metrics);
 await p.goto(html.href);
 const click=(page,sel)=>page.locator(sel).evaluate(n=>n.click());
 await click(p,'#btn-tourney');
 await p.locator('#hud').waitFor({state:'visible'});
 await p.waitForFunction(()=>visualMeter.frames.length>=18);
 await p.evaluate(()=>{visualMeter.frames.length=0});
 await p.waitForFunction(()=>visualMeter.frames.length>=16);
 const frames=await p.evaluate(()=>visualMeter.frames.slice(-16));
 const sorted=[...frames].sort((a,b)=>a-b);
 const stage01={viewport:'384×240 / DPR1',frames:frames.length,min:sorted[0],median:sorted[8],max:sorted.at(-1),
  instanced:await p.evaluate(()=>visualMeter.instanced)};
 assert(stage01.min>0,'nothing was drawn');
 if(!baseline) {
   await p.evaluate(()=>{visualMeter.frames.length=0});
   await p.keyboard.down('ArrowUp');
   try {await p.waitForFunction(()=>visualMeter.frames.length>=20, undefined, {timeout:60_000})}
   finally {await p.keyboard.up('ArrowUp')}
   stage01.rollingMax=await p.evaluate(()=>Math.max(...visualMeter.frames));
   assert(Math.max(stage01.max,stage01.rollingMax)<=600,'Stage 01 > 600 real draws/frame: '+JSON.stringify(stage01));
 }
 await p.keyboard.press('Escape');
 await p.locator('#pause-screen').waitFor({state:'visible'});
 const paused=await p.evaluate(()=>visualMeter.counter);
 await p.waitForTimeout(450);
 assert.equal(await p.evaluate(()=>visualMeter.counter),paused,'paused WebGL renders');
 const reopens=[];
 if(!baseline) for(let i=0;i<20;i++){
  await p.locator('#btn-restart-stage').evaluate(button=>{window.lockVisualQaClock(14);button.click()});
  await p.locator('#hud').waitFor({state:'visible'});
  await p.waitForFunction(()=>window.visualQaClockReady());
  await p.keyboard.press('Escape');
  await p.locator('#pause-screen').waitFor({state:'visible'});
  reopens.push(await p.evaluate(()=>({...visualMeter.live})));
 }
 assert(reopens.every(a=>Object.keys(a).every(k=>a[k]===reopens[0][k])),JSON.stringify(reopens));
 await p.close();
 const layouts=[];
 if(!baseline) for(const [width,height] of [[1440,900],[390,844],[844,390]]){
  const q=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:width<1000});
  await bind(q);
  await q.goto(html.href);
  await q.locator('#lobby-screen').waitFor({state:'visible'});
  const placement=await q.evaluate(()=>{
   const zone={x:innerWidth*.38,y:innerHeight*.32,r:innerWidth*.62,b:innerHeight*.64};
   const footprints=[...document.querySelectorAll('#lobby-screen [data-cover]')].filter(n=>n.getClientRects().length && getComputedStyle(n).visibility==='visible')
    .map(n=>{const r=n.getBoundingClientRect();return {id:n.id||n.className,x:r.x,y:r.y,r:r.right,b:r.bottom,w:r.width,h:r.height}});
   return {footprints:footprints.length,overlaps:footprints.filter(f=>f.w>0&&f.h>0&&f.x<zone.r&&f.r>zone.x&&f.y<zone.b&&f.b>zone.y)};
  });
  assert(placement.footprints>1,'tests have no visible UI footprints');
  assert.deepEqual(placement.overlaps,[],'lobby covers hero at '+width+'×'+height);
  for(const sel of ['#btn-tourney','#btn-practice','.htab[data-tab="cats"]','.htab[data-tab="tracks"]']){
   await q.locator(sel).waitFor({state:'visible'});
   const r=await q.locator(sel).boundingBox();
   assert(r&&r.x>=-1&&r.y>=-1&&r.x+r.width<=width+1&&r.y+r.height<=height+1,sel+' clips viewport');
  }
  await q.locator('.htab[data-tab="tracks"]').click();
  await q.locator('#book-sheet').waitFor({state:'visible'});
  assert.equal(await q.locator('#track-cards button').count(),10,'star map lost a chapter');
  await q.keyboard.press('Escape');
  await q.locator('#book-cover').waitFor({state:'visible'});
  assert.equal(await q.evaluate(()=>document.activeElement?.dataset?.tab),'tracks','closing star map lost keyboard focus');
  await q.locator('.htab[data-tab="cats"]').click();
  await q.locator('#cat-grid button').first().waitFor({state:'visible'});
  assert.equal(await q.locator('#cat-grid button').count(),9);
  await q.locator('#book-close').click();
  await click(q,'#btn-practice');
  await q.locator('#hud').waitFor({state:'visible'});
  assert.match(await q.locator('#hud-mode').innerText(),/练习/);
  await q.keyboard.press('Escape');
  await click(q,'#btn-pause-lobby');
  await click(q,'#btn-tourney');
  await q.locator('#hud').waitFor({state:'visible'});
  assert.match(await q.locator('#hud-mode').innerText(),/冒险/);
  layouts.push({width,height,...placement});
  await q.close();
 }
 assert.deepEqual(errors,[]);
 assert.deepEqual(requests,[]);
 console.log(JSON.stringify({stage01,pausedDraws:0,restarts:reopens.length,resourceCounts:reopens[0],bytes,layouts,errors,requests}));
} finally {await browser.close()}
