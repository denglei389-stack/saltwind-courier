// Saltwind Courier — game state, input and the main loop.
// Screens: title -> playing (pause/help overlays) -> finished.
// Screenshot poses (?shot=1..4&seed=N) freeze a composed scene so the
// entry screenshots are deterministic: chase gate approach, cockpit
// over the water runway, cargo drop over the barge, final approach.

import {
  buildScenery, clamp, wrapAngle, bearingTo, dist2d, WORLD, ISLANDS,
} from './world.js';
import {
  newPlaneState, stepPlane, windAt, newCargo, stepCargo, cargoScore,
  predictDrop, inRunwayLane,
} from './flight.js';
import {
  newMissionState, currentDelivery, checkGate, registerDrop,
  finishMission, setBanner,
} from './missions.js';
import { renderScene } from './render.js';
import { drawHud, drawTitle, drawHelp, drawPaused, drawFinished } from './hud.js';
import { CourierAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 1220) || 1220;
const shotPose = params.get('shot');

const audio = new CourierAudio();
const state = {
  screen: 'title', // title | playing | finished
  paused: false, help: false,
  routeIndex: 0,
  plane: newPlaneState(),
  mission: newMissionState(0),
  scenery: buildScenery(seed),
  cargo: [], particles: [],
  time: 0, titleTime: 0,
  cameraMode: 'chase',
  lookYaw: 0, lookPitch: 0,
  wind: windAt(null, 0),
  predict: null,
  shot: null,
  stallHornTimer: 0,
  refuelNoteShown: false,
};

const keys = new Set();
let mouseDown = false, mouseMoved = 0, lastMouse = null;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = `${window.innerWidth}px`;
  canvas.style.height = `${window.innerHeight}px`;
}
window.addEventListener('resize', resize);
resize();

// --- run setup ---------------------------------------------------------------

function startRoute(routeIndex) {
  state.routeIndex = clamp(routeIndex, 0, 2);
  state.plane = newPlaneState();
  state.mission = newMissionState(state.routeIndex);
  state.plane.fuel = state.mission.route.fuel;
  state.cargo = [];
  state.particles = [];
  state.screen = 'playing';
  state.paused = false;
  state.help = false;
  state.cameraMode = 'chase';
  state.lookYaw = 0; state.lookPitch = 0;
  state.refuelNoteShown = false;
  setBanner(state.mission,
    `${state.mission.route.name} — throttle up and lift off the water`, 4);
}

function toTitle() {
  state.screen = 'title';
  state.paused = false;
  state.help = false;
  state.plane = newPlaneState();
  state.mission = newMissionState(state.routeIndex);
  state.cargo = [];
  state.particles = [];
}

// --- particles ---------------------------------------------------------------

function spawnSplash(x, y, z, count, color = 'rgba(240,252,255,0.95)', power = 7) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * power;
    state.particles.push({
      x, y, z,
      vx: Math.cos(a) * r, vz: Math.sin(a) * r,
      vy: 3 + Math.random() * power,
      life: 0.7 + Math.random() * 0.6, size: 0.5 + Math.random() * 0.9, color,
    });
  }
}

function spawnSpray() {
  const p = state.plane;
  if (!p.onWater || p.speed < 8) return;
  const back = { x: -Math.sin(p.heading), z: -Math.cos(p.heading) };
  const side = { x: Math.cos(p.heading), z: -Math.sin(p.heading) };
  for (const s of [-1, 1]) {
    state.particles.push({
      x: p.x + side.x * 4.6 * s + back.x * 3, y: 0.6,
      z: p.z + side.z * 4.6 * s + back.z * 3,
      vx: back.x * p.speed * 0.35 + side.x * s * 3,
      vz: back.z * p.speed * 0.35 + side.z * s * 3,
      vy: 2.4 + Math.random() * 2.6,
      life: 0.55 + Math.random() * 0.4, size: 0.7 + Math.random(),
      color: 'rgba(245,253,255,0.9)',
    });
  }
}

function stepParticles(dt) {
  for (const pt of state.particles) {
    pt.life -= dt;
    pt.vy -= 9.8 * dt * 0.72;
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.z += pt.vz * dt;
    if (pt.y < 0.2) { pt.y = 0.2; pt.vy = 0; }
  }
  state.particles = state.particles.filter((pt) => pt.life > 0).slice(-420);
}

// --- actions -----------------------------------------------------------------

