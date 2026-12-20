// Saltwind Courier — world definition: a bright coastal archipelago.
// Coordinates are metres. x grows east, z grows north, y is altitude
// above sea level. Heading 0 is north (+z), heading PI/2 is east (+x).
// Everything here is deterministic: the same seed always builds the
// same islands, villages, trees and boats, so screenshots and replays
// are stable and no network asset is ever needed.

export const WORLD = {
  seaLevel: 0,
  bound: 5200, // soft edge of the charted sea, metres from origin
  homeDock: { x: 150, z: -330 },
  // The home water runway: a buoyed lane running north past the dock.
  runway: { x: 0, zStart: -980, zEnd: -140, halfWidth: 46, heading: 0 },
  start: { x: 0, z: -900, heading: 0 },
};

// --- deterministic random helpers -------------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(ix, iz, seed = 7) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Smooth value noise in [-1, 1], used to roughen island slopes.
export function valueNoise(x, z, scale, seed = 7) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * sx, bot = c + (d - c) * sx;
  return (top + (bot - top) * sz) * 2 - 1;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const bearingTo = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);
export const headingDeg = (h) => ((h * 180 / Math.PI) % 360 + 360) % 360;
export const compassName = (deg) => {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(deg / 45) % 8];
};

// --- islands -----------------------------------------------------------------
// Each island is a cluster of gaussian peaks. `village` marks where the
// houses gather; `gate` is the mail approach ring offshore of the coast
// and `barge` is the cargo target raft the sack must land on.

export const ISLANDS = [
  {
    name: 'Homewater', x: 420, z: 60, village: { x: 300, z: -190 },
    peaks: [
      { dx: 0, dz: 0, r: 620, h: 74 }, { dx: 330, dz: 260, r: 380, h: 52 },
      { dx: -260, dz: 330, r: 330, h: 44 }, { dx: 120, dz: -360, r: 360, h: 30 },
    ],
  },
  {
    name: 'Gullhaven', x: -980, z: 760, village: { x: -860, z: 520 },
    gate: { x: -700, z: 330, y: 150 }, barge: { x: -760, z: 210 },
    peaks: [
      { dx: 0, dz: 0, r: 540, h: 96 }, { dx: -300, dz: 240, r: 340, h: 64 },
      { dx: 260, dz: -220, r: 320, h: 46 },
    ],
  },
  {
    name: 'Brinewick', x: 1250, z: 980, village: { x: 1080, z: 760 },
    gate: { x: 900, z: 560, y: 160 }, barge: { x: 880, z: 420 },
    peaks: [
      { dx: 0, dz: 0, r: 580, h: 112 }, { dx: 340, dz: 300, r: 360, h: 70 },
      { dx: -320, dz: 260, r: 300, h: 58 }, { dx: 60, dz: -380, r: 330, h: 40 },
    ],
  },
  {
    name: 'Ternrock', x: -1750, z: 2050, village: { x: -1580, z: 1840 },
    gate: { x: -1380, z: 1600, y: 170 }, barge: { x: -1330, z: 1460 },
    peaks: [
      { dx: 0, dz: 0, r: 500, h: 138 }, { dx: -280, dz: -200, r: 320, h: 84 },
      { dx: 300, dz: 220, r: 300, h: 66 },
    ],
  },
  {
    name: 'Saltmere', x: 420, z: 2450, village: { x: 300, z: 2200 },
    gate: { x: 120, z: 1960, y: 155 }, barge: { x: 60, z: 1830 },
    peaks: [
      { dx: 0, dz: 0, r: 640, h: 88 }, { dx: -380, dz: 300, r: 360, h: 60 },
      { dx: 400, dz: 260, r: 340, h: 72 }, { dx: -60, dz: -420, r: 380, h: 38 },
    ],
  },
  {
    name: 'Cormorant Cay', x: 2050, z: 2250, village: { x: 1900, z: 2030 },
    gate: { x: 1680, z: 1800, y: 180 }, barge: { x: 1640, z: 1660 },
    peaks: [
      { dx: 0, dz: 0, r: 470, h: 150 }, { dx: 300, dz: -260, r: 300, h: 92 },
      { dx: -260, dz: 300, r: 280, h: 78 },
    ],
  },
  {
    name: 'Pelican Rest', x: -520, z: 3650, village: { x: -380, z: 3420 },
    gate: { x: -180, z: 3160, y: 165 }, barge: { x: -120, z: 3020 },
    peaks: [
      { dx: 0, dz: 0, r: 560, h: 104 }, { dx: 360, dz: 240, r: 330, h: 66 },
      { dx: -340, dz: -260, r: 320, h: 54 },
    ],
  },
  {
    name: 'Farlight', x: 1550, z: 3850, village: { x: 1400, z: 3620 },
    gate: { x: 1180, z: 3380, y: 190 }, barge: { x: 1120, z: 3240 },
    lighthouse: { x: 1330, z: 3560 },
    peaks: [
      { dx: 0, dz: 0, r: 520, h: 164 }, { dx: -320, dz: -240, r: 300, h: 96 },
      { dx: 330, dz: 280, r: 310, h: 84 },
    ],
  },
  {
    name: 'Mackerel Skerry', x: -2350, z: -350, village: null,
    peaks: [{ dx: 0, dz: 0, r: 380, h: 58 }, { dx: 240, dz: 180, r: 240, h: 40 }],
  },
  {
    name: 'Widow Shoal', x: 2650, z: -500, village: null,
    peaks: [{ dx: 0, dz: 0, r: 420, h: 66 }, { dx: -260, dz: 220, r: 260, h: 44 }],
  },
  {
    name: 'Gannet Stack', x: -300, z: -2150, village: null,
    peaks: [{ dx: 0, dz: 0, r: 360, h: 92 }, { dx: 220, dz: -160, r: 220, h: 52 }],
  },
];

