import { getCurrentWindow, cursorPosition, availableMonitors, currentMonitor, PhysicalPosition, PhysicalSize, LogicalPosition, LogicalSize } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { World, WinRect } from '../engine/types.ts';
import { parseSys, windowBits } from './sysinfo.ts';
import { freshBreak, tickBreak } from './breaks.ts';
import { makeDisplayHost } from './displayhost.ts';

// Windows reports physical pixels everywhere; macOS reports points. Display rectangles are put in the same units as the window list.
const PHYS = /Windows/i.test(navigator.userAgent);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The real world: a full-area transparent overlay. The cursor is polled globally; music, input idle time,
// typing and the window list come from small macOS snapshots (see src-tauri/src/sys.rs). On other
// platforms those snapshots are empty and she simply behaves without them.
// "See her at..." in the tray menu starts her day from a chosen time; the clock then runs on from there.
let preview: { from: number; at: number } | null = null;
const localClock = () => {
  if (preview) return (preview.from + (performance.now() - preview.at) / 3.6e6) % 24;
  const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
};

// Tray: yarn mode (15 s), rainy-day mood, focus timer, eye-rest mirror.
const mode = { laserUntil: 0, rain: false, fireflies: false, focusEnd: 0, focusDoneUntil: 0, eyeOn: true };
listen('lulu-laser', () => { mode.laserUntil = performance.now() / 1000 + 15; }).catch(() => {});
listen<boolean>('lulu-rain', (e) => { mode.rain = !!e.payload; }).catch(() => {});
listen<boolean>('lulu-fireflies', (e) => { mode.fireflies = !!e.payload; }).catch(() => {});
listen<boolean>('lulu-eye', (e) => { mode.eyeOn = !!e.payload; }).catch(() => {});
listen<number>('lulu-focus', (e) => { mode.focusEnd = e.payload > 0 ? performance.now() / 1000 + e.payload * 60 : 0; mode.focusDoneUntil = 0; }).catch(() => {});
const TROPHY_EVERY = 3 * 24 * 3600 * 1000;

listen<string>('lulu-clock', (e) => { preview = e.payload === 'live' ? null : { from: Number(e.payload), at: performance.now() }; }).catch(() => {});

