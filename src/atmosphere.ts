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

let lightBuf: HTMLCanvasElement | null = null;

/** A faint shaft of window light that thins out as it falls, and a flat strip of light where it lands.
 *  Drawn on its own layer so the fades can mask it without touching anything else on the canvas. */
export function drawSunbeam(ctx: CanvasRenderingContext2D, clock: number, screen: Rect, f: Frame | null) {
  const b = sunbeam(clock, screen);
  if (!b.active) return;
  const k = ctx.getTransform().a;
  lightBuf ??= document.createElement('canvas');
  const W = Math.round((screen.w + 600) * k), H = Math.round((screen.h + 60) * k);
  if (lightBuf.width !== W || lightBuf.height !== H) { lightBuf.width = W; lightBuf.height = H; }
  const L = lightBuf.getContext('2d')!;
  L.setTransform(k, 0, 0, k, 0, 0); L.clearRect(0, 0, W / k, H / k); L.globalCompositeOperation = 'source-over';
  const floorY = screen.y + screen.h;
  const len = (screen.h + 40) / Math.cos(b.angle);
  const t = Math.tan(b.angle);

  L.save();
  L.translate(b.x - screen.x + 300, floorY - screen.y + 30);
  L.rotate(-b.angle);
  const g = L.createLinearGradient(-b.width / 2, 0, b.width / 2, 0);
  const a = 0.2 * b.strength;
  g.addColorStop(0, 'rgba(255,226,160,0)'); g.addColorStop(0.3, `rgba(255,226,160,${a})`);
  g.addColorStop(0.7, `rgba(255,226,160,${a})`); g.addColorStop(1, 'rgba(255,226,160,0)');
  L.fillStyle = g; L.fillRect(-b.width / 2, -len, b.width, len);
  L.globalCompositeOperation = 'destination-in';              // thin out along its length, strongest at the top
  const fade = L.createLinearGradient(0, -len, 0, 0);
  fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(0.6, 'rgba(0,0,0,0.6)'); fade.addColorStop(1, 'rgba(0,0,0,0.3)');
  L.fillStyle = fade; L.fillRect(-b.width / 2 - 2, -len - 2, b.width + 4, len + 4);
  L.restore();

  // Where it lands: the shaft cut by a flat surface is a sheared strip, wider than the shaft (width / cos),
  // with feathered ends. Nothing round about it.
  const patch = (y: number) => {
    const w = b.width / Math.cos(b.angle), h = 14;
    L.save();
    L.translate(beamXAt(b, y, floorY) - screen.x + 300, y - screen.y + 30);
    L.transform(1, 0, t, 1, 0, 0);
    const gx = L.createLinearGradient(-w / 2, 0, w / 2, 0);
    const c = (al: number) => `rgba(255,222,150,${al * b.strength})`;
    gx.addColorStop(0, c(0)); gx.addColorStop(0.18, c(0.34)); gx.addColorStop(0.82, c(0.34)); gx.addColorStop(1, c(0));
    L.fillStyle = gx; L.fillRect(-w / 2, -h, w, h);
    L.globalCompositeOperation = 'destination-in';
    const gy = L.createLinearGradient(0, -h, 0, 0);
    gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.6, 'rgba(0,0,0,0.8)'); gy.addColorStop(1, 'rgba(0,0,0,1)');
    L.fillStyle = gy; L.fillRect(-w / 2 - 2, -h - 2, w + 4, h + 4);
    L.restore();
  };
  // patches are composited separately so the shaft's mask does not cut them
  ctx.drawImage(lightBuf, screen.x - 300, screen.y - 30, W / k, H / k);
  L.setTransform(k, 0, 0, k, 0, 0); L.clearRect(0, 0, W / k, H / k);
  patch(floorY);
  if (f?.visible && f.standingOn !== null && f.standingOn !== 'floor') patch(f.pos.y);
  ctx.drawImage(lightBuf, screen.x - 300, screen.y - 30, W / k, H / k);
}

/** Contact shadow under her paws, plus a faint long shadow from the sun's height. */
export function drawShadows(ctx: CanvasRenderingContext2D, f: Frame, clock: number) {
  const gy = f.groundY;
  const h = Math.max(0, gy - f.pos.y);
  const wide = WIDE.has(f.pose) ? 1.45 : 1;
  const rx = (35 * wide) / (1 + h / 160);
  softEllipse(ctx, f.pos.x, gy - 1, rx, rx * 0.26, '10,12,24', 0.34 / (1 + h / 90));
  if (clock >= 6 && clock < 20) {
    const k = Math.min(1, Math.abs(clock - 12.5) / 6.5);      // 0 at noon, 1 at sunrise and sunset
    const dir = clock < 12.5 ? -1 : 1;                        // sun in the east in the morning: shadow falls west
    const reach = 32 * wide * (0.5 + 2.6 * k);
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
  else if (phase === 'dawn') rim = { rgb: '178,214,255', alpha: 0.3, dx: -1.2, dy: 0 };
  else if (phase === 'golden') wash = 'rgba(255,190,110,0.10)';
  if (warm > 0.02) {
    wash = `rgba(255,196,120,${0.12 * warm})`;
    rim = { rgb: '255,176,72', alpha: 0.4 * Math.min(1, warm * 1.4), dx: 1.2, dy: 0.8 }; // the light comes from the upper left
  }
  return { wash, rim, opacity };
}
