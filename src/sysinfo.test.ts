import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSys, windowBits } from './sysinfo.ts';

const D = { w: 1440, h: 900 };
const w = (id: number, owner: string, x: number, y: number, ww: number, h: number) => ({ id, owner, x, y, w: ww, h });

test('parseSys finds the JSON line among noise', () => {
  const r = parseSys('warning: blah\n{"idle":3.5,"key":0.4,"windows":[]}\n');
  assert.equal(r?.idle, 3.5); assert.equal(r?.key, 0.4);
  assert.equal(parseSys('nothing here'), null);
  assert.equal(parseSys('{broken'), null);
});
test('ignores her own window, the Dock and tiny windows; converts to overlay coordinates', () => {
  const b = windowBits([w(1, 'Lulu', 0, 38, 1440, 800), w(2, 'Dock', 0, 800, 1440, 100), w(3, 'Safari', 300, 200, 800, 500), w(4, 'Notes', 10, 10, 50, 50)], { x: 0, y: 38 }, D);
  assert.deepEqual(b.windows, [{ id: 3, x: 300, y: 162, w: 800, h: 500 }]);
  assert.equal(b.activeWindow, 3);
});
test('a window whose top edge is covered by one in front is not perchable', () => {
  const b = windowBits([w(1, 'A', 100, 100, 600, 500), w(2, 'B', 200, 300, 600, 400)], { x: 0, y: 0 }, D);
  assert.deepEqual(b.windows.map((x) => x.id), [1]);   // B's top edge (y=300) is hidden behind A
  const c = windowBits([w(1, 'A', 100, 100, 300, 200), w(2, 'B', 600, 150, 600, 400)], { x: 0, y: 0 }, D);
  assert.deepEqual(c.windows.map((x) => x.id), [1, 2]); // side by side: both fine
});
test('detects a fullscreen app, but not a maximised window under the menu bar', () => {
  assert.equal(windowBits([w(1, 'Safari', 0, 0, 1440, 900)], { x: 0, y: 0 }, D).fullscreenApp, true);
  assert.equal(windowBits([w(1, 'Safari', 0, 38, 1440, 800)], { x: 0, y: 0 }, D).fullscreenApp, false);
  assert.equal(windowBits([w(1, 'Finder', 0, 0, 1440, 900)], { x: 0, y: 0 }, D).fullscreenApp, false);
});
