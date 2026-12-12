// The light around her: the afternoon sunbeam, contact and sun shadows, and the tint she picks up from the hour.
// Everything is drawn with canvas gradients and transforms; there is no new artwork.
import { beamXAt, phaseOf, sunbeam } from '../engine/clock.ts';
import type { Frame, Rect } from '../engine/types.ts';

const WIDE = new Set(['loaf', 'lie', 'sleep', 'land']);

/** Soft ellipse made from a radial gradient (no blur filter, so it is cheap at any frame rate). */
function softEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rgb: string, alpha: number, rot = 0) {
  if (alpha <= 0.002 || rx < 1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.55})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** A warm diagonal shaft of light, click-through (it is only pixels), plus a pool where it meets her ledge. */
export function drawSunbeam(ctx: CanvasRenderingContext2D, clock: number, screen: Rect, f: Frame | null) {
  const b = sunbeam(clock, screen);
  if (!b.active) return;
  const floorY = screen.y + screen.h;
  const len = (screen.h + 40) / Math.cos(b.angle);
  ctx.save();
  ctx.translate(b.x, floorY);
  ctx.rotate(-b.angle);
  const g = ctx.createLinearGradient(-b.width / 2, 0, b.width / 2, 0); // feathered edges
  const a = 0.14 * b.strength;
  g.addColorStop(0, 'rgba(255,223,148,0)');
  g.addColorStop(0.28, `rgba(255,223,148,${a})`);
  g.addColorStop(0.72, `rgba(255,223,148,${a})`);
  g.addColorStop(1, 'rgba(255,223,148,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-b.width / 2, -len, b.width, len);
  ctx.restore();

  const pool = (y: number) => softEllipse(ctx, beamXAt(b, y, floorY), y, b.width * 0.62, 11, '255,223,148', 0.22 * b.strength);
  pool(floorY);
  if (f?.visible && f.standingOn !== null && f.standingOn !== 'floor') pool(f.pos.y);
}

/** Contact shadow under her paws, plus a faint long shadow from the sun's height. */
export function drawShadows(ctx: CanvasRenderingContext2D, f: Frame, clock: number) {
  const gy = f.groundY;
  const h = Math.max(0, gy - f.pos.y);
  const wide = WIDE.has(f.pose) ? 1.45 : 1;
  const rx = (24 * wide) / (1 + h / 160);
  softEllipse(ctx, f.pos.x, gy - 1, rx, rx * 0.26, '10,12,24', 0.34 / (1 + h / 90));
  if (clock >= 6 && clock < 20) {
    const k = Math.min(1, Math.abs(clock - 12.5) / 6.5);      // 0 at noon, 1 at sunrise and sunset
    const dir = clock < 12.5 ? -1 : 1;                        // sun in the east in the morning: shadow falls west
    const reach = 22 * wide * (0.5 + 2.6 * k);
    softEllipse(ctx, f.pos.x + dir * reach * 0.55, gy - 1, reach, 6 + 3 * (1 - k), '10,12,24', (0.1 - 0.03 * k) / (1 + h / 90), dir * 0.02);
  }
}

export interface Light {
  /** colour laid over her sprite (source-atop), or null */
  wash: string | null;
  /** thin lit edge: colour and which way the light falls */
  rim: { rgb: string; alpha: number; dx: number; dy: number } | null;
  opacity: number;
}

export function lightFor(clock: number, warm: number): Light {
  const phase = phaseOf(clock);
  let wash: string | null = null;
  let rim: Light['rim'] = null;
  let opacity = 1;
  if (phase === 'night') { wash = 'rgba(88,96,190,0.24)'; opacity = 0.88; }
  else if (phase === 'dawn') rim = { rgb: '178,214,255', alpha: 0.85, dx: -3, dy: 0 };
  else if (phase === 'golden') wash = 'rgba(255,190,110,0.10)';
  if (warm > 0.02) {
    wash = `rgba(255,196,120,${0.12 * warm})`;
    rim = { rgb: '255,176,72', alpha: 0.9 * Math.min(1, warm * 1.4), dx: 3, dy: 2 }; // the light comes from the upper left
  }
  return { wash, rim, opacity };
}
