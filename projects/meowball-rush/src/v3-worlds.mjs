// v3 blueprint scenery. All navigable surfaces use the exact authored floor points.
import * as THREE from 'three';
import { paintWorld, paintedToon, tintGeometry } from './world-watercolor.mjs';
import { trainCenter } from './portal-runtime.mjs';
import { keepShared, releaseOwned } from './scene-resources.mjs';
import { getRouteFrame, getRouteRibbonRows, getChuteShellRows, getCompanionChute, prepareRouteGeometry, nearestRouteSurface, getRibbonBoundarySegments, samplePath, polylineLength } from './course-math.mjs';
import { routeRibbonGeometry, chuteShellGeometry, routeBodyGeometry, surfaceOverlayGeometry } from './course-geometry.mjs';
import { nearestSceneryClearance, resolveSceneryPosition } from './scenery-clearance.mjs';
import { buildDryCurveRibbonMesh } from './mud-curve.mjs';
import { populateForestDensityBorders } from './forest-density-borders.mjs';
import { populateStageV42Landmarks } from './world-landmarks-v42.mjs';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const sphereGeo = new THREE.SphereGeometry(1, 12, 8);
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const borderLeafGeo = new THREE.IcosahedronGeometry(1,0);
const borderConeGeo = new THREE.ConeGeometry(1,1,6);
const borderCylinderGeo = new THREE.CylinderGeometry(1,1,1,8);
[sphereGeo, boxGeo, borderLeafGeo, borderConeGeo, borderCylinderGeo].forEach(keepShared);
const denseBorderIndexed = new WeakMap();
const _toon = new Map();
let gradient;
function mat(color, glow = 0) {
  const key = `${color}/${glow}`;
  if (_toon.has(key)) return _toon.get(key);
  gradient ??= new THREE.DataTexture(new Uint8Array([110,110,110,255,195,195,195,255,255,255,255,255]),3,1);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.needsUpdate = true;
  keepShared(gradient);
  const m = new THREE.MeshToonMaterial({color, gradientMap:gradient, emissive:color, emissiveIntensity:glow, polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1});
  _toon.set(key,keepShared(m));
  return m;
}
let colored;
function palette() {
  if(!colored){
    colored=keepShared(paintedToon(mat(0xffffff).clone()));
    colored.vertexColors=true;
  }
  return colored;
}
const borderMaterial = (color, emissive, intensity = 0) => mat(color, intensity);
// Batches, slowdown overlays and landmarks are allocated per course build.
// Their shared primitive geometries, gradients and cached base materials stay
// alive for other stages.
export function disposeCourseSceneResources(dynamic, root, templates) {
  if (dynamic?.released) return;
  const owned = new Set();
  for (const mesh of dynamic?.forestDensityBorders?.userData.batchMeshes || []) owned.add(mesh.geometry);
  for (const geometry of dynamic?.v42LandmarkResources?.geometries || []) owned.add(geometry);
  for (const material of dynamic?.v42LandmarkResources?.materials || []) owned.add(material);
  const roots = [root];
  for (const entry of dynamic?.slowZones || []) roots.push(entry.pool, entry.dry);
  releaseOwned(roots, templates, owned);
  if(dynamic?.forestDensityBorders)dynamic.forestDensityBorders.userData.batchMeshes=[];
  if(dynamic){
    dynamic.released=true;
    dynamic.paintTime=null;
    dynamic.slowZones=[];
    dynamic.v42LandmarkResources=null;
    dynamic.v42LandmarkAnimations=[];
    dynamic.v42Landmarks=null;
  }
}
function mesh(parent, geometry, material, x=0,y=0,z=0, sx=1,sy=1,sz=1, name='') {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x,y,z); m.scale.set(sx,sy,sz); m.name=name;
  if (['grounded-green-hill','meadow-rock','winter-fireplace','kitchen-cabinet','festival-floating-lantern'].includes(name)) m.userData.decorativeProp=true;
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m); return m;
}
const box = (p,c,x,y,z,w,h,d,name='') => mesh(p,boxGeo,mat(c),x,y,z,w,h,d,name);
const ball = (p,c,x,y,z,r=1,sx=1,sy=1,sz=1,name='') => mesh(p,sphereGeo,mat(c),x,y,z,r*sx,r*sy,r*sz,name);
// Room shells are stage cutaways: show the interior-facing paper-thin panel,
// never an outside face between a trailing camera and the miniature course.
function roomPanel(parent,color,x,y,z,w,h,angle=0,name='') {
  const material=mat(color).clone();material.side=THREE.FrontSide;
  const panel=mesh(parent,new THREE.PlaneGeometry(w,h),material,x,y,z,1,1,1,name);
  panel.rotation.y=angle;return panel;
}
function rod(parent,a,b,r,color) {
  const av=new THREE.Vector3(a.x,a.y,a.z), bv=new THREE.Vector3(b.x,b.y,b.z);
  const delta=bv.sub(av), length=delta.length();
  if(length<1e-5) return null;
  const m=mesh(parent,new THREE.CylinderGeometry(r,r,length,8),mat(color));
  m.position.copy(av).addScaledVector(delta,.5); m.quaternion.setFromUnitVectors(UP,delta.normalize()); return m;
}
function lineTube(parent,points,r,color,closed=false) {
  const curve = new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(p.x,p.y,p.z)),closed,'centripetal');
  return mesh(parent,new THREE.TubeGeometry(curve,Math.max(12,points.length*2),r,6,closed),mat(color,.12));
}
function frame(points,i) { return getRouteFrame({points},i); }
export const createRouteRibbonGeometry = routeRibbonGeometry;
export const createChuteShellGeometry = chuteShellGeometry;
const EDGE_COLORS = {
  meadow_hedge:0x73a85d,rug_piping:0x9c6a70,canal_stone:0xc4bba6,
  oak_rail:0x987252,icing_rail:0xf4d4ae,roof_copper:0x9e6b51,
  cloud_rope:0xe6dacb,frost_rail:0x8dbecb,gilt_books:0xc7a15b,royal_gold:0xcda454,starlight_ring:0xe9c780,
};
const patternTextures = new Map();
function coursePattern(pattern) {
  if (patternTextures.has(pattern)) return patternTextures.get(pattern);
  const size=64,pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let shade=1;
    if(pattern==='viscous_honey'||pattern==='viscous_mud')shade=Math.sin(x*.21+Math.sin(y*.13)*2)*Math.sin(y*.26)>.35?.65:1;
    else if(pattern==='wood_grain')shade=(y%13<1)?.72:.88+Math.sin(x*.18+y*.4)*.08;
    else if(pattern==='woven_rug')shade=(x%8===0||y%8===0)?.74:((x+y)%4===0?.9:1);
    else if(pattern==='gingham')shade=(Math.floor(x/16)+Math.floor(y/16))%2?.78:1;
    else if(pattern==='cobblestone')shade=(y%16<2||(x+(Math.floor(y/16)%2)*16)%32<2)?.68:.94+Math.sin(x*.4+y*.7)*.035;
    else if(pattern==='terracotta_tiles')shade=(y%16<2||x%21<2)?.7:((x+y)%13===0?1:.93);
    else if(pattern==='frost_crystals'){const d=Math.abs((x%32)-16)+Math.abs((y%32)-16);shade=(d<2||Math.abs(d-11)<1)?.74:1;}
    else if(pattern==='cosmic_stars'){const dx=x%32-16,dy=y%32-16,star=Math.abs(dx)*.6+Math.abs(dy);shade=(Math.abs(dx)<1.8&&Math.abs(dy)<8||Math.abs(dy)<1.8&&Math.abs(dx)<8)?.57:star<7&&star>5?.8:Math.hypot(x%23-6,y%27-8)<1.5?.63:1;}
    else if(pattern==='constellation_pages')shade=(y%12===0&&x>8&&x<55)?.78:((x%31===8&&y%29===6)?.6:1);
    else if(pattern==='cloud_stars'||pattern==='royal_stars'){const dx=x%32-16,dy=y%32-16;shade=(Math.abs(dx)<2&&Math.abs(dy)<9||Math.abs(dy)<2&&Math.abs(dx)<9)?.64:1;if(pattern==='royal_stars'&&(x<3||x>60||y%32<2))shade=.8;}
    else if(pattern==='flower_petals'){const dx=x%32-16,dy=y%32-16;shade=(Math.hypot(dx,dy)<3||Math.abs(Math.hypot(dx,dy)-7)<1)?.72:1;}
    else {const dx=x%32-16,dy=y%32-16;shade=(Math.hypot(dx-3,dy-3)<3||Math.hypot(dx+3,dy-3)<3||Math.hypot(dx-3,dy+3)<3||Math.hypot(dx+3,dy+3)<3)?.76:1;}
    const i=(y*size+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=Math.round(shade*255);pixels[i+3]=255;
  }
  const texture=new THREE.DataTexture(pixels,size,size,THREE.RGBAFormat);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;patternTextures.set(pattern,keepShared(texture));return texture;
}
function courseMaterial(route, base) {
  if(!route.surfacePattern)return base;
  const material=base.clone();material.map=coursePattern(route.kind==='honey'?'viscous_honey':route.kind==='mud'?'viscous_mud':route.surfacePattern);
  material.color.setHex(route.kind==='honey'?0xb57228:route.kind==='mud'?0x805632:route.surfaceColor);material.userData.surfacePattern=route.surfacePattern;
  material.polygonOffset=true;material.polygonOffsetFactor=-2;material.polygonOffsetUnits=-2;
  return route.kind==='grass' ? paintedToon(material,'grass') : material;
}
function ribbon(group,route,material) {
  const m=mesh(group,createRouteRibbonGeometry(route),courseMaterial(route,material),0,0,0,1,1,1,`route-${route.id}`);
  m.material.side=THREE.DoubleSide;
  m.userData.route=route; m.userData.courseRibbon=true;
  const body=mesh(m,routeBodyGeometry(route),mat(EDGE_COLORS[route.edgeStyle]??(route.kind==='ice'?0x9ac9d1:route.kind==='neon'?0xc7a15b:0xb3916b)),0,0,0,1,1,1,route.walls?'swept-beveled-guard':'swept-open-edge-skirt');
  body.material.side=THREE.DoubleSide;body.userData.routeBody=true;
  m.userData.edgeStyle=route.edgeStyle||'stone';m.userData.guarded=!!route.walls;
  if(route.walls && ['oak_rail','rug_piping','cloud_rope','roof_copper'].includes(route.edgeStyle)){
    const sweep=getRouteRibbonRows(route),segments=getRibbonBoundarySegments(route);let last=-Infinity;
    for(let i=0;i<sweep.rows.length;i++){
      if(sweep.distances[i]-last<3.5)continue;last=sweep.distances[i];
      for(const side of[-1,1]){
        // A support post cannot seal a branch doorway or an open taper mouth.
        const exposed=segments.some(s=>s.side===side&&((s.index===i&&s.start<1e-6)||(s.index===i-1&&s.end>1-1e-6)));
        if(!exposed)continue;
        const p=sweep.rows[i][side<0?0:sweep.columns],f=sweep.frames[i];
        const post=mesh(m,new THREE.CylinderGeometry(.055,.08,.6,6),body.material,p.x+f.nx*.04*side,p.y+.12,p.z+f.nz*.04*side,1,1,1,'guard-support-post');
        post.userData.structuralGuard=true;post.userData.guardRow=i;post.userData.guardSide=side;
      }
    }
  }
  return m;
}

// Receiving docks are also legitimate decal supports. Tiny sampling nudges
// handle float32 endpoint edges without moving the authored checkpoint itself.
function surfaceSupport(track, point) {
  let best=null;
  for(const route of track.routes||[]){
    let hit=nearestRouteSurface([route],point.x,point.z,point.y+.25);
    if(!hit)for(const [dx,dz]of[[.0001,0],[-.0001,0],[0,.0001],[0,-.0001]]){hit=nearestRouteSurface([route],point.x+dx,point.z+dz,point.y+.25);if(hit)break;}
    if(hit&&Math.abs(hit.y-point.y)<.3&&(!best||Math.abs(hit.y-point.y)<best.difference))best={route,hit,difference:Math.abs(hit.y-point.y)};
  }
  if(best)return best;
  const p=(track.platforms||[]).find(p=>Math.abs(p.y-point.y)<.3&&Math.abs(p.x-point.x)<=p.w/2&&Math.abs(p.z-point.z)<=p.d/2);
  if(p){const route={id:`platform-${track.platforms.indexOf(p)}`,width:p.w,points:[{x:p.x,y:p.y,z:p.z-p.d/2},{x:p.x,y:p.y,z:p.z+p.d/2}]};return{route,platform:p,hit:{y:p.y,normalX:-1,normalZ:0}};}
  return null;
}
function overlayMaterial(color, map=null, opacity=1) {
  return new THREE.MeshBasicMaterial({color,map,transparent:true,opacity,side:THREE.DoubleSide,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-3});
}
function runeTexture(kind='checkpoint') {
  const size=128,pixels=new Uint8Array(size*size*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(x+.5-size/2)/(size/2),dz=(y+.5-size/2)/(size/2),r=Math.hypot(dx,dz),a=Math.atan2(dz,dx);
    let lit=Math.abs(r-.88)<.027||Math.abs(r-.69)<.018;
    if(kind==='checkpoint')lit||=(r>.71&&r<.84&&Math.abs(Math.sin(a*8))<.13)||(Math.abs(dx)<.045&&Math.abs(dz)<.38)||(Math.abs(dz)<.045&&Math.abs(dx)<.38)||(r>.36&&r<.48&&Math.abs(Math.sin(a*4))<.14);
    else lit||=Math.abs(r-.21)<.035||[.35,.43,.51,.59,.77].some(v=>Math.abs(r-v)<.009)||(r<.23);
    const i=(y*size+x)*4;pixels[i]=pixels[i+1]=pixels[i+2]=255;pixels[i+3]=lit?230:kind==='record'&&r<.9?210:0;
  }
  const texture=new THREE.DataTexture(pixels,size,size);texture.needsUpdate=true;texture.center.set(.5,.5);return texture;
}
function checkpointBeacons(track,parent,dynamic) {
  dynamic.checkpoints=[];
  for(const[index,def]of(track.checkpoints||[]).entries()){
    const support=surfaceSupport(track,def);if(!support)throw new Error(`${track.id}: checkpoint ${index} has no visible support`);
    const {route,hit}=support,data=getRouteRibbonRows(route);
    let closest=0;for(let i=1;i<data.points.length;i++)if(Math.hypot(data.points[i].x-def.x,data.points[i].z-def.z)<Math.hypot(data.points[closest].x-def.x,data.points[closest].z-def.z))closest=i;
    const f=data.frames[closest],side=index%2?-1:1;
    const anchor=resolveSceneryPosition(track,{x:def.x+f.nx*(route.width/2+1.3)*side,z:def.z+f.nz*(route.width/2+1.3)*side,radius:.7,name:'checkpoint-lantern'});
    const g=new THREE.Group();g.name=`checkpoint-beacon-${index+1}`;g.position.set(anchor.x,hit.y,anchor.z);g.userData.checkpointBeacon=true;g.userData.cameraOcclusionIgnore=true;parent.add(g);
    const crystalMaterial=mat(0xb6c0f5,.24).clone(),trimMaterial=mat(0xd9d0ed,.12).clone();
    mesh(g,new THREE.CylinderGeometry(.43,.55,.17,6),trimMaterial,0,.08,0,1,1,1,'checkpoint-lantern-foot');
    mesh(g,new THREE.CylinderGeometry(.19,.25,1.4,6),trimMaterial,0,.85,0,1,1,1,'checkpoint-lantern-pillar');
    const lantern=mesh(g,new THREE.OctahedronGeometry(.48,0),crystalMaterial,0,1.92,0,.82,1.45,.82,'checkpoint-crystal-lantern');
    for(const y of [1.39,2.45])mesh(g,new THREE.CylinderGeometry(.36,.36,.08,6),trimMaterial,0,y,0);
    const guardian=new THREE.Group();guardian.name=index%2?'checkpoint-fairy-cat':'checkpoint-mini-owl';guardian.position.set(.45,2.5,0);guardian.scale.setScalar(.43);g.add(guardian);
    ball(guardian,0xe2ddf8,0,.32,0,.38,1,1.12,1);ball(guardian,0xf8f0ff,0,.75,.05,.34);
    for(const side of[-1,1]){const ear=mesh(guardian,new THREE.ConeGeometry(.14,.3,3),mat(0xc4bce8),side*.22,1.05,.06);ear.rotation.z=side*-.22;ball(guardian,0xbddef5,side*.44,.4,-.1,.28,1.5,.4,.7);}
    eyes(guardian,.78,.34,.13,false);ball(guardian,0xf2c77e,0,.64,.37,.07);
    const texture=runeTexture(),rune=mesh(parent,surfaceOverlayGeometry(route,{x:def.x,z:def.z,shape:'circle',radius:Math.min(1.3,route.width/2-.4),offset:.06}),overlayMaterial(0xc4c6ff,texture),0,0,0,1,1,1,'checkpoint-ground-rune');rune.castShadow=false;
    rune.userData.cameraOcclusionIgnore=true;rune.userData.supportRoute=route;rune.userData.checkpointIndex=index;
    const particles=new THREE.Group();particles.name='checkpoint-rising-particles';g.add(particles);
    for(let k=0;k<10;k++){const spark=mesh(particles,new THREE.OctahedronGeometry(.055,0),crystalMaterial);spark.castShadow=false;spark.userData.seed=k;}
    const entry={def,index,mesh:g,lantern,rune,guardian,particles,active:false,pulse:0,crystalMaterial,trimMaterial,baseY:guardian.position.y};dynamic.checkpoints.push(entry);
  }
}
export function activateCheckpoint(dynamic,index) {
  const entry=dynamic.checkpoints?.[index];if(!entry||entry.active)return false;
  entry.active=true;entry.pulse=1;entry.crystalMaterial.color.setHex(0xffd36f);entry.crystalMaterial.emissive.setHex(0xffc34c);entry.crystalMaterial.emissiveIntensity=.75;
  entry.rune.material.color.setHex(0xffd984);return true;
}

