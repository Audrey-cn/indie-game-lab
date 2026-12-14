import test from "node:test";
import assert from "node:assert/strict";
import { clampToRoom } from "../src/room-layout.mjs";
import { TALENT_STYLES } from "../src/config.mjs";
import { enterGame } from "./run-fixture.mjs";

// A real v1 save selects one active talent in the matching style and tier.
// No production test hooks, patched damage functions or mocked upgrade pools.
function loadout(id, level) {
  for (const style of TALENT_STYLES) {
    for (const { tier, nodes } of style.tiers) {
      if (nodes.some(n => n.id === id)) return {
        activeTalentStyle: style.id,
        talentLevels: { [id]: level },
        talentActive: { [style.id]: { [tier]: id } },
      };
    }
  }
  throw new Error("Unknown talent: " + id);
}

function arena(initial = {}, seed = 1) {
  const f = enterGame(initial, false, seed);
  const s = f.game.run;
  Object.assign(s, { enemies: [], props: [], poops: [], barrels: [], shockStrips: [], boostPads: [], spawnAcc: 999 });
  const p = s.player;
  p.cooldowns.swatter = 999;
  const enemy = (type, dx = 80, elite = false) => {
    f.game.spawnEnemy(type, { x: p.x + dx, y: p.y }, elite);
    return s.enemies.at(-1);
  };
  return { ...f, s, p, enemy };
}

function contrast(id, measure, zero, full) {
  test(id + " / LV0 vs LV5 through the game entry", () => {
    const run = level => measure(arena(loadout(id, level)));
    assert.deepEqual(run(0), zero);
    assert.deepEqual(run(5), full);
  });
}

contrast("th_dmg", ({ p, enemy, game }) => {
  const target = enemy("lego");
  p.cooldowns.swatter = 0;
  game.updateWeapons(.01);
  return target.maxHp - target.hp;
}, 40, 60);

contrast("th_range", ({ p, enemy, game }) => {
  const outside = enemy("lego", 175);
  p.cooldowns.swatter = 0;
  game.updateWeapons(.01);
  return outside.hp < outside.maxHp;
}, false, true);

contrast("th_vamp", ({ s, p, game, enemy }) => {
  p.hp = 50;
  s.kills = 18;
  game.damageEnemy(enemy("dust"), 999);
  const before = p.hp;
  game.damageEnemy(enemy("dust"), 999);
  const after = p.hp;
  game.damageEnemy(enemy("dust"), 999);
  return [before, after, p.hp];
}, [50,50,50], [50,70,70]);

contrast("th_boss", ({ game, enemy }) => {
  const hit = type => {
    const e = enemy(type);
    game.damageEnemy(e, 20);
    return e.maxHp - e.hp;
  };
  return [hit("lego"), hit("mop")];
}, [20,20], [20,35]);

contrast("gr_dock", ({ s, p, game }) => {
  Object.assign(p, s.layout.dockPos);
  s.cleanTracker.percent = 34;
  game.checkCleanlinessMilestones();
  assert.equal(s.dock.active, false);
  s.cleanTracker.percent = 35;
  game.checkCleanlinessMilestones();
  assert.equal(s.dock.active, true);
  for (let i = 0; i < 41; i++) game.update(.05);
  return s.phase;
}, "playing", "ended");

contrast("gr_coin", ({ s, game, enemy }) => {
  game.damageEnemy(enemy("dust", 85, true), 999);
  return s.gems.filter(g => g.kind === "coin").reduce((n,g) => n + g.val, 0);
}, 5100, 9690);

contrast("gr_search", ({ s, p, game }) => {
  const spot = s.nativeSpots.find(o => o.tier === "blue");
  Object.assign(p, { x: spot.x, y: spot.y });
  s.crates.push({ x:p.x, y:p.y, openTime:2, progress:0, tickAcc:0 });
  game.update(.05);
  return [Math.round(spot.progress * 1000), Math.round(s.crates[0].progress * 1000)];
}, [50,25], [80,40]);

contrast("gr_streak", ({ s, game, saved, get }) => {
  s.looseCoins = 100;
  s.dock.active = true;
  game.update(.01);
  const quote = get("hud-val").textContent;
  game.finishRun(true);
  return [quote, saved().coins];
}, ["现在撤离实拿 ¥100", 100], ["现在撤离实拿 ¥160", 160]);

contrast("gr_key", ({ s, p, game }) => {
  s.hasKey = true;
  s.keyTarget = { x: p.x, y:p.y, radius:75, opened:false, label:"暗格" };
  s.rng = () => 0;
  game.update(.01);
  return s.bagLoot[0].value;
}, 42000, 84000);

contrast("cl_xp", ({ s, p, game }) => {
  s.gems.push({ x:p.x, y:p.y, kind:"xp", val:34 });
  game.update(.01);
  return [p.lv, p.xp, s.phase];
}, [1,34,"playing"], [2,3,"levelup"]);

