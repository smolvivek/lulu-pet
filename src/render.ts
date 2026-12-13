// Sprite renderer.
// Every pose is a single hand-drawn image from the 22-pose character sheet (public/sprites/v2, described by
// sprites.json). Walk, trot and run alternate between two drawings and add a bob and lean in code; blinks,
// breathing, squash and stretch, and the carry sway are all canvas transforms. Art faces right; left is a mirror.
import type { Frame } from '../engine/types.ts';
import { drawShadows, lightFor } from './atmosphere.ts';
import manifest from './sprites.json';

type Piece = { w: number; h: number; ax: number };
const PIECES = manifest.pieces as Record<string, Piece>;
const POSES = manifest.poses as Record<string, string[]>;
const SCALE = manifest.scale;             // screen px per sheet px
const CYCLE_PX = 62;                       // screen px per two-step gait cycle (about two steps a second at walking pace)

const IMAGES: Record<string, HTMLImageElement> = Object.fromEntries(
  Object.keys(PIECES).map((k) => { const i = new Image(); i.src = `/sprites/v2/${k}.png?v=defringe1`; return [k, i]; }),
);
const ready = () => Object.values(IMAGES).every((i) => i.complete && i.naturalWidth);

const trail: Frame[] = [];
let phase = 0, lastX: number | null = null, lastT = 0;

/** draw one piece with its feet (bottom, anchored at the paws) on the origin */
function piece(ctx: CanvasRenderingContext2D, key: string) {
  const im = IMAGES[key], m = PIECES[key]; if (!im || !m) return;
  ctx.drawImage(im, -m.ax * SCALE, -m.h * SCALE, m.w * SCALE, m.h * SCALE);
}
/** a pose's drawing; `i` picks between the alternating frames of a gait */
function pose(ctx: CanvasRenderingContext2D, name: string, i = 0) {
  const frames = POSES[name] ?? POSES.sit;
  piece(ctx, frames[((i % frames.length) + frames.length) % frames.length]!);
}

/** Advance the gait by distance walked (feet stay planted). At high speed the cycle rate is capped so the
 *  frames never alias into a flicker; she then slides a little, which reads as speed. */
function advanceGait(x: number, t: number) {
  const dtF = Math.max(1e-3, Math.min(0.1, t - lastT)); lastT = t;
  if (lastX !== null && Math.abs(x - lastX) < 120) phase += Math.min(Math.abs(x - lastX) / CYCLE_PX, 2.4 * dtF);
  lastX = x;
}

