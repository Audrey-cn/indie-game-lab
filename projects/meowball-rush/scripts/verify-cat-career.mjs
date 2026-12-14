import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { CATS, TRACKS } from '../src/config.mjs';
import { createTechnique, techniques } from '../src/cat-skills.mjs';
import { migrateCareer, recordClear, recordsLabel } from '../src/career.mjs';
import { advanceLaunch, integrateRollingMotion, launchBall, updateFairytalePhysics } from '../src/course-runtime.mjs';

const ball = () => ({ x:0, y:.62, z:0, r:.62, vx:0, vy:0, vz:-6, grounded:true, boostFlash:0 });
const main = readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8');
const extract = (from, to) => {
  const start = main.indexOf(from), end = main.indexOf(to, start + 1);
  assert(start >= 0 && end > start, from);
  return main.slice(start, end);
};
const near = (actual, expected) => assert(Math.abs(actual - expected) < 1e-6);
const road = { kind:'wood', slopeX:0, slopeZ:0, route:{}, tx:0, tz:-1, halfWidth:2 };
const frame = 1 / 120;

test('black: the forecast agrees with a real parabolic flight, not the checkpoint', () => {
  const b = ball(), skill = createTechnique('witch_black');
  assert.equal(skill.forecast(b), null);
  launchBall(b, { x:0, y:0, z:0, target:{x:11, y:4, z:7}, flightTime:1.5 });
  advanceLaunch(b, .5);
  const mark = skill.forecast(b);
  assert.equal(createTechnique('ginger_scarf').forecast(b), null);
  advanceLaunch(b, 1);
  near(mark.x, b.x); near(mark.y, b.y - b.r); near(mark.z, b.z);
  assert.equal(skill.forecast(b), null);
});

test('ginger: one directed rebound per fresh hit, never carried through a rescue', () => {
  const b = ball(), skill = createTechnique('ginger_scarf');
  assert(skill.impact(0) < 1);
  skill.step(b, road, 0, -18, frame, .4);
  assert(b.vz < -8);
  const once = b.vz;
  skill.step(b, road, 0, -18, frame, .5);
  skill.impact(1);
  skill.step(b, road, 0, -18, frame, 3.1);
  skill.impact(4);
  skill.reset();
  skill.step(b, road, 0, -18, frame, 4.1);
  assert.equal(b.vz, once);
});

test('starbell: two separate pickups inside the beat earn an extra impulse', () => {
  const skill = createTechnique('starbell_dream'), b = ball();
  for (const t of [1, 5, 5]) skill.pickup(b, t);
  assert.equal(b.vz, -6);
  skill.pickup(b, 7);
  assert(b.vz < -8);
});

test('sakura: suppress rebound and dizziness without trivialising fatal impacts', () => {
  const skill = createTechnique('ragdoll_sakura');
  assert.equal(skill.soften(12, 1), true);
  assert.equal(skill.soften(15.1, 1), false);
  assert.equal(createTechnique('witch_black').soften(12, 1), false);
});

test('mint: real countersteering on ice brakes faster, no dry-road bonus', () => {
  const skill = createTechnique('calico_mint'), b = ball();
  skill.step(b, road, 0, 18, frame, 0);
  skill.step(b, {kind:'ice'}, 0, -18, frame, 0);
  assert.equal(b.vz, -6);
  for (let i=0;i<15;i++) skill.step(b, {kind:'ice_ramp'}, 0, 18, frame, i*frame);
  near(b.vz, -4.5);
});

test('cloud: only an optional updraft captures the extra approach line; no shared mutation', () => {
  const prop = TRACKS.flatMap(t => t.props).find(p => p.type === 'wind_cloud' && p.optional && p.target);
  assert(prop);
  const track = { props:[prop, { ...prop, x:prop.x+100, optional:false }] };
  const alt = createTechnique('cloud_explorer').windCourse(track);
  assert.equal(alt.props[1], track.props[1]);
  const b = {...ball(), x:prop.x+prop.r+.6, y:prop.y+.62, z:prop.z};
  updateFairytalePhysics(track, b, 1, frame);
  assert(!b.launchAssist);
  updateFairytalePhysics(alt, b, 2, frame);
  assert(b.launchAssist);
  advanceLaunch(b, 5);
  near(b.x, prop.target.x);
  near(b.z, prop.target.z);
});

test('phantom: a sphere-width near miss must be followed by active recentering', () => {
  const skill = createTechnique('phantom_tuxedo'), b = ball();
  const step = (t, lateral, z) => skill.step(b, {...road,lateral}, 0, z, frame, t);
  step(0, 0, -18);
  step(.1, 1.3, -18); step(.3, 0, 0);
  assert.equal(b.vz, -6);
  step(.6, 0, -18);
  assert(b.vz < -8);
  const burst = b.vz;
  step(.7, 1.3, -18); step(.8, 0, -18);
  assert.equal(b.vz, burst);
});