function eyes(group,y=.7,z=.52,space=.2,smile=true) {
  for(const side of [-1,1]) {
    ball(group,0x342942,side*space,y,z,.075,1,1.2,.5);
    ball(group,0xffffff,side*space-.018,y+.025,z+.035,.024);
    ball(group,0xffa7ad,side*(space+.12),y-.11,z-.015,.08,1,.44,.25);
  }
  if(smile) {
    const mouth=mesh(group,new THREE.TorusGeometry(.12,.022,5,12,Math.PI),mat(0x704e52),0,y-.13,z+.015);
    mouth.rotation.z=Math.PI;
  }
}
// A bloom used to cost seven opaque and seven shadow draws. Keep its
// individual camera-clearance bounds, but bake a color-indexed flower once.
const flowers = new Map();
function flower(parent,x,y,z,color=0xffa5ce,scale=1) {
  if(!flowers.has(color)){
    const parts=[tintGeometry(new THREE.CylinderGeometry(.025,.025,.34,8).translate(0,.17,0),0x62a84c)];
    for(let k=0;k<5;k++){
      const a=k*Math.PI*.4;
      parts.push(tintGeometry(sphereGeo.clone().scale(.1,.05,.1).translate(Math.cos(a)*.12,.37,Math.sin(a)*.12),color));
    }
    parts.push(tintGeometry(sphereGeo.clone().scale(.065,.065,.065).translate(0,.41,0),0xffd64a));
    flowers.set(color,keepShared(mergeGeometries(parts)));
    parts.forEach(part=>part.dispose());
  }
  const bunch=mesh(parent,flowers.get(color),palette(),x,y,z,scale,scale,scale,'flower-bush');
  bunch.userData.decorativeProp=true;
}
// Collapse rigid siblings within a single animation or cutaway scope. Never
// merge independent wheels, feet, helper pulses or opposite track borders.
function joinPaintedParts(g, exclude=[]) {
  const meshes=g.children.filter(m=>m.isMesh && m.material.isMeshToonMaterial && !m.material.map &&
    !m.material.transparent && !m.material.emissiveIntensity && !m.material.vertexColors && !exclude.includes(m));
  if(meshes.length<2)return;
  const parts=meshes.map(m=>{
    m.updateMatrix();
    const part=m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone();
    return tintGeometry(part.applyMatrix4(m.matrix),m.material.color);
  });
  const solid=mesh(g,mergeGeometries(parts),palette(),0,0,0,1,1,1,'brushwork');
  solid.castShadow=meshes.some(m=>m.castShadow);
  for(const part of parts)part.dispose();
  g.remove(...meshes);
}
function tree(parent,x,y,z,scale=1,pine=false) {
  const g=new THREE.Group();g.position.set(x,y,z);g.scale.setScalar(scale);g.name=pine?'snowy-pine':'storybook-tree';g.userData.decorativeProp=true;parent.add(g);
  mesh(g,new THREE.CylinderGeometry(.25,.48,2.8,7),mat(0x9a6741),0,1.4,0);
  if(pine) {
    for(let j=0;j<3;j++){
      mesh(g,new THREE.ConeGeometry(1.5-j*.26,2.4,7),mat(0x4ba19c),0,2+j*.85,0);
      mesh(g,new THREE.ConeGeometry(1.25-j*.25,1.8,7),mat(0xf1fbff),0,2.45+j*.85,0);
    }
  } else {
    for(const [dx,dy,dz,r] of [[0,3.3,0,1.6],[-1,2.8,.25,1.1],[.9,3,-.3,1.3]])ball(g,0x73c774,dx,dy,dz,r,1,.87,1);
    ball(g,0xabe78a,-.4,3.8,.7,.75);
    for(let i=0;i<9;i++){
      const theta=i*2.4;
      ball(g,i%2?0xbddc76:0x86cb65,Math.sin(theta)*1.34,3.45+.3*Math.cos(i*5),Math.cos(theta)*1.1,.49);
    }
  }
  joinPaintedParts(g);
  return g;
}
function cloud(parent,x,y,z,scale=1,color=0xfff9fe,face=false) {
  const g=new THREE.Group();g.position.set(x,y,z);g.scale.setScalar(scale);g.name='storybook-cloud';g.userData.decorativeProp=true;g.userData.motionRadius=1.4;parent.add(g);
  for(const [cx,cy,cz,r] of [[-1,0,0,.85],[0,.4,0,1.1],[1,0,0,.8],[.2,-.15,.15,.9]])ball(g,color,cx,cy,cz,r,1,.82,1);
  if(face) eyes(g,.25,.98,.28);
  return g;
}
function teacup(parent,x,y,z,s=1) {
  const g=new THREE.Group();g.name='porcelain-teacup';g.userData.decorativeProp=true;g.position.set(x,y,z);g.scale.setScalar(s);parent.add(g);
  mesh(g,new THREE.CylinderGeometry(.85,.55,1.1,16,1,true),mat(0xffe6bd),0,.6,0);
  mesh(g,new THREE.CylinderGeometry(.72,.72,.035,18),mat(0xa4653b),0,1.08,0);
  mesh(g,new THREE.CylinderGeometry(1.1,.98,.1,18),mat(0xfff1d6),0,.06,0);
  const handle=mesh(g,new THREE.TorusGeometry(.45,.13,7,16),mat(0xffdb98),1,.65,0);handle.rotation.y=Math.PI/2;
  for(let i=0;i<5;i++)flower(g,Math.cos(i*1.26)*.67,.25,Math.sin(i*1.26)*.67,0xe8ad66,.35);
  return g;
}
function book(parent,x,y,z,w=2,d=3,h=.5,color=0x7962b7) {
  const g=new THREE.Group();g.position.set(x,y,z);g.name='hardcover-book';parent.add(g);
  box(g,0xffefc7,0,h*.5,0,w*.92,h*.7,d*.95);
  for(const cy of [.06,h-.06])box(g,color,0,cy,0,w,.12,d);
  box(g,color,-w*.48,h*.5,0,.13,h,d);
  box(g,0xe4bc6a,0,h+.055,0,w*.56,.025,d*.72);
  return g;
}
function house(parent,x,y,z,scale=1,color=0xffc8a4,angle=0,roofY=0) {
  const g=new THREE.Group();g.name='half-timbered-house';g.userData.decorativeProp=true;g.position.set(x,y,z);g.rotation.y=angle;g.scale.setScalar(scale);parent.add(g);
  box(g,color,0,3,0,5,6,5);
  for(const sx of [-2.48,0,2.48])box(g,0x8d5d49,sx,3,2.53,.16,6,.12);
  for(const yy of [.3,3,5.7])box(g,0x8d5d49,0,yy,2.55,5.1,.16,.12);
  rod(g,{x:-2.4,y:3,z:2.57},{x:0,y:5.7,z:2.57},.07,0x8d5d49);
  rod(g,{x:2.4,y:3,z:2.57},{x:0,y:5.7,z:2.57},.07,0x8d5d49);
  const roof=mesh(g,new THREE.CylinderGeometry(3.9,3.9,5.7,3,1),mat(0xcb7354),0,6.45+roofY,0);roof.rotation.z=Math.PI/2;roof.rotation.y=Math.PI/2;
  box(g,0x7d9eaf,-1.25,4.4,2.61,1.05,1.2,.07);box(g,0x7d9eaf,1.25,4.4,2.61,1.05,1.2,.07);
  for(const sx of [-1.25,1.25]){
    box(g,0xffecc1,sx,4.4,2.68,.06,1.26,.05);box(g,0xffecc1,sx,4.4,2.68,1.1,.06,.05);
    box(g,0x9b6848,sx,3.65,2.8,1.35,.24,.5);
    for(let i=0;i<3;i++)flower(g,sx+(i-1)*.36,3.8,2.85,[0xffa0c3,0xffe987,0xa5d9ff][i],.5);
  }
  box(g,0x977253,0,1.1,2.62,1.2,2.2,.1);
  for(let i=0;i<7;i++){const awn=box(g,i%2?0xfff2d4:0xf49785,(i-3)*.65,2.8,3.1,.65,.12,1.5);awn.rotation.x=.22;}
  box(g,0xb67754,-1.65,7.4,-.7,.9,2,.85);
  return g;
}
function fountain(parent,x,y,z,s=1) {
  const g=new THREE.Group();g.name='town-fountain';g.userData.decorativeProp=true;g.position.set(x,y,z);g.scale.setScalar(s);parent.add(g);
  mesh(g,new THREE.CylinderGeometry(2,2.2,.45,24),mat(0xb8d6db),0,.2,0);
  mesh(g,new THREE.CylinderGeometry(1.8,1.8,.03,24),mat(0x6adddf,.16),0,.44,0);
  mesh(g,new THREE.CylinderGeometry(.4,.65,1.8,12),mat(0xe4e4ce),0,1.2,0);
  mesh(g,new THREE.CylinderGeometry(1,.45,.3,16),mat(0xd4e2d9),0,2.15,0);
  ball(g,0xa6f3ff,0,2.6,0,.35,1,1.8,1);
  return g;
}
function clocktower(parent,x,y,z,s=1) {
  const g=new THREE.Group();g.name='gilded-clocktower';g.userData.decorativeProp=true;g.position.set(x,y,z);g.scale.setScalar(s);parent.add(g);
  box(g,0xeccda1,0,5,0,4.8,10,4.8);
  for(const dx of [-2.3,2.3])box(g,0xd0ac79,dx,5,2.45,.3,10,.2);
  const dial=mesh(g,new THREE.CylinderGeometry(2.3,2.3,.24,32),mat(0xf5d57f),0,7.5,2.6);dial.rotation.x=Math.PI/2;
  const ring=mesh(g,new THREE.TorusGeometry(2.08,.10,8,32),mat(0xb78a35),0,7.5,2.77);
  for(let i=0;i<12;i++){const a=i*Math.PI/6;const tick=box(g,0x80623d,Math.sin(a)*1.8,7.5+Math.cos(a)*1.8,2.8,.09,.24,.04);tick.rotation.z=-a;}
  const hand=box(g,0x88612f,.35,7.95,2.85,.1,1.3,.06);hand.rotation.z=-.62;
  box(g,0x88612f,-.4,7.5,2.87,.9,.1,.06);
  mesh(g,new THREE.ConeGeometry(3.6,3.4,4),mat(0xca7754),0,12,0).rotation.y=Math.PI/4;
  for(const dx of [-1.5,1.5])rod(g,{x:dx,y:4.8,z:2.9},{x:dx+.3,y:2.3,z:2.9},.07,0xb88b39);
  return g;
}

function decorateCourseRoute(group,route) {
  if(route.section==='toy_train'){
    const trainGroup=new THREE.Group();trainGroup.name='wooden-toy-train-track';group.add(trainGroup);
    const sweep=getRouteRibbonRows(route);
    for(const side of [-1,1])lineTube(trainGroup,sweep.rows.map(row=>({...row[side<0?2:6],y:row[side<0?2:6].y+.12})),.035,0x867b73);
    const stride=Math.max(1,Math.floor(route.points.length/26));for(let i=0;i<route.points.length;i+=stride){const row=sweep.rows[i];rod(trainGroup,{...row[1],y:row[1].y+.11},{...row[7],y:row[7].y+.11},.04,0xb98b5b);}
    const p=route.points[Math.floor(route.points.length*.6)],f=frame(route.points,Math.floor(route.points.length*.6)),engine=new THREE.Group();engine.name='wooden-toy-locomotive';engine.position.set(p.x+f.nx*(route.width*.5+1),p.y,p.z+f.nz*(route.width*.5+1));engine.rotation.y=Math.atan2(f.tx,f.tz);group.add(engine);
    box(engine,0x89bdb1,0,.4,0,1.3,.65,2.6);box(engine,0xdf9b88,0,1,-.7,1.3,.7,.9);box(engine,0xe8c986,0,1.5,-.7,1.5,.2,1.1);mesh(engine,new THREE.CylinderGeometry(.2,.25,.55,10),mat(0xb47561),0,1.1,.6);
    for(const side of [-1,1])for(const z of [-.75,.75]){const wheel=mesh(engine,new THREE.CylinderGeometry(.3,.3,.17,10),mat(0xc79759),side*.7,.22,z);wheel.rotation.z=Math.PI/2;}
  }
  if(route.section==='terracotta_rooftops'){
    const stride=Math.max(1,Math.floor(route.points.length/35));
    const sweep=getRouteRibbonRows(route);
    for(let i=0;i<route.points.length;i+=stride)lineTube(group,sweep.rows[i].map(p=>({...p,y:p.y+.09})),.022,0xa65f49);
    for(const column of [1,4,7])lineTube(group,sweep.rows.map(row=>({...row[column],y:row[column].y+.09})),.022,0xe3a678);
  }
  if(route.section==='canal_bridges'){
    for(let k=0;k<2;k++){
      const lo=Math.floor(route.points.length*k/2),hi=Math.min(route.points.length-1,Math.floor(route.points.length*(k+1)/2)),ps=route.points.slice(lo,hi+1),base=Math.min(...ps.map(p=>p.y))-2;
      for(const side of [-1,1]){
        const positions=[],indices=[];
        ps.forEach((p,i)=>{const f=frame(ps,i),x=p.x+f.nx*(route.width*.48)*side,z=p.z+f.nz*(route.width*.48)*side;positions.push(x,p.y-.12,z,x,base+Math.sin(i/(ps.length-1)*Math.PI)*1.6,z);if(i<ps.length-1){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2);}});
        const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setIndex(indices);geo.computeVertexNormals();const material=mat(0xc6bca1);material.side=THREE.DoubleSide;mesh(group,geo,material,0,0,0,1,1,1,'arched-canal-bridge');
      }
    }
  }
}

