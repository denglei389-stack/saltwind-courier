// Saltwind Courier — heads-up display and screens. Everything is
// drawn on the same canvas as the world so screenshots show the full
// instrument picture: altitude, speed and heading are always readable.

import { clamp, headingDeg, compassName, wrapAngle, ISLANDS, WORLD } from './world.js';
import { msToKnots, mToFeet } from './flight.js';
import { objectiveText, objectivePoint, formatTime, finalGrade, ROUTES } from './missions.js';

const PANEL = 'rgba(16,34,44,0.72)';
const PANEL_EDGE = 'rgba(255,214,140,0.55)';
const CREAM = '#fff3da', GOLD = '#ffd76a', INK = '#1d2a33';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function text(ctx, str, x, y, size, color = CREAM, align = 'left', weight = 'bold') {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,24,32,0.55)';
  ctx.fillText(str, x + 1.5, y + 1.5);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// --- compass strip across the top centre -------------------------------------

function drawCompassStrip(ctx, plane, targetBearing, w) {
  const stripW = Math.min(460, w * 0.38), x0 = w / 2 - stripW / 2, y = 16;
  panel(ctx, x0, y, stripW, 44, 10);
  const deg = headingDeg(plane.heading);
  const pxPerDeg = stripW / 120;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0 + 4, y + 3, stripW - 8, 38, 8); ctx.clip();
  for (let d = -75; d <= 75; d += 5) {
    const heading = ((Math.round((deg + d) / 5) * 5) % 360 + 360) % 360;
    const offset = ((heading - deg + 540) % 360) - 180;
    const x = w / 2 + offset * pxPerDeg;
    if (x < x0 + 8 || x > x0 + stripW - 8) continue;
    const cardinal = heading % 90 === 0, major = heading % 30 === 0;
    ctx.strokeStyle = cardinal ? GOLD : 'rgba(255,243,218,0.75)';
    ctx.lineWidth = cardinal ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y + 30);
    ctx.lineTo(x, y + (cardinal ? 16 : major ? 21 : 25));
    ctx.stroke();
    if (major) {
      const label = cardinal ? compassName(heading) : String(heading / 10).padStart(2, '0');
      text(ctx, label, x, y + 11, cardinal ? 17 : 12, cardinal ? GOLD : CREAM, 'center');
    }
  }
  // Objective bearing diamond.
  if (targetBearing != null) {
    const rel = wrapAngle(targetBearing - plane.heading) * 180 / Math.PI;
    if (Math.abs(rel) < 58) {
      const x = w / 2 + rel * pxPerDeg;
      ctx.beginPath();
      ctx.moveTo(x, y + 33); ctx.lineTo(x + 7, y + 40); ctx.lineTo(x, y + 47 - 4);
      ctx.lineTo(x - 7, y + 40);
      ctx.closePath();
      ctx.fillStyle = '#7dff8a';
      ctx.fill();
    }
  }
  ctx.restore();
  // Centre lubber + digital heading.
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, y + 44); ctx.lineTo(w / 2 + 8, y + 44); ctx.lineTo(w / 2, y + 34);
  ctx.closePath();
  ctx.fillStyle = GOLD; ctx.fill();
  text(ctx, `${String(Math.round(deg)).padStart(3, '0')}° ${compassName(deg)}`,
    w / 2, y + 60, 19, GOLD, 'center');
}

// --- side tapes: speed left, altitude right -----------------------------------

function drawTape(ctx, x, y, hgt, label, value, unit, min, max, step, accent) {
  panel(ctx, x, y, 92, hgt, 10);
  text(ctx, label, x + 46, y + 17, 13, 'rgba(255,243,218,0.85)', 'center');
  const midY = y + hgt / 2 + 8;
  const pxPerUnit = (hgt - 90) / ((max - min) / 2) / 2;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 4, y + 30, 84, hgt - 40, 8); ctx.clip();
  const start = Math.floor((value - (max - min) / 4) / step) * step;
  for (let v = start; v < value + (max - min) / 4 + step; v += step) {
    if (v < min) continue;
    const ty = midY - (v - value) * pxPerUnit;
    if (ty < y + 34 || ty > y + hgt - 14) continue;
    ctx.strokeStyle = 'rgba(255,243,218,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + 58, ty); ctx.lineTo(x + 76, ty); ctx.stroke();
    if (Math.abs(ty - midY) > 30) text(ctx, String(Math.round(v)), x + 52, ty, 14, CREAM, 'right');
  }
  ctx.restore();
  // Current value box.
  ctx.beginPath();
  ctx.roundRect(x + 8, midY - 19, 76, 38, 8);
  ctx.fillStyle = accent;
  ctx.fill();
  text(ctx, `${Math.round(value)}`, x + 46, midY - 2, 24, INK, 'center');
  text(ctx, unit, x + 46, y + hgt - 16, 12, 'rgba(255,243,218,0.9)', 'center');
}

