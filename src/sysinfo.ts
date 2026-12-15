// Turns the raw macOS snapshot (window list + input idle times) into what the engine needs.
// Pure functions, unit-tested; the snapshot itself comes from the Rust `sys_info` command.
import type { WinRect } from '../engine/types.ts';

export interface RawWin { id: number; owner: string; x: number; y: number; w: number; h: number; alpha?: number }
export interface SysRaw { idle?: number; key?: number; windows?: RawWin[] }

const IGNORE_OWNERS = new Set(['Lulu', 'lulu', 'Window Server', 'Dock', 'Control Center', 'Notification Center', 'Spotlight', 'Finder-desktop']);
const MIN_W = 200, MIN_H = 100, EDGE = 20;

/** The script prints one JSON object; tolerate noise around it. */
export function parseSys(text: string): SysRaw | null {
  for (const line of text.split('\n').reverse()) {
    const l = line.trim();
    if (!l.startsWith('{')) continue;
    try { return JSON.parse(l) as SysRaw; } catch { /* keep looking */ }
  }
  return null;
}

export interface Bits { windows: WinRect[]; activeWindow: number | null; fullscreenApp: boolean }

/**
 * @param raw windows front-to-back, in global screen points
 * @param origin where the overlay's top-left sits in those same points
 * @param display the overlay's size, i.e. the display's usable area (to spot a fullscreen app)
 * @param monitor the whole display this overlay sits on, in the same global points; leave out with one display
 */
export function windowBits(raw: RawWin[], origin: { x: number; y: number }, display: { w: number; h: number }, monitor?: { x: number; y: number; w: number; h: number }): Bits {
  const cand = raw.filter((w) =>
    !IGNORE_OWNERS.has(w.owner) && (w.alpha ?? 1) > 0.05 && w.w >= MIN_W && w.h >= MIN_H);
  // With several displays, only what sits on this one counts (a window's centre decides), and a fullscreen app on
  // another display must not hide her here.
  const here = monitor ? cand.filter((w) => w.x + w.w / 2 >= monitor.x && w.x + w.w / 2 < monitor.x + monitor.w && w.y + w.h / 2 >= monitor.y && w.y + w.h / 2 < monitor.y + monitor.h) : cand;
  const top = here[0];
  const mx = monitor?.x ?? 0, my = monitor?.y ?? 0;
  const fullscreenApp = !!top && top.owner !== 'Finder' &&
    top.x <= mx + 1 && top.y <= my + 1 && top.w >= display.w - 2 && top.h >= display.h - 2;
  // Windows are clipped to this display: a window half on the next display offers only the half she can reach.
  const wins: WinRect[] = [];
  for (const w of here) {
    const x = w.x - origin.x, y = w.y - origin.y;
    const x0 = Math.max(0, x), x1 = Math.min(display.w, x + w.w);
    if (monitor && x1 - x0 < MIN_W / 1.5) continue;
    wins.push({ id: w.id, x: monitor ? x0 : x, y, w: monitor ? x1 - x0 : w.w, h: w.h });
  }
  // She may only stand on a top edge that nothing in front of it covers, or she would float over another window.
  const perch = wins.filter((win, i) => !wins.slice(0, i).some((f) =>
    f.y <= win.y + 1 && f.y + f.h > win.y + 1 && f.x < win.x + win.w - EDGE && f.x + f.w > win.x + EDGE));
  return { windows: perch, activeWindow: wins[0]?.id ?? null, fullscreenApp };
}
