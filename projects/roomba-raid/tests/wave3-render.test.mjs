import test from "node:test";
import assert from "node:assert/strict";
import { enterGame } from "./run-fixture.mjs";

function probe(log) {
  const gradient = () => ({ addColorStop() {} });
  return new Proxy({
    toJSON:()=>null, globalAlpha:1, createRadialGradient:gradient, createLinearGradient:gradient,
    createPattern: () => ({}), measureText: () => ({width:20}),
    getTransform: () => ({a:1,d:1,e:.4,f:.2}),
  }, {
    get: (obj,key) => key in obj ? obj[key] : (...args) => log.push([key,...args]),
  });
}

function painter() {
  const off = [], screen = [];
  const { game } = enterGame({}, false, 1, {canvas:()=>probe(off)});
  const s = game.run, ctx = probe(screen);
  s.enemies.length = s.props.length = 0;
  const paint = () => {
    screen.length = off.length = 0;
    game.renderGame(ctx,s,390,844);
  };
  return { game, s, off, screen, paint };
}

test("fixed floor, furniture and moonlight are reused across frames; moving opens bounded chunks", () => {
  const {s,off,screen,paint} = painter();
  const sofa = s.layout.obstacles.find(o=>o.kind==="sofa");
  Object.assign(s.cam,{x:sofa.x+180,y:360});
  paint();
  assert.ok(off.length > 20);
  // Static art stays cached while animated light spill still changes.
  const firstFrame = screen.filter(c=>c[0]==="drawImage").map(c=>c[1]);
  s.time = .42;
  paint();
  assert.equal(off.length,0);
  assert.ok(firstFrame.length>1);
  screen.filter(c=>c[0]==="drawImage").forEach((c,i)=>assert.equal(c[1],firstFrame[i]));
  const floorTiles = new Set();
  for(let x=200; x<2250; x+=140) {
    for(let y=400; y<1800; y+=420) {
      Object.assign(s.cam,{x,y});
      paint();
      for(const [op,canvas,...a] of screen) {
        if(op==="drawImage" && a.length===8 && canvas.width<=384) floorTiles.add(canvas);
      }
    }
  }
  assert.ok(floorTiles.size>1 && floorTiles.size<=16, "fixed LRU slots: " + floorTiles.size);
  assert.ok([...floorTiles].reduce((n,c)=>n+c.width*c.height,0)<=2_000_000);
});

test("offscreen decoration is culled; 440-unit mop ray and cat warnings survive, simulation untouched", () => {
  const {s,screen,paint} = painter();
  const {x,y} = s.cam;
  const mob = {x:x-355,y,type:"mop",r:42,hp:10,maxHp:10,aiState:"windup",chargeAng:0,seed:0};
  const prop = {x:x+650,y,kind:"box",rot:0};
  s.enemies.push(mob);
  s.props.push(prop);
  s.catPaws.push({ x:x-238, y, phase:"lock", radius:76, timer:.4, lockDur:.65 });
  const before = JSON.stringify(s);
  paint();
  assert.equal(JSON.stringify(s),before);
  assert.ok(screen.some(([op,a,b])=>op==="lineTo" && a===mob.x+440 && b===mob.y));
  assert.ok(screen.some(([op,t])=>op==="fillText" && t==="0.4 s"));
  assert.ok(screen.some(([op,t])=>op==="fillText" && t==="🧹Boss"));
  assert.ok(!screen.some(([op,a,b])=>op==="translate" && a===prop.x && b===prop.y));
});

test("particle slots recycle after expiry and cap visual bursts without losing hazards", () => {
  const {game,s} = painter();
  game.spawnParticles(40,50,"red",12,20,true);
  const originals = new Set(s.particles);
  for(const p of originals) p.life = .001;
  game.update(.02);
  game.spawnParticles(30,10,"blue",12,45,false);
  assert.ok(s.particles.length===12 && s.particles.every(p=>originals.has(p) && p.color==="blue"));
  const warning = {x:80,y:60,phase:"lock",timer:.6};
  s.catPaws.push(warning);
  game.spawnParticles(1,1,"orange",5000);
  assert.ok(s.particles.length<=512);
  assert.equal(s.catPaws[0],warning);
});

test("unchanged readings do not rewrite HUD text, classes or widths", () => {
  const {game,get} = enterGame();
  game.run.props.length = game.run.enemies.length = 0;
  game.update(.01);
  let writes = 0;
  for(const id of ["hud-life","hud-val","hud-dock","hud-clean","hud-wave","hud-hp","hud-xp","btn-overdrive","btn-giant"]) {
    const e = get(id);
    const text = e.textContent, width = e.style.width;
    Object.defineProperty(e,"textContent",{get:()=>text, set:()=>writes++});
    Object.defineProperty(e.style,"width",{get:()=>width, set:()=>writes++});
    e.classList.toggle=()=>writes++;
  }
  game.update(.01);
  assert.equal(writes,0);
});
