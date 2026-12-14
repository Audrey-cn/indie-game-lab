import { CATS, TRACKS, migrateV3Save } from './config.mjs';

// v3 stored mixed-mode time REMAINING. Keep it, but never infer a lap time
// from a balance that included candy, penalties and previous tracks.
export function migrateCareer(raw) {
  const save = migrateV3Save(raw);
  save.records = {};
  for (const {id} of TRACKS) {
    const r = raw?.records?.[id];
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const row = save.records[id] = {};
    if (Number.isFinite(r.practice) && r.practice > 0) row.practice = r.practice;
    if (Number.isFinite(r.carry) && r.carry >= 0) row.carry = r.carry;
    if (Number.isSafeInteger(r.stars) && r.stars >= 0) row.stars = r.stars;
    if (r.clean === true) row.clean = true;
  }
  return save;
}

export function recordsLabel(save, id) {
  const r = save.records[id];
  const legacy = save.bestTrackTimes[id];
  if (!r) return legacy ? '旧余时 ' + legacy.toFixed(1) + 's' : '已通关';
  const time = n => n == null ? '—' : n.toFixed(2) + 's';
  return '练习 ' + time(r.practice) + '<br>冒险余 ' + time(r.carry)
    + '<br>★ ' + (r.stars ?? 0) + (r.clean ? ' · 无辅助' : '');
}

export function recordClear(save, run, isUnlocked) {
  if (run.receipt) return run.receipt;
  const before = new Set(CATS.filter(isUnlocked));
  const {mode, track, trackIndex, elapsed, timeLeft, pops, stars} = run;
  const r = save.records[track.id] ||= {};
  if (!save.clearedTracks.includes(trackIndex)) save.clearedTracks.push(trackIndex);
  if (mode === 'practice') {
    if (elapsed > 0) r.practice = Math.min(r.practice ?? Infinity, elapsed);
  } else if (mode === 'tourney') {
    r.carry = Math.max(r.carry ?? 0, timeLeft);
    if (trackIndex === TRACKS.length - 1) save.bestTourneyTime = Math.max(save.bestTourneyTime, timeLeft);
  }
  r.stars = Math.max(r.stars ?? 0, stars);
  const clean = pops === 0 && !run.assisted;
  if (clean) r.clean = true;
  // Keep the historical no-pop cat distinct from the stricter no-recall badge.
  if (!pops) save.noPopClears++;
  if (run.secretFound) save.secretsFound++;
  save.totalStars += stars;
  const unlocked = CATS.filter(c => !before.has(c) && isUnlocked(c));
  save.unlockedCats.push(...unlocked.map(c => c.id));
  return run.receipt = {clean, unlocked};
}
