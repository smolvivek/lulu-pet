// Time of day: sleep windows, the afternoon sunbeam, and the lighting that goes with them.
// Pure functions of the local clock (fractional hours, 0 <= c < 24), shared by the engine and the renderer.
import type { Rect, WinRect } from './types.ts';

/** Scheduled sleep windows, in local hours. An end past 24 wraps over midnight (22:00 to 01:00). */
export const SLEEP_WINDOWS: ReadonlyArray<readonly [number, number]> = [[8, 12], [14, 17], [22, 25]];
export const WIND_DOWN_HOURS = 10 / 60;

const inSpan = (c: number, a: number, b: number) => (b > 24 ? c >= a || c < b - 24 : c >= a && c < b);

export interface Schedule {
  /** inside a scheduled window: deep sleep */
  inWindow: boolean;
  /** the 10 minutes before a window: no wandering, settle down */
  windDown: boolean;
}

export function schedule(clock: number): Schedule {
  const inWindow = SLEEP_WINDOWS.some(([a, b]) => inSpan(clock, a, b));
  const ahead = (clock + WIND_DOWN_HOURS) % 24;
  const windDown = !inWindow && SLEEP_WINDOWS.some(([a, b]) => inSpan(ahead, a, b));
  return { inWindow, windDown };
}

/** The rare running-about windows: early morning and evening. */
export function zoomiesHour(clock: number): boolean {
  return (clock >= 6 && clock < 8) || (clock >= 18 && clock < 21.5);
}

// ---------------------------------------------------------------- sunbeam

export const BEAM_START = 13;
export const BEAM_END = 16.5;
/** minutes for one patch of light to cross the screen */
export const BEAM_CROSSING_MIN = 40;

export interface Beam {
  active: boolean;
  /** 0..1, fades in and out at both ends of the afternoon and of each crossing */
  strength: number;
  /** x where the shaft meets the floor (the bottom of the usable screen) */
  x: number;
  /** lean from vertical, radians; the light comes from the upper left and travels down and to the right */
  angle: number;
  /** width of the shaft, px */
  width: number;
}

const smooth = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };

export function sunbeam(clock: number, screen: Rect): Beam {
  const off: Beam = { active: false, strength: 0, x: 0, angle: 0.4, width: 0 };
  if (clock < BEAM_START || clock >= BEAM_END) return off;
  const minutes = (clock - BEAM_START) * 60;
  const frac = (minutes % BEAM_CROSSING_MIN) / BEAM_CROSSING_MIN;
  const total = (BEAM_END - BEAM_START) * 60;
  const strength = Math.min(smooth(frac / 0.12), smooth((1 - frac) / 0.12), smooth(minutes / 8), smooth((total - minutes) / 8));
  if (strength <= 0.001) return off;
  return {
    active: true,
    strength,
    x: screen.x + screen.w * (0.12 + 0.76 * frac),
    angle: 0.3 + 0.22 * (minutes / total), // the sun sinks, so the shaft leans a little more as the afternoon goes on
    width: Math.min(340, Math.max(160, screen.w * 0.2)),
  };
}

/** x of the shaft's centre at height y, given the floor's y. */
export function beamXAt(b: Beam, y: number, floorY: number): number {
  return b.x + Math.tan(b.angle) * (y - floorY);
}

/** Where the shaft first lands: the top edge of the first ledge its centre line meets going down, else the floor.
 *  `lo`/`hi` are that surface's horizontal extent, so the patch of light does not spill past a window's corners. */
export function beamLanding(b: Beam, screen: Rect, windows: WinRect[]): { y: number; lo: number; hi: number } {
  const floorY = screen.y + screen.h;
  let best = { y: floorY, lo: screen.x, hi: screen.x + screen.w };
  for (const w of windows) {
    if (w.w < 140 || w.y < screen.y + 60 || w.y > floorY - 80 || w.y >= best.y) continue;
    const x = beamXAt(b, w.y, floorY);
    if (x >= w.x - b.width * 0.3 && x <= w.x + w.w + b.width * 0.3) best = { y: w.y, lo: w.x, hi: w.x + w.w };
  }
  return best;
}

// ---------------------------------------------------------------- light

export type Phase = 'dawn' | 'day' | 'golden' | 'evening' | 'night';

export function phaseOf(clock: number): Phase {
  if (clock >= 22 || clock < 5.5) return 'night';
  if (clock < 8) return 'dawn';
  if (clock < 16.5) return 'day';
  if (clock < 18.5) return 'golden';
  return 'evening';
}
