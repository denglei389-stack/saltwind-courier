// Saltwind Courier — renderer. A hand-rolled 3D projection onto
// Canvas 2D: gradient sky and sun, sparkling sea, a shaded heightfield
// mesh for the islands (painter-sorted, hazed with distance), then
// trees, villages, lighthouse, boats, buoys, the glowing mail gate
// and the cargo barge. No libraries, no images, no network.

import {
  clamp, lerp, wrapAngle, heightAt, hash2, WORLD, ISLANDS, DOCKS,
} from './world.js';
import { drawChasePlane, drawCockpit, drawCargoSack, drawPlaneShadow } from './aircraft.js';
import { objectivePoint, currentDelivery } from './missions.js';

const SUN_DIR = { x: -0.45, y: 0.78, z: 0.44 }; // late-morning sun
const HAZE = [196, 228, 238];

// --- camera ------------------------------------------------------------------

export function makeCamera(x, y, z, heading, pitch, roll, w, h) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Basis vectors in world space: forward, right, up (before roll).
  const fwd = { x: sh * cp, y: sp, z: ch * cp };
  const right = { x: ch, y: 0, z: -sh };
  const up = { x: -sh * sp, y: cp, z: -ch * sp };
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const focal = h * 0.92;
  return {
    x, y, z, heading, pitch, roll, w, h, focal,
    cx: w / 2, cy: h / 2,
    project(px, py, pz) {
      const dx = px - x, dy = py - y, dz = pz - z;
      const depth = dx * fwd.x + dy * fwd.y + dz * fwd.z;
      if (depth < 2.5) return null;
      let r = dx * right.x + dy * right.y + dz * right.z;
      let u = dx * up.x + dy * up.y + dz * up.z;
      const rr = r * cr - u * sr;
      const uu = r * sr + u * cr;
      r = rr; u = uu;
      return {
        x: w / 2 + focal * r / depth,
        y: h / 2 - focal * u / depth,
        depth, scale: focal / depth,
      };
    },
    // Screen position of the horizon line, for sky/sea split.
    horizonY() { return h / 2 + focal * Math.tan(pitch); },
  };
}

export function cameraFor(state, w, h) {
  const p = state.plane;
  const lookYaw = state.lookYaw || 0, lookPitch = state.lookPitch || 0;
  if (state.screen === 'title') {
    const t = state.titleTime || 0;
    const a = 0.7 + t * 0.045;
    const cx = Math.sin(a) * 520, cz = -560 + Math.cos(a) * 420;
    return makeCamera(cx, 150 + Math.sin(t * 0.2) * 22, cz,
      Math.atan2(120 - cx, 60 - cz), -0.1, 0, w, h);
  }
  if (state.cameraMode === 'cockpit') {
    return makeCamera(
      p.x + Math.sin(p.heading) * 3, p.y + 3.4, p.z + Math.cos(p.heading) * 3,
      p.heading + lookYaw, p.pitch * 0.82 - 0.035 + lookPitch, -p.bank * 0.88, w, h);
  }
  // Chase: behind and above, easing with bank so turns feel weighty.
  const back = 40, up = 13.5;
  const camHeading = p.heading + lookYaw;
  return makeCamera(
    p.x - Math.sin(camHeading) * back * Math.cos(p.pitch * 0.6),
    Math.max(4.5, p.y + up - p.pitch * 16),
    p.z - Math.cos(camHeading) * back * Math.cos(p.pitch * 0.6),
    camHeading, p.pitch * 0.55 - 0.1 + lookPitch, -p.bank * 0.42, w, h);
}

// --- colour helpers ------------------------------------------------------------

