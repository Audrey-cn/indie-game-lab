// Offline checks of the same input, tick, recovery and chute code used by the standalone build.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { CATS, TRACKS } from '../src/config.mjs';
import * as runtime from '../src/course-runtime.mjs';
import * as director from '../src/director.mjs';
import * as portal from '../src/portal-runtime.mjs';
import * as fall from '../src/fall-feedback.mjs';
import { getChuteFrame, getRouteRibbonRows, nearestRouteSurface } from '../src/course-math.mjs';
import { disposeCourseSceneResources } from '../src/v3-worlds.mjs';

const source = readFileSync(new URL('../src/main.mjs',import.meta.url),'utf8');
const extract = (a,b) => {
  const start=source.indexOf(a), end=source.indexOf(b,start+a.length);
  assert(start>=0 && end>start,a);
  return source.slice(start,end);
};
const noop=()=>{};
const neutral=()=>({keys:new Set(), ix:0, iz:0, mouseAccX:0, mouseAccZ:0});
const ball=()=>({r:.62,x:0,y:.62,z:0,vx:0,vy:0,vz:-6,grounded:true,boostFlash:0,popTimer:0});
const close=(a,b,tol=1e-7)=>assert(Math.abs(a-b)<=tol,a+' != '+b);
function harness() {
  const state={phase:'playing',ball:ball(),elapsed:0,timeLeft:200,urgentLastSec:10,
    director:director.createDirector(),input:neutral(),track:TRACKS[0]};
  const counts={draws:0,steps:0};
  const ctx=vm.createContext({
    state, ...runtime, ...director, ...portal, ...fall,
    lastTs:0, gyroEnabled:false, gyroTiltX:0, gyroTiltZ:0, camera:{aspect:1.5},
    requestAnimationFrame:()=>1, composer:{render(){counts.draws++;}},
    sfx:{playBoost:noop}, syncHud:noop, updateVisuals:noop, finishStage(){state.phase='ended';},
    trackRoot:null, dynamicMeshes:{gears:[],hammers:[],mushrooms:[],stars:[]}, lobbyShowcaseRig:null,
  });
  vm.runInContext(extract('// ===== DETERMINISTIC 3D SURFACE QUERY','function triggerBubblePop(')
    + extract('function tick(ts)','function updateVisuals(dt)'),ctx);
  return {ctx,state,counts};
}

test('actual first and subsequent chute frames use the same lateral signal for all devices',()=>{
  const outputs=[];
  for (const device of ['KeyD','ArrowRight','touch','gyro','mouse']) {
    const {ctx,state}=harness(),c=state.track.chutes[0],p=c.points[0],b=state.ball;
    Object.assign(b,p,{y:p.y+b.r});
    if(device==='touch')state.input.ix=1;
    else if(device==='gyro'){ctx.gyroEnabled=true;ctx.gyroTiltX=18;}
    else if(device!=='mouse')state.input.keys.add(device);
    for(let i=0;i<6000;i++){
      if(device==='mouse')state.input.mouseAccX=18;
      ctx.updatePhysics(1/120);
      if(!i)assert(b.chuteRide && b.chuteRide.steer>0,'no steering on capture: '+device);
      if(!b.chuteRide)break;
    }
    assert.equal(b.chuteRide,null);
    outputs.push([b.x,b.z]);
  }
  for(const out of outputs)assert.deepEqual(out,outputs[0]);
  const empty=neutral();empty.keys.add('ArrowLeft'); empty.ix=1;
  assert.equal(runtime.sampleDrive(empty).lateralInput,0);
});

test('all 20 authored chutes: left/right land on opposite sides of a supported mouth; neutral stays centered',()=>{
  let rides=0;
  for(const track of TRACKS)for(const chute of track.chutes)for(const hz of [25,60,120]){
    const p=getChuteFrame(chute,1),offsets=[];
    for(const side of [-1,0,1]){
      const b=ball(); Object.assign(b,chute.points[0]); b.y+=b.r;
      const ride=runtime.captureChute(b,chute);
      for(let i=0;i<hz*60&&b.chuteRide;i++) runtime.advanceChute(b,ride,1/hz,side);
      assert.equal(b.chuteRide,null);
      const sideOffset=(b.x-p.x)*-p.tz+(b.z-p.z)*p.tx;
      offsets.push(sideOffset);
      close(b.vx,p.tx*ride.speed);close(b.vz,p.tz*ride.speed);
      const deck=nearestRouteSurface(track.routes,b.x,b.z,p.y+.15);
      assert(deck && Math.abs(deck.y-p.y)<.1,track.id+' unsupported '+chute.id+' '+side);
      rides++;
    }
    close(offsets[1],0);
    assert(offsets[0]<-.30 && offsets[2]>.30,track.id+' no exit choice '+offsets);
  }
  assert.equal(rides,180);
});