export async function makeTauriWorld(canvas: HTMLCanvasElement) {
  const win = getCurrentWindow();
  const s = { cursor: { x: 0, y: 0 }, last: { x: -1, y: -1 }, lastMove: performance.now() / 1000 };
  let ignoring = true;
  let busy = false;
  await win.setIgnoreCursorEvents(true);
  // Overlay geometry and the display handling live in displayhost.ts (so they can be tested against fake monitors).
  const host = makeDisplayHost({
    win, availableMonitors, currentMonitor, phys: PHYS, sleep, now: () => performance.now(),
    mk: { PhysicalPosition, PhysicalSize, LogicalPosition, LogicalSize },
  });
  const { geo, disp, refreshGeo, refreshDisplays } = host;
  refreshDisplays().catch(() => {});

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
  const sys = { idleAt: 0, idle: null as number | null, key: 99, windows: [] as WinRect[], active: null as number | null, fullscreen: false, switches: [] as number[] };
  setInterval(async () => {
    try {
      const raw = parseSys(await invoke<string>('sys_info'));
      if (!raw) return;
      await refreshGeo();
      await refreshDisplays().catch(() => {});
      // Windows reports physical pixels; macOS already reports points.
      const rawWins = (raw as { physical?: boolean }).physical ? (raw.windows ?? []).map((w) => ({ ...w, x: w.x / geo.k, y: w.y / geo.k, w: w.w / geo.k, h: w.h / geo.k })) : raw.windows ?? [];
      const bits = windowBits(rawWins, { x: geo.ox / geo.k, y: geo.oy / geo.k }, { w: screen.width, h: screen.height }, disp.mons.length > 1 ? disp.full[disp.cur] : undefined);
      if (bits.activeWindow !== sys.active && sys.active !== null) sys.switches.push(performance.now() / 1000);
      sys.windows = bits.windows; sys.active = bits.activeWindow; sys.fullscreen = bits.fullscreenApp;
      if (typeof raw.idle === 'number') { sys.idle = raw.idle; sys.idleAt = performance.now() / 1000; }
      if (typeof raw.key === 'number') sys.key = raw.key + 0; // seconds since last key press at snapshot time
    } catch { /* keep the previous snapshot */ }
  }, 250);

  // The TV dashboard (see src-tauri/src/tv.rs): is something playing, and is break buddy switched on?
  // Battery (every 30 s), and the wellbeing clocks: continuous work, steady flow, eye-rest.
  const bat = { low: false };
  const pollBattery = async () => {
    try { const j = await invoke<string>('battery'); if (!j) { bat.low = false; return; } const b = JSON.parse(j) as { pct: number; ac: boolean }; bat.low = b.pct < 20 && !b.ac; } catch { /* no battery */ }
  };
  pollBattery(); setInterval(pollBattery, 30000);
  const well = { work: 0, flow: 0, at: performance.now() / 1000, eyeShown: false, trophyShown: false };
  setInterval(() => {
    const t = performance.now() / 1000, dt = Math.min(10, t - well.at); well.at = t;
    const fresh = sys.idle !== null && t - sys.idleAt < 8;
    const idle = fresh ? sys.idle! + (t - sys.idleAt) : t - s.lastMove;
    if (dt > 60 || idle >= 120) { well.work = 0; well.flow = 0; well.eyeShown = false; return; }
    well.work += dt;
    sys.switches = sys.switches.filter((x) => t - x < 300);
    // Window-thrashing (8+ switches in 5 minutes) breaks a steady stretch.
    well.flow = sys.switches.length >= 8 ? 0 : well.flow + dt;
    if (mode.focusEnd > 0 && t >= mode.focusEnd) { mode.focusEnd = 0; mode.focusDoneUntil = t + 6; }
  }, 2000);

  // Something dragged over her: the button is down, it went down away from her, and the pointer has travelled.
  const drag = { down: false, from: null as { x: number; y: number } | null, onHer: false };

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
    /** She walked off the left (-1) or right (1) edge: move the overlay to the display on that side. False when that fails. */
    async crossTo(side: 1 | -1): Promise<boolean> {
      return host.crossTo(side);
    },
    eyeRestShown() { well.eyeShown = true; well.work = 0; },
    trophyShown() { try { localStorage.setItem('lulu.trophyAt', String(Date.now())); } catch { /* private mode */ } },
    async poll(hit: (x: number, y: number) => boolean) {
      if (busy) return; busy = true;
      try {
        await refreshGeo();
        const p = await cursorPosition();
        s.cursor = { x: (p.x - geo.ox) / geo.k, y: (p.y - geo.oy) / geo.k };
        const t = performance.now() / 1000;
        if (Math.abs(s.cursor.x - s.last.x) > 2 || Math.abs(s.cursor.y - s.last.y) > 2) { s.lastMove = t; s.last = { ...s.cursor }; }
        const down = await invoke<boolean>('mouse_down').catch(() => false);
        if (down && !drag.down) { drag.from = { ...s.cursor }; drag.onHer = hit(s.cursor.x, s.cursor.y); }
        if (!down) drag.from = null;
        drag.down = down;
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
        neighbors: disp.sides.left >= 0 || disp.sides.right >= 0 ? { left: disp.sides.left >= 0, right: disp.sides.right >= 0 } : undefined,
        watchingTv: tv.watching, breakNudge: tv.break.nudging !== null,
        month: new Date().getMonth(), lowBattery: bat.low, laser: t < mode.laserUntil, rain: mode.rain, fireflies: mode.fireflies,
        focus: mode.focusEnd > 0 ? 'running' : t < mode.focusDoneUntil ? 'done' : null,
        eyeRest: mode.eyeOn && well.work >= 45 * 60, flow: well.flow >= 30 * 60,
        dragging: drag.down && !drag.onHer && !!drag.from && Math.hypot(s.cursor.x - drag.from.x, s.cursor.y - drag.from.y) > 24,
        trophyOk: Date.now() - Number((() => { try { return localStorage.getItem('lulu.trophyAt'); } catch { return 0; } })() ?? 0) > TROPHY_EVERY,
      } as World;
    },
  };
}