test('goggles: conserve launch momentum through actual air drag but respect countersteer', () => {
  const skill = createTechnique('tuxedo_goggles'), b = ball();
  skill.step(b, road, 0, 0, frame, 0);
  b.grounded = false;
  for (let i=0;i<60;i++) {
    integrateRollingMotion(b, null, 0, 0, frame);
    skill.step(b, null, 0, 0, frame, i*frame);
  }
  near(b.vz, -6);
  integrateRollingMotion(b, null, 0, 18, frame);
  skill.step(b, null, 0, 18, frame, 1);
  assert(b.vz > -6);
});

test('queen: pick any one technique at stage start, never inherit charges from previous stage', () => {
  assert.deepEqual(Object.keys(techniques).sort(), CATS.map(c => c.id).sort());
  for (const c of CATS.slice(0,-1)) assert.equal(createTechnique('aurora_queen',c.id).id, c.id);
  assert.throws(() => createTechnique('aurora_queen','aurora_queen'));
  const a = createTechnique('aurora_queen','ginger_scarf'), b = ball();
  a.impact(0);
  createTechnique('aurora_queen','ginger_scarf').step(b, road, 0, -18, frame, .2);
  assert.equal(b.vz, -6);
  a.step(b, road, 0, -18, frame, .2);
  assert(b.vz < -8);
});

const run = (changes = {}) => ({trackIndex:0, track:TRACKS[0], timeLeft:58, elapsed:7,
  mode:'practice', stars:3, pops:0, ...changes});
function career(raw) {
  const save = migrateCareer(raw);
  const ctx = vm.createContext({save, CATS});
  vm.runInContext(extract('function isCatUnlocked(', 'function getSelectedCat('),ctx);
  return {save, clear:r => recordClear(save, r, ctx.isCatUnlocked)};
}

test('migration: mixed legacy balances are retained, never interpreted as elapsed times', () => {
  const {id} = TRACKS[0];
  const original = { bestTrackTimes:{belfry:46}, bestSingleRemain:55, bestTourneyTime:73,
    clearedTracks:[5], selectedCat:'ginger_scarf', unlockedCats:['ginger_scarf'], totalStars:12 };
  const {save} = career(original);
  assert.equal(save.bestTrackTimes[TRACKS[5].id], 46);
  assert.match(recordsLabel(save, TRACKS[5].id), /旧余时/);
  assert.deepEqual(save.records, {});
  for (const k of ['bestSingleRemain','bestTourneyTime','selectedCat','totalStars']) assert.equal(save[k],original[k]);
  assert(save.unlockedCats.includes('ginger_scarf'));
  assert.deepEqual(migrateCareer(save), save);
  const broken = migrateCareer({...save,records:{[id]:{practice:'9',carry:45,stars:2,clean:'yes'}}});
  assert.deepEqual(broken.records[id], {carry:45, stars:2});
});

test('practice minimises active elapsed time, adventure maximises carry, stars and badges are independent', () => {
  const {save,clear} = career();
  clear(run({elapsed:8, timeLeft:100}));
  clear(run({elapsed:6, timeLeft:4, assisted:true}));
  clear(run({elapsed:1, timeLeft:27, mode:'tourney', stars:7, pops:1}));
  clear(run({elapsed:1, timeLeft:14, mode:'tourney', stars:0}));
  const id = TRACKS[0].id;
  assert.deepEqual(save.records[id], {practice:6, carry:27, stars:7, clean:true});
  assert.equal(save.bestTourneyTime, 0);
  const final = {trackIndex:9, track:TRACKS[9]};
  clear(run({...final, timeLeft:90}));
  assert.equal(save.bestTourneyTime, 0);
  clear(run({...final, mode:'tourney', timeLeft:28}));
  assert.equal(save.bestTourneyTime, 28);
  assert.deepEqual(migrateCareer(JSON.parse(JSON.stringify(save))), save);
});

test('manual checkpoint or a pop disqualifies that run, never deletes a previously earned badge', () => {
  const {save,clear} = career(), id = TRACKS[0].id;
  assert.equal(clear(run({assisted:true})).clean,false);
  assert.equal(clear(run({pops:1})).clean,false);
  assert(!save.records[id].clean);
  assert.equal(clear(run()).clean,true);
  assert.equal(clear(run({assisted:true})).clean,false);
  assert(save.records[id].clean);
});

