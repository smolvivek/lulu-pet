import type { World } from '../engine/types.ts';
const PRESETS = [5.75, 9.5, 13.42, 16.83, 19, 22.5];
export function makeFakeWorld(canvas: HTMLCanvasElement) {
  const s = { cursor: { x: 0, y: 0 }, lastMove: 0, lastAct: 0, typing: false, music: false, tv: false, nudge: false, fakeHour: -1, preset: -1, ball: null as null | { x: number; y: number } };
  const now = () => performance.now() / 1000;
  addEventListener('mousemove', (e) => { s.cursor = { x: e.clientX, y: e.clientY }; s.lastMove = s.lastAct = now(); });
  addEventListener('keydown', (e) => { s.lastAct = now(); if (e.key === 'm') s.music = !s.music; if (e.key === 't') s.tv = !s.tv; if (e.key === 'b') s.nudge = !s.nudge; if (e.key === 'h') s.fakeHour = s.fakeHour < 0 ? 2 : -1;
    // c: step through times of day (5:45 dawn, 9:30 nap, 13:25 sunbeam, 16:50 golden hour, 19:00 evening, 22:30 night)
    if (e.key === 'c') { s.preset = (s.preset + 1) % PRESETS.length; s.fakeHour = PRESETS[s.preset]; } });
  return {
    state: s,
    world(): World {
      const t = now();
      const d = new Date();
      const clock = s.fakeHour >= 0 ? s.fakeHour : d.getHours() + d.getMinutes() / 60;
      const hour = Math.floor(clock);
      return {
        t, screen: { x: 0, y: 0, w: innerWidth, h: innerHeight }, windows: [], activeWindow: null, noGo: [],
        cursor: s.cursor, cursorIdleSec: t - s.lastMove, userIdleSec: t - s.lastAct, typing: false, hour, clock,
        music: s.music ? 'playing' : 'stopped', trackChangedAt: 0, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        presenting: false, fullscreenApp: false, watchingTv: s.tv, breakNudge: s.nudge,
      } as World;
    },
  };
}