test('actual widths, clipped inner edges and sphere radius drive smooth grip, not a hard width cutoff',()=>{
  const b=ball();
  const val=(halfWidth,lateral=0,kind='wood',other={})=>runtime.bridgeAssist(b,{route:{},halfWidth,lateral,kind,...other});
  assert.equal(val(4),0);
  assert(val(1.55)>0 && val(1.55)<val(1.55,.6));
  assert(val(1.55,.6)===val(1.55,-.6));
  assert(val(2,-.5,'wood',{leftWidth:1.15,rightWidth:2})>val(2,.5,'wood',{leftWidth:1.15,rightWidth:2}));
  assert.equal(val(1.5,.6,'ice'),0);
  assert.equal(val(1.5,.6,'ice_ramp'),0);
  let active=0, count=0;
  for (const tr of TRACKS)for(const route of tr.routes){
    const rows=getRouteRibbonRows(route);
    rows.halfWidths.forEach((halfWidth,i)=>{
      const assist=runtime.bridgeAssist(b,{route,halfWidth,kind:route.kind,lateral:0,leftWidth:rows.leftWidths[i],rightWidth:rows.rightWidths[i]});
      assert(assist>=0 && assist<=1);
      count++; if(assist>0)active++;
    });
  }
  assert(active>0 && active<count); console.log('Bridge assistance at center:',active,'/',count);
  const roll=(halfWidth,kind='wood')=>{
    const q={...ball(),vx:2};
    runtime.integrateRollingMotion(q,{route:{},kind,halfWidth,lateral:.45},0,-18,1/60);
    return q.vx;
  };
  assert(roll(1.5)<roll(4)); close(roll(1.5,'ice'),roll(4,'ice'));
});

test('only an actual turn followed by an active straight exit earns one bounded release',()=>{
  for(const trial of ['straight','coast','release','hold']){
    const b=ball();
    for(let i=0;i<25;i++){
      const a=trial==='straight'?0:i*.012;
      b.vx=6*Math.sin(a); b.vz=-6*Math.cos(a);
      runtime.cornerRelease(b,{route:{},tx:b.vx/6,tz:b.vz/6},{lateralInput:.6,forwardInput:.8},1/60);
    }
    const input={lateralInput:trial==='hold'?.8:0,forwardInput:trial==='coast'?0:1};
    const deck={route:{},tx:b.vx/6,tz:b.vz/6};
    for(let i=0;i<60;i++)runtime.cornerRelease(b,deck,input,1/60);
    const speed=Math.hypot(b.vx,b.vz);
    if(trial==='release')assert(speed>6.25&&speed<6.8,'bonus missing or stacked');
    else close(speed,6);
  }
});

test('25 / 60 / 120 Hz deliver identical fixed physics and input-relative steering; stalled frames charge wall time',()=>{
  const runs=[];
  for(const hz of [25,60,120]){
    const {ctx,state,counts}=harness();
    state.input.keys.add('KeyW');state.input.keys.add('KeyQ');
    state.cat=CATS[0];
    state.track={platforms:[{x:0,y:0,z:0,w:80,d:80,kind:'wood'}],gears:[],props:[],boosts:[],
      checkpoints:[], finish:{x:35,y:0,z:35}};
    const physics=ctx.updatePhysics;
    ctx.updatePhysics=dt=>{ counts.steps++; physics(dt); };
    for(let i=1;i<=hz*3;i++)ctx.tick(i*1000/hz);
    close(state.elapsed,3);close(state.timeLeft,197);
    assert.equal(counts.draws,hz*3);
    assert(state.ball.grounded && state.ball.surfaceKind==='wood');
    runs.push([counts.steps,state.ball.x,state.ball.z,state.viewYaw]);
    const before=counts.steps;
    ctx.tick(4000);close(state.timeLeft,196);
    assert(counts.steps-before<=30,'unbounded catchup after stall');
  }
  assert(runs[0][0]>=180 && Math.abs(runs[0][1])>.5);
  assert.deepEqual(runs[0],runs[1]);assert.deepEqual(runs[0],runs[2]);
  console.log('Fixed clock: steps, X, Z, yaw',runs);
});

test('paused frames do not touch controls, clocks or postprocessing',()=>{
  const {ctx,state,counts}=harness();
  state.phase='paused';
  ctx.updatePhysics=()=>assert.fail('motion during pause');
  ctx.tick(5000);ctx.tick(14000);
  assert.equal(counts.draws,0);assert.equal(state.elapsed,0);assert.equal(state.timeLeft,200);
});

