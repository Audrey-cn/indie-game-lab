import * as THREE from "three";
import { TRACK_HALF_W } from "./lunar-race-track.mjs";

const { damp, smoothstep } = THREE.MathUtils;
const frame = () => ({ p:new THREE.Vector3(), T:new THREE.Vector3(), R:new THREE.Vector3(), U:new THREE.Vector3() });
const MAX_CONTACTS = 18;
const MAX_LINES = 36 + MAX_CONTACTS + 5; // legacy impact pool, friction, one segmented arc

// Own only the view response and a single, bounded line batch. Never consume
// the simulation RNG: changing graphics tiers cannot change a pilot decision.
export function createRaceMotion(parent) {
  const lens = { fov:46, roll:0, sway:0, bob:0, lead:0, lift:0 };
  let time=0, shock=0, previousBoost=0, previousRail=0, previousTurn=0;
  let sparkWait=0, arcTime=0, powered=0, serial=0, cursor=0, count=0;
  const contacts = Array.from({length: MAX_CONTACTS},()=>({
    start:new THREE.Vector3(), velocity:new THREE.Vector3(), up:new THREE.Vector3(), age:1, life:0,
  }));
  const f=frame(), a=new THREE.Vector3(), b=new THREE.Vector3();
  const geometry = new THREE.BufferGeometry();
  const buffer = () => new THREE.BufferAttribute(new Float32Array(MAX_LINES*6),3).setUsage(THREE.DynamicDrawUsage);
  const points=buffer(), colors=buffer();
  geometry.setAttribute("position", points);
  geometry.setAttribute("color", colors);
  geometry.setDrawRange(0,0);
  const mesh = new THREE.LineSegments(geometry,new THREE.LineBasicMaterial({
    vertexColors:true, blending:THREE.AdditiveBlending, transparent:true,
    toneMapped:false, depthWrite:false, opacity:0.87,
  }));
  mesh.name="race-contact-filaments";
  mesh.visible=mesh.frustumCulled=false;
  parent.add(mesh);

  function line(r,g,blue,tail=1) {
    points.setXYZ(count,a.x,a.y,a.z);
    colors.setXYZ(count++,r,g,blue);
    points.setXYZ(count,b.x,b.y,b.z);
    colors.setXYZ(count++,r*tail,g*tail,blue*tail);
  }

  function chase(dt,s) {
    const v=smoothstep(s.speed,6,42);
    const boost=s.pulse ? 1 : s.nitro ? 0.60 : s.draft ? 0.18 : 0;
    // Track curvature is projected onto the rolled right axis by the caller.
    const turn=Math.tanh(s.turn*s.speed*s.speed/23);
    const kick=Math.max(0,boost-previousBoost);
    const rub=s.rail && !previousRail;
    shock=Math.max(shock*Math.exp(-10*dt),rub ? 1 : 0, kick*0.83, Math.abs(turn-previousTurn)*0.32);
    previousBoost=boost; previousRail=s.rail; previousTurn=turn;
    if (s.reduced) shock=0;
    const gain=s.reduced ? 0 : 1;
    lens.fov=damp(lens.fov,44+9*v+gain*boost*(4+7*v),6.6,dt);
    lens.roll=damp(lens.roll,0.037*turn*gain,7,dt);
    lens.lead=damp(lens.lead,0.68*turn*gain,6,dt);
    lens.lift=damp(lens.lift,-(0.14*v+0.13*boost)*gain,5,dt);
    lens.sway=0.025*shock*Math.cos(time*69);
    lens.bob=0.017*shock*Math.sin(time*92);
  }

  // Rear axle offsets mirror makeWheel in lunar-rover. Convert yaw into
  // offsets along/across the rolled road, not a fixed world-Y floor.
  function rear(track,s,side) {
    const co=Math.cos(s.yaw), sn=Math.sin(s.yaw);
    const x=side*0.64*(s.scale?.x ?? 1), z=0.62*(s.scale?.z ?? 1);
    track.sampleAtDist(s.dist + x*sn - z*co, f);
    return s.lat + x*co + z*sn;
  }

  function friction(track,s) {
    const side=s.rail || (serial%2 ? -1 : 1);
    const x=rear(track,s,side);
    const lat=s.rail ? side*(TRACK_HALF_W-0.27) : x;
    const p=contacts[cursor++%MAX_CONTACTS];
    const seed=0.5+0.5*Math.sin(++serial*73.7);
    p.start.copy(f.p).addScaledVector(f.R,lat).addScaledVector(f.U,s.rail?0.23:0.04);
    p.up.copy(f.U);
    p.velocity.copy(f.T).multiplyScalar(-2-seed*3)
      .addScaledVector(f.R,(s.rail ? -side : side)*(1+seed*2))
      .addScaledVector(f.U,0.7+seed*1.5);
    p.age=0; p.life=0.075+seed*0.082;
  }

  function discharge(track,s,segments) {
    const k=Math.floor(time*47);
    const x=rear(track,s,s.lat ? -Math.sign(s.lat) : k%2 ? 1 : -1);
    // Only strike the actual guide within reach. Further out, couple
    // locally into the metal deck rather than drawing a lane-wide bolt.
    const sign=Math.sign(x)||1;
    const end=Math.abs(x)<1.2 ? sign*0.2 : x-sign*0.63;
    a.copy(f.p).addScaledVector(f.R,x).addScaledVector(f.U,0.13);
    for(let i=1;i<=segments;i++){
      const q=i/segments, wave=Math.sin(i*43+k*17)*(1-q);
      b.copy(f.p).addScaledVector(f.R,x+(end-x)*q)
        .addScaledVector(f.T,-0.31*q+0.09*wave)
        .addScaledVector(f.U,i===segments ? (Math.abs(end)<0.30 ? -0.045 : 0.024) : 0.09+0.065*wave);
      line(0.23,0.73,1.7);
      a.copy(b);
    }
  }

  function update(dt,track,s,impacts) {
    time+=dt;
    chase(dt,s);
    count=0;
    for(const p of impacts) {
      a.set(p.x,p.y,p.z);
      b.set(p.vx,p.vy,p.vz).multiplyScalar(-0.029*(1-p.t/p.dur)).add(a);
      line(2.1,0.92,0.22,0.09);
    }
    const low=s.quality==="low", medium=s.quality==="balanced";
    if (s.grounded && (s.drift||s.rail)) {
      sparkWait-=dt;
      if(sparkWait<=0) {
        const amount=low ? 1 : medium ? 2 : s.rail ? 4 : 3;
        for(let j=0;j<amount;j++) friction(track,s);
        sparkWait=low ? 0.068 : 0.04;
      }
    } else sparkWait=0;
    for(const p of contacts) {
      if(p.age>=p.life) continue;
      p.age+=dt;
      if(p.age>=p.life) continue;
      const t=p.age, tail=Math.max(0,t-0.036), fade=1-t/p.life;
      a.copy(p.start).addScaledVector(p.velocity,t).addScaledVector(p.up,-0.81*t*t);
      b.copy(p.start).addScaledVector(p.velocity,tail).addScaledVector(p.up,-0.81*tail*tail);
      line(2.2*fade,0.86*fade,0.13*fade,0.06);
    }
    const energised=s.grounded ? (s.pulse ? 3 : s.nitro ? 2 : s.draft ? 1 : 0) : 0;
    if(energised) {
      arcTime=powered===energised ? arcTime+dt : 0;
      const period=(s.pulse ? 0.13 : s.nitro ? 0.19 : 0.32)*(low ? 1.5 : 1);
      if(arcTime%period<0.051) discharge(track,s,low ? 3 : medium ? 4 : 5);
    }
    powered=energised;
    geometry.setDrawRange(0,count);
    mesh.visible=count>0;
    if(count) points.needsUpdate=colors.needsUpdate=true;
    return lens;
  }
  return { update,dispose(){
    mesh.removeFromParent();
    geometry.dispose();
    mesh.material.dispose();
  } };
}
