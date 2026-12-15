import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDisplayHost, type Mon } from './displayhost.ts';

// A fake desktop that behaves the way the two platforms do, as far as the host cares:
//  macOS    window positions and sizes are in points; monitor rects come back in physical pixels of that monitor.
//  Windows  everything is physical pixels in one global space, and moving a window to a display of another scale rescales it.

class P { x: number; y: number; constructor(x: number, y: number) { this.x = x; this.y = y; } }
class S { w: number; h: number; constructor(w: number, h: number) { this.w = w; this.h = h; } }
class LP extends P {} class PP extends P {} class LS extends S {} class PS extends S {}

interface Disp { x: number; y: number; w: number; h: number; k: number; bar: number } // points (mac) or physical (win)

function desktop(kind: 'mac' | 'win', displays: Disp[], opts: { stuck?: boolean } = {}) {
  const phys = kind === 'win';
  let clock = 0;
  const win = { x: displays[0].x, y: displays[0].y + displays[0].bar, w: displays[0].w, h: displays[0].h - displays[0].bar, max: false };
  const at = (x: number, y: number) => {
    const i = displays.findIndex((d) => x >= d.x && x < d.x + d.w && y >= d.y && y < d.y + d.h);
    return i < 0 ? 0 : i;
  };
  const scaleHere = () => displays[at(win.x, win.y)].k;
  const mons = (): Mon[] => displays.map((d) => {
    const k = d.k, kk = phys ? 1 : k;            // mac reports physical pixels of each monitor; win reports global physical
    return {
      scaleFactor: k,
      position: { x: d.x * kk, y: d.y * kk },
      size: { width: d.w * kk, height: d.h * kk },
      workArea: { position: { x: d.x * kk, y: (d.y + d.bar) * kk }, size: { width: d.w * kk, height: (d.h - d.bar) * kk } },
    };
  });
  const deps = {
    win: {
      async unmaximize() { win.max = false; },
      async outerPosition() { const k = scaleHere(); return { x: win.x * (phys ? 1 : k), y: win.y * (phys ? 1 : k) }; },
      async scaleFactor() { return scaleHere(); },
      async setPosition(p: P) {
        if (opts.stuck) return;
        const before = scaleHere();
        if (phys) { win.x = p.x; win.y = p.y; const after = scaleHere(); if (after !== before) { win.w *= after / before; win.h *= after / before; } }
        else if (p instanceof LP) { win.x = p.x; win.y = p.y; }
        else { win.x = p.x / before; win.y = p.y / before; }
      },
      async setSize(s: S) {
        if (opts.stuck) return;
        const k = scaleHere();
        if (phys) { if (s instanceof PS) { win.w = s.w; win.h = s.h; } else { win.w = s.w * k; win.h = s.h * k; } }
        else if (s instanceof LS) { win.w = s.w; win.h = s.h; } else { win.w = s.w / k; win.h = s.h / k; }
      },
    },
    availableMonitors: async () => mons(),
    currentMonitor: async () => mons()[at(win.x, win.y)],
    phys,
    sleep: async (ms: number) => { clock += ms; },
    now: () => clock,
    mk: { PhysicalPosition: PP, PhysicalSize: PS, LogicalPosition: LP, LogicalSize: LS },
  };
  return { deps, win, displays, tick: (ms: number) => { clock += ms; }, at };
}

const macDisplays = (): Disp[] => [
  { x: 0, y: 0, w: 1440, h: 900, k: 2, bar: 25 },          // the laptop, Retina
  { x: 1440, y: 0, w: 1920, h: 1080, k: 1, bar: 25 },      // an external monitor to its right
];
const winDisplays = (): Disp[] => [
  { x: 0, y: 0, w: 2400, h: 1350, k: 1.25, bar: 0 },       // the laptop at 125%
  { x: 2400, y: 0, w: 2560, h: 1440, k: 1, bar: 0 },       // an external monitor at 100%
];

for (const kind of ['mac', 'win'] as const) {
  test(`${kind}: the overlay follows her to the display on her right and back, landing exactly on its work area`, async () => {
    const d = desktop(kind, kind === 'mac' ? macDisplays() : winDisplays());
    const h = makeDisplayHost(d.deps as never);
    await h.refreshDisplays(); await h.refreshGeo();
    assert.equal(h.disp.cur, 0);
    assert.deepEqual(h.disp.sides, { left: -1, right: 1 });

    d.tick(5000);
    assert.equal(await h.crossTo(1), true);
    assert.equal(d.at(d.win.x, d.win.y), 1, 'window is on the second display');
    assert.equal(h.disp.cur, 1);
    const t = d.displays[1];
    assert.deepEqual([d.win.x, d.win.y, d.win.w, d.win.h], [t.x, t.y + t.bar, t.w, t.h - t.bar]);
    assert.deepEqual(h.disp.sides, { left: 0, right: -1 });
    assert.equal(h.geo.k, t.k, 'cached scale is the new display\'s');

    d.tick(5000);
    assert.equal(await h.crossTo(-1), true);
    const f = d.displays[0];
    assert.equal(h.disp.cur, 0);
    assert.deepEqual([d.win.x, d.win.y, d.win.w, d.win.h], [f.x, f.y + f.bar, f.w, f.h - f.bar]);
  });

  test(`${kind}: no neighbour, or a window that will not move, reports failure instead of lying`, async () => {
    const solo = desktop(kind, [macDisplays()[0]]);
    const hs = makeDisplayHost(solo.deps as never);
    await hs.refreshDisplays();
    assert.equal(await hs.crossTo(1), false);
    assert.equal(await hs.crossTo(-1), false);

    const stuck = desktop(kind, kind === 'mac' ? macDisplays() : winDisplays(), { stuck: true });
    const hk = makeDisplayHost(stuck.deps as never);
    await hk.refreshDisplays();
    stuck.tick(5000);
    assert.equal(await hk.crossTo(1), false);
    assert.equal(hk.disp.cur, 0);
  });

  test(`${kind}: unplugging the display she is on refits the overlay to what is left`, async () => {
    const dsk = desktop(kind, kind === 'mac' ? macDisplays() : winDisplays());
    const h = makeDisplayHost(dsk.deps as never);
    await h.refreshDisplays(); await h.refreshGeo();
    dsk.tick(5000); await h.crossTo(1);
    // the external monitor is unplugged; the OS drags the window back to the laptop and she is told nothing
    dsk.displays.splice(1, 1);
    dsk.win.x = dsk.displays[0].x; dsk.win.y = dsk.displays[0].y; dsk.win.w = 700; dsk.win.h = 500;
    dsk.tick(5000);
    await h.refreshDisplays();
    const f = dsk.displays[0];
    assert.equal(h.disp.mons.length, 1);
    assert.deepEqual(h.disp.sides, { left: -1, right: -1 });
    assert.deepEqual([dsk.win.x, dsk.win.y, dsk.win.w, dsk.win.h], [f.x, f.y + f.bar, f.w, f.h - f.bar]);
  });
}

test('stacked displays are not neighbours, so she never tries to walk off toward them', async () => {
  const d = desktop('mac', [
    { x: 0, y: 0, w: 1440, h: 900, k: 2, bar: 25 },
    { x: 0, y: 900, w: 1440, h: 900, k: 2, bar: 0 },
  ]);
  const h = makeDisplayHost(d.deps as never);
  await h.refreshDisplays();
  assert.deepEqual(h.disp.sides, { left: -1, right: -1 });
});
