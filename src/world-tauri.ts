import { getCurrentWindow, cursorPosition } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { World, WinRect } from '../engine/types.ts';
import { parseSys, windowBits } from './sysinfo.ts';
import { freshBreak, tickBreak } from './breaks.ts';

// The real world: a full-area transparent overlay. The cursor is polled globally; music, input idle time,
// typing and the window list come from small macOS snapshots (see src-tauri/src/sys.rs). On other
// platforms those snapshots are empty and she simply behaves without them.
// "See her at..." in the tray menu starts her day from a chosen time; the clock then runs on from there.
let preview: { from: number; at: number } | null = null;
const localClock = () => {
  if (preview) return (preview.from + (performance.now() - preview.at) / 3.6e6) % 24;
  const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
};
listen<string>('lulu-clock', (e) => { preview = e.payload === 'live' ? null : { from: Number(e.payload), at: performance.now() }; }).catch(() => {});

export async function makeTauriWorld(canvas: HTMLCanvasElement) {
  const win = getCurrentWindow();
  const s = { cursor: { x: 0, y: 0 }, last: { x: -1, y: -1 }, lastMove: performance.now() / 1000 };
  let ignoring = true;
  let busy = false;
  await win.setIgnoreCursorEvents(true);
  // The overlay never moves, so its origin and scale are cached and refreshed about once a second
  // (two fewer IPC round trips on each 50 ms cursor poll).
  const geo = { ox: 0, oy: 0, k: 1, at: -1e9 };
  async function refreshGeo() {
    const t = performance.now();
    if (t - geo.at < 1000) return;
    const [o, k] = await Promise.all([win.outerPosition(), win.scaleFactor()]);
    geo.ox = o.x; geo.oy = o.y; geo.k = k; geo.at = t;
  }

  // Music: debounce the raw "audio is going out" signal so notification dings don't count as music.
  const music = { state: 'stopped' as 'stopped' | 'playing', raw: false, rawSince: 0 };
  setInterval(async () => {
    try {
      const raw = await invoke<boolean>('audio_playing');
      const t = performance.now() / 1000;
      if (raw !== music.raw) { music.raw = raw; music.rawSince = t; }
      if (raw && music.state === 'stopped' && t - music.rawSince >= 4) music.state = 'playing';
      if (!raw && music.state === 'playing' && t - music.rawSince >= 6) music.state = 'stopped';
    } catch { /* command unavailable */ }
  }, 2000);

  // Windows, input idle, typing: one snapshot every 3 s.
  const sys = { idleAt: 0, idle: null as number | null, key: 99, windows: [] as WinRect[], active: null as number | null, fullscreen: false };
  setInterval(async () => {
    try {
      const raw = parseSys(await invoke<string>('sys_info'));
      if (!raw) return;
      await refreshGeo();
      const bits = windowBits(raw.windows ?? [], { x: geo.ox / geo.k, y: geo.oy / geo.k }, { w: screen.width, h: screen.height });
      sys.windows = bits.windows; sys.active = bits.activeWindow; sys.fullscreen = bits.fullscreenApp;
      if (typeof raw.idle === 'number') { sys.idle = raw.idle; sys.idleAt = performance.now() / 1000; }
      if (typeof raw.key === 'number') sys.key = raw.key + 0; // seconds since last key press at snapshot time
    } catch { /* keep the previous snapshot */ }
  }, 3000);

  // The TV dashboard (see src-tauri/src/tv.rs): is something playing, and is break buddy switched on?
  const tv = { buddy: false, watching: false, break: freshBreak(), at: performance.now() / 1000 };
  setInterval(async () => {
    try {
      Object.assign(tv, await invoke<{ buddy: boolean; watching: boolean }>('tv_state'));
    } catch { /* command unavailable */ }
    const t = performance.now() / 1000;
    const fresh = sys.idle !== null && t - sys.idleAt < 8;
    const idleSec = fresh ? sys.idle! + (t - sys.idleAt) : t - s.lastMove;
    // A long gap between ticks means the computer was asleep: that was a break.
    const dt = t - tv.at; tv.at = t;
    tv.break = dt > 60 ? freshBreak() : tickBreak(tv.break, { dt, idleSec, enabled: tv.buddy, watchingTv: tv.watching });
  }, 5000);

  return {
    /** She was clicked: if she was asking for a break, put the TV on. */
    clicked() {
      if (tv.break.nudging === null) return;
      tv.break = freshBreak();
      invoke('tv_break').catch(() => {});
    },
    async poll(hit: (x: number, y: number) => boolean) {
      if (busy) return; busy = true;
      try {
        await refreshGeo();
        const p = await cursorPosition();
        s.cursor = { x: (p.x - geo.ox) / geo.k, y: (p.y - geo.oy) / geo.k };
        const t = performance.now() / 1000;
        if (Math.abs(s.cursor.x - s.last.x) > 2 || Math.abs(s.cursor.y - s.last.y) > 2) { s.lastMove = t; s.last = { ...s.cursor }; }
        const over = hit(s.cursor.x, s.cursor.y);
        if (over === ignoring) { ignoring = !over; await win.setIgnoreCursorEvents(ignoring); }
      } finally { busy = false; }
    },
    world(): World {
      const t = performance.now() / 1000;
      const cursorIdle = t - s.lastMove;
      // True input idle (keyboard included) when the snapshot is fresh; otherwise fall back to the cursor.
      const fresh = sys.idle !== null && t - sys.idleAt < 8;
      const userIdle = fresh ? sys.idle! + (t - sys.idleAt) : cursorIdle;
      return {
        t, screen: { x: 0, y: 0, w: innerWidth, h: innerHeight }, windows: sys.windows, activeWindow: sys.active, noGo: [],
        cursor: s.cursor, cursorIdleSec: cursorIdle, userIdleSec: userIdle, typing: fresh && sys.key < 2.5, // key pressed within the last ~3 s snapshot
        hour: Math.floor(localClock()), clock: localClock(),
        music: music.state, trackChangedAt: 0, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        presenting: false, fullscreenApp: sys.fullscreen,
        watchingTv: tv.watching, breakNudge: tv.break.nudging !== null,
      } as World;
    },
  };
}
