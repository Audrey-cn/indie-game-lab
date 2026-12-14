// Node geometry and resource regression checks, not substitutes for the
// offline WebGL frame budget, layout and lifecycle checks in verify-visuals-w3.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import './verify-assets.mjs';
import { TRACKS } from '../src/config.mjs';
import { disposeCourseSceneResources } from '../src/v3-worlds.mjs';
import { animateStageV42Landmarks } from '../src/world-landmarks-v42.mjs';
const { buildTrackScene } = await import('../src/cel-builder.mjs');

const gradient = {addColorStop(){}};
const ctx = new Proxy({}, {get:(_,name) => /Gradient$/.test(name) ? () => gradient : () => {}});
globalThis.document = {createElement: () => ({getContext: () => ctx})};

test('Valley: sky batches, animated mill, water, W2 guides and resource ownership', () => {
  const track = TRACKS[0], before = JSON.stringify(track);
  const {group, dynamicMeshes: dynamic} = buildTrackScene(track);
  const byName = name => {
    const entry = group.getObjectByName(name);
    assert.ok(entry, name);
    return entry;
  };
  const batches = ['painted-foothills','cloud-ocean','island-basalt','island-gardens','willow-guides'].map(byName);
  for(const mesh of batches) {
    assert.ok(mesh.isInstancedMesh && mesh.count >= 10);
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite));
  }
  const [hills,clouds,,,leaves] = batches;
  const borders = dynamic.forestDensityBorders.userData.batchMeshes;
  assert.ok(borders.length <= 2*track.routes.length);
  for(const mesh of borders) {
    const {color,position} = mesh.geometry.attributes;
    assert.ok(mesh.material.vertexColors && color.count===position.count);
    assert.ok(new Set(color.array).size > 3);
  }
  const mill = dynamic.v42Landmarks.userData.placements.find(entry=>entry.routeId==='brook-bridge');
  const wheel = mill.mesh.getObjectByName('rotating-watermill-wheel');
  assert.ok(wheel && wheel.children.length===1 && wheel.children[0].geometry.attributes.color);
  const water = byName('fall-water-surface');
  const shader = {...THREE.ShaderLib.toon, uniforms:{}};
  water.material.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('riffle'));
  const phase = t => {
    animateStageV42Landmarks(dynamic,t,1/60);
    return [wheel.rotation.z, clouds.position.x, shader.uniforms.sunTime.value];
  };
  const start = phase(0), next = phase(.67);
  start.forEach((n,i) => assert.notEqual(n,next[i]));
  assert.deepEqual(phase(0),start);
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  phase(3.96);
  assert.ok(track.boosts.some(b=>b.role==='skill'));
  track.boosts.forEach((target,i)=>{
    leaves.getMatrixAt(i*14,m);
    p.setFromMatrixPosition(m);
    assert.ok(Math.hypot(p.x-target.x,p.z-target.z)<.18, target.id);
  });
  assert.equal(JSON.stringify(track),before,'world rendering mutated course data');
  const disposed = new Map([...batches, hills.geometry, clouds.material].map(entry=>[entry,0]));
  for(const [obj] of disposed) obj.addEventListener('dispose',()=>disposed.set(obj,disposed.get(obj)+1));
  disposeCourseSceneResources(dynamic,group);
  disposeCourseSceneResources(dynamic,group);
  assert.equal(dynamic.paintTime,null);
  for(const n of disposed.values()) assert.equal(n,1);
});