export function createFairytaleProp(def, supportRoute=null) {
  const g=new THREE.Group();g.name=`fairytale-${def.type}`;g.position.set(def.x,def.y,def.z);
  const parts={},type=({snow_bunnies:'snow_bunny',penguins:'penguin'})[def.type]||def.type;
  if(type==='hedgehog') {
    ball(g,0xb68a5c,0,.42,0,.57,1.3,.8,1); ball(g,0xffddb3,0,.42,.45,.4,1,.8,1);
    for(let i=0;i<12;i++){const a=i*2.4;const spine=mesh(g,new THREE.ConeGeometry(.13,.45,5),mat(i%2?0x8e6846:0xd5af7d),Math.cos(a)*.4,.72+(i%3)*.06,Math.sin(a)*.34-.12);spine.rotation.z=Math.cos(a)*-.8;}
    eyes(g,.51,.78,.13);ball(g,0x694b40,0,.4,.83,.09);
    parts.feet=[ball(g,0x9b7156,-.25,.09,.2,.12),ball(g,0x9b7156,.25,.09,.2,.12)];
  } else if(type==='toy_mouse') {
    ball(g,0xc99b58,0,.42,0,.54,1,.8,1.25);ball(g,0xd9b371,0,.52,.43,.31);
    for(const side of [-1,1]){ball(g,0xc69251,side*.3,.85,.3,.24,1,1,.3);ball(g,0xf0bdab,side*.3,.85,.36,.15,1,1,.2);ball(g,0x79573e,side*.38,.12,-.2,.17);}
    eyes(g,.58,.68,.12);const key=mesh(g,new THREE.TorusGeometry(.22,.06,6,14),mat(0xffcf60),.6,.6,-.15);key.rotation.y=Math.PI/2;parts.spinner=key;
    lineTube(g,[{x:0,y:.3,z:-.5},{x:.4,y:.5,z:-.9},{x:.5,y:.8,z:-1.05}],.035,0xc58c69);
  } else if(type==='willow_branch' && def.variant==='bakery_awning') {
    const awning=new THREE.Group();g.add(awning);parts.branch=awning;
    for(let i=0;i<7;i++)box(awning,i%2?0xfff1d0:0xe8897c,(i-3)*.48,.05,0,.48,.11,2.5,'striped-bakery-awning');
    for(const side of [-1,1])rod(g,{x:side*1.7,y:-1.4,z:-1.1},{x:side*1.7,y:0,z:1.1},.065,0x95694f);
  } else if(type==='willow_branch') {
    const trunk=mesh(g,new THREE.CylinderGeometry(.65,1.1,6,9),mat(0x976742),-2.6,2.5,0);trunk.rotation.z=-.10;
    const branch=new THREE.Group();g.add(branch);parts.branch=branch;
    lineTube(branch,[{x:-2.6,y:1,z:0},{x:-1.4,y:.35,z:0},{x:0,y:.2,z:0},{x:1.5,y:.9,z:0}],.28,0xaf8357);
    for(let i=0;i<5;i++){ball(g,0x88c875,-3+i*.5,5.1+Math.sin(i)*.4,0,1.4,1,.7,1);lineTube(g,[{x:-3+i*.6,y:5,z:.6},{x:-2.8+i*.6,y:3.5,z:.65},{x:-3+i*.6,y:2.4,z:.5}],.07,0x9ccf78);}
    const face=new THREE.Group();face.position.set(-2.5,1.8,.55);g.add(face);eyes(face,.6,.1,.2);
  } else if(type==='ducklings' || type==='sheep' || type==='snow_bunny' || type==='penguin') {
    parts.feet=[];
    const count=type==='ducklings'?4:type==='sheep'?2:1;
    for(let i=0;i<count;i++) {
      const c=new THREE.Group();c.position.x=(i-(count-1)/2)*.85;g.add(c);
      if(type==='ducklings') {
        ball(c,0xffdd58,0,.36,0,.36,1,.9,1.2);ball(c,0xffe781,0,.65,.2,.26);
        ball(c,0xf4a346,0,.57,.46,.14,1,.45,1.3);eyes(c,.71,.41,.09,false);
      } else if(type==='sheep') {
        for(let j=0;j<6;j++){const a=j*Math.PI/3;ball(c,0xfff8ed,Math.cos(a)*.28,.55+(j%2)*.13,Math.sin(a)*.28,.34);}
        ball(c,0xcda88f,0,.65,.48,.26,.8,1,1);eyes(c,.7,.69,.09);
      } else if(type==='snow_bunny') {
        ball(c,0xf8fbff,0,.4,0,.43,1,.8,1.3);ball(c,0xffffff,0,.7,.28,.29);
        for(const side of [-1,1]){ball(c,0xf6faff,side*.15,1.12,.28,.18,.7,2.4,.55);ball(c,0xf4c4d7,side*.15,1.12,.37,.11,.5,2,.2);}
        eyes(c,.76,.51,.1);
      } else {
        ball(c,0x4f7397,0,.52,0,.45,.9,1.25,1);ball(c,0xfff5de,0,.45,.35,.3,.8,1.2,.4);ball(c,0xffc36b,0,.69,.44,.13,1,.4,1.2);eyes(c,.85,.38,.13,false);
      }
      for(const side of [-1,1])parts.feet.push(ball(c,type==='sheep'?0xb1937b:0xf4b667,side*.18,.08,.04,.12,1,.55,1.7));
    }
  } else if(type==='wind_cloud') {
    if(def.variant==='chimney'){
      box(g,0xbf7b5b,0,-.7,0,2.1,1.4,2.1,'warm-brick-chimney');
      box(g,0xe3b990,0,.02,0,2.45,.22,2.45);
      box(g,0x74605a,0,.15,0,1.5,.035,1.5);
      for(let k=0;k<3;k++)for(const side of [-1,1])box(g,0xe2ac83,side*.6,-.3-k*.4,1.06,.9,.035,.025);
    }
    const puff=cloud(g,0,def.variant==='chimney'?2.4:1,0,def.variant==='chimney'?.55:.9,0xfff6fc,true);parts.cloud=puff;
    const gust=new THREE.Group();gust.name='sparkling-cloud-updraft';g.add(gust);parts.gust=gust;
    for(let i=0;i<3;i++){const points=[];for(let k=0;k<=16;k++){const t=k/16,a=t*Math.PI*2+i;points.push({x:Math.cos(a)*(.45+t*.4),y:.2+t*3.5,z:Math.sin(a)*(.45+t*.4)});}lineTube(gust,points,.045,[0xb7eaff,0xffe7ad,0xdeb6ff][i]);}
  } else if(type==='steam_vent') {
    const gust=new THREE.Group();gust.name='glowing-tornado-steam-launch';g.add(gust);parts.gust=gust;
    const height=Math.max(5,(def.target?.y??def.y+10.5)-def.y);
    for(let j=0;j<4;j++){
      const ps=Array.from({length:90},(_,i)=>{const t=i/89,a=t*Math.PI*8+j*Math.PI/2,r=.75+t*1.1;return{x:Math.cos(a)*r,y:.2+t*height,z:Math.sin(a)*r};});
      const steam=lineTube(gust,ps,.10,j%2?0xf7f4df:0xcdf0ef);steam.material=new THREE.MeshBasicMaterial({color:j%2?0xffe8ab:0xd9ffff,transparent:true,opacity:.6,depthWrite:false});
    }
  } else if(type==='turntable') {
    const pancake=def.variant==='pancake',texture=runeTexture('record');
    const spinner=new THREE.Group();spinner.name='projected-turntable-surface';g.add(spinner);parts.spinner=spinner;
    if(supportRoute){
      const geo=surfaceOverlayGeometry(supportRoute,{x:def.x,z:def.z,shape:'circle',radius:Math.min(def.r||1.2,supportRoute.width/2-.4),offset:.05});geo.translate(-def.x,-def.y,-def.z);
      const record=mesh(spinner,geo,overlayMaterial(pancake?0xf5ce83:0x82729e,texture),0,0,0,1,1,1,'turntable-ground-disc');record.userData.supportRoute=supportRoute;parts.surfaceTexture=texture;
    }else mesh(spinner,new THREE.CylinderGeometry(1.12,1.12,.03,32),mat(0x82729e),0,.05,0);
  } else if(type==='toaster') {
    const body=box(g,0xf1bd56,0,.42,0,1.9,.9,1.35);body.geometry=new THREE.BoxGeometry(1,1,1,2,2,2);
    for(const side of [-1,1]){box(g,0x725848,side*.45,.9,0,.56,.035,.93);box(g,0xffdf8b,side*.45,.91,.48,.6,.08,.08);}
    ball(g,0xb17c32,1,.42,0,.12);box(g,0x9a6941,1,.6,0,.1,.16,.15);
    parts.toast=[];for(const side of [-1,1]){const slice=new THREE.Group();slice.position.set(side*.45,.84,0);g.add(slice);box(slice,0xc88a4c,0,.18,0,.51,.48,.13);ball(slice,0xcc9254,0,.51,0,.26,1,.65,.27);box(slice,0xffe0a1,0,.2,.073,.39,.34,.025);slice.userData.baseY=.84;parts.toast.push(slice);}
    for(const dx of [-.65,.65])ball(g,0x815f49,dx,.03,.4,.1);
  } else if(type==='spellbook_bridge') {
    const cover=box(g,0x9a6dc6,0,-.12,0,2.2,.14,1.6);parts.leftPage=new THREE.Group();parts.rightPage=new THREE.Group();g.add(parts.leftPage,parts.rightPage);
    for(const side of [-1,1]){const hinge=side<0?parts.leftPage:parts.rightPage;box(hinge,0xfff2c9,side*.51,0,0,1.02,.09,1.42);for(let i=0;i<5;i++)box(hinge,0xcaa875,side*.52,.052,(i-2)*.2,.7,.008,.025);}
    const glow=mesh(g,new THREE.RingGeometry(.8,1.05,24),new THREE.MeshBasicMaterial({color:0xffd879,transparent:true,opacity:.24,side:THREE.DoubleSide,depthWrite:false}),0,-.28,0);glow.rotation.x=-Math.PI/2;
  }
  if(type==='hedgehog'||type==='willow_branch')joinPaintedParts(g,parts.feet);
  if(g.children.length===1 && g.children[0].isGroup) {const wrapper=g.children[0];g.add(...wrapper.children);g.remove(wrapper);}
  if(['hedgehog','toy_mouse','willow_branch','wind_cloud','toaster'].includes(type)){
    parts.burst=[];
    for(let i=0;i<7;i++){
      const spark=mesh(g,new THREE.OctahedronGeometry(.13,0),mat(i%2?0xffa4ca:0xffe69a,.65),0,.65,0);
      spark.name=i%2?'helper-heart-spark':'helper-star-spark';spark.visible=false;spark.userData.burstSeed=i;parts.burst.push(spark);
    }
  }
  return {def,mesh:g,animatedParts:parts,baseY:def.y,phase:def.phase||0,pulse:0};
}

