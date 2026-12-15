// The light around her: the afternoon sunbeam, contact and sun shadows, and the tint she picks up from the hour.
// Everything is drawn with canvas gradients and transforms; there is no new artwork.
import { beamLanding, beamXAt, phaseOf, sunbeam } from '../engine/clock.ts';
import type { Frame, Rect, WinRect } from '../engine/types.ts';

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
/** A soft shaft of window light that comes down from the upper left and ends on the first ledge it reaches, where it
 *  lays a sheared, feathered patch of light on that surface. Drawn on its own layer so masks touch nothing else. */
export function drawSunbeam(ctx: CanvasRenderingContext2D, clock: number, screen: Rect, f: Frame | null, windows: WinRect[] = []) {
  const b = sunbeam(clock, screen);
  if (!b.active) return;
  const k = ctx.getTransform().a;
  lightBuf ??= document.createElement('canvas');
  const W = Math.round((screen.w + 600) * k), H = Math.round((screen.h + 60) * k);
  if (lightBuf.width !== W || lightBuf.height !== H) { lightBuf.width = W; lightBuf.height = H; }
  const L = lightBuf.getContext('2d')!;
  const ox = screen.x - 300, oy = screen.y - 30;
  const floorY = screen.y + screen.h;
  const land = beamLanding(b, screen, windows);
  const t = Math.tan(b.angle), cos = Math.cos(b.angle);
  const cx = beamXAt(b, land.y, floorY);
  const len = (land.y - screen.y + 60) / cos;
  const clear = () => { L.setTransform(k, 0, 0, k, 0, 0); L.clearRect(0, 0, W / k, H / k); L.globalCompositeOperation = 'source-over'; };

  // the shaft: feathered sides, faint high up, fading out just before the surface so it melts into the patch
  clear();
  L.save();
  L.translate(cx - ox, land.y - oy);
  L.rotate(-b.angle);
  const g = L.createLinearGradient(-b.width / 2, 0, b.width / 2, 0);
  const a = 0.09 * b.strength;
  for (let i = 0; i <= 10; i++) { const u = i / 10, e = Math.min(u, 1 - u) * 2, v = e * e * (3 - 2 * e); g.addColorStop(u, `rgba(255,226,160,${a * v})`); }
  L.fillStyle = g; L.fillRect(-b.width / 2, -len, b.width, len);
  L.globalCompositeOperation = 'destination-in';
  const fade = L.createLinearGradient(0, -len, 0, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0.15)'); fade.addColorStop(0.45, 'rgba(0,0,0,1)'); fade.addColorStop(0.9, 'rgba(0,0,0,0.75)'); fade.addColorStop(1, 'rgba(0,0,0,0.35)');
  L.fillStyle = fade; L.fillRect(-b.width / 2 - 2, -len - 2, b.width + 4, len + 4);
  L.restore();
  ctx.drawImage(lightBuf, ox, oy, W / k, H / k);

  // the patch on the surface: the shaft cut by a flat top is a sheared strip, wider than the shaft (width / cos)
  clear();
  const w = b.width / cos, h = 16;
  L.save();
  L.beginPath(); L.rect(land.lo - ox, land.y - h - oy - 2, land.hi - land.lo, h + 6); L.clip();
  L.translate(cx - ox, land.y - oy);
  L.transform(1, 0, t, 1, 0, 0);
  const gx = L.createLinearGradient(-w / 2, 0, w / 2, 0);
  const c = (al: number) => `rgba(255,224,150,${al * b.strength})`;
  for (let i = 0; i <= 10; i++) { const u = i / 10, e = Math.min(1, Math.min(u, 1 - u) * 3), v = e * e * (3 - 2 * e); gx.addColorStop(u, c(0.26 * v)); }
  L.fillStyle = gx; L.fillRect(-w / 2, -h, w, h);
  L.globalCompositeOperation = 'destination-in';
  const gy = L.createLinearGradient(0, -h, 0, 0);
  gy.addColorStop(0, 'rgba(0,0,0,0)'); gy.addColorStop(0.7, 'rgba(0,0,0,0.85)'); gy.addColorStop(1, 'rgba(0,0,0,1)');
  L.fillStyle = gy; L.fillRect(-w / 2 - 2, -h - 2, w + 4, h + 4);
  L.globalCompositeOperation = 'source-over';           // a bright line along the edge itself, where the light actually lies
  const gl = L.createLinearGradient(-w / 2, 0, w / 2, 0);
  const l2 = (al: number) => `rgba(255,236,190,${al * b.strength})`;
  for (let i = 0; i <= 10; i++) { const u = i / 10, e = Math.min(1, Math.min(u, 1 - u) * 2.5), v = e * e * (3 - 2 * e); gl.addColorStop(u, l2(0.35 * v)); }
  L.fillStyle = gl; L.fillRect(-w / 2, -2, w, 2);
  L.restore();
  ctx.drawImage(lightBuf, ox, oy, W / k, H / k);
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

/** Sunlight pooled around her while she sits in the beam: a warm bloom behind her and a bright spot on the surface. */
export function drawSunGlow(ctx: CanvasRenderingContext2D, f: Frame, glow: number) {
  if (glow < 0.02) return;
  const wide = WIDE.has(f.pose) ? 1.4 : 1;
  softEllipse(ctx, f.pos.x, f.groundY - 2, 70 * wide, 10, '255,226,150', 0.22 * glow);
  softEllipse(ctx, f.pos.x, f.pos.y - 36, 62 * wide, 54, '255,214,130', 0.07 * glow);
}

export interface Light {
  /** colour laid over her sprite (source-atop), or null */
  wash: string | null;
  /** thin lit edge: colour and which way the light falls */
  rim: { rgb: string; alpha: number; dx: number; dy: number } | null;
  opacity: number;
  /** 0..1: how much direct sun is on her (a lift in brightness and a soft halo) */
  glow?: number;
}

export function lightFor(clock: number, warm: number): Light {
  const phase = phaseOf(clock);
  let wash: string | null = null;
  let rim: Light['rim'] = null;
  let opacity = 1;
  if (phase === 'night') { wash = 'rgba(88,96,190,0.24)'; }
  else if (phase === 'dawn') rim = { rgb: '178,214,255', alpha: 0.3, dx: -1.2, dy: 0 };
  else if (phase === 'golden') wash = 'rgba(255,190,110,0.10)';
  if (warm > 0.02) {
    wash = `rgba(255,208,140,${0.09 * warm})`;                                 // sunlit fur goes warm cream
    rim = { rgb: '255,190,90', alpha: 0.32 * warm, dx: 1.2, dy: 0.8 };          // the light comes from the upper left
    return { wash, rim, opacity, glow: warm };
  }
  return { wash, rim, opacity };
}