function dropCargo() {
  const m = state.mission, p = state.plane;
  if (state.screen !== 'playing' || state.paused) return;
  if (m.phase !== 'drop' || p.onWater) {
    if (m.phase === 'gate') setBanner(m, 'Thread the gate ring first', 2.2);
    return;
  }
  if (state.cargo.some((c) => !c.landed)) return; // one sack in the air
  state.cargo.push(newCargo(p));
  audio.dropWhistle();
}

function handlePlaneEvents(events) {
  const m = state.mission, p = state.plane;
  for (const ev of events) {
    if (ev === 'liftoff') {
      audio.liftoff();
      spawnSplash(p.x, 0.5, p.z, 26);
      if (m.elapsed < 20 && m.phase === 'gate') {
        setBanner(m, `Airborne — steer for the gate off ${currentDelivery(m).island}`, 3.4);
      }
    } else if (ev === 'touchdown' || ev === 'hard-landing') {
      audio.thump(ev === 'hard-landing');
      spawnSplash(p.x, 0.6, p.z, ev === 'hard-landing' ? 60 : 30);
      if (p.lastLanding) {
        setBanner(m, `Touchdown ${p.lastLanding.grade} · sink ${p.lastLanding.sink.toFixed(1)} m/s`, 3.4);
      }
      checkFinalLanding();
    } else if (ev === 'terrain-hit') {
      audio.thump(true);
      spawnSplash(p.x, p.y, p.z, 22, 'rgba(200,170,120,0.95)', 6);
      setBanner(m, `Hull struck! ${Math.round(p.hull)}% remaining`, 3);
    } else if (ev === 'stall') {
      setBanner(m, 'Stall — nose down, add throttle', 2.4);
    }
  }
}

function checkFinalLanding() {
  const m = state.mission, p = state.plane;
  if (m.phase !== 'landing' || m.finished) return;
  if (p.onWater && inRunwayLane(p)) {
    finishMission(m, p, true);
    state.screen = 'finished';
    audio.fanfare();
  } else if (p.onWater) {
    setBanner(m, 'Down safe — taxi into the buoyed lane to finish', 3.6);
  }
}

function updateCargo(dt) {
  const m = state.mission;
  for (const c of state.cargo) {
    const wasLanded = c.landed;
    stepCargo(c, state.wind, dt);
    if (!wasLanded && c.landed) {
      const d = currentDelivery(m);
      spawnSplash(c.x, Math.max(0.5, c.y), c.z, 44);
      if (d && m.phase === 'drop') {
        const dist = dist2d(c.x, c.z, d.barge.x, d.barge.z);
        const scored = cargoScore(dist);
        registerDrop(m, scored.points, scored.label);
        audio.splash(scored.points >= 300);
      } else {
        audio.splash(false);
      }
    }
  }
  state.cargo = state.cargo.filter((c) => !c.landed || c.splash > 0.02);
}

function updateRefuel(dt) {
  const p = state.plane;
  if (!p.onWater || p.speed > 4) return;
  const nearDock = dist2d(p.x, p.z, WORLD.homeDock.x, WORLD.homeDock.z) < 190;
  if (nearDock && p.fuel < 99.5) {
    p.fuel = Math.min(100, p.fuel + dt * 9);
    if (!state.refuelNoteShown) {
      setBanner(state.mission, 'Refuelling at the home dock…', 2.6);
      state.refuelNoteShown = true;
    }
  }
  // Taxiing into the lane after the last delivery also finishes the route.
  checkFinalLanding();
}

function checkFailures() {
  const m = state.mission, p = state.plane;
  if (m.finished || state.screen !== 'playing') return;
  if (p.hull <= 0) {
    finishMission(m, p, false, 'The hull gave out — the mail goes by boat today.');
    state.screen = 'finished';
    audio.thump(true);
  } else if (p.fuel <= 0 && p.onWater && p.speed < 1.5
    && dist2d(p.x, p.z, WORLD.homeDock.x, WORLD.homeDock.z) > 240) {
    finishMission(m, p, false, 'Out of fuel and adrift, far from the dock.');
    state.screen = 'finished';
  }
}

// --- input -------------------------------------------------------------------

