import { NIGHT_ROUTES } from "./config.mjs";
import { clampToRoom } from "./room-layout.mjs";

export const hasPart = (p, id) => (p.weapons[id] || p.passives[id] || 0) > 0;
export const linked = (p, route) => hasPart(p, route.lead) && hasPart(p, route.mate);
export const routeFor = id => NIGHT_ROUTES.find(r => r.lead === id || r.mate === id);

export function refreshRoutes(p) {
  const added = [];
  for (const r of NIGHT_ROUTES) {
    if (!linked(p, r) || p.routes[r.id]) continue;
    p.routes[r.id] = true;
    added.push(r);
  }
  return added;
}

// Seeded candidate pool is already shuffled. Reserve one slot for an evolution,
// one for another direction, and (by hand three) the starter's missing half.
// A pair is optional: skipping it never closes off the other weapons.
export function draftCards(s, pool, evolutions) {
  const p = s.player;
  s.draftCount++;
  if (s.draftCount === 1) {
    return NIGHT_ROUTES.map(r => pool.find(c => c.id === r.lead));
  }
  const hand = evolutions.slice(0, 1);
  const add = c => { if (c && hand.length < 3 && !hand.includes(c)) hand.push(c); };
  const lead = s.firstRoute;
  const needsMate = lead && !linked(p, lead);
  const partner = needsMate && pool.find(c => c.id === lead.mate);
  if (partner && (s.draftCount === 3 || s.rng() < (s.draftCount === 2 ? .65 : .26))) add(partner);
  // Keep recommending other build pieces and the uncategorized weapons alike.
  add(pool.find(c => routeFor(c.id) !== lead));
  for (const c of pool) add(c);
  return hand;
}

export function nearRect(p, r, margin = 0) {
  const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.w);
  const dy = Math.max(r.y - p.y, 0, p.y - r.y - r.h);
  return dx * dx + dy * dy <= margin * margin;
}

export function sheltered(p, layout) {
  return layout.hiddenZones.some(r => nearRect(p, r, 32))
    || layout.obstacles.some(r => nearRect(p, r, p.r + 42));
}

export const KING_RADIUS = 36;

// Test the entire footprint, including the randomized room cutout. Preserve a
// valid milestone anchor. For the horde/fallback, sample distinct radial lanes
// instead of retrying the same blocked random direction twelve times.
export function kingSpawn(layout, player, anchor, distance) {
  const fits = pos => {
    if (Math.hypot(pos.x - player.x, pos.y - player.y) < KING_RADIUS + player.r) return false;
    const probe = { ...pos };
    clampToRoom(layout, probe, KING_RADIUS);
    return pos.x === probe.x && pos.y === probe.y;
  };
  if (anchor && fits(anchor)) return anchor;
  const start = Math.random() * Math.PI * 2;
  for (const radius of [distance, distance * 1.42, distance * .72]) {
    for (let i = 0; i < 12; i++) {
      const a = start + i * Math.PI / 6;
      const point = { x: player.x + Math.cos(a) * radius, y: player.y + Math.sin(a) * radius };
      if (fits(point)) return point;
    }
  }
  return null;
}

// Follow the ORIGINAL telegraphed line. Wet tiles lengthen the skid once per
// charge, never steer it at the island for free. Dry charges keep their range.
export function advanceRush(layout, e, dt) {
  const wet = layout.mapId === "kitchen" && layout.wetZones.some(r => nearRect(e, r, e.r));
  const slipping = wet && !e.skidding;
  if (slipping) {
    e.skidding = true;
    e.aiTimer = Math.max(e.aiTimer, .78);
  }
  const step = (e.skidding ? 570 : 440) * dt;
  e.x += Math.cos(e.chargeAng) * step;
  e.y += Math.sin(e.chargeAng) * step;
  const hit = layout.obstacles.find(r => nearRect(e, r, e.r));
  const stopped = clampToRoom(layout, e, e.r);
  if (!stopped) return { slipping };
  const sofa = layout.mapId === "living" && hit?.kind === "sofa";
  const island = e.skidding && hit?.kind === "island";
  e.aiState = "chase";
  e.aiTimer = 3.2;
  e.stun = island ? 3.6 : sofa ? 3.1 : 2.2;
  e.skidding = false;
  e.vx = e.vy = 0;
  return { impact: island ? "水滑撞岛 · 归桩线空出" : sofa ? "撞进沙发 · 弹簧缠住了" : "撞上家具" };
}

export function departureQuote(total, priorStreak, level) {
  const multiplier = priorStreak >= 2 ? 1.5 : priorStreak === 1 ? 1.25 : 1;
  return Math.round(total * multiplier * (100 + 12 * level) / 100);
}
