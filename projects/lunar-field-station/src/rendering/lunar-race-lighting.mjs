import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const RACE_LIGHT_TIERS=Object.freeze({
  high:Object.freeze({size:2048,extent:22,period:0.026,points:4,patches:7}),
  balanced:Object.freeze({size:1024,extent:22,period:0.040,points:2,patches:5}),
  low:Object.freeze({size:512,extent:24,period:0.069,points:1,patches:1}),
});

const smooth=THREE.MathUtils.smoothstep;
const F=()=>({p:new THREE.Vector3(),R:new THREE.Vector3(),T:new THREE.Vector3(),U:new THREE.Vector3()});

function contactBatch() {
  const g=new THREE.PlaneGeometry(2,2);
  g.rotateX(-Math.PI/2);
  const gain=new THREE.InstancedBufferAttribute(new Float32Array(28),1);
  gain.setUsage(THREE.DynamicDrawUsage);g.setAttribute("contactGain",gain);
  const m=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false, polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:/* glsl */`
      attribute float contactGain; varying vec2 footprint; varying float gain;
      void main(){footprint=uv*2.0-1.0;gain=contactGain;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0);}
    `,
    fragmentShader:/* glsl */`
      varying vec2 footprint; varying float gain;
      void main(){float falloff=max(0.0,1.0-dot(footprint,footprint));
        gl_FragColor=vec4(0.011,0.016,0.023,gain*falloff*falloff);}
    `,
  });
  const batch=new THREE.InstancedMesh(g,m,28);
  batch.name="maglev / 4 chassis and wheel contacts";batch.count=0;batch.frustumCulled=false;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return { batch,gain };
}

function shadowFleet() {
  const pieces=[new THREE.BoxGeometry(1.06,0.48,1.52).translate(0,0.50,0.025),
    new THREE.BoxGeometry(0.89,0.40,0.78).translate(0,0.90,0.01),
    new THREE.BoxGeometry(0.36,0.40,0.19).translate(0,1.17,0.29)];
  for(const x of [-0.64,0.64])for(const z of [-0.59,0.04,0.62]){
    pieces.push(new THREE.CylinderGeometry(0.275,0.275,0.24,12)
      .rotateZ(Math.PI/2).translate(x,0.274,z));
  }
  const g=mergeGeometries(pieces);
  pieces.forEach(p=>p.dispose());
  const m=new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false});
  const proxy=new THREE.InstancedMesh(g,m,4);
  proxy.name="maglev / batched rover shadow silhouettes";proxy.castShadow=true;
  proxy.count=0;proxy.frustumCulled=false;proxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return proxy;
}

