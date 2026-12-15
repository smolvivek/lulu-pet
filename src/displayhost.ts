import { displayAt, sideNeighbours, type Box } from './displays.ts';

// The host side of multi-display: where the overlay window is, which displays exist, and moving the overlay to a neighbour.
// Everything the platform provides is passed in, so tests can stand in a fake desktop for it.

export interface Rect { position: { x: number; y: number }; size: { width: number; height: number } }
export interface Mon extends Rect { scaleFactor: number; workArea: Rect }

export interface HostDeps {
  win: {
    unmaximize(): Promise<void>;
    outerPosition(): Promise<{ x: number; y: number }>;
    scaleFactor(): Promise<number>;
    setPosition(p: unknown): Promise<void>;
    setSize(s: unknown): Promise<void>;
  };
  availableMonitors(): Promise<Mon[]>;
  currentMonitor(): Promise<Mon | null>;
  /** Windows reports physical pixels everywhere; macOS reports points. */
  phys: boolean;
  sleep(ms: number): Promise<unknown>;
  now(): number;
  mk: {
    PhysicalPosition: new (x: number, y: number) => unknown;
    PhysicalSize: new (w: number, h: number) => unknown;
    LogicalPosition: new (x: number, y: number) => unknown;
    LogicalSize: new (w: number, h: number) => unknown;
  };
}

export function makeDisplayHost(d: HostDeps) {
  const { win, mk } = d;
  // The overlay's origin and scale are cached and refreshed about once a second (two fewer IPC round trips per cursor poll).
  const geo = { ox: 0, oy: 0, k: 1, at: -1e9 };
  async function refreshGeo() {
    const t = d.now();
    if (t - geo.at < 1000) return;
    const [o, k] = await Promise.all([win.outerPosition(), win.scaleFactor()]);
    geo.ox = o.x; geo.oy = o.y; geo.k = k; geo.at = t;
  }

  // There is one transparent overlay, on one display at a time; when she walks off the edge toward a display that touches
  // this one, the overlay is moved there and she steps in from the other side. Only displays side by side count.
  const disp = { mons: [] as Mon[], full: [] as Box[], cur: 0, sides: { left: -1, right: -1 }, sig: '', at: -1e9 };
  const boxOf = (m: Mon, r: Rect): Box => {
    const k = d.phys ? geo.k : m.scaleFactor;
    return { x: r.position.x / k, y: r.position.y / k, w: r.size.width / k, h: r.size.height / k };
  };

  async function place(i: number): Promise<boolean> {
    const m = disp.mons[i]; if (!m) return false;
    try {
      await win.unmaximize().catch(() => {});                         // a maximised window will not be moved
      const p = m.workArea.position, z = m.workArea.size;
      if (d.phys) {
        await win.setPosition(new mk.PhysicalPosition(p.x, p.y));
        await d.sleep(120);                                           // let the window adopt the new display's scale first
        await win.setSize(new mk.PhysicalSize(z.width, z.height));
        await win.setPosition(new mk.PhysicalPosition(p.x, p.y));
      } else {
        const k = m.scaleFactor;                                      // points do not depend on the display's scale
        await win.setPosition(new mk.LogicalPosition(p.x / k, p.y / k));
        await win.setSize(new mk.LogicalSize(z.width / k, z.height / k));
      }
      await d.sleep(80);
      geo.at = -1e9; disp.at = -1e9;
      await refreshGeo(); await refreshDisplays();
      return disp.cur === i;
    } catch { return false; }
  }

  async function refreshDisplays() {
    const t = d.now();
    if (t - disp.at < 3000) return;
    disp.at = t;
    const mons = await d.availableMonitors();
    const cm = await d.currentMonitor();
    const sig = mons.map((m) => `${m.position.x},${m.position.y},${m.size.width},${m.size.height}`).join('|');
    disp.mons = mons;
    disp.full = mons.map((m) => boxOf(m, m));
    let cur = cm ? mons.findIndex((m) => m.position.x === cm.position.x && m.position.y === cm.position.y) : -1;
    if (cur < 0) cur = Math.max(0, displayAt(disp.full, geo.ox / geo.k, geo.oy / geo.k));
    disp.cur = cur;
    disp.sides = mons.length > 1 ? sideNeighbours(disp.full, cur) : { left: -1, right: -1 };
    // A display was plugged in or taken away while she was running: refit the overlay to the one it is on.
    if (disp.sig && sig !== disp.sig && mons[cur]) { disp.sig = sig; await place(cur); return; }
    disp.sig = sig;
  }

  /** She walked off the left (-1) or right (1) edge: move the overlay to the display on that side. False when that fails. */
  async function crossTo(side: 1 | -1): Promise<boolean> {
    await refreshDisplays().catch(() => {});
    const i = side < 0 ? disp.sides.left : disp.sides.right;
    return i >= 0 ? place(i) : false;
  }

  return { geo, disp, refreshGeo, refreshDisplays, place, crossTo };
}
