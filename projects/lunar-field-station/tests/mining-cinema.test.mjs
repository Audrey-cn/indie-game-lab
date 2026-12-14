import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createLunarActionCamera } from "../src/ui/lunar-action-camera.mjs";
import { createLunarMusic } from "../src/audio/lunar-music.mjs";
import { createExpeditionAudio } from "../src/audio/lunar-audio.mjs";
import { createLunarRover } from "../src/world/lunar-rover.mjs";
import { makeMineralStyle } from "../src/world/lunar-mineral-styles.mjs";
import { createBore, createMiningEffects } from "../src/world/lunar-mining.mjs";
import { resolveOreContacts } from "../src/simulation/lunar-collision.mjs";

// Real geometry and transforms; only canvas texture rasterization is mocked.
function fixture(build) {
  const image = (w,h) => ({data:new Uint8ClampedArray(w*h*4)});
  const ctx = new Proxy({
    getImageData:(x,y,w,h)=>image(w,h), createImageData:image,
    createLinearGradient:()=>({addColorStop(){}}), createRadialGradient:()=>({addColorStop(){}}),
  },{get:(t,k)=>t[k]??(()=>{})});
  globalThis.document = {createElement:()=>({getContext:()=>ctx})};
  globalThis.ImageData = class {};
  try { return build(); } finally { delete globalThis.document; delete globalThis.ImageData; }
}

test("load compresses the chassis before boom travel; the sample jaws engage and release at the cup", () => {
  const rig=fixture(createLunarRover), {rover}=rig;
  const shell=rover.getObjectByName("sprung-chassis"), wrist=rover.getObjectByName("sampler-wrist");
  const loads=Array(6).fill(1), target=new THREE.Vector3(.28,.76,-1.44);
  const from=wrist.position.clone();
  for(let i=0;i<5;i++){
    rig.updateSuspension(loads,1/60,0,true,false,true);
    rig.updateSampler(1/60,{target,active:true,progress:i/204});
  }
  assert.ok(shell.position.y < -.004 && wrist.position.distanceTo(from)<.05);
  const spindle=rover.getObjectByName("sampling-spindle");
  for(let i=5;i<56;i++) rig.updateSampler(1/60,{target,active:true,progress:i/204});
  assert.notEqual(spindle.rotation.y,0,"pre-spin before contact");
  for(let i=56;i<196;i++) rig.updateSampler(1/60,{target,active:true,progress:i/204});
  const jaws=rover.getObjectByName("core-retention-jaws");
  assert.equal(jaws.visible,true);
  for(let i=0;i<210;i++) rig.updateSampler(1/60,{delivering:true});
  const tip=rig.getSamplerTip(), cup=rig.getSamplerStorage();
  assert.ok(Math.hypot(tip.x-cup.x,tip.z-cup.z)<.055 && Math.abs(tip.y-cup.y)<.18);
  rig.resetSampler();
  assert.equal(jaws.visible,false);
  assert.equal(spindle.rotation.y,0);
  assert.ok(rover.position.equals(new THREE.Vector3()));
});

test("loaded cutter stays on the bore axis across coarse and fine frames while hydraulic stroke varies", () => {
  const rig=fixture(createLunarRover);
  const piston=rig.rover.getObjectByName("sampler-feed-piston");
  for(const dt of [1/120,1/30,.065]) {
    rig.resetSampler();
    const target=new THREE.Vector3(.29,.76,-1.4);
    for(let t=0;t<3;t+=dt) rig.updateSampler(dt,{active:true,progress:.58,target});
    const stroke=[];
    for(let i=0;i<12;i++) {
      rig.updateSampler(dt,{active:true,progress:.58,target});
      const tip=rig.getSamplerTip();
      assert.ok(Math.hypot(tip.x-target.x,tip.z-target.z)<.01);
      assert.ok(Math.abs(tip.y-target.y)<.12 && tip.y<target.y);
      stroke.push(piston.scale.y);
    }
    assert.ok(Math.max(...stroke)-Math.min(...stroke)>.001);
  }
});

