// Playable geometry and actual contact callbacks, not a map-name inventory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, COURSE_LENGTH_TARGETS } from '../src/config.mjs';
import { capturePortal } from '../src/portal-runtime.mjs';
import { samplePath, polylineLength, nearestRouteSurface } from '../src/course-math.mjs';
import { advanceLaunch, updateFairytalePhysics, updateSpikePhysics, materialPhysics } from '../src/course-runtime.mjs';
const p = TRACKS[8];
const pathLength = r => polylineLength(r.points);
const ball = p => ({ x:p.x, y:p.y+.62, z:p.z, vx:0, vy:0, vz:0, grounded:true, r:.62 });

test('all ten itineraries: no displacement, secret cut or name counted as rolling metres', () => {
  for (const t of TRACKS) {
    const itinerary=t.primaryPath.filter(s=>!s.optional && ['route','chute'].includes(s.type))
      .map(s=>[...t.routes,...t.chutes].find(r=>r.id===s.id));
    assert(itinerary.every(r=>r && !r.secret));
    const distance=itinerary.reduce((a,r)=>a+pathLength(r),0);
    const tail=itinerary.filter(r=>r.verticalFinale).reduce((a,r)=>a+pathLength(r),0);
    assert(Math.abs(distance-COURSE_LENGTH_TARGETS[t.index])<.03,t.id);
    assert(Math.abs(tail-t.verticalFinale.lengthMeters)<.03,t.id);
    if(t===p)assert(tail/distance<=.4,`generic tail ${tail}/${distance}`);
    assert(t.tips.some(tip=>tip.local && tip.r>0),t.id);
  }
});
test('09: blue approach line chooses entry speed without changing the landing heading',()=>{
  const gate=p.portals[0], bySide=side=>{
    const b=ball(gate.entry);b.z+=side;
    capturePortal(b,gate);return b;
  };
  const slow=bySide(-1),fast=bySide(1);
  assert(Math.hypot(fast.vx,fast.vz)-Math.hypot(slow.vx,slow.vz)>1);
  assert.equal(slow.x,fast.x);assert.equal(slow.z,fast.z);
  assert(p.boosts.some(b=>b.routeId==='blue-lead' && b.role==='skill'));
});
test('09: train and rolling ball share a traversable crossing, timed window and recovery',()=>{
  const {crossing:c}=p;
  const closed=ball(c), open=ball(c), events=[];
  open.vx=closed.vx=-6;
  for(const b of [closed,open])b.x+=1;
  updateFairytalePhysics(p,closed,0,1/25,e=>events.push(e.type));
  assert(closed.vx>0);assert.deepEqual(events,['bounce']);
  updateFairytalePhysics(p,open,c.period/4,1/25,e=>events.push(e.type));
  assert.equal(open.vx,-6);assert.equal(events.length,1);
  for(const hz of [25,60,120]){
    const b=ball(c);b.x+=4;b.vx=-7;
    for(let i=0;i<hz;i++){
      b.x+=b.vx/hz;updateFairytalePhysics(p,b,c.period/4-.5+i/hz,1/hz);
    }
    assert(b.x<c.x-2,'train leaves a usable crossing window');
  }
});
test('09: purple optional cut has a narrower playable floor, two real flights and a safe rejoin',()=>{
  const cut=p.routes.find(r=>r.id==='observatory-tangent'), bridge=p.routes.find(r=>r.id==='ordinary-star-bridge');
  assert(cut.secret && !cut.walls && cut.width<bridge.width && bridge.walls);
  assert(pathLength(cut)+36<pathLength(bridge));
  assert(!p.primaryPath.some(s=>s.id===cut.id));
  assert(p.stars.some(s=>s.routeId===bridge.id));
  assert(!p.stars.some(s=>s.routeId===cut.id),'exclusive branches would make a one-pass all-star clear impossible');
  const flights=p.props.filter(prop=>prop.variant==='stargazer');
  assert.equal(flights.length,2);
  for(const [i,f] of flights.entries()){
    const b=ball(f);updateFairytalePhysics(p,b,0,.01);
    assert(b.launchAssist);
    for(let n=0;n<240 && b.launchAssist;n++)advanceLaunch(b,1/60);
    assert(!b.launchAssist);
    const floor=nearestRouteSurface(p.routes,b.x,b.z,b.y);
    assert(floor && Math.abs(floor.y+.62-b.y)<.05);
    assert.equal(!!floor.route.secret,i===0);
  }
  for(let d=0;d<pathLength(cut);d+=.3) {
    const q=samplePath(cut.points,d);
    assert(nearestRouteSurface([cut],q.x,q.z,q.y+.1));
  }
});
test('01,04,05: fast-side strips are avoidable; stars stand on real dry ground behind each timing gate',()=>{
  for(const i of [0,3,4]){
    const t=TRACKS[i],strip=t.boosts.find(b=>b.role==='skill'),route=t.routes.find(r=>r.id===strip.routeId);
    const floor=nearestRouteSurface([route],strip.x,strip.z,strip.y+.1);
    assert(floor && Math.abs(floor.lateral)>1.45 && !route.slowZone);
    assert(t.stars.some(s=>s.routeId===route.id && Math.hypot(s.x-strip.x,s.z-strip.z)<.1));
    const spike=t.spikes.find(s=>s.routeId===route.id && s.telegraph>=.55);
    const centre=samplePath(route.points,pathLength(route)*.43);
    assert(updateSpikePhysics(t,ball(spike),.94-spike.phase,1/60),'fast lane never bites');
    assert(!updateSpikePhysics(t,ball(centre),.94-spike.phase,1/60),'active gate blocks safe lane');
    assert(!updateSpikePhysics(t,ball(spike),2-spike.phase,1/60),'timed line has no safe window');
    if(i===3)assert(t.props.some(f=>f.type==='wind_cloud'&&!f.target&&f.routeId===route.id));
    if(i===4)assert(t.props.some(f=>f.type==='turntable'&&f.routeId===route.id));
  }
});
test('10: festival encores connect a physical push, honey dry-line skill and ice countersteering',()=>{
  const t=TRACKS[9];
  const [meadow,kitchen,ice]=['grass','wood','ice'].map((k,i)=>t.routes.find(r=>r.kind===k && r.encore===i+1));
  assert(meadow&&kitchen&&ice);
  assert(t.routes.indexOf(meadow)<t.routes.indexOf(kitchen)&&t.routes.indexOf(kitchen)<t.routes.indexOf(ice));
  const helper=t.props.find(q=>q.routeId===meadow.id && q.type==='hedgehog'),b=ball(helper);
  updateFairytalePhysics(t,b,0,1/60);
  assert(Math.hypot(b.vx,b.vz)>2);
  assert(kitchen.slowZone.kind==='honey'&&kitchen.slowZone.dryWidth>1.24);
  assert(ice.walls && pathLength(ice)>45);
  assert(materialPhysics(ice.kind).grip<materialPhysics(kitchen.kind).grip);
  const slalom=t.boosts.filter(s=>s.routeId===ice.id).map(s=>nearestRouteSurface([ice],s.x,s.z,Infinity).lateral);
  assert(slalom[0]*slalom[1]<0,'alternating ice line no longer asks for a counterturn');
  assert(t.routes.filter(r=>r.finaleSegment==='C').every(r=>
    t.laneHazards.filter(h=>h.routeId===r.id).length<4));
});
