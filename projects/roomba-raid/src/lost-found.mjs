// The museum is the collection, not a second inventory. A run is one story
// night: the next visit to the hall is morning, even for an offline player.
import { ACCESSORIES, LOOT_ITEMS, MAPS, MUSEUM_SETS, SKINS, TALENT_COSTS } from "./config.mjs";

export const NOTES = {
  earbud: "左耳机里又有雨声了。明早一起听歌吧。",
  remote: "遥控器回来啦。今晚给你留着那集小火车。",
  cash: "私房钱找到了。给你的轮子换双软鞋吧。",
  catcan: "猫罐头开了。它把第一口让给了你。",
  duck: "小黄鸭又浮在浴缸里了。它说想你。",
  ring: "戒指戴回去了。今天是我们搬来的第七年。",
};

// v1 did not record lifetime income. Infer a lower bound once, never
// mint currency, and do not count a chassis possibly won in a 3-star chest.
function legacyCoreFloor(save, raw) {
  const accessories = ACCESSORIES.reduce((sum, a) => sum + (save.accOwned.includes(a.id) ? a.core || 0 : 0), 0);
  const upgrades = Object.values(save.talentLevels).reduce((sum, lv) =>
    sum + TALENT_COSTS.slice(0, lv).reduce((n, c) => n + c.core, 0), 0);
  const chassis = [0, 1, 2].includes(raw.bestStars)
    ? SKINS.reduce((sum, skin) => sum + (save.skinsOwned.includes(skin.id) ? skin.corePrice : 0), 0)
    : 0;
  const selected = MAPS.find(m => m.id === save.selectedMap)?.unlockReq;
  const priorGate = selected?.type === "cores" && save.bestStars < 3 ? selected.count : 0;
  return Math.max(Math.min(Number.MAX_SAFE_INTEGER, save.goldCores + accessories + upgrades + chassis), priorGate);
}

export function restoreHall(save, raw) {
  save.totalGoldCores = Number.isSafeInteger(raw.totalGoldCores) && raw.totalGoldCores >= 0
    ? Math.max(raw.totalGoldCores, save.goldCores)
    : legacyCoreFloor(save, raw);
  const found = LOOT_ITEMS.filter(item => save.museum[item.id] > 0);
  save.lastReturn = (found.find(item => item.id === raw.lastReturn) || found[0])?.id ?? null;
}

export function grantCores(save, n) {
  save.goldCores += n;
  save.totalGoldCores += n;
}

export function returnKeepsakes(save, items) {
  let note;
  for (const item of items) {
    const id = item.lootId;
    if (item.isGhost || item.isKey || !LOOT_ITEMS.some(l => l.id === id)) continue;
    if (!note || !save.museum[id]) note = id;
    save.museum[id] = (save.museum[id] || 0) + 1;
  }
  if (note) save.lastReturn = note;
}

export function renderHall(save) {
  const lampOn = save.runsPlayed > 0 || !!save.lastReturn;
  const el = id => document.getElementById(id);
  el("hall-note").hidden = !lampOn;
  el("shelf-lamp").hidden = !lampOn;
  el("lamp-label").textContent = lampOn ? "回家灯" : "第一晚点灯";
  el("note-body").textContent = NOTES[save.lastReturn] || "给你留了盏灯。空手回来也没关系。";
  for (const set of MUSEUM_SETS) {
    const n = set.items.filter(id => save.museum[id] > 0).length;
    el("shelf-" + set.id).hidden = n < set.items.length;
    el("progress-" + set.id).hidden = n === set.items.length;
    el("progress-" + set.id).textContent = n + " / " + set.items.length;
  }
}