function mixRgb(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function css(rgb, alpha = 1) {
  return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`;
}
function hazeMix(rgb, depth) {
  const t = clamp(1 - Math.exp(-depth / 2900), 0, 0.82);
  return mixRgb(rgb, HAZE, t);
}

const C_SAND = [236, 214, 156], C_GRASS = [94, 158, 74], C_GRASS2 = [64, 128, 62];
const C_DRY = [168, 164, 96], C_ROCK = [128, 120, 110], C_PEAK = [196, 192, 180];
const C_SHALLOW = [110, 196, 188];

function terrainColor(h, slope, shade, x, z) {
  let c;
  if (h < 0.4) c = mixRgb(C_SHALLOW, C_SAND, clamp((h + 3) / 3.4, 0, 1));
  else if (h < 3.2) c = C_SAND;
  else if (h < 46) {
    const patch = hash2(Math.floor(x / 130), Math.floor(z / 130), 31);
    c = mixRgb(C_GRASS, patch > 0.6 ? C_DRY : C_GRASS2, clamp((h - 3) / 40, 0, 1) * 0.8);
  } else if (h < 105) c = mixRgb(C_GRASS2, C_ROCK, clamp((h - 46) / 55, 0, 1));
  else c = mixRgb(C_ROCK, C_PEAK, clamp((h - 105) / 60, 0, 1));
  if (slope > 0.16) c = mixRgb(c, C_ROCK, clamp((slope - 0.16) * 2.6, 0, 0.85));
  const lit = 0.62 + shade * 0.55;
  return [c[0] * lit, c[1] * lit, c[2] * lit];
}

// --- sky, sun, sea -------------------------------------------------------------

function drawSky(ctx, cam, time) {
  const horizon = clamp(cam.horizonY(), -h2(cam), cam.h * 1.6);
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(80, horizon));
  sky.addColorStop(0, '#2f7fc4');
  sky.addColorStop(0.45, '#63b3e0');
  sky.addColorStop(0.8, '#b7e2f2');
  sky.addColorStop(1, '#e6f4ec');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, cam.w, cam.h);

  // Sun with a warm halo, placed by projecting a far point along SUN_DIR.
  const sun = cam.project(cam.x + SUN_DIR.x * 6000, cam.y + SUN_DIR.y * 6000,
    cam.z + SUN_DIR.z * 6000);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, cam.h * 0.42);
    glow.addColorStop(0, 'rgba(255,246,200,0.95)');
    glow.addColorStop(0.12, 'rgba(255,232,160,0.55)');
    glow.addColorStop(1, 'rgba(255,232,160,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sun.x - cam.h * 0.42, sun.y - cam.h * 0.42, cam.h * 0.84, cam.h * 0.84);
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, cam.h * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = '#fff8dc';
    ctx.fill();
  }
  return horizon;
}
function h2(cam) { return cam.h; }

function drawSea(ctx, cam, time) {
  const horizon = cam.horizonY();
  ctx.save();
  ctx.translate(cam.cx, cam.cy);
  ctx.rotate(cam.roll);
  ctx.translate(-cam.cx, -cam.cy);
  const sea = ctx.createLinearGradient(0, horizon - 6, 0, cam.h * 1.25);
  sea.addColorStop(0, '#7fc9cf');
  sea.addColorStop(0.14, '#3fa8bc');
  sea.addColorStop(0.5, '#1d7f9e');
  sea.addColorStop(1, '#14617f');
  ctx.fillStyle = sea;
  ctx.fillRect(-cam.w * 0.4, horizon - 4, cam.w * 1.8, cam.h * 1.5);
  ctx.restore();

  // Moving sparkle: short wave glints on a world grid near the camera.
  const step = 95, extent = 1900;
  const gx0 = Math.floor((cam.x - extent) / step), gx1 = Math.ceil((cam.x + extent) / step);
  const gz0 = Math.floor((cam.z - extent) / step), gz1 = Math.ceil((cam.z + extent) / step);
  ctx.lineCap = 'round';
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const jitter = hash2(gx, gz, 53);
      if (jitter < 0.42) continue;
      const x = gx * step + jitter * 60, z = gz * step + hash2(gz, gx, 59) * 60;
      if (heightAt(x, z) > -1.5) continue;
      const p = cam.project(x, 0.25, z);
      if (!p || p.x < -40 || p.x > cam.w + 40 || p.y < horizon - 8 || p.y > cam.h + 20) continue;
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.6 + jitter * 17));
      const len = clamp(p.scale * 13, 2, 42);
      ctx.strokeStyle = `rgba(235,252,255,${0.34 * twinkle * clamp(900 / p.depth, 0.15, 1)})`;
      ctx.lineWidth = clamp(p.scale * 1.1, 1, 3.2);
      ctx.beginPath();
      ctx.moveTo(p.x - len / 2, p.y);
      ctx.quadraticCurveTo(p.x, p.y - len * 0.12, p.x + len / 2, p.y);
      ctx.stroke();
    }
  }
}

// --- terrain mesh --------------------------------------------------------------
// Static heights are cached; the mesh is two grids (fine near, coarse
// far) gathered into quads and painter-sorted far to near.

const heightCache = new Map();
function cachedHeight(x, z) {
  const key = `${Math.round(x)},${Math.round(z)}`;
  let h = heightCache.get(key);
  if (h === undefined) {
    if (heightCache.size > 90000) heightCache.clear();
    h = heightAt(x, z);
    heightCache.set(key, h);
  }
  return h;
}

function gatherGrid(cam, extent, step, skipExtent, quads) {
  const x0 = Math.floor((cam.x - extent) / step) * step;
  const z0 = Math.floor((cam.z - extent) / step) * step;
  const n = Math.ceil((extent * 2) / step);
  const heights = [];
  for (let i = 0; i <= n; i++) {
    heights.push([]);
    for (let j = 0; j <= n; j++) {
      heights[i].push(cachedHeight(x0 + i * step, z0 + j * step));
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = x0 + i * step, z = z0 + j * step;
      const mx = x + step / 2, mz = z + step / 2;
      if (skipExtent && Math.abs(mx - cam.x) < skipExtent && Math.abs(mz - cam.z) < skipExtent) continue;
      const h00 = heights[i][j], h10 = heights[i + 1][j];
      const h01 = heights[i][j + 1], h11 = heights[i + 1][j + 1];
      const hMax = Math.max(h00, h10, h01, h11);
      if (hMax < -1.4) continue; // open sea, the sea pass covers it
      const depth = Math.hypot(mx - cam.x, mz - cam.z);
      if (depth > extent * 1.45) continue;
      quads.push({ x, z, step, h00, h10, h01, h11, depth, mx, mz });
    }
  }
}

function drawTerrain(ctx, cam, time) {
  const quads = [];
  gatherGrid(cam, 1050, 52, 0, quads);
  gatherGrid(cam, 3700, 168, 1000, quads);
  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    const s = q.step;
    const corners = [
      [q.x, q.h00, q.z], [q.x + s, q.h10, q.z],
      [q.x + s, q.h11, q.z + s], [q.x, q.h01, q.z + s],
    ];
    const pts = corners.map(([x, y, z]) => cam.project(x, Math.max(y, -3.2), z));
    if (pts.some((p) => !p)) continue;
    if (pts.every((p) => p.x < -60) || pts.every((p) => p.x > cam.w + 60)
      || pts.every((p) => p.y < -60) || pts.every((p) => p.y > cam.h + 60)) continue;
    const hAvg = (q.h00 + q.h10 + q.h01 + q.h11) / 4;
    // Shade from the quad's own gradient against the sun.
    const dhx = ((q.h10 + q.h11) - (q.h00 + q.h01)) / (2 * s);
    const dhz = ((q.h01 + q.h11) - (q.h00 + q.h10)) / (2 * s);
    const inv = 1 / Math.hypot(dhx, 1, dhz);
    const shade = clamp((-dhx * SUN_DIR.x + SUN_DIR.y - dhz * SUN_DIR.z) * inv, 0, 1.15);
    const slope = 1 - inv;
    let color = terrainColor(hAvg, slope, shade, q.mx, q.mz);
    // Animated foam where the mesh meets the waterline.
    if (hAvg > -2.2 && hAvg < 1.1) {
      const foam = 0.5 + 0.5 * Math.sin(time * 1.8 + q.mx * 0.02 + q.mz * 0.017);
      color = mixRgb(color, [248, 255, 252], 0.35 + foam * 0.4);
    }
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.fillStyle = css(hazeMix(color, q.depth));
    ctx.fill();
    // Hairline stroke in the same colour hides seams between quads.
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

// --- scenery objects -----------------------------------------------------------

function drawClouds(ctx, cam, scenery, time) {
  const list = scenery.clouds
    .map((c) => ({ c, p: cam.project(c.x + Math.sin(time * 0.01 + c.seed) * 30, c.y, c.z) }))
    .filter((o) => o.p && o.p.depth > 650 && o.p.depth < 9000)
    .sort((a, b) => b.p.depth - a.p.depth);
  for (const { c, p } of list) {
    const wdt = c.s * p.scale * 1.45;
    if (wdt < 14 || p.x < -wdt || p.x > cam.w + wdt) continue;
    ctx.save();
    ctx.globalAlpha = clamp(1.05 - p.depth / 6500, 0.2, 0.78);
    for (let i = 0; i < c.puffs; i++) {
      const fx = (i / (c.puffs - 1) - 0.5) * wdt * 0.82;
      const fy = Math.sin(c.seed + i * 2.4) * wdt * 0.07;
      const r = wdt * (0.2 + 0.13 * Math.sin(c.seed * 3 + i * 1.7) ** 2);
      const grad = ctx.createRadialGradient(p.x + fx, p.y + fy - r * 0.3, r * 0.15,
        p.x + fx, p.y + fy, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.98)');
      grad.addColorStop(0.75, 'rgba(244,250,252,0.85)');
      grad.addColorStop(1, 'rgba(230,242,248,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.x + fx, p.y + fy, r * 1.35, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawTree(ctx, cam, tree) {
  const base = cam.project(tree.x, tree.y, tree.z);
  if (!base) return;
  const hgt = (tree.pine ? 21 : 15) * tree.s * base.scale;
  if (hgt < 2.5) return;
  const wdt = hgt * (tree.pine ? 0.42 : 0.62);
  ctx.strokeStyle = '#6b4a2e';
  ctx.lineWidth = Math.max(1, hgt * 0.07);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - hgt * 0.32); ctx.stroke();
  const green = tree.hue > 0.5 ? '#2f7a3e' : '#3d8a46';
  const dark = tree.hue > 0.5 ? '#256332' : '#2f6e38';
  if (tree.pine) {
    for (let i = 0; i < 3; i++) {
      const y0 = base.y - hgt * (0.24 + i * 0.24);
      const ww = wdt * (1 - i * 0.26);
      ctx.beginPath();
      ctx.moveTo(base.x - ww / 2, y0);
      ctx.lineTo(base.x + ww / 2, y0);
      ctx.lineTo(base.x, y0 - hgt * 0.42);
      ctx.closePath();
      ctx.fillStyle = i === 2 ? green : dark;
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    ctx.ellipse(base.x, base.y - hgt * 0.62, wdt / 2, hgt * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = green; ctx.fill();
    ctx.beginPath();
    ctx.ellipse(base.x - wdt * 0.16, base.y - hgt * 0.74, wdt * 0.3, hgt * 0.26, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#55a653'; ctx.fill();
  }
}

function boxCorners(x, y, z, w, d, hgt, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const local = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const ground = local.map(([lx, lz]) => [x + lx * c - lz * s, y, z + lx * s + lz * c]);
  const top = ground.map(([gx, , gz]) => [gx, y + hgt, gz]);
  return { ground, top };
}

function face(ctx, cam, pts3, fill) {
  const pts = pts3.map(([x, y, z]) => cam.project(x, y, z));
  if (pts.some((p) => !p)) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawHouse(ctx, cam, house) {
  const { ground, top } = boxCorners(house.x, house.y - 1, house.z,
    house.w, house.d, house.wallH, house.rot);
  const faces = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const cx = (ground[i][0] + ground[j][0]) / 2, cz = (ground[i][2] + ground[j][2]) / 2;
    faces.push({ pts: [ground[i], ground[j], top[j], top[i]], depth: Math.hypot(cx - cam.x, cz - cam.z), side: i });
  }
  faces.sort((a, b) => b.depth - a.depth);
  for (const f of faces) face(ctx, cam, f.pts, f.side % 2 ? shadeHex(house.wall, 0.86) : house.wall);
  // Pitched roof: ridge along the long axis.
  const roofH = house.w * 0.34;
  const c = Math.cos(house.rot), s = Math.sin(house.rot);
  const ridge = (lx) => [house.x + lx * c, house.y - 1 + house.wallH + roofH, house.z + lx * s];
  const r0 = ridge(-house.w / 2 - 1), r1 = ridge(house.w / 2 + 1);
  face(ctx, cam, [top[3], top[2], r1, r0], shadeHex(house.roof, 0.82));
  face(ctx, cam, [top[1], top[0], r0, r1], house.roof);
  face(ctx, cam, [top[0], top[3], r0], shadeHex(house.wall, 0.94));
  face(ctx, cam, [top[2], top[1], r1], shadeHex(house.wall, 0.9));
  if (house.church) {
    const tx = house.x + Math.cos(house.rot) * house.w * 0.42;
    const tz = house.z + Math.sin(house.rot) * house.w * 0.42;
    const tower = boxCorners(tx, house.y - 1, tz, 6.5, 6.5, house.wallH + 13, house.rot);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(ctx, cam, [tower.ground[i], tower.ground[j], tower.top[j], tower.top[i]],
        i % 2 ? '#e9e2d2' : '#fffaf0');
    }
    const apex = [tx, house.y + house.wallH + 21, tz];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(ctx, cam, [tower.top[i], tower.top[j], apex], i % 2 ? '#33566e' : '#3f6d8e');
    }
  }
}

function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) * f, 0, 255) | 0;
  const g = clamp(((n >> 8) & 255) * f, 0, 255) | 0;
  const b = clamp((n & 255) * f, 0, 255) | 0;
  return `rgb(${r},${g},${b})`;
}

function drawLighthouse(ctx, cam, light, time, beam) {
  const base = cam.project(light.x, light.y, light.z);
  const top = cam.project(light.x, light.y + light.height, light.z);
  if (!base || !top) return;
  const wBase = Math.max(2, 7.5 * base.scale), wTop = Math.max(1.4, 5 * top.scale);
  const bands = 6;
  for (let i = 0; i < bands; i++) {
    const t0 = i / bands, t1 = (i + 1) / bands;
    const y0 = lerp(base.y, top.y, t0), y1 = lerp(base.y, top.y, t1);
    const wa = lerp(wBase, wTop, t0), wb = lerp(wBase, wTop, t1);
    ctx.beginPath();
    ctx.moveTo(base.x - wa / 2, y0); ctx.lineTo(base.x + wa / 2, y0);
    ctx.lineTo(top.x + wb / 2, y1); ctx.lineTo(top.x - wb / 2, y1);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#c33d27' : '#fff6e6';
    ctx.fill();
  }
  // Lamp room, gallery and roof.
  const lampR = Math.max(2.5, 4.6 * top.scale);
  ctx.fillStyle = '#26313a';
  ctx.fillRect(top.x - lampR * 1.25, top.y - lampR * 0.4, lampR * 2.5, lampR * 0.5);
  const lampGlow = ctx.createRadialGradient(top.x, top.y - lampR, 1, top.x, top.y - lampR, lampR * 4.5);
  lampGlow.addColorStop(0, 'rgba(255,240,180,0.95)');
  lampGlow.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = lampGlow;
  ctx.beginPath(); ctx.arc(top.x, top.y - lampR, lampR * 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(top.x - lampR * 0.8, top.y - lampR * 1.7, lampR * 1.6, lampR * 1.3);
  ctx.beginPath();
  ctx.moveTo(top.x - lampR * 1.2, top.y - lampR * 1.7);
  ctx.lineTo(top.x + lampR * 1.2, top.y - lampR * 1.7);
  ctx.lineTo(top.x, top.y - lampR * 2.7);
  ctx.closePath();
  ctx.fillStyle = '#26313a'; ctx.fill();
  if (beam) {
    // Slow rotating beam, drawn as a translucent wedge in world space.
    const a = time * 0.35;
    const tip = cam.project(light.x + Math.sin(a) * 620, light.y + light.height - 26,
      light.z + Math.cos(a) * 620);
    if (tip) {
      ctx.beginPath();
      ctx.moveTo(top.x, top.y - lampR);
      ctx.lineTo(tip.x, tip.y - 26 * tip.scale);
      ctx.lineTo(tip.x, tip.y + 26 * tip.scale);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,238,170,0.13)';
      ctx.fill();
    }
  }
}

function drawBoat(ctx, cam, boat, time) {
  const bob = Math.sin(time * 1.3 + boat.phase) * 0.35;
  const c = Math.cos(boat.rot), s = Math.sin(boat.rot);
  const at = (lx, ly, lz) => [boat.x + (lx * c - lz * s) * boat.s, ly + bob,
    boat.z + (lx * s + lz * c) * boat.s];
  const hull = [at(-3.4, 0.4, -9), at(3.4, 0.4, -9), at(2.6, 2.6, 6), at(0, 3.2, 11), at(-2.6, 2.6, 6)];
  face(ctx, cam, hull, boat.hull);
  face(ctx, cam, [at(-3.4, 0.4, -9), at(3.4, 0.4, -9), at(3, 2.8, -9), at(-3, 2.8, -9)],
    shadeHex(boat.hull.startsWith('#') ? boat.hull : '#888888', 0.8));
  const mastTop = cam.project(...at(0, 17, 1));
  const mastBase = cam.project(...at(0, 2.6, 1));
  if (mastTop && mastBase) {
    ctx.strokeStyle = '#5d4630';
    ctx.lineWidth = Math.max(1, 0.5 * mastBase.scale);
    ctx.beginPath(); ctx.moveTo(mastBase.x, mastBase.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
    if (boat.sail) {
      const clew = cam.project(...at(0.4, 3.4, -8));
      const head = cam.project(...at(0.4, 16, 0.4));
      if (clew && head) {
        ctx.beginPath();
        ctx.moveTo(mastBase.x, mastBase.y - 2);
        ctx.quadraticCurveTo((head.x + clew.x) / 2 + 8 * mastBase.scale,
          (head.y + clew.y) / 2, clew.x, clew.y);
        ctx.lineTo(head.x, head.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,250,238,0.96)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,100,70,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
  }
  // Wake / mooring ripple.
  const p = cam.project(boat.x, 0.2, boat.z);
  if (p) {
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 13 * boat.s * p.scale, 3.4 * boat.s * p.scale, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(240,252,255,0.4)';
    ctx.lineWidth = Math.max(1, p.scale);
    ctx.stroke();
  }
}

function drawBuoy(ctx, cam, buoy, time) {
  const bob = Math.sin(time * 2 + buoy.x * 0.05 + buoy.z * 0.03) * 0.3;
  const base = cam.project(buoy.x, bob, buoy.z);
  if (!base) return;
  const s = base.scale;
  if (s < 0.012) return;
  const color = buoy.side < 0 ? '#d64533' : '#2e9e5b';
  ctx.beginPath();
  ctx.moveTo(base.x - 2.6 * s, base.y);
  ctx.lineTo(base.x + 2.6 * s, base.y);
  ctx.lineTo(base.x + 1.1 * s, base.y - 5.2 * s);
  ctx.lineTo(base.x - 1.1 * s, base.y - 5.2 * s);
  ctx.closePath();
  ctx.fillStyle = color; ctx.fill();
  ctx.fillStyle = '#fff6e6';
  ctx.fillRect(base.x - 1.9 * s, base.y - 2.6 * s, 3.8 * s, 1.1 * s);
  const blink = Math.sin(time * 3.2 + buoy.z * 0.04) > 0.55;
  ctx.beginPath();
  ctx.arc(base.x, base.y - 6.4 * s, Math.max(1.2, 1.15 * s), 0, Math.PI * 2);
  ctx.fillStyle = blink ? '#fff3b0' : shadeHex(color, 0.75);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(base.x, base.y + 0.6 * s, 4.6 * s, 1.3 * s, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(240,252,255,0.5)';
  ctx.lineWidth = Math.max(1, 0.5 * s);
  ctx.stroke();
}

function drawDock(ctx, cam, dock) {
  const c = Math.cos(dock.rot), s = Math.sin(dock.rot);
  const at = (lx, ly, lz) => [dock.x + lx * c - lz * s, ly, dock.z + lx * s + lz * c];
  const hw = dock.width / 2, hl = dock.length / 2;
  face(ctx, cam, [at(-hw, 1.6, -hl), at(hw, 1.6, -hl), at(hw, 1.6, hl), at(-hw, 1.6, hl)], '#9a7448');
  face(ctx, cam, [at(-hw, 1.6, hl), at(hw, 1.6, hl), at(hw, 0.2, hl), at(-hw, 0.2, hl)], '#77572f');
  for (let i = -2; i <= 2; i++) {
    const p = cam.project(...at(hw - 0.6, 3.4, i * hl / 2.4));
    const q = cam.project(...at(hw - 0.6, 0, i * hl / 2.4));
    if (p && q) {
      ctx.strokeStyle = '#5d4630';
      ctx.lineWidth = Math.max(1, 0.55 * p.scale);
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
  }
  // Crates and mail sacks waiting on the planks.
  const crate = cam.project(...at(-1.5, 3.6, hl * 0.55));
  if (crate && crate.scale > 0.05) {
    ctx.fillStyle = '#b28a45';
    const cs = 3.6 * crate.scale;
    ctx.fillRect(crate.x - cs / 2, crate.y - cs / 2, cs, cs);
    ctx.fillStyle = '#c9a35f';
    ctx.beginPath(); ctx.ellipse(crate.x + cs * 0.8, crate.y, cs * 0.42, cs * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function drawRock(ctx, cam, rock) {
  const p = cam.project(rock.x, rock.y, rock.z);
  if (!p) return;
  const s = rock.s * p.scale;
  if (s < 1.5) return;
  ctx.beginPath();
  ctx.moveTo(p.x - s, p.y);
  ctx.lineTo(p.x - s * 0.4, p.y - s * 0.85);
  ctx.lineTo(p.x + s * 0.35, p.y - s * 1.05);
  ctx.lineTo(p.x + s, p.y);
  ctx.closePath();
  ctx.fillStyle = '#7d766c';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(p.x - s * 0.4, p.y - s * 0.85);
  ctx.lineTo(p.x + s * 0.35, p.y - s * 1.05);
  ctx.lineTo(p.x + s * 0.2, p.y - s * 0.3);
  ctx.lineTo(p.x - s * 0.25, p.y - s * 0.35);
  ctx.closePath();
  ctx.fillStyle = '#99917f';
  ctx.fill();
}

// Gulls wheeling over the villages — two arcs and a body dot.
function drawGulls(ctx, cam, time) {
  for (const isl of ISLANDS) {
    if (!isl.village) continue;
    for (let i = 0; i < 4; i++) {
      const a = time * (0.16 + i * 0.03) + i * 1.9 + isl.x * 0.001;
      const r = 120 + i * 46;
      const x = isl.village.x + Math.sin(a) * r;
      const z = isl.village.z + Math.cos(a) * r;
      const y = 78 + i * 13 + Math.sin(time * 0.7 + i) * 5;
      const p = cam.project(x, y, z);
      if (!p || p.depth > 2400) continue;
      const s = clamp(3.4 * p.scale, 1.5, 15);
      const flap = Math.sin(time * 7 + i * 2.2) * s * 0.55;
      ctx.strokeStyle = 'rgba(250,252,252,0.92)';
      ctx.lineWidth = Math.max(1, s * 0.22);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y + flap);
      ctx.quadraticCurveTo(p.x - s * 0.3, p.y - s * 0.3, p.x, p.y);
      ctx.quadraticCurveTo(p.x + s * 0.3, p.y - s * 0.3, p.x + s, p.y + flap);
      ctx.stroke();
    }
  }
}

// --- objective markers ---------------------------------------------------------

function drawGateRing(ctx, cam, gate, radius, time, active) {
  const pts = [];
  const seg = 44;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pts.push(cam.project(gate.x + Math.cos(a) * radius, gate.y + Math.sin(a) * radius, gate.z));
  }
  if (pts.some((p) => !p)) return;
  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);
  // Translucent membrane so the ring reads as a target, not a wire.
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (const p of pts) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  ctx.fillStyle = active ? `rgba(255,205,80,${0.1 * pulse})` : 'rgba(160,220,235,0.07)';
  ctx.fill();
  const depthScale = pts[0].scale;
  for (const [width, style] of [
    [Math.max(2, radius * 0.16 * depthScale), active ? `rgba(255,170,40,${0.32 * pulse})` : 'rgba(120,200,220,0.25)'],
    [Math.max(1.6, radius * 0.07 * depthScale), active ? '#ffd76a' : '#bfe6f2'],
  ]) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  // Chevron markers at the ring's cardinal points.
  ctx.fillStyle = active ? '#fff3c8' : '#dff3fa';
  for (let i = 0; i < 4; i++) {
    const p = pts[Math.floor(i * seg / 4)];
    const s = clamp(radius * 0.14 * depthScale, 3, 22);
    ctx.beginPath();
    ctx.arc(p.x, p.y, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBargeTarget(ctx, cam, barge, time, active) {
  // Beacon pillar of light so the raft is findable from altitude.
  const base = cam.project(barge.x, 0, barge.z);
  const top = cam.project(barge.x, 210, barge.z);
  if (base && top && active) {
    const wdt = Math.max(3, 17 * base.scale);
    const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
    grad.addColorStop(0, 'rgba(255,215,110,0)');
    grad.addColorStop(1, `rgba(255,215,110,${0.34 + 0.12 * Math.sin(time * 3)})`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(base.x - wdt, base.y);
    ctx.lineTo(top.x - wdt * 0.4, top.y);
    ctx.lineTo(top.x + wdt * 0.4, top.y);
    ctx.lineTo(base.x + wdt, base.y);
    ctx.closePath();
    ctx.fill();
  }
  // Raft: plank deck, barrels, flag, painted target rings.
  const deck = [[-17, -11], [17, -11], [17, 11], [-17, 11]]
    .map(([dx, dz]) => [barge.x + dx, 1.1, barge.z + dz]);
  face(ctx, cam, deck, '#8a6238');
  face(ctx, cam, [[barge.x - 17, 1.1, barge.z + 11], [barge.x + 17, 1.1, barge.z + 11],
    [barge.x + 17, -0.4, barge.z + 11], [barge.x - 17, -0.4, barge.z + 11]], '#6b4a28');
  for (const [r, color] of [[15, '#fff6e6'], [10.5, '#c33d27'], [6, '#fff6e6'], [2.6, '#c33d27']]) {
    const ring = [];
    for (let i = 0; i <= 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      ring.push(cam.project(barge.x + Math.cos(a) * r, 1.45, barge.z + Math.sin(a) * r * 0.72));
    }
    if (ring.some((p) => !p)) continue;
    ctx.beginPath();
    ctx.moveTo(ring[0].x, ring[0].y);
    for (const p of ring) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  for (const [dx, dz] of [[-14, -8], [14, -8], [-14, 8]]) {
    const p = cam.project(barge.x + dx, 1.2, barge.z + dz);
    if (p) {
      ctx.fillStyle = '#7a4a2c';
      const bw = Math.max(1.5, 3.4 * p.scale), bh = Math.max(2, 5 * p.scale);
      ctx.fillRect(p.x - bw / 2, p.y - bh, bw, bh);
      ctx.fillStyle = '#c9a35f';
      ctx.fillRect(p.x - bw / 2, p.y - bh, bw, bh * 0.22);
    }
  }
  // Flag on a pole, snapping in the wind.
  const poleBase = cam.project(barge.x + 15, 1.2, barge.z + 9);
  const poleTop = cam.project(barge.x + 15, 15, barge.z + 9);
  if (poleBase && poleTop) {
    ctx.strokeStyle = '#5d4630';
    ctx.lineWidth = Math.max(1, 0.5 * poleBase.scale);
    ctx.beginPath(); ctx.moveTo(poleBase.x, poleBase.y); ctx.lineTo(poleTop.x, poleTop.y); ctx.stroke();
    const fl = Math.max(4, 9 * poleTop.scale);
    const wave = Math.sin(time * 6) * fl * 0.16;
    ctx.beginPath();
    ctx.moveTo(poleTop.x, poleTop.y);
    ctx.quadraticCurveTo(poleTop.x + fl * 0.55, poleTop.y + wave, poleTop.x + fl, poleTop.y + fl * 0.18 + wave);
    ctx.lineTo(poleTop.x, poleTop.y + fl * 0.42);
    ctx.closePath();
    ctx.fillStyle = '#ffd76a';
    ctx.fill();
  }
}

// Dashed guide line from the plane toward the current objective.
function drawGuideLine(ctx, cam, plane, target, time) {
  const steps = 26;
  ctx.save();
  ctx.fillStyle = 'rgba(255,225,140,0.85)';
  for (let i = 2; i < steps; i++) {
    const t = i / steps;
    const x = lerp(plane.x, target.x, t);
    const z = lerp(plane.z, target.z, t);
    const y = lerp(plane.y, target.y || plane.y, t) + Math.sin(t * Math.PI) * 6;
    const p = cam.project(x, y, z);
    if (!p) continue;
    const s = clamp(1.7 * p.scale, 1.2, 6) * (0.7 + 0.3 * Math.sin(time * 5 - i));
    ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// Predicted splash reticle for the drop.
function drawDropReticle(ctx, cam, predict, barge, time) {
  const p = cam.project(predict.x, 1.6, predict.z);
  if (!p) return;
  const dist = Math.hypot(predict.x - barge.x, predict.z - barge.z);
  const good = dist < 40;
  const r = clamp(15 * p.scale, 8, 64) * (1 + 0.08 * Math.sin(time * 6));
  ctx.strokeStyle = good ? '#7dff8a' : '#ffd76a';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(p.x - r * 1.5, p.y); ctx.lineTo(p.x - r * 0.5, p.y);
  ctx.moveTo(p.x + r * 0.5, p.y); ctx.lineTo(p.x + r * 1.5, p.y);
  ctx.moveTo(p.x, p.y - r * 1.5); ctx.lineTo(p.x, p.y - r * 0.5);
  ctx.moveTo(p.x, p.y + r * 0.5); ctx.lineTo(p.x, p.y + r * 1.5);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = ctx.strokeStyle; ctx.fill();
}

// --- particles -----------------------------------------------------------------

function drawParticles(ctx, cam, particles) {
  for (const pt of particles) {
    const p = cam.project(pt.x, pt.y, pt.z);
    if (!p) continue;
    const s = clamp(pt.size * p.scale, 0.8, 15);
    ctx.globalAlpha = clamp(pt.life, 0, 1) * 0.85;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// --- main scene ----------------------------------------------------------------

export function renderScene(ctx, state, w, h) {
  const cam = cameraFor(state, w, h);
  const { plane, mission, scenery, time } = state;
  drawSky(ctx, cam, time);
  drawClouds(ctx, cam, scenery, time);
  drawSea(ctx, cam, time);
  drawTerrain(ctx, cam, time);

  // Objective markers under the scenery pass so houses can occlude
  // a far ring naturally, but the active beacon stays readable.
  const delivery = mission ? currentDelivery(mission) : null;
  if (mission && state.screen !== 'title') {
    if (delivery && mission.phase === 'gate') {
      drawGateRing(ctx, cam, delivery.gate, mission.route.gateRadius * 0.62, time, true);
      drawBargeTarget(ctx, cam, delivery.barge, time, false);
    } else if (delivery && mission.phase === 'drop') {
      drawBargeTarget(ctx, cam, delivery.barge, time, true);
    } else if (mission.phase === 'landing') {
      // Threshold gate over the water runway.
      drawGateRing(ctx, cam, { x: WORLD.runway.x, y: 42, z: WORLD.runway.zStart + 130 }, 40, time, true);
    }
  }

  // Scenery, painter-sorted by distance with per-type culling.
  const items = [];
  const push = (x, z, maxDist, draw) => {
    const d = Math.hypot(x - cam.x, z - cam.z);
    if (d < maxDist) items.push({ d, draw });
  };
  for (const t of scenery.trees) push(t.x, t.z, 2600, () => drawTree(ctx, cam, t));
  for (const hs of scenery.houses) push(hs.x, hs.z, 3400, () => drawHouse(ctx, cam, hs));
  for (const b of scenery.boats) push(b.x, b.z, 3200, () => drawBoat(ctx, cam, b, time));
  for (const r of scenery.rocks) push(r.x, r.z, 2000, () => drawRock(ctx, cam, r));
  for (const bu of scenery.buoys) push(bu.x, bu.z, 2600, () => drawBuoy(ctx, cam, bu, time));
  for (const dk of DOCKS) push(dk.x, dk.z, 2800, () => drawDock(ctx, cam, dk));
  push(scenery.lighthouse.x, scenery.lighthouse.z, 6500,
    () => drawLighthouse(ctx, cam, scenery.lighthouse, time, true));
  push(scenery.harbourLight.x, scenery.harbourLight.z, 4200,
    () => drawLighthouse(ctx, cam, scenery.harbourLight, time, false));
  items.sort((a, b) => b.d - a.d);
  for (const item of items) item.draw();
  drawGulls(ctx, cam, time);

  if (state.screen === 'title') {
    // The courier plane parked by the home dock for the title backdrop.
    const parked = { ...plane, x: 60, y: 1.6, z: -420, heading: 0.5, bank: 0, pitch: 0, spray: 0 };
    const p = cam.project(parked.x, parked.y + 4, parked.z);
    if (p) drawChasePlane(ctx, parked, p.x, p.y, clamp(46 * p.scale, 60, 420), time);
    return cam;
  }

  // Guide line, drop reticle, cargo, particles.
  if (mission && !mission.finished && state.screen === 'playing') {
    drawGuideLine(ctx, cam, plane, objectivePoint(mission), time);
    if (mission.phase === 'drop' && delivery && state.predict && !plane.onWater
      && !state.cargo.some((c) => !c.landed)) {
      drawDropReticle(ctx, cam, state.predict, delivery.barge, time);
    }
  }
  for (const c of state.cargo) {
    const p = cam.project(c.x, c.y, c.z);
    if (p) drawCargoSack(ctx, p.x, p.y, clamp(7.5 * p.scale, 8, 110), c.spin);
    if (c.landed && c.splash > 0) {
      const sp = cam.project(c.x, 1, c.z);
      if (sp) {
        for (let i = 0; i < 3; i++) {
          const rr = (1 - c.splash + i * 0.24) * 30 * sp.scale;
          ctx.beginPath();
          ctx.ellipse(sp.x, sp.y, Math.max(2, rr), Math.max(1, rr * 0.34), 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(245,253,255,${0.75 * c.splash})`;
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
      }
    }
  }
  drawParticles(ctx, cam, state.particles);

  // Plane shadow on the surface below.
  if (state.cameraMode !== 'cockpit') {
    const groundY = Math.max(0.4, heightAt(plane.x, plane.z));
    const sp = cam.project(plane.x, groundY + 0.4, plane.z);
    if (sp && plane.y - groundY < 260) {
      drawPlaneShadow(ctx, sp.x, sp.y, clamp(12 * sp.scale, 12, 165),
        clamp(0.34 - (plane.y - groundY) / 800, 0.05, 0.34));
    }
  }

  if (state.cameraMode === 'cockpit') {
    drawCockpit(ctx, plane, w, h, time);
  } else {
    // Chase plane anchored low-centre, large in frame for screenshots.
    const size = clamp(w * 0.34, 250, 560);
    drawChasePlane(ctx, plane, w / 2, h * 0.62, size, time);
  }
  return cam;
}

export { wrapAngle };
