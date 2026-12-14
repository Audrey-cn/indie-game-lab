import * as THREE from "three";
const TAU = Math.PI * 2;
const TRACK_SAMPLES = 640;
export const TRACK_HALF_W = 7.8;

// Three rounds of the Selene Maglev proving program.
export const RACE_MAPS = [
  {
    id: "starport",
    biomeIdx: 0, // Basalt freight corridor
    code: "CIRCUIT 01 // SELENE STARPORT",
    name: "塞勒涅星港",
    nameEn: "Selene Starport",
    diff: "01 / 基础认证",
    diffEn: "01 / QUALIFYING",
    desc: "星港货运廊道。宽阔弯道与连续磁浮接缝，适合建立刹车基准。",
    descEn: "A freight corridor with wide approaches and regular track joints. Establish your braking marks.",
    swatch: "#aabcc6",
    openZones: [[0.82, 0.88]],
    antiGravRange: null,
  },
  {
    id: "gauntlet",
    biomeIdx: 1, // Iron-oxide quarry cut
    code: "CIRCUIT 02 // RED CANYON QUARRY",
    name: "赤峡采石场",
    nameEn: "Crimson Canyon Quarry",
    diff: "02 / 矿区越障",
    diffEn: "02 / QUARRY CHICANE",
    desc: "切过玄武岩断层。短直道接紧弯，留意矿区分流护墩。",
    descEn: "Basalt cuts, short approaches and tight turns. Watch for quarry dividers.",
    swatch: "#c8a277",
    openZones: [[0.14, 0.20], [0.78, 0.84]],
    antiGravRange: [0.50, 0.72],
  },
  {
    id: "antigrav",
    biomeIdx: 2, // Cryogenic basin inversion array
    code: "CIRCUIT 03 // ORBITAL RINGWORLD",
    name: "轨道倒置试验场",
    nameEn: "Orbital Inversion Range",
    diff: "03 / 倒置认证",
    diffEn: "03 / INVERSION",
    desc: "掠过永夜盆地，在实体校准环之间完成 180° 连续横滚。",
    descEn: "Cross the polar basin through calibration hoops and a continuous 180° roll.",
    swatch: "#a1aec7",
    openZones: [[0.12, 0.18], [0.83, 0.90]],
    antiGravRange: [0.44, 0.76],
  },
];

// Closed 3D centerlines; the app samples them by arc length.
function rawTrackPoint(u, mapId = "starport", out = new THREE.Vector3()) {
  const a = u * TAU;
  if (mapId === "starport") {
    // Low-altitude city street circuit (y in 10..28m) with undulating highway overpasses & underpasses
    const x = 94 * Math.sin(a) + 18 * Math.sin(2 * a);
    const z = 76 * Math.cos(a) - 14 * Math.cos(2 * a) + 8 * Math.sin(3 * a);
    const y = 18 + 8.5 * Math.sin(a - 0.4) + 5.5 * Math.cos(2 * a) + 3.2 * Math.sin(4 * a);
    return out.set(x, y, z);
  }
  if (mapId === "gauntlet") {
    // Steep canyon roller-coaster undulations (y in 16..46m) for strong uphill climbs & downhill rushes
    const x = 98 * Math.sin(a) + 22 * Math.sin(2 * a) - 14 * Math.cos(3 * a);
    const z = 78 * Math.cos(a) - 18 * Math.cos(2 * a) + 12 * Math.sin(3 * a);
    const y = 28 + 13.5 * Math.sin(a - 0.5) + 8.2 * Math.sin(3 * a + 0.3) + 4.0 * Math.cos(4 * a);
    return out.set(x, y, z);
  }
  // "antigrav": High-altitude orbital circuit (y in 24..64m)
  const x = 104 * Math.sin(a) + 24 * Math.sin(2 * a) - 12 * Math.cos(3 * a);
  const z = 82 * Math.cos(a) - 20 * Math.cos(2 * a) + 11 * Math.sin(3 * a);
  const y = 40 + 16 * Math.sin(a - 0.52) + 9.5 * Math.sin(2 * a + 0.35) + 5.2 * Math.cos(3 * a);
  return out.set(x, y, z);
}

