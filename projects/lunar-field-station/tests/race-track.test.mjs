import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { RACE_MAPS, TRACK_HALF_W, buildRibbonGeometry, buildTrackTable, createRaceTrackAssembly, replaceRaceTrack } from "../src/rendering/lunar-race-track.mjs";
const frame = () => ({ p:new THREE.Vector3(),T:new THREE.Vector3(),R:new THREE.Vector3(),U:new THREE.Vector3() });

test("all circuits wrap with finite orthonormal frames and continuous bank and inversion", () => {
  for (const map of RACE_MAPS) {
    const track = buildTrackTable(map);
    let prev;
    for (let i = -12; i <= 1300; i++) {
      const f = track.sampleAtDist(track.totalLen*i/1280,frame());
      assert.ok([f.curv,f.bank,f.roll,...f.p,...f.T,...f.R,...f.U].every(Number.isFinite));
      for (const axis of [f.T,f.R,f.U]) assert.ok(Math.abs(axis.length()-1)<1e-6);
      assert.ok(Math.abs(f.R.dot(f.T))<1e-6 && Math.abs(f.U.dot(f.T))<1e-6 && Math.abs(f.R.dot(f.U))<1e-6);
      if (prev) {
        assert.ok(f.U.angleTo(prev.U)<0.125,map.id);
        assert.ok(Math.abs(f.roll-prev.roll)<0.12,map.id);
      }
      prev=f;
    }
    assert.ok(track.frames.some(f=>f.inverted) === Boolean(map.antiGravRange));
  }
});

test("decorations and gantries clear the active drive corridor and tower feet reach terrain", () => {
  const ground = (x,z) => 4.6 + 3.2*Math.sin(x*0.029)*Math.cos(z*0.012);
  for (const map of RACE_MAPS) {
    const track = buildTrackTable(map,ground);
    const a = createRaceTrackAssembly(track,ground);
    assert.ok(a.clearances.length>=5,map.id);
    assert.ok(a.clearances.every(v=>v.clearance>=0.35),map.id);
    assert.ok(a.supportFeet.length>8,map.id);
    assert.ok(a.supportFeet.every(v=>Math.abs(v.y-ground(v.x,v.z))<1e-8));
    for (const f of track.frames) {
      for (const x of [-TRACK_HALF_W,0,TRACK_HALF_W]) {
        const p=f.p.clone().addScaledVector(f.R,x);
        assert.ok(p.y-ground(p.x,p.z)>=2.5,map.id);
      }
    }
    assert.ok(a.group.children.filter(x=>x.isInstancedMesh).length<=12);
    assert.ok(a.group.children.filter(x=>x.isInstancedMesh).every(x=>x.count>0));
  }
});

test("the central guide channel is recessed in the continuous deck mesh, not painted flat", () => {
  const track=buildTrackTable();
  const mesh=buildRibbonGeometry(track);
  const p=mesh.attributes.position, uv=mesh.attributes.uv;
  const initial=track.frames[0];
  const levels=[];
  for(let i=0;i<p.count;i++) {
    if(uv.getY(i)!==0 || Math.abs(Math.abs(uv.getX(i))-0.33)>0.001) continue;
    levels.push(new THREE.Vector3().fromBufferAttribute(p,i).sub(initial.p).dot(initial.U));
  }
  assert.ok(levels.length>0 && levels.every(y=>Math.abs(y+0.075)<0.00002));
  assert.equal(mesh.groups.length,0);
  mesh.dispose();
});

test("track swaps dispose all owned draw resources, preserve unrelated geometry and release on exit", () => {
  const parent = new THREE.Group();
  const unrelated = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());
  let unrelatedDisposals = 0;
  unrelated.geometry.addEventListener("dispose",()=>unrelatedDisposals++);
  parent.add(unrelated);
  let track;
  for (const map of [...RACE_MAPS,RACE_MAPS[0],null]) {
    let disposed = 0;
    const expected = new Set();
    track?.group.traverse(o=>{
      for(const resource of [o.isInstancedMesh ? o : null,o.geometry,o.material]) {
        if(!resource || expected.has(resource)) continue;
        expected.add(resource);
        resource.addEventListener("dispose",()=>disposed++);
      }
    });
    track=replaceRaceTrack(parent,track,map?createRaceTrackAssembly(buildTrackTable(map)):null);
    assert.equal(disposed,expected.size);
    assert.equal(parent.children.length,map?2:1);
    assert.equal(unrelatedDisposals,0);
  }
});
