// Real Web Audio engine, offline assets. Uses the same Playwright environment as verify:webgl.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM_EXECUTABLE_PATH || undefined,
  args:['--autoplay-policy=no-user-gesture-required'],
});
try {
  const page=await browser.newPage({offline:true});
  const errors=[], requests=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
  page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url());});
  const {outputFiles} = await build({
    bundle:true,format:'iife',globalName:'gameSound',write:false,
    entryPoints:[fileURLToPath(new URL('../src/audio.mjs',import.meta.url))],loader:{'.m4a':'dataurl'},
  });
  await page.evaluate(()=>{
    const Native=window.AudioContext;
    window.contexts=0;
    // Capture the sum of every compressor output, not just the latest one.
    window.AudioContext=class extends Native {
      constructor() {
        super();
        window.contexts++;
        this.monitor=this.createAnalyser();
        this.monitor.fftSize=256;
        this.monitor.connect(this.destination);
      }
    };
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(dest,...args) {
      return connect.call(this, dest===this.context.destination && this.context.monitor && this!==this.context.monitor
        ?this.context.monitor:dest,...args);
    };
  });
  await page.addScriptTag({content:outputFiles[0].text});
  const result = await page.evaluate(async()=>{
    const {sfx:s}=gameSound;
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const check=(ok,msg)=>{if(!ok)throw Error(msg);};
    s.playLobbyBgm();await s.ctx.resume();
    const peak=()=>{
      const samples=new Float32Array(256);
      s.ctx.monitor.getFloatTimeDomainData(samples);
      return Math.max(...samples.map(Math.abs));
    };
    s.startBgm(0);s.playBoost();
    let live=0;
    for(let i=0;i<10 && !live;i++){await wait(10);live=peak();}
    check(live>0,'audio tap never received PCM');
    let mutedReadings=0;
    const silent=async()=>{
      await wait(33);
      const p=peak();
      check(s.gameAudio.paused && s.lobbyAudio.paused,'a media element is still playing');
      check(!s.voices.size && p===0,'unexpected tail: '+p);
      mutedReadings++;
    };
    for(let i=0;i<20;i++){
      s.startBgm(i%10);
      s.updateSpeed(.8,{surfaceKind:'ice',vx:6,vz:3,routeTangent:{x:0,z:-1},grounded:true});
      s.playFinish();
      await wait(12);
      s.setMuted(true);await silent();
      s.setPaused(true);s.setMuted(false);await silent();s.setPaused(false);
      s.playWarp();window.dispatchEvent(new Event('pagehide'));await silent();
      window.dispatchEvent(new Event('pageshow'));
      s.playBoost();s.startBgm((i+1)%10);
      await wait(30);
      check(!s.voices.size && peak()===0,'previous motif bled into restart');
      check(s.lobbyAudio.paused,'lobby still playing');
      mutedReadings++;
    }
    const codec=s.gameAudio.canPlayType('audio/mp4; codecs="mp4a.40.2"');
    const mediaTime=s.gameAudio.currentTime;
    s.stopBgm();
    await s.ctx.close();
    return {contexts:window.contexts,mutedReadings,live,codec,mediaTime};
  });
  assert.equal(result.contexts,1);assert.equal(result.mutedReadings,80);

  // Use the browser's actual audio engine to compare time-domain transients.
  // A deterministic impulse/noise source makes the measurements reproducible.
  await page.evaluate(()=>{
    window.AudioContext=class extends OfflineAudioContext{
      constructor(){super(1,24000,48000);}
      resume(){return Promise.resolve();}
    };
  });
  const energy = await page.evaluate(async()=>{
    const Constructor=gameSound.sfx.constructor;
    const levels={};
    for (const k of ['wood','water','ice']) {
      levels[k]=[];
      for (const impact of [2,11]){
        const s=new Constructor();
        const original=Math.random;
        let seed=172;
        Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
        const realMedia=window.Audio;
        window.Audio=class { play(){return Promise.resolve();}pause(){} };
        s.startBgm(4);
        s.playLanding(k,impact);
        Math.random=original;
        window.Audio=realMedia;
        const wave=(await s.ctx.startRendering()).getChannelData(0);
        let energy=0,change=0;
        for (let i=1;i<wave.length;i++){
          energy+=wave[i]*wave[i];
          change+=(wave[i]-wave[i-1])**2;
        }
        levels[k].push({rms:Math.sqrt(energy/wave.length),brightness:Math.sqrt(change/energy)});
        s.stopBgm();
      }
    }
    return levels;
  });
  for (const [material,[light,heavy]] of Object.entries(energy)){
    assert(light.rms>0 && heavy.rms>light.rms*1.4,material+' impact levels too close');
  }
  assert(energy.wood[1].brightness < energy.water[1].brightness && energy.water[1].brightness < energy.ice[1].brightness);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result,energy,errors,requests}));
} finally {
  await browser.close();
}