function allFloorPoints(track) { return [...track.platforms.map(p=>({x:p.x,y:p.y,z:p.z})),...(track.routes||[]).flatMap(r=>r.points),...(track.chutes||[]).flatMap(c=>c.points)]; }
function boundsOf(points,pad=0) { return {minX:Math.min(...points.map(p=>p.x))-pad,maxX:Math.max(...points.map(p=>p.x))+pad,minY:Math.min(...points.map(p=>p.y)),maxY:Math.max(...points.map(p=>p.y)),minZ:Math.min(...points.map(p=>p.z))-pad,maxZ:Math.max(...points.map(p=>p.z))+pad}; }
function addEnvironment(group,name) {const g=new THREE.Group();g.name=name;group.add(g);return g;}
function routeSamples(track,step=12) {
  const out=[],routes=(track.routes||[]).filter(r=>!r.secret);
  // Spread dressing across every act before taking additional samples on one road.
  for(let k=0;k<step;k++)for(const route of routes){
    const fraction=k===0?.5:k/step;
    const i=Math.min(route.points.length-1,Math.floor(fraction*(route.points.length-1)));
    out.push({p:route.points[i],f:frame(route.points,i),route});
  }
  return out;
}
function catchTerrain(track,group,b,base,color,name,zone=null) {
  const water=(track.fallZones||[]).filter(z=>z.type==='water');
  const xs=[b.minX,b.maxX],zs=[b.minZ,b.maxZ], levels=new Map();
  for(const z of water){xs.push(Math.max(b.minX,Math.min(b.maxX,z.x-z.w/2)),Math.max(b.minX,Math.min(b.maxX,z.x+z.w/2)));zs.push(Math.max(b.minZ,Math.min(b.maxZ,z.z-z.d/2)),Math.max(b.minZ,Math.min(b.maxZ,z.z+z.d/2)));}
  const sorted=a=>[...new Set(a)].sort((a,b)=>a-b),xx=sorted(xs),zz=sorted(zs);
  for(let i=1;i<xx.length;i++)for(let j=1;j<zz.length;j++){
    const x=(xx[i-1]+xx[i])/2,z=(zz[j-1]+zz[j])/2;
    const zones=water.filter(q=>Math.abs(x-q.x)<=q.w/2&&Math.abs(z-q.z)<=q.d/2);
    const top=zones.length?Math.min(base,...zones.map(q=>q.y-.5)):base;
    if(!levels.has(top))levels.set(top,[]);
    const w=xx[i]-xx[i-1],d=zz[j]-zz[j-1];
    levels.get(top).push(new THREE.BoxGeometry(w,6,d,Math.ceil(w/20),1,Math.ceil(d/20)).translate(x,top-3,z));
  }
  for (const [top,parts] of levels){
    const tile=mesh(group,mergeGeometries(parts),mat(color),0,0,0,1,1,1,name);
    parts.forEach(part=>part.dispose());
    if(zone&&top===base){tile.userData.fallZoneId=zone.id;tile.userData.contactY=top;}
  }
}
function groundedWorld(track,group,scope=null) {
  const g=addEnvironment(group,'environment-grounded-terrain');
  const routes=scope||track.routes,points=routes.flatMap(r=>r.points),b=boundsOf(points,track.index===0?95:15),floor=track.fallZones?.find(z=>z.fallback)?.y??b.minY-2.5;
  catchTerrain(track,g,b,floor,track.index===3?0x86b96b:0x98c878,'grounded-terrain',track.fallZones?.find(z=>z.fallback));
  const sample=routeSamples({...track,routes},4);
  for(let i=0;i<Math.min(sample.length,24);i++) {
    const {p,f,route}=sample[i],side=i%2?1:-1,x=p.x+f.nx*(route.width/2+5.5)*side,z=p.z+f.nz*(route.width/2+5.5)*side;
    // Each piece is moved independently by enforceSceneryClearance. Anchor
    // distant foliage on the receiving meadow, not a suspended road height.
    ball(g,i%2?0x85c978:0x65b882,x,floor-.4,z,4.3,1.4,.96+i%3*.31,1.2,'grounded-green-hill');
    if(i%2===0)tree(g,x,floor-.07,z,1.15+i%3*.34);
    else {ball(g,0xadae94,x,floor+.1,z,1.15,1.3,.65,1,'meadow-rock');flower(g,x-1.1,floor,z,0xffbbda);}
    for(let k=0;k<3;k++)flower(g,p.x+f.nx*(route.width/2+.45+k*.25)*side,floor,p.z+f.nz*(route.width/2+.5)*side+(k-1)*.4,[0xffa3c8,0xffe16c,0xe5c9ff][k],.85);
  }
  return g;
}
function indoorWorld(track,group,isKitchen=false,scope=null) {
  const g=addEnvironment(group,isKitchen?'environment-sunlit-kitchen':'environment-sunlit-living-room');
  const points=(scope||track.routes).flatMap(r=>r.points),b=boundsOf(points,13),floor=b.minY-2.8,w=b.maxX-b.minX,d=b.maxZ-b.minZ;
  box(g,0xbc895e,(b.minX+b.maxX)/2,floor-.5,(b.minZ+b.maxZ)/2,w,.6,d,'room-floor');
  roomPanel(g,0xf3dcba,(b.minX+b.maxX)/2,floor+12,b.minZ-1,w+2,24,0,'sunlit-room-wall');
  roomPanel(g,0xd3b591,b.minX-1,floor+12,(b.minZ+b.maxZ)/2,d+2,24,Math.PI/2,'sunlit-room-side-wall');
  for(const x of [b.minX+w*.22,b.minX+w*.72]){
    roomPanel(g,0xb7e2e8,x,floor+12,b.minZ-.54,9,12,0,'sunlit-window');
    for(const side of [-1,1])roomPanel(g,0xfff1d1,x+side*4.7,floor+12,b.minZ-.3,.4,12.7);
    for(const yy of [floor+5.8,floor+12,floor+18.2])roomPanel(g,0xfff1d1,x,yy,b.minZ-.3,9.8,.35);
    roomPanel(g,0xfff1d1,x,floor+12,b.minZ-.3,.3,12);
  }
  const start=track.start;
  if(!scope){
    const support=surfaceSupport(track,{...start,y:start.y-.62});
    if(support){const route=support.route,f=getRouteRibbonRows(route).frames[0];
      const rug=mesh(g,surfaceOverlayGeometry(route,{x:start.x,z:start.z,w:route.width-.7,d:5,angle:Math.atan2(f.nz,f.nx)}),overlayMaterial(isKitchen?0xffebdf:0xe3bb92,coursePattern(isKitchen?'gingham':'woven_rug')),0,0,0,1,1,1,'woven-start-rug');rug.userData.supportRoute=route;}
  }
  for(const [i,route] of (scope||track.routes).entries()){
    const p=route.points[Math.floor(route.points.length*.5)];
    if(/stacked_books/.test(route.section||'')&&!isKitchen){
      const stride=Math.max(1,Math.floor(route.points.length/8));
      for(let q=0;q<route.points.length;q+=stride){const at=route.points[q];const base=Math.max(floor+.3,at.y-2.4),count=Math.max(1,Math.ceil((at.y-base)/.4));for(let j=0;j<count;j++){const nearby=route.points.filter(q=>Math.hypot(q.x-at.x,q.z-at.z)<route.width+3),drop=at.y-Math.min(at.y,...nearby.map(q=>q.y))+.55;const bk=book(g,at.x,base+j*(at.y-base)/count-drop,at.z,route.width+.5,2.8,(at.y-base)/count,[0x8071a9,0xe6a768,0x6c9b93][(q+j)%3]);bk.rotation.y=Math.sin(j*.7)*.07;}}
    }
    if(/coffee_table|upper_kitchen_counter|checkered_tablecloth/.test(route.section||'')){
      const rb=boundsOf(route.points),tw=rb.maxX-rb.minX+route.width+2,td=rb.maxZ-rb.minZ+route.width+2,tx=(rb.minX+rb.maxX)/2,tz=(rb.minZ+rb.maxZ)/2,top=rb.minY-.18;
      // A rectangle around a winding upper road filled the empty space between
      // bends and hid the lower rug/book approaches. Sweep the support beneath
      // the actual authored road instead; its underside is a camera cutaway.
      const furnitureMaterial=mat(isKitchen?0xe5bd84:0x9e6946).clone();furnitureMaterial.side=THREE.FrontSide;
      mesh(g,createRouteRibbonGeometry({...route,width:route.width+1.2}),furnitureMaterial,0,-.25,0,1,1,1,'giant-furniture-table');
      for(const fraction of [.15,.85])for(const side of [-1,1]){
        const i=Math.floor((route.points.length-1)*fraction),p=route.points[i],f=frame(route.points,i),height=p.y-.25-floor;
        const legTrack={routes:(track.routes||[]).map(r=>({...r,points:r.points.filter(q=>q.y>=floor-.5&&q.y<=p.y+.25)})).filter(r=>r.points.length>1),chutes:[]};
        const safe=resolveSceneryPosition(legTrack,{x:p.x+f.nx*(route.width/2+.7)*side,z:p.z+f.nz*(route.width/2+.7)*side,radius:.43,name:'furniture-table-leg'});
        const leg=box(g,0xa57a55,safe.x,floor+height/2,safe.z,.6,height,.6,'furniture-table-leg');leg.userData.cameraOcclusionStructure=true;
      }
      teacup(g,tx+tw*.36,top+.05,tz-td*.32,1.8);
      if(/checkered_tablecloth/.test(route.section||'')){
        const cloth=furnitureMaterial.clone();cloth.color.setHex(0xffeee1);
        mesh(g,createRouteRibbonGeometry({...route,width:route.width+.8}),cloth,0,-.16,0,1,1,1,'checkered-dining-tablecloth');
      }
    }
  }

  if(isKitchen){
    const cabinet=new THREE.Group();cabinet.name='kitchen-cabinet';cabinet.userData.decorativeProp=true;g.add(cabinet);
    box(cabinet,0xe4bd8b,b.minX+5,floor+4,b.minZ+6,8,8,7);
    for(let i=0;i<3;i++)box(cabinet,0xf5ddb7,b.minX+5,floor+1.3+i*2.3,b.minZ+9.6,7,.12,.08);
    teacup(g,b.maxX-5,floor+1,b.minZ+9,3);
  }else{
    const f=track.finish,chair=new THREE.Group();chair.name='giant-purple-armchair';chair.userData.decorativeProp=true;g.add(chair);
    box(chair,0x9b6baf,f.x+6,f.y-1.7,f.z,10,3,8);
    box(chair,0xbc87c4,f.x+9,f.y+1.2,f.z,2.5,6.5,8);teacup(g,b.maxX-5,floor,b.maxZ-5,3);
  }
  return g;
}
function townWorld(track,group,scope=null,rooftop=false) {
  const g=addEnvironment(group,rooftop?'environment-rooftop-clocktown':'environment-pastel-canal-town');
  const routes=scope||track.routes,points=routes.flatMap(r=>r.points),b=boundsOf(points,track.index===0?95:15),floor=b.minY-(rooftop?10:2);
  catchTerrain(track,g,b,rooftop?floor:(track.fallZones?.find(z=>z.fallback)?.y??floor),0xb2d4b1,'solid-town-foundation');
  const samples=routeSamples({...track,routes},3);
  for(let i=0;i<Math.min(16,samples.length);i++){
    const {p,f,route}=samples[i],side=i%2?1:-1;
    house(g,p.x+f.nx*(route.width/2+6.5)*side,p.y-(rooftop?7:1.2),p.z+f.nz*(route.width/2+6.5)*side,.95,[0xffc9b6,0xc4d7b9,0xd3c5e5,0xf7dda5][i%4],Math.atan2(-f.nx*side,-f.nz*side));
  }
  const canalRoutes=routes.filter(r=>!r.secret).slice(0,3);
  for(const route of (rooftop?canalRoutes:[])){const offset=route.points.map((p,i)=>{const f=frame(route.points,i);return {x:p.x+f.nx*(route.width/2+3.5),y:floor+.05,z:p.z+f.nz*(route.width/2+3.5)};});ribbon(g,{id:`canal-${route.id}`,points:offset,width:4,bank:0},mat(0x54ccce,.16)).name='town-canal';}
  const roundabout=routes.find(r=>/fountain|roundabout/.test(r.section||''));
  if(roundabout){const q=boundsOf(roundabout.points);fountain(g,(q.minX+q.maxX)/2,q.minY,(q.minZ+q.maxZ)/2,1.3);}
  if(rooftop){const p=track.finish;clocktower(g,p.x+6,p.y-8,p.z-2,1.8);}
  return g;
}
function cloudSea(track,group,dynamic) {
  const g=addEnvironment(group,'environment-layered-cloud-sea'),b=boundsOf(allFloorPoints(track),12);
  for(let i=0;i<28;i++){
    const t=i/27,x=b.minX+(Math.sin(i*2.399)*.5+.5)*(b.maxX-b.minX),z=b.minZ+t*(b.maxZ-b.minZ);
    const c=cloud(g,x,b.minY-7-(i%3)*2,z,2.8+(i%4)*.4,i%3?0xfffbec:0xe9d6ff);
    c.traverse(n=>{n.castShadow=false;});dynamic.clouds.push({mesh:c,baseX:x,seed:i});
  }
}
function winterWorld(track,group,dynamic) {
  const g=addEnvironment(group,'environment-hearth-frost-attic'),s=track.start;
  const hearth=track.fallZones?.find(z=>z.type==='indoor');
  box(g,0xaf7952,hearth?.x??s.x,(hearth?.y??s.y-3.42)-.6,hearth?.z??s.z+1,hearth?.w??16,.8,hearth?.d??15,'attic-oak-floor');
  for(const side of [-1,1]){roomPanel(g,0xbd9670,s.x+side*8,s.y+3.3,s.z,15,9,-side*Math.PI/2,'attic-cutaway-side-wall');rod(g,{x:s.x+side*8,y:s.y+6,z:s.z-7},{x:s.x,y:s.y+12,z:s.z-7},.23,0x956c4b);}
  const hearthProp=new THREE.Group();hearthProp.name='warm-attic-fireplace';hearthProp.userData.decorativeProp=true;g.add(hearthProp);
  box(hearthProp,0xc19b79,s.x-4,s.y+1.5,s.z+5,5,4,1.5);
  box(hearthProp,0x8b5d54,s.x-4,s.y+.7,s.z+5.8,3,2.5,.1);
  for(let i=0;i<5;i++)ball(hearthProp,[0xffbe6d,0xffdb8b,0xff945d][i%3],s.x-4+(i-2)*.4,s.y+.3+(i%2)*.3,s.z+5.9,.45,.65,1.6,.3);
  const snowBounds=boundsOf(allFloorPoints(track),12),snowLevel=track.fallZones?.find(z=>z.fallback)?.y??5;
  catchTerrain(track,g,snowBounds,snowLevel,0xe1f1f9,'glacier-snowfield',track.fallZones?.find(z=>z.fallback));
  // The open window is a physical frame, with a clear navigable center.
  const first=track.routes?.[0],exit=first?.points[Math.min(first.points.length-1,Math.floor(first.points.length*.7))]||s;
  for(const side of [-1,1])box(g,0xf1dfbc,exit.x+side*3,exit.y+2.6,exit.z,.35,5.8,.5,'open-attic-window-frame');
  box(g,0xf1dfbc,exit.x,exit.y+5.4,exit.z,6.4,.35,.5);
  for(const [i,{p,f,route}] of routeSamples(track,3).entries()){
    if(i>16)break;
    tree(g,p.x+f.nx*(route.width/2+5)*(i%2?1:-1),p.y-1,p.z+f.nz*(route.width/2+5)*(i%2?1:-1),1.3,true);
  }
  const f=track.finish;house(g,f.x+6,f.y-1,f.z-5,1.7,0xb8afad,0);cloudSea(track,g,dynamic);
  return g;
}
function libraryWorld(track,group,scope=null) {
  const g=addEnvironment(group,'environment-starlight-library'),routes=scope||track.routes,points=routes.flatMap(r=>r.points),b=boundsOf(points),landmark=track.landmarks?.find(l=>l.type==='telescope'||l.type==='library'),cx=landmark?.x??(b.minX+b.maxX)/2,cz=landmark?.z??(b.minZ+b.maxZ)/2;
  const terrace=routes.find(r=>r.section==='ascending_bookshelf_270'),radius=terrace?Math.max(...terrace.points.map(p=>Math.hypot(p.x-cx,p.z-cz)))+terrace.width*.5+3:Math.max(12,(b.maxX-b.minX)/2+5),base=b.minY-3,height=Math.max(14,b.maxY-base+7);
  const instrument=new THREE.Group();instrument.name='golden-telescope';instrument.userData.decorativeProp=true;g.add(instrument);
  mesh(instrument,new THREE.CylinderGeometry(.85,1.2,height,12),mat(0xe8bb58,.1),cx,base+height/2,cz,1,1,1,'golden-telescope-spire');
  for(let i=0;i<5;i++)mesh(instrument,new THREE.TorusGeometry(1.07,.13,8,20),mat(0xffdda0),cx,base+height*i/5,cz).rotation.x=Math.PI/2;
  const telescope=new THREE.Group();telescope.position.set(cx,base+height,cz);telescope.rotation.z=-.55;instrument.add(telescope);
  mesh(telescope,new THREE.CylinderGeometry(.65,.8,4.5,14),mat(0xe1b851),0,0,0);mesh(telescope,new THREE.CylinderGeometry(.54,.54,.08,16),mat(0x90d5f7,.3),0,2.28,0);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,x=cx+Math.cos(a)*radius,z=cz+Math.sin(a)*radius;
    const shelf=new THREE.Group();shelf.name='tall-magical-bookshelf';shelf.userData.decorativeProp=true;shelf.position.set(x,base,z);shelf.rotation.y=-a+Math.PI/2;g.add(shelf);
    box(shelf,0x8a6556,0,height/2,0,5.5,height,.5);
    for(let j=0;j<5;j++){
      const yy=1+j*(height-1)/5;
      box(shelf,0xc59a6a,0,yy,1,5.8,.18,2.4);
      for(let k=0;k<7;k++)box(shelf,[0x927ba9,0x70aaa8,0xe7ae72,0xbc7d94][(k+j+i)%4],(k-3)*.67,yy+.75,1,.48,1+(k%3)*.24,1.1);
    }
  }
  const dome=mesh(g,new THREE.SphereGeometry(radius+6,32,16,0,Math.PI*2,0,Math.PI/2),new THREE.MeshToonMaterial({color:0x283d72,emissive:0x172957,emissiveIntensity:.5,side:THREE.BackSide}),cx,base+height+3,cz,1,.7,1,'starry-observatory-dome');
  for(let i=0;i<40;i++){
    const a=i*2.399,h=.2+(i%7)/8,r=(radius+4)*Math.sqrt(1-h*h);
    const star=mesh(g,new THREE.OctahedronGeometry(.1+(i%3)*.04),mat(0xffe4a0,.8),cx+Math.cos(a)*r,base+height+3+h*(radius+4)*.7,cz+Math.sin(a)*r);star.castShadow=false;
  }
  return g;
}
function finishScenery(track,group) {
  const f=track.finish,g=addEnvironment(group,'blueprint-goal-landmark');g.position.set(f.x,f.y,f.z);
  if(track.worldType==='grounded_nature') {
    const points=[];for(let i=0;i<=24;i++){const a=Math.PI-i*Math.PI/24;points.push({x:Math.cos(a)*2.5,y:1.8+Math.sin(a)*2.5,z:0});}
    lineTube(g,points,.16,0x79ae60);for(let i=0;i<points.length;i+=2){const p=points[i];flower(g,p.x,p.y,p.z,0xffb3d1,1.5);}
  } else if(track.id.includes('living') || track.name.includes('客厅')) {
    ball(g,0xaa75bd,0,-.2,0,2.6,1.3,.18,1,'embroidered-purple-cushion');
    const rim=mesh(g,new THREE.TorusGeometry(2.3,.055,6,32),mat(0xf2d094),0,.04,0);rim.rotation.x=Math.PI/2;rim.scale.x=1.25;
  } else if(track.goalStyle==='strawberry_cake' || track.name.includes('甜点')) {
    for(let i=0;i<3;i++){
      const r=3.6-i*.8;mesh(g,new THREE.CylinderGeometry(r,r,1,24),mat(i%2?0xf9c1bc:0xfff0dd),0,-3+i,0,1,1,1,'strawberry-cake-tier');
      for(let k=0;k<9-i*2;k++){const a=k*Math.PI*2/(9-i*2);ball(g,0xf16b79,Math.cos(a)*(r-.25),-2.42+i,Math.sin(a)*(r-.25),.25,1,1.3,1);}
    }
  } else if(track.worldType==='town_street' && track.name.includes('老街')) {
    for(const side of [-1,1])box(g,0xa77c52,side*3,2.8,0,.16,5.6,.16);
    rod(g,{x:-3,y:5.2,z:0},{x:3,y:5.2,z:0},.035,0x937050);
    for(let i=0;i<8;i++){const pennant=mesh(g,new THREE.ConeGeometry(.33,.7,3),mat([0xef9aae,0xffdb79,0x93d2cf][i%3]),(i-3.5)*.7,4.8,0);pennant.rotation.z=Math.PI;}
  } else if(track.goalStyle==='belfry') {
    for(const side of [-1,1])box(g,0xf2d6a5,side*3.2,3.1,0,.55,6.2,.7);
    box(g,0xf7deb3,0,6.1,0,7,.5,2);
    mesh(g,new THREE.ConeGeometry(4.4,2.6,4),mat(0xcf865f),0,7.7,0).rotation.y=Math.PI/4;
    mesh(g,new THREE.CylinderGeometry(.6,1.05,1.5,20,1,true),mat(0xe3bb61),0,4.4,0,1,1,1,'clocktower-belfry-bell');
    mesh(g,new THREE.TorusGeometry(1.05,.09,6,24),mat(0xffd780),0,3.65,0).rotation.x=Math.PI/2;
    rod(g,{x:0,y:4.5,z:0},{x:0,y:3.65,z:0},.06,0xa77937);ball(g,0xbb8c3d,0,3.58,0,.16);
  } else if(track.goalStyle==='observatory_dome') {
    const dome=mesh(g,new THREE.SphereGeometry(4.6,24,12,0,Math.PI*2,0,Math.PI/2),mat(0x7384b6,.12),0,1.7,-5.7,1,.8,1,'observatory-goal-dome');
    const rim=mesh(g,new THREE.TorusGeometry(4.6,.12,8,32),mat(0xe9c67c),0,1.7,-5.7);rim.rotation.x=Math.PI/2;
    for(let i=0;i<4;i++){const a=i*Math.PI/4,pts=[];for(let k=0;k<=16;k++){const v=k*Math.PI/16;pts.push({x:Math.cos(v)*4.6*Math.cos(a),y:1.7+Math.sin(v)*3.68,z:-5.7+Math.cos(v)*4.6*Math.sin(a)});}lineTube(g,pts,.045,0xe3c37f);}
  } else if(track.worldType==='sky_floating') {
    for(const side of [-1,1]){box(g,0xffeac1,side*3,2,0,.5,4,.5);mesh(g,new THREE.ConeGeometry(.6,1.1,5),mat(0xf2c96c),side*3,4.5,0);}
  } else if(track.worldType==='grand_medley') {
    for(const side of [-1,1]){
      const arch=new THREE.Group();arch.position.set(side*2.1,0,-1.4);g.add(arch);
      for(const dx of [-1.9,1.9]){box(arch,0xf8e4c1,dx,2.7,0,.38,5.4,.55);mesh(arch,new THREE.ConeGeometry(.5,1.2,6),mat(0xe9bd62),dx,6.1,0);}
      mesh(arch,new THREE.TorusGeometry(1.9,.22,8,24,Math.PI),mat(0xf2ce73),0,4.65,0);
    }
  }
  return g;
}