test("fractures are site-specific, irreversible until reset, and leave cooling grounded roots and scree", () => {
  const scene=new THREE.Scene();
  const crystalFieldGroup=new THREE.Group();
  scene.add(crystalFieldGroup);
  for(let idx=0;idx<5;idx++) {
    const marker=new THREE.Group(), specimen=new THREE.Group();
    crystalFieldGroup.add(marker); marker.add(specimen);
    const material=new THREE.MeshPhysicalMaterial({vertexColors:true});
    const edge=new THREE.ShaderMaterial();
    const style=makeMineralStyle(idx,(x,y)=>Math.abs(Math.sin(3*x+5*y)));
    const shards=style.shards.map(({geometry,x,z,size})=>{
      const shard=new THREE.Mesh(geometry,material);
      shard.position.set(x,.08+size*.319,z);
      shard.scale.setScalar(size);
      specimen.add(shard);
      return shard;
    });
    const bore=createBore(crystalFieldGroup,material,edge,new THREE.Vector3(0,.75,0),()=>.75,
      {marker,shards,tint:style.tint,height:()=>0});
    const spire=specimen.children[0];
    const initial=spire.scale.y;
    bore.record(.57,"precision");
    bore.update(.1,false,true);
    assert.ok(bore.fracture>0 && spire.scale.y < initial && spire.visible);
    const partial=bore.fracture;
    bore.record(0,"precision");
    bore.update(.4,false,false);
    assert.equal(bore.fracture,partial);
    bore.update(.02,true,false);
    assert.equal(spire.visible,false);
    assert.equal(bore.residue.visible,true);
    const root=bore.residue.getObjectByName("cleaved-roots");
    const spill=bore.residue.getObjectByName("spent-talus");
    assert.ok(root.material.emissiveIntensity>0 && spill.isInstancedMesh && spill.count>=20);
    assert.ok(bore.residue.getObjectByName("core-socket"));
    for(let j=0;j<90;j++) bore.update(.1,true,false);
    assert.equal(root.material.emissiveIntensity,0);
    assert.ok(crystalFieldGroup.getObjectById(root.id));
    bore.reset();
    assert.equal(bore.radius,0); assert.equal(spire.scale.y,initial);
    assert.equal(spire.visible,true); assert.equal(bore.residue.visible,false);
  }
});

test("segment failure ejects discrete fragments in lunar gravity; replay clears particles",()=>{
  const scene=new THREE.Scene();
  const mining=fixture(()=>createMiningEffects(scene,()=>0));
  mining.shed(new THREE.Vector3(.1,.7,.1),1,0x84bbcf);
  mining.update(.02);
  const inst=scene.getObjectByName("cutting-chips");
  assert.ok(inst.count>=4);
  const ys=[];
  for(let i=0;i<3;i++){
    mining.update(.05);
    const m=new THREE.Matrix4();
    inst.getMatrixAt(0,m);
    ys.push(m.elements[13]);
  }
  assert.ok(Math.abs((ys[2]-2*ys[1]+ys[0])/.0025+1.62)<.002);
  mining.reset(); assert.equal(inst.count,0);
});

