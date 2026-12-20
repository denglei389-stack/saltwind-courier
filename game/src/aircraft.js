// Saltwind Courier — the aeroplane herself: a red-and-cream high-wing
// floatplane drawn as rich vector shapes in chase view, and a lit
// instrument panel with round gauges in cockpit view. Both are pure
// Canvas 2D; the bank and pitch of the plane drive the drawing.

import { clamp, headingDeg } from './world.js';
import { msToKnots, mToFeet } from './flight.js';

const RED = '#c33d27', RED_D = '#96291a', CREAM = '#fff3da', CREAM_D = '#e8d3ac';
const TEAL = '#1f6f78', INK = '#26313a';

function poly(ctx, pts, fill) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function ellipse(ctx, x, y, rx, ry, fill, rot = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

// Soft shadow the plane casts on sea or land, drawn by the renderer at
// the projected ground point. scale shrinks with altitude.
export function drawPlaneShadow(ctx, x, y, rx, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  ellipse(ctx, 0, 0, rx, rx * 0.34, '#0a2e3d');
  ellipse(ctx, 0, -rx * 0.06, rx * 1.38, rx * 0.15, '#0a2e3d');
  ctx.restore();
}

// Chase view: we look at the plane from behind and slightly above.
// cx, cy is where the fuselage centre sits; size is wingspan in pixels.
export function drawChasePlane(ctx, plane, cx, cy, size, time) {
  const s = size / 340; // design space is 340 wide
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(clamp(plane.bank, -1.05, 1.05) * 0.82);
  ctx.scale(s, s);
  const bob = Math.sin(time * 2.1) * 1.6;
  ctx.translate(0, bob - plane.pitch * 26);

  // Tailplane and fin first (furthest from the chase camera's eye line).
  poly(ctx, [[-72, 34], [-16, 26], [-14, 40], [-66, 48]], RED_D);      // left tailplane
  poly(ctx, [[72, 34], [16, 26], [14, 40], [66, 48]], RED_D);         // right tailplane
  poly(ctx, [[-7, 40], [0, -34], [10, -30], [12, 42]], RED);          // fin
  poly(ctx, [[0, -34], [10, -30], [11, -6], [2, -8]], CREAM);         // fin flash
  ctx.fillStyle = INK;
  ctx.font = 'bold 13px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('SC-7', 5, 18);

  // Main wing: high wing with cream top, red tips, visible ailerons.
  const wingY = -46;
  poly(ctx, [[-168, wingY + 16], [-30, wingY - 6], [30, wingY - 6], [168, wingY + 16],
    [160, wingY + 30], [26, wingY + 12], [-26, wingY + 12], [-160, wingY + 30]], CREAM);
  poly(ctx, [[-168, wingY + 16], [-118, wingY + 6], [-116, wingY + 22], [-160, wingY + 30]], RED);
  poly(ctx, [[168, wingY + 16], [118, wingY + 6], [116, wingY + 22], [160, wingY + 30]], RED);
  ctx.strokeStyle = 'rgba(90,60,30,0.35)';
  ctx.lineWidth = 1.6;
  for (const x of [-120, -80, -44, 44, 80, 120]) {
    ctx.beginPath();
    ctx.moveTo(x, wingY + 2 - Math.abs(x) * 0.05);
    ctx.lineTo(x + (x < 0 ? 4 : -4), wingY + 24 - Math.abs(x) * 0.04);
    ctx.stroke();
  }
  // Navigation lights: red left, green right, blinking tail strobe.
  ellipse(ctx, -166, wingY + 22, 5, 5, '#ff4a3a');
  ellipse(ctx, 166, wingY + 22, 5, 5, '#3aff7a');
  if (Math.sin(time * 6) > 0.86) ellipse(ctx, 0, 46, 5, 5, '#ffffff');

  // Wing struts down to the floats.
  ctx.strokeStyle = '#7a4a2c';
  ctx.lineWidth = 4;
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 88, wingY + 18); ctx.lineTo(side * 44, 62); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 30, wingY + 12); ctx.lineTo(side * 46, 62); ctx.stroke();
  }

  // Fuselage: cream body, red cheatline, cabin windows, mail door.
  const body = ctx.createLinearGradient(-34, 0, 34, 0);
  body.addColorStop(0, CREAM_D); body.addColorStop(0.38, CREAM);
  body.addColorStop(0.62, '#fffaf0'); body.addColorStop(1, CREAM_D);
  poly(ctx, [[-30, -38], [-24, 18], [-13, 52], [13, 52], [24, 18], [30, -38],
    [16, -58], [-16, -58]], body);
  poly(ctx, [[-28, -6], [28, -6], [25, 8], [-25, 8]], RED);
  // Cabin glazing with a sky reflection slash.
  poly(ctx, [[-21, -52], [21, -52], [24, -30], [-24, -30]], '#274b5e');
  poly(ctx, [[-18, -52], [-4, -52], [-12, -30], [-22, -30]], 'rgba(190,230,245,0.75)');
  poly(ctx, [[-25, -27], [-8, -27], [-9, -12], [-24, -12]], '#315c70');
  poly(ctx, [[25, -27], [8, -27], [9, -12], [24, -12]], '#315c70');
  // Round mail door with a sack peeking out, starboard side.
  ellipse(ctx, 17, 26, 10, 13, '#8a5a33');
  ellipse(ctx, 17, 28, 7.5, 10, '#c9a35f');
  ctx.strokeStyle = '#6e4525'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(11, 21); ctx.lineTo(23, 21); ctx.stroke();

  // Engine cowling and spinning propeller (blur disc + blades).
  ellipse(ctx, 0, -64, 27, 17, RED);
  ellipse(ctx, 0, -68, 19, 11, RED_D);
  const propR = 56;
  ctx.save();
  ctx.translate(0, -72);
  ctx.globalAlpha = 0.16 + plane.throttle * 0.14;
  ellipse(ctx, 0, 0, propR, propR * 0.92, '#dfe9ec');
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#f4f8f8'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 0, propR, propR * 0.92, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.85;
  ctx.rotate(plane.propAngle);
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI * 2 / 3);
    poly(ctx, [[-4, -6], [4, -6], [6, -propR + 4], [0, -propR], [-6, -propR + 4]], '#4a3421');
    poly(ctx, [[-5, -propR + 12], [5, -propR + 12], [6, -propR + 4], [0, -propR], [-6, -propR + 4]], '#f2c14e');
  }
  ctx.restore();
  ellipse(ctx, 0, -72, 8, 8, '#f2c14e');
  ellipse(ctx, 0, -72, 3.5, 3.5, INK);

  // Twin floats with spreader bars; spray when skimming the water.
  for (const side of [-1, 1]) {
    const fx = side * 46;
    poly(ctx, [[fx - 13, 58], [fx + 13, 58], [fx + 10, 92], [fx, 104], [fx - 10, 92]], TEAL);
    poly(ctx, [[fx - 13, 58], [fx + 13, 58], [fx + 12, 70], [fx - 12, 70]], RED);
    poly(ctx, [[fx - 4, 70], [fx + 4, 70], [fx + 2, 96], [fx - 2, 96]], 'rgba(255,255,255,0.35)');
    ctx.strokeStyle = '#5d4630'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(side * 16, 34); ctx.lineTo(fx, 60); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(side * 12, 2); ctx.lineTo(fx - side * 6, 58); ctx.stroke();
  }
  ctx.strokeStyle = '#5d4630'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(-46, 74); ctx.lineTo(46, 74); ctx.stroke();

  if (plane.spray > 0.05) drawSpray(ctx, plane, time);
  ctx.restore();
}

