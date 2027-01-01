import { FOCUS_SECONDS, focusFireView } from "./focusFire.js";

const clamp = value => Math.min(1, Math.max(0, value));

// Open sights leave the face, weapon and the scout's mark unobstructed.
// The two jaws close on the first hit and break apart on contact from a partner.
function drawSight(ctx, view, x, y, radius) {
  const settle = (1 - clamp(view.age / .24)) ** 3;
  const r = radius + 13 * settle - 4 * view.ready;
  const color = view.paid ? "#a7e4d9" : view.ready ? "#ffed9b" : "#ff9043";
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(settle * .55);
  ctx.globalAlpha *= Math.min(1, (FOCUS_SECONDS - view.age) * 6);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (let i = 0; i < 2; ++i) {
    ctx.beginPath();
    ctx.arc(0, 0, r, -.58, .58);
    ctx.lineTo(r * .84 + 4, r * .55 + 2);
    ctx.arc(0, 0, r + 4, .58, -.58, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = "#271912";
    ctx.stroke();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r + 6, -4);
    ctx.lineTo(r - 6, 0);
    ctx.lineTo(r + 6, 4);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = "#fff5dc";
    ctx.fill();
    ctx.rotate(Math.PI);
  }
  const fraction = view.ready || (1 - view.age / FOCUS_SECONDS);
  ctx.beginPath();
  ctx.arc(0, 0, r + 2, .85, .85 + 1.44 * fraction);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#1b1211";
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawBreak(ctx, impact, t, density) {
  ctx.save();
  ctx.translate(impact.x, impact.y);
  ctx.scale(impact.direction, 1);
  const p = clamp(t / .54);
  ctx.globalAlpha *= 1 - p * p;
  if (t < .2) {
    const radius = 22 + 33 * (1 - (1 - t / .2) ** 3);
    const light = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    light.addColorStop(0, "rgba(255,247,194,.84)");
    light.addColorStop(.34, "rgba(255,152,48,.48)");
    light.addColorStop(1, "rgba(255,85,14,0)");
    ctx.fillStyle = light;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  }
  // Two narrow trailing edges follow the impact. No camera or time freeze.
  for (let i = 0; i < 2; i++) {
    const u = clamp((t - i * .047) / .235);
    if (u >= 1 || (i && !u)) continue;
    ctx.save();
    ctx.rotate(i ? .55 : -.55);
    const end = 8 + 51 * (1 - (1 - u) ** 3);
    ctx.globalAlpha *= 1 - u;
    ctx.beginPath();
    ctx.moveTo(-34 + 55 * u, 0);
    ctx.lineTo(end * .3, -4);
    ctx.lineTo(end, 0);
    ctx.lineTo(end * .3, 3);
    ctx.closePath();
    ctx.fillStyle = "#fff6cb";
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#eb7626";
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
  // Short brass splinters fan out and fall back under gravity.
  const count = density < .8 ? 6 : 12;
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + .23;
    const vx = 32 + Math.cos(a) * (88 + i % 4 * 30);
    const vy = Math.sin(a) * 114 - 71;
    const tail = Math.max(0, t - .072 * (1 - p));
    ctx.strokeStyle = i % 2 ? "#fff1a1" : "#ff923d";
    ctx.lineWidth = 2.8 - p * 2;
    ctx.beginPath();
    ctx.moveTo(vx * tail, vy * tail + 196 * tail * tail);
    ctx.lineTo(vx * t, vy * t + 196 * t * t);
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * (20 + 59 * t), -66 * t + 205 * t * t);
    ctx.rotate(side * (5 * t + (side < 0 ? Math.PI : 0)));
    ctx.beginPath();
    ctx.arc(-20, 0, 20, -.52, .52);
    ctx.lineWidth = 4 * (1 - p);
    ctx.strokeStyle = "#ffc76b";
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export function drawFocusFire(ctx, world, heightFor, density) {
  const view = focusFireView(world);
  if (!view) return;
  const breaking = view.impact && world.time - view.impact.at < .54;
  if (view.id !== null && !(breaking && view.impact.id === view.id)) {
    const target = world.fighters.find(f => f.id === view.id);
    const h = heightFor(target);
    drawSight(ctx, view, target.x, target.y - h * .48, Math.max(19, Math.min(41, h * .34)));
  }
  if (breaking) drawBreak(ctx, view.impact, world.time - view.impact.at, density);
}