function readInput() {
  const down = (...codes) => codes.some((c) => keys.has(c));
  return {
    // Pull back (S / Down) climbs, push (W / Up) dives — stick sense.
    pitch: (down('KeyS', 'ArrowDown') ? 1 : 0) - (down('KeyW', 'ArrowUp') ? 1 : 0),
    bank: (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0),
    throttleDelta: (down('ShiftLeft', 'ShiftRight', 'KeyR') ? 1 : 0)
      - (down('ControlLeft', 'ControlRight', 'KeyF') ? 1 : 0),
  };
}

window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }
  audio.ensure();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  const m = state.mission;
  if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
    const idx = Number(e.code.slice(-1)) - 1;
    if (state.screen === 'title') {
      state.routeIndex = idx;
      state.mission = newMissionState(idx);
    }
  } else if (e.code === 'Enter') {
    if (state.screen === 'title' || state.screen === 'finished' || state.paused) {
      startRoute(state.routeIndex);
    }
  } else if (e.code === 'Space') {
    dropCargo();
  } else if (e.code === 'KeyC') {
    state.cameraMode = state.cameraMode === 'chase' ? 'cockpit' : 'chase';
  } else if (e.code === 'KeyP') {
    if (state.screen === 'playing') state.paused = !state.paused;
  } else if (e.code === 'KeyH') {
    state.help = !state.help;
  } else if (e.code === 'Escape') {
    state.help = false;
    if (state.paused) state.paused = false;
  } else if (e.code === 'KeyM') {
    setBanner(m, audio.toggleMute() ? 'Sound off' : 'Sound on', 1.6);
  } else if (e.code === 'KeyT') {
    if (state.screen === 'finished' || state.paused) toTitle();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('mousedown', (e) => {
  audio.ensure();
  mouseDown = true; mouseMoved = 0;
  lastMouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener('mousemove', (e) => {
  if (!mouseDown || !lastMouse) return;
  const dx = e.clientX - lastMouse.x, dy = e.clientY - lastMouse.y;
  mouseMoved += Math.abs(dx) + Math.abs(dy);
  state.lookYaw = clamp(state.lookYaw + dx * 0.004, -1.5, 1.5);
  state.lookPitch = clamp(state.lookPitch - dy * 0.003, -0.55, 0.55);
  lastMouse = { x: e.clientX, y: e.clientY };
});
window.addEventListener('mouseup', () => {
  if (mouseDown && mouseMoved < 6) dropCargo(); // click drops the sack
  mouseDown = false;
  lastMouse = null;
});

// --- screenshot poses ----------------------------------------------------------
// Each pose freezes the simulation (state.shot) with the plane placed
// for a composed frame. Time still advances slowly for water/prop life
// but the plane does not translate, so captures are reproducible.

function placePlane(x, y, z, heading, pitch, bank, speed, throttle) {
  const p = state.plane;
  Object.assign(p, {
    x, y, z, heading, pitch, bank, speed, throttle,
    onWater: false, airborne: true, vspeed: speed * Math.sin(pitch),
    fuel: 78, hull: 96, spray: 0, stalled: false, warning: '',
  });
}

function setupShot(pose) {
  state.shot = pose;
  state.screen = 'playing';
  state.routeIndex = 1;
  state.mission = newMissionState(1);
  const m = state.mission;
  m.elapsed = 96;
  m.score = 1150;
  m.sacksDropped = 1;
  m.deliveries[0].gateDone = true;
  m.deliveries[0].dropped = true;
  m.index = 1;
  const d = currentDelivery(m); // Ternrock on the Crosswind Run

  if (pose === '1') {
    // Chase view, banking toward the glowing gate off Ternrock coast.
    m.phase = 'gate';
    const heading = bearingTo(d.gate.x - 210, d.gate.z - 320, d.gate.x, d.gate.z) + 0.2;
    placePlane(d.gate.x - 210, d.gate.y + 10, d.gate.z - 320, heading, 0.03, -0.34, 54, 0.72);
    state.lookPitch = -0.04;
    state.cameraMode = 'chase';
    setBanner(m, `Gate ahead off ${d.island}`, 99);
  } else if (pose === '2') {
    // Cockpit view on final for the home water runway, buoys ahead.
    m.phase = 'landing';
    m.index = m.deliveries.length;
    m.sacksDropped = m.deliveries.length;
    m.score = 2980;
    placePlane(6, 64, WORLD.runway.zStart - 430, 0.02, -0.055, 0.05, 41, 0.38);
    state.plane.fuel = 41;
    state.cameraMode = 'cockpit';
    setBanner(m, 'Final approach — home water runway', 99);
  } else if (pose === '3') {
    // Cargo sack falling toward the barge target ring.
    m.phase = 'drop';
    d.gateDone = true;
    const heading = bearingTo(d.barge.x - 190, d.barge.z - 340, d.barge.x, d.barge.z) + 0.37;
    placePlane(d.barge.x - 190, 152, d.barge.z - 340, heading, -0.02, 0.18, 49, 0.6);
    state.lookPitch = -0.21;
    state.cameraMode = 'chase';
    state.cargo = [{
      x: d.barge.x - 88, y: 90, z: d.barge.z - 154,
      vx: 14, vy: -17, vz: 22, spin: 1.2, landed: false, splash: 0, age: 2.4,
    }, {
      x: d.barge.x + 24, y: 1.2, z: d.barge.z + 16,
      vx: 0, vy: 0, vz: 0, spin: 0.4, landed: true, splash: 0.85, age: 5,
    }];
    spawnSplash(d.barge.x + 24, 0.6, d.barge.z + 16, 30);
    setBanner(m, `Sack away — ${d.note} for ${d.island}`, 99);
  } else if (pose === '4') {
    // Low final over the buoyed lane, harbour light and village beyond.
    m.phase = 'landing';
    m.index = m.deliveries.length;
    m.sacksDropped = m.deliveries.length;
    m.score = 3120;
    placePlane(-4, 26, WORLD.runway.zStart - 210, -0.015, -0.045, -0.07, 38, 0.3);
    state.plane.fuel = 36;
    state.cameraMode = 'chase';
    setBanner(m, 'Landing checklist — slow, level, into the wind', 99);
  }
  state.wind = windAt(m.route, 40);
  state.time = 40;
}

// --- frame update --------------------------------------------------------------

function update(dt) {
  state.time += dt;
  if (state.shot) {
    // Frozen pose: only water, prop and particles breathe.
    state.plane.propAngle = (state.plane.propAngle + dt * 30) % (Math.PI * 2);
    stepParticles(dt);
    state.predict = state.mission.phase === 'drop'
      ? predictDrop(state.plane, state.wind) : null;
    return;
  }
  if (state.screen === 'title') {
    state.titleTime += dt;
    stepParticles(dt);
    return;
  }
  if (state.paused || state.help || state.screen === 'finished') return;

  const m = state.mission, p = state.plane;
  m.elapsed += dt;
  if (m.bannerTimer > 0) m.bannerTimer -= dt;
  state.wind = windAt(m.route, m.elapsed);
  // Look-around eases back to centre when the mouse is released.
  if (!mouseDown) {
    state.lookYaw *= Math.max(0, 1 - dt * 1.6);
    state.lookPitch *= Math.max(0, 1 - dt * 1.6);
  }

  const input = readInput();
  const events = stepPlane(p, input, {
    wind: state.wind,
    cargoAboard: m.phase === 'gate' || m.phase === 'drop',
  }, dt);
  handlePlaneEvents(events);
  spawnSpray();
  stepParticles(dt);
  updateCargo(dt);
  updateRefuel(dt);
  checkGate(m, p);
  checkFailures();

  state.predict = m.phase === 'drop' && !p.onWater ? predictDrop(p, state.wind) : null;

  if (p.stalled) {
    state.stallHornTimer -= dt;
    if (state.stallHornTimer <= 0) {
      audio.stallHorn();
      state.stallHornTimer = 0.85;
    }
  }
  audio.update(p, state.screen === 'playing');
}

function draw() {
  const w = canvas.width, h = canvas.height;
  renderScene(ctx, state, w, h);
  if (state.screen === 'title') {
    drawTitle(ctx, state, w, h);
  } else {
    drawHud(ctx, state, w, h);
    if (state.screen === 'finished') drawFinished(ctx, state, w, h);
    else if (state.paused) drawPaused(ctx, w, h);
  }
  if (state.help) drawHelp(ctx, w, h);
}

let lastStamp = performance.now();
function frame(stamp) {
  const dt = clamp((stamp - lastStamp) / 1000, 0, 0.05);
  lastStamp = stamp;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

if (shotPose && ['1', '2', '3', '4'].includes(shotPose)) setupShot(shotPose);
requestAnimationFrame(frame);

// Exposed for debugging and automated checks; not used by the game.
window.SaltwindCourier = { state, startRoute, setupShot, ISLANDS };
