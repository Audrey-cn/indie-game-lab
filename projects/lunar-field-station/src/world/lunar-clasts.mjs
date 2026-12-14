import * as THREE from "three";

// Clearance is a render-only exclusion mask. Never register loose grit with the
// suspension/obstacle index: the measured rock meshes still own every contact.
const keepouts = [
  [0, 0, 2.06], [-9.17, -7.5, 4.42], [13.8, -2.2, 2.8],
  [6.9, -9.1, 1.92], [6.2, 7.7, 2.75], [2.86, 0.85, 0.62],
  [13.2, -14, 2.7], [20.5, -14.7, 2.7], [-13.6, 12, 2.7], [-20.7, 11.4, 2.7],
  [-7.4, 1.4, 0.85], [4, 7.45, 0.85], [2.75, -8.35, 1.12],
  [0, -3, 0.78], [-6, -5, 0.78], [5.8, -6, 0.78], [6.5, 4.8, 0.78], [-5.5, 5.9, 0.78],
];
export function clearForClasts(x, z, margin = 0) {
  // Pad approach, workshop access and the power conduit.
  if (Math.abs(x) < 1.02 + margin && z < 0 && z > -8.2) return false;
  if (x < 0 && x > -8 && Math.abs(z - 0.57*x) < 1.05 + margin) return false;
  if (z > 0 && z < 7.7 && Math.abs(x - 6.2/7.7*z) < 0.65 + margin) return false;
  for (let i = 0; i < keepouts.length; i++) {
    const k = keepouts[i];
    if ((x-k[0])**2 + (z-k[1])**2 < (k[2]+margin)**2) return false;
  }
  return true;
}

// Invert the square-to-disc map used by buildLunarTerrain, then interpolate
// the actual indexed triangle. The analytic height misses small grains by
// centimetres on some crater lips, particularly on the coarser mobile mesh.
export function sampleRenderedGround(terrain, fallback) {
  if (!terrain) return fallback;
  const { width, widthSegments: n } = terrain.parameters;
  const p = terrain.attributes.position.array, idx = terrain.index.array;
  function tri(k, x, z) {
    const a = 3*idx[k], b = 3*idx[k+1], c = 3*idx[k+2];
    const bx = p[b]-p[a], bz = p[b+2]-p[a+2], cx = p[c]-p[a], cz = p[c+2]-p[a+2];
    const dx = x-p[a], dz = z-p[a+2], det = bx*cz-bz*cx;
    const u = (dx*cz-dz*cx)/det, v = (dz*bx-dx*bz)/det;
    if (u >= -1e-6 && v >= -1e-6 && u+v <= 1.000001) return p[a+1]+u*(p[b+1]-p[a+1])+v*(p[c+1]-p[a+1]);
  }
  return (x, z) => {
    const a = 2*x/width, b = 2*z/width, delta = a*a-b*b;
    const d = Math.sqrt(Math.max(0, (2+delta)**2 - 8*a*a));
    const i = Math.floor(n*(0.5 + a/Math.sqrt(2+delta+d)));
    const j = Math.floor(n*(0.5 + b/Math.sqrt(2-delta+d)));
    for (let oy = 0; oy <= 2; oy++) for (let ox = 0; ox <= 2; ox++) {
      const ix = i+(ox === 2 ? -1 : ox), iz = j+(oy === 2 ? -1 : oy);
      if (ix < 0 || ix >= n || iz < 0 || iz >= n) continue;
      const k = 6*(ix+n*iz), hit = tri(k,x,z) ?? tri(k+3,x,z);
      if (hit !== undefined) return hit;
    }
    return fallback(x,z);
  };
}