test("sweep charge affects fresh tiles, not kills or repeated clean passes", () => {
  const sample = lv => {
    const { s, p, game, enemy } = arena(loadout("cl_charge",lv));
    p.x = 340; p.y = 920; p.vx = 120; s.keys.add("KeyD");
    const before = p.charge;
    game.update(.02);
    const first = p.charge;
    game.update(.001);
    assert.equal(p.charge,first);
    game.damageEnemy(enemy("dust"),999);
    return [first - before,p.charge - first];
  };
  const [base,kill] = sample(0), [charged,k] = sample(5);
  assert.ok(base > 0);
  assert.equal(charged,base * 2.25);
  assert.equal(k,kill);
});

test("unselected purchases never activate and wet-floor boots actually grip", () => {
  const {game,enemy}=arena({...loadout("th_dmg",5),activeTalentStyle:"greed"});
  const target=enemy("lego"); game.damageEnemy(target,20);
  assert.equal(target.maxHp-target.hp,20);
  const grip=lv=>{
    const {s,p,game}=arena(loadout("cl_boot",lv));
    s.layout.wetZones = [{x:p.x-20,y:p.y-20,w:40,h:40}];
    s.keys.add("KeyD"); game.update(.04); return p.vx;
  };
  assert.ok(grip(5)>grip(0)*3);
});

test("HUD quote and final payout agree at streak 2; preview never banks it", () => {
  const { s, game, get, saved } = arena({...loadout("gr_streak",5),extractStreak:1});
  s.looseCoins=100; s.bagLoot.push({value:50, lootId:"earbud"});
  s.dock.active=true;
  game.update(.01);
  assert.equal(get("hud-val").textContent,"现在撤离实拿 ¥300");
  assert.equal(get("hud-safe-value").textContent,"¥50");
  game.finishRun(false);
  assert.equal(saved().coins,0);
  game.finishRun(false,true);
  assert.equal(saved().coins,50);
});

// Cross-check the already connected nodes too: each observation is taken
// after combat, movement, a skill activation or a real pickup.
contrast("th_haste", ({game,p,enemy}) => {
  const target = enemy("lego");
  p.cooldowns.swatter = 0;
  game.updateWeapons(.01);
  for(let i=0;i<60;i++) game.updateWeapons(.01);
  return target.maxHp - target.hp;
}, 40, 80);

contrast("th_armor", ({s,p,game}) => {
  s.enemyBullets.push({x:p.x,y:p.y,vx:0,vy:0,life:2,r:5,dmg:130});
  game.update(.02);
  return [s.phase, p.hp];
}, ["ended",0], ["playing",95]);

contrast("th_crit", ({game,p,enemy,roll}) => {
  const target=enemy("lego");
  roll(.50); // Between the base and LV5 critical thresholds.
  p.cooldowns.swatter=0;
  game.updateWeapons(.01);
  return target.maxHp - target.hp;
},40,74);

contrast("th_start", ({game,p,enemy}) => {
  const target=enemy("lego",270,true);
  p.cooldowns.laser=0;
  game.updateWeapons(.01);
  return target.maxHp - target.hp;
},0,124);

contrast("th_od", ({game,p,enemy}) => {
  p.charge=0;
  game.damageEnemy(enemy("dust"),999);
  return Math.round(100*p.charge);
},420,798);

contrast("gr_val", ({game,s,p}) => {
  s.rng=()=>0;
  s.crates.push({x:p.x,y:p.y,progress:.999,minVal:42000,tickAcc:0});
  game.update(.01);
  return s.bagLoot[0].value;
},42000,63000);

contrast("gr_mag", ({game,s,p}) => {
  s.gems.push({x:p.x+200,y:p.y,kind:"coin",val:10});
  for(let i=0;i<10;i++) game.update(.04);
  return s.looseCoins;
},0,10);

contrast("gr_spd", ({game,s,p}) => {
  p.x=340; p.y=920;
  s.keys.add("KeyD");
  game.update(.05);
  return Math.round((p.x-340)*1000);
},7150,8938);

contrast("gr_crate", ({s,p,game}) => {
  if (!s.crates.length) return 0;
  assert.equal(s.crates.length,3);
  const crate=s.crates[0];
  p.x=crate.x; p.y=crate.y;
  for(let i=0;i<45;i++) game.update(.05);
  return s.bagLoot.length;
},0,1);

contrast("cl_wide", ({s,p,game}) => {
  p.x=340;p.y=920;
  const before=s.cleanTracker.cleanedCount;
  s.keys.add("KeyD");
  game.update(.03);
  return s.cleanTracker.cleanedCount-before;
},6,8);