function drawSpray(ctx, plane, time) {
  ctx.save();
  ctx.globalAlpha = 0.55 * plane.spray;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 26; i++) {
      const t = (i / 26 + (time * 1.7 % 0.04)) % 1;
      const x = side * (46 + t * 66) + Math.sin(i * 12.9) * 6;
      const y = 96 + t * 34 - Math.sin(t * Math.PI) * 26;
      const r = 2 + t * 9;
      ellipse(ctx, x, y, r, r * 0.6, 'rgba(240,252,255,0.85)');
    }
  }
  ctx.restore();
}

// A falling mail sack, drawn wherever the renderer projects it.
export function drawCargoSack(ctx, x, y, size, spin) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(spin) * 0.5);
  const s = size / 30;
  ctx.scale(s, s);
  poly(ctx, [[-11, -8], [11, -8], [14, 10], [6, 16], [-6, 16], [-14, 10]], '#c9a35f');
  poly(ctx, [[-11, -8], [11, -8], [12, 0], [-12, 0]], '#b28a45');
  ctx.strokeStyle = '#6e4525'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-11, -8); ctx.lineTo(11, -8); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-5, -8); ctx.quadraticCurveTo(0, -17, 5, -8); ctx.stroke();
  // Red wax seal and address tag.
  ellipse(ctx, 0, 5, 4.4, 4.4, RED);
  poly(ctx, [[4, 8], [13, 11], [11, 17], [3, 14]], '#fff6e0');
  ctx.restore();
}

// --- cockpit -----------------------------------------------------------------

