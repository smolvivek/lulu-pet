// Sprite renderer.
//  - Poses (sit, groom, loaf, sleep, pounce, jump): single Gemini-drawn images in public/sprites/poses.
//  - Walk: Gemini-drawn 8-frame sheet (4x2) in public/sprites/walk2.png, anchored at bottom-centre.
// Everything faces right and is mirrored for left.
import type { Frame } from '../engine/types.ts';

const POSE_SCALE = 0.25;                 // pose images are stored at 2x -> screen px per stored px
const WALK = { cw: 245, ch: 208, ax: 123, cols: 4, n: 8 };
const WALK_SCALE = POSE_SCALE * 1.25;    // walk art was drawn smaller than the poses; this matches head size
const CYCLE_PX = 72;                     // screen px per 8-frame walk loop (foot-lock)

const load = (src: string) => { const i = new Image(); i.src = src; return i; };
const walk = load('/sprites/walk2.png');
const POSES = Object.fromEntries(['sit', 'groom', 'loaf', 'sleep', 'pounce', 'jump', 'carried', 'fall', 'land', 'stretch', 'yawn', 'listen'].map((n) => [n, load(`/sprites/poses/${n}.png`)])) as Record<string, HTMLImageElement>;

let phase = 0, lastX: number | null = null, lastT = 0;

function blit(ctx: CanvasRenderingContext2D, i: number) {
  const k = ((i % WALK.n) + WALK.n) % WALK.n;
  ctx.drawImage(walk, (k % WALK.cols) * WALK.cw, Math.floor(k / WALK.cols) * WALK.ch, WALK.cw, WALK.ch,
    -WALK.ax * WALK_SCALE, -WALK.ch * WALK_SCALE, WALK.cw * WALK_SCALE, WALK.ch * WALK_SCALE);
}
/** draw a pose image with its bottom-centre on the feet point */
function pose(ctx: CanvasRenderingContext2D, name: string) {
  const im = POSES[name]; if (!im.complete || !im.naturalWidth) return;
  const w = im.naturalWidth * POSE_SCALE, h = im.naturalHeight * POSE_SCALE;
  ctx.drawImage(im, -w / 2, -h, w, h);
}

export function drawLulu(ctx: CanvasRenderingContext2D, f: Frame, t: number) {
  if (!f.visible || !walk.complete || !walk.naturalWidth) { lastX = null; return; }
  const { x, y } = f.pos, p = f.pose;

  // Advance the gait by distance walked (feet stay planted on the ground). At high speed the cycle rate is
  // capped so the 8 frames never alias into a flicker; the cat then slides a little, which reads as speed.
  const dtF = Math.max(1e-3, Math.min(0.1, t - lastT)); lastT = t;
  if (lastX !== null && Math.abs(x - lastX) < 120) phase += Math.min(Math.abs(x - lastX) / CYCLE_PX, 3.2 * dtF);
  lastX = x;

  ctx.save();
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.translate(x, y);
  ctx.scale(f.facing, 1);
  const breathe = (hz: number, amt: number) => 1 + Math.sin(t * hz) * amt;

  if (p === 'walk' || p === 'trot') {
    if (p === 'trot') ctx.translate(0, -Math.abs(Math.sin(phase * Math.PI * 2)) * 2);
    blit(ctx, Math.floor(phase * WALK.n));
  } else if (p === 'run') {
    ctx.translate(0, -Math.abs(Math.sin(phase * Math.PI * 2)) * 6);   // bounding
    ctx.rotate(0.06);                                                    // leaning into it
    blit(ctx, Math.floor(phase * WALK.n));
  } else if (p === 'pounce') {
    pose(ctx, 'jump');
  } else if (p === 'crouch') {
    pose(ctx, 'pounce');
  } else if (p === 'jump') {
    ctx.rotate(-0.1); pose(ctx, 'jump');
  } else if (p === 'fall') {
    pose(ctx, 'fall');
  } else if (p === 'land') {
    pose(ctx, 'land');
  } else if (p === 'carried') {
    ctx.translate(0, 0); ctx.rotate(Math.sin(t * 4.2) * 0.05); pose(ctx, 'carried');   // dangling, swaying a little
  } else if (p === 'sleep') {
    ctx.scale(1, breathe(1.6, 0.015)); pose(ctx, 'sleep');
  } else if (p === 'lie' || p === 'loaf') {
    ctx.scale(1, breathe(1.8, 0.01)); pose(ctx, 'loaf');
  } else if (p === 'groom') {
    pose(ctx, 'groom');
  } else if (p === 'stretch') {
    pose(ctx, 'stretch');
  } else if (p === 'yawn') {
    pose(ctx, 'yawn');
  } else if (p === 'listen') {
    // vibing: a slow sway and little bounce around her feet (not tied to the beat; we have no tempo data)
    ctx.rotate(Math.sin(t * 5.6) * 0.05);
    ctx.scale(1, 1 + Math.sin(t * 11.2) * 0.02);
    pose(ctx, 'listen');
  } else if (p === 'ear' || p === 'watch') {
    pose(ctx, 'listen');
  } else if (p === 'sit' || p === 'blink' || p === 'tail') {
    ctx.scale(1, breathe(1.8, 0.008)); pose(ctx, 'sit');
  } else { // stand
    ctx.scale(1, breathe(1.8, 0.01));
    blit(ctx, 0);
  }
  ctx.restore();
}
