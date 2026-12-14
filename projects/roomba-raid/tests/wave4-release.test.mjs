import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { enterGame } from "./run-fixture.mjs";
import { SKINS } from "../src/config.mjs";

const bag = (...ids) => ids.map((lootId, i) => ({lootId, short:lootId, value:100+i}));
const lobby = f => f.get("btn-res-lobby").onclick();
const roof = f => f.get("map-carousel").children[4].onclick();

test("morning follows a settled night, not defeat preview; even three empty losses light the hallway", () => {
  const f = enterGame();
  assert.equal(f.get("hall-note").hidden,true);
  for (let night=1; night<=3; night++) {
    f.game.finishRun(false);
    assert.equal(f.saved().runsPlayed,night-1);
    if (night===1) assert.equal(f.get("hall-note").hidden,true);
    lobby(f); lobby(f);
    assert.equal(f.get("hall-note").hidden,false);
    assert.match(f.get("note-body").textContent,/灯/);
    assert.equal(f.get("shelf-lamp").hidden,false);
    assert.equal(f.saved().coins,0);
    assert.equal(f.saved().goldCores,0);
    assert.deepEqual(f.saved().museum,{});
    f.get("btn-play").onclick();
  }
});

test("actual returned objects write morning notes; both shelves and old bonuses survive loss and reload", () => {
  const f = enterGame({museum:{earbud:1,remote:2,duck:3,ring:1},extractStreak:2});
  assert.equal(f.get("shelf-sofa").hidden,true);
  f.game.run.bagLoot = bag("catcan","cash");
  f.game.finishRun(true);
  f.game.finishRun(true);
  lobby(f);
  assert.equal(f.saved().museum.cash,1);
  assert.equal(f.get("shelf-sofa").hidden,false);
  assert.equal(f.get("shelf-rich").hidden,false);
  const message = f.get("note-body").textContent;
  assert.match(message,/钱|猫罐/);
  f.get("btn-play").onclick();
  f.game.finishRun(false,true);
  assert.equal(f.saved().extractStreak,0);
  const g = enterGame(f.saved());
  assert.equal(g.get("note-body").textContent,message);
  assert.equal(g.get("shelf-sofa").hidden,false);
  assert.equal(g.get("shelf-rich").hidden,false);
  assert.deepEqual(g.saved().museum,{earbud:1,remote:2,duck:3,ring:1,catcan:1,cash:1});
  assert.equal(g.game.run.lootMult,1.15);
});

test("insurance returns only the covered item; previews, keys and ghost drops never write a note", () => {
  const f = enterGame({safeBoxSlots:3});
  f.game.run.bagLoot=[...bag("duck","earbud"), {lootId:"ring",isKey:true,value:400}, {lootId:"catcan",isGhost:true,value:500}];
  f.game.finishRun(false);
  assert.deepEqual(f.saved().museum,{});
  lobby(f); lobby(f);
  assert.deepEqual(f.saved().museum,{earbud:1});
  assert.match(f.get("note-body").textContent,/耳机/);
  assert.equal(f.get("shelf-rich").hidden,true);
});

test("v1 keeps possessions and uses only proven historical spending for lifetime core migration", () => {
  const old = {coins:4567.5, goldCores:0, museum:{earbud:3,remote:1,catcan:5}, runsPlayed:3,
    accOwned:["none","ahoge","horns"], equippedAcc:"horns", talentLevels:{th_dmg:4},
    skinsOwned:["classic","gold","hidden_duck"], equippedSkin:"gold", safeBoxSlots:2};
  const f=enterGame(old);
  const data=f.saved();
  for (const [key,value] of Object.entries(old)) assert.deepEqual(data[key],value,key);
  assert.equal(data.totalGoldCores,2);
  assert.equal(f.get("shelf-sofa").hidden,false);
  assert.equal(enterGame(data).saved().totalGoldCores,2,"reload must not count purchases twice");
  assert.equal(enterGame({goldCores:1, totalGoldCores:"bad", skinsOwned:["gold"]}).saved().totalGoldCores,1,"skin could be free");
  assert.equal(enterGame({selectedMap:"rooftop",goldCores:0,bestStars:1}).game.run.mapDef.id,"rooftop");
});

