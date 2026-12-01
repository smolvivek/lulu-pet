import type { World } from '../engine/types.ts';
export function makeFakeWorld(canvas: HTMLCanvasElement) {
  const s = { cursor: { x: 0, y: 0 }, lastMove: 0, lastAct: 0, typing: false, music: false, fakeHour: -1, ball: null as null | { x: number; y: number } };
  const now = () => performance.now() / 1000;
  addEventListener('mousemove', (e) => { s.cursor = { x: e.clientX, y: e.clientY }; s.lastMove = s.lastAct = now(); });
  addEventListener('keydown', (e) => { s.lastAct = now(); if (e.key === 'm') s.music = !s.music; if (e.key === 'h') s.fakeHour = s.fakeHour < 0 ? 2 : -1; });
  return {
    state: s,
    world(): World {
      const t = now();
      const hour = s.fakeHour >= 0 ? s.fakeHour : new Date().getHours();
      return {
        t, screen: { x: 0, y: 0, w: innerWidth, h: innerHeight }, windows: [], activeWindow: null, noGo: [],
        cursor: s.cursor, cursorIdleSec: t - s.lastMove, userIdleSec: t - s.lastAct, typing: false, hour,
        music: s.music ? 'playing' : 'stopped', trackChangedAt: 0, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        presenting: false, fullscreenApp: false,
      } as World;
    },
  };
}