function drawSprite(ctx: CanvasRenderingContext2D, f: Frame, t: number) {
  const { x, y } = f.pos, p = f.pose, pt = f.poseTime;
  ctx.save();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (f.peek > 0) {
    // Over the ledge: everything below her feet line (the window's top edge) is cut away while she sinks.
    const key = POSES[p]?.[0], m = key ? PIECES[key] : undefined;
    ctx.beginPath(); ctx.rect(x - 400, y - 600, 800, 600); ctx.clip();
    ctx.translate(0, (m ? m.h * SCALE : 90) * 0.35 * f.peek);
  }
  ctx.translate(x, y);
  ctx.scale(f.facing, 1);
  if (f.balance) ctx.rotate(Math.sin(t * 3.2) * 0.052);          // ±3° on a narrow ledge
  if (f.tilt) ctx.rotate(f.tilt * f.facing);                       // head tilt toward the pointer (mirror-corrected)
  const breathe = (hz: number, amt: number) => 1 + Math.sin(t * hz) * amt;
  // Deep sleep: scaleY swings 0.985 to 1.015 on a 4-second sine.
  const deepBreath = 1 + 0.015 * Math.sin((t * Math.PI * 2) / 4);
  // Being stroked: a calm 4 s in, 6 s out.
  const calm = () => { const q = (t % 10) / 10; return 1 + 0.02 * ((q < 0.4 ? 0.5 - 0.5 * Math.cos((Math.PI * q) / 0.4) : 0.5 + 0.5 * Math.cos((Math.PI * (q - 0.4)) / 0.6)) * 2 - 1); };
  const step = Math.floor(phase * 2);
  const bob = Math.abs(Math.sin(phase * Math.PI * 2));

  switch (p) {
    case 'walk':
      if (f.action === 'stalk') ctx.scale(1.03, 0.92);                                                         // low, creeping
      // Only one drawing is a true side-view stride (the other is her standing head-on), so the gait is done in code:
      // a double-step bob, a gentle rock, and a slight stretch on each stride.
      ctx.translate(0, -bob * 2.2); ctx.rotate(Math.sin(phase * Math.PI * 2) * 0.022);
      ctx.scale(1 + Math.sin(phase * Math.PI * 4) * 0.018, 1);
      pose(ctx, 'walk', 0); break;
    case 'trot':
      // one side-view drawing, driven in code: quick double bob, forward lean, a little stretch per stride
      ctx.translate(0, -bob * 3.4); ctx.rotate(0.03 + Math.sin(phase * Math.PI * 2) * 0.02);
      ctx.scale(1 + Math.sin(phase * Math.PI * 4) * 0.022, 1 - Math.sin(phase * Math.PI * 4) * 0.012);
      pose(ctx, 'trot', 0); break;
    case 'run': {
      // the gallop drawing alone (the other frame was a front-on pounce and made the run flicker): gather and extend
      const g = Math.sin(phase * Math.PI * 2);
      ctx.translate(0, -(0.5 + 0.5 * g) * 8); ctx.rotate(0.03 - g * 0.04);
      ctx.scale(1 + g * 0.045, 1 - g * 0.03);
      pose(ctx, 'run', 0); break;
    }
    case 'stand': ctx.scale(1, breathe(1.8, 0.01)); pose(ctx, 'stand'); break;
    case 'crouch': {
      if (f.action === 'brace') { const e = Math.min(1, pt / 0.25); ctx.scale(1 + 0.08 * e, 1 - 0.14 * e); }   // anticipation squash
      else if (f.action === 'skid') ctx.rotate(0.16 * Math.max(0, 1 - pt / 0.2));                             // forward tilt as she brakes
      else if (f.action === 'ambush') {                                                                          // haunch wiggle, building
        const g = Math.min(1, pt / 1.2);
        ctx.translate(Math.sin(t * 17) * 1.6 * g, 0); ctx.rotate(Math.sin(t * 17) * (0.012 + 0.03 * g));
      } else ctx.rotate(Math.sin(t * 14) * 0.015);
      pose(ctx, 'crouch'); break;
    }
    case 'pounce': pose(ctx, 'pounce'); break;
    case 'jump': {
      const stretch = 1 + 0.1 * Math.max(0, 1 - pt / 0.2);                     // springs up off her haunches
      ctx.rotate(f.jumpAngle * 0.9); ctx.scale(1 / Math.sqrt(stretch), stretch); pose(ctx, 'jump'); break;
    }
    case 'fall': ctx.translate(0, -90); ctx.rotate(f.swing * f.facing); ctx.translate(0, 90); pose(ctx, 'fall'); break;
    case 'land': {
      const e = Math.max(0, 1 - pt / 0.35);                                       // impact squash, settling
      ctx.scale(1 + 0.1 * e, 1 - 0.14 * e); pose(ctx, 'land'); break;
    }
    case 'carried': {
      // hang from the scruff: pivot where the cursor holds her
      const PIVOT = 90;
      ctx.translate(0, -PIVOT); ctx.rotate(f.swing * f.facing); ctx.translate(0, PIVOT);
      pose(ctx, 'carried'); break;
    }
    case 'sleep': ctx.scale(1, f.action === 'sleep' ? deepBreath : breathe(1.6, 0.015)); pose(ctx, 'sleep'); break;
    case 'lie': ctx.scale(1, f.petting ? calm() : breathe(1.8, 0.01)); pose(ctx, 'lie'); break;
    case 'loaf': ctx.scale(1, f.petting ? calm() : breathe(1.8, 0.01)); pose(ctx, 'loaf'); break;
    case 'groom': pose(ctx, 'groom'); break;
    case 'stretch': pose(ctx, 'stretch'); break;
    case 'yawn': pose(ctx, 'yawn'); break;
    case 'listen':
      // a slow sway and little bounce around her feet (not tied to the beat; we have no tempo data)
      ctx.rotate(Math.sin(t * 5.6) * 0.04); ctx.scale(1, 1 + Math.sin(t * 11.2) * 0.015); pose(ctx, 'listen'); break;
    case 'ear': ctx.rotate(Math.sin(t * 38) * 0.012 * Math.max(0, 1 - pt / 0.5)); pose(ctx, 'ear'); break;
    case 'watch': ctx.scale(1, breathe(1.8, 0.008)); pose(ctx, 'watch'); break;
    case 'tail': ctx.rotate(Math.sin(t * 9) * 0.012); ctx.scale(1, breathe(1.8, 0.008)); pose(ctx, 'tail'); break;
    case 'blink': {
      // eyes shut only in the middle of the action: open, slow close, hold, open
      const slow = f.action === 'slowblink' || f.action === 'pet-blink';
      ctx.scale(1, breathe(1.8, 0.008));
      pose(ctx, (slow ? pt > 0.4 && pt < 1.7 : pt > 0.2 && pt < 0.85) ? 'blink' : 'sit'); break;
    }
    default: ctx.scale(1, breathe(1.8, 0.008)); pose(ctx, 'sit');
  }
  ctx.restore();
}

