// Platform Adapter Layer — Web / WeChat Mini Game (wx) ready
// Keeping all DOM / Storage / Ad / Share / Haptic calls isolated here
// makes porting to WeChat Mini Games a single-file swap.

import { BOOSTERS, MAPS, SKINS, ACCESSORIES, TALENT_STYLES } from "./config.mjs";
import { restoreHall } from "./lost-found.mjs";

const STORAGE_KEY = "roomba_raid_save_v1";

export const isWeChat = typeof wx !== "undefined" && typeof wx.getSystemInfoSync === "function";

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

function normalizeSave(defaultState, raw) {
  const result = structuredClone(defaultState);
  if (!isRecord(raw)) return result;
  // Shared ghost drops may carry a fractional value into the safe box.
  for (const key of ["coins", "totalExtracted", "bestRunValue"]) {
    if (Number.isFinite(raw[key]) && raw[key] >= 0 && raw[key] <= Number.MAX_SAFE_INTEGER) result[key] = raw[key];
  }
  for (const key of ["goldCores", "totalKills", "extractStreak", "runsPlayed"]) {
    if (isCount(raw[key])) result[key] = raw[key];
  }
  if (isCount(raw.bestStars) && raw.bestStars <= 3) result.bestStars = raw.bestStars;
  if ([1, 2, 3].includes(raw.safeBoxSlots)) result.safeBoxSlots = raw.safeBoxSlots;
  if (typeof raw.playerName === "string" && raw.playerName.trim()) result.playerName = raw.playerName;
  if (MAPS.some((m) => m.id === raw.selectedMap)) result.selectedMap = raw.selectedMap;
  if (TALENT_STYLES.some((s) => s.id === raw.activeTalentStyle)) result.activeTalentStyle = raw.activeTalentStyle;

  for (const [owned, equipped, choices] of [
    ["skinsOwned", "equippedSkin", SKINS], ["accOwned", "equippedAcc", ACCESSORIES],
  ]) {
    if (Array.isArray(raw[owned])) {
      const ids = new Set(choices.map((item) => item.id));
      result[owned] = [...new Set([...result[owned], ...raw[owned].filter((id) => ids.has(id))])];
    }
    if (result[owned].includes(raw[equipped])) result[equipped] = raw[equipped];
  }
  if (isRecord(raw.museum)) {
    result.museum = Object.fromEntries(Object.entries(raw.museum).filter(([, n]) => isCount(n)));
  }
  if (isRecord(raw.boosters)) {
    for (const { id } of BOOSTERS) if (raw.boosters[id] === true) result.boosters[id] = true;
  }
  for (const style of TALENT_STYLES) {
    for (const { nodes, tier } of style.tiers) {
      for (const { id } of nodes) {
        const level = raw.talentLevels?.[id];
        if (!isCount(level) || level < 1 || level > 5) continue;
        result.talentLevels[id] = level;
        if (raw.talentActive?.[style.id]?.[tier] === id) result.talentActive[style.id][tier] = id;
      }
    }
  }
  restoreHall(result, raw);
  return result;
}

export function loadSave(defaultState) {
  try {
    const raw = isWeChat ? wx.getStorageSync(STORAGE_KEY) : localStorage.getItem(STORAGE_KEY);
    return normalizeSave(defaultState, typeof raw === "string" ? JSON.parse(raw) : raw);
  } catch {
    return structuredClone(defaultState);
  }
}

export function writeSave(state) {
  try {
    const data = JSON.stringify(state);
    if (isWeChat) wx.setStorageSync(STORAGE_KEY, data);
    else localStorage.setItem(STORAGE_KEY, data);
    return true;
  } catch {
    return false;
  }
}

export function getTodaySeedString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

export function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedNum) {
  let a = seedNum >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function parseUrlContext() {
  if (isWeChat || typeof window === "undefined") {
    return { seed: null, ghostDrop: null };
  }
  const params = new URLSearchParams(window.location.search);
  const seed = params.get("seed");
  const dropRaw = params.get("drop"); // Format: Name:Value:LootId
  let ghostDrop = null;
  if (dropRaw) {
    const [name, valStr, lootId] = dropRaw.split(":");
    const value = Math.max(5000, Math.min(500000, Number(valStr) || 18800));
    ghostDrop = {
      owner: (name || "群友").slice(0, 12),
      value,
      lootId: lootId || "catcan",
    };
  }
  const map = MAPS.find(m => m.id === params.get("map"));
  return { seed, ghostDrop, map };
}

export function buildChallengeUrl({ seed, owner, value, lootId, mapId }) {
  if (typeof window === "undefined") return "";
  // Do not copy a private, unusable file:// path into a shared message.
  const url = new URL("https://audrey-cn.github.io/indie-game-lab/projects/roomba-raid/");
  if (seed) url.searchParams.set("seed", seed);
  if (MAPS.some(m => m.id === mapId)) url.searchParams.set("map", mapId);
  if (value > 0) {
    const safeOwner = (owner || "摸金特工").replace(/[:&=?]/g, "").slice(0, 10);
    url.searchParams.set("drop", `${safeOwner}:${Math.round(value)}:${lootId || "catcan"}`);
  }
  return url.toString();
}

export async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  let ta;
  try {
    ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    return document.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    ta?.remove();
  }
}

export function vibrate(ms = 14) {
  try {
    if (isWeChat && wx.vibrateShort) wx.vibrateShort({ type: "light" });
    else if (navigator.vibrate) navigator.vibrate(ms);
  } catch {
    // No haptic hardware
  }
}

// Simulated IAA Rewarded Video Ad Hook (swap with wx.createRewardedVideoAd in WeChat Mini Game)
export function showRewardedAd(label, onComplete) {
  const overlay = document.getElementById("ad-sim-overlay");
  const titleEl = document.getElementById("ad-sim-title");
  const timerEl = document.getElementById("ad-sim-timer");
  const skipBtn = document.getElementById("ad-sim-done");
  if (!overlay) {
    onComplete();
    return;
  }
  titleEl.textContent = `📺 模拟激励视频 · ${label}`;
  let left = 2;
  timerEl.textContent = `模拟广告播放中 (${left}s)... 接入微信小游戏时将自动替换为 wx.createRewardedVideoAd`;
  skipBtn.disabled = true;
  skipBtn.textContent = `等待 ${left}s`;
  overlay.hidden = false;

  const iv = setInterval(() => {
    left--;
    if (left <= 0) {
      clearInterval(iv);
      timerEl.textContent = "奖励已就绪！点击领取";
      skipBtn.disabled = false;
      skipBtn.textContent = "领取奖励";
    } else {
      timerEl.textContent = `模拟广告播放中 (${left}s)...`;
      skipBtn.textContent = `等待 ${left}s`;
    }
  }, 650);

  skipBtn.onclick = () => {
    clearInterval(iv);
    overlay.hidden = true;
    onComplete();
  };
}
