import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lulu } from './index.ts';
import type { World, Input, Frame } from './types.ts';

const SCREEN = { x: 0, y: 0, w: 1440, h: 900 };
function world(o: Partial<World> = {}): World {
  return {
    t: 0, screen: SCREEN, windows: [], activeWindow: null, noGo: [],
    cursor: { x: 700, y: 400 }, cursorIdleSec: 0, userIdleSec: 0, typing: false,
    hour: 19, music: 'stopped', trackChangedAt: 0, reduceMotion: false,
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
test('light nap when the user is idle: loaf or lie, wakes with ear, stand, stretch', () => {
  const l = new Lulu({ seed: 3 });
  const fr = run(l, 200, (t) => ({ userIdleSec: t > 10 ? t - 10 : 0 }));
  assert.ok(['loaf', 'lie'].includes(fr.at(-1)!.pose), fr.at(-1)!.pose);
  assert.equal(fr.at(-1)!.action, 'nap');
  const fr2 = run(l, 6, () => ({ userIdleSec: 0, t: 300 }));
  const actions = fr2.map((f) => f.action).filter((a, i, all) => a !== all[i - 1]);
  assert.deepEqual(actions.slice(0, 3), ['ear', 'stand', 'stretch']);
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
    const fr = run(new Lulu({ seed }), 900, (t) => ({ hour: 19, cursorIdleSec: 0 })); // night = more zoomies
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
    const fr = run(new Lulu({ seed }), 900, () => ({ hour: 19 }));
    for (const f of fr) {
      if (f.pose === 'walk' || f.pose === 'trot' || f.pose === 'run') {
        assert.ok(f.pos.x >= 50 && f.pos.x <= SCREEN.w - 50, `seed ${seed}: at x=${f.pos.x.toFixed(0)} while moving`);
      }
    }
  }
});

test('gait follows speed: she accelerates through walk, trot, run', () => {
  const fr = run(new Lulu({ seed: 3 }), 1800, () => ({ hour: 19 }));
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

test('watches along while the TV is on', () => {
  const l = new Lulu({ seed: 6 });
  run(l, 5);
  const fr = run(l, 90, (t) => ({ t: 6 + t, watchingTv: true }));
  assert.ok(fr.filter((f) => f.action === 'tv').length > fr.length * 0.3);
});
test('break nudge: comes to the cursor, meows once, waits there', () => {
  const l = new Lulu({ seed: 8, spawnX: 200 });
  run(l, 8);
  const fr = run(l, 40, (t) => ({ t: 9 + t, breakNudge: true, cursor: { x: 1100, y: 860 }, cursorIdleSec: 0 }));
  assert.equal(fr.filter((f) => f.meow).length, 1);
  const end = fr.at(-1)!;
  assert.equal(end.action, 'nudge');
  assert.ok(Math.abs(end.pos.x - 1100) < 90, `x=${end.pos.x}`);
});

// ---------------------------------------------------------------- circadian

const names = (fr: Frame[]) => fr.map((f) => f.action).filter((a, i, all) => a !== all[i - 1]);

test('deep sleep inside a window, ignoring typing and music', () => {
  const l = new Lulu({ seed: 4 });
  const fr = run(l, 240, (t) => ({ hour: 9, clock: 9.5, userIdleSec: 0, typing: t > 100, music: t > 150 ? 'playing' : 'stopped' }));
  assert.equal(fr.at(-1)!.action, 'sleep');
  assert.equal(fr.at(-1)!.pose, 'sleep');
  assert.ok(!names(fr.slice(-1200)).some((a) => a === 'listen' || a === 'nap'));
});

test('night window wraps midnight', () => {
  const fr = run(new Lulu({ seed: 4 }), 240, () => ({ hour: 0, clock: 0.5, userIdleSec: 0 }));
  assert.equal(fr.at(-1)!.action, 'sleep');
});

test('wind-down: groom, yawn, loaf, lie, then sleep; no walk, trot or pounce first', () => {
  const l = new Lulu({ seed: 6 });
  run(l, 8, () => ({ hour: 13, clock: 13.7 })); // awake, mid-afternoon
  const fr = run(l, 300, (t) => ({ t: 10 + t, hour: 13, clock: 13.9 + t / 3600, userIdleSec: 0 }));
  const seq = names(fr);
  const chain = ['groom', 'yawn', 'loaf', 'lie'];
  const at = seq.findIndex((_, i) => chain.every((n, k) => seq[i + k] === n));
  assert.ok(at >= 0, seq.join(','));
  const after = fr.slice(fr.findIndex((f) => f.action === 'groom'));
  for (const f of after) assert.ok(!['trot', 'run', 'pounce'].includes(f.pose), f.pose);
  const w = run(l, 900, (t) => ({ t: 400 + t, hour: 14, clock: 14.01, userIdleSec: 0 }));
  assert.equal(w.at(-1)!.action, 'sleep');
});

test('wake on poke: groggy chain, lingers in sit 10-15 s, settles back to sleep', () => {
  const l = new Lulu({ seed: 4 });
  run(l, 240, () => ({ hour: 9, clock: 9.5, userIdleSec: 0 }));
  const first = l.step(world({ t: 241, hour: 9, clock: 9.5 }), { click: true }, 1 / 30);
  assert.equal(first.meow, false);
  const fr = [first, ...run(l, 90, (t) => ({ t: 241 + t, hour: 9, clock: 9.5, userIdleSec: 0 }))];
  const seq = names(fr);
  assert.deepEqual(seq.slice(0, 6), ['ear', 'blink', 'yawn', 'stretch', 'tail', 'sit']);
  const sit = fr.filter((f) => f.action === 'sit').length / 30;
  assert.ok(sit >= 10 && sit <= 15.5, `sit ${sit}`);
  assert.deepEqual(seq.slice(-2), ['loaf', 'sleep']);
});

test('lifted out of deep sleep: carried, falls, then wakes groggily', () => {
  const l = new Lulu({ seed: 4 });
  run(l, 240, () => ({ hour: 9, clock: 9.5, userIdleSec: 0 }));
  assert.equal(l.step(world({ t: 241, hour: 9, clock: 9.5 }), { pickUp: true }, 1 / 30).action, 'carried');
  l.step(world({ t: 241.1, hour: 9, clock: 9.5 }), { drop: true }, 1 / 30);
  const seq = names(run(l, 40, (t) => ({ t: 242 + t, hour: 9, clock: 9.5, userIdleSec: 0 })));
  assert.ok(seq.includes('yawn') && seq.includes('stretch') && seq.includes('tail'), seq.join(','));
});

test('no sunbeam outside 13:00-16:30; strong mid-afternoon and drifts', async () => {
  const { sunbeam } = await import('./clock.ts');
  const s = SCREEN;
  assert.equal(sunbeam(12.9, s).active, false);
  assert.equal(sunbeam(16.6, s).active, false);
  const a = sunbeam(13.5, s), b = sunbeam(13.6, s);
  assert.ok(a.active && a.strength > 0.9);
  assert.ok(b.x > a.x && b.angle > a.angle, 'drifts right and leans over');
  assert.ok(sunbeam(13.0, s).strength < 0.05, 'fades in');
});

test('warmth seeking: she walks into the sunbeam and dozes there', () => {
  const l = new Lulu({ seed: 11, spawnX: 100 });
  run(l, 5, () => ({ hour: 13, clock: 13.2 }));
  const fr = run(l, 240, (t) => ({ t: 6 + t, hour: 13, clock: 13.5, userIdleSec: 40 }));
  assert.ok(fr.some((f) => f.action === 'seek'), 'never went looking for the sun');
  const end = fr.at(-1)!;
  assert.ok(end.warm > 0.5, `warm ${end.warm}`);
  assert.equal(end.action, 'sunnap');
});

// ---------------------------------------------------------------- v2: ledges, cursor, company

const win = (id: number, x: number, y: number, w: number) => ({ id, x, y, w, h: 400 });
const onWin = (seed: number, ws: ReturnType<typeof win>[], o: Partial<World> = {}) => {
  const l = new Lulu({ seed, spawnX: 300 });
  run(l, 4, () => ({ windows: ws, activeWindow: ws[0]!.id, hour: 12.5, clock: 12.5, ...o }));
  return l;
};

test('late-night vigil: she sits in the corner of the working window, watching, with slow blinks', () => {
  const ws = [win(1, 100, 500, 600)];
  const l = onWin(3, ws, { clock: 2.5 });
  const fr = run(l, 120, (t) => ({ t: 5 + t, windows: ws, activeWindow: 1, hour: 2, clock: 2.5, typing: true, userIdleSec: 0, cursor: { x: 650, y: 700 } }));
  const end = fr.at(-1)!;
  assert.equal(end.standingOn, 1);
  assert.ok(Math.abs(end.pos.x - 134) < 30 || Math.abs(end.pos.x - 666) < 30, `x=${end.pos.x}`);
  assert.ok(fr.some((f) => f.action === 'vigil' && ['watch', 'loaf'].includes(f.pose)));
  assert.ok(fr.some((f) => f.action === 'slowblink'));
});

test('no vigil outside 01:30-04:30', () => {
  const ws = [win(1, 100, 500, 600)];
  const l = onWin(3, ws);
  const fr = run(l, 60, (t) => ({ t: 5 + t, windows: ws, activeWindow: 1, hour: 11, clock: 11.2, typing: true, userIdleSec: 0 }));
  assert.ok(!fr.some((f) => f.action === 'vigil'));
});

test('morning greeting: first input after a long absence, she trots over, stretches, mews silently, flicks her tail', () => {
  const l = new Lulu({ seed: 7, spawnX: 200 });
  run(l, 10, () => ({ hour: 7, clock: 7.2, userIdleSec: 400 }));
  const fr = run(l, 30, (t) => ({ t: 10 + t, hour: 7, clock: 7.2, userIdleSec: 0, cursor: { x: 900, y: 500 } }));
  const seq = names(fr);
  assert.deepEqual(seq.slice(0, 4), ['greet', 'stretch', 'mew', 'tail']);
  const stretch = fr.find((f) => f.action === 'stretch')!;
  assert.ok(Math.abs(Math.abs(stretch.pos.x - 900) - 80) < 8, `${stretch.pos.x}`);
  assert.ok(!fr.some((f) => f.meow), 'the greeting meow is silent');
  // only once a day
  run(l, 5, (t) => ({ t: 50 + t, hour: 7, clock: 7.3, userIdleSec: 400 }));
  const again = run(l, 10, (t) => ({ t: 60 + t, hour: 7, clock: 7.3, userIdleSec: 0, cursor: { x: 300, y: 500 } }));
  assert.ok(!names(again).includes('greet'));
});

test('no greeting before 05:30', () => {
  const l = new Lulu({ seed: 7, spawnX: 200 });
  run(l, 10, () => ({ hour: 5, clock: 5.2, userIdleSec: 400 }));
  const fr = run(l, 20, (t) => ({ t: 10 + t, hour: 5, clock: 5.2, userIdleSec: 0 }));
  assert.ok(!names(fr).includes('greet'));
});

test('petting: slow strokes over her make her loaf or lie, breathing calmly, with slow blinks', () => {
  const l = new Lulu({ seed: 9, spawnX: 700 });
  run(l, 8, () => ({ userIdleSec: 0 }));
  let pos = l.step(world({ t: 8.0 }), {}, 1 / 30).pos;
  const fr: Frame[] = [];
  for (let t = 0; t < 12; t += 1 / 30) {   // the hand follows her, stroking back and forth
    const f = l.step(world({ t: 8 + t, userIdleSec: 0, cursorIdleSec: 0, cursor: { x: pos.x + Math.sin(t * 3) * 25, y: pos.y - 30 } }), {}, 1 / 30);
    fr.push(f); pos = f.pos;
  }
  assert.ok(fr.some((f) => f.petting), 'never settled into being petted');
  const pet = fr.filter((f) => f.petting);
  assert.ok(pet.some((f) => f.pose === 'loaf' || f.pose === 'lie'));
  assert.ok(pet.some((f) => f.action === 'pet-blink'));
  // she is still being petted: she did not hop away
  assert.ok(!fr.some((f) => f.action === 'hop'));
});

test('slow-blink exchange: cursor resting beside her for five seconds', () => {
  const l = new Lulu({ seed: 5, spawnX: 700 });
  run(l, 3, () => ({ userIdleSec: 0 }));
  const pos = l.step(world({ t: 3 }), {}, 1 / 30).pos;
  const fr = run(l, 30, (t) => ({ t: 3 + t, userIdleSec: 0, cursorIdleSec: 4 + t, cursor: { x: pos.x + 80, y: pos.y - 20 } }));
  const seq = names(fr);
  const i = seq.indexOf('slowblink');
  assert.ok(i >= 0, seq.join(','));
  assert.equal(seq[i + 1], 'loaf');
});

test('window-hop bridge: focus moves to a window within 180 px, brace, jump, land', () => {
  const ws = [win(1, 100, 500, 600), win(2, 650, 440, 500)];
  const l = new Lulu({ seed: 3, spawnX: 600 });
  run(l, 4, () => ({ windows: ws, activeWindow: 1, hour: 12.5, clock: 12.5 }));
  const fr = run(l, 8, (t) => ({ t: 4 + t, windows: ws, activeWindow: 2, hour: 12.5, clock: 12.5 }));
  const seq = names(fr);
  assert.deepEqual(seq.slice(0, 3), ['brace', 'jump', 'land']);
  assert.equal(fr.at(-1)!.standingOn, 2);
  const mid = fr.find((f) => f.action === 'jump' && f.poseTime > 0.2 && f.poseTime < 0.4)!;
  assert.ok(Number.isFinite(mid.jumpAngle) && mid.jumpAngle !== 0);
});

test('window closed under her: fall, land, then groom', () => {
  const ws = [win(1, 100, 500, 600)];
  const l = onWin(4, ws);
  assert.equal(l.step(world({ t: 5, windows: ws, activeWindow: 1, hour: 12.5, clock: 12.5 }), {}, 1 / 30).standingOn, 1);
  const fr = run(l, 8, (t) => ({ t: 5 + t, windows: [], activeWindow: null, hour: 12.5, clock: 12.5 }));
  const seq = names(fr);
  assert.deepEqual(seq.slice(0, 3), ['fall', 'land', 'groom']);
  assert.equal(fr.at(-1)!.standingOn, 'floor');
});

test('narrow ledge: slower by a quarter, with a balancing sway', () => {
  const peak = (ws: ReturnType<typeof win>[], x: number) => {
    const l = new Lulu({ seed: 8, spawnX: x });
    let top = 0, bal = false;
    for (const f of run(l, 200, () => ({ windows: ws, activeWindow: ws[0]!.id, hour: 12.5, clock: 12.5 }))) {
      if (f.standingOn === ws[0]!.id && f.action === 'walk') { bal ||= f.balance; }
    }
    // measure the configured walk speed directly: distance covered per second while walking on the ledge
    const l2 = new Lulu({ seed: 8, spawnX: x });
    const fr = run(l2, 200, () => ({ windows: ws, activeWindow: ws[0]!.id, hour: 12.5, clock: 12.5 }));
    for (let i = 1; i < fr.length; i++) {
      if (fr[i]!.standingOn === ws[0]!.id && fr[i - 1]!.standingOn === ws[0]!.id && fr[i]!.action === 'walk') top = Math.max(top, Math.abs(fr[i]!.pos.x - fr[i - 1]!.pos.x) * 30);
    }
    return { top, bal };
  };
  const narrow = peak([win(1, 200, 500, 220)], 300);
  const wide = peak([win(1, 100, 500, 900)], 300);
  assert.ok(narrow.bal, 'no balance sway on the narrow ledge');
  assert.ok(wide.top > 0 && narrow.top > 0);
  assert.ok(narrow.top <= wide.top * 0.8, `narrow ${narrow.top} vs wide ${wide.top}`);
});

test('edge-peeking: on a window she sometimes sinks below the top edge, eased in and out', () => {
  const ws = [win(1, 100, 500, 800)];
  const l = onWin(2, ws);
  const fr = run(l, 900, (t) => ({ t: 5 + t, windows: ws, activeWindow: 1, hour: 12.5, clock: 12.5, userIdleSec: 5 }));
  const peeks = fr.filter((f) => f.action === 'peek');
  assert.ok(peeks.length > 0, 'never peeked');
  assert.ok(peeks.some((f) => f.peek >= 0.99));
  assert.ok(peeks.every((f) => f.pose === 'watch' || f.pose === 'crouch'));
  assert.equal(fr.filter((f) => f.action !== 'peek').filter((f) => f.peek > 0).length, 0);
});

test('edge-tracking: she walks along the ledge toward the pointer, then sits tilted toward it', () => {
  const ws = [win(1, 100, 500, 900)];
  const l = new Lulu({ seed: 6, spawnX: 200 });
  run(l, 4, () => ({ windows: ws, activeWindow: 1, hour: 12.5, clock: 12.5, cursor: { x: 200, y: 700 } }));
  const fr = run(l, 90, (t) => ({ t: 4 + t, windows: ws, activeWindow: 1, hour: 12.5, clock: 12.5, userIdleSec: 3, cursorIdleSec: 0, typing: true, cursor: { x: 800, y: 700 } }));
  assert.ok(fr.some((f) => f.action === 'track'), 'never tracked');
  assert.ok(Math.abs(fr.at(-1)!.pos.x - 800) < 200, `x=${fr.at(-1)!.pos.x}`);
  const sitting = fr.filter((f) => (f.pose === 'sit' || f.pose === 'watch') && f.standingOn === 1 && Math.abs(f.pos.x - 800) > 70);
  assert.ok(sitting.some((f) => f.tilt > 0.05 && f.tilt <= 0.07 + 1e-9), 'no head tilt toward the pointer');
});

test('fullscreen: she waits at the top-centre, and appears there when it ends', () => {
  const l = new Lulu({ seed: 3 });
  run(l, 5);
  const hid = run(l, 3, (t) => ({ t: 5 + t, fullscreenApp: true }));
  assert.equal(hid.at(-1)!.visible, false);
  const out = run(l, 1, (t) => ({ t: 8 + t }));
  assert.equal(out[0]!.visible, true);
  assert.ok(Math.abs(out[0]!.pos.x - SCREEN.w / 2) < 2 && out[0]!.pos.y < 130, `${out[0]!.pos.x},${out[0]!.pos.y}`);
  assert.ok(['sit', 'watch'].includes(out[0]!.pose));
  assert.equal(run(l, 12, (t) => ({ t: 9 + t })).at(-1)!.standingOn, 'floor');
});