test('water recall announces the actual checkpoint, rises slightly, and gives steering back gradually',()=>{
  const b=ball(),cp={x:8,y:2,z:-5};
  fall.beginFallRecovery(b,{type:'water',y:0});
  const hint=fall.recoveryCue(b,cp,0);
  assert(hint.includes('↗') && hint.includes('9 m'));
  fall.advanceFallRecovery(b,.75,cp);
  fall.advanceFallRecovery(b,.30,cp);
  assert(b.y>1.65);
  fall.advanceFallRecovery(b,.31,cp);
  close(b.x,cp.x);close(b.z,cp.z);close(b.y,cp.y+b.r+.06);
  assert.equal(fall.recoveryCue(b,cp,0),'');
  const gains=Array.from({length:15},()=>fall.recoveryInputGain(b,1/60));
  assert(gains[0]<.1 && gains.at(-1)===1 && gains.every((x,i)=>!i||x>=gains[i-1]));
});

test('stage disposal includes individuals, arrays and points but not borrowed template resources',()=>{
  const root=new THREE.Group(),model=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({map:new THREE.Texture()}));
  const clone=model.clone();clone.material=clone.material.clone();
  const deck=new THREE.Mesh(new THREE.BoxGeometry(),[new THREE.MeshBasicMaterial({map:new THREE.Texture()}),clone.material]);
  const petals=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial());
  root.add(clone,deck,petals);
  const owned=[clone.material,deck.geometry,deck.material[0],deck.material[0].map,petals.geometry,petals.material];
  const borrowed=[model.material,model.geometry,model.material.map];
  const counts=new Map([...owned,...borrowed].map(x=>[x,0]));
  for(const r of counts.keys())r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));
  const dynamic={};
  for(let i=0;i<2;i++)disposeCourseSceneResources(dynamic,root,{cat:{scene:model}});
  for(const r of owned)assert.equal(counts.get(r),1,r.type);
  for(const r of borrowed)assert.equal(counts.get(r),0,r.type);
});

test('landing reticle follows the saved checkpoint and is hidden after recall or a manual reset', async()=>{
  const { updateLandingPreview }=await import('../src/fall-effects.mjs');
  const root=new THREE.Group(), cp={x:4,y:2,z:-3}, b=ball();
  begin();
  function begin(){fall.beginFallRecovery(b,{type:'water',y:0});}
  const marker=updateLandingPreview(root,null,b,cp);
  assert(marker.visible && marker.parent===root);
  close(marker.position.x,cp.x); close(marker.position.z,cp.z);
  assert(marker.position.y>cp.y && marker.position.y<cp.y+.2);
  fall.advanceFallRecovery(b,2,cp);
  updateLandingPreview(root,marker,b,cp);
  assert(!marker.visible);
  begin(); cp.x=10;
  assert.equal(updateLandingPreview(root,marker,b,cp),marker);
  close(marker.position.x,10);
  b.fallRecovery=null;
  updateLandingPreview(root,marker,b,cp);
  assert(!marker.visible && root.children.length===1);
});

test('delayed kitty replacement releases detached fallback and instance materials, never its template or shared face', async (t)=>{
  await import('./verify-assets.mjs');
  const { createKittyBall } = await import('../src/cel-builder.mjs');
  const old = globalThis.document;
  t.after(()=>{ if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  globalThis.document = {createElement:()=>({getContext:()=>new Proxy({},{get:()=>noop})})};
  const rig=createKittyBall(CATS[0]), [body,head]=rig.kitty.children;
  const model=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({map:new THREE.Texture()}));
  const instance=model.clone(), cache={cat:{scene:model}};
  rig.mountExternalModel(instance);
  assert(!body.parent && instance.parent===rig.kitty);
  assert.notEqual(instance.material,model.material);
  const own=[body.geometry,head.material,instance.material,rig.bubbleMesh.geometry,rig.shadow.material];
  const borrowed=[head.material.map,body.children[0].material,model.geometry,model.material,model.material.map];
  const counts=new Map([...own,...borrowed].map(r=>[r,0]));
  for(const r of counts.keys())r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));
  rig.dispose(cache); rig.dispose(cache);
  for(const r of own)assert.equal(counts.get(r),1,r.type);
  for(const r of borrowed)assert.equal(counts.get(r),0,r.type);
  const oldRig=createKittyBall(CATS[0]);
  oldRig.dispose(cache);
  oldRig.mountExternalModel(model.clone());
  assert.equal(oldRig.isExternal(),false);
});
