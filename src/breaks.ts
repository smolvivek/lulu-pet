// Break buddy: decides when Lulu should come and suggest a break. Pure, so it can be tested.

export const WORK_SECONDS = 50 * 60;
/** Away from the computer this long counts as a break already taken. */
export const REST_SECONDS = 5 * 60;
/** If ignored this long she gives up, and the clock starts again. */
export const NUDGE_SECONDS = 3 * 60;

export interface BreakState { worked: number; nudging: number | null }
export const freshBreak = (): BreakState => ({ worked: 0, nudging: null });

export interface BreakTick { dt: number; idleSec: number; enabled: boolean; watchingTv: boolean }

export function tickBreak(s: BreakState, { dt, idleSec, enabled, watchingTv }: BreakTick): BreakState {
  if (!enabled || watchingTv || idleSec >= REST_SECONDS) return freshBreak();
  if (s.nudging !== null) return s.nudging + dt >= NUDGE_SECONDS ? freshBreak() : { ...s, nudging: s.nudging + dt };
  // Short pauses neither count as work nor reset it.
  const worked = s.worked + (idleSec < 120 ? dt : 0);
  return worked >= WORK_SECONDS ? { worked, nudging: 0 } : { worked, nudging: null };
}