contrast("cl_poop", ({s,p,game}) => {
  s.poops.push({x:p.x,y:p.y});
  game.update(.01);
  return [p.poopSlow,s.poops.length];
},[2.4,0],[0,0]);

contrast("cl_clone", ({game,s}) => {
  game.triggerClone();
  game.update(.05);
  return [s.clones.length, s.clones[0].life];
},[1,11.95],[3,21.95]);

contrast("cl_cd", ({game,s}) => {
  game.triggerClone();
  for(let i=0;i<245;i++) game.update(.05);
  assert.equal(s.clones.length,0);
  game.triggerClone();
  return s.clones.length;
},0,1);

contrast("cl_giant", ({game,p}) => {
  game.triggerGiant();
  for(let i=0;i<162;i++) game.update(.05);
  return p.giant>0;
},false,true);

contrast("cl_giant2", ({game,p}) => {
  let uses=0;
  while(p.giantCharges>0 && uses<4) {
    game.triggerGiant();
    assert.ok(p.giant>0);
    ++uses;
    p.giant=0; // expire the effect before the next free activation
  }
  return uses;
},1,3);

test("the 70% spawn keeps clear coordinates but falls back if a randomized wall clips the king", () => {
  for(const seed of [1,2]) {
    const {s,game}=arena({},seed);
    s.cleanTracker.percent=70;
    game.checkCleanlinessMilestones();
    const king=s.enemies.find(e=>e.type==="mop");
    assert.ok(king);
    const {x,y}=king;
    const probe={x,y};
    clampToRoom(s.layout,probe,king.r);
    assert.deepEqual(probe,{x,y});
    assert.equal(x===1050 && y===920,seed===1);
  }
});

test("a stale card cannot apply twice or replace the next choice", () => {
  const f=arena();
  const first=upgrade(f);
  first[0].onclick();
  first[1].onclick();
  assert.equal(f.p.passives.battery,0);
  upgrade(f);
  first[2].onclick();
  assert.equal(f.p.passives.turbo,0);
  assert.equal(f.s.phase,"levelup");
});

// Level up by actually collecting XP, then click the real draft button. No
// rewarded-ad, reroll, forced pool, all-three pickup or direct applyChoice.
function upgrade(f) {
  const {s,p,get,game} = f;
  s.gems.push({x:p.x,y:p.y,kind:"xp",val:p.xpNext - p.xp});
  game.update(.01);
  assert.equal(s.phase,"levelup");
  const cards=get("choice-list").children;
  assert.equal(cards.length,3);
  assert.equal(new Set(cards.map(b=>b.dataset.card)).size,3);
  return cards;
}
const recipes = {spatula:"magnet",battery:"tesla",turbo:"laser"};

test("100 daily seeds see a matching pair by hand three, with a cross-route card", t => {
  let seen = 0;
  const routes = Object.keys(recipes);
  for(let seed=1;seed<=100;seed++) {
    const f=arena({},seed);
    assert.equal(f.s.seedStr,String(seed));
    const chosen=routes[seed%3], partner=recipes[chosen];
    const first=upgrade(f);
    assert.deepEqual(Array.from(first,b=>b.dataset.card).sort(),[...routes].sort());
    first.find(b=>b.dataset.card===chosen).onclick();
    let offered=false;
    for(let i=2;i<=3;i++) {
      const cards=upgrade(f);
      const mate=cards.find(b=>b.dataset.card===partner);
      assert.ok(cards.some(b=> ![chosen,partner].includes(b.dataset.card)));
      if(mate) offered=true;
      if(i===2) cards.find(b=>b.dataset.card!==partner).onclick();
      else (mate || cards[0]).onclick();
    }
    if(offered) seen++;
  }
  t.diagnostic("no-ad linked option: " + seen + "/100");
  assert.ok(seen>=90);
});

function paired(lead) {
  const f=arena();
  upgrade(f).find(b=>b.dataset.card===lead).onclick();
  for(let i=0;i<2;i++) {
    const cards=upgrade(f);
    const match=cards.find(b=>b.dataset.card===recipes[lead]);
    if(match) { match.onclick(); return f; }
    (cards.find(b=>b.dataset.card==="swatter" || b.dataset.card===lead) ?? cards[0]).onclick();
  }
  assert.fail("starter pair not offered");
}

test("magnet brush sweeps small enemies inward, not the boss; kills pull loot", () => {
  const { p, game, enemy, s }=paired("spatula");
  const sofa=s.layout.obstacles.find(o=>o.kind==="sofa");
  p.x=sofa.x+50; p.y=sofa.y+sofa.h+64;
  const mob=enemy("dust",199), boss=enemy("mop",199);
  game.updateWeapons(.04);
  assert.ok(mob.x<p.x+199);
  assert.equal(boss.x,p.x+199);
  game.damageEnemy(mob,999);
  assert.ok(s.gems.some(g=>g.kind==="xp" && g.forcePull));
});