// ---------------------------------------------------------------- lighting

const SPAN = 300, FEET_Y = 260;           // offscreen work area (css px) and where her feet sit in it
let off: HTMLCanvasElement | null = null, rim: HTMLCanvasElement | null = null;
function surface(c: HTMLCanvasElement | null, px: number): HTMLCanvasElement {
  c ??= document.createElement('canvas');
  if (c.width !== px) { c.width = px; c.height = px; }
  return c;
}

/** Shadows, then her, then whatever light the hour and the sunbeam put on her. */
export function drawLulu(ctx: CanvasRenderingContext2D, f: Frame, t: number, clock: number) {
  if (!f.visible || !ready()) { lastX = null; trail.length = 0; return; }
  advanceGait(f.pos.x, t);
  if (f.peek < 0.05) drawShadows(ctx, f, clock);
  // Motion trail: two faint afterimages from a few frames back, only at peak zoomies speed.
  trail.push(f); if (trail.length > 12) trail.shift();
  if (f.ghost) {
    for (const [back, alpha] of [[3, 0.12], [6, 0.05]] as const) {
      const g = trail[trail.length - 1 - back];
      if (!g || !g.ghost) continue;
      ctx.save(); ctx.globalAlpha = alpha; drawSprite(ctx, g, t); ctx.restore();
    }
  }
  const L = lightFor(clock, f.warm);
  if (!L.wash && !L.rim && L.opacity === 1) { drawSprite(ctx, f, t); return; }

  // Draw her on a small offscreen canvas so tints only touch her own pixels.
  const k = ctx.getTransform().a;                           // device pixel ratio
  const px = Math.round(SPAN * k);
  off = surface(off, px); rim = surface(rim, px);
  const o = off.getContext('2d')!;
  o.setTransform(k, 0, 0, k, 0, 0); o.clearRect(0, 0, SPAN, SPAN);
  o.globalCompositeOperation = 'source-over';
  drawSprite(o, { ...f, pos: { x: SPAN / 2, y: FEET_Y } }, t);
  if (L.wash) { o.globalCompositeOperation = 'source-atop'; o.fillStyle = L.wash; o.fillRect(0, 0, SPAN, SPAN); }
  if (L.rim) {
    // lit edge = her silhouette minus the same silhouette nudged away from the light
    const r = rim.getContext('2d')!;
    r.setTransform(k, 0, 0, k, 0, 0); r.clearRect(0, 0, SPAN, SPAN);
    r.globalCompositeOperation = 'source-over'; r.drawImage(off, 0, 0, SPAN, SPAN);
    r.globalCompositeOperation = 'destination-out'; r.drawImage(off, L.rim.dx, L.rim.dy, SPAN, SPAN);
    r.globalCompositeOperation = 'source-in'; r.fillStyle = `rgba(${L.rim.rgb},${L.rim.alpha})`; r.fillRect(0, 0, SPAN, SPAN);
    o.globalCompositeOperation = 'source-over'; o.drawImage(rim, 0, 0, SPAN, SPAN);
  }
  ctx.save();
  ctx.globalAlpha = L.opacity;
  ctx.drawImage(off, f.pos.x - SPAN / 2, f.pos.y - FEET_Y, SPAN, SPAN);
  ctx.restore();
}