test("earn, buy a two-core skin, reload: rooftop stays open at zero balance", () => {
  const f=enterGame({coins:150000});
  f.game.run.coresEarned=2;
  f.game.finishRun(true); lobby(f);
  f.get("btn-quick-garage").onclick();
  f.get("skin-grid").children[SKINS.findIndex(s=>s.id==="gold")].onclick();
  f.get("btn-skin-act").onclick();
  assert.equal(f.saved().goldCores,0);
  assert.equal(f.saved().totalGoldCores,2);
  const g=enterGame(f.saved());
  roof(g);
  assert.equal(g.saved().selectedMap,"rooftop");
  const locked=enterGame({goldCores:1});
  roof(locked);
  assert.equal(locked.game.save.selectedMap,"living");
});

test("settlement and both chest awards count once; a free chassis neither grants nor spends cores", () => {
  const f=enterGame({skinsOwned:SKINS.map(s=>s.id)});
  f.game.run.coresEarned=1;
  f.game.run.cleanTracker.percent=100;
  f.game.finishRun(false);
  assert.equal(f.saved().totalGoldCores,0);
  lobby(f);
  for (const chest of f.get("res-chests").children.slice(1)) {
    chest.onclick(); chest.onclick();
  }
  assert.equal(f.saved().goldCores,4);
  assert.equal(f.saved().totalGoldCores,4);
  const g=enterGame();
  g.game.run.cleanTracker.percent=100;
  g.game.finishRun(true);
  g.get("res-chests").children[2].onclick();
  assert.equal(g.saved().skinsOwned.length,2);
  assert.equal(g.saved().totalGoldCores,0);
});

const gradient=()=>({addColorStop() {}});
function pen(log) {
  return new Proxy({globalAlpha:1, createRadialGradient:gradient, createLinearGradient:gradient,
    createPattern:()=>({}), measureText:()=>({width:20}), getTransform:()=>({a:1,d:1,e:0,f:0})},
    {get:(o,k)=>k in o ? o[k] : (...args)=>log.push([k,...args])});
}

test("night receipt and copy agree on real loss / doubled earnings; file paths stay on device", async () => {
  for (const success of [true,false]) {
    const ink=[];
    let copied;
    const f=enterGame({},false,42,{canvas:()=>pen(ink), clipboard:{writeText:async t=>{copied=t;}}});
    f.game.run.bagLoot=bag("earbud");
    f.game.run.looseCoins=75;
    f.game.finishRun(success,true);
    if(success) { f.get("btn-res-ad").onclick(); f.get("ad-sim-done").onclick(); }
    await f.get("btn-res-share-poster").onclick();
    const amount=success?"¥350":"¥75";
    assert.ok(copied.includes(amount));
    assert.match(copied,/map=living/);
    assert.match(copied,/https:\/\/audrey-cn\.github\.io\/indie-game-lab\/projects\/roomba-raid\/\?seed=42/);
    assert.doesNotMatch(copied,/file:|private|personal/);
    assert.match(f.get("share-status").textContent,/已复制/);
    assert.equal(f.get("share-link").hidden,true);
    const lines=ink.filter(([k])=>k==="fillText").map(([,text])=>text);
    assert.ok(lines.includes(amount));
    assert.ok(lines.some(s=>s.includes("夜巡收据")));
    assert.doesNotMatch(lines.join(""),/扫码|二维码|已自动复制/);
  }
  const shell=await readFile(new URL("../src/shell.html",import.meta.url),"utf8");
  assert.doesNotMatch(shell,/扫码|二维码|已自动复制/);
  assert.match(shell,/1\.25[\s\S]*1\.5[\s\S]*收藏/);
});

