// Several displays: which one is flush against which, in global points. Pure, unit-tested; the overlay moving itself
// lives in world-tauri.ts.
export interface Box { x: number; y: number; w: number; h: number }

const FLUSH = 4;          // px of slack between two edges that count as touching
const MIN_SHARED = 200;   // px the two displays must share vertically for her to walk straight across

export interface Sides { left: number; right: number }

/** Index (into `all`) of the display that touches `all[cur]` on its left and on its right, or -1.
 *  Displays stacked above or below, or only touching at a corner, are not neighbours she can walk to. */
export function sideNeighbours(all: Box[], cur: number): Sides {
  const me = all[cur];
  const out: Sides = { left: -1, right: -1 };
  if (!me) return out;
  let bestL = 0, bestR = 0;
  all.forEach((d, i) => {
    if (i === cur) return;
    const shared = Math.min(me.y + me.h, d.y + d.h) - Math.max(me.y, d.y);
    if (shared < Math.min(MIN_SHARED, me.h, d.h)) return;
    if (Math.abs(d.x + d.w - me.x) <= FLUSH && shared > bestL) { out.left = i; bestL = shared; }
    if (Math.abs(me.x + me.w - d.x) <= FLUSH && shared > bestR) { out.right = i; bestR = shared; }
  });
  return out;
}

/** Index of the display holding the point, else the nearest by centre. */
export function displayAt(all: Box[], x: number, y: number): number {
  let best = -1, bd = Infinity;
  all.forEach((d, i) => {
    if (x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h) { best = i; bd = -1; return; }
    if (bd < 0) return;
    const dd = Math.hypot(x - (d.x + d.w / 2), y - (d.y + d.h / 2));
    if (dd < bd) { bd = dd; best = i; }
  });
  return best;
}