export function createRaceLighting({scene,renderer,sun,sunDirection,bake,refreshShadow}) {
  let saved,rigFlags,finishRestorations,env,aux,patches,shadows,tier="high",lastFollow=-Infinity,followFrames=0;
  const lightDir=sunDirection.clone().normalize();
  const axesR=new THREE.Vector3().crossVectors(lightDir,new THREE.Vector3(0,1,0)).normalize();
  const axesU=new THREE.Vector3().crossVectors(axesR,lightDir).normalize();
  const desired=new THREE.Vector3(), temp=new THREE.Vector3(), local=new THREE.Vector3(), nearest=new THREE.Vector3();
  const matrix=new THREE.Matrix4(), q=new THREE.Quaternion(), negT=new THREE.Vector3(), QY=new THREE.Vector3(0,1,0);
  const stamp=new THREE.Object3D(), frame=F(), playerFrame=F();
  let lamps=[], retired=0, shadowPasses=0;
  const cameraFields=["left","right","top","bottom","near","far"];
  function makeLamps(n) {
    for(const light of lamps) { aux.remove(light); light.dispose?.(); }
    lamps=Array.from({length:n},(_,i)=>{
      const l = new THREE.PointLight(i%2===0?0xff5037:0xa8d7ff,0,5.4,2);
      l.name="maglev / local rear "+(i%2?"plume":"brake");
      aux.add(l);return l;
    });
  }
  function disposeRaceMap() {
    if(sun.shadow.map && sun.shadow.map!==saved.map) { sun.shadow.map.dispose();retired++; }
    sun.shadow.map=null;
  }
  function applyTier() {
    const p=RACE_LIGHT_TIERS[tier], sc=sun.shadow.camera;
    if(sun.shadow.mapSize.x!==p.size) disposeRaceMap();
    sun.shadow.mapSize.setScalar(p.size);
    Object.assign(sc,{left:-p.extent,right:p.extent,top:p.extent,bottom:-p.extent,near:2,far:126});
    sc.updateProjectionMatrix();
    refreshShadow?.();
    if(lamps.length!==p.points) makeLamps(p.points);
    lastFollow=-Infinity;
    renderer.shadowMap.needsUpdate=true;
  }
  function enforceKey() {
    sun.color.setHex(0xffffff);sun.intensity=5.05;sun.castShadow=true;
    sun.shadow.bias=-0.00016;sun.shadow.normalBias=0.034;
    renderer.shadowMap.enabled=true;
  }
  function enter(rovers=[], rigs=[]) {
    if (saved) {enforceKey();return;}
    saved={
      environment:scene.environment,intensity:scene.environmentIntensity,color:sun.color.clone(),strength:sun.intensity,
      pos:sun.position.clone(),target:sun.target.position.clone(),cast:sun.castShadow,enabled:renderer.shadowMap.enabled,
      map:sun.shadow.map,mapSize:sun.shadow.mapSize.clone(),bias:sun.shadow.bias,normalBias:sun.shadow.normalBias,
      radius:sun.shadow.radius,camera:Object.fromEntries(cameraFields.map(k=>[k,sun.shadow.camera[k]])),
    };
    sun.shadow.map=null;
    followFrames=0;
    shadowPasses=0;
    env=null;
    try { env=bake?.(); } catch(error) { console.warn("Race HDR probe unavailable; keeping station reflections.",error); }
    if(env?.texture) {scene.environment=env.texture;scene.environmentIntensity=0.72;}
    enforceKey();
    aux=new THREE.Group();aux.name="maglev / transient lighting";
    scene.add(aux);
    patches=contactBatch();shadows=shadowFleet();
    shadows.onBeforeShadow=()=>{shadowPasses++;};
    aux.add(patches.batch,shadows);
    rigFlags=[];
    for(const rover of rovers) rover.traverse(o=>{
      if(o.castShadow) { rigFlags.push(o);o.castShadow=false; }
    });
    finishRestorations=rigs.map(rig=>rig?.enterRaceFinish?.()).filter(Boolean);
    applyTier();
  }
  function setTier(value) {
    if(!Object.hasOwn(RACE_LIGHT_TIERS,value) || value===tier) return;
    tier=value;
    if(saved) applyTier();
  }
  function follow(position,forward,now) {
    if(!saved)return;
    const p=RACE_LIGHT_TIERS[tier];
    if(now-lastFollow < p.period) return;
    desired.copy(position).addScaledVector(forward,8.7);
    const cell=2*p.extent/p.size;
    for(const axis of [axesR,axesU]) {
      const index=desired.dot(axis);
      desired.addScaledVector(axis,Math.round(index/cell)*cell-index);
    }
    sun.target.position.copy(desired);
    sun.position.copy(desired).addScaledVector(lightDir,58);
    renderer.shadowMap.needsUpdate=true;
    lastFollow=now;followFrames++;
  }

  function update(track,cars,dt,now) {
    if(!saved || !cars.length)return;
    const pp=RACE_LIGHT_TIERS[tier];
    const player=cars[0];
    track.sampleAtDist(player.dist,playerFrame);
    follow(player.rover.position,playerFrame.T,now);
    let count=0,shadowCount=0;
    for (const car of cars) {
      const rover=car.rover;
      if(rover.visible===false) continue;
      rover.updateWorldMatrix(true,false);
      shadows.setMatrixAt(shadowCount++,rover.matrixWorld);
      const fade=1-smooth(car.lift??0,0.06,0.96);
      if(fade<=0)continue;
      const sx=Math.abs(rover.scale.x),sz=Math.abs(rover.scale.z), yaw=car.yaw??0;
      const side=Math.cos(yaw),turn=Math.sin(yaw);
      function patch(x,z,a,b,g) {
        const lat=car.lat+x*side+z*turn;
        if(Math.abs(lat)+a*0.35>7.73) return;
        const along=car.dist-(-x*turn+z*side);
        track.sampleAtDist(along,frame);
        const slot=Math.abs(lat)<0.40?-0.075*(1-smooth(Math.abs(lat),0.33,0.42)):0;
        stamp.position.copy(frame.p).addScaledVector(frame.R,lat).addScaledVector(frame.U,0.022+slot);
        stamp.quaternion.setFromRotationMatrix(matrix.makeBasis(frame.R,frame.U,negT.copy(frame.T).negate()));
        stamp.quaternion.multiply(q.setFromAxisAngle(QY,yaw));
        stamp.scale.set(a,1,b);
        stamp.updateMatrix();
        patches.batch.setMatrixAt(count,stamp.matrix);
        patches.gain.setX(count++,g*fade);
      }
      patch(0,0.035,0.79*sx,1.14*sz,0.55);
      if(pp.patches>1 && car.rig?.getChassis?.()!=="ufo") {
        const wheels=car.rig?.wheelHubs;
        if(wheels?.length) {
          for(const {x,z} of wheels) if(pp.patches===7 || Math.abs(z)>0.23)
            patch(x*sx,z*sz,0.22*sx,0.31*sz,0.72);
        } else {
          const axles=pp.patches===7?[-0.59,0.04,0.62]:[-0.59,0.62];
          for(const x of [-0.64,0.64]) for(const z of axles) patch(x*sx,z*sz,0.22*sx,0.31*sz,0.72);
        }
      }
    }
    shadows.count=shadowCount;shadows.instanceMatrix.needsUpdate=true;
    patches.batch.count=count;patches.batch.instanceMatrix.needsUpdate=true;patches.gain.needsUpdate=true;

    let other=null,min=23*23;
    if(lamps.length>2) for(const car of cars.slice(1)){
      const d=nearest.subVectors(car.rover.position,player.rover.position).lengthSq();
      if(d<min){ min=d; other=car; }
    }
    for(const [i,light] of lamps.entries()){
      const car=i<2?player:other;
      if(!car){light.intensity=0;continue;}
      const cool=lamps.length===1?!car.braking:i%2===1;
      temp.copy(car.rover.position).add(local.set(0,0.36,cool?1.62:1.37).multiply(car.rover.scale).applyQuaternion(car.rover.quaternion));
      light.position.copy(temp);
      light.color.setHex(cool?0xa6d5ff:0xff513a);
      const power=cool?(car.boosting?9.2:0):(car.braking?7.8:1.13);
      light.intensity=THREE.MathUtils.damp(light.intensity,power,14,Math.min(0.075,Math.max(0.016,dt)));
    }
  }
  function exit() {
    if(!saved)return;
    disposeRaceMap();
    sun.shadow.map=saved.map;
    sun.shadow.mapSize.copy(saved.mapSize);
    Object.assign(sun.shadow.camera,saved.camera);
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias=saved.bias;sun.shadow.normalBias=saved.normalBias;sun.shadow.radius=saved.radius;
    sun.position.copy(saved.pos);sun.target.position.copy(saved.target);
    sun.color.copy(saved.color);sun.intensity=saved.strength;sun.castShadow=saved.cast;
    renderer.shadowMap.enabled=saved.enabled;
    if(saved.enabled)renderer.shadowMap.needsUpdate=true;
    scene.environment=saved.environment;scene.environmentIntensity=saved.intensity;
    for(const o of rigFlags)o.castShadow=true;
    for(const restore of finishRestorations)restore();
    makeLamps(0);
    scene.remove(aux);
    for(const mesh of [patches.batch,shadows]) {mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();}
    if(env) {env.dispose();retired++;}
    saved=aux=env=patches=shadows=rigFlags=finishRestorations=null;
  }
  return { enter,exit,setTier,follow,update,inspect:()=>({
    active:Boolean(saved),pmrem:Boolean(env?.texture),tier,shadowSize:saved?sun.shadow.mapSize.x:0,shadowCars:shadows?.count??0,
    patches:patches?.batch.count??0,points:lamps.length,pointPower:lamps.map(l=>Number(l.intensity.toFixed(3))),followFrames,shadowPasses,retired,
  }) };
}