// --- bars ----------------------------------------------------------------------

function drawBar(ctx, x, y, w, label, frac, color, warn) {
  text(ctx, label, x, y + 8, 13, 'rgba(255,243,218,0.92)');
  ctx.beginPath(); ctx.roundRect(x + 52, y, w, 16, 7);
  ctx.fillStyle = 'rgba(10,24,32,0.75)'; ctx.fill();
  ctx.strokeStyle = PANEL_EDGE; ctx.lineWidth = 1; ctx.stroke();
  const fw = Math.max(0, (w - 4) * clamp(frac, 0, 1));
  if (fw > 2) {
    ctx.beginPath(); ctx.roundRect(x + 54, y + 2, fw, 12, 5);
    ctx.fillStyle = warn ? '#ff6a55' : color; ctx.fill();
  }
}

// --- minimap -------------------------------------------------------------------

function drawMinimap(ctx, state, x, y, size) {
  const { plane, mission } = state;
  panel(ctx, x, y, size, size, 12);
  const scale = size / 9200;
  const toMap = (wx, wz) => [x + size / 2 + wx * scale, y + size / 2 - (wz - 1300) * scale];
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10); ctx.clip();
  ctx.fillStyle = 'rgba(24,92,120,0.85)';
  ctx.fillRect(x, y, size, size);
  for (const isl of ISLANDS) {
    const [ix, iy] = toMap(isl.x, isl.z);
    const r = Math.max(4, 620 * scale);
    ctx.beginPath(); ctx.ellipse(ix, iy, r, r * 0.88, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#7db56a'; ctx.fill();
    ctx.beginPath(); ctx.ellipse(ix, iy, r * 0.55, r * 0.48, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#a8c686'; ctx.fill();
  }
  // Home water runway.
  const [rx0, ry0] = toMap(WORLD.runway.x, WORLD.runway.zStart);
  const [rx1, ry1] = toMap(WORLD.runway.x, WORLD.runway.zEnd);
  ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1); ctx.stroke();
  // Objective pulse.
  if (mission && !mission.finished) {
    const obj = objectivePoint(mission);
    const [ox, oy] = toMap(obj.x, obj.z);
    const pulse = 6 + Math.sin(state.time * 4.5) * 2.4;
    ctx.beginPath(); ctx.arc(ox, oy, pulse + 5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(125,255,138,0.75)'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.beginPath(); ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#7dff8a'; ctx.fill();
  }
  // Plane arrow.
  const [px, py] = toMap(plane.x, plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 8); ctx.lineTo(0, 4); ctx.lineTo(-6.5, 8);
  ctx.closePath();
  ctx.fillStyle = '#ff5a3c'; ctx.fill();
  ctx.strokeStyle = '#fff3da'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N', x + size - 16, y + 16, 15, GOLD, 'center');
}

// --- main HUD ------------------------------------------------------------------

export function drawHud(ctx, state, w, h) {
  const { plane, mission, wind } = state;
  const obj = mission && !mission.finished ? objectivePoint(mission) : null;
  const targetBearing = obj ? Math.atan2(obj.x - plane.x, obj.z - plane.z) : null;
  const targetDist = obj ? Math.hypot(obj.x - plane.x, obj.z - plane.z) : 0;

  drawCompassStrip(ctx, plane, targetBearing, w);

  // Objective card, top-left.
  const objLines = wrapText(objectiveText(mission), 34);
  panel(ctx, 16, 16, Math.min(356, w * 0.3), objLines.length > 1 ? 118 : 92);
  text(ctx, mission ? mission.route.name.toUpperCase() : '', 34, 38, 14, GOLD);
  objLines.slice(0, 2).forEach((line, i) => text(ctx, line, 34, 62 + i * 24, 20, CREAM));
  if (obj) {
    const arrow = arrowFor(wrapAngle(targetBearing - plane.heading));
    text(ctx, `${arrow} ${(targetDist / 1000).toFixed(2)} km`, 34, 62 + objLines.slice(0, 2).length * 24, 16, '#9fe8a8');
  }

  // Score / time card, top-right (minimap sits below it).
  const cardW = 196;
  panel(ctx, w - cardW - 16, 16, cardW, 92);
  text(ctx, 'SCORE', w - cardW + 2, 38, 13, 'rgba(255,243,218,0.85)');
  text(ctx, String(mission ? mission.score : 0), w - 34, 38, 26, GOLD, 'right');
  text(ctx, 'TIME', w - cardW + 2, 66, 13, 'rgba(255,243,218,0.85)');
  text(ctx, mission ? formatTime(mission.elapsed) : '0:00', w - 34, 66, 21, CREAM, 'right');
  text(ctx, 'MAIL', w - cardW + 2, 92, 13, 'rgba(255,243,218,0.85)');
  text(ctx, mission ? `${mission.sacksDropped}/${mission.deliveries.length}` : '0/0',
    w - 34, 92, 19, CREAM, 'right');
  drawMinimap(ctx, state, w - 284, 120, 160);

  // Speed and altitude tapes.
  const tapeH = clamp(h * 0.42, 230, 380);
  const tapeY = h / 2 - tapeH / 2;
  drawTape(ctx, 16, tapeY, tapeH, 'AIRSPEED', msToKnots(plane.speed), 'knots',
    0, 160, 10, plane.stalled ? '#ff6a55' : GOLD);
  drawTape(ctx, w - 108, tapeY, tapeH, 'ALTITUDE', mToFeet(Math.max(0, plane.y)), 'feet',
    0, 1600, 200, '#9fe0f2');
  // Vertical speed readout under the altitude tape.
  const vsFpm = Math.round(plane.vspeed * 196.85);
  panel(ctx, w - 108, tapeY + tapeH + 10, 92, 44, 10);
  text(ctx, 'V/S', w - 62, tapeY + tapeH + 24, 12, 'rgba(255,243,218,0.85)', 'center');
  text(ctx, `${vsFpm > 0 ? '+' : ''}${vsFpm}`, w - 62, tapeY + tapeH + 44, 17,
    vsFpm < -800 ? '#ff8a70' : CREAM, 'center');

  // Bottom-left: throttle, fuel, hull (the cockpit gauges show these).
  if (state.cameraMode !== 'cockpit') {
  panel(ctx, 16, h - 118, 318, 102);
  drawBar(ctx, 34, h - 100, 196, 'THR', plane.throttle, '#ffb03a', false);
  drawBar(ctx, 34, h - 70, 196, 'FUEL', plane.fuel / 100, '#7dd87d', plane.fuel < 15);
  drawBar(ctx, 34, h - 40, 196, 'HULL', plane.hull / 100, '#6fc3df', plane.hull < 35);
  text(ctx, `${Math.round(plane.throttle * 100)}%`, 306, h - 92, 15, CREAM, 'right');
  text(ctx, `${Math.round(plane.fuel)}%`, 306, h - 62, 15, plane.fuel < 15 ? '#ff8a70' : CREAM, 'right');
  text(ctx, `${Math.round(plane.hull)}%`, 306, h - 32, 15, plane.hull < 35 ? '#ff8a70' : CREAM, 'right');

  // Bottom-right: wind + camera hint.
  panel(ctx, w - 252, h - 118, 236, 102);
  text(ctx, 'WIND', w - 234, h - 96, 13, 'rgba(255,243,218,0.85)');
  const windKt = Math.round(msToKnots(wind.speed));
  const windFrom = Math.round(headingDeg(wind.dir + Math.PI));
  text(ctx, `${windKt} kt from ${String(windFrom).padStart(3, '0')}°`, w - 234, h - 70, 20, CREAM);
  // Wind arrow relative to the nose.
  const rel = wrapAngle(wind.dir - plane.heading);
  ctx.save();
  ctx.translate(w - 62, h - 78);
  ctx.rotate(rel);
  ctx.strokeStyle = '#9fe0f2'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, 17); ctx.lineTo(0, -17); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-7, -8); ctx.lineTo(0, -19); ctx.lineTo(7, -8); ctx.stroke();
  ctx.restore();
  text(ctx, 'CHASE · C cockpit', w - 234, h - 40, 14, 'rgba(255,243,218,0.85)');
  }

  // Centre warnings.
  if (plane.warning && Math.sin(state.time * 7) > -0.45) {
    const label = plane.warning;
    ctx.font = 'bold 34px Georgia, serif';
    const tw = ctx.measureText(label).width + 56;
    panel(ctx, w / 2 - tw / 2, h * 0.2, tw, 56, 12);
    text(ctx, label, w / 2, h * 0.2 + 29, 34, '#ff7a5c', 'center');
  }
  // Drop prompt when the sack is ready.
  if (mission && mission.phase === 'drop' && !plane.onWater && !state.cargo.some((c) => !c.landed)) {
    text(ctx, 'SPACE — drop the mail sack', w / 2, h - 44, 21, GOLD, 'center');
  } else if (plane.onWater && plane.speed < 3 && mission && !mission.finished) {
    text(ctx, 'Throttle up (Shift), then pull back (S / ↓) to lift off',
      w / 2, h - 44, 20, CREAM, 'center');
  }

  // Mission banner.
  if (mission && mission.bannerTimer > 0 && mission.banner) {
    const alpha = clamp(mission.bannerTimer / 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 30px Georgia, serif';
    const tw = ctx.measureText(mission.banner).width + 64;
    panel(ctx, w / 2 - tw / 2, h * 0.155, tw, 58, 14);
    text(ctx, mission.banner, w / 2, h * 0.155 + 30, 30, GOLD, 'center');
    ctx.restore();
  }
}

