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
 * @param display the whole display size (to spot a fullscreen app)
 */
export function windowBits(raw: RawWin[], origin: { x: number; y: number }, display: { w: number; h: number }): Bits {
  const cand = raw.filter((w) =>
    !IGNORE_OWNERS.has(w.owner) && (w.alpha ?? 1) > 0.05 && w.w >= MIN_W && w.h >= MIN_H);
  const fullscreenApp = cand.length > 0 && cand[0]!.owner !== 'Finder' &&
    cand[0]!.x <= 1 && cand[0]!.y <= 1 && cand[0]!.w >= display.w - 2 && cand[0]!.h >= display.h - 2;
  const wins: WinRect[] = cand.map((w) => ({ id: w.id, x: w.x - origin.x, y: w.y - origin.y, w: w.w, h: w.h }));
  // She may only stand on a top edge that nothing in front of it covers, or she would float over another window.
  const perch = wins.filter((win, i) => !wins.slice(0, i).some((f) =>
    f.y <= win.y + 1 && f.y + f.h > win.y + 1 && f.x < win.x + win.w - EDGE && f.x + f.w > win.x + EDGE));
  return { windows: perch, activeWindow: wins[0]?.id ?? null, fullscreenApp };
}
