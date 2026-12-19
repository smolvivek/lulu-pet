import { Lulu } from '../engine/index.ts';
import type { Frame, Input } from '../engine/types.ts';
import { drawLulu } from './render.ts';
import { drawSunbeam } from './atmosphere.ts';
import { drawProps, drawRain } from './props-draw.ts';
import { drawScene } from './scene.ts';
import { makeFakeWorld } from './world-fake.ts';
import { makeTauriWorld } from './world-tauri.ts';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const isTauri = '__TAURI_INTERNALS__' in window;
if (!isTauri) document.body.classList.add('harness');   // no desktop to live on: she gets a room (see scene.ts)
// Draw at the display's real pixel density so the sprites are crisp on Retina screens.
const dpr = Math.min(2, window.devicePixelRatio || 1);
function fit() {
  canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`;
}
addEventListener('resize', fit); fit();

const lulu = new Lulu({ seed: Date.now() & 0xffff, spawnX: innerWidth * 0.3 });
let last: Frame | null = null;
let slack = 0;   // a fingertip is less exact than a mouse pointer
const nearLulu = (x: number, y: number) => !!last && last.visible && Math.abs(x - last.pos.x) < 72 + slack && y > last.pos.y - 115 - slack && y < last.pos.y + 8 + slack;
const nearTrophy = (x: number, y: number) => { const t = last?.props.find((p) => p.kind === 'trophy'); return !!t && Math.abs(x - t.x) < 24 && y > t.y - 30 && y < t.y + 8; };
const near = (x: number, y: number) => nearLulu(x, y) || nearTrophy(x, y);
if (!isTauri) (window as unknown as { __lulu: () => Frame | null }).__lulu = () => last;   // read-only, for testing in a browser

// Every src/audio/meow-*.{wav,ogg,mp3,m4a} is bundled; drop in more recordings and they just work.
const meowUrls = Object.values(import.meta.glob('./audio/meow-*.{wav,ogg,mp3,m4a}', { eager: true, query: '?url', import: 'default' })) as string[];
const MEOWS = meowUrls.map((u) => { const a = new Audio(u); a.preload = 'auto'; a.volume = 0.5; return a; });
let lastMeow = -1;
function meow() {
  if (!MEOWS.length) return;
  let i; do { i = Math.floor(Math.random() * MEOWS.length); } while (i === lastMeow && MEOWS.length > 1);
  lastMeow = i;
  const a = MEOWS[i]; a.currentTime = 0;
  a.play().catch(() => { /* audio blocked */ });
}

let pending: Input = {};
let crossBusy = false;   // she is off the edge and the overlay is being moved to the next display
// A press only becomes a pick-up once the pointer has moved a few pixels, so a plain click never lifts her.
let pressed: { x: number; y: number } | null = null;
let dragging = false, justDragged = false;
const DRAG_PX = 6;
canvas.addEventListener('pointerdown', (e) => { slack = e.pointerType === 'mouse' ? 0 : 26; justDragged = false; if (nearLulu(e.clientX, e.clientY)) pressed = { x: e.clientX, y: e.clientY }; });
addEventListener('pointermove', (e) => {
  if (pressed && !dragging && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > DRAG_PX) { dragging = true; justDragged = true; pending.pickUp = true; }
});
function release() { if (dragging) pending.drop = true; dragging = false; pressed = null; }
addEventListener('pointerup', release);
addEventListener('pointercancel', release);
addEventListener('blur', release);
canvas.addEventListener('click', (e) => {
  if (justDragged) return;
  if (nearTrophy(e.clientX, e.clientY)) { pending.trophy = true; return; }
  if (nearLulu(e.clientX, e.clientY)) { pending.click = true; tauri?.clicked(); }
});
// Double click or double tap tosses a ball (dblclick does not fire reliably on touch screens, so it is timed by hand).
let lastTap = { t: 0, x: 0, y: 0 };
canvas.addEventListener('click', (e) => {
  if (justDragged) return;
  const t = performance.now();
  if (t - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 44) { pending.ball = { x: e.clientX, y: 0 }; lastTap.t = 0; }
  else lastTap = { t, x: e.clientX, y: e.clientY };
});

const fake = isTauri ? null : makeFakeWorld(canvas);
const tauri = isTauri ? await makeTauriWorld(canvas) : null;
let prev = performance.now();
// Frame pacing: full rate while she moves, a relaxed rate while she sits or sleeps (saves CPU/battery).
const STILL = new Set(['sit', 'loaf', 'lie', 'sleep', 'groom', 'blink', 'ear', 'tail', 'yawn', 'watch', 'stand']);
// Settled poses need only 14 fps (breathing and the drifting light are slow); anything with motion gets the full 60.
const SETTLED = new Set(['sleep', 'loaf', 'lie', 'sit']);
let interval = 1000 / 60;
let prevAction = '', hadTrophy = false;
function frame(now: number) {
  if (now - prev < interval - 2) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
  const world = (fake ?? tauri!).world();
  const f = lulu.step(world, pending, dt); pending = {}; last = f;
  if (f.meow) meow();
  if (f.cross && tauri && !crossBusy) {
    crossBusy = true;
    const side = f.cross;
    tauri.crossTo(side).then((ok) => { if (ok) pending.arrive = (side > 0 ? -1 : 1); else pending.crossFail = true; }, () => { pending.crossFail = true; }).finally(() => { crossBusy = false; });
  }
  if (f.action === 'eyerest' && prevAction !== 'eyerest') tauri?.eyeRestShown();
  if (f.props.some((p) => p.kind === 'trophy') && !hadTrophy) tauri?.trophyShown();
  hadTrophy = f.props.some((p) => p.kind === 'trophy'); prevAction = f.action;
  const lively = f.props.length > 0 || f.rain;           // drifting things need smooth frames
  interval = !f.visible ? 250 : world.lowBattery ? 100 : SETTLED.has(f.pose) && !lively ? 1000 / 14 : STILL.has(f.pose) && !lively ? 1000 / 24 : 1000 / 60;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  const clock = world.clock ?? world.hour;
  if (!isTauri) drawScene(ctx, clock, innerWidth, innerHeight, world.screen.y + world.screen.h);
  if (!isTauri) for (const w of world.windows) {   // browser harness only: show the fake windows she perches on
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.strokeStyle = 'rgba(60,70,90,0.5)'; ctx.lineWidth = 1;
    ctx.fillRect(w.x, w.y, w.w, w.h); ctx.strokeRect(w.x, w.y, w.w, w.h);
  }
  drawSunbeam(ctx, clock, world.screen, f, world.windows);
  drawRain(ctx, f, now / 1000, world.screen.h, world.screen.y);
  drawLulu(ctx, f, now / 1000, clock);
  drawProps(ctx, f, now / 1000);
  if (location.hash === '#debug') { ctx.fillStyle = '#000'; ctx.font = '12px monospace'; ctx.fillText(`${f.pose} / ${f.action} / ${f.mood} on=${f.standingOn} music=${world.music} tv=${!!world.watchingTv} break=${!!world.breakNudge}`, 10, 16); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// Keep catching mouse events while a press or drag is in progress, so the release is never lost.
if (tauri) setInterval(() => tauri.poll((x, y) => pressed !== null || dragging || near(x, y)).catch(() => {}), 50);