// Terrain height in metres. Peaks are raised-cosine domes so coastlines
// fall smoothly into the sea; two noise octaves roughen the slopes but
// are faded out near sea level so beaches stay clean.
export function heightAt(x, z) {
  let h = -14; // sea floor
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    if (dx * dx + dz * dz > 1600 * 1600) continue;
    for (const p of isl.peaks) {
      const px = x - (isl.x + p.dx), pz = z - (isl.z + p.dz);
      const d = Math.hypot(px, pz) / p.r;
      if (d >= 1) continue;
      const dome = 0.5 + 0.5 * Math.cos(d * Math.PI);
      h += p.h * Math.pow(dome, 1.35);
    }
  }
  if (h > -6) {
    const rough = clamp((h + 6) / 30, 0, 1);
    h += valueNoise(x, z, 260, 11) * 9 * rough;
    h += valueNoise(x, z, 74, 23) * 3.4 * rough;
  }
  return h;
}

// Surface normal by finite difference; used for terrain shading/slope.
export function normalAt(x, z, eps = 14) {
  const hl = heightAt(x - eps, z), hr = heightAt(x + eps, z);
  const hd = heightAt(x, z - eps), hu = heightAt(x, z + eps);
  const nx = (hl - hr) / (2 * eps), nz = (hd - hu) / (2 * eps);
  const inv = 1 / Math.hypot(nx, 1, nz);
  return { x: nx * inv, y: inv, z: nz * inv };
}

export function slopeAt(x, z) {
  const n = normalAt(x, z);
  return 1 - n.y; // 0 flat, grows toward cliffs
}

export function isLand(x, z) { return heightAt(x, z) > 0.6; }

// --- placed scenery ----------------------------------------------------------
// Trees, houses, boats and clouds are generated once from a seed. The
// renderer culls by distance, so a few thousand items cost little.

const HOUSE_WALLS = ['#fff4e0', '#ffe3c2', '#f7d9b0', '#eaf3ff', '#ffd9d2', '#e6f4d8'];
const HOUSE_ROOFS = ['#c4452b', '#a83a2a', '#7d5a3c', '#3f6d8e', '#b85c33'];

function scatterOnIsland(rng, isl, count, minH, maxH, maxSlope) {
  const out = [];
  let guard = count * 30;
  while (out.length < count && guard-- > 0) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 780;
    const x = isl.x + Math.cos(a) * r, z = isl.z + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h < minH || h > maxH) continue;
    if (slopeAt(x, z) > maxSlope) continue;
    out.push({ x, z, h });
  }
  return out;
}