export function isOpenEdgeForMap(u, mapDef) {
  const m = ((u % 1) + 1) % 1;
  return (mapDef.openZones || []).some(([a, b]) => m >= a && m <= b);
}

export function buildTrackTable(mapDef = RACE_MAPS[0], groundAt = null) {
  const worldUp = new THREE.Vector3(0, 1, 0);
  const pts = [];
  const cumLen = [0];
  let totalLen = 0;

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    pts.push(rawTrackPoint(i / TRACK_SAMPLES, mapDef.id));
  }
  for (let i = 1; i <= TRACK_SAMPLES; i++) {
    const prev = pts[(i - 1) % TRACK_SAMPLES];
    const curr = pts[i % TRACK_SAMPLES];
    totalLen += prev.distanceTo(curr);
    cumLen.push(totalLen);
  }

  const frames = [];
  const pPrev = new THREE.Vector3();
  const pNext = new THREE.Vector3();
  const tPrev = new THREE.Vector3();
  const tNext = new THREE.Vector3();
  const ag = mapDef.antiGravRange;

  const rawBank = pts.map((p,i) => {
    const prev = pts[(i+TRACK_SAMPLES-1)%TRACK_SAMPLES], next = pts[(i+1)%TRACK_SAMPLES];
    const right = new THREE.Vector3().crossVectors(next.clone().sub(prev),worldUp).normalize();
    const a = p.clone().sub(prev).normalize(), b = next.clone().sub(p).normalize();
    // Soft saturation prevents the former clamp knee in sharp bends.
    return 0.44*Math.tanh(b.sub(a).dot(right)*14.2);
  });
  const weights = [0.06,0.12,0.19,0.26,0.19,0.12,0.06];

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const u = i / TRACK_SAMPLES;
    const p = pts[i];
    pPrev.copy(pts[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES]);
    pNext.copy(pts[(i + 1) % TRACK_SAMPLES]);
    const segDs = Math.max(0.1, pNext.distanceTo(pPrev) * 0.5);
    const T = pNext.clone().sub(pPrev).normalize();

    tPrev.subVectors(p, pPrev).normalize();
    tNext.subVectors(pNext, p).normalize();
    const right0 = new THREE.Vector3().crossVectors(T, worldUp).normalize();
    const up0 = new THREE.Vector3().crossVectors(right0, T).normalize();
    const turnDelta = tNext.clone().sub(tPrev).dot(right0);
    const curv = turnDelta / segDs;
    const bank = weights.reduce((v,w,k)=>v+w*rawBank[(i+k-3+TRACK_SAMPLES)%TRACK_SAMPLES],0);

    let antiGravRoll = 0;
    let invWeight = 0;
    let inverted = false;
    if (ag) {
      const [agStart, agEnd] = ag;
      const transition = (x,a,b) => THREE.MathUtils.smootherstep(x,a,b);
      const invIn = transition(u, agStart, agStart + 0.09);
      const invOut = 1 - transition(u, agEnd - 0.09, agEnd);
      invWeight = invIn * invOut;
      antiGravRoll = -Math.PI * invWeight;
      inverted = invWeight > 0.53;
    }
    const roll = bank * (1 - invWeight) + antiGravRoll;
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const R = right0.clone().multiplyScalar(cr).addScaledVector(up0, sr).normalize();
    const U = up0.clone().multiplyScalar(cr).addScaledVector(right0, -sr).normalize();
    frames.push({ u, s: cumLen[i], p, T, R, U, right0, up0, curv, bank, roll, inverted });
  }

  // A single datum offset keeps the entire grade profile intact. Query the
  // entire deck swath, not just the middle (important during a 180° roll).
  let lift = 0;
  if (groundAt) {
    for (const frame of frames) for (const lat of [-8.8,-4.4,0,4.4,8.8]) {
      const x = frame.p.x+frame.R.x*lat, z = frame.p.z+frame.R.z*lat;
      const floor = groundAt(x,z);
      if (Number.isFinite(floor)) lift = Math.max(lift,floor-(frame.p.y+frame.R.y*lat)+5.0);
    }
    for (const frame of frames) frame.p.y += lift;
  }
  const flatR = new THREE.Vector3(), flatU = new THREE.Vector3();
  function sampleAtDist(dist, out) {
    const wrapped = ((dist % totalLen) + totalLen) % totalLen;
    let lo = 0;
    let hi = TRACK_SAMPLES;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cumLen[mid] <= wrapped) lo = mid;
      else hi = mid;
    }
    const segLen = Math.max(1e-5, cumLen[lo + 1] - cumLen[lo]);
    const f = (wrapped - cumLen[lo]) / segLen;
    const a = frames[lo];
    const b = frames[(lo + 1) % TRACK_SAMPLES];
    out.u = (lo+f)/TRACK_SAMPLES;
    out.s = wrapped;
    out.p.lerpVectors(a.p, b.p, f);
    out.T.lerpVectors(a.T, b.T, f).normalize();
    flatR.crossVectors(out.T,worldUp).normalize();
    flatU.crossVectors(flatR,out.T).normalize();
    out.right0?.copy(flatR);
    out.up0?.copy(flatU);
    out.roll = THREE.MathUtils.lerp(a.roll,b.roll,f);
    out.bank = THREE.MathUtils.lerp(a.bank,b.bank,f);
    const c = Math.cos(out.roll), sn = Math.sin(out.roll);
    out.R.copy(flatR).multiplyScalar(c).addScaledVector(flatU,sn);
    out.U.copy(flatU).multiplyScalar(c).addScaledVector(flatR,-sn);
    out.curv = THREE.MathUtils.lerp(a.curv, b.curv, f);
    out.inverted = out.U.y < -0.05;
    return out;
  }

  return { mapDef, frames, totalLen, sampleAtDist, lift };
}

