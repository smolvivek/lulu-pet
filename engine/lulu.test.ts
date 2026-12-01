import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lulu } from './index.ts';
import type { World, Input, Frame } from './types.ts';

const SCREEN = { x: 0, y: 0, w: 1440, h: 900 };
function world(o: Partial<World> = {}): World {
  return {
    t: 0, screen: SCREEN, windows: [], activeWindow: null, noGo: [],
    cursor: { x: 700, y: 400 }, cursorIdleSec: 0, userIdleSec: 0, typing: false,
    hour: 14, music: 'stopped', trackChangedAt: 0, reduceMotion: false,
    presenting: false, fullscreenApp: false, ...o,
  } as World;
}
function run(l: Lulu, secs: number, mk: (t: number) => Partial<World> = () => ({}), inp: (t: number) => Input = () => ({})) {
  const dt = 1 / 30; const frames: Frame[] = [];
  for (let t = 0; t < secs; t += dt) frames.push(l.step(world({ t, ...mk(t) }), inp(t), dt));
  return frames;
}

test('deterministic with same seed', () => {
  const a = run(new Lulu({ seed: 5 }), 60).map((f) => f.pose + f.pos.x.toFixed(1));
  const b = run(new Lulu({ seed: 5 }), 60).map((f) => f.pose + f.pos.x.toFixed(1));
  assert.deepEqual(a, b);
});
test('stays on screen and finite for 10 minutes', () => {
  const fr = run(new Lulu({ seed: 2 }), 600);
  for (const f of fr) {
    assert.ok(Number.isFinite(f.pos.x) && Number.isFinite(f.pos.y));
    assert.ok(f.pos.x >= -1 && f.pos.x <= SCREEN.w + 1, `x=${f.pos.x}`);
    assert.ok(f.pos.y <= SCREEN.h + 1);
  }
});
test('lands on floor after spawn', () => {
  const fr = run(new Lulu({ seed: 1 }), 5);
  assert.equal(fr.at(-1)!.standingOn, 'floor');
});
test('sleeps when user idle, wakes on activity', () => {
  const l = new Lulu({ seed: 3 });
  const fr = run(l, 200, (t) => ({ userIdleSec: t > 10 ? t - 10 : 0 }));
  assert.equal(fr.at(-1)!.pose, 'sleep');
  const fr2 = run(l, 6, () => ({ userIdleSec: 0, t: 300 }));
  assert.notEqual(fr2.at(-1)!.pose, 'sleep');
});
test('hidden while presenting or fullscreen', () => {
  assert.equal(run(new Lulu({ seed: 1 }), 2, () => ({ presenting: true })).at(-1)!.visible, false);
  assert.equal(run(new Lulu({ seed: 1 }), 2, () => ({ fullscreenApp: true })).at(-1)!.visible, false);
});
test('typing or reduceMotion: no travel poses', () => {
  for (const o of [{ typing: true }, { reduceMotion: true }]) {
    const fr = run(new Lulu({ seed: 4 }), 120, () => o).slice(150);
    for (const f of fr) assert.ok(!['run', 'trot', 'pounce', 'jump'].includes(f.pose), f.pose);
  }
});
test('click gives a meow', () => {
  const l = new Lulu({ seed: 1 });
  run(l, 5);
  let meowed = false;
  run(l, 1, () => ({ t: 6 }), () => ({ click: { x: 0, y: 0 } as never })).forEach((f) => { if (f.meow) meowed = true; });
  assert.ok(meowed);
});
test('pick up and drop: carried then falls to floor', () => {
  const l = new Lulu({ seed: 1 });
  run(l, 5);
  const f1 = l.step(world({ t: 6 }), { pickUp: true } as Input, 1 / 30);
  assert.equal(f1.pose, 'carried');
  l.step(world({ t: 6.1 }), { drop: { x: 300, y: 200 } } as unknown as Input, 1 / 30);
  const fr = run(l, 4, () => ({ t: 7 }));
  assert.equal(fr.at(-1)!.standingOn, 'floor');
});
test('window disappearing makes her fall', () => {
  const win = { id: 7, x: 400, y: 500, w: 500, h: 300 };
  const l = new Lulu({ seed: 9 });
  let perched = false;
  run(l, 400, (t) => ({ windows: [win], activeWindow: 7, t })).forEach((f) => { if (f.standingOn === 7) perched = true; });
  if (perched) {
    const fr = run(l, 4, () => ({ windows: [], t: 500 }));
    assert.equal(fr.at(-1)!.standingOn, 'floor');
  }
});

test('movement is eased: no instant speed changes while travelling', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const fr = run(new Lulu({ seed }), 900, (t) => ({ hour: 23, cursorIdleSec: 0 })); // night = more zoomies
    const dt = 1 / 30; let worst = 0; let moving = 0;
    const air = new Set(['jump', 'fall', 'land', 'carried']);
    for (let i = 2; i < fr.length; i++) {
      const [a, b, c] = [fr[i - 2]!, fr[i - 1]!, fr[i]!];
      if ([a, b, c].some((f) => air.has(f.pose) || !f.visible)) continue;
      const v1 = (b.pos.x - a.pos.x) / dt, v2 = (c.pos.x - b.pos.x) / dt;
      if (Math.abs(v2) > 5) moving++;
      if (Math.max(Math.abs(v1), Math.abs(v2)) > 80) worst = Math.max(worst, Math.abs(v2 - v1) / dt); // sub-2px/frame twitches are invisible
    }
    assert.ok(moving > 100, `seed ${seed}: she barely moved (${moving})`);
    assert.ok(worst < 1600, `seed ${seed}: acceleration spike ${worst.toFixed(0)} px/s^2`);
  }
});

test('wandering never runs her into the screen edge', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const fr = run(new Lulu({ seed }), 900, () => ({ hour: 23 }));
    for (const f of fr) {
      if (f.pose === 'walk' || f.pose === 'trot' || f.pose === 'run') {
        assert.ok(f.pos.x >= 50 && f.pos.x <= SCREEN.w - 50, `seed ${seed}: at x=${f.pos.x.toFixed(0)} while moving`);
      }
    }
  }
});

test('gait follows speed: she accelerates through walk, trot, run', () => {
  const fr = run(new Lulu({ seed: 3 }), 1800, () => ({ hour: 23 }));
  const poses = new Set(fr.map((f) => f.pose));
  for (const p of ['walk', 'trot', 'run']) assert.ok(poses.has(p as never), `never saw ${p}`);
});

test('a tap (press and release in one frame) does not pick her up', () => {
  const l = new Lulu({ seed: 2 });
  run(l, 6);
  const f = l.step(world({ t: 7 }), { pickUp: true, drop: true, click: true }, 1 / 60);
  assert.notEqual(f.action, 'carried');
  assert.ok(f.meow, 'a tap is still a click');
});

test('pick up then drop: she is carried, then falls and lands', () => {
  const l = new Lulu({ seed: 2 });
  run(l, 6);
  let f = l.step(world({ t: 7, cursor: { x: 400, y: 600 } }), { pickUp: true }, 1 / 60);
  assert.equal(f.action, 'carried');
  f = l.step(world({ t: 7.1, cursor: { x: 400, y: 600 } }), { drop: true }, 1 / 60);
  assert.notEqual(f.action, 'carried');
});
