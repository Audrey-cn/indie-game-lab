import * as THREE from 'three';

// One stage-owned, camera-facing batch. Slot 0 is reserved for recovery:
// a candy chain or a long drift must not suppress a water landing.
const owners = new WeakMap();
const slots = 8;
const maxParticles = 23 + (slots - 1) * 18;

function makeBatch() {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex([0,1,2,0,2,3]);
  geo.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3));
  for(const [key,size] of [['centre',4],['ink',4],['style',2]]) {
    geo.setAttribute(key, new THREE.InstancedBufferAttribute(new Float32Array(maxParticles*size),size)
      .setUsage(THREE.DynamicDrawUsage));
  }
  const mat = new THREE.ShaderMaterial({
    // Also mark the whole layer translucent for camera-sightline diagnostics.
    transparent:true, opacity:.78, depthWrite:false, side:THREE.DoubleSide, forceSinglePass:true,
    vertexShader:`
      attribute vec4 centre, ink;
      attribute vec2 style;
      varying vec4 pigment;
      varying vec2 q;
      varying float kind;
      void main() {
        pigment=ink;
        kind=style.x;
        float s=sin(style.y), c=cos(style.y);
        q=position.xy;
        vec2 offset = mat2(c,s,-s,c)*q*centre.w;
        vec4 mv=modelViewMatrix*vec4(centre.xyz,1.);
        if (kind>3.5) mv+=modelViewMatrix*vec4(offset.x,0.,offset.y,0.);
        else mv.xy+=offset;
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader:`
      varying vec4 pigment;
      varying vec2 q;
      varying float kind;
      void main(){
        vec2 a=abs(q);
        float d=length(q), alpha, glint=0.;
        if (kind<.5) {
          // Tapered four-point glints. A white heart survives bloom on grass.
          alpha=1.-smoothstep(.77,1.,a.x+a.y+6.*a.x*a.y);
          glint=1.-smoothstep(0.,.45,d);
        } else if(kind<1.5) {
          float r=length(vec2(q.x*(1.55+.42*q.y),q.y*1.15));
          alpha=1.-smoothstep(.84,1.,r);
          glint=1.-smoothstep(.08,.32,length(q-vec2(-.19,.3)));
        } else if(kind<2.5) {
          alpha=(1.-smoothstep(.05,1.,d))*.85;
        } else if(kind<3.5) {
          alpha=1.-smoothstep(.8,1.,a.x*1.8+a.y*a.y);
          glint=.36*(1.-smoothstep(.0,.07,a.x));
        } else {
          float wave=d+.014*sin(q.x*13.+q.y*9.);
          alpha=(1.-smoothstep(.012,.043,abs(wave-.9)))+.36*(1.-smoothstep(.012,.03,abs(wave-.72)));
        }
        gl_FragColor=vec4(pigment.rgb+vec3(glint*.85),alpha*pigment.a);
      }
    `,
  });
  const mesh=new THREE.Mesh(geo,mat);
  mesh.name='flight-ink';
  mesh.frustumCulled=false;
  mesh.userData.cameraOcclusionIgnore=true;
  mesh.raycast=()=>{};
  return mesh;
}

function emitter(owner,fall) {
  const children=Array.from({length:fall?22:18},(_,i)=>({
    position:new THREE.Vector3(), dx:Math.cos(i*2.39996), dz:Math.sin(i*2.39996),
  }));
  return {owner, active:false, fall, group:{children,position:new THREE.Vector3()},
    ring:fall?{scale:new THREE.Vector3()}:null,material:{opacity:1,color:new THREE.Color()}};
}

function advance(e,dt) {
  e.elapsed+=dt;
  const t=e.elapsed/e.duration;
  if(t>=1) { e.active=false; return; }
  const w=1-t;
  e.material.opacity=w*w*(1+t);
  if(e.ring) e.ring.scale.setScalar(1+t*4);
  for(let i=0;i<e.count;i++) {
    const p=e.group.children[i];
    const s=e.elapsed;
    const r=e.start+p.speed*s;
    const x=e.kind==='warp'?p.dx*Math.cos(2*t)-p.dz*Math.sin(2*t):p.dx;
    const z=e.kind==='warp'?p.dz*Math.cos(2*t)+p.dx*Math.sin(2*t):p.dz;
    p.position.set(x*r+e.vx*s,p.lift*s-e.gravity*s*s,z*r+e.vz*s);
    p.spin=e.shape===1?-p.dx*.5:e.elapsed*2.6+i;
    p.radius=e.radius*(.72+(i%5)*.13)*(.36+.64*w);
  }
}

export function advanceBursts(effects,dt) {
  for(let i=effects.length-1;i>=0;i--) {
    const e=effects[i];
    if(e.active) advance(e,dt);
    if(!e.active) effects.splice(i,1);
    if(e.owner.auto) e.owner.flush();
  }
}

function launch(e,at,kind,color,count,baseY,zone) {
  const drift=kind==='drift', land=kind==='landing', warp=kind==='warp';
  const water=zone?.type==='water', cloud=zone?.type==='cloud';
  e.active=true;
  e.kind=kind;
  e.elapsed=0;
  e.count=count;
  e.duration = e.fall ? 1.1 : drift ? .34 : land ? .46 : .8;
  e.shape = water ? 1 : zone?.type==='bush' ? 3 : e.fall && zone?.variant!=='starlight' ? 2 : 0;
  e.group.position.set(at.x,baseY,at.z);
  e.material.color.setHex(color);
  e.start = land ? .34 : warp ? .55 : water ? .32 : drift ? .25 : 0;
  e.gravity = cloud ? .42 : e.fall ? 5.8 : land ? 4 : 1.75;
  e.radius = cloud ? .29 : e.fall ? .125 : drift ? .085 : warp ? .19 : .148;
  e.vx=drift?-at.vx*.26:0;
  e.vz=drift?-at.vz*.26:0;
  for(let i=0;i<count;i++) {
    const p=e.group.children[i];
    p.speed=(warp ? .64:drift ? .46:1)*(.96+(i%5)*.43);
    p.lift = water ? 1.9+(i%6)*.69 : drift ? .38+(i%4)*.18
      : warp ? i%7*.56-.5 : 1.12+(i%5)*.38;
  }
  advance(e,0);
  if(e.owner.auto) e.owner.flush();
  return e;
}

function makeOwner(parent,auto) {
  const batch=makeBatch(), geo=batch.geometry;
  const {centre, ink, style}=geo.attributes;
  let live=true;
  function flush(){
    if(!live) return;
    let j=0;
    for(const e of pool) {
      if(!e.active) continue;
      const o=e.group.position, {color:c,opacity:a}=e.material;
      if(e.fall) {
        centre.setXYZW(j,o.x,o.y,o.z,.63*e.ring.scale.x);
        ink.setXYZW(j,c.r,c.g,c.b,a*.78);
        style.setXY(j++,4,0);
      }
      for(let i=0;i<e.count;i++) {
        const p=e.group.children[i], v=p.position;
        centre.setXYZW(j,o.x+v.x,o.y+v.y,o.z+v.z,p.radius);
        ink.setXYZW(j,c.r,c.g,c.b,a);
        style.setXY(j++,e.shape,p.spin);
      }
    }
    geo.instanceCount=j;
    batch.visible=j>0;
    if(!j) {
      batch.removeFromParent();
      if(auto) dispose();
      return;
    }
    centre.needsUpdate=ink.needsUpdate=style.needsUpdate=true;
    if(!batch.parent) parent.add(batch);
  }
  function dispose(){
    if(!live) return;
    live=false;
    for(const e of pool) e.active=false;
    batch.removeFromParent();
    geo.dispose(); batch.material.dispose();
    owners.delete(parent);
  }
  function burst(at,kind,color,count,y) {
    // Drift cannot starve the larger one-shot cues.
    const limit=kind==='drift' ? 4 : kind==='pickup' ? 6 : slots;
    for(let i=1;i<limit;i++) if(!pool[i].active) return launch(pool[i],at,kind,color,count,y);
  }
  const owner={auto,flush,dispose,burst,clear(){ for (const e of pool) e.active=false; },fall:(zone,at,color)=>
    launch(pool[0],at,'fall',color,22,(zone.triggerY??zone.y)+.07,zone)};
  const pool=Array.from({length:slots},(_,i)=>emitter(owner,i===0));
  owners.set(parent,owner);
  return owner;
}

function ownerFor(parent) {
  // Isolated callers can also run a single effect with no frame coordinator.
  return owners.get(parent) || makeOwner(parent,true);
}

export function createMagicBurst(parent,effects,at,color=0xffdf8d) {
  const e=ownerFor(parent).burst(at,'pickup',color,18,at.y+.45);
  if(e) effects.push(e);
}

export function createSpray(parent,zone,at,color) {
  return ownerFor(parent).fall(zone,at,color);
}

export { advanceBursts as updateMagicBursts };

export function createFlightFX(parent) {
  const owner=makeOwner(parent,false);
  const pulses=[];
  let drift=0, flash=0, lastNote='';
  function reset(){
    owner.clear(); pulses.length=0;
    drift=flash=0; lastNote='';
    owner.flush();
  }
  function pulse(b,kind,color,n,y) {
    const e=owner.burst(b,kind,color,n,y);
    if(e) pulses.push(e);
  }
  function step(state,dt) {
    advanceBursts(pulses,dt);
    const b=state.ball;
    const speed=Math.hypot(b.vx,b.vz);
    const note=state.tech?.message(state.elapsed) || (b.launchAssist && state.tech?.id==='witch_black'?'aim':'')
      || (b.launchAssist && state.tech?.id==='cloud_explorer'?'wind':'');

    drift-=dt;
    if(!b.fallRecovery && !(b.popTimer>0)) {
      if(b.portalFlash>flash) pulse(b,'warp',b.portalColor??0xb6faff,18,b.y-.18);
      if(note && note!==lastNote) pulse(b,'skill',state.cat.bubbleColor,15,b.y-.22);
      if(!state.lastGrounded && b.grounded && state.lastVy < -2.2)
        pulse(b,'landing',0xffd867,Math.min(16,Math.ceil(-state.lastVy+4)),b.y-b.r+.06);
      if(b.grounded && drift<=0 && speed>3 && (Math.abs(state.turnSmooth)>.14 || b.cornerFlash>0)) {
        pulse(b,'drift',state.cat.trailColor,5,b.y-b.r+.14);
        drift=.13;
      }
    }
    lastNote=note;
    flash=b.portalFlash||0;
    owner.flush();
  }
  return {step,reset,dispose:owner.dispose};
}
