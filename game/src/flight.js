// Saltwind Courier — flight model for a laden mail floatplane.
// A deliberately readable arcade-physics model: throttle makes thrust,
// bank makes turn, pitch trades speed for height, and the floats make
// water both runway and hazard. Pure functions, unit-tested in test/.

import { clamp, wrapAngle, heightAt, WORLD } from './world.js';

export const PLANE = {
  maxSpeed: 74,        // m/s, about 144 knots
  cruiseSpeed: 52,
  stallSpeed: 25,
  rotateSpeed: 29,     // speed at which the floats unstick
  maxBank: 1.05,       // radians, about 60 degrees
  maxPitch: 0.52,
  minPitch: -0.46,
  thrustAccel: 7.2,    // m/s^2 at full throttle, still air
  gravity: 9.81,
  fuelBurnFull: 0.55,  // percent per second at full throttle
  cargoMassDrag: 0.12, // extra drag fraction while sacks are aboard
};

export function newPlaneState() {
  return {
    x: WORLD.start.x, z: WORLD.start.z, y: 1.6,
    heading: WORLD.start.heading,
    pitch: 0, bank: 0,
    speed: 0, vspeed: 0,
    throttle: 0,
    onWater: true, airborne: false,
    fuel: 100, hull: 100,
    propAngle: 0, spray: 0,
    stalled: false, warning: '',
    lastLanding: null, // {grade, sink, speed, alignment, score}
    distanceFlown: 0,
  };
}

// Wind for a route: a steady base flow plus slow gusts. Returns the
// vector the air moves toward, in m/s, plus a gust factor for the HUD.
export function windAt(route, time) {
  const base = route ? route.wind : 3;
  const dir = route ? route.windDir : 0.7;
  const gust = 1 + 0.45 * Math.sin(time * 0.37) * Math.sin(time * 0.13 + 1.7)
    + 0.22 * Math.sin(time * 1.31);
  const speed = base * Math.max(0.35, gust);
  return {
    x: Math.sin(dir) * speed,
    z: Math.cos(dir) * speed,
    speed, dir, gust: Math.max(0.35, gust),
  };
}

