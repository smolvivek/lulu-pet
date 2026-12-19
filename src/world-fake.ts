import type { World } from '../engine/types.ts';
const PRESETS = [5.75, 9.5, 13.42, 16.83, 19, 22.5];
// Browser harness (npm run dev). Keys: m music, t tv, b break nudge, h night, c step through the time of day,
// l yarn mode (15 s), r rain, f focus timer on/off, g focus finished, e eye-rest due, k low battery, d dragging a file,
// n next month (seasons), o trophy allowed, y flow, w two fake windows, a toss the active window, and #debug for state.
export function makeFakeWorld(canvas: HTMLCanvasElement) {
  const s = {
    cursor: { x: 0, y: 0 }, lastMove: 0, lastAct: 0, typing: false, music: false, tv: false, nudge: false, fakeHour: -1, preset: -1,
    ball: null as null | { x: number; y: number }, laserUntil: 0, rain: false, fly: false, focus: null as null | 'running' | 'done', eye: false, low: false,
    drag: false, month: new Date().getMonth(), trophy: false, flow: false, windows: false, active: 1,
  };
  const now = () => performance.now() / 1000;
  // pointer events cover mouse, finger and pencil; she watches whichever is moving
for (const ev of ['pointermove', 'pointerdown']) addEventListener(ev, (e) => { const p = e as PointerEvent; s.cursor = { x: p.clientX, y: p.clientY }; s.lastMove = s.lastAct = now(); });
  addEventListener('keydown', (e) => {
    s.lastAct = now();
    const k = e.key;
    if (k === 'm') s.music = !s.music; if (k === 't') s.tv = !s.tv; if (k === 'b') s.nudge = !s.nudge; if (k === 'h') s.fakeHour = s.fakeHour < 0 ? 2 : -1;
    // c: step through times of day (5:45 dawn, 9:30 nap, 13:25 sunbeam, 16:50 golden hour, 19:00 evening, 22:30 night)
    if (k === 'c') { s.preset = (s.preset + 1) % PRESETS.length; s.fakeHour = PRESETS[s.preset]!; }
    if (k === 'l') s.laserUntil = now() + 15;
    if (k === 'r') s.rain = !s.rain;
    if (k === 'i') s.fly = !s.fly;
    if (k === 'f') s.focus = s.focus === 'running' ? null : 'running';
    if (k === 'g') { s.focus = 'done'; setTimeout(() => { if (s.focus === 'done') s.focus = null; }, 6000); }
    if (k === 'e') s.eye = !s.eye;
    if (k === 'k') s.low = !s.low;
    if (k === 'd') s.drag = !s.drag;
    if (k === 'n') s.month = (s.month + 1) % 12;
    if (k === 'o') s.trophy = !s.trophy;
    if (k === 'y') s.flow = !s.flow;
    if (k === 'w') s.windows = !s.windows;
    if (k === 'a') s.active = s.active === 1 ? 2 : 1;
  });
  return {
    state: s,
    world(): World {
      const t = now();
      const d = new Date();
      const clock = s.fakeHour >= 0 ? s.fakeHour : d.getHours() + d.getMinutes() / 60;
      const hour = Math.floor(clock);
      const W = innerWidth, H = innerHeight;
      const floorH = Math.max(64, Math.round(H * 0.12));   // the wooden floor strip at the bottom; she walks on its top edge
      const windows = s.windows ? [
        { id: 1, x: W * 0.08, y: H * 0.42, w: W * 0.5, h: H * 0.38 },
        { id: 2, x: W * 0.52, y: H * 0.3, w: W * 0.4, h: H * 0.4 },
      ] : [];
      return {
        t, screen: { x: 0, y: 0, w: W, h: H - floorH }, windows, activeWindow: s.windows ? s.active : null, noGo: [],
        cursor: s.cursor, cursorIdleSec: t - s.lastMove, userIdleSec: t - s.lastAct, typing: false, hour, clock,
        music: s.music ? 'playing' : 'stopped', trackChangedAt: 0, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        presenting: false, fullscreenApp: false, watchingTv: s.tv, breakNudge: s.nudge,
        month: s.month, lowBattery: s.low, laser: t < s.laserUntil, rain: s.rain, fireflies: s.fly, focus: s.focus, eyeRest: s.eye, flow: s.flow,
        dragging: s.drag, trophyOk: s.trophy,
      } as World;
    },
  };
}