// One depth-tested shade pass. Static contact patches are draped across the
// real ground; only the tiny trailing range is uploaded as local tiles change.
function contactSheet(field, terrainAt, talus, gritCapacity, contacts) {
  const positions = [], uv = [], indices = [];
  function stamp(x,z,a,b,yaw) {
    const n = a > 0.32 ? 6 : a > 0.11 ? 2 : 1;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = i*2/n-1, v = j*2/n-1, at = positions.length/3;
      const px = x+a*u*cs+b*v*sn, pz = z-a*u*sn+b*v*cs;
      positions.push(px, terrainAt(px,pz)+0.0013, pz);
      uv.push(u,v);
      if (i<n && j<n) indices.push(at,at+n+1,at+1, at+1,at+n+1,at+n+2);
    }
  }
  const m = new THREE.Matrix4(), e = m.elements;
  function footprint(bank, i) {
    bank.getMatrixAt(i,m);
    stamp(e[12], e[14], Math.hypot(e[0],e[2])*1.43, Math.hypot(e[8],e[10])*1.34, Math.atan2(-e[2],e[0]));
  }
  for (const bank of field.children) if (bank.isInstancedMesh && bank !== talus) {
    for (let i = 0; i < bank.count; i++) footprint(bank,i);
  }
  // Split hero blocks are premerged; preserve each original footprint.
  for (const footprint of contacts) stamp(...footprint);
  const fixedVertexCount = positions.length, fixedIndexCount = indices.length;
  // All provisional contacts below use the same four vertices and six indices.
  for (let i = 0; i < talus.count+gritCapacity; i++) {
    const at = positions.length/3;
    positions.push(0,0,0, 0,0,0, 0,0,0, 0,0,0);
    uv.push(-1,-1,1,-1,-1,1,1,1);
    indices.push(at,at+2,at+1, at+1,at+2,at+3);
  }
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.Float32BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position",attr);
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const contact = new THREE.Mesh(geometry,new THREE.ShaderMaterial({
    vertexShader: `varying vec2 st; void main() {
      st = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0);
    }`,
    fragmentShader: `varying vec2 st; void main() {
      float fade = max(0.0,1.0-dot(st,st));
      gl_FragColor = vec4(0.004,0.004,0.006,0.67*fade*fade);
    }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  contact.frustumCulled = false;
  contact.name = "clast contact occlusion";
  field.add(contact);
  function paint(bank, offset) {
    let k = fixedVertexCount+offset*12;
    for (let i=0; i<bank.count; i++) {
      bank.getMatrixAt(i,m);
      for (let v=-1; v<=1; v+=2) for (let u=-1; u<=1; u+=2) {
        const x = e[12]+1.41*(e[0]*u+e[8]*v), z = e[14]+1.41*(e[2]*u+e[10]*v);
        attr.array[k++] = x;
        attr.array[k++] = terrainAt(x,z)+0.0012;
        attr.array[k++] = z;
      }
    }
  }
  let lastCount = -1;
  return { contact, update(grit) {
    const resized = talus.count !== lastCount;
    if (resized) paint(talus,0);
    lastCount = talus.count;
    paint(grit,talus.count);
    geometry.setDrawRange(0,fixedIndexCount+6*(talus.count+grit.count));
    // A tile move can happen between a tier change and the next upload.
    // Preserve the wider dirty range if WebGL has not consumed it yet.
    const dirtyTalus = resized || attr.updateRanges.some(r => r.start === fixedVertexCount);
    attr.clearUpdateRanges();
    const start = dirtyTalus ? 0 : talus.count;
    attr.addUpdateRange(fixedVertexCount+12*start,12*(talus.count+grit.count-start));
    attr.needsUpdate = true;
  } };
}

const TILE = 3.2, DENSITY = { low: 22, balanced: 46, high: 78 };

export function addLocalClasts(field, terrainAt, talus, grainGeometry, material, radius, contacts) {
  const capacity = 25*DENSITY.high;
  const grit = new THREE.InstancedMesh(grainGeometry,material,capacity);
  grit.name = "local basalt grit";
  grit.frustumCulled = false;
  grit.receiveShadow = true;
  grit.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const { contact, update: updateContact } = contactSheet(field,terrainAt,talus,capacity,contacts);
  field.add(grit);
  const pose = new THREE.Object3D(), tint = new THREE.Color(), dark = new THREE.Color(0x514f4a), pale = new THREE.Color(0xbdb6aa);
  let cx, cz, level = "high";
  const full = talus.count;

  // A repeatable 5x5 world-space tile window. Instances do not orbit with the
  // rover; a tile boundary exchanges only seeds at least 6.4 m from its centre.
  function update(x, z) {
    const tx = Math.floor(x/TILE), tz = Math.floor(z/TILE);
    if (tx === cx && tz === cz) return;
    cx = tx; cz = tz;
    let cursor = 0;
    for (let j=tz-2; j<=tz+2; j++) for (let i=tx-2; i<=tx+2; i++) {
      let seed = (Math.imul(i,73856093) ^ Math.imul(j,19349663) ^ 0x9e3779b9) >>> 0;
      function next() { seed = (Math.imul(1664525,seed)+1013904223) >>> 0; return seed/4294967296; }
      for (let k=0; k<DENSITY[level]; k++) {
        const px = (i+next())*TILE, pz = (j+next())*TILE;
        const s = 0.009+0.038*next()**2.7;
        if (px*px+pz*pz > (radius-0.09)**2 || !clearForClasts(px,pz,s*1.5)) continue;
        const h = terrainAt(px,pz);
        pose.position.set(px,h-s*0.095,pz);
        pose.rotation.set(0,next()*Math.PI*2,0);
        pose.scale.set(s*(0.84+next()*0.67),s*(0.36+next()*0.4),s*(0.45+next()*0.43));
        pose.updateMatrix();
        grit.setMatrixAt(cursor,pose.matrix);
        grit.setColorAt(cursor++,tint.copy(dark).lerp(pale,next()**2.4));
      }
    }
    grit.count = cursor;
    grit.instanceMatrix.needsUpdate = true;
    if (grit.instanceColor) grit.instanceColor.needsUpdate = true;
    updateContact(grit);
  }
  function setTier(tier) {
    if (tier===level || !Object.hasOwn(DENSITY,tier)) return;
    level = tier;
    talus.count = Math.floor(full*(tier === "low" ? 0.42 : tier === "balanced" ? 0.72 : 1));
    const x = cx, z = cz;
    cx = undefined;
    update((x+0.5)*TILE,(z+0.5)*TILE);
  }
  update(0,0);
  return { grit, talus, contact, update, setTier };
}