test("clone circuit harvests genuinely new tiles and cannot farm a stationary cell", () => {
  const {s,p,game}=paired("battery");
  if (!s.clones.length) game.triggerClone();
  const cl=s.clones[0];
  Object.assign(cl,{x:340,y:920,vx:0,vy:0});
  p.charge=0;
  game.update(.01);
  assert.ok(p.charge>0);
  const once=p.charge;
  game.update(.01);
  assert.equal(p.charge,once);
});

test("silent radar slows the cat near cover and speeds up a real under-table search", () => {
  function sample(f) {
    const {s,p,game}=f;
    const spot=s.nativeSpots.find(o=>o.tier==="gold");
    p.x=spot.x;p.y=spot.y;
    const paw={x:p.x+120,y:p.y,phase:"chase",timer:1.7};
    s.catPaws.push(paw); game.update(.05);
    return [paw.x-p.x,spot.progress];
  }
  const off=sample(arena()),on=sample(paired("turbo"));
  assert.ok(on[0]>off[0] && on[1]>off[1]);
});

test("full launch laser still offers three legal openers and preserves evolution priority", () => {
  const f=arena(loadout("th_start",5));
  const cards=upgrade(f);
  assert.ok(!cards.some(c=>c.dataset.card==="laser"));
  cards.find(c=>c.dataset.card==="turbo").onclick();
  const next=upgrade(f);
  assert.equal(next[0].dataset.card,"prism_railgun");
  next[0].onclick();
  assert.equal(f.p.evolutions.prism_railgun,true);
});

test("two level thresholds in one frame cannot overwrite the first draft", () => {
  const f=arena();
  for(const val of [92,48]) f.s.gems.push({x:f.p.x,y:f.p.y,kind:"xp",val});
  f.game.update(.01);
  assert.equal(f.p.lv,2);
  f.get("choice-list").children[0].onclick();
  f.game.update(.01);
  assert.equal(f.p.lv,3);
  assert.equal(f.s.phase,"levelup");
});

test("70% cleaning and the fourth wave cannot summon two kings, even after an immediate kill", () => {
  const advance=(f)=>{ f.s.cleanTracker.percent=70; f.game.checkCleanlinessMilestones(); };
  for (const order of ["wave","clean"]) {
    const f=arena();
    f.s.wave=3;
    if(order==="clean") advance(f);
    f.game.triggerHordeSwarm();
    assert.equal(f.s.enemies.filter(e=>e.type==="mop").length,1);
    if(order==="wave") advance(f);
    assert.equal(f.s.enemies.filter(e=>e.type==="mop").length,1);
  }
  const f=arena();
  f.s.wave=3;f.game.triggerHordeSwarm();
  const king=f.s.enemies.find(e=>e.type==="mop");
  assert.ok(king && f.game.damageEnemy(king,1e6));
  f.s.enemies.splice(f.s.enemies.indexOf(king),1);
  advance(f);
  assert.equal(f.s.enemies.filter(e=>e.type==="mop").length,0);
  f.s.wave=5; f.game.triggerHordeSwarm();
  assert.equal(f.s.enemies.filter(e=>e.type==="mop").length,1);
});

test("sofa charge gives a longer living-room stun than an ordinary obstacle", () => {
  const {s,game,enemy}=arena();
  const sofa=s.layout.obstacles.find(o=>o.kind==="sofa");
  const king=enemy("mop");
  Object.assign(king, {x:sofa.x+sofa.w/2, y:sofa.y+sofa.h+45, aiState:"charge", aiTimer:.5,chargeAng:-Math.PI/2});
  game.update(.04);
  assert.ok(king.stun>2.2);
  assert.equal(king.aiState,"chase");
});

test("real kitchen water gives a charge enough slide to hit the island before braking", () => {
  function attack(wet) {
    const {s,p,game,enemy}=arena({selectedMap:"kitchen",totalKills:500,bestStars:3});
    const island=s.layout.obstacles.find(o=>o.kind==="island");
    const water=s.layout.wetZones.find(w=>w.y>island.y+island.h && w.x<island.x+island.w && w.x+w.w>island.x);
    assert.ok(water);
    p.x=s.layout.dockPos.x; p.y=s.layout.dockPos.y;
    const king=enemy("mop");
    Object.assign(king,{x:Math.max(water.x,island.x)+20,y:water.y+28,
      aiState:"charge",aiTimer:.2,chargeAng:-Math.PI/2});
    if(!wet) s.layout.wetZones=[];
    for(let i=0;i<40 && !king.stun;i++) game.update(.025);
    return king.stun;
  }
  assert.equal(attack(false),0);
  assert.ok(attack(true)>2.2);
});