export function buildScenery(seed = 1220) {
  const rng = mulberry32(seed);
  const trees = [], houses = [], boats = [], clouds = [], rocks = [];

  for (const isl of ISLANDS) {
    for (const p of scatterOnIsland(rng, isl, 240, 3, 95, 0.34)) {
      trees.push({
        x: p.x, z: p.z, y: p.h, s: 0.75 + rng() * 0.9,
        hue: rng(), pine: rng() < 0.62,
      });
    }
    for (const p of scatterOnIsland(rng, isl, 26, 1, 9, 0.2)) {
      rocks.push({ x: p.x, z: p.z, y: Math.max(0, p.h - 1), s: 2 + rng() * 5, rot: rng() * 6.28 });
    }
    if (isl.village) {
      let placed = 0, guard = 900;
      while (placed < 30 && guard-- > 0) {
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 300;
        const x = isl.village.x + Math.cos(a) * r;
        const z = isl.village.z + Math.sin(a) * r;
        const h = heightAt(x, z);
        if (h < 2.5 || h > 42 || slopeAt(x, z) > 0.16) continue;
        if (houses.some((o) => dist2d(o.x, o.z, x, z) < 34)) continue;
        houses.push({
          x, z, y: h, w: 13 + rng() * 9, d: 11 + rng() * 7,
          wallH: 6 + rng() * 4, rot: rng() * Math.PI,
          wall: HOUSE_WALLS[(rng() * HOUSE_WALLS.length) | 0],
          roof: HOUSE_ROOFS[(rng() * HOUSE_ROOFS.length) | 0],
          church: false,
        });
        placed++;
      }
      // One small chapel with a tower anchors each village visually.
      const cx = isl.village.x + 26, cz = isl.village.z + 18;
      houses.push({
        x: cx, z: cz, y: Math.max(3, heightAt(cx, cz)), w: 17, d: 26,
        wallH: 11, rot: 0.4, wall: '#fffaf0', roof: '#3f6d8e', church: true,
      });
    }
  }

  // Fishing boats moored off the villages plus a few under sail.
  const moorings = [
    [-700, 180], [820, 380], [-1260, 1400], [0, 1760], [1580, 1600],
    [-60, 2960], [1060, 3180], [210, -420], [-420, -260], [620, 1520],
    [-1050, 1180], [420, 760], [-1900, 900], [2300, 1300],
  ];
  for (const [x, z] of moorings) {
    boats.push({
      x: x + (rng() - 0.5) * 120, z: z + (rng() - 0.5) * 120,
      rot: rng() * Math.PI * 2, s: 0.8 + rng() * 0.7,
      hull: ['#c4452b', '#2e6f8e', '#e8e0cc', '#3c7a4e'][(rng() * 4) | 0],
      sail: rng() < 0.55, phase: rng() * 6.28,
    });
  }

  for (let i = 0; i < 90; i++) {
    clouds.push({
      x: (rng() - 0.5) * 9800, z: (rng() - 0.5) * 9800 + 1200,
      y: 330 + rng() * 260, s: 90 + rng() * 220, puffs: 4 + ((rng() * 4) | 0),
      seed: rng() * 100,
    });
  }

  // Buoys: two lines marking the home water runway, plus gate markers.
  const buoys = [];
  for (let z = WORLD.runway.zStart; z <= WORLD.runway.zEnd; z += 105) {
    buoys.push({ x: WORLD.runway.x - WORLD.runway.halfWidth, z, side: -1 });
    buoys.push({ x: WORLD.runway.x + WORLD.runway.halfWidth, z, side: 1 });
  }

  const farlight = ISLANDS.find((i) => i.lighthouse);
  const lighthouse = {
    x: farlight.lighthouse.x, z: farlight.lighthouse.z,
    y: Math.max(4, heightAt(farlight.lighthouse.x, farlight.lighthouse.z)),
    height: 46,
  };
  // A second, smaller harbour light watches the home dock.
  const harbourLight = { x: 235, z: -430, y: Math.max(2, heightAt(235, -430)), height: 26 };

  return { trees, houses, boats, clouds, rocks, buoys, lighthouse, harbourLight };
}

// Dock planks and posts near a point, drawn as simple boxes by render.
export function dockAt(x, z, rot) {
  return { x, z, rot, length: 64, width: 9 };
}

export const DOCKS = [
  dockAt(150, -330, 0.5), dockAt(-760, 210, 0.2), dockAt(880, 420, -0.3),
  dockAt(-1330, 1460, 0.4), dockAt(60, 1830, 0), dockAt(1640, 1660, -0.2),
  dockAt(-120, 3020, 0.3), dockAt(1120, 3240, -0.4),
];

// Every delivery stop in chart order; missions pick routes from these.
export function deliveryStops() {
  return ISLANDS.filter((i) => i.gate && i.barge).map((i) => ({
    island: i.name,
    gate: { ...i.gate },
    barge: { ...i.barge },
    village: { ...i.village },
  }));
}
