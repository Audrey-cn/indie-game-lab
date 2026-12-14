import { test } from "node:test";
import assert from "node:assert/strict";
import { RACE_MAPS, buildTrackTable, TRACK_HALF_W } from "../src/rendering/lunar-race-track.mjs";
import {
  TEST_FLEET, BARRIERS, resetPilot, drivePilot, resolveTraffic, lapGap, apexLine,
} from "../src/simulation/lunar-race-pilots.mjs";

function pilot(i, props = {}) {
  const p = { ...TEST_FLEET[i], idx: i };
  resetPilot(p);
  return Object.assign(p, props);
}

const straight = { totalLen: 420, sampleAtDist(s, f) { f.curv = f.roll = 0; } };

test("approach outside, clip the apex, unwind outside; inverted turns mirror the line", () => {
  const turn = { sampleAtDist(s, f) { f.curv = Math.abs(s) < 10 ? 0.035 : 0; f.roll = 0; } };
  assert.ok(apexLine(turn, -22) < -1);
  assert.ok(apexLine(turn, 0) > 2);
  assert.ok(apexLine(turn, 22) < -1);
  assert.ok(apexLine({ sampleAtDist(s, f) { turn.sampleAtDist(s, f); f.roll = Math.PI; } }, 0) < -2);
});

test("a slower vehicle and an active roadblock across the seam force separate passing lines", () => {
  for (const barrier of [false, true]) {
    const p = pilot(0, { speed: 25, dist: 400, lat: 0 });
    const blocker = barrier ? { active: true, halfW: 1.98, lat: 0, dist: 6 } : pilot(1, { speed: 11, lat: 0, dist: 6 });
    let passed = false;
    for (let tick = 0; tick < 180; tick++) {
      if (!barrier) blocker.dist += blocker.speed / 60;
      drivePilot(p, straight, 1/60, 25, barrier ? [blocker] : [], barrier ? [p] : [p, blocker], null);
      const ahead = lapGap(blocker.dist - p.dist, straight.totalLen);
      if (Math.abs(ahead) < 3) assert.ok(Math.abs(p.lat) > (barrier ? 2.95 : 2));
      if (ahead < -4) passed = true;
    }
    assert.ok(passed, "passing should not stall behind a blocker");
    assert.ok(Math.abs(p.lat) < 1, "returns to the free racing line");
  }
});

test("contact solver separates a pinched pack even across a lap seam and applies impulse", () => {
  const cars = [pilot(0,{ dist: 420, lat: 6.3, speed: 14 }), pilot(1,{ dist: 418, lat: 6.3, speed: 32 }), pilot(2,{ dist: 0, lat: 6.1, speed: 20 })];
  let hits = 0;
  resolveTraffic(cars, straight.totalLen, [], null, () => hits++);
  assert.ok(hits > 0);
  assert.ok(cars[1].speed < 32);
  for (const c of cars) {
    assert.ok(Math.abs(c.lat) <= TRACK_HALF_W - 1);
    for (const b of cars) if (c !== b)
      assert.ok(Math.abs(lapGap(c.dist - b.dist, straight.totalLen)) >= 3 || Math.abs(c.lat - b.lat) >= 2);
  }
  resetPilot(cars[1]);
  assert.equal(cars[1].lat, TEST_FLEET[1].grid);
  assert.equal(cars[1].speed, 0);
  assert.equal(cars[1].roll, 0);
});

for (const [idx, map] of RACE_MAPS.entries()) {
  test(map.id + ": a three-car field clears active barriers and corners without overlap", () => {
    const track = buildTrackTable(map);
    const cars = TEST_FLEET.map((_, i) => pilot(i));
    const obstacles = BARRIERS.map(b => ({
      ...b, active: idx === 1 || b.kind === "pillar" || b.u < 0.35,
      halfW: b.kind === "pillar" ? 1.05 : 1.98, dist: b.u * track.totalLen,
    }));
    const dt = [1/60, 1/30, 1/20][idx];
    let fastest = 0, didBrake = false, didLean = false;
    for (let tick = 0; tick < 480/dt && cars.some(c => c.dist < 3*track.totalLen); tick++) {
      for (const c of cars) {
        const v = c.idx === tick % 3 && tick % 80 < 25 ? 29 : c.baseSpeed;
        drivePilot(c, track, dt, v, obstacles, cars, null);
      }
      resolveTraffic(cars, track.totalLen, obstacles, null);
      for (const c of cars) {
        assert.ok([c.dist, c.lat, c.speed, c.pitch, c.headingYaw, c.roll].every(Number.isFinite));
        assert.ok(Math.abs(c.lat) <= TRACK_HALF_W - 1);
        didBrake ||= c.braking;
        didLean ||= Math.abs(c.roll) > 0.02;
        for (const b of cars) if (b !== c)
          assert.ok(Math.abs(lapGap(c.dist - b.dist, track.totalLen)) >= 3 || Math.abs(c.lat - b.lat) >= 2);
        for (const b of obstacles) if (b.active && Math.abs(lapGap(c.dist - b.dist, track.totalLen)) < 2.3)
          assert.ok(Math.abs(c.lat - b.lat) > b.halfW + 0.95);
        fastest = Math.max(fastest, c.speed);
      }
    }
    assert.ok(didBrake && didLean && fastest > 20);
    assert.ok(cars.every(c => c.dist >= 3*track.totalLen));
  });
}