test('one clear, four new companions together, one receipt even on duplicate settlement', () => {
  const {save, clear} = career({totalStars:9});
  const r = run({secretFound:true});
  const receipt = clear(r);
  assert.deepEqual(receipt.unlocked.map(c=>c.id),
    ['ginger_scarf','ragdoll_sakura','cloud_explorer','phantom_tuxedo']);
  assert.equal(clear(r),receipt);
  assert.equal(save.noPopClears,1);
  assert.equal(save.totalStars,12);
  assert.equal(save.secretsFound,1);
  assert.deepEqual(clear(run({secretFound:true})).unlocked,[]);
});

test('real results panel lists simultaneous unlocks and can equip the fourth one', () => {
  const state = run({phase:'playing', secretFound:true}), save = migrateCareer({totalStars:9});
  const elements = new Map();
  function el(id) {
    if (!elements.has(id)) elements.set(id, {replaceChildren(...options){this.options=options;}});
    return elements.get(id);
  }
  let writes = 0;
  const ctx = vm.createContext({
    CATS, TRACKS, recordClear, save, state, sfx:{duckForResult(){},playFinish(){}},
    resultScreen:{}, hudEl:{}, kittyRig:null, canvas:{}, previewCatId:'', lastResultCtx:null,
    document:{getElementById:el}, Option:class {constructor(name,value){Object.assign(this,{name,value});}},
    writeSave(){ writes++; }, showToast(){},
  });
  vm.runInContext(extract('function isCatUnlocked(', 'function getSelectedCat(')
    + extract('function showUnlocks(', '// ===== MAIN PHYSICS'), ctx);
  ctx.finishStage(true);
  ctx.finishStage(true);
  assert.equal(writes,1);
  assert.equal(el('res-cat').options.length,4);
  for (const c of el('res-cat').options) assert(el('res-unlock-text').textContent.includes(c.name));
  el('res-cat').value = el('res-cat').options[3].value;
  el('btn-res-equip').onclick();
  assert.equal(save.selectedCat,'phantom_tuxedo');
});

test('actual R handler marks a real reset only and discharges a primed cat', () => {
  const state = run({phase:'ended', input:{keys:new Set()}, ball:ball(), tech:createTechnique('ginger_scarf')});
  const noop = () => {};
  let onKey;
  const ctx = vm.createContext({
    window:{addEventListener:(_,fn)=>{onKey=fn;}}, state, resetBallToCheckpoint:noop,
    document:{getElementById:()=>({})}, createDirector:noop, trailPoints:[],
    updateFallEffects:noop, updateMagicBursts:noop, cameraOcclusion:null, cameraSightline:null,
    kittyRig:{bubbleMesh:{},kitty:{},accGroup:{},furball:{},root:{scale:{setScalar:noop}}},
    pauseScreen:{}, sfx:{setPaused:noop}, updateVisuals:noop, syncHud:noop, showToast:noop,
  });
  vm.runInContext(extract('function respawnToCheckpoint()', 'function openPause()')
    + extract('window.addEventListener("keydown"', 'window.addEventListener("keyup"'),ctx);
  const r = {code:'KeyR',preventDefault:noop};
  onKey(r);
  assert(!state.assisted);
  state.phase = 'playing';
  state.tech.impact(0);
  onKey(r);
  assert.equal(state.assisted,true);
  state.tech.step(state.ball,road,0,-18,frame,.3);
  assert.equal(state.ball.vz,-6);
  assert.equal(career().clear(state).clean,false);
});

test('real restart buttons reuse only incoming adventure carry, never the current stage balance', () => {
  const state = run({trackIndex:3, mode:'tourney', carryIn:48, timeLeft:376, phase:'playing'});
  const elements = new Map(), reopens = [];
  const el = id => { if (!elements.has(id)) elements.set(id, {}); return elements.get(id); };
  const ctx = vm.createContext({
    TRACKS, state, document:{getElementById:el}, hudEl:{}, canvas:{}, resultScreen:{}, pauseScreen:{},
    sfx:{duckForResult(){},playPop(){}}, lastResultCtx:null, loadTrack:(...args)=>reopens.push(args),
  });
  vm.runInContext(extract('function showUnlocks(', '// ===== MAIN PHYSICS'), ctx);
  ctx.finishStage(false);
  el('btn-res-next').onclick();
  el('btn-res-retry').onclick();
  vm.runInContext(extract('document.getElementById("btn-restart-stage").onclick', 'document.getElementById("btn-pause-gyro").onclick'), ctx);
  el('btn-restart-stage').onclick();
  assert.deepEqual(reopens,Array.from({length:3},()=>[3,'tourney',48]));
});