function actionRig() {
  const rover=new THREE.Group();
  const cam=createLunarActionCamera({height:()=>0,blocked:()=>false,reducedMotion:{matches:false}});
  const action={kind:"sample",key:"sample:0",subject:new THREE.Vector3(0,.9,-1.5),axisTarget:new THREE.Vector3(0,.65,-1.6),resistance:.9};
  let t=0;
  function frame(o={}) {
    const targetPosition=new THREE.Vector3(1,2,5),targetFocus=new THREE.Vector3(0,.8,-2);
    return {...cam.apply({rover,targetPosition,targetFocus,action,speed:0,dt:.05,time:t+=.05,baseFov:45,aspect:1.6,...o}),targetPosition,targetFocus};
  }
  return {frame,cam};
}
test("low sample composition includes the axle, with tiny cutting shake; released framing resets for the same ore",()=>{
  const {frame}=actionRig();
  for(let i=0;i<36;i++) frame();
  const f=frame(), g=frame();
  assert.ok(f.mix>.98 && f.targetPosition.y<1.42 && f.targetPosition.y>.68);
  assert.ok(f.targetFocus.z>-1.37 && f.targetFocus.z<-.75);
  assert.ok(g.targetFocus.distanceTo(f.targetFocus)>.00002 && g.targetFocus.distanceTo(f.targetFocus)<.02);
  for(let i=0;i<10;i++) frame({action:null});
  assert.ok(frame().mix<.1);
});
test("driving, manual look and explicit cancel break the shot without a rebound while still stowing",()=>{
  for(const interrupt of ["driving","looking","cancel"]) {
    const {cam,frame}=actionRig();
    for(let i=0;i<20;i++) frame();
    if(interrupt==="cancel") cam.cancel();
    assert.equal(frame({[interrupt]:true}).detail,null);
    assert.equal(frame().mix,0);
    for(let i=0;i<12;i++) frame({action:null});
    for(let i=0;i<22;i++) frame();
    assert.equal(cam.detail,"sample:0");
  }
});

function fakeAudio() {
  const nodes=[];
  const parameter=()=>({value:0, setTargetAtTime(v){this.value=v},setValueAtTime(v){this.value=v},
    linearRampToValueAtTime(v){this.value=v},exponentialRampToValueAtTime(v){this.value=v},cancelScheduledValues(){}});
  const node=()=>({gain:parameter(),frequency:parameter(),delayTime:parameter(),detune:parameter(),Q:parameter(),
    connect(n){return n},disconnect(){},start(){this.started=true},stop(){this.stopped=true}});
  const context={currentTime:0,createGain:node,createDelay:node,createBiquadFilter:node,
    createOscillator:()=>{const o=node();nodes.push(o);return o;}};
  return {context,bus:node(),nodes};
}
test("procedural layers crossfade, confirm only once, and stop every oscillator across mute or pause",()=>{
  const {context,bus,nodes}=fakeAudio(), music=createLunarMusic(context,bus);
  music.drive(true,false,0);
  const pad=nodes.length;
  assert.ok(pad>=6);
  music.drive(true,true,1,true,{earth:0,stored:0});
  assert.ok(music.inspect().pulse>0);
  music.drive(true,false,1.4,false,{earth:1,stored:1});
  assert.ok(music.inspect().strings>0);
  assert.equal(music.inspect().pulse,0);
  const cue=nodes.length;
  assert.ok(cue>=pad+3);
  music.drive(true,false,1.6,false,{earth:1,stored:1});
  assert.equal(nodes.length,cue);
  music.setEnabled(false,1.8);
  assert.ok(nodes.every(o=>o.stopped));
  music.setEnabled(true,1.9);
  assert.equal(nodes.length,cue+pad,"no stale completion");
  music.drive(false,false,2);
  assert.ok(nodes.every(o=>o.stopped));
});
test("missing WebAudio does not block controls",async()=>{
  globalThis.window={};
  try {
    const audio=createExpeditionAudio();
    assert.equal(await audio.unlock(),false);
    audio.drive({active:true,scan:true}); audio.cue("sample");
    assert.equal(audio.running,false);
  } finally { delete globalThis.window; }
});


test("mined sites let the rover drive over roots without removing adjacent fixtures or shifting their indices", () => {
  const ore = {x: 0, z: -1.2, radius: 0.375, oreBit: 1};
  const post = {x: 4, z: -1.2, radius: 0.26};
  const drive = (x, mask) => {
    const state = {x, z: 0, vx: 0, vz: -1, mask, oreContact: -1, oreImpactSpeed: 0};
    resolveOreContacts(state, [ore, post], 1, 0);
    return state;
  };
  assert.equal(drive(0, 0).oreContact, 0);
  assert.equal(drive(0, 2).oreContact, 0);
  assert.equal(drive(0, 1).oreContact, -1);
  assert.equal(drive(0, 1).vz, -1);
  assert.equal(drive(4, 1).oreContact, 1);
});