function gauge(ctx, x, y, r, label, value01, ticks, needleColor = '#ffd76a') {
  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 0, 0, r + 4, r + 4, '#10181e');
  ellipse(ctx, 0, 0, r, r, '#1d2a33');
  // Warm backlight glow so the panel reads as "instruments lit".
  const glow = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  glow.addColorStop(0, 'rgba(255,196,96,0.34)');
  glow.addColorStop(1, 'rgba(255,196,96,0.02)');
  ellipse(ctx, 0, 0, r, r, glow);
  ctx.strokeStyle = 'rgba(255,220,160,0.85)';
  for (let i = 0; i <= ticks; i++) {
    const a = Math.PI * 0.75 + (i / ticks) * Math.PI * 1.5;
    const long = i % 2 === 0;
    ctx.lineWidth = long ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * (long ? 0.76 : 0.84), Math.sin(a) * r * (long ? 0.76 : 0.84));
    ctx.lineTo(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
    ctx.stroke();
  }
  const na = Math.PI * 0.75 + clamp(value01, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = needleColor;
  ctx.lineWidth = Math.max(2.4, r * 0.07);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.cos(na) * -r * 0.18, Math.sin(na) * -r * 0.18);
  ctx.lineTo(Math.cos(na) * r * 0.8, Math.sin(na) * r * 0.8);
  ctx.stroke();
  ellipse(ctx, 0, 0, r * 0.13, r * 0.13, '#e8d9b0');
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `bold ${Math.max(10, r * 0.3)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText(label, 0, r * 0.62);
  ctx.restore();
}

function compassGauge(ctx, x, y, r, headingRad) {
  ctx.save();
  ctx.translate(x, y);
  ellipse(ctx, 0, 0, r + 4, r + 4, '#10181e');
  ellipse(ctx, 0, 0, r, r, '#1d2a33');
  const glow = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  glow.addColorStop(0, 'rgba(140,220,255,0.3)');
  glow.addColorStop(1, 'rgba(140,220,255,0.02)');
  ellipse(ctx, 0, 0, r, r, glow);
  ctx.fillStyle = '#dff3ff';
  ctx.font = `bold ${r * 0.42}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const dirs = ['N', 'E', 'S', 'W'];
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 - headingRad - Math.PI / 2;
    ctx.fillStyle = i === 0 ? '#ff8a70' : '#dff3ff';
    ctx.fillText(dirs[i], Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66);
  }
  // Fixed lubber line at the top.
  ctx.fillStyle = '#ffd76a';
  poly(ctx, [[-5, -r + 2], [5, -r + 2], [0, -r + 13]], '#ffd76a');
  ctx.font = `bold ${r * 0.34}px Georgia, serif`;
  ctx.fillStyle = '#ffe9bd';
  ctx.fillText(`${Math.round(headingDeg(headingRad))}°`, 0, r * 0.34);
  ctx.restore();
}