function arrowFor(rel) {
  const deg = Math.abs(rel * 180 / Math.PI);
  if (deg < 18) return '▲ ahead';
  if (deg > 160) return '▼ behind';
  return rel > 0 ? '▶ right' : '◀ left';
}

export function wrapText(str, maxChars) {
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    if ((line + ' ' + word).trim().length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines;
}

// --- screens -------------------------------------------------------------------

export function drawTitle(ctx, state, w, h) {
  const grad = ctx.createLinearGradient(0, h * 0.42, 0, h);
  grad.addColorStop(0, 'rgba(10,40,58,0)');
  grad.addColorStop(1, 'rgba(10,40,58,0.72)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, h * 0.42, w, h * 0.58);

  text(ctx, 'SALTWIND', w / 2, h * 0.15, clamp(w * 0.075, 52, 104), '#fff8e6', 'center');
  text(ctx, 'C O U R I E R', w / 2, h * 0.15 + clamp(w * 0.052, 40, 72),
    clamp(w * 0.04, 30, 56), GOLD, 'center');
  text(ctx, 'Mail by floatplane across a bright archipelago — thread the gate, drop the sack, land on the water.',
    w / 2, h * 0.15 + clamp(w * 0.1, 78, 132), clamp(w * 0.0155, 15, 22), CREAM, 'center', 'normal');

  // Route cards.
  const cardW = Math.min(330, w * 0.29), cardH = 148;
  const totalW = cardW * 3 + 36, x0 = w / 2 - totalW / 2, y = h * 0.56;
  ROUTES.forEach((route, i) => {
    const x = x0 + i * (cardW + 18);
    const selected = state.routeIndex === i;
    ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 16);
    ctx.fillStyle = selected ? 'rgba(255,243,218,0.94)' : 'rgba(16,34,44,0.78)';
    ctx.fill();
    ctx.strokeStyle = selected ? GOLD : PANEL_EDGE;
    ctx.lineWidth = selected ? 3.4 : 1.4;
    ctx.stroke();
    const ink = selected ? INK : CREAM;
    text(ctx, `${i + 1}`, x + 30, y + 34, 30, selected ? '#c33d27' : GOLD, 'center');
    text(ctx, route.name, x + 58, y + 34, 24, ink);
    wrapText(route.blurb, 30).slice(0, 2).forEach((line, li) => {
      text(ctx, line, x + 24, y + 72 + li * 23, 16.5, ink, 'left', 'normal');
    });
    text(ctx, `${route.stops.length} islands · par ${formatTime(route.parTime)} · wind ${Math.round(route.wind * 1.94)} kt`,
      x + 24, y + cardH - 22, 15, selected ? '#7a5a28' : GOLD);
  });

  const pulse = 0.75 + 0.25 * Math.sin(state.time * 3.2);
  ctx.save(); ctx.globalAlpha = pulse;
  text(ctx, 'Press ENTER to take off', w / 2, y + cardH + 52, 30, '#fff8e6', 'center');
  ctx.restore();
  text(ctx, '1 / 2 / 3 choose route · WASD or arrows fly · Shift/Ctrl throttle · Space drop · C camera · H help',
    w / 2, y + cardH + 92, 17, 'rgba(255,243,218,0.92)', 'center', 'normal');
}

export function drawHelp(ctx, w, h) {
  ctx.fillStyle = 'rgba(8,26,38,0.66)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(760, w * 0.86), bh = Math.min(600, h * 0.86);
  const x = w / 2 - bw / 2, y = h / 2 - bh / 2;
  panel(ctx, x, y, bw, bh, 18);
  text(ctx, 'How to fly the mail', w / 2, y + 48, 34, GOLD, 'center');
  const rows = [
    ['W / ↑', 'nose down (dive)'], ['S / ↓', 'pull up (climb)'],
    ['A D / ← →', 'bank left / right — bank makes the turn'],
    ['Shift / R', 'throttle up'], ['Ctrl / F', 'throttle down'],
    ['Space / Click', 'drop the mail sack'],
    ['C', 'chase ⇄ cockpit camera'], ['Mouse drag', 'look around'],
    ['P', 'pause'], ['M', 'mute'], ['Enter', 'start / restart'],
  ];
  rows.forEach(([key, what], i) => {
    const ry = y + 98 + i * 34;
    text(ctx, key, x + bw * 0.36, ry, 19, GOLD, 'right');
    text(ctx, what, x + bw * 0.4, ry, 19, CREAM);
  });
  const tips = [
    'Thread each golden gate ring, then drop the sack on the barge —',
    'the green reticle predicts the splash. Land slow, wings level,',
    'into the wind. Refuel by taxiing to the home dock.',
  ];
  tips.forEach((line, i) => text(ctx, line, w / 2, y + bh - 96 + i * 26, 17.5,
    'rgba(255,243,218,0.92)', 'center', 'normal'));
  text(ctx, 'H or Esc to close', w / 2, y + bh - 24, 16, GOLD, 'center');
}

export function drawPaused(ctx, w, h) {
  ctx.fillStyle = 'rgba(8,26,38,0.45)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'PAUSED', w / 2, h * 0.42, 56, '#fff8e6', 'center');
  text(ctx, 'P to resume · Enter to restart the route', w / 2, h * 0.42 + 58, 21, CREAM, 'center');
}

export function drawFinished(ctx, state, w, h) {
  const m = state.mission, p = state.plane;
  ctx.fillStyle = 'rgba(8,26,38,0.52)';
  ctx.fillRect(0, 0, w, h);
  const bw = Math.min(640, w * 0.88), bh = Math.min(560, h * 0.88);
  const x = w / 2 - bw / 2, y = h / 2 - bh / 2;
  panel(ctx, x, y, bw, bh, 18);
  text(ctx, m.won ? 'Route complete!' : 'Route lost', w / 2, y + 52, 40,
    m.won ? GOLD : '#ff8a70', 'center');
  if (!m.won) text(ctx, m.failReason, w / 2, y + 92, 19, CREAM, 'center', 'normal');
  const lines = [];
  m.deliveries.forEach((d) => {
    lines.push([`${d.island} — ${d.dropped ? d.dropLabel : 'not delivered'}`,
      d.dropped ? `+${d.dropPoints}` : '—']);
  });
  if (m.won) {
    lines.push([`Landing (${p.lastLanding ? p.lastLanding.grade : '—'})`, `+${m.landingScore}`]);
    lines.push(['Time bonus', `+${m.timeBonus}`]);
    lines.push(['Hull bonus', `+${m.hullBonus}`]);
  }
  lines.forEach(([label, value], i) => {
    const ry = y + 132 + i * 32;
    text(ctx, label, x + 48, ry, 19, CREAM);
    text(ctx, value, x + bw - 48, ry, 19, GOLD, 'right');
  });
  const fy = y + 140 + lines.length * 32;
  text(ctx, `SCORE  ${m.score}`, w / 2, fy + 16, 36, '#fff8e6', 'center');
  if (m.won) {
    ctx.beginPath(); ctx.arc(w / 2 + 190, fy + 8, 34, 0, Math.PI * 2);
    ctx.strokeStyle = GOLD; ctx.lineWidth = 3.4; ctx.stroke();
    text(ctx, finalGrade(m), w / 2 + 190, fy + 10, 40, GOLD, 'center');
  }
  text(ctx, `Time ${formatTime(m.elapsed)} · hull ${Math.round(p.hull)}% · fuel ${Math.round(p.fuel)}%`,
    w / 2, fy + 58, 17, 'rgba(255,243,218,0.9)', 'center', 'normal');
  text(ctx, 'Enter — fly it again · T — back to title', w / 2, y + bh - 34, 19, GOLD, 'center');
}
