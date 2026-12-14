// Verify production build wiring (audio module tests separately assert exact PCM).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium }=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH||undefined,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const html=new URL('../index.html',import.meta.url).href;
const errors=[],requests=[];
try {
 const p=await browser.newPage({viewport:{width:384,height:240}});
 p.setDefaultTimeout(60_000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
 await p.addInitScript(()=>{
   const Native=window.AudioContext;
   const Media=window.Audio;
   window.monitoredMedia=[];
   window.Audio=function(...args) {
     const el=new Media(...args);monitoredMedia.push(el);return el;
   };
   const contexts=window.monitoredAudio=[];
   window.AudioContext=class extends Native {
     constructor(...args) {
       super(...args);
       const monitor=this.createAnalyser();
       monitor.fftSize=512;
       monitor.connect(this.destination);
       this.waveTestMonitor=monitor;
       contexts.push(this);
     }
   };
   const orig=AudioNode.prototype.connect;
   AudioNode.prototype.connect=function(dest,...args) {
     return orig.call(this,dest===this.context.destination && this.context.waveTestMonitor && this!==this.context.waveTestMonitor
       ? this.context.waveTestMonitor:dest,...args);
   };
   let hidden=false;
   Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
   window.applyTestVisibility=v=>{hidden=v; document.dispatchEvent(new Event('visibilitychange'))};
 });
 await p.goto(html);
 const click=selector=>p.locator(selector).evaluate(n=>n.click());
 await p.locator('#btn-tourney').click(); // real user gesture for audio unlock
 const peak=()=>p.evaluate(()=>Math.max(0,...monitoredAudio.map(ctx=>{
   const a=new Float32Array(512);
   ctx.waveTestMonitor.getFloatTimeDomainData(a);
   return a.reduce((max,v)=>Math.max(max,Math.abs(v)),0);
 })));
 assert(await p.waitForFunction(()=>monitoredAudio.some(ctx=>{
   const a=new Float32Array(512);ctx.waveTestMonitor.getFloatTimeDomainData(a);return a.some(v=>Math.abs(v)>.0001)
 })), 'gameplay never produced an audible signal');
 let checked=0;
 const silence=async(label)=>{
   await p.waitForTimeout(54);
   assert.equal(await peak(),0,label+' emitted sound after lifecycle transition');
   assert(await p.evaluate(()=>monitoredMedia.length===2 && monitoredMedia.every(el=>el.paused && el.volume===0)),
     label+' did not silence the embedded music');
   checked++;
 };
 for(let i=0;i<20;i++){
   await click('#btn-mute'); await silence('muted');
   await click('#btn-mute');
   await p.keyboard.press('Escape'); await p.locator('#pause-screen').waitFor({state:'visible'});
   await silence('paused');
   await click('#btn-resume');
   await p.evaluate(()=>window.applyTestVisibility(true));
   await p.locator('#pause-screen').waitFor({state:'visible'});
   await silence('hidden');
   await p.evaluate(()=>window.applyTestVisibility(false));
   await silence('foreground while still paused');
   await click('#btn-restart-stage');
   await p.locator('#hud').waitFor({state:'visible'});
 }
 assert.equal(await p.evaluate(()=>monitoredAudio.length),1);
 await p.close(); // stop the first WebGL context before opening a second renderer
 const noAudio=await browser.newPage({viewport:{width:384,height:240}});
 noAudio.setDefaultTimeout(60_000);
 noAudio.on('pageerror',e=>errors.push(e.message));
 noAudio.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await noAudio.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
 await noAudio.addInitScript(()=>{delete window.AudioContext;delete window.webkitAudioContext});
 await noAudio.goto(html);
 await noAudio.locator('#btn-tourney').click();
 await noAudio.keyboard.down('ArrowUp');
 await noAudio.waitForFunction(()=>parseInt(document.getElementById('hud-speed').textContent,10)>0);
 await noAudio.keyboard.up('ArrowUp');
 assert.deepEqual(errors,[]); assert.deepEqual(requests,[]);
 console.log(JSON.stringify({loops:20,zeroSignalChecks:checked,contexts:1,noWebAudio:'playable',errors,requests}));
} finally { await browser.close() }