// Cockpit overlay: windshield frame, nose and prop ahead, dashboard
// with six lit gauges, yoke and throttle quadrant. Drawn over the
// world, which the renderer has already projected from the pilot seat.
export function drawCockpit(ctx, plane, w, h, time) {
  ctx.save();
  // Nose and prop disc low in the windshield.
  const noseY = h * 0.66;
  ctx.globalAlpha = 0.1 + plane.throttle * 0.07;
  ellipse(ctx, w / 2, noseY - h * 0.06, h * 0.155, h * 0.148, '#eef6f6');
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(245,250,250,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(w / 2, noseY - h * 0.06, h * 0.155, h * 0.148, 0, 0, Math.PI * 2); ctx.stroke();
  const nose = ctx.createLinearGradient(0, noseY - 30, 0, noseY + 70);
  nose.addColorStop(0, RED); nose.addColorStop(1, RED_D);
  poly(ctx, [[w / 2 - w * 0.085, h * 0.78], [w / 2 - w * 0.045, noseY],
    [w / 2 + w * 0.045, noseY], [w / 2 + w * 0.085, h * 0.78]], nose);
  ellipse(ctx, w / 2, noseY - h * 0.06, 13, 13, '#f2c14e');

  // Windshield pillars and header.
  ctx.fillStyle = '#22303a';
  poly(ctx, [[0, 0], [w * 0.055, 0], [w * 0.13, h * 0.72], [0, h * 0.8]], '#22303a');
  poly(ctx, [[w, 0], [w * 0.945, 0], [w * 0.87, h * 0.72], [w, h * 0.8]], '#22303a');
  poly(ctx, [[0, 0], [w, 0], [w, h * 0.045], [w * 0.5, h * 0.075], [0, h * 0.045]], '#22303a');
  ctx.fillStyle = '#31434f';
  ctx.fillRect(w * 0.495, 0, w * 0.01, h * 0.16);

  // Dashboard.
  const dashY = h * 0.72;
  const dash = ctx.createLinearGradient(0, dashY, 0, h);
  dash.addColorStop(0, '#2c3e4a'); dash.addColorStop(0.12, '#1d2a33'); dash.addColorStop(1, '#121c23');
  ctx.fillStyle = dash;
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, dashY + h * 0.06);
  ctx.quadraticCurveTo(w * 0.5, dashY - h * 0.045, w, dashY + h * 0.06);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, dashY + h * 0.06);
  ctx.quadraticCurveTo(w * 0.5, dashY - h * 0.045, w, dashY + h * 0.06);
  ctx.stroke();

  // Six-pack of gauges, sized to the viewport.
  const r = clamp(h * 0.062, 30, 58);
  const gy = dashY + h * 0.115;
  const xs = [0.3, 0.395, 0.5, 0.605, 0.7];
  gauge(ctx, w * xs[0], gy, r, 'KNOTS', msToKnots(plane.speed) / 160, 8);
  gauge(ctx, w * xs[1], gy, r, 'ALT FT', (mToFeet(Math.max(0, plane.y)) % 1000) / 1000, 10);
  compassGauge(ctx, w * xs[2], gy, r, plane.heading);
  gauge(ctx, w * xs[3], gy, r, 'CLIMB', clamp(0.5 + plane.vspeed / 24, 0, 1), 8,
    plane.vspeed < -4 ? '#ff8a70' : '#9fe8a8');
  gauge(ctx, w * xs[4], gy, r, 'FUEL', plane.fuel / 100, 4,
    plane.fuel < 15 ? '#ff6a55' : '#ffd76a');
  // RPM + hull as smaller dials flanking the yoke.
  gauge(ctx, w * 0.205, gy + r * 0.25, r * 0.72, 'RPM', 0.12 + plane.throttle * 0.85, 6);
  gauge(ctx, w * 0.795, gy + r * 0.25, r * 0.72, 'HULL', plane.hull / 100, 4,
    plane.hull < 35 ? '#ff6a55' : '#9fe8a8');

  // Digital readouts under the altimeter and airspeed.
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `bold ${clamp(h * 0.026, 14, 24)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(msToKnots(plane.speed))} kt`, w * xs[0], gy + r + 26);
  ctx.fillText(`${Math.round(mToFeet(Math.max(0, plane.y)))} ft`, w * xs[1], gy + r + 26);
  ctx.fillText(`${Math.round(plane.fuel)}%`, w * xs[4], gy + r + 26);

  // Yoke, turning with bank; throttle lever at the right.
  ctx.save();
  ctx.translate(w * 0.5, h * 0.965);
  ctx.rotate(plane.bank * 0.75);
  ctx.strokeStyle = '#0e151b';
  ctx.lineWidth = clamp(h * 0.02, 9, 17);
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-w * 0.075, 0); ctx.quadraticCurveTo(0, -h * 0.035, w * 0.075, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, h * 0.01); ctx.lineTo(0, h * 0.07); ctx.stroke();
  ellipse(ctx, 0, -h * 0.012, 15, 11, RED);
  ctx.restore();

  const leverX = w * 0.885, leverTop = dashY + h * 0.05, leverBot = dashY + h * 0.2;
  ctx.strokeStyle = '#0e151b'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(leverX, leverBot); ctx.lineTo(leverX, leverTop); ctx.stroke();
  const knobY = leverBot - plane.throttle * (leverBot - leverTop);
  ctx.strokeStyle = '#8a97a3'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(leverX, leverBot); ctx.lineTo(leverX + 16, knobY); ctx.stroke();
  ellipse(ctx, leverX + 18, knobY, 13, 13, '#c33d27');
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `bold ${clamp(h * 0.02, 11, 17)}px Georgia, serif`;
  ctx.fillText('THR', leverX + 6, leverBot + 24);

  // Warning lamp row.
  const lamps = [
    ['STALL', plane.stalled, '#ff5545'],
    ['FUEL', plane.fuel < 15, '#ffb03a'],
    ['HULL', plane.hull < 35, '#ff5545'],
  ];
  lamps.forEach(([label, on, color], i) => {
    const x = w * (0.44 + i * 0.06), y = dashY + h * 0.028;
    ellipse(ctx, x, y, 9, 9, on && Math.sin(time * 8) > -0.3 ? color : '#33424e');
    ctx.fillStyle = on ? '#fff2d8' : '#7d8b96';
    ctx.font = `bold ${clamp(h * 0.016, 9, 13)}px Georgia, serif`;
    ctx.fillText(label, x, y + 22);
  });
  ctx.restore();
}
