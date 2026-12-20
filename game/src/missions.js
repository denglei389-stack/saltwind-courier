// Saltwind Courier — mail routes, objectives and scoring.
// A route is a string of island deliveries. Each delivery has two beats:
// thread the glowing approach gate offshore, then drop the mail sack
// onto the barge raft. The route ends with a graded landing back on
// the home water runway.

import { deliveryStops, WORLD, clamp } from './world.js';

export const ROUTES = [
  {
    id: 'morning', name: 'Morning Post',
    blurb: 'Three gentle hops in a kind breeze. Learn the floats.',
    stops: ['Gullhaven', 'Brinewick', 'Saltmere'],
    wind: 3.2, windDir: 0.8, parTime: 300, fuel: 100,
    gateRadius: 62, dropBonus: 1,
  },
  {
    id: 'crosswind', name: 'Crosswind Run',
    blurb: 'Five islands, a freshening crosswind, tighter gates.',
    stops: ['Gullhaven', 'Ternrock', 'Saltmere', 'Cormorant Cay', 'Brinewick'],
    wind: 6.4, windDir: 1.9, parTime: 480, fuel: 92,
    gateRadius: 52, dropBonus: 1.25,
  },
  {
    id: 'storm', name: 'Storm Ledger',
    blurb: 'The full ledger in gusting weather. Mind the fuel gauge.',
    stops: ['Brinewick', 'Cormorant Cay', 'Farlight', 'Pelican Rest', 'Ternrock', 'Gullhaven'],
    wind: 9.5, windDir: 2.6, parTime: 660, fuel: 84,
    gateRadius: 44, dropBonus: 1.6,
  },
];

const CARGO_NOTES = [
  'a sack of love letters', 'two tins of lamp oil', 'the harbour ledger',
  'a wedding cake, carefully', 'seed potatoes for spring',
  'a box of clock springs', 'the lighthouse keeper\u2019s tea',
  'exam results, sealed', 'a christening gown', 'spare prop bolts',
];

export function buildRoute(routeIndex) {
  const route = ROUTES[clamp(routeIndex, 0, ROUTES.length - 1)];
  const stops = deliveryStops();
  const deliveries = route.stops.map((name, i) => {
    const stop = stops.find((s) => s.island === name);
    return {
      island: name,
      gate: stop.gate, barge: stop.barge, village: stop.village,
      note: CARGO_NOTES[(i * 3 + routeIndex) % CARGO_NOTES.length],
      gateDone: false, dropped: false, dropPoints: 0, dropLabel: '',
    };
  });
  return { route, deliveries };
}

export function newMissionState(routeIndex) {
  const { route, deliveries } = buildRoute(routeIndex);
  return {
    routeIndex, route, deliveries,
    index: 0,              // current delivery
    phase: 'gate',         // gate -> drop -> (next) ... -> landing -> done
    score: 0, gatesThreaded: 0, sacksDropped: 0,
    elapsed: 0, banner: '', bannerTimer: 0,
    finished: false, won: false, failReason: '',
    landingScore: 0, timeBonus: 0, hullBonus: 0,
  };
}

export function currentDelivery(m) {
  return m.index < m.deliveries.length ? m.deliveries[m.index] : null;
}

// The point the compass arrow and minimap should point at right now.
export function objectivePoint(m) {
  const d = currentDelivery(m);
  if (m.phase === 'gate' && d) return { x: d.gate.x, z: d.gate.z, y: d.gate.y, kind: 'gate' };
  if (m.phase === 'drop' && d) return { x: d.barge.x, z: d.barge.z, y: 0, kind: 'barge' };
  return { x: WORLD.runway.x, z: (WORLD.runway.zStart + WORLD.runway.zEnd) / 2, y: 0, kind: 'runway' };
}

export function objectiveText(m) {
  const d = currentDelivery(m);
  if (m.finished) return m.won ? 'Route complete — mail delivered' : m.failReason;
  if (m.phase === 'gate' && d) return `Thread the gate ring off ${d.island}`;
  if (m.phase === 'drop' && d) return `Drop ${d.note} on the ${d.island} barge`;
  if (m.phase === 'landing') return 'Land on the home water runway';
  return '';
}

export function setBanner(m, text, seconds = 3.2) {
  m.banner = text;
  m.bannerTimer = seconds;
}

// Advance the mission when the plane threads a gate. Returns true when
// the gate counted (close enough in 3D, airborne).
export function checkGate(m, plane) {
  const d = currentDelivery(m);
  if (!d || m.phase !== 'gate' || plane.onWater) return false;
  const dx = plane.x - d.gate.x, dy = plane.y - d.gate.y, dz = plane.z - d.gate.z;
  if (Math.hypot(dx, dy, dz) > m.route.gateRadius) return false;
  d.gateDone = true;
  m.gatesThreaded++;
  m.phase = 'drop';
  const centred = 1 - Math.hypot(dx, dy, dz) / m.route.gateRadius;
  const points = Math.round(150 + centred * 150);
  m.score += points;
  setBanner(m, `Gate threaded off ${d.island}  +${points}`);
  return true;
}

// Register a sack landing. Only the first sack per delivery scores.
export function registerDrop(m, points, label) {
  const d = currentDelivery(m);
  if (!d || d.dropped) return null;
  d.dropped = true;
  d.dropPoints = Math.round(points * m.route.dropBonus);
  d.dropLabel = label;
  m.sacksDropped++;
  m.score += d.dropPoints;
  setBanner(m, `${label} at ${d.island}  +${d.dropPoints}`, 3.6);
  m.index++;
  m.phase = m.index < m.deliveries.length ? 'gate' : 'landing';
  if (m.phase === 'landing') {
    setBanner(m, 'All sacks away — bring her home to the water runway', 4.2);
  }
  return d;
}

// Final tally once the plane is stopped on the home lane (or wrecked).
export function finishMission(m, plane, won, reason = '') {
  if (m.finished) return m;
  m.finished = true;
  m.won = won;
  m.failReason = reason;
  if (won) {
    m.landingScore = plane.lastLanding ? plane.lastLanding.score * 4 : 120;
    m.timeBonus = Math.max(0, Math.round((m.route.parTime - m.elapsed) * 2));
    m.hullBonus = Math.round(plane.hull * 3);
    m.score += m.landingScore + m.timeBonus + m.hullBonus;
  }
  return m;
}

export function finalGrade(m) {
  const max = m.deliveries.length * 950 + 900;
  const ratio = m.score / max;
  if (!m.won) return '—';
  if (ratio >= 0.82) return 'S';
  if (ratio >= 0.68) return 'A';
  if (ratio >= 0.54) return 'B';
  if (ratio >= 0.4) return 'C';
  return 'D';
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