const flatGround = () => -0.08;
const ROAD = TRACK_HALF_W;
const F = () => ({ p:new THREE.Vector3(),T:new THREE.Vector3(),R:new THREE.Vector3(),U:new THREE.Vector3(),right0:new THREE.Vector3(),up0:new THREE.Vector3() });
const V = (x,y,z) => new THREE.Vector3(x,y,z);

// The continuous load-bearing deck follows the driving frames exactly. All
// repeating hardware is instanced separately; only the continuous deck is a strip.
export function buildRibbonGeometry(track, shell = false) {
  const { frames,totalLen }=track;
  const points=[],uvs=[],indices=[];
  const bands=shell ? [[-ROAD,0,-ROAD,-0.74],[-ROAD,-0.74,ROAD,-0.74],[ROAD,-0.74,ROAD,0]]
    : [[-ROAD,0,-0.42,0],[-0.42,0,-0.33,-0.075],
       [-0.33,-0.075,0.33,-0.075],[0.33,-0.075,0.42,0],[0.42,0,ROAD,0]];
  for (const [xa,ya,xb,yb] of bands) {
    const base=points.length/3;
    for (let i=0;i<=frames.length;i++) {
      const f=frames[i%frames.length], meter=i===frames.length?totalLen:f.s;
      for (const [x,y] of [[xa,ya],[xb,yb]]) {
        points.push(...f.p.clone().addScaledVector(f.R,x).addScaledVector(f.U,y));
        uvs.push(x,meter);
      }
      if(i<frames.length){
        const j=base+2*i;
        indices.push(j,j+1,j+2,j+1,j+3,j+2);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function makeDeckMaterial(mapId, loopLength) {
  const data={ pulse:{value:0}, tone:{value:mapId==="gauntlet"?0.5:mapId==="antigrav"?-0.5:0}, loopLength:{value:loopLength}, segments:{value:Math.round(loopLength/5.2)} };
  const material=new THREE.ShaderMaterial({
    uniforms:data, side:THREE.DoubleSide,
    vertexShader:/* glsl */`
      varying vec2 deck; varying vec3 worldNormal;
      void main(){
        deck=uv;
        worldNormal=normalize(mat3(modelMatrix)*normal);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
      }`,
    fragmentShader:/* glsl */`
      varying vec2 deck; varying vec3 worldNormal;
      uniform float pulse, tone, loopLength, segments;
      float stroke(float d,float wide) {
        return 1.0-smoothstep(wide,wide+max(0.001,fwidth(d)),d);
      }
      void main(){
        float ax=abs(deck.x), f=deck.y/loopLength;
        vec2 g=vec2(deck.x*8.2,f*segments*39.0);
        vec2 diamond=vec2(g.x+g.y,g.y-g.x);
        vec2 bars=abs(fract(diamond+0.5)-0.5);
        float grid=(stroke(bars.x,0.069)+stroke(bars.y,0.069))*
          (1.0-smoothstep(0.42,1.45,max(fwidth(g.x),fwidth(g.y))));
        // Joint groove plus chamfer on each 5 m insulated deck section.
        float joint=abs(fract(f*segments+0.5)-0.5);
        float gasket=stroke(joint,0.008);
        float skim=stroke(abs(joint-0.018),0.008);
        vec3 metal=vec3(0.125,0.129,0.133)+tone*vec3(0.033,0.010,-0.017);
        metal*=1.0+0.072*sin(deck.x*13.1+sin(f*segments*6.283)*1.1);
        metal+=vec3(0.031,0.031,0.030)*grid+vec3(0.050)*skim;
        metal*=1.0-0.71*gasket;
        metal=mix(metal,vec3(0.024,0.030,0.034),stroke(ax,0.37));
        metal+=vec3(0.06)*stroke(abs(ax-0.39),0.022);
        float inlay=stroke(abs(ax-0.20),0.027)*(1.0-0.84*gasket);
        float shoulder=stroke(abs(ax-7.48),0.039);
        float dash=stroke(abs(ax-2.61),0.048)*step(0.40,fract(f*segments*0.50));
        float gate=stroke(min(deck.y,loopLength-deck.y),0.37);
        float gateMark=gate*(1.0-step(0.46,fract(deck.x*1.86+0.4)));
        metal+=vec3(0.23,0.23,0.21)*gateMark+vec3(0.10,0.108,0.11)*dash;
        float key=max(dot(normalize(worldNormal)*float(gl_FrontFacing?1:-1),normalize(vec3(-0.78,0.20,0.61))),0.0);
        vec3 pigment=metal*(0.50+0.68*key+0.15*vec3(0.8,1.0,1.3));
        pigment+=inlay*(vec3(0.10,0.23,0.34)+pulse*vec3(0.11,0.19,0.25));
        pigment+=shoulder*vec3(0.29,0.16,0.065)*(0.35+0.65*step(0.23,fract(f*segments)));
        gl_FragColor=vec4(pigment,1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  return { material,pulse:data.pulse };
}

function makeBatches(group) {
  const box=new THREE.BoxGeometry(), stone=new THREE.DodecahedronGeometry(1,0);
  const materials={
    structure:new THREE.MeshStandardMaterial({color:0x414952,roughness:0.59,metalness:0.57}),
    titanium:new THREE.MeshStandardMaterial({color:0x839096,roughness:0.51,metalness:0.60}),
    basalt:new THREE.MeshStandardMaterial({color:0x525052,roughness:0.97,flatShading:true}),
    foil:new THREE.MeshStandardMaterial({color:0xa47d48,roughness:0.36,metalness:0.69}),
    amber:new THREE.MeshStandardMaterial({color:0xd79e58,emissive:0x9a5f28,emissiveIntensity:0.36,roughness:0.6}),
    ice:new THREE.MeshStandardMaterial({color:0xa1bbcb,emissive:0x536c7e,emissiveIntensity:0.20,roughness:0.43}),
    lamp:new THREE.MeshBasicMaterial({color:0x897557}),
  };
  const entries=new Map(), matrix=new THREE.Matrix4(), ob=new THREE.Object3D(), e=new THREE.Vector3();
  const q=new THREE.Quaternion(), source=V(0,1,0), basis=new THREE.Matrix4();
  function stamp(kind,position,scale,rotation,mesh=box) {
    const key=kind+(mesh===stone?":rock":"");
    if(!entries.has(key)) entries.set(key,{g:mesh,kind,matrices:[]});
    entries.get(key).matrices.push(matrix.compose(position,rotation,scale).clone());
  }
  function at(f,x,y,z=0) { return f.p.clone().addScaledVector(f.R,x).addScaledVector(f.U,y).addScaledVector(f.T,z); }
  function orient(f,turn=0) {
    q.setFromRotationMatrix(basis.makeBasis(f.R,f.U,f.T.clone().negate()));
    return q.multiply(ob.quaternion.setFromAxisAngle(source,turn));
  }
  function local(kind,f,x,y,z,sx,sy,sz,turn=0) {
    stamp(kind,at(f,x,y,z),V(sx,sy,sz),orient(f,turn));
  }
  function beam(kind,a,b,width,depth=width) {
    e.subVectors(b,a);
    if(e.lengthSq()<1e-6) return;
    const distance=e.length();
    q.setFromUnitVectors(source,e.divideScalar(distance));
    stamp(kind,a.clone().lerp(b,0.5),V(width,distance,depth),q);
  }
  function world(kind,x,y,z,sx,sy,sz,angle=0,rock=false) {
    q.setFromAxisAngle(source,angle);
    stamp(kind,V(x,y,z),V(sx,sy,sz),q,rock?stone:box);
  }
  function finish() {
    for (const [name,{g,kind,matrices}] of entries) {
      const batch=new THREE.InstancedMesh(g,materials[kind],matrices.length);
      batch.name="maglev:"+name;
      matrices.forEach((m,i)=>batch.setMatrixAt(i,m));
      batch.instanceMatrix.needsUpdate=true;
      batch.receiveShadow=kind !== "lamp";
      batch.computeBoundingSphere();
      group.add(batch);
    }
    if(!Array.from(entries.values()).some(x=>x.g===box)) box.dispose();
    if(!Array.from(entries.values()).some(x=>x.g===stone)) stone.dispose();
    for(const [k,m] of Object.entries(materials)) if(!Array.from(entries.values()).some(x=>x.kind===k)) m.dispose();
  }
  return { local, at, world, beam, finish, materials };
}

// A clearance bound for a sphere against the swept track box. The lateral
// margin includes body roll, crash barriers and interpolated frame error.
function trackClearance(center,radius,frames) {
  let min=Infinity;
  const d=new THREE.Vector3();
  for (const f of frames) {
    d.subVectors(center,f.p);
    const y=d.dot(f.U);
    const xGap=Math.max(0,Math.abs(d.dot(f.R))-(ROAD+0.20));
    const zGap=Math.max(0,Math.abs(d.dot(f.T))-1.5);
    const yGap=Math.max(0,y-3.90,-1.0-y);
    min=Math.min(min,Math.hypot(xGap,yGap,zGap)-radius);
  }
  return min;
}
function lowGround(groundAt,x,z){ const y=groundAt(x,z); return Number.isFinite(y)?y:flatGround(); }

export function createRaceTrackAssembly(track,groundAt=flatGround) {
  const group=new THREE.Group();
  group.name="maglev circuit "+track.mapDef.id;
  const {material,pulse}=makeDeckMaterial(track.mapDef.id,track.totalLen);
  const db=makeBatches(group), { at,local,world,beam }=db;
  const supportFeet=[],clearances=[];
  const deck=new THREE.Mesh(buildRibbonGeometry(track),material);
  const hull=new THREE.Mesh(buildRibbonGeometry(track,true),db.materials.structure);
  hull.material.side=THREE.DoubleSide;
  hull.receiveShadow=true;
  group.add(deck,hull);
  const sample=(s)=>track.sampleAtDist(s,F());
  const ft=(x,z)=>{const y=lowGround(groundAt,x,z);supportFeet.push({x,y,z});return V(x,y,z);};
  const along=(maxStep,fn)=>{const n=Math.ceil(track.totalLen/maxStep), step=track.totalLen/n;
    for(let i=0;i<n;i++) fn(sample(i*step),i,step);};

  // Deck box girders and real guardrails. Deliberate open zones retain
  // their game meaning; guardrails are omitted only in these signed gaps.
  along(5.8,(f,i,step)=>{
    const end=sample(i*step+step);
    for(const sign of [-1,1]){
      const x=sign*(ROAD-0.10);
      beam("structure",at(f,sign*6.8,-0.83),at(end,sign*6.8,-0.83),0.37,0.35);
      if(isOpenEdgeForMap(f.u+0.5/track.frames.length,track.mapDef) || isOpenEdgeForMap(end.u,track.mapDef)) continue;
      local(i%3===0?"titanium":"structure",f,x,0.56,0,0.19,1.13,0.22);
      local("structure",f,x,0.18,0,0.52,0.36,0.78);
      beam("titanium",at(f,x,0.83),at(end,x,0.83),0.22,0.27);
      beam("structure",at(f,x,0.48),at(end,x,0.48),0.15,0.19);
      if(i%2===0) local("amber",f,x-sign*0.125,0.80,0,0.042,0.076,0.22);
    }
  });
  // Heavy pier assemblies are plumb to the Moon, not to the camera roll.
  along(26,(f,i)=>{
    if(f.U.y<0.68 || (Math.abs(f.roll)>0.52 && track.mapDef.antiGravRange)) return;
    const a=at(f,-5.7,-0.79), b=at(f,5.7,-0.79);
    const la=ft(a.x,a.z), lb=ft(b.x,b.z);
    if(a.y-la.y<2.2 || b.y-lb.y<2.2) return;
    for (const [base,top] of [[la,a],[lb,b]]){
      world("basalt",base.x,base.y+0.13,base.z,2.75,0.63,2.48,i*0.38);
      beam("structure",base,top,0.90,1.04);
      beam("titanium",base.clone().lerp(top,0.62),top,1.28,1.28);
    }
    beam("structure",a,b,0.68,1.32);
    const height=Math.min(a.y-la.y,b.y-lb.y);
    if(height>4){
      const level=Math.max(1,Math.ceil(height/10));
      for(let j=0;j<level;j++){
        const from=j/level,to=(j+1)/level;
        beam("structure",la.clone().lerp(a,from),lb.clone().lerp(b,to),0.25,0.27);
        beam("titanium",lb.clone().lerp(b,from),la.clone().lerp(a,to),0.20,0.20);
      }
    }
  });
  along(13,(f)=>{
    const lead=sample(f.s+8);
    if(Math.abs(lead.curv)<0.017) return;
    const side=lead.curv>0?-1:1;
    if(isOpenEdgeForMap(f.u,track.mapDef)) return;
    const x=side*(ROAD+0.56);
    local("structure",f,x,1.52,0,1.09,0.76,0.16);
    local("titanium",f,x+side*0.085,1.03,0,0.15,1.9,0.16);
    // Rear-facing chevron, visible from the previous turnout.
    for(const e of [-1,1])
      beam("amber",at(f,x+side*0.32,1.52+e*0.23,-0.14),at(f,x-side*0.29,1.52,-0.14),0.10,0.066);
  });

  const gate=sample(0);
  for(const dx of [-9.15,9.15]) {
    local("basalt",gate,dx,0.04,0,1.55,0.64,2.15);
    local("structure",gate,dx,2.7,0,0.69,5.65,1.28);
    local("titanium",gate,dx,3.6,-0.66,0.86,1.05,0.16);
    local("foil",gate,dx,1.12,-0.72,0.48,0.24,0.16);
    const foot=at(gate,dx,-0.29);
    const base=ft(foot.x,foot.z);
    beam("structure",base,foot,0.72,0.96);
  }
  local("structure",gate,0,5.38,0,19.1,0.64,1.33);
  local("titanium",gate,0,5.75,0,16.4,0.11,1.16);
  local("foil",gate,0,5.50,-0.71,5.25,0.28,0.09);
  for(let i=-6;i<=6;i++) {
    local("titanium",gate,i*0.83,5.19,-0.71,0.55,0.23,0.16);
    local("lamp",gate,i*0.83,5.17,-0.82,0.39,0.108,0.06);
  }
  const gateClearance=trackClearance(at(gate,0,5.38),0.64,track.frames);
  clearances.push({kind:"gate",clearance:gateClearance});

  const sceneryClear = (kind,x,z,radius,h) => {
    const y=lowGround(groundAt,x,z), middle=V(x,y+h*0.50,z);
    const c=trackClearance(middle,Math.hypot(radius,h*0.50),track.frames);
    if(c<0.42) return null;
    clearances.push({kind,clearance:c});
    return y;
  };
  along(33,(f,i)=>{
    if(i===0 || f.u>0.96 || track.mapDef.id==="antigrav") return;
    const s=i%2?-1:1, offset=18+(i%4)*2.8;
    const x=f.p.x+f.right0.x*s*offset, z=f.p.z+f.right0.z*s*offset;
    const turn=Math.atan2(f.T.x,f.T.z);
    if(track.mapDef.id==="starport") {
      const h=5.0+(i%4)*1.83;
      const y=sceneryClear("starport service module",x,z,7.9,h+1.6);
      if(y===null) return;
      world("basalt",x,y-0.05,z,8.2,0.56,5.7,turn);
      world("structure",x,y+h/2,z,7.2,h,4.35,turn);
      world("titanium",x,y+h-0.31,z,7.57,0.45,4.70,turn);
      world("foil",x,y+h+0.2,z,3.32,0.58,2.16,turn);
      for(let j=-2;j<=2;j++){
        const a=j*1.24, wx=x+Math.cos(turn)*a+Math.sin(turn)*2.22*s;
        const wz=z-Math.sin(turn)*a+Math.cos(turn)*2.22*s;
        world("structure",wx,y+h*0.55,wz,0.97,0.47,0.18,turn);
        world("ice",wx,y+h*0.54,wz,0.60,0.11,0.21,turn);
      }
    } else {
      const h=4.1+(i%6)*0.81;
      const y=sceneryClear("quarry basalt cluster",x,z,8.2,h*1.45);
      if(y===null) return;
      for(let j=0;j<5;j++){
        const a=j*TAU/5+i*0.67, r=j===0?0:1.7+j*0.80;
        const px=x+Math.cos(a)*r,pz=z+Math.sin(a)*r;
        const base=lowGround(groundAt,px,pz), v=j===0?h:0.34*h+j*0.16;
        world("basalt",px,base+v*0.60,pz,2.05-j*0.18,v,1.74,a,true);
      }
    }
  });
  if(track.mapDef.id==="antigrav") {
    for(let i=1;i<=11;i++){
      const f=sample(track.totalLen*(i+0.09)/12);
      const ringRadius=13.0, segments=24;
      const ringAt=a=>at(f,ringRadius*Math.cos(a),ringRadius*Math.sin(a));
      const members=[];
      for(let k=0;k<segments;k++){
        const a=ringAt(k*TAU/segments),b=ringAt((k+1)*TAU/segments);
        members.push({a,b,clearance:trackClearance(a.clone().lerp(b,0.5),a.distanceTo(b)*0.5+0.42,track.frames)});
      }
      const min=Math.min(...members.map(m=>m.clearance));
      if(min<0.40) continue;
      clearances.push({kind:"instrument gyro frame",clearance:min});
      for(const [n,{a,b}] of members.entries()){
        beam(n%6===0?"titanium":"structure",a,b,n%6===0?0.84:0.43,0.62);
        if(n%6===0) beam("ice",a.clone().lerp(b,0.22),a.clone().lerp(b,0.54),0.15,0.29);
      }
      for (const side of [-1,1]) {
        const flange=at(f,side*ringRadius,0);
        const edge=at(f,side*(ROAD+0.41),-0.76);
        beam("structure",edge,flange,0.33,0.59);
        beam("titanium",edge,at(f,side*12.52,-3.18),0.22,0.30);
      }
      // Ground stands align with the world, while the instrumentation hoop
      // follows the vehicle frame. No rotating collider or dangling prop.
      for (const side of [-1,1]) {
        const root=f.p.clone().addScaledVector(f.right0,side*12.72);
        const base=ft(root.x,root.z);
        const anchor=root.clone().addScaledVector(f.up0,-Math.sqrt(ringRadius**2-12.72**2));
        beam("structure",base,anchor,0.82,0.98);
        world("basalt",base.x,base.y+0.13,base.z,2.24,0.50,2.3);
      }
    }
  }
  db.finish();
  return { group,clearances,supportFeet, setPulse(v,finish=0) {
    pulse.value = THREE.MathUtils.clamp(v,0,1);
    db.materials.lamp.color.setRGB(0.33+finish*0.86,0.27+finish*0.46,0.16+finish*0.20);
  }};
}

export function replaceRaceTrack(parent,previous,next) {
  if(previous) {
    parent.remove(previous.group);
    const resources=new Set();
    previous.group.traverse(object=>{
      if(object.isInstancedMesh) resources.add(object);
      if(object.geometry) resources.add(object.geometry);
      if(object.material) resources.add(object.material);
    });
    for(const resource of resources) resource.dispose();
    previous.group.clear();
  }
  if(next) parent.add(next.group);
  return next;
}