// One physics step. input: {pitch -1..1 (pull up positive), bank -1..1
// (right positive), throttleDelta -1..1, throttleSet null|0..1}.
// env: {wind, cargoAboard}. Returns event strings for sound/score hooks:
// 'liftoff', 'touchdown', 'hard-landing', 'terrain-hit', 'stall'.
export function stepPlane(p, input, env, dt) {
  const events = [];
  dt = Math.min(dt, 0.05);
  const wind = env.wind || { x: 0, z: 0, speed: 0 };

  // --- throttle ------------------------------------------------------------
  if (input.throttleSet != null) p.throttle = clamp(input.throttleSet, 0, 1);
  p.throttle = clamp(p.throttle + (input.throttleDelta || 0) * dt * 0.85, 0, 1);
  if (p.fuel <= 0) p.throttle = 0;

  // --- attitude ------------------------------------------------------------
  const authority = clamp(p.speed / 42, 0.25, 1); // sluggish when slow
  if (p.onWater) {
    p.bank = clamp(p.bank + (input.bank || 0) * dt * 0.7, -0.28, 0.28);
    p.bank *= Math.max(0, 1 - dt * 2.2);
    const targetPitch = (input.pitch || 0) > 0.15 && p.speed > PLANE.rotateSpeed - 6
      ? 0.13 : 0.015;
    p.pitch += (targetPitch - p.pitch) * Math.min(1, dt * 2.4);
    // Rudder steering on the water: bank keys yaw the floats.
    p.heading = wrapAngle(p.heading + (input.bank || 0) * dt * 0.35
      * clamp(p.speed / 18, 0, 1));
  } else {
    const bankRate = 1.9 * authority;
    p.bank = clamp(p.bank + (input.bank || 0) * bankRate * dt, -PLANE.maxBank, PLANE.maxBank);
    if (!input.bank) p.bank *= Math.max(0, 1 - dt * 0.55); // gentle self-level
    const pitchRate = 0.85 * authority;
    p.pitch = clamp(p.pitch + (input.pitch || 0) * pitchRate * dt,
      PLANE.minPitch, PLANE.maxPitch);
    if (!input.pitch) p.pitch *= Math.max(0, 1 - dt * 0.35);
  }

  // Stall: nose drops, wings mush, sink builds until speed recovers.
  const wasStalled = p.stalled;
  p.stalled = !p.onWater && p.speed < PLANE.stallSpeed;
  if (p.stalled) {
    p.pitch = clamp(p.pitch - dt * 0.55, PLANE.minPitch, PLANE.maxPitch);
    p.bank += Math.sin(p.distanceFlown * 0.05) * dt * 0.35;
    if (!wasStalled) events.push('stall');
  }

  // --- speed: thrust, drag, gravity along the flight path ------------------
  const dragK = 0.00135 * (1 + (env.cargoAboard ? PLANE.cargoMassDrag : 0));
  let accel = p.throttle * PLANE.thrustAccel
    - dragK * p.speed * p.speed
    - PLANE.gravity * Math.sin(p.pitch) * (p.onWater ? 0 : 0.92);
  if (p.onWater) {
    // Float drag: heavy at displacement speed, easing on the step.
    const hump = Math.exp(-Math.pow((p.speed - 13) / 6, 2)) * 1.5;
    accel -= 0.55 + hump + p.speed * 0.012;
    if (p.throttle < 0.05) accel -= p.speed * 0.25; // water braking
  }
  p.speed = clamp(p.speed + accel * dt, 0, PLANE.maxSpeed + 14);

  // --- turn: coordinated, from bank -----------------------------------------
  if (!p.onWater && p.speed > 6) {
    const turnRate = PLANE.gravity * Math.tan(p.bank) / Math.max(18, p.speed);
    p.heading = wrapAngle(p.heading + turnRate * dt);
  }

  // --- velocity over the ground (air velocity plus wind drift) -------------
  const airX = Math.sin(p.heading) * p.speed * Math.cos(p.pitch);
  const airZ = Math.cos(p.heading) * p.speed * Math.cos(p.pitch);
  const drift = p.onWater ? 0.12 : 1;
  const vx = airX + wind.x * drift;
  const vz = airZ + wind.z * drift;

  if (p.onWater) {
    p.vspeed = 0;
    p.y = 1.6 + Math.sin(p.distanceFlown * 0.11) * clamp(p.speed / 60, 0, 0.35);
    p.spray = clamp(p.speed / 34, 0, 1) * (p.speed > 7 ? 1 : p.speed / 7);
    if (p.speed >= PLANE.rotateSpeed && (input.pitch || 0) > 0.12) {
      p.onWater = false; p.airborne = true;
      p.pitch = Math.max(p.pitch, 0.14);
      p.vspeed = 2.2;
      events.push('liftoff');
    }
  } else {
    p.spray = 0;
    const liftSink = p.speed < 34 ? (34 - p.speed) * 0.34 : 0;
    p.vspeed = p.speed * Math.sin(p.pitch) - liftSink
      + Math.sin(p.distanceFlown * 0.02) * (wind.speed * 0.05);
    p.y += p.vspeed * dt;
  }

  p.x += vx * dt;
  p.z += vz * dt;
  p.distanceFlown += Math.hypot(vx, vz) * dt;
  p.propAngle = (p.propAngle + dt * (4 + p.throttle * 46)) % (Math.PI * 2);

  // --- fuel ------------------------------------------------------------------
  if (p.throttle > 0.02 && p.fuel > 0) {
    p.fuel = Math.max(0, p.fuel - dt * PLANE.fuelBurnFull * (0.25 + p.throttle));
  }

  // --- contact with sea and land --------------------------------------------
  const ground = heightAt(p.x, p.z);
  if (!p.onWater) {
    if (ground > 1.2 && p.y <= ground + 2.4) {
      // Terrain strike: bounce off with damage scaled by closure.
      const hit = clamp(14 + Math.abs(p.vspeed) * 3 + p.speed * 0.35, 12, 70);
      p.hull = Math.max(0, p.hull - hit);
      p.y = ground + 9;
      p.pitch = Math.max(p.pitch, 0.16);
      p.speed *= 0.72;
      events.push('terrain-hit');
    } else if (p.y <= 1.7) {
      const landing = gradeLanding(p, wind);
      p.lastLanding = landing;
      p.y = 1.6; p.onWater = true; p.airborne = false;
      p.pitch = 0.02;
      if (landing.hard) {
        p.hull = Math.max(0, p.hull - landing.damage);
        events.push('hard-landing');
      } else {
        events.push('touchdown');
      }
      p.vspeed = 0;
    }
  } else if (ground > 2.2 && p.speed > 4) {
    // Ran the floats up a beach.
    p.hull = Math.max(0, p.hull - clamp(p.speed * 0.8, 4, 34));
    p.speed *= 0.35;
    p.x -= vx * dt * 3; p.z -= vz * dt * 3;
    events.push('terrain-hit');
  }

  // Soft chart edge: a warning, and a gentle push back toward the isles.
  const edge = Math.hypot(p.x, p.z - 1200);
  p.warning = '';
  if (p.stalled) p.warning = 'STALL';
  else if (p.fuel < 14 && p.fuel > 0) p.warning = 'LOW FUEL';
  else if (p.fuel <= 0) p.warning = 'ENGINE STARVED';
  else if (edge > WORLD.bound) p.warning = 'OFF THE CHART — TURN BACK';

  return events;
}