// The v4 worlds use their approved side elevations directly. Large furniture,
// the hollow oak and skyway foundations are authored structures, rather than
// roadside props which the generic clearance pass is allowed to relocate.
function structure(node, deck=false) {
  node.userData.cameraOcclusionStructure=true;
  if(deck)node.userData.cameraOcclusionDeck=true;
  return node;
}
function flagshipKitchen(track,parent,dynamic) {
  const g=addEnvironment(parent,'flagship-kitchen-three-tier-corner');
  structure(g);
  g.userData.blueprint=track.blueprint;g.userData.tiers=[24,12,1.5];
  const anchor=track.worldAnchors?.table||{x:0,y:12,z:0,w:36,d:26};
  const tx=anchor.x,tz=anchor.z,top=anchor.y??12,tw=anchor.w??36,td=anchor.d??26;
  const floor=track.fallZones?.find(z=>z.fallback)?.y??0;
  const footprint=boundsOf(allFloorPoints(track),5),minX=Math.min(-33,footprint.minX),maxX=Math.max(36,footprint.maxX),minZ=Math.min(-35,footprint.minZ),maxZ=Math.max(31,footprint.maxZ);
  const roomW=maxX-minX,roomD=maxZ-minZ,roomX=(minX+maxX)/2,roomZ=(minZ+maxZ)/2;
  box(g,0xe9d2ad,roomX,floor-.35,roomZ,roomW,.7,roomD,'room-floor');
  for(let i=-5;i<=5;i++){
    box(g,0xc8b48f,roomX+i*6,floor+.008,roomZ,.045,.012,roomD,'kitchen-tile-grout');
    box(g,0xc8b48f,roomX,floor+.01,roomZ+i*6,roomW,.012,.045,'kitchen-tile-grout');
  }
  structure(roomPanel(g,0xf0dfbd,roomX,15,-33,roomW,32,0,'sunlit-room-wall'));
  structure(roomPanel(g,0xd8c09e,minX,15,roomZ,roomD,32,Math.PI/2,'sunlit-room-side-wall'));
  structure(roomPanel(g,0xb5e4e6,17,20,-32.9,11,14,0,'sunlit-window'));
  for(const x of [11.3,17,22.7])box(g,0xffedc5,x,20,-32.78,.22,14.4,.12);
  for(const y of [12.8,20,27.2])box(g,0xffedc5,17,y,-32.77,11.6,.22,.12);
  // One giant dining table: its continuous solid underside sits more than
  // nine metres above the lower route and fades throughout under-table play.
  const table=new THREE.Group();table.name='giant-dining-table';g.add(table);
  const tabletop=structure(box(table,0xbf8b52,tx,top-.36,tz,tw,.72,td,'giant-dining-tabletop'),true);
  tabletop.userData.tabletopElevation=top;
  for(const side of[-1,1]){
    structure(box(table,0x95653c,tx,top-1.1,tz+side*(td/2-.55),tw-.6,.9,.65,'dining-table-underdeck-apron'),true);
    for(const x of[-1,1]){
      const lx=tx+x*(tw/2-2),lz=tz+side*(td/2-2),h=top-floor-.7;
      structure(mesh(table,new THREE.CylinderGeometry(.52,.7,h,10),mat(0x98683e),lx,floor+h/2,lz,1,1,1,'giant-table-leg'));
      for(const y of [floor+.5,top-2.0])structure(mesh(table,new THREE.TorusGeometry(.65,.10,6,16),mat(0xc2935c),lx,y,lz).rotateX(Math.PI/2));
    }
  }
  for(const side of[-1,1]){
    const chair=new THREE.Group();chair.name='giant-kitchen-chair';chair.position.set(side*22,0,0);g.add(chair);
    structure(box(chair,0xa7784a,0,6.3,0,6,.6,7),true);
    for(const x of[-2.4,2.4])for(const z of[-2.8,2.8])structure(box(chair,0x8f633d,x,3.1,z,.5,6.2,.5));
    for(const z of[-2.8,2.8])structure(box(chair,0xbc925f,0,3.7,z,5.2,.35,.35,'chair-crossbar'));
    structure(box(chair,0xb58753,side*2.5,9.3,0,.6,6,7));
  }
  const start=track.start;
  const cabinet=new THREE.Group();cabinet.name='high-wall-cabinet';g.add(cabinet);
  const cx=Math.max(-20,Math.min(8,start.x)),cz=Math.min(-25,start.z-4);
  structure(box(cabinet,0x9e6e41,cx,25.2,cz,19,8,5));
  for(const x of[-6,0,6]){
    structure(box(cabinet,0xc6975b,cx+x,25.5,cz+2.6,5.6,6.2,.28));
    ball(cabinet,0xe0b96e,cx+x+1.8,25.5,cz+2.85,.15);
  }
  structure(box(cabinet,0xc99b62,cx,23.55,cz+5,22,.7,5.5,'high-cabinet-start-shelf'),true);
  for(let i=0;i<8;i++){
    const jar=new THREE.Group();jar.name='shelf-spice-jar';jar.position.set(cx-9+i*2.4,24,cz+3.5);g.add(jar);
    mesh(jar,new THREE.CylinderGeometry(.45,.45,1.65,12),new THREE.MeshToonMaterial({color:[0xd1ac64,0xa7bd79,0xc78d87][i%3],transparent:true,opacity:.8}),0,.9,0);
    mesh(jar,new THREE.CylinderGeometry(.5,.5,.19,12),mat(0x9b754c),0,1.8,0);box(jar,0xffedc7,0,.9,.46,.6,.5,.025);
  }
  for(const route of track.routes.filter(r=>r.points.every(p=>Math.abs(p.y-12)<.1)&&/counter/.test(r.id+' '+r.section))){
    const support=structure(mesh(g,createRouteRibbonGeometry({...route,width:route.width+1.1}),mat(0xe5c698),0,-.26,0,1,1,1,'sunlit-kitchen-counter'),true);support.material.side=THREE.DoubleSide;
    for(const p of [route.points[0],route.points.at(-1)])structure(box(g,0xe4cfac,p.x,6,p.z,route.width+1.0,11.3,3.5,'counter-cupboard'));
  }
  const sink=track.worldAnchors?.sink||{x:5,y:12,z:-22};
  structure(box(g,0xe1d5bd,sink.x,sink.y-.45,sink.z,9,.7,6),true);
  const basin=mesh(g,new THREE.BoxGeometry(6,.4,3.7),new THREE.MeshToonMaterial({color:0x91c8d1,transparent:true,opacity:.52,depthWrite:false}),sink.x,sink.y-.12,sink.z);basin.name='kitchen-sink-water';
  const tap=mesh(g,new THREE.TorusGeometry(.8,.13,8,20,Math.PI),mat(0xd1d4c0),sink.x,sink.y+1,sink.z-2);tap.rotation.y=Math.PI/2;
  rod(g,{x:sink.x,y:sink.y,z:sink.z-2},{x:sink.x,y:sink.y+1,z:sink.z-2},.13,0xd1d4c0);
  for(const [x,z,r]of[[-13,4,2.5],[8,-7,2.2],[12,7,1.6]]){
    const tin=new THREE.Group();tin.name='floor-cookie-tin';tin.position.set(x,1.5,z);g.add(tin);
    structure(mesh(tin,new THREE.CylinderGeometry(r,r,1.3,18),mat(0x8fa28e),0,.65,0));
    structure(mesh(tin,new THREE.CylinderGeometry(r+.1,r+.1,.16,18),mat(0xc9b67c),0,1.36,0));
    for(let i=0;i<8;i++){const a=i*Math.PI/4;ball(tin,0xf1d8a0,Math.cos(a)*r,.7,Math.sin(a)*r,.16);}
  }
  dynamic.flagshipStructures={table:tabletop,tiers:[24,12,1.5]};
}
function flagshipOak(track,parent,dynamic) {
  const g=addEnvironment(parent,'flagship-ancient-oak-waterfall-valley');
  structure(g);
  g.userData.blueprint=track.blueprint;g.userData.tiers=[36,18,2];g.userData.oakHeight=42;
  const ground=track.fallZones?.find(z=>z.fallback),b=boundsOf(allFloorPoints(track),9);
  catchTerrain(track,g,b,ground?.y??0,0x81af64,'grounded-terrain',ground);
  const s=track.start;
  const houseGroup=new THREE.Group();houseGroup.name='canopy-treehouse';houseGroup.position.set(s.x-5,36,s.z-5);g.add(houseGroup);
  structure(box(houseGroup,0xbc935d,0,1.8,0,7,3.6,6));
  const roof=structure(mesh(houseGroup,new THREE.ConeGeometry(5.5,3.2,4),mat(0x83915b),0,4.4,0));roof.rotation.y=Math.PI/4;
  box(houseGroup,0xefd69d,1.8,2.6,3.04,1.4,1.8,.1);box(houseGroup,0x76563c,-1,1.7,3.06,1.5,3.4,.12);
  for(const route of track.routes.filter(r=>/branch|canopy/.test(r.id+' '+r.section))){
    const branch=structure(lineTube(g,route.points.map(p=>({...p,y:p.y-1.1})),1.2,0x9a794a));branch.name='sweeping-ancient-oak-branch';
  }
  for(let i=0;i<9;i++){
    const a=i*Math.PI*2/9;
    const root=structure(lineTube(g,[{x:Math.cos(a)*8,y:8,z:Math.sin(a)*8},{x:Math.cos(a)*11,y:2.3,z:Math.sin(a)*11},{x:Math.cos(a)*16,y:.8,z:Math.sin(a)*16}],.9,0x927142));root.name='ancient-oak-buttress-root';
  }
  const waterfall=track.worldAnchors?.waterfall||{x:27,y:26,z:6};
  const curtain=new THREE.Group();curtain.name='rushing-valley-waterfall';g.add(curtain);
  for(let i=0;i<7;i++){
    const ribbon=mesh(curtain,new THREE.PlaneGeometry(.7,25,1,12),new THREE.MeshToonMaterial({color:i%2?0x8cdbdf:0xb5f0ec,transparent:true,opacity:.68,side:THREE.DoubleSide,emissive:0x6bbcd2,emissiveIntensity:.15,depthWrite:false}),waterfall.x+(i-3)*.8,14,waterfall.z+Math.sin(i)*.2);
    ribbon.name='waterfall-stream-ribbon';ribbon.userData.cameraOcclusionStructure=true;
  }
  for(let i=0;i<12;i++)ball(curtain,0xe8ffff,waterfall.x+Math.cos(i*2.4)*3.8,1+Math.sin(i)*.2,waterfall.z+Math.sin(i*2.4)*1.5,.5,1,.3,1);
  for(let i=0;i<15;i++){
    const a=i*2.399,x=Math.cos(a)*(25+i%3*3),z=Math.sin(a)*26;
    structure(ball(g,0x9aa88b,x,1.4,z,2.1,1.2,.75,1,'mossy-valley-boulder'));
    ball(g,0x86b35d,x-.3,2.8,z,.95,1.2,.3,1);
    if(i%2===0){const t=tree(g,x,1,z,.8);t.userData.decorativeProp=false;structure(t);}
  }
  const bridge=track.routes.find(r=>/vine/.test(r.id+' '+r.section));
  if(bridge){
    const data=getRouteRibbonRows(bridge);
    for(const column of [0,data.columns]){
      const edge=data.rows.map(row=>({...row[column],y:row[column].y+1.3}));
      structure(lineTube(g,edge,.07,0x8ca55d));
      for(let i=0;i<edge.length;i+=Math.max(1,Math.floor(edge.length/14)))rod(g,data.rows[i][column],edge[i],.035,0xb4bd77);
    }
  }
  dynamic.flagshipStructures={oakHeight:42,tiers:[36,18,2],waterfall:curtain};
}
function flagshipCosmos(track,parent,dynamic) {
  const g=addEnvironment(parent,'flagship-pastel-cosmic-starport');
  structure(g);
  g.userData.blueprint=track.blueprint;g.userData.tiers=[8,28,16,22];
  // Foundations follow the plaza footprints and leave the star ring open.
  for(const p of track.platforms.filter(p=>p.w>=8)){
    const r=Math.min(p.w,p.d)/2;
    const island=structure(mesh(g,new THREE.ConeGeometry(r,3.8,16),mat(0xbaa2d6,.12),p.x,p.y-2.5,p.z));island.rotation.x=Math.PI;
    mesh(g,new THREE.TorusGeometry(r*.82,.09,8,32),mat(0xf1d7a1,.3),p.x,p.y-.8,p.z).rotation.x=Math.PI/2;
  }
  const station=track.worldAnchors?.station||{x:24,y:16,z:-8};
  const depot=new THREE.Group();depot.name='pastel-toy-skyway-station';depot.position.set(station.x+4,16,station.z-5);g.add(depot);
  structure(box(depot,0xe4c6db,0,1.6,0,5,3.2,4));
  structure(box(depot,0x9fbbd8,0,3.4,0,5.8,.4,4.8));
  for(const x of[-1.5,1.5])box(depot,0xffecbd,x,1.9,2.03,.85,1.3,.08);
  const trainRoute=track.routes.find(r=>/toy_train|skyway/.test(r.section+' '+r.id));
  if(trainRoute){
    const train=new THREE.Group();train.name='animated-pastel-toy-train';g.add(train);
    const wheels=[];
    for(let carriage=0;carriage<3;carriage++){
      const car=new THREE.Group();car.position.z=-carriage*2.8;train.add(car);
      box(car,[0x9dcfc4,0xe8b6c5,0xe8cd8f][carriage],0,.7,0,1.4,.85,2.3);
      box(car,[0xc6a7d8,0xf5dcc4,0xa7b8df][carriage],0,1.5,-.3,1.45,.7,1.25);
      box(car,0xf4e5bc,0,1.95,-.3,1.7,.2,1.6);
      for(const side of[-1,1])for(const z of[-.7,.7]){
        const wheel=mesh(car,new THREE.CylinderGeometry(.32,.32,.16,12),mat(0xc6a368),side*.78,.3,z);wheel.rotation.z=Math.PI/2;wheels.push(wheel);
      }
      if(!carriage)mesh(car,new THREE.CylinderGeometry(.22,.25,.7,10),mat(0xcca2bd),0,1.45,.7);
    }
    const crossing=track.crossing;
    const path=crossing ? Array.from({length:33},(_,i)=>({x:crossing.x,y:crossing.y,z:crossing.z+(i/16-1)*(crossing.amplitude+4)})) : trainRoute.points.map((p,i)=>{const f=frame(trainRoute.points,i);return{x:p.x+f.nx*(trainRoute.width/2+2.2),y:p.y,z:p.z+f.nz*(trainRoute.width/2+2.2)};});
    for(const side of [-1,1]){
      const rail=path.map((p,i)=>{const f=frame(path,i);return{x:p.x+f.nx*.58*side,y:p.y+.07,z:p.z+f.nz*.58*side};});
      lineTube(g,rail,.045,0xb4997c);
    }
    const ties=Math.max(1,Math.floor(path.length/32));
    for(let i=0;i<path.length;i+=ties){const p=path[i],f=frame(path,i);rod(g,{x:p.x-f.nx*.85,y:p.y-.02,z:p.z-f.nz*.85},{x:p.x+f.nx*.85,y:p.y-.02,z:p.z+f.nz*.85},.10,0xd3b790);}
    dynamic.toyTrains=[{mesh:train,points:path,length:polylineLength(path),wheels,speed:2.4,crossing}];
    const data=getRouteRibbonRows(trainRoute),stride=Math.max(1,Math.floor(data.rows.length/7));
    for(let i=0;i<data.rows.length;i+=stride){const p=trainRoute.points[i];for(const side of[-1,1])structure(box(g,0xc3a8bc,p.x+data.frames[i].nx*(trainRoute.width*.5+1)*side,p.y/2-2,p.z+data.frames[i].nz*(trainRoute.width*.5+1)*side,.7,p.y-3,.8,'toy-skyway-viaduct-pier'));}
  }
  for(let i=0;i<24;i++){
    const a=i*2.399,r=39+(i%3)*5,x=Math.cos(a)*r,z=Math.sin(a)*r;
    const tower=new THREE.Group();tower.name='miniature-cosmic-city-tower';tower.position.set(x,3+(i%4)*2,z);g.add(tower);
    const h=3+i%4;
    structure(mesh(tower,new THREE.CylinderGeometry(1.2,1.4,h,12),mat([0xc0aedb,0xb9cfdf,0xe4c5d4][i%3]),0,h/2,0));
    structure(mesh(tower,new THREE.SphereGeometry(1.4,16,8,0,Math.PI*2,0,Math.PI/2),mat(0xd5bbd9,.15),0,h,0,1,.7,1));
    for(const y of [h*.3,h*.65])mesh(tower,new THREE.TorusGeometry(1.45,.045,6,20),mat(0xf8dfac,.4),0,y,0).rotation.x=Math.PI/2;
  }
  dynamic.flagshipStructures={tiers:[8,28,16,22],station:depot};
}

function portalLabel(parent,label,color,y) {
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=96;
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,256,96);ctx.font='bold 52px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff6df';ctx.fillText(label,128,48);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(canvas),color,transparent:true,depthWrite:false}));
  sprite.name='warp-pair-label';sprite.position.y=y;sprite.scale.set(3.6,1.35,1);parent.add(sprite);
}
function addWarpPortals(track,parent,dynamic) {
  dynamic.warpPortals=[];
  for(const def of track.portals||[]){
    const pair={def,ends:[],pulse:0};
    for(const [kind,at]of [['entry',def.entry],['exit',def.exit]]){
      const r=def.entry.r??1.7,color=def.color;
      const g=new THREE.Group();g.name=`warp-portal-${def.id}-${kind}`;g.position.set(at.x,at.y+.08,at.z);g.userData.cameraOcclusionIgnore=true;g.userData.portalId=def.id;parent.add(g);
      const plane=new THREE.Group();plane.name=kind==='entry'?'glowing-warp-pool':'vertical-starlight-ring';g.add(plane);
      if(kind==='entry')plane.rotation.x=-Math.PI/2;
      else {plane.position.y=r;plane.rotation.y=at.yaw??0;}
      const core=mesh(plane,new THREE.CircleGeometry(r*.94,48),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.36,side:THREE.DoubleSide,depthWrite:false}),0,0,0);
      core.name='swirling-translucent-portal-core';
      const halo=mesh(plane,new THREE.TorusGeometry(r,.11,8,64),mat(color,.9));halo.name='glowing-portal-halo';
      const runes=new THREE.Group();runes.name='rotating-portal-rune-halo';plane.add(runes);
      for(let i=0;i<12;i++){
        const a=i*Math.PI/6,mark=mesh(runes,new THREE.OctahedronGeometry(.12,0),mat(i%2?0xffeac5:color,.9),Math.cos(a)*r*1.23,Math.sin(a)*r*1.23,.04,1,.6,.35);mark.rotation.z=a;
      }
      const spirals=[];
      for(let j=0;j<3;j++){
        const points=Array.from({length:44},(_,i)=>{const t=i/43,a=t*Math.PI*3.5+j*Math.PI*2/3;return{x:Math.cos(a)*r*t*.9,y:Math.sin(a)*r*t*.9,z:.05};});
        const line=lineTube(plane,points,.032,color);line.material=new THREE.MeshBasicMaterial({color,transparent:true,opacity:.65,depthWrite:false});spirals.push(line);
      }
      const sparks=new THREE.Group();sparks.name='rising-vortex-sparkles';g.add(sparks);
      for(let i=0;i<18;i++){const spark=mesh(sparks,new THREE.OctahedronGeometry(.07,0),mat(i%3?color:0xfff3d0,1));spark.userData.seed=i;spark.castShadow=false;}
      portalLabel(g,kind==='entry'?(def.label||def.id):`${def.id}′`,color,kind==='entry'?3.7:r*2+1);
      g.traverse(node=>{node.castShadow=false;node.receiveShadow=false;});
      pair.ends.push({mesh:g,plane,core,halo,runes,spirals,sparks,r});
    }
    dynamic.warpPortals.push(pair);
  }
}

export function addV3Platform(track,p,parent,materials) {
  const g=new THREE.Group();g.name=`v3-dock-${p.kind}`;g.position.set(p.x,p.y,p.z);parent.add(g);
  const color=p.kind==='ice'?0xbceff4:p.kind==='crystal'?0xbdb3e1:p.kind==='cloud'?0xe9f2ff:p.kind==='wood'?0xd8aa78:p.kind==='brass'?0xe6c57c:track.worldType==='town_street'?0xe7d4b4:track.worldType==='indoor_home'?0xd5aa7c:0x9bd97f;
  const floor=box(g,color,0,-(p.h||.6)/2,0,p.w,p.h||.6,p.d,'receiving-platform-floor');
  floor.material=floor.material.clone();floor.material.polygonOffset=true;floor.material.polygonOffsetFactor=1;floor.material.polygonOffsetUnits=1;
  if(p.kind==='grass')paintedToon(floor.material,'grass');
  if(track.index===0 && p.kind==='grass'){
    const slope = new THREE.Group();
    slope.name='turf-undercroft';
    g.add(slope);
    const y=-(p.h||.6);
    // Build below the authored surface. The dock, contacts and its silhouette
    // stay exact while roots, clustered moss and wildflowers soften the ledge.
    mesh(slope,new THREE.CylinderGeometry(.48,.68,5.2,12),mat(0x97755a),0,y-2.55,0,p.w,1,p.d);
    for(let i=0;i<23;i++){
      const angle=i*2.4, dx=Math.sin(angle), dz=Math.cos(angle);
      const s=.5/Math.max(Math.abs(dx),Math.abs(dz));
      const x=dx*s*p.w,z=dz*s*p.d;
      const r=.57+.16*Math.sin(i*13);
      ball(slope,[0x519e61,0x70ba4d,0x93cb5b][i%3],x,y-.2,z,r,1.28,.94,1.3);
      for(let k=0;k<3;k++){
        ball(slope,[0xffb4b1,0xffdd7d,0xfff6de][(i+k)%3],x+dx*.41+k*.13-.13,y+.22,z+dz*.41,.08+k*.014,.91,.76,1);
      }
    }
    joinPaintedParts(slope);
  }
  if(track.flagship)g.userData.cameraOcclusionDeck=true;
  if(track.worldType==='sky_floating'){
    const r=Math.min(p.w,p.d)*.45;mesh(g,new THREE.ConeGeometry(r,4,7),mat(0xa17c69),0,-2.3,0).rotation.x=Math.PI;
    for(const side of [-1,1])ball(g,0x75bb73,side*p.w*.36,.07,p.d*.32,.55,1,.5,1);
  }
  if(p.kind==='wood'){floor.material.map=coursePattern('wood_grain');floor.material.needsUpdate=true;}
  return g;
}

