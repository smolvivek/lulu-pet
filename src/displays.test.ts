import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sideNeighbours, displayAt } from './displays.ts';
import { windowBits } from './sysinfo.ts';

const A = { x: 0, y: 0, w: 1440, h: 900 };

test('side by side displays are neighbours, both ways', () => {
  const all = [A, { x: 1440, y: 0, w: 1920, h: 1080 }];
  assert.deepEqual(sideNeighbours(all, 0), { left: -1, right: 1 });
  assert.deepEqual(sideNeighbours(all, 1), { left: 0, right: -1 });
});
test('a display to the left (negative x), a small vertical offset, three in a row', () => {
  const all = [{ x: -1920, y: -180, w: 1920, h: 1080 }, A, { x: 1440, y: 100, w: 1280, h: 800 }];
  assert.deepEqual(sideNeighbours(all, 1), { left: 0, right: 2 });
  assert.deepEqual(sideNeighbours(all, 0), { left: -1, right: 1 });
});
test('stacked, corner-only, or gapped displays are not neighbours', () => {
  assert.deepEqual(sideNeighbours([A, { x: 0, y: 900, w: 1440, h: 900 }], 0), { left: -1, right: -1 });
  assert.deepEqual(sideNeighbours([A, { x: 1440, y: 880, w: 1440, h: 900 }], 0), { left: -1, right: -1 });
  assert.deepEqual(sideNeighbours([A, { x: 1500, y: 0, w: 1440, h: 900 }], 0), { left: -1, right: -1 });
  assert.deepEqual(sideNeighbours([A], 0), { left: -1, right: -1 });
});
test('displayAt finds the display holding a point, else the nearest', () => {
  const all = [A, { x: 1440, y: 0, w: 1920, h: 1080 }];
  assert.equal(displayAt(all, 100, 100), 0);
  assert.equal(displayAt(all, 2000, 500), 1);
  assert.equal(displayAt(all, -300, 5000), 0);
});

const w = (id: number, owner: string, x: number, y: number, ww: number, h: number) => ({ id, owner, x, y, w: ww, h });
test('with two displays, windows on the other one are ignored and a straddling window is clipped', () => {
  const mon = { x: 1440, y: 0, w: 1920, h: 1080 };
  const raw = [w(1, 'Safari', 200, 200, 900, 600), w(2, 'Notes', 1800, 300, 800, 500), w(3, 'Mail', 1200, 250, 500, 400)];
  const b = windowBits(raw, { x: 1440, y: 25 }, { w: 1920, h: 1055 }, mon);
  assert.deepEqual(b.windows.map((x) => x.id), [2, 3]);
  const mail = b.windows.find((x) => x.id === 3)!;
  assert.equal(mail.x, 0);                     // the half on the next display is cut away
  assert.ok(mail.w >= 200 / 1.5 && mail.w < 500);
});
test('a fullscreen app on the other display does not hide her here', () => {
  const mon = { x: 0, y: 0, w: 1440, h: 900 };
  const raw = [w(1, 'Safari', 1440, 0, 1920, 1080), w(2, 'Notes', 300, 200, 600, 400)];
  assert.equal(windowBits(raw, { x: 0, y: 0 }, { w: 1440, h: 900 }, mon).fullscreenApp, false);
  const second = windowBits(raw, { x: 1440, y: 0 }, { w: 1920, h: 1080 }, { x: 1440, y: 0, w: 1920, h: 1080 });
  assert.equal(second.fullscreenApp, true);
});