// Grade a water touchdown. Sink rate, bank, speed and alignment with
// the wind decide whether it was a greaser or a hull-bender.
export function gradeLanding(p, wind) {
  const sink = Math.max(0, -p.vspeed);
  const bankDeg = Math.abs(p.bank) * 180 / Math.PI;
  const windAlign = wind && wind.speed > 0.5
    ? Math.cos(wrapAngle(p.heading - (wind.dir + Math.PI))) : 1;
  let score = 100;
  score -= Math.max(0, sink - 1.2) * 16;
  score -= Math.max(0, bankDeg - 6) * 1.6;
  score -= Math.max(0, p.speed - 46) * 1.1;
  score -= Math.max(0, -windAlign) * 12;
  score = clamp(Math.round(score), 0, 100);
  const hard = sink > 4.6 || bankDeg > 26 || p.speed > 62;
  const damage = hard ? clamp((sink - 3) * 7 + Math.max(0, bankDeg - 18), 6, 46) : 0;
  const grade = score >= 92 ? 'S — glassy' : score >= 80 ? 'A — smooth'
    : score >= 65 ? 'B — tidy' : score >= 45 ? 'C — firm'
    : score >= 25 ? 'D — rough' : 'E — hull-bender';
  return { score, grade, sink, bankDeg, speed: p.speed, windAlign, hard, damage };
}

// Is the plane inside the home water-runway lane, roughly aligned?
export function inRunwayLane(p) {
  const r = WORLD.runway;
  const inX = Math.abs(p.x - r.x) <= r.halfWidth + 14;
  const inZ = p.z >= r.zStart - 60 && p.z <= r.zEnd + 130;
  const aligned = Math.abs(wrapAngle(p.heading - r.heading)) < 0.5
    || Math.abs(wrapAngle(p.heading - r.heading - Math.PI)) < 0.5;
  return inX && inZ && aligned;
}

// Cargo sack ballistics: inherits plane velocity, falls under gravity,
// drifts with the wind, flutters a little as the canvas catches air.
export function newCargo(p) {
  return {
    x: p.x, y: p.y - 2, z: p.z,
    vx: Math.sin(p.heading) * p.speed * Math.cos(p.pitch),
    vy: p.vspeed - 1,
    vz: Math.cos(p.heading) * p.speed * Math.cos(p.pitch),
    spin: 0, landed: false, splash: 0, age: 0,
  };
}

export function stepCargo(c, wind, dt) {
  if (c.landed) { c.splash = Math.max(0, c.splash - dt * 0.5); return c; }
  c.age += dt;
  const flutter = Math.sin(c.age * 6.3) * 1.4;
  c.vy -= PLANE.gravity * dt * 0.92;
  c.vx += ((wind.x + flutter) - c.vx) * dt * 0.3;
  c.vz += (wind.z - c.vz) * dt * 0.3;
  c.vy = Math.max(c.vy, -26); // sack drag terminal velocity
  c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
  c.spin += dt * 2.4;
  const ground = Math.max(0, heightAt(c.x, c.z));
  if (c.y <= ground + 0.6) {
    c.y = ground + 0.6;
    c.landed = true;
    c.splash = ground <= 0.6 ? 1 : 0.35;
  }
  return c;
}

// Score a dropped sack by distance to the barge centre.
export function cargoScore(distance) {
  if (distance <= 16) return { points: 600, label: 'DEAD CENTRE' };
  if (distance <= 34) return { points: 450, label: 'ON THE BARGE' };
  if (distance <= 70) return { points: 300, label: 'ALONGSIDE' };
  if (distance <= 130) return { points: 170, label: 'SWIMMER FETCHES IT' };
  if (distance <= 220) return { points: 80, label: 'WET BUT FOUND' };
  return { points: 15, label: 'LOST TO THE TIDE' };
}

// Predicted splash point if dropped now — the bombsight the HUD shows
// as a small drifting reticle once the gate has been threaded.
export function predictDrop(p, wind) {
  const c = newCargo(p);
  for (let i = 0; i < 900 && !c.landed; i++) stepCargo(c, wind, 1 / 30);
  return { x: c.x, z: c.z };
}

export const msToKnots = (ms) => ms * 1.94384;
export const mToFeet = (m) => m * 3.28084;
