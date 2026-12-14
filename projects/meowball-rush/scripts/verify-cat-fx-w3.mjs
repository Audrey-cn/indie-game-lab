import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CATS } from '../src/config.mjs';
import { createFlightFX, createMagicBurst, updateMagicBursts } from '../src/magic-effects.mjs';
import { createFallEffect, updateFallEffects } from '../src/fall-effects.mjs';
import './verify-assets.mjs';
const { createKittyBall, createRainbowRibbon } = await import('../src/cel-builder.mjs');

test('each cat gets illustrated fur on both rigged and static meshes; no shared material mutation', t => {
  const old = globalThis.document;
  t.after(()=>{ if (!old) delete globalThis.document; else globalThis.document=old; });
  globalThis.document={createElement:()=>({getContext:()=>new Proxy({},{get:()=>()=>{}})})};
  const geo = new THREE.BoxGeometry(), mat = new THREE.MeshStandardMaterial();
  const template = new THREE.Group();
  template.add(new THREE.SkinnedMesh(geo,mat),new THREE.Mesh(geo,mat));
  for (const cat of CATS) {
    const rig = createKittyBall(cat);
    const scene=template.clone();
    rig.mountExternalModel(scene);
    for(const m of scene.children) {
      const shader={...THREE.ShaderLib.standard,uniforms:{}};
      m.material.onBeforeCompile(shader);
      assert.notEqual(m.material, mat);
      assert.match(shader.fragmentShader,/furRim/);
      assert.equal(shader.vertexShader.includes('pawMask'),!m.isSkinnedMesh);
    }
    assert.match(rig.bubbleMat.fragmentShader,/refract\(/);
    assert.match(rig.bubbleMat.fragmentShader,/vFilm/);
    assert.equal(rig.bubbleMesh.geometry.parameters.radius,.62);
    rig.dispose({cat:{scene:template}});
  }
  assert.equal(mat.metalness,0);
  const ribbon=createRainbowRibbon().mesh;
  assert.equal(ribbon.geometry.attributes.position.count,48);
  assert.equal(ribbon.material.uniforms.uSpeed.value,0);
  assert.equal(ribbon.material.forceSinglePass,true);
});

function run() {
  const ball={x:0,y:2,z:1,r:.62,vx:5,vz:3,grounded:true};
  return {ball,cat:CATS[0],elapsed:1,turnSmooth:0,lastGrounded:true,lastVy:0};
}

test('drift, landing, portal and technique transitions are tied to actual gameplay, not idle frames',()=>{
  for(const event of ['drift','landing','warp','skill']) {
    const root=new THREE.Group(), fx=createFlightFX(root), state=run();
    fx.step(state,.016);
    assert.equal(root.children.length,0);
    if(event==='drift') state.turnSmooth=.47;
    if(event==='landing') Object.assign(state,{lastGrounded:false,lastVy:-7});
    if(event==='warp') Object.assign(state.ball,{portalFlash:.45,warpCount:1});
    if(event==='skill') state.tech={message:()=> '星拍'};
    const before={...state.ball};
    fx.step(state,.016);
    assert.deepEqual(state.ball,before,'FX cannot influence motion');
    const [batch]=root.children;
    assert(batch.geometry.isInstancedBufferGeometry);
    assert(batch.geometry.instanceCount>0,event);
    state.turnSmooth=0; state.lastGrounded=true;
    fx.step(state,2);
    assert.equal(root.children.length,0,'no repeated pulse while flash/technique held');
    fx.dispose();
  }
});

test('one draw for simultaneous spray and sparkles; bounded reuse and disposal even after detachment',()=>{
  for(let i=0;i<20;i++) {
    const root=new THREE.Group(), fx=createFlightFX(root), state=run();
    const effects=[], falls=[], zone={type:'water',triggerY:1};
    createMagicBurst(root,effects,state.ball);
    const first=effects[0];
    falls.push(createFallEffect(root,zone,state.ball));
    const splash=falls[0];
    for(let j=0;j<40;j++) createMagicBurst(root,effects,state.ball);
    updateMagicBursts(effects,.1);
    updateFallEffects(falls,.1);
    fx.step(state,.1);
    assert.equal(root.children.length,1);
    const [batch]=root.children;
    assert(batch.geometry.instanceCount>=41 && effects.length<40);
    assert(Number.isFinite(splash.group.children[0].position.y));
    assert(splash.ring.scale.x>1);
    const disposed=[];
    for(const resource of [batch.geometry,batch.material]) resource.addEventListener('dispose',()=>disposed.push(resource));
    updateMagicBursts(effects,2);
    updateFallEffects(falls,2);
    fx.step(state,2);
    assert.equal(root.children.length,0);
    assert.equal(disposed.length,0);
    createMagicBurst(root,effects,state.ball);
    assert.equal(effects[0],first);
    falls.push(createFallEffect(root,zone,state.ball));
    assert.equal(falls[0],splash);
    fx.step(state,.04);
    assert.equal(root.children[0],batch);
    fx.reset();
    assert.equal(root.children.length,0);
    fx.dispose(); fx.dispose();
    assert.deepEqual(disposed,[batch.geometry,batch.material]);
  }
});