test("denied clipboard: strict fallback result, selectable URL and removed temporary field even on throw", async () => {
  for(const result of [false,undefined,"throws",true]) {
    let removed=0;
    const f=enterGame({},false,17,{canvas:()=>pen([]), clipboard:{writeText:async()=>{throw Error("blocked");}},
      execCommand:()=>{if(result==="throws") throw Error("denied");return result;}, removed:()=>removed++});
    f.game.finishRun(false,true);
    await f.get("btn-res-share-poster").onclick();
    assert.equal(removed,1);
    assert.equal(f.get("share-link").hidden,result===true);
    if(result!==true) {
      assert.match(f.get("share-status").textContent,/手动复制/);
      assert.match(f.get("share-link").value,/^https:.*seed=17/);
    }
  }
});

test("late clipboard completion cannot reopen a dismissed receipt", async () => {
  let resolve;
  const f=enterGame({},false,1,{canvas:()=>pen([]),clipboard:{writeText:()=>new Promise(ok=>{resolve=ok;})}});
  f.game.finishRun(true);
  const action=f.get("btn-res-share-poster").onclick();
  assert.equal(f.get("share-modal").hidden,false);
  f.get("btn-share-close").onclick();
  resolve(); await action;
  assert.equal(f.get("share-modal").hidden,true);
});

for(const selectedMap of ["kitchen","study","cat_palace","rooftop"]) {
  test(selectedMap+": illustrated furniture and ambient plates are cached without moving triggers", () => {
    const off=[], screen=[];
    const f=enterGame({selectedMap,bestStars:3,totalKills:200,museum:{catcan:2}},false,1,{canvas:()=>pen(off)});
    const s=f.game.run;
    assert.equal(s.mapDef.id,selectedMap);
    const snapshot=JSON.stringify(s.layout);
    const ctx=pen(screen);
    const cover=s.layout.hiddenZones[0];
    Object.assign(s.cam,{x:cover.x+cover.w/2,y:cover.y+cover.h/2});
    off.length=0;
    f.game.renderGame(ctx,s,390,844);
    assert.ok(off.filter(([key,path])=>key==="fill"&&path).length>15,"missing inked plates");
    assert.ok(screen.some(([op,c])=>op==="drawImage"&&c.width>cover.w&&c.height>cover.h&&c.width!==322));
    off.length=0;
    f.game.renderGame(ctx,s,390,844);
    assert.equal(off.length,0,"static geometry rebuilt");
    assert.equal(JSON.stringify(s.layout),snapshot);
  });
}

test("shared layout reproduces the seed and map without granting access to locked maps", () => {
  const search="?seed=27&map=kitchen";
  const expected=enterGame({selectedMap:"kitchen",bestStars:1},false,27);
  const invited=enterGame({bestStars:1},false,2,{search});
  assert.deepEqual(JSON.parse(JSON.stringify(invited.game.run.layout)),JSON.parse(JSON.stringify(expected.game.run.layout)));
  assert.equal(enterGame({},false,27,{search}).game.run.mapDef.id,"living");
  assert.equal(enterGame({bestStars:3},false,2,{search:"?seed=1&map=unknown"}).game.run.mapDef.id,"living");
});

test("migration counts a paid chassis only when the old star record rules out a free chest", () => {
  const gold = {skinsOwned:["classic","gold"],goldCores:0};
  const paid = enterGame({...gold,bestStars:2});
  assert.equal(paid.saved().totalGoldCores,2);
  assert.equal(paid.saved().goldCores,0);
  roof(paid);
  assert.equal(paid.saved().selectedMap,"rooftop");
  assert.equal(enterGame({...gold,bestStars:3}).saved().totalGoldCores,0);
  const unknown = enterGame(gold).saved();
  assert.equal(enterGame(unknown).saved().totalGoldCores,0,"later normalization cannot supply missing provenance");
});
