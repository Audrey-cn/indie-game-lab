import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { buildTrackTable, RACE_MAPS } from "../src/rendering/lunar-race-track.mjs";
import { createRaceMotion } from "../src/rendering/lunar-race-motion.mjs";

const track = buildTrackTable(RACE_MAPS.find(m => m.antiGravRange));
function rig(speed = 25, dist = 0) {
  const root = new THREE.Group();
  const motion = createRaceMotion(root);
  const input = { speed, dist, lat: 0, yaw: 0, grounded: true, turn: 0 };
  const tick = (time = 1/60) => motion.update(time, track, input, []);
  return { root, motion, input, tick, mesh: root.children[0] };
}

test("chase optics follow speed, add a damped pulse and settle without a permanent camera kick", () => {
  const { input, tick } = rig(10);
  const settle = () => { for(let n=0;n<180;n++) tick(); return { ...tick() }; };
  const slow = settle();
  input.speed=34;
  const cruise = settle();
  input.nitro=true;
  const warm = tick().fov;
  const boost = settle();
  input.pulse=true;
  const pulse = settle();
  assert.ok(slow.fov < cruise.fov && cruise.fov < warm && warm < boost.fov && boost.fov < pulse.fov);
  assert.ok(warm-cruise.fov<2 && pulse.fov<68);
  input.nitro=input.pulse=false;
  input.turn=0.09;
  assert.ok(Math.abs(tick().roll) < 0.01);
  const corner = settle();
  assert.ok(corner.roll>0 && corner.roll<0.05);
  input.turn=0; input.rail=-1;
  assert.ok(Math.abs(tick().sway)>1e-4);
  input.rail=0;
  const stable=settle();
  for (const key of ["roll","sway","bob","fov"]) assert.ok(Math.abs(stable[key]-cruise[key])<1e-5,key);
  input.reduced=true; input.rail=1; input.turn=-0.08; input.pulse=true;
  const calm=settle();
  assert.ok(Math.abs(calm.roll)+Math.abs(calm.sway)+Math.abs(calm.bob)<1e-5);
});

test("all four grounded effects share a finite pool and hug the deck through inversion", () => {
  const f = track.frames.find(v=>v.U.y < -0.99);
  for (const effect of ["nitro","draft","drift","rail"]) {
    const {input,tick,mesh}=rig(32,f.s);
    input[effect]=1;
    if (effect==="rail") input.lat=6.6;
    tick();
    assert.ok(mesh.isLineSegments && mesh.visible && mesh.geometry.drawRange.count>0,effect);
    const {position,color}=mesh.geometry.attributes;
    assert.ok(position.array.every(Number.isFinite) && color.array.every(Number.isFinite));
    let touchesChannel=false;
    for(let i=0;i<mesh.geometry.drawRange.count;i++){
      const delta=new THREE.Vector3().fromBufferAttribute(position,i).sub(f.p);
      assert.ok(Math.abs(delta.dot(f.U))<0.55,effect);
      if(Math.abs(delta.dot(f.R))<0.35) touchesChannel=true;
    }
    if(effect==="nitro"||effect==="draft") assert.ok(touchesChannel);
    input.grounded=false;
    for(let i=0;i<30;i++) tick();
    assert.equal(mesh.visible,false);
    assert.equal(mesh.geometry.drawRange.count,0);
  }
});

test("line buffer remains bounded under repeated contacts, and is released on map change", () => {
  const {motion,root,mesh,input}=rig(38);
  Object.assign(input,{drift:true,rail:1,pulse:true,yaw:0.36});
  const impacts=Array(36).fill({x:0,y:0,z:0,vx:2,vy:1,vz:-4,t:0.1,dur:0.25});
  for(let i=0;i<600;i++){
    input.dist+=0.32;
    motion.update(1/120,track,input,impacts);
    assert.ok(mesh.geometry.drawRange.count<=mesh.geometry.attributes.position.count);
  }
  assert.equal(root.children.length,1);
  let released=0;
  for(const item of [mesh.geometry,mesh.material]) item.addEventListener("dispose",()=>released++);
  motion.dispose();
  assert.equal(released,2);
  assert.equal(root.children.length,0);
});

test("quality scales the same spark and arc batch; a pulse re-strikes immediately after drafting", () => {
  const counts = [];
  for (const quality of ["low","balanced","high"]) {
    const {motion,input,tick,mesh}=rig();
    Object.assign(input,{quality,draft:true,scale:{x:1.2,z:1.08}});
    tick();
    tick(0.09);
    assert.equal(mesh.visible,false);
    input.pulse = true;
    tick();
    assert.ok(mesh.visible);
    const p = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,0);
    const f=track.sampleAtDist(-0.62*input.scale.z,{p:new THREE.Vector3(),T:new THREE.Vector3(),U:new THREE.Vector3(),R:new THREE.Vector3()});
    assert.ok(Math.abs(Math.abs(p.sub(f.p).dot(f.R))-0.64*input.scale.x)<1e-4);
    input.drift = true;
    tick();
    counts.push(mesh.geometry.drawRange.count);
    motion.dispose();
  }
  assert.ok(counts[0]<counts[1] && counts[1]<counts[2]);
});