export function buildV3World(track,group,dynamic,materials) {
  group.userData.v3World=true; group.userData.worldType=track.worldType;
  const world=new THREE.Group(); world.name='v3-world-'+track.worldType; world.userData.worldType=track.worldType; group.add(world); group=world;
  prepareRouteGeometry(track.routes||[],track.chutes||[]);
  dynamic.routes=[];dynamic.chutes=[];dynamic.fairytaleProps=[];
  for(const route of track.routes||[]){
    const kind=route.kind,material=kind==='book'?mat(0xffedbc,.12):route.section==='terracotta_rooftops'?mat(0xcf805a):kind==='ice'||kind==='ice_bowl'?mat(0xb8eaf1,.13):kind==='wood'?materials.wood:kind==='cloud'?mat(0xd4e7ff,.2):kind==='crystal'||kind==='neon'?mat(0xc4b8e5,.2):kind==='brass'?materials.brass:kind==='mud'?materials.mud:track.worldType==='town_street'?materials.stoneCurb:mat(0xf2dca4);
    const routeMesh=ribbon(group,route,material);
    if(track.flagship)routeMesh.userData.cameraOcclusionDeck=true;
    dynamic.routes.push({def:route,mesh:routeMesh});
    if(kind==='book') {
      const a=route.points[0],b=route.points.at(-1),p=route.points[Math.floor(route.points.length/2)];
      const pad=book(group,p.x,Math.min(...route.points.map(q=>q.y))-.9,p.z,route.width+.12,Math.hypot(b.x-a.x,b.z-a.z),.32,0x9c78bd);
      pad.rotation.y=Math.atan2(b.x-a.x,b.z-a.z);pad.name='floating-spellbook-landing-pages';
    }
    if(route.slowZone){
      const honey=route.slowZone.kind==='honey';
      const curved=Number.isFinite(route.slowZone.amplitude);
      const pool=mesh(group,surfaceOverlayGeometry(route,curved?{}:{slowZone:'sticky'}),overlayMaterial(honey?0xd79737:0x906444,coursePattern(honey?'viscous_honey':'viscous_mud'),.88),0,0,0,1,1,1,'viscous-ground-overlay');pool.userData.supportRoute=route;
      let dry;
      if(curved){
        dry=buildDryCurveRibbonMesh(THREE,route,route.slowZone,overlayMaterial(honey?0xffe4b5:0xd9d7aa,coursePattern('wood_grain')));
        dry.userData.continuousDryCurve=true;group.add(dry);
      }else dry=mesh(group,surfaceOverlayGeometry(route,{slowZone:'dry'}),overlayMaterial(honey?0xffe4b5:0xd9d7aa,coursePattern('wood_grain')),0,0,0,1,1,1,'dry-skill-line');
      dry.userData.supportRoute=route;
      if(track.flagship)for(const overlay of [pool,dry]){overlay.userData.cameraOcclusionDeck=true;overlay.userData.route=route;}
      dynamic.slowZones??=[];dynamic.slowZones.push({def:route.slowZone,route,pool,dry});
    }else if(['honey','mud'].includes(route.kind)){
      const pool=mesh(group,surfaceOverlayGeometry(route),overlayMaterial(route.kind==='honey'?0xffc861:0xb18b68,coursePattern(route.kind==='honey'?'viscous_honey':'viscous_mud'),.34),0,0,0,1,1,1,'viscous-ground-overlay');pool.userData.supportRoute=route;
    }
    decorateCourseRoute(group,route);
  }
  const colors={glass:0x7ce7eb,oak:0xd3a66e,honey:0xffc456,rainbow:0xf1b4ec,ice:0xa4efff,starlight:0xffdc8a};
  for(const def of track.chutes||[]){
    const chuteGroup=new THREE.Group();chuteGroup.name=`chute-${def.id}`;group.add(chuteGroup);
    const geo=createChuteShellGeometry(def),color=colors[def.material]||colors.glass;
    const material=new THREE.MeshToonMaterial({color,gradientMap:gradient,transparent:true,opacity:def.material==='oak'?.88:.48,side:THREE.DoubleSide,emissive:color,emissiveIntensity:def.material==='starlight'?.32:.14,depthWrite:def.material==='oak',vertexColors:def.material==='rainbow'});
    if(def.material==='rainbow'){
      const attr=geo.attributes.position,cols=[];
      for(let i=0;i<attr.count;i++){const c=new THREE.Color().setHSL((i%17)/17*.8+Math.floor(i/17)/def.points.length*.35,.76,.73);cols.push(c.r,c.g,c.b);}
      geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
    }
    const shell=mesh(chuteGroup,geo,material,0,0,0,1,1,1,'chute-half-pipe-shell');shell.castShadow=false;
    if(track.flagship && def.material==='oak'){shell.userData.cameraOcclusionDeck=true;shell.userData.route=def;}
    if(track.flagship==='A' && def.material==='honey'){
      const curve=new THREE.CatmullRomCurve3(def.points.map(p=>new THREE.Vector3(p.x,p.y+def.width*.35,p.z)),false,'centripetal');
      const glass=mesh(chuteGroup,new THREE.TubeGeometry(curve,def.points.length*2,def.width*.52,12,false),new THREE.MeshToonMaterial({color:0xffc96a,emissive:0xffb641,emissiveIntensity:.3,transparent:true,opacity:.14,side:THREE.DoubleSide,depthWrite:false}),0,0,0,1,1,1,'amber-honey-glass-tube');glass.castShadow=false;
    }
    if(def.doubleHelix){
      const companion=getCompanionChute(def),companionGeometry=createChuteShellGeometry(companion);
      const cp=companionGeometry.attributes.position,colors=[];
      for(let i=0;i<cp.count;i++){const c=new THREE.Color().setHSL((i%17)/17*.82+.2,.76,.74);colors.push(c.r,c.g,c.b);}companionGeometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      mesh(chuteGroup,companionGeometry,new THREE.MeshToonMaterial({color:0xffffff,gradientMap:gradient,transparent:true,opacity:.42,vertexColors:true,side:THREE.DoubleSide,depthWrite:false,emissive:0x803d6f,emissiveIntensity:.16}),0,0,0,1,1,1,'rainbow-double-helix-companion');
      const companionRows=getChuteShellRows(companion);
      for(const column of [0,companionRows.columns])lineTube(chuteGroup,companionRows.rows.map(row=>row[column]),.06,0xe9b5ff);
    }
    const chuteRows=getChuteShellRows(def);
    for(const column of [0,chuteRows.columns])lineTube(chuteGroup,chuteRows.rows.map(row=>row[column]),.065,def.material==='oak'?0xffd28e:color);
    const rings=[],chevrons=[];
    for(let i=3;i<def.points.length-3;i+=Math.max(3,Math.floor(def.points.length/14))){
      const p=def.points[i],f=chuteRows.frames[i],banked=f.roll!==undefined;
      const tangent=banked?new THREE.Vector3(f.tx,0,f.tz):new THREE.Vector3(f.tx,(def.points[i+1].y-def.points[i-1].y)/Math.max(.1,Math.hypot(def.points[i+1].x-def.points[i-1].x,def.points[i+1].z-def.points[i-1].z)),f.tz).normalize();
      const up=banked?new THREE.Vector3(f.upX,f.upY,f.upZ):UP;
      const ring=mesh(chuteGroup,new THREE.TorusGeometry(def.width*.42,.035,6,24,Math.PI*1.65),new THREE.MeshBasicMaterial({color:0xffefbc,transparent:true,opacity:.62,depthWrite:false}),p.x+up.x*def.width*.35,p.y+up.y*def.width*.35,p.z+up.z*def.width*.35);
      if(banked)ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-f.lateralX,-f.lateralY,-f.lateralZ),up,tangent));
      else ring.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),tangent);
      ring.userData.bank=f.roll??0;ring.userData.phase=i/def.points.length*Math.PI*2;ring.userData.baseOpacity=.62;rings.push(ring);
      const star=mesh(chuteGroup,new THREE.OctahedronGeometry(.11,0),mat(0xffe8ad,.8),p.x+up.x*.12,p.y+up.y*.12,p.z+up.z*.12);chevrons.push(star);
    }
    // The original oak helix owns the ancient tree. Later oak-surfaced finale
    // rails keep their own shape instead of spawning a second 42m trunk.
    if(def.material==='oak'&&!def.verticalFinale){
      const b=boundsOf(def.points),cx=def.center?.x??(b.minX+b.maxX)/2,cz=def.center?.z??(b.minZ+b.maxZ)/2,r=((def.radius||Math.max((b.maxX-b.minX)/2,(b.maxZ-b.minZ)/2))+def.width*.5+1.15)/.92;
      const flagship=track.flagship==='B',height=flagship?42:b.maxY-b.minY+5;
      const trunk=mesh(chuteGroup,new THREE.CylinderGeometry(r*.92,r,height,24,1,true,.1,Math.PI*1.45),mat(0x956440),cx,flagship?21:(b.maxY+b.minY)/2,cz,1,1,1,'hollow-giant-oak-trunk');
      trunk.userData.ancientOakHeight=flagship?42:height;
      for(let i=0;i<5;i++){const a=i*Math.PI*.4;const canopy=ball(chuteGroup,[0x83bb6c,0x96c979,0x75ac63][i%3],cx+Math.cos(a)*r*.7,flagship?40:b.maxY+r*.35+1.5,cz+Math.sin(a)*r*.7,flagship?10:r*.7,1,flagship?.2:.5,1);canopy.name='oak-canopy-leaf-cluster';}
    }
    if(def.material==='rainbow'&&def.turns>=2){
      const accents=def.points.map((p,i)=>{const f=chuteRows.frames[i];return f.roll===undefined?{x:p.x-f.nx*(def.width*.75),y:p.y+def.width*.75,z:p.z-f.nz*def.width*.75}:{x:p.x+(f.upX-f.lateralX)*def.width*.75,y:p.y+(f.upY-f.lateralY)*def.width*.75,z:p.z+(f.upZ-f.lateralZ)*def.width*.75};});lineTube(chuteGroup,accents,.13,0xffe499);
    }
    dynamic.chutes.push({def,mesh:chuteGroup,rings,chevrons});
  }
  for(const def of track.props||[]){const prop=createFairytaleProp(def,surfaceSupport(track,def)?.route);group.add(prop.mesh);dynamic.fairytaleProps.push(prop);}
  if(track.flagship==='A')flagshipKitchen(track,group,dynamic);
  else if(track.flagship==='B')flagshipOak(track,group,dynamic);
  else if(track.flagship==='C')flagshipCosmos(track,group,dynamic);
  else if(track.worldType==='grounded_nature')groundedWorld(track,group);
  else if(track.worldType==='indoor_home')indoorWorld(track,group,track.name.includes('厨房'));
  else if(track.worldType==='town_street')townWorld(track,group,null,track.name.includes('钟楼'));
  else if(track.worldType==='sky_floating')cloudSea(track,group,dynamic);
  else if(track.worldType==='hybrid_winter')winterWorld(track,group,dynamic);
  else if(track.worldType==='starlight_library')libraryWorld(track,group);
  else if(track.worldType==='grand_medley'){
    const rs=track.routes,nature=rs.filter(r=>r.section==='grounded_flower_valley'),town=rs.filter(r=>r.section==='lantern_cobblestone_street'),library=rs.filter(r=>['indoor_library_jump','library_sky_dock'].includes(r.section));
    groundedWorld(track,group,nature);townWorld(track,group,town);indoorWorld(track,group,false,library);libraryWorld(track,group,library);cloudSea(track,group,dynamic);
    for(const [i,{p,f,route}] of routeSamples(track,3).entries()){if(i>20)break;const lantern=ball(group,0xffd089,p.x+f.nx*(route.width/2+1.7),p.y+3,p.z+f.nz*(route.width/2+1.7),.36,1,1.3,1);lantern.name='festival-floating-lantern';}
  }
  checkpointBeacons(track,group,dynamic);
  finishScenery(track,group);
  addFallEnvironment(track,group);
  addActLandmarks(track,group,dynamic);
  enforceSceneryClearance(track,group,dynamic);
  addWarpPortals(track,group,dynamic);
  addDiegeticBorders(track,group,dynamic);
  dynamic.forestDensityBorders=populateForestDensityBorders(THREE,track,group,borderMaterial,{isClear:floorFootprintIndex(track)});
  batchForestDensityBorders(group,dynamic.forestDensityBorders);
  addDioramaBackdrops(track,group,dynamic);
  // Populate after generic prop relocation so the factory's checked animation
  // envelopes and placement receipts stay at their approved coordinates.
  const landmarkResources={geometries:new Set(),materials:new Set()};
  const landmarkMaterial=(color,emissive=0x000000,intensity=0)=>{
    const material=mat(color,intensity).clone();material.emissive.setHex(emissive);
    landmarkResources.materials.add(material);return material;
  };
  const landmarks=populateStageV42Landmarks(THREE,track,group,dynamic,landmarkMaterial,{isClear:floorFootprintIndex(track)});
  // Static landmark parts are baked into per-placement merged geometries;
  // the remaining deforming ribbons also own their geometry. Primitive caches
  // are never attached here, while cloned materials retain the shared gradient.
  landmarks.traverse(node=>{if(node.isMesh)landmarkResources.geometries.add(node.geometry);});
  dynamic.v42LandmarkResources=landmarkResources;
  paintWorld(track,group,dynamic);
  const structures=new Set(['sunlit-room-wall','sunlit-room-side-wall','sunlit-window','giant-furniture-table','kitchen-cabinet','giant-purple-armchair','tall-magical-bookshelf','golden-telescope','half-timbered-house','gilded-clocktower','hollow-giant-oak-trunk','oak-canopy-leaf-cluster','storybook-tree','snowy-pine','winter-fireplace','starry-observatory-dome','observatory-goal-dome']);
  group.traverse(node=>{if(structures.has(node.name))node.userData.cameraOcclusionStructure=true;if(node.userData.cameraOcclusionStructure)node.userData.occludable=true;});
  const b=boundsOf(allFloorPoints(track),6),n=90,pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){pos[i*3]=b.minX+(Math.sin(i*14.34)*.5+.5)*(b.maxX-b.minX);pos[i*3+1]=b.minY+2+(i%11);pos[i*3+2]=b.minZ+(Math.cos(i*3.72)*.5+.5)*(b.maxZ-b.minZ);}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(pos,3));dynamic.petals=new THREE.Points(geo,new THREE.PointsMaterial({color:track.worldType==='starlight_library'?0xffe4a5:0xffc6dc,size:.16,transparent:true,opacity:.72}));group.add(dynamic.petals);
}



