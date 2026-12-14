// Optional integration check: node scripts/check-wave3-audio.mjs after npm run build.
// Same CHROME_PATH and PLAYWRIGHT_MODULE overrides as the layout QA; no game hooks.
import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

const mod = process.env.PLAYWRIGHT_MODULE || "playwright-core";
const {chromium} = await import(isAbsolute(mod) ? pathToFileURL(mod).href : mod);
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
try {
  const page = await browser.newPage({offline:true, viewport:{width:390,height:844}});
  const errors = [], net = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", m=>{if(m.type()==="error") errors.push(m.text());});
  page.on("request", r=>{if(/^https?:/.test(r.url())) net.push(r.url());});
  await page.addInitScript(() => {
    localStorage.setItem("roomba_raid_save_v1",JSON.stringify({selectedMap:"kitchen",bestStars:3}));
    if (location.hash === "#silent") {
      window.AudioContext = window.webkitAudioContext = undefined;
      return;
    }
    const real = window.AudioContext;
    const connect = AudioNode.prototype.connect;
    const start = AudioScheduledSourceNode.prototype.start;
    const setAt = AudioParam.prototype.setValueAtTime;
    const frequencies = new WeakMap();
    const timers = new Set();
    const later = window.setTimeout, cancel = window.clearTimeout;
    const probe = window.probe = {contexts:0,peakTimers:0, bass:[], jobs:()=>timers.size};
    // Sample actual floating point PCM just before the hardware destination.
    // A zero reference keeps that meter ticking after the game disconnects.
    let meter;
    window.AudioContext = class extends real {
      constructor(...args) {
        super(...args);
        probe.contexts++;
        meter = this.createAnalyser();
        meter.fftSize = 512;
        connect.call(meter,this.destination);
        const zero = this.createConstantSource();
        zero.offset.value = 0;
        zero.connect(meter);
        zero.start();
        const data = new Float32Array(meter.fftSize);
        probe.peak = () => {
          meter.getFloatTimeDomainData(data);
          let max = 0;
          for (const x of data) max = Math.max(max, Math.abs(x));
          return max;
        };
      }
    };
    AudioNode.prototype.connect = function (node, ...args) {
      return connect.call(this, node === this.context.destination ? meter : node, ...args);
    };
    AudioParam.prototype.setValueAtTime = function(value,...args) {
      frequencies.set(this,value);
      return setAt.call(this,value,...args);
    };
    AudioScheduledSourceNode.prototype.start = function(at,...args) {
      if(this.type === "triangle" && frequencies.get(this.frequency)<160) probe.bass.push(at);
      return start.call(this,at,...args);
    };
    window.setTimeout = (fn,ms,...args) => {
      if(ms!==25) return later(fn,ms,...args);
      const id=later(()=>{ timers.delete(id); fn(...args); },ms);
      timers.add(id);
      probe.peakTimers=Math.max(probe.peakTimers,timers.size);
      return id;
    };
    window.clearTimeout = id => { timers.delete(id); cancel(id); };
  });
  const url = new URL("../index.html?seed=1", import.meta.url);
  await page.goto(url.href);
  const click = id => page.locator("#" + id).click({timeout:5000});
  const listen = async () => {
    await page.waitForFunction(()=>window.probe.peak()>.00001,null,{timeout:3000});
    assert.equal(await page.evaluate(()=>window.probe.jobs()),1);
  };
  let quiet = 0;
  const silence = async () => {
    await page.waitForTimeout(85);
    const [peak,timers] = await page.evaluate(()=>[window.probe.peak(),window.probe.jobs()]);
    assert.deepEqual([peak,timers],[0,0],"silent boundary");
    quiet++;
  };
  const kitchen = async () => {
    await page.waitForFunction(()=>window.probe.bass.length>=3,null,{timeout:3500});
    const starts = await page.evaluate(()=>window.probe.bass.slice(0,3));
    for (const at of starts.slice(1)) {
      const span = (at-starts[0]) / (60/116/4);
      assert.ok(span>0 && Math.abs(span-Math.round(span))<1e-6, "expected kitchen 116 bpm: "+starts);
    }
  };
  for(let i=0; i<20; i++) {
    await click("btn-play");
    await listen();
    await click("btn-pause");
    await silence();
    await page.evaluate(()=>{window.probe.bass=[];});
    await click("btn-resume");
    await listen();
    if(i===0) await kitchen();
    await click("btn-mute");
    await silence();
    await click("btn-mute");
    await listen();
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pagehide")));
    await silence();
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow")));
    await listen();
    await click("btn-pause");
    await click("btn-quit-run");
    await click("btn-res-ad");
    await page.evaluate(()=>{window.probe.bass=[];});
    await click("ad-sim-done");
    await listen();
    if(i===0) await kitchen();
    await click("btn-pause");
    await click("btn-quit-run");
    await click("btn-res-lobby");
    await silence();
    if ((i+1)%5===0) console.log("Night cycles:",i+1);
  }
  const counts = await page.evaluate(()=>[window.probe.contexts,window.probe.peakTimers]);
  assert.deepEqual(counts,[1,1]);
  await page.goto(url.href.replace("seed=1","seed=3#silent"));
  await click("btn-play");
  await click("btn-pause");
  await click("btn-resume");
  assert(await page.locator("#hud").isVisible());
  assert.deepEqual(errors,[]);
  assert.deepEqual(net,[]);
  console.log({cycles:20, silentMeasurements:quiet, contexts:counts[0], peakTimers:counts[1],
    resumedBpm:116, revivedBpm:116, noBackend:"playable", requests:net.length, errors:errors.length});
} finally { await browser.close(); }
