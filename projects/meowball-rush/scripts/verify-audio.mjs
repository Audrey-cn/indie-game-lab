import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/audio.mjs', import.meta.url),'utf8')
  .replace(/^import (\w+) from "([^"]+)";/gm, 'const $1="$2";')
  .replace('export const sfx =', 'globalThis.sfx =');
function studio(backend=true) {
  let contexts=0; const media=[], raf=new Map(), events={}, notes=[], filters=[];
  class Audio {
    constructor() { this.currentTime=0;this.paused=true;media.push(this); }
    play() { this.paused=false;return Promise.resolve(); }
    pause() { this.paused=true; }
  }
  const param = () => ({value:0,setValueAtTime(n){this.value=n;},cancelScheduledValues(){},
    linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},setTargetAtTime(){}});
  const node = () => ({gain:param(),frequency:param(),start(t){this.when=t;},
    stop(t){this.until=t;},connect(){},disconnect(){this.cut=true;}});
  class Context {
    constructor() {contexts++;this.sampleRate=2000;this.currentTime=0;this.state='running';}
    createGain=node;
    createConvolver=node;
    createOscillator(){const n=node();notes.push(n);return n;}
    createBiquadFilter(){const n=node();filters.push(n);return n;}
    createDynamicsCompressor(){return {...node(),threshold:param(),ratio:param()};}
    createBufferSource(){const n=node();notes.push(n);return n;}
    createBuffer(c,n){return {getChannelData:()=>new Float32Array(n)};}
  }
  let id=0;
  const listen=(name,fn)=>{events[name]=fn;};
  const ctx=vm.createContext({
    performance:{now:()=>0},Audio,document:{hidden:false,addEventListener:listen},
    window:{AudioContext:backend ? Context : undefined, addEventListener:listen},
    requestAnimationFrame:f=>{raf.set(++id,f);return id;},cancelAnimationFrame:i=>raf.delete(i)
  });
  vm.runInContext(source,ctx);
  return {s:ctx.sfx,contexts:()=>contexts,notes,filters,media,raf,events,document:ctx.document};
}

const ball=(kind='wood',slip=0)=>({surfaceKind:kind,grounded:true,vx:slip,vz:-6,routeTangent:{x:0,z:-1}});
test('all biomes follow the theme media clock; missed beats do not burst or repeat',()=>{
  const samples=[];
  for (const id of [0,4,8]) {
    const {s,notes}=studio();
    s.startBgm(id);
    s.updateSpeed(.25); // first accent
    assert(notes.length>0);
    const count=notes.length;
    samples.push(notes.map(n=>[n.type,n.frequency.value,n.until]));
    for (let i=0;i<20;i++)s.updateSpeed(.25);
    assert.equal(notes.length,count);
    s.ctx.currentTime=65;
    s.gameAudio.currentTime=60/130*80;
    s.updateSpeed(.25);
    assert.equal(notes.length,count*2,'one current accent, no catch-up queue');
  }
  assert.equal(new Set(samples.map(x=>JSON.stringify(x))).size,3);
});

test('surface spectrum, slip, airborne silence and landing envelope follow physical state',()=>{
  const scan=(kind,slip,airborne=false)=>{
    const {s,filters}=studio();
    s.startBgm(4);
    s.updateSpeed(.7,{...ball(kind,slip),grounded:!airborne});
    return filters.map(f=>[f.type,f.frequency.value]);
  };
  const distinct=['water','wood','ice'].map(k=>JSON.stringify(scan(k,0)));
  assert.equal(new Set(distinct).size,3);
  assert.deepEqual(scan('ice',7,true),[]);
  assert.notDeepEqual(scan('ice',7),scan('ice',0));
  const land=(kind,v)=>{
    const {s,notes}=studio();
    s.startBgm(1); s.playLanding(kind,v);
    return notes.map(n=>[n.type,n.frequency.value,n.until]);
  };
  assert.deepEqual(land('wood',0),[]);
  assert.deepEqual(land('wood',undefined),[]);
  assert.notDeepEqual(land('wood',2),land('wood',12));
  assert.notDeepEqual(land('ice',6),land('wood',6));
  assert.notDeepEqual(land('water',6),land('wood',6));
});

test('20 mute/background/pause/restart loops: no active tail, leaked fade, or late source',()=>{
  const {s,raf,notes,contexts,media,events,document}=studio();
  s.playLobbyBgm();
  for(let i=0;i<20;i++){
    s.startBgm(i%10);
    s.updateSpeed(.68,ball('ice',5));s.playFinish();
    const old=notes.slice(-4);
    s.startBgm(4);
    assert(old.every(n=>n.cut || n.until<=s.ctx.currentTime));
    assert(raf.size<=1);
    s.playWarp();s.setMuted(true);
    function silence(){
      assert(media.every(m=>m.paused && m.volume===0));
      assert.equal(raf.size,0);
      const count=notes.length;
      s.playBoost();s.playLanding('ice',9);s.updateSpeed(1,ball('wood'));
      assert.equal(notes.length,count);
      assert.equal(s.voices.size,0);
    }
    silence();
    s.setPaused(true);s.setMuted(false);silence();
    s.setPaused(false);
    assert(!s.gameAudio.paused && s.lobbyAudio.paused);
    s.playFinish();events.pagehide();silence();
    document.hidden=true;events.visibilitychange();events.pageshow();silence();
    document.hidden=false;events.visibilitychange();
    assert(!s.gameAudio.paused && s.lobbyAudio.paused);
  }
  assert.equal(contexts(),1);assert.equal(media.length,2);
});

test('music and controls remain usable without WebAudio',()=>{
  const {s,events}=studio(false);
  s.startBgm(8);s.playWarp();s.updateSpeed(.8,ball('water',3));s.playLanding('wood',6);
  s.setMuted(true);s.playLobbyBgm();assert(s.lobbyAudio.paused);
  events.pagehide();s.setMuted(false);assert(s.lobbyAudio.paused);
  events.pageshow();assert(!s.lobbyAudio.paused);
  assert.equal(s.ctx,null);
});