function addActLandmarks(track,parent,dynamic) {
  const signatures=['flower-windmill','cushion-spool','bakery-sign','pasture-acorn','sugar-cake','copper-clock','cloud-shrine','aurora-veil','stellar-astrolabe','festival-crown'];
  dynamic.landmarkSpinners=[];
  for(const act of (track.acts||[]).slice(1)){
    const route=track.routes.find(r=>act.routeIds.includes(r.id))
      ||track.chutes.find(c=>act.pathIds?.includes(c.id));if(!route)continue;
    const p=route.points[0],f=frame(route.points,0),side=act.role==='microcontrol'?-1:1;
    const g=new THREE.Group();g.name=`signature-${signatures[track.index]}-${act.id}`;g.userData.stageSignature=signatures[track.index];g.userData.decorativeProp=true;g.userData.motionRadius=.3;
    g.position.set(p.x+f.nx*(route.width/2+6)*side,p.y-1,p.z+f.nz*(route.width/2+6)*side);parent.add(g);
    const accent=track.visualIdentity.palette[1],glow=track.visualIdentity.palette[2];
    if(track.index===0){
      box(g,0xe8d6a7,0,2.1,0,1.4,4.2,1.4);mesh(g,new THREE.ConeGeometry(1.3,1.3,5),mat(0xd9a96c),0,4.8,0);
      const sails=new THREE.Group();sails.position.set(0,3.5,1);g.add(sails);
      for(let k=0;k<4;k++){const blade=box(sails,0xffe4af,0,.95,0,.3,2,.1);blade.rotation.z=k*Math.PI/2;blade.position.set(-Math.sin(k*Math.PI/2)*.95,Math.cos(k*Math.PI/2)*.95,0);}
      dynamic.landmarkSpinners.push({mesh:sails,axis:'z',speed:.4});flower(g,0,.1,1.1,glow,1.6);
    }else if(track.index===1){
      for(let k=0;k<3;k++)ball(g,[0x9d78b0,accent,glow][k],0,.5+k*.6,0,1.7,1,.23,1);
      mesh(g,new THREE.CylinderGeometry(.7,.7,2.7,18),mat(0xcf9b67),0,2.3,0);
      for(const y of [1,3.65])mesh(g,new THREE.CylinderGeometry(1.35,1.35,.2,18),mat(0xf2d4a5),0,y,0);
      for(let k=0;k<8;k++)mesh(g,new THREE.TorusGeometry(.78,.04,5,20),mat(glow),0,1.4+k*.25,0).rotation.x=Math.PI/2;
    }else if(track.index===2){
      for(const x of [-1.5,1.5])box(g,0x99704c,x,2,0,.18,4,.18);
      box(g,0xffedc5,0,3.5,0,3.5,1.6,.25);
      for(const x of [-.75,0,.75]){const loaf=ball(g,0xd99a54,x,3.5,.22,.65,.45,1,.28);loaf.rotation.z=-.4;}
      for(let k=0;k<6;k++)box(g,k%2?0xf3c69d:0xb3d4c6,(k-2.5)*.6,4.5,.4,.6,.16,1.3);
    }else if(track.index===3){
      mesh(g,new THREE.CylinderGeometry(.65,1.15,1.4,8),mat(0xaa8050),0,.7,0);
      ball(g,0xd4ab60,0,2.35,0,1.2,.9,1.35,.9);ball(g,0x876447,0,3,0,1.25,1,.5,1);
      rod(g,{x:0,y:3.4,z:0},{x:.4,y:4,z:0},.14,0x765538);flower(g,1.3,.1,.7,0xf5dc79,1.5);
    }else if(track.index===4){
      for(let k=0;k<3;k++)mesh(g,new THREE.CylinderGeometry(1.7-k*.35,1.7-k*.35,.8,20),mat(k%2?0xf5c3ae:0xffe0b4),0,.4+k*.8,0);
      for(let k=0;k<7;k++){const a=k*Math.PI*2/7;ball(g,0xe8738b,Math.cos(a)*1.15,1.75,Math.sin(a)*1.15,.23,1,1.3,1);}
      mesh(g,new THREE.ConeGeometry(.5,1,8),mat(glow),0,2.9,0);
    }else if(track.index===5){
      box(g,0xad7656,0,1.3,0,1.5,2.6,1.4);
      const dial=mesh(g,new THREE.CylinderGeometry(1.6,1.6,.25,24),mat(0xf6d58e),0,3,0);dial.rotation.x=Math.PI/2;
      for(let k=0;k<12;k++){const a=k*Math.PI/6;ball(g,0x946c3e,Math.sin(a)*1.3,3+Math.cos(a)*1.3,.17,.09);}
      const hand=box(g,0x84613d,0,3,.22,.1,1.1,.08);dynamic.landmarkSpinners.push({mesh:hand,axis:'z',speed:.3});
    }else if(track.index===6){
      mesh(g,new THREE.ConeGeometry(2.2,3.5,7),mat(0x947996),0,-1.75,0).rotation.x=Math.PI;
      mesh(g,new THREE.CylinderGeometry(2.2,2.2,.3,18),mat(0xa6d6b3),0,0,0);
      for(const x of [-1.25,1.25])box(g,0xffebc3,x,1.5,0,.25,3,.3);
      mesh(g,new THREE.TorusGeometry(1.25,.15,7,20,Math.PI),mat(0xffdfa2),0,2.8,0);
      const gem=mesh(g,new THREE.OctahedronGeometry(.65),mat(glow,.5),0,1.8,0);dynamic.landmarkSpinners.push({mesh:gem,axis:'y',speed:.55});
    }else if(track.index===7){
      mesh(g,new THREE.ConeGeometry(1.1,2.5,5),mat(0xbce7f1),0,1.25,0);
      for(let k=0;k<3;k++){const wave=[];for(let j=0;j<=24;j++){const t=j/24;wave.push({x:(t-.5)*5,y:3+k*.5+Math.sin(t*6+k)*.45,z:k*.4});}lineTube(g,wave,.16,[0x91e6de,0xafb4f1,0xddace2][k]);}
    }else if(track.index===8){
      box(g,0x99765b,0,.8,0,.45,1.6,.45);
      const orrery=new THREE.Group();orrery.position.y=2.7;g.add(orrery);
      for(let k=0;k<3;k++){const ring=mesh(orrery,new THREE.TorusGeometry(1.55,.06,6,32),mat(0xe7c778));ring.rotation.set(k*.75,k*.6,.4);}
      ball(orrery,glow,0,0,0,.5);dynamic.landmarkSpinners.push({mesh:orrery,axis:'y',speed:.22});
    }else{
      mesh(g,new THREE.CylinderGeometry(1.8,1.8,.4,24),mat(0xe5be62),0,.4,0);
      for(let k=0;k<7;k++){const a=k*Math.PI*2/7,x=Math.cos(a)*1.4,z=Math.sin(a)*1.4;mesh(g,new THREE.ConeGeometry(.37,1.8,6),mat(0xf8dc87),x,1.35,z);ball(g,k%2?accent:glow,x,2.25,z,.23);}
      ball(g,0xd49bd6,0,1.3,0,1.1,1,.75,1);
    }
  }
}

// Close scenery is checked against the actual ribbon footprint. A nominal
// centerline radius cannot describe the inside of a tapered or banked bend.
function floorFootprintIndex(track) {
  const cells=new Map(),cellSize=8;
  const register=polygon=>{
    const xs=polygon.map(p=>p.x),zs=polygon.map(p=>p.z),bounds={minX:Math.min(...xs),maxX:Math.max(...xs),minZ:Math.min(...zs),maxZ:Math.max(...zs)};
    const entry={polygon,bounds};
    for(let x=Math.floor(bounds.minX/cellSize);x<=Math.floor(bounds.maxX/cellSize);x++)for(let z=Math.floor(bounds.minZ/cellSize);z<=Math.floor(bounds.maxZ/cellSize);z++){
      const key=`${x}/${z}`;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(entry);
    }
  };
  for(const path of [...track.routes,...track.chutes,...track.chutes.filter(c=>c.doubleHelix).map(getCompanionChute)]){
    const data=track.routes.includes(path)?getRouteRibbonRows(path):getChuteShellRows(path),last=data.columns;
    for(let i=1;i<data.rows.length;i++)register([data.rows[i-1][0],data.rows[i-1][last],data.rows[i][last],data.rows[i][0]]);
  }
  for(const p of track.platforms)register([{x:p.x-p.w/2,z:p.z-p.d/2},{x:p.x+p.w/2,z:p.z-p.d/2},{x:p.x+p.w/2,z:p.z+p.d/2},{x:p.x-p.w/2,z:p.z+p.d/2}]);
  const overlap=(a,b)=>{
    for(const polygon of [a,b])for(let i=0;i<polygon.length;i++){
      const p=polygon[i],q=polygon[(i+1)%polygon.length],nx=q.z-p.z,nz=p.x-q.x;
      if(Math.hypot(nx,nz)<1e-7)continue;
      const aa=a.map(v=>v.x*nx+v.z*nz),bb=b.map(v=>v.x*nx+v.z*nz);
      if(Math.max(...aa)<Math.min(...bb)+.00001||Math.max(...bb)<Math.min(...aa)+.00001)return false;
    }
    return true;
  };
  return footprint=>{
    const xs=footprint.map(p=>p.x),zs=footprint.map(p=>p.z),checked=new Set();
    for(let x=Math.floor(Math.min(...xs)/cellSize);x<=Math.floor(Math.max(...xs)/cellSize);x++)for(let z=Math.floor(Math.min(...zs)/cellSize);z<=Math.floor(Math.max(...zs)/cellSize);z++)for(const entry of cells.get(`${x}/${z}`)||[]){
      if(checked.has(entry))continue;checked.add(entry);
      if(overlap(footprint,entry.polygon))return false;
    }
    return true;
  };
}

// Bake small props by color into route-local batches. Their actual transformed
// vertices are retained in each receipt, so verification need not trust anchors.
function sceneryBatch(parent,name,glowingColors=new Set()) {
  const buckets=new Map(),q=new THREE.Quaternion(),matrix=new THREE.Matrix4(),scale=new THREE.Vector3(),position=new THREE.Vector3();
  return {
    add(owner,geometry,color,x,y,z,sx,sy,sz,yaw=0){
      const key=glowingColors.has(color)?color:0;if(!buckets.has(key))buckets.set(key,{color:key,parts:[],owners:[],vertices:0});
      const bucket=buckets.get(key),part=(geometry.index?geometry.toNonIndexed():geometry.clone());
      q.setFromAxisAngle(UP,yaw);matrix.compose(position.set(x,y,z),q,scale.set(sx,sy,sz));part.applyMatrix4(matrix);
      if(!key)tintGeometry(part,color);
      const firstVertex=bucket.vertices;bucket.vertices+=part.attributes.position.count;
      bucket.parts.push(part);bucket.owners.push({owner,firstVertex,vertexCount:part.attributes.position.count});
    },
    flush(){
      const meshes=[];
      for(const {color,parts,owners}of buckets.values()){
        const geometry=mergeGeometries(parts,false);for(const part of parts)part.dispose();
        const batch=mesh(parent,geometry,color?mat(color,.28):palette(),0,0,0,1,1,1,name);
        // This is scenery, never a camera collision surface or a bouncy rail.
        // Tall roadside frames use the same honest cutaway as room furniture.
        batch.userData.cameraOcclusionStructure=true;batch.userData.diegeticScenery=true;
        batch.castShadow=false;meshes.push(batch);
        for(const {owner,firstVertex,vertexCount}of owners){owner.parts??=[];owner.parts.push({mesh:batch,firstVertex,vertexCount});}
      }
      return meshes;
    },
  };
}

// Keep each cluster's clearance receipt, but render route-local color batches.
// Opposite sides remain separate so a camera cutaway never fades both borders.
function batchForestDensityBorders(parent,forest) {
  const group=new THREE.Group();group.name='forest-density-border-batches';parent.add(group);
  Object.assign(group.userData,{forestDensityBorderBatches:true,occludable:true,cameraOcclusionStructure:true});
  parent.updateMatrixWorld(true);
  const inverse=parent.matrixWorld.clone().invert(),buckets=new Map();let before=0;
  for(const cluster of forest.children){
    cluster.userData.parts=[];const originals=[];
    cluster.traverse(node=>{
      if(!node.isMesh)return;before++;originals.push(node);
      const material=node.material.emissiveIntensity?node.material:palette();
      const key=`${cluster.userData.routeId}/${cluster.userData.side}/${material.uuid}`;
      if(!buckets.has(key)){
        // Long finales reach kilometre-scale world coordinates. Store each
        // route's vertices near its own origin so Float32 rounding cannot push
        // leaves outside the exact footprint already cleared by the factory.
        const origin=cluster.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
        const toLocal=new THREE.Matrix4().makeTranslation(-origin.x,-origin.y,-origin.z).multiply(inverse);
        buckets.set(key,{material,parts:[],owners:[],vertices:0,origin,toLocal,routeId:cluster.userData.routeId,side:cluster.userData.side});
      }
      let source=denseBorderIndexed.get(node.geometry);
      if(!source){source=mergeVertices(node.geometry);denseBorderIndexed.set(node.geometry,source);}
      const bucket=buckets.get(key),geometry=source.clone();
      if(material.vertexColors)tintGeometry(geometry,node.material.color);
      geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(bucket.toLocal,node.matrixWorld));
      bucket.owners.push({cluster,firstVertex:bucket.vertices,vertexCount:geometry.attributes.position.count});
      bucket.vertices+=geometry.attributes.position.count;bucket.parts.push(geometry);
    });
    for(const node of originals)node.removeFromParent();
  }
  const meshes=[];
  for(const bucket of buckets.values()){
    const geometry=mergeGeometries(bucket.parts,false);for(const part of bucket.parts)part.dispose();
    const batch=mesh(group,geometry,bucket.material,bucket.origin.x,bucket.origin.y,bucket.origin.z,1,1,1,`forest-density-border-${bucket.routeId}-${bucket.side}`);
    Object.assign(batch.userData,{occludable:true,cameraOcclusionStructure:true,forestDensityBorderBatch:true,routeId:bucket.routeId,side:bucket.side});
    batch.castShadow=false;meshes.push(batch);
    for(const {cluster,firstVertex,vertexCount}of bucket.owners)cluster.userData.parts.push({mesh:batch,firstVertex,vertexCount});
  }
  Object.assign(forest.userData,{batchGroup:group,batchMeshes:meshes,drawCallsBefore:before,drawCallsAfter:meshes.length});
}

function addDiegeticBorders(track,parent,dynamic) {
  const group=addEnvironment(parent,'close-diegetic-borders'),clear=floorFootprintIndex(track);
  dynamic.diegeticBorders=[];
  const nature=track.worldType==='grounded_nature',home=track.worldType==='indoor_home',town=track.worldType==='town_street',winter=track.worldType==='hybrid_winter',library=track.worldType==='starlight_library',finale=track.worldType==='grand_medley';
  const rect=(x,z,tx,tz,nx,nz,w,d)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>({x:x+tx*a*w/2+nx*b*d/2,z:z+tz*a*w/2+nz*b*d/2}));
  for(const route of track.routes.filter(r=>r.walls)){
    let serial=0;
    for(const side of [-1,1]){
      // Opposite borders must never share a cutaway bounding box enclosing
      // the road: that would fade both sides even with a clear camera ray.
      const batch=sceneryBatch(group,`diegetic-border-${route.id}-${side}`,finale?new Set([0xd9b6ed,0x9cd7da,0xffe9ae]):new Set());
      let walked=0,next=.8;
      for(const edge of getRibbonBoundarySegments(route).filter(e=>e.side===side)){
        const dx=edge.b.x-edge.a.x,dz=edge.b.z-edge.a.z,length=Math.hypot(dx,dz);if(length<1e-6)continue;
        const tx=dx/length,tz=dz/length,nx=edge.nx,nz=edge.nz;
        while(next<=walked+length){
          const f=(next-walked)/length;next+=1.05;
          const y=edge.a.y+(edge.b.y-edge.a.y)*f;
          const x=edge.a.x+dx*f+nx*.66,z=edge.a.z+dz*f+nz*.66;
          const footprint=rect(x,z,tx,tz,nx,nz,1.25,.64);
          if(!clear(footprint))continue;
          const entry={routeId:route.id,side,type:nature?'hedge-and-moss':home?(track.index===4?'spice-jar-and-tin':'hardcover-and-toy'):town?'bakery-crate-and-flowerbox':winter?'snowdrift':library?'antique-book-rail':finale?'starlight-crystal':'cloud-cushion',center:{x,y,z},footprint,edge:{a:{...edge.a},b:{...edge.b},nx,nz},parts:[]};
          dynamic.diegeticBorders.push(entry);serial++;
          const yaw=Math.atan2(-tz,tx),at=(along,out,height)=>({x:x+tx*along+nx*out,y:y+height,z:z+tz*along+nz*out});
          const add=(geo,color,along,out,height,sx,sy,sz)=>{const p=at(along,out,height);batch.add(entry,geo,color,p.x,p.y,p.z,sx,sy,sz,yaw);};
          if(nature){
            add(boxGeo,0x94705a,0,0,.05,1.01,.34,.52);
            if(serial%4===0){
              for(const a of[-.35,.35]){
                add(boxGeo,0xb67c4b,a,0,.35,.135,.72,.16);
                add(borderConeGeo,0xffd28c,a,0,.77,.11,.16,.11);
              }
              for(const h of [.32,.55])add(boxGeo,0xe6ac6d,0,-.055,h,.94,.10,.11);
            }
            else for(const a of[-.25,.2])add(borderLeafGeo,serial%3?0x6f9d50:0x8caf5c,a,0,.34,.34,.27,.25);
            if(serial%3===0){
              add(borderLeafGeo,0xffd479,.18,-.18,.58,.10,.08,.08);
              add(borderLeafGeo,0xff9eac,-.16,-.16,.55,.125,.09,.12);
            }
          }else if(home&&track.index!==4){
            for(let k=0;k<3;k++){add(boxGeo,[0x9f7caa,0x75a8a5,0xdba36b][(serial+k)%3],(k-1)*.27,0,.27,.23,.48+(k%2)*.1,.43);add(boxGeo,0xf5dfbb,(k-1)*.27,-.23,.27,.16,.36,.025);}
            if(serial%4===0)add(boxGeo,0xb8d5c0,.25,0,.56,.3,.2,.35);
          }else if(home){
            add(boxGeo,0xbe9469,0,0,.08,.9,.16,.5);
            add(borderCylinderGeo,serial%2?0xc7a777:0xc68971,0,0,.3,.27,.4,.27);add(borderCylinderGeo,0x8b725b,0,0,.52,.29,.05,.29);add(boxGeo,0xffefcd,0,-.28,.31,.3,.16,.025);
          }else if(town){
            add(boxGeo,0xa9835e,0,0,.2,.88,.4,.48);add(boxGeo,0xc8a77c,0,-.26,.23,.85,.09,.03);
            for(const a of[-.25,.22])add(borderLeafGeo,serial%2?0xdca263:0x8eb16a,a,0,.48,.23,.15,.2);
            if(serial%3===0)add(borderLeafGeo,0xf4b4c6,0,-.08,.61,.13,.1,.1);
          }else if(winter){
            add(borderLeafGeo,0xe6f4f4,0,0,.22,.45,.25,.27);add(borderLeafGeo,0xc8e5ed,.2,0,.34,.27,.22,.23);
          }else if(library){
            add(boxGeo,0x926e54,0,0,.1,.91,.2,.52);
            for(let k=0;k<4;k++)add(boxGeo,[0xb29bcd,0x7aabb4,0xd1aa69,0xab7887][(serial+k)%4],(k-1.5)*.2,0,.35,.16,.46,.4);
            add(boxGeo,0xd1ad6b,0,0,.62,.92,.09,.53);
          }else if(finale){
            add(boxGeo,0xc7a66a,0,0,.09,.8,.18,.5);
            add(borderConeGeo,serial%2?0xd9b6ed:0x9cd7da,0,0,.4,.23,.66,.23);
            add(borderLeafGeo,0xffe9ae,.28,0,.28,.13,.2,.13);
          }else{
            for(const a of[-.22,.22])add(borderLeafGeo,serial%2?0xfff7ed:0xe8e2f8,a,0,.25,.3,.27,.27);
          }
          // Real trees and little street fronts frame the road within a few
          // metres. Their complete footprint is screened against every lane.
          if(serial%17===0&&(nature||town||winter)){
            const fx=x+nx*2.4,fz=z+nz*2.4,fp=rect(fx,fz,tx,tz,nx,nz,2.2,1.8);
            if(clear(fp)){
              const frameEntry={routeId:route.id,side,type:town?'pastel-street-front':winter?'snowy-pine':'close-oak-pine',center:{x:fx,y,z:fz},footprint:fp,parts:[]};dynamic.diegeticBorders.push(frameEntry);
              if(town){batch.add(frameEntry,boxGeo,serial%2?0xe4bbad:0xc5d2b0,fx,y+1.45,fz,1.6,2.9,1.3,yaw);const p={x:fx-nx*.67,z:fz-nz*.67};batch.add(frameEntry,boxGeo,0x9ac5d0,p.x,y+1.8,p.z,.7,.7,.025,yaw);batch.add(frameEntry,borderConeGeo,0xc28f78,fx,y+3.15,fz,1.0,.8,.72,yaw);}
              else{batch.add(frameEntry,boxGeo,0x9c7c55,fx,y+.8,fz,.22,1.6,.22,yaw);if(winter||serial%2)for(let k=0;k<3;k++)batch.add(frameEntry,borderConeGeo,winter?0xd7e8e3:0x6d9967,fx,y+1.3+k*.65,fz,.85-k*.17,1.5,.7-k*.14,yaw);else batch.add(frameEntry,borderLeafGeo,0x82a565,fx,y+2.3,fz,.85,1.1,.7,yaw);}
            }
          }
        }
        walked+=length;
      }
      batch.flush();
    }
  }
  group.userData.borderCount=dynamic.diegeticBorders.length;
}

