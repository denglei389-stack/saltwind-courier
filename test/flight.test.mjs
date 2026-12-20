// Saltwind Courier — tests for the pure world/flight/mission logic.
// Run: node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  heightAt, buildScenery, deliveryStops, mulberry32, WORLD,
} from '../game/src/world.js';
import {
  newPlaneState, stepPlane, windAt, newCargo, stepCargo, cargoScore,
  predictDrop, gradeLanding, inRunwayLane,
} from '../game/src/flight.js';
import {
  newMissionState, checkGate, registerDrop, finishMission, ROUTES,
} from '../game/src/missions.js';

const calm = { wind: { x: 0, z: 0, speed: 0, dir: 0 }, cargoAboard: false };

function fly(p, input, seconds, env = calm) {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) events.push(...stepPlane(p, input, env, 1 / 60));
  return events;
}

test('terrain: islands rise above the sea, open water stays below', () => {
  assert.ok(heightAt(420, 60) > 30, 'Homewater peak');
  assert.ok(heightAt(-980, 760) > 40, 'Gullhaven peak');
  assert.ok(heightAt(0, -900) < 0, 'start lane is water');
  assert.ok(heightAt(0, 1200) < 2, 'channel between islands');
});

test('scenery is deterministic for a seed', () => {
  const a = buildScenery(1220);
  const b = buildScenery(1220);
  assert.equal(a.trees.length, b.trees.length);
  assert.equal(a.houses.length, b.houses.length);
  assert.ok(a.trees.length > 800);
  assert.ok(a.houses.length > 100);
  assert.ok(a.buoys.length >= 16);
});

test('every route stop exists on the chart', () => {
  const names = new Set(deliveryStops().map((s) => s.island));
  for (const route of ROUTES) {
    for (const stop of route.stops) assert.ok(names.has(stop), stop);
  }
});

test('floatplane takes off from the water runway', () => {
  const p = newPlaneState();
  fly(p, { pitch: 0, bank: 0, throttleDelta: 0, throttleSet: 1 }, 14);
  assert.ok(p.speed > 29, `speed ${p.speed}`);
  const events = fly(p, { pitch: 1, bank: 0, throttleDelta: 0 }, 3);
  assert.ok(events.includes('liftoff'));
  assert.equal(p.onWater, false);
  assert.ok(p.y > 6, `altitude ${p.y}`);
});

test('bank turns the plane and pitch trades speed for height', () => {
  const p = newPlaneState();
  Object.assign(p, { onWater: false, airborne: true, y: 300, speed: 55, throttle: 0.7 });
  const h0 = p.heading;
  fly(p, { pitch: 0, bank: 1, throttleDelta: 0 }, 2.5);
  assert.ok(p.heading > h0 + 0.15, 'right bank turns right');
  const q = newPlaneState();
  Object.assign(q, { onWater: false, airborne: true, y: 300, speed: 60, throttle: 0.4 });
  fly(q, { pitch: 1, bank: 0, throttleDelta: 0 }, 3);
  assert.ok(q.y > 315, 'climbs when pulled up');
  assert.ok(q.speed < 60, 'climb costs speed');
});

test('stall drops the nose at low speed', () => {
  const p = newPlaneState();
  Object.assign(p, { onWater: false, airborne: true, y: 400, speed: 20, throttle: 0.2, pitch: 0.3 });
  const events = fly(p, { pitch: 0, bank: 0, throttleDelta: 0 }, 1.2);
  assert.ok(events.includes('stall'));
  assert.ok(p.pitch < 0.3);
});

test('cargo falls, drifts with wind, and scores by distance', () => {
  const p = newPlaneState();
  Object.assign(p, { x: 0, y: 150, z: 0, speed: 50, heading: 0, onWater: false });
  const wind = { x: 6, z: 0, speed: 6, dir: Math.PI / 2 };
  const predicted = predictDrop(p, wind);
  assert.ok(predicted.z > 120, 'sack carries forward');
  assert.ok(predicted.x > 8, 'sack drifts downwind');
  const c = newCargo(p);
  for (let i = 0; i < 600 && !c.landed; i++) stepCargo(c, wind, 1 / 30);
  assert.ok(c.landed);
  assert.ok(Math.abs(c.x - predicted.x) < 2 && Math.abs(c.z - predicted.z) < 2);
  assert.equal(cargoScore(5).points, 600);
  assert.ok(cargoScore(500).points < cargoScore(50).points);
});

test('landing grade rewards a slow, level, into-wind touchdown', () => {
  const good = { vspeed: -0.8, bank: 0.02, speed: 34, heading: Math.PI };
  const wind = { speed: 5, dir: 0 }; // wind blowing toward north; land heading south into it
  const g = gradeLanding(good, wind);
  assert.ok(g.score >= 85 && !g.hard);
  const bad = { vspeed: -7, bank: 0.6, speed: 66, heading: 0 };
  const b = gradeLanding(bad, wind);
  assert.ok(b.hard && b.damage > 0 && b.score < g.score);
});

test('runway lane detection', () => {
  assert.ok(inRunwayLane({ x: 4, z: -600, heading: 0.05 }));
  assert.ok(!inRunwayLane({ x: 300, z: -600, heading: 0 }));
  assert.ok(!inRunwayLane({ x: 0, z: -600, heading: Math.PI / 2 }));
});

test('mission flow: gate, drop, landing, finish', () => {
  const m = newMissionState(0);
  const p = newPlaneState();
  const d = m.deliveries[0];
  Object.assign(p, { x: d.gate.x, y: d.gate.y, z: d.gate.z, onWater: false, speed: 50 });
  assert.ok(checkGate(m, p));
  assert.equal(m.phase, 'drop');
  registerDrop(m, 600, 'DEAD CENTRE');
  assert.equal(m.phase, 'gate');
  assert.equal(m.index, 1);
  assert.ok(m.score > 600);
  m.index = m.deliveries.length;
  m.phase = 'landing';
  p.lastLanding = { score: 90, grade: 'A — smooth' };
  p.hull = 88;
  finishMission(m, p, true);
  assert.ok(m.won && m.landingScore === 360 && m.hullBonus === 264);
});

test('wind gusts stay bounded and seeded rng repeats', () => {
  for (let t = 0; t < 600; t += 7) {
    const w = windAt(ROUTES[2], t);
    assert.ok(w.speed > 2 && w.speed < 22);
  }
  const r1 = mulberry32(42), r2 = mulberry32(42);
  assert.equal(r1(), r2());
  assert.ok(WORLD.runway.zEnd > WORLD.runway.zStart);
});