function addDioramaBackdrops(track,parent,dynamic) {
  const group=addEnvironment(parent,'layered-storybook-diorama'),b=boundsOf(allFloorPoints(track)),batches=new Map();
  dynamic.dioramaBackdrops=[];
  const nature=track.worldType==='grounded_nature',home=track.worldType==='indoor_home',town=track.worldType==='town_street',winter=track.worldType==='hybrid_winter';
  const w=b.maxX-b.minX,d=b.maxZ-b.minZ,perimeter=2*(w+d),count=Math.max(12,Math.ceil(perimeter/38));
  for(let layer=0;layer<2;layer++)for(let i=0;i<count;i++){
    const s=(i+.35+layer*.45)/count*perimeter,padding=layer?66:36;
    let x,z,nx,nz,side;
    if(s<w){x=b.minX+s;z=b.minZ-padding;nx=0;nz=-1;side=0;}
    else if(s<w+d){x=b.maxX+padding;z=b.minZ+s-w;nx=1;nz=0;side=1;}
    else if(s<2*w+d){x=b.maxX-(s-w-d);z=b.maxZ+padding;nx=0;nz=1;side=2;}
    else{x=b.minX-padding;z=b.maxZ-(s-2*w-d);nx=-1;nz=0;side=3;}
    const key=`${layer}/${side}`;if(!batches.has(key))batches.set(key,sceneryBatch(group,`storybook-diorama-${layer}-${side}`));const batch=batches.get(key);
    const width=17+(i%3)*3,height=(layer?23:14)+(i%4)*2,depth=2.0,radius=Math.hypot(width*.65,2);
    // Keep the full silhouette 20-85m outside all courses, even in concave
    // tracks. Distance is measured to every route, never just its start point.
    let hit=nearestSceneryClearance(track,{x,z,radius});
    if(hit.margin>78){x-=hit.nx*(hit.margin-72);z-=hit.nz*(hit.margin-72);}
    // The longest director boom is below29m, including portrait/max zoom.
    // Putting the complete silhouette32m out makes a backdrop a genuinely
    // clear distant object; it never needs a cutaway that could empty the view.
    const safe=resolveSceneryPosition(track,{x,z,radius:radius+32,name:'diorama-card'});x=safe.x;z=safe.z;
    hit=nearestSceneryClearance(track,{x,z,radius});if(hit.margin>85)continue;
    const y=b.minY-3,yaw=Math.atan2(nx,nz)+Math.sin(i*2.4)*.12;
    const entry={layer,type:nature?'painted-hills-and-windmills':home?'room-bookshelves-windows-curtains':town?'coastal-town-clocktowers':winter?'snowy-mountain-ring':'cloud-peaks-observatory-arches',center:{x,y,z},width,height,depth,radius,clearance:hit.margin,parts:[]};
    dynamic.dioramaBackdrops.push(entry);
    const add=(geo,color,lx,yy,lz,sx,sy,sz)=>{const cosine=Math.cos(yaw),sine=Math.sin(yaw);batch.add(entry,geo,color,x+lx*cosine+lz*sine,y+yy,z-lx*sine+lz*cosine,sx,sy,sz,yaw);};
    if(nature){
      add(sphereGeo,layer?0x54a8a6:0x5db682,0,height*.03,0,width*.58,height*.61,width*.34);
      add(sphereGeo,layer?0x62b8b6:0x84c676,width*.24,height*.03,width*.21,width*.33,height*.38,width*.19);
      if(i%3===0){add(boxGeo,0xe0ceaa,-width*.17,height*.5,.4,1.5,height*.42,.7);add(borderConeGeo,0xa88e75,-width*.17,height*.77,.4,1.35,2,.8);add(boxGeo,0xf6ead0,-width*.17,height*.66,.9,5,.3,.1);add(boxGeo,0xf6ead0,-width*.17,height*.66,.9,.3,5,.1);}
    }else if(home){
      add(boxGeo,layer?0xad9e96:0xc6b4a0,0,height/2,0,width,height,.9);
      for(let shelf=0;shelf<4;shelf++){
        add(boxGeo,0xd4c5af,0,(shelf+.4)*height/4,.6,width,.35,.8);
        for(let k=0;k<5;k++)add(boxGeo,[0x889dac,0xba97a4,0xd0b28c,0x9cae9c][(i+k)%4],(k-2)*width/5,(shelf+.8)*height/4,.7,width/6,height/5,.7);
      }
      if(i%3===1){add(boxGeo,0xe9dbc6,0,height*.6,1,width*.56,height*.58,.15);add(boxGeo,0xb9d9dd,0,height*.6,1.1,width*.45,height*.49,.1);add(boxGeo,0xf0e5cd,0,height*.6,1.2,.25,height*.5,.05);for(const side of[-1,1])add(boxGeo,0xc6a9aa,side*width*.25,height*.6,1.25,width*.07,height*.61,.15);}
      if(i%3===2){add(boxGeo,0xcbbd9d,width*.32,height*.35,1,.3,height*.65,.25);add(borderConeGeo,0xe5d2b0,width*.32,height*.68,1,width*.13,height*.2,.5);add(borderLeafGeo,0xe4d4a6,width*.32,.4,1,width*.12,.35,.55);}
    }else if(town){
      for(let k=0;k<3;k++){
        const bh=height*(.55+(k%2)*.25),bx=(k-1)*width/3;
        add(boxGeo,[0xc6b9ab,0xb9c9c2,0xd5bcaf][(i+k)%3],bx,bh/2,0,width/3-.5,bh,.8);
        add(borderConeGeo,0xa28784,bx,bh+1.3,0,width/4,3,.9);
        for(let row=0;row<3;row++)for(const side of[-1,1])add(boxGeo,0x8dacae,bx+side*width/12,bh*(.2+row*.25),.5,width/17,1.2,.1);
      }
      if(i%4===0){add(boxGeo,0xb1aa9c,0,height*.62,.5,2.5,height*1.15,.6);add(borderLeafGeo,0xf1dfb7,0,height*.88,.9,.9,.9,.1);add(boxGeo,0x8b827b,0,height*.91,1.04,.1,.7,.03);add(boxGeo,0x8b827b,.2,height*.88,1.05,.5,.1,.03);}
    }else{
      const color=winter?(layer?0xb9cbd6:0xe0e7e8):(layer?0x9b9dbf:0xc6bfd9);
      for(let k=0;k<3;k++)add(borderConeGeo,color,(k-1)*width*.24,height*(.23+(k%2)*.08),0,width*.31,height*(.6+(k%2)*.18),.9);
      if(!winter&&i%3===0){for(const side of[-1,1])add(boxGeo,0xb0a8bc,side*width*.23,height*.47,.4,.9,height*.85,.7);add(boxGeo,0xe2d4b3,0,height*.87,.4,width*.5,.7,.7);add(borderLeafGeo,0xe7d9bf,0,height*.93,.4,width*.27,2,.5);}
    }
  }
  for(const batch of batches.values())for(const m of batch.flush()){m.userData.dioramaBackdrop=true;m.userData.cameraOcclusionStructure=false;m.receiveShadow=false;}
  group.userData.layers=2;group.userData.backdropCount=dynamic.dioramaBackdrops.length;
}

function enforceSceneryClearance(track,world,dynamic) {
  const props=[];
  world.traverse(node=>{
    if(!node.userData.decorativeProp && node.name!=='wooden-toy-locomotive')return;
    for(let parent=node.parent;parent&&parent!==world;parent=parent.parent){
      if(parent.userData.decorativeProp||parent.name.startsWith('fairytale-')||parent.name==='blueprint-goal-landmark')return;
    }
    props.push(node);
  });
  dynamic.decorativeProps=[];
  for(const node of props){
    world.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(node,true),center=bounds.getCenter(new THREE.Vector3());
    const size=bounds.getSize(new THREE.Vector3()),radius=Math.hypot(size.x,size.z)/2+(node.userData.motionRadius||0);
    const initial={x:center.x,z:center.z,radius,name:node.name};
    // Physical lane clearance alone left tall houses, bookcases and canopies
    // inside the default trailing camera boom. Keep their whole footprint
    // beyond that view corridor as well; manual long/low orbit uses runtime LOS.
    const safe=resolveSceneryPosition(track,{...initial,radius:radius+(track.cameraSceneryReach??14)});
    // World groups are unscaled, but use parent-local displacements explicitly.
    const before=node.parent.worldToLocal(center.clone());
    const after=node.parent.worldToLocal(new THREE.Vector3(safe.x,center.y,safe.z));
    node.position.add(after.sub(before));node.updateMatrixWorld(true);
    const cloudEntry=dynamic.clouds?.find(entry=>entry.mesh===node);if(cloudEntry)cloudEntry.baseX=node.position.x;
    const margin=nearestSceneryClearance(track,safe).margin;
    node.userData.clearanceRadius=radius;node.userData.decorativeProp=true;
    dynamic.decorativeProps.push({mesh:node,radius,center:{x:safe.x,z:safe.z},margin});
  }
}
function addFallEnvironment(track,group) {
  const zones=new THREE.Group();zones.name='contextual-fall-environment';group.add(zones);
  for(const zone of track.fallZones||[]){
    if(zone.type==='bush'&&!zone.fallback){
      catchTerrain(track,zones,{minX:zone.x-zone.w/2,maxX:zone.x+zone.w/2,minZ:zone.z-zone.d/2,maxZ:zone.z+zone.d/2},zone.y,track.index===3?0x86b96b:0x98c878,'flower-meadow-catch',zone);
    }
    if(zone.fallback && zone.type!=='indoor')continue;
    if(!['water','indoor'].includes(zone.type))continue;
    const level=zone.triggerY??zone.y;
    const water=zone.type==='water';
    // These same plane levels are used by findFallZone and floor bounce physics.
    const surfaceGroup=new THREE.Group();surfaceGroup.name=water?(track.worldType==='grounded_nature'?'valley-stream':track.worldType==='town_street'?'town-canal':'icy-river'):'room-catch-surface';zones.add(surfaceGroup);
    const floor=box(surfaceGroup,water?(track.index===7?0x8ce5ef:0x50cbd4):(track.index===4?0xeee0ce:0xb58359),zone.x,level-(water?.06:.2),zone.z,zone.w,water?.12:.4,zone.d,water?'fall-water-surface':'fall-room-floor');
    floor.userData.fallZoneId=zone.id;floor.userData.contactY=level;
    if(water){
      floor.material=mat(track.index===7?0x8ce5ef:0x50cbd4,.16).clone();
      floor.material.transparent=true;floor.material.opacity=.82;
      for(let i=0;i<5;i++){
        const ripple=mesh(zones,new THREE.RingGeometry(.5+i*.14,.54+i*.14,28),new THREE.MeshBasicMaterial({color:0xd9ffff,transparent:true,opacity:.28,depthWrite:false}),zone.x+(i-2)*zone.w/7,level+.065,zone.z+Math.sin(i)*zone.d*.2);
        ripple.rotation.x=-Math.PI/2;
      }
    }else{
      for(let i=1;i<12;i++)box(zones,track.index===4?0xc4b9ac:0x936940,zone.x-zone.w/2+zone.w*i/12,level+.045,zone.z,.035,.015,zone.d);
    }
  }
}

export function animateFairytaleScenery(dynamic,elapsed,dt) {
  for(const pair of dynamic.warpPortals||[]){
    pair.pulse=Math.max(0,pair.pulse-dt*2.2);
    for(const end of pair.ends){
      end.runes.rotation.z=elapsed*.48;
      end.core.material.opacity=.32+Math.sin(elapsed*2.4)*.06+pair.pulse*.22;
      end.halo.material.emissiveIntensity=.7+Math.sin(elapsed*3)*.16+pair.pulse;
      end.spirals.forEach((line,i)=>line.rotation.z=elapsed*(i%2?-.8:1.05)+i*Math.PI*.5);
      for(const spark of end.sparks.children){
        const seed=spark.userData.seed,t=(elapsed*.4+seed/18)%1,a=seed*2.399+elapsed*1.8;
        spark.position.set(Math.cos(a)*end.r*(1-t*.65),.18+t*3.8,Math.sin(a)*end.r*(1-t*.65));
        spark.scale.setScalar(Math.sin(Math.PI*t)*(.8+pair.pulse));
      }
    }
  }
  for(const train of dynamic.toyTrains||[]){
    if(train.crossing){
      const c=train.crossing,z=trainCenter(c,elapsed);
      train.mesh.position.set(c.x,c.y,z+2.8);
      for(const wheel of train.wheels)wheel.rotation.x=z/.32;
      continue;
    }
    // Older independent toy rails stay purely decorative.
    const phase=elapsed*2*train.speed/train.length+Math.PI/2;
    const distance=(.5-.5*Math.cos(phase))*train.length;
    const p=samplePath(train.points,distance);train.mesh.position.set(p.x,p.y,p.z);
    train.mesh.rotation.y=Math.atan2(p.tx,p.tz)+(Math.sin(phase)<0?Math.PI:0);
    for(const wheel of train.wheels)wheel.rotation.x=distance/.32;
  }
  for(const entry of dynamic.checkpoints||[]){
    entry.pulse=Math.max(0,entry.pulse-dt*1.6);
    if(entry.active){entry.crystalMaterial.color.setHex(0xffd36f);entry.crystalMaterial.emissive.setHex(0xffc34c);entry.crystalMaterial.emissiveIntensity=.55+entry.pulse*.8;entry.rune.material.color.setHex(0xffd984);entry.trimMaterial.color.setHex(0xe8c382);}
    entry.rune.material.map.rotation=elapsed*.23;entry.guardian.position.y=entry.baseY+Math.sin(elapsed*2.1+entry.index)*.09;
    entry.lantern.rotation.y=elapsed*.28;
    for(const spark of entry.particles.children){const k=spark.userData.seed,t=(elapsed*(entry.active?.55:.28)+k/10)%1,a=k*2.399+elapsed*.15;spark.position.set(Math.cos(a)*(.45+t*.2),.3+t*2.5,Math.sin(a)*(.45+t*.2));spark.scale.setScalar(Math.max(.05,Math.sin(t*Math.PI))*(1+entry.pulse));}
  }
  for(const spinner of dynamic.landmarkSpinners||[])spinner.mesh.rotation[spinner.axis]+=dt*spinner.speed;
  for(const entry of dynamic.fairytaleProps||[]){
    const {def,mesh:m,animatedParts:p}=entry,t=elapsed+entry.phase;
    entry.pulse=Math.max(0,(entry.pulse||0)-dt*2.5);
    const pulse=entry.pulse;
    if(['ducklings','sheep','snow_bunny','snow_bunnies','penguin','penguins'].includes(def.type)){
      m.position.x=def.x+Math.sin(elapsed*(def.speed||.8)+(def.phase||0))*(def.patrol||1.5);
      m.rotation.z=Math.sin(t*6)*.055;m.position.y=def.y+Math.abs(Math.sin(t*5))*.05+Math.sin(pulse*Math.PI)*.24;
      m.scale.y=1-Math.sin(pulse*Math.PI)*.16;
    }
    if(p.burst)for(const spark of p.burst){const i=spark.userData.burstSeed,progress=1-pulse,a=i*Math.PI*2/p.burst.length;spark.visible=pulse>0;spark.position.set(Math.cos(a)*progress*2,.7+Math.sin(progress*Math.PI)*1.6,Math.sin(a)*progress*2);spark.scale.setScalar(Math.max(.05,pulse));spark.rotation.y=elapsed*2+i;}
    if(p.feet)p.feet.forEach((f,i)=>f.position.z=.04+Math.sin(t*6+i*Math.PI)*.07);
    if(p.surfaceTexture)p.surfaceTexture.rotation=elapsed*(def.omega||1.4);
    else if(p.spinner)p.spinner.rotation.y+=dt*(def.type==='toy_mouse'?2.8:(def.omega||1.4));
    if(p.branch)p.branch.rotation.z=Math.sin(t*1.3)*.055-pulse*.24;
    if(p.toast)p.toast.forEach((slice,i)=>slice.position.y=slice.userData.baseY+Math.max(0,Math.sin(t*2+i*.2))*.28+pulse*1.9);
    if(p.gust){p.gust.rotation.y=elapsed*1.4;p.gust.scale.setScalar(1+pulse*.4);p.gust.position.y=Math.sin(t*1.8)*.1;}
    if(p.leftPage){p.leftPage.rotation.z=-.12-Math.sin(t*2)*.07;p.rightPage.rotation.z=.12+Math.sin(t*2)*.07;}
    if(['hedgehog','toy_mouse'].includes(def.type))m.position.y=def.y+Math.sin(t*3)*.035;
  }
  for(const {rings,chevrons} of dynamic.chutes||[]){
    for(const r of rings)r.material.opacity=.35+.35*(.5+.5*Math.sin(elapsed*3-r.userData.phase));
    for(const c of chevrons)c.rotation.y+=dt*1.6;
  }
}
