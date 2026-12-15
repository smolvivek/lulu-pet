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
      if ([a, b, c].some((f) => air.has(f.pose) || !f.visible || f.action === 'zoom' || f.action === 'skid')) continue; // zoomies ease cubically on purpose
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
    for (const f of run(l, 200, () => ({ windows: ws, activeWindow: ws[0]!.id, hour: 12.5, clock: 12.5, cursor: { x: 20, y: 880 }, cursorIdleSec: 30 }))) {
      if (f.standingOn === ws[0]!.id && f.action === 'walk') { bal ||= f.balance; }
    }
    // measure the configured walk speed directly: distance covered per second while walking on the ledge
    const l2 = new Lulu({ seed: 8, spawnX: x });
    const fr = run(l2, 200, () => ({ windows: ws, activeWindow: ws[0]!.id, hour: 12.5, clock: 12.5, cursor: { x: 20, y: 880 }, cursorIdleSec: 30 }));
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

// ---------------------------------------------------------------- v2 batch 2

test('zoomies: cubic start, skid, freeze beat, then a hop or a second dash; ghost only at speed', () => {
  let seen = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const fr = run(new Lulu({ seed }), 1800, () => ({ hour: 19, clock: 19, cursorIdleSec: 0 }));
    const dt = 1 / 30;
    for (let i = 1; i < fr.length; i++) {
      const f = fr[i]!;
      if (f.ghost) assert.ok(f.action === 'zoom' || f.pose === 'jump', `ghost during ${f.action}`);
      if (f.action === 'skid') {
        assert.equal(f.pose, 'crouch');
        const slide = Math.abs(f.pos.x - fr[i - 1]!.pos.x);
        assert.ok(slide < 12, `skid step ${slide}`);
      }
      if (f.action === 'zoom') {
        const v = Math.abs(f.pos.x - fr[i - 1]!.pos.x) / dt;
        assert.ok(v <= 345, `zoom speed ${v}`);
      }
    }
    const acts = fr.map((f) => f.action).filter((a, i, all) => a !== all[i - 1]);
    for (let i = 0; i < acts.length; i++) if (acts[i] === 'zoom' && acts[i + 1] === 'skid') {
      if (acts[i + 2] === 'freeze') { seen++; assert.equal(acts[i + 3], 'ear'); }
      else assert.equal(acts[i + 2], 'sit', `after the second dash: ${acts[i + 2]}`);
    }
  }
  assert.ok(seen > 0, 'never saw a zoom followed by a skid');
});

test('zoomies: after the freeze she springs onto a nearby window', () => {
  const wins = [{ id: 5, x: 100, y: 520, w: 700, h: 300 }, { id: 6, x: 800, y: 470, w: 600, h: 300 }];
  let hopped = false;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    const fr = run(new Lulu({ seed }), 1800, (t) => ({ hour: 19, clock: 19, windows: wins, activeWindow: null, t }));
    for (let i = 1; i < fr.length; i++) if (fr[i]!.ghost && fr[i]!.pose === 'jump') hopped = true;
  }
  assert.ok(hopped, 'no zoomies hop in 10 seeds');
});

test('carry: she swings opposite to the pointer, settles when it stops, and flicks her tail after the drop', () => {
  const l = new Lulu({ seed: 2 });
  run(l, 6);
  l.step(world({ t: 7, cursor: { x: 300, y: 400 } }), { pickUp: true }, 1 / 30);
  let f: Frame = l.step(world({ t: 7.03, cursor: { x: 300, y: 400 } }), {}, 1 / 30);
  let peak = 0;
  for (let i = 0; i < 20; i++) { f = l.step(world({ t: 7.1 + i / 30, cursor: { x: 300 + 25 * i, y: 400 } }), {}, 1 / 30); peak = Math.min(peak, f.swing); }
  assert.ok(peak < -0.15, `dragged right: swing ${peak}`);
  for (let i = 0; i < 90; i++) f = l.step(world({ t: 8 + i / 30, cursor: { x: 800, y: 400 } }), {}, 1 / 30);
  assert.ok(Math.abs(f.swing) < 0.03, `still: swing ${f.swing}`);
  l.step(world({ t: 11, cursor: { x: 800, y: 400 } }), { drop: true }, 1 / 30);
  const acts = run(l, 4, () => ({ t: 12, cursor: { x: 800, y: 400 } })).map((x) => x.action).filter((a, i, all) => a !== all[i - 1]);
  assert.deepEqual(acts.slice(0, 3), ['fall', 'land', 'tail']);
});

test('ambush: not before 45 s of stillness; then crouch, stalk, pounce beside the cursor, trot off', () => {
  const early = run(new Lulu({ seed: 4 }), 40, (t) => ({ hour: 15, clock: 15.5, cursorIdleSec: 44, t, cursor: { x: 900, y: 500 } }));
  assert.ok(!early.some((f) => f.action === 'ambush'), 'ambushed too early');
  let ok = false;
  for (const seed of [1, 2, 3, 4, 5]) {
    const l = new Lulu({ seed });
    run(l, 8, () => ({ clock: 18.2, hour: 18 }));
    const fr = run(l, 40, (t) => ({ clock: 18.2, hour: 18, cursorIdleSec: 50 + t, cursor: { x: 1000, y: 500 }, t: 10 + t }));
    const acts = fr.map((f) => f.action).filter((a, i, all) => a !== all[i - 1]);
    const i = acts.indexOf('ambush');
    if (i < 0) continue;
    assert.ok(acts.indexOf('pounce') > i, acts.join());
    const j = fr.findIndex((f) => f.action === 'pounce');
    const end = fr.slice(j).find((f) => f.action !== 'pounce')!;
    assert.ok(Math.abs(end.pos.x - 1000) > 30, `landed on the cursor: ${end.pos.x}`);
    assert.ok(acts.indexOf('trot') > acts.indexOf('pounce'), acts.join());
    ok = true;
  }
  assert.ok(ok, 'no ambush happened');
});

test('ambush is called off when the pointer moves', () => {
  const l = new Lulu({ seed: 3 });
  run(l, 8, () => ({ clock: 18.2, hour: 18 }));
  let acts: string[] = [];
  const fr = run(l, 30, (t) => ({ clock: 18.2, hour: 18, cursorIdleSec: t > 5 ? 0 : 50 + t, cursor: { x: 1000 + t, y: 500 }, t: 10 + t }));
  acts = fr.slice(Math.floor(6 * 30)).map((f) => f.action);
  assert.ok(!acts.includes('pounce'), 'pounced after the pointer moved');
});

// ---------------------------------------------------------------- v2 batch 3

test('low battery: she yawns and sleeps at midday, and wakes when it is charged', () => {
  const l = new Lulu({ seed: 3 });
  run(l, 8, () => ({ clock: 11.9, hour: 11 }));            // awake just before the morning nap window... use 15.5 instead
  const l2 = new Lulu({ seed: 3 });
  run(l2, 8, () => ({ clock: 12.5, hour: 12, userIdleSec: 0 }));
  const fr = run(l2, 20, (t) => ({ clock: 12.5, hour: 12, lowBattery: true, t: 10 + t, userIdleSec: 0 }));
  const acts = names(fr);
  assert.equal(acts[0] === 'yawn' || acts.includes('yawn'), true, acts.join());
  assert.equal(fr.at(-1)!.action, 'sleep');
  assert.ok(!acts.includes('groom'), 'no wind-down routine when the battery is low');
  const fr2 = run(l2, 10, (t) => ({ clock: 12.5, hour: 12, lowBattery: false, t: 40 + t, userIdleSec: 0 }));
  assert.notEqual(fr2.at(-1)!.action, 'sleep');
});

test('focus timer: calm loaf on the window, then stand, stretch, tail flick when it ends', () => {
  const win = { id: 3, x: 300, y: 450, w: 800, h: 350 };
  const l = new Lulu({ seed: 5 });
  const base = (t: number, extra: Partial<World> = {}) => ({ clock: 12.5, hour: 12, windows: [win], activeWindow: 3, userIdleSec: 0, t, ...extra });
  run(l, 8, (t) => base(t));
  const fr = run(l, 60, (t) => base(10 + t, { focus: 'running' }));
  assert.equal(fr.at(-1)!.standingOn, 3);
  assert.equal(fr.at(-1)!.action, 'focus');
  assert.equal(fr.at(-1)!.pose, 'loaf');
  for (const f of fr.slice(-600)) assert.ok(!['run', 'trot', 'pounce'].includes(f.pose), f.pose);
  const done = names(run(l, 12, (t) => base(80 + t, { focus: 'done' })));
  assert.deepEqual(done.slice(0, 3), ['stand', 'stretch', 'tail']);
});

test('20-20-20: she goes to the top-centre of the active window, stretches, yawns, then watches', () => {
  const win = { id: 4, x: 200, y: 400, w: 900, h: 400 };
  const l = new Lulu({ seed: 8 });
  const base = (t: number, extra: Partial<World> = {}) => ({ clock: 17.4, hour: 17, windows: [win], activeWindow: 4, userIdleSec: 0, typing: true, t, ...extra });
  run(l, 120, (t) => base(t));
  const fr = run(l, 60, (t) => base(130 + t, { eyeRest: true }));
  const acts = names(fr);
  const i = acts.indexOf('eyerest');
  assert.ok(i >= 0, acts.join());
  assert.deepEqual(acts.slice(i, i + 3), ['eyerest', 'eyeyawn', 'eyewatch']);
  const f = fr.find((x) => x.action === 'eyerest')!;
  assert.equal(f.standingOn, 4);
  assert.ok(Math.abs(f.pos.x - 650) < 30, `x=${f.pos.x}`);
});

test('yarn mode: she chases the dot and pounces on it; it leaves a trail', () => {
  const l = new Lulu({ seed: 6 });
  run(l, 8, () => ({ clock: 12.5, hour: 12, userIdleSec: 0 }));
  const fr = run(l, 10, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, laser: true, t: 10 + t, cursor: { x: 300 + 90 * t, y: 880 } }));
  const acts = new Set(names(fr));
  assert.ok(acts.has('chase'), [...acts].join());
  assert.ok(fr.some((f) => f.props.some((p) => p.kind === 'yarn')), 'no yarn trail');
  const last = fr.at(-1)!;
  assert.ok(Math.abs(last.pos.x - (300 + 90 * 10)) < 330, `x=${last.pos.x}`);
  const calm = run(l, 2, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, laser: false, t: 30 + t }));
  assert.ok(!calm.some((f) => f.props.some((p) => p.kind === 'yarn')));
});

test('yarn mode: she leaps to a window when the dot is up there', () => {
  const win = { id: 2, x: 500, y: 600, w: 600, h: 300 };
  const l = new Lulu({ seed: 6 });
  run(l, 8, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, windows: [win], t }));
  run(l, 10, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, windows: [win], laser: true, t: 10 + t, cursor: { x: 200, y: 880 } }));
  const fr = run(l, 12, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, windows: [win], laser: true, t: 20 + t, cursor: { x: 800, y: 560 } }));
  assert.ok(fr.some((f) => f.pose === 'jump'), 'never jumped');
  assert.equal(fr.at(-1)!.standingOn, 2);
});

test('dragging a file over her: she bats it and a paper ball rolls away for about 3 s', () => {
  const l = new Lulu({ seed: 4 });
  const fr0 = run(l, 8, () => ({ clock: 12.5, hour: 12, userIdleSec: 0 }));
  const me = fr0.at(-1)!.pos;
  const fr = run(l, 8, (t) => ({ clock: 12.5, hour: 12, userIdleSec: 0, dragging: true, t: 10 + t, cursor: { x: me.x + 40, y: me.y - 50 } }));
  assert.ok(names(fr).includes('ballbat'), names(fr).join());
  const withBall = fr.filter((f) => f.props.some((p) => p.kind === 'ball'));
  assert.ok(withBall.length > 30, `ball frames ${withBall.length}`);
  const secs = withBall.length / 30;
  assert.ok(secs > 2.5 && secs < 4.2, `ball lived ${secs}s`);
  const b0 = withBall[0]!.props.find((p) => p.kind === 'ball')!, b1 = withBall.at(-1)!.props.find((p) => p.kind === 'ball')!;
  assert.ok(Math.abs(b1.x - b0.x) > 60, 'ball did not roll');
});

test('trophy: left after an hour away (when allowed), cleared with a chirp when clicked', () => {
  const l = new Lulu({ seed: 2 });
  run(l, 8, () => ({ clock: 17.4, hour: 17, userIdleSec: 0 }));
  run(l, 20, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 3700, t: 10 + t }));
  const fr = run(l, 14, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 0, trophyOk: true, t: 40 + t }));
  assert.ok(fr.some((f) => f.props.some((p) => p.kind === 'trophy')), 'no trophy');
  assert.ok(names(fr).includes('proud'), names(fr).join());
  const f = l.step(world({ t: 60, clock: 17.4, hour: 17, userIdleSec: 3 }), { trophy: true }, 1 / 30);
  assert.ok(f.meow, 'a happy chirp');
  assert.ok(!f.props.some((p) => p.kind === 'trophy'));
  // no trophy when it is not time for one
  const l2 = new Lulu({ seed: 2 });
  run(l2, 8, () => ({ clock: 17.4, hour: 17, userIdleSec: 0 }));
  run(l2, 20, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 3700, t: 10 + t }));
  assert.ok(!run(l2, 10, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 0, t: 40 + t })).some((f) => f.props.some((p) => p.kind === 'trophy')));
});

test('rain: she tucks under a window that hangs above the floor; the dry zone is reported', () => {
  const win = { id: 9, x: 300, y: 200, w: 600, h: 400 };           // bottom edge at 600, floor at 900
  const l = new Lulu({ seed: 7 });
  run(l, 8, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 0, windows: [win], t }));
  const fr = run(l, 40, (t) => ({ clock: 17.4, hour: 17, userIdleSec: 0, windows: [win], rain: true, t: 10 + t }));
  const f = fr.at(-1)!;
  assert.equal(f.standingOn, 'floor');
  assert.equal(f.action, 'shelter');
  assert.ok(f.pos.x >= 300 && f.pos.x <= 900, `x=${f.pos.x}`);
  assert.ok(f.rain && f.dry.length === 1 && f.dry[0]!.y === 600);
  assert.equal(run(l, 1, (t) => ({ clock: 17.4, hour: 17, windows: [win], rain: false, t: 60 + t })).at(-1)!.rain, false);
});

test('seasons: leaf in autumn, snow on a loafing head in winter, none out of season', () => {
  const seen = (month: number, kind: string, secs: number, mk: (t: number) => Partial<World> = () => ({})) =>
    run(new Lulu({ seed: 3 }), secs, (t) => ({ month, clock: 17.4, hour: 17, userIdleSec: 0, ...mk(t) })).some((f) => f.props.some((p) => p.kind === kind));
  assert.ok(seen(10, 'leaf', 900), 'no autumn leaf');
  assert.ok(!seen(6, 'leaf', 900), 'leaf in July');
  assert.ok(!seen(6, 'flake', 600));
  // snow needs her to loaf; a long focus timer makes her loaf
  assert.ok(seen(0, 'flake', 120, () => ({ focus: 'running' as const })), 'no snow');
});

const moteOn = (f: Frame, a = 0.05) => f.props.some((p) => p.kind === 'mote' && p.a > a);

test('fireflies keep watch only while she sleeps with her eyes shut', () => {
  const night = () => ({ clock: 23.5, hour: 23, userIdleSec: 600 });
  const fr = run(new Lulu({ seed: 3 }), 150, night);
  const max = Math.max(...fr.map((f) => f.props.filter((p) => p.kind === 'mote').length));
  assert.ok(max >= 3 && max <= 4, `max motes ${max}`);
  assert.equal(fr.at(-1)!.pose, 'sleep');
  // never while she is up, sitting, loafing or lying: only in the closed-eyes drawing
  for (const f of fr) if (moteOn(f)) assert.equal(f.pose, 'sleep', `a firefly while she was ${f.pose}`);
  // and they stay close to her head
  for (const f of fr.filter((f) => f.pose === 'sleep')) {
    for (const m of f.props.filter((p) => p.kind === 'mote' && p.a > 0.3)) assert.ok(Math.hypot(m.x - f.pos.x, m.y - (f.pos.y - 34)) < 200, 'firefly strayed from her');
  }
  // awake at dusk (loafing, lying, sitting): none
  assert.ok(!run(new Lulu({ seed: 3 }), 120, () => ({ clock: 19.5, hour: 19, userIdleSec: 600 })).some((f) => moteOn(f, 0)));
  // noon, in the morning sleep window: none, unless the tray switch is on
  assert.ok(!run(new Lulu({ seed: 3 }), 120, () => ({ clock: 9.5, hour: 9, userIdleSec: 0 })).some((f) => moteOn(f, 0)));
  assert.ok(run(new Lulu({ seed: 3 }), 120, () => ({ clock: 9.5, hour: 9, userIdleSec: 0, fireflies: true })).some((f) => moteOn(f)));
});

test('the moment her eyes open the fireflies go', () => {
  const l = new Lulu({ seed: 3 });
  const asleep = run(l, 100, () => ({ clock: 23.5, hour: 23, userIdleSec: 600 }));
  assert.ok(moteOn(asleep.at(-1)!), 'no fireflies while she slept');
  const fr = run(l, 6, (t) => ({ clock: 23.5, hour: 23, userIdleSec: 600, t: 100 + t }), (t) => ({ click: t < 0.1 }));
  const woke = fr.findIndex((f) => f.pose !== 'sleep');
  assert.ok(woke >= 0, 'a click never woke her');
  // within half a second of the eyes opening every one of them has faded away
  for (const f of fr.slice(woke + 15)) assert.ok(!moteOn(f), 'a firefly outlived her sleep');
});

test('a firefly sometimes comes to hover at her nose while she sleeps', () => {
  const fr = run(new Lulu({ seed: 3 }), 150, () => ({ clock: 23.5, hour: 23, userIdleSec: 600 }));
  assert.ok(fr.some((f) => f.props.some((p) => p.kind === 'mote' && p.v === 1)), 'none visited her nose');
});

test('she walks a lot, at any hour of the day', () => {
  for (const clock of [3, 7, 13, 18.5, 21]) {
    const fr = run(new Lulu({ seed: 2 }), 300, () => ({ clock, hour: Math.floor(clock), userIdleSec: 0, cursorIdleSec: 0 }));
    const walking = fr.filter((f) => ['walk', 'trot', 'run'].includes(f.pose) && f.action !== 'zoom').length / fr.length;
    assert.ok(walking > 0.3, `at ${clock}h she walked only ${(walking * 100).toFixed(0)}% of the time`);
  }
});

test('music: she perks up, then chills lying or loafing, and never bobs', () => {
  const l = new Lulu({ seed: 4 });
  run(l, 10, () => ({ clock: 18.2, hour: 18, userIdleSec: 0 }));
  const fr = run(l, 120, (t) => ({ clock: 18.2, hour: 18, userIdleSec: 0, music: 'playing' as const, t: 10 + t }));
  const a = names(fr);
  assert.ok(a.includes('ear') && a.includes('listen'), a.join());
  assert.ok(a.includes('chill'), 'she never settled down to the music');
  assert.ok(fr.every((f) => !('groove' in f) && !('beat' in f)));
});

test('two displays: she follows the pointer across, steps out of sight, and walks in from the far edge', () => {
  const l = new Lulu({ seed: 3 });
  const over = (t: number) => ({ clock: 18.2, hour: 18, neighbors: { left: false, right: true }, cursor: { x: SCREEN.w + 300, y: 400 }, cursorIdleSec: 0, userIdleSec: 0, t });
  const dt = 1 / 30;
  let t = 0, prev: Frame | null = null, f: Frame | null = null;
  for (; t < 200; t += dt) { prev = f; f = l.step(world(over(t)), {}, dt); if (f.cross) break; }
  assert.equal(f!.cross, 1, 'she never walked off toward the pointer');
  assert.equal(f!.visible, false);
  assert.ok(prev!.pos.x > SCREEN.w - 80, `left the screen from x=${prev!.pos.x}`);
  assert.equal(prev!.standingOn, 'floor');
  // the host moves the overlay: she steps in from the left edge of the new screen
  const a = l.step(world({ ...over(t), cursor: { x: 400, y: 400 } }), { arrive: -1 }, dt);
  assert.ok(a.visible && a.cross === 0 && a.standingOn === 'floor');
  assert.ok(a.pos.x < 40, `arrived at x=${a.pos.x}`);
  let last = a;
  for (let k = 1; k < 120; k++) last = l.step(world({ ...over(t + k * dt), cursor: { x: 400, y: 400 } }), {}, dt);
  assert.ok(last.pos.x > a.pos.x + 60, 'she did not walk in');
});

test('two displays: no answer from the host, or no neighbour, and she simply carries on', () => {
  const l = new Lulu({ seed: 3 });
  const over = (t: number) => ({ clock: 18.2, hour: 18, neighbors: { left: false, right: true }, cursor: { x: SCREEN.w + 300, y: 400 }, cursorIdleSec: 0, userIdleSec: 0, t });
  const dt = 1 / 30;
  let t = 0, f: Frame | null = null;
  for (; t < 200; t += dt) { f = l.step(world(over(t)), {}, dt); if (f.cross) break; }
  assert.ok(f!.cross, 'never asked');
  f = l.step(world(over(t)), { crossFail: true }, dt);
  assert.ok(f.visible && f.cross === 0, 'stuck off screen');
  // silence from the host: she gives up after a few seconds
  const l2 = new Lulu({ seed: 3 });
  for (t = 0; t < 200; t += dt) { f = l2.step(world(over(t)), {}, dt); if (f.cross) break; }
  for (let k = 0; k < 150; k++) f = l2.step(world(over(t + k * dt)), {}, dt);
  assert.ok(f!.visible, 'still waiting after 5 s');
  // a single display never asks
  const solo = run(new Lulu({ seed: 3 }), 900, () => ({ clock: 18.2, hour: 18, cursor: { x: SCREEN.w + 300, y: 400 }, cursorIdleSec: 0 }));
  assert.ok(solo.every((f) => f.cross === 0 && f.visible));
});

test('airplane: she gets under its path, bats it, then paws it along the floor', () => {
  const win = { id: 1, x: 100, y: 330, w: 1200, h: 500 };
  let moved = false, paw = false;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const l = new Lulu({ seed });
    const fr = run(l, 3600, (t) => ({ month: 6, clock: 17.4, hour: 17, userIdleSec: 0, windows: [win], activeWindow: 1, t, cursor: { x: 20, y: 880 }, cursorIdleSec: 30 }));
    if (fr.some((f, i) => f.action === 'planewatch' && i > 0 && Math.abs(f.pos.x - fr[i - 1]!.pos.x) > 0.5)) moved = true;
    if (names(fr).includes('planepaw')) paw = true;
    if (moved && paw) break;
  }
  assert.ok(moved, 'she never went to meet the plane');
  assert.ok(paw, 'she never pawed the fallen plane');
});

test('spring butterfly lands while she naps: ear twitch, blink, watch', () => {
  let ok = false;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const l = new Lulu({ seed });
    run(l, 8, (t) => ({ month: 3, clock: 15.5, hour: 15, userIdleSec: 0, t }));
    const fr = run(l, 1500, (t) => ({ month: 3, clock: 15.5, hour: 15, userIdleSec: 400, t: 10 + t }));   // asleep in the afternoon window
    const acts = names(fr);
    const i = acts.indexOf('bflyblink');
    if (i > 0 && fr.some((f) => f.props.some((p) => p.kind === 'butterfly'))) {
      assert.equal(acts[i - 1], 'ear'); assert.equal(acts[i + 1], 'bflywatch');
      assert.ok(['sleep', 'nap'].includes(acts[i + 2]!), acts.slice(i, i + 3).join());
      ok = true; break;
    }
  }
  assert.ok(ok, 'no butterfly visit in 6 seeds');
});

test('paper airplane: glides across and down through the room; she watches it', () => {
  let watched = false, flew = false;
  for (const seed of [1, 2, 3]) {
    const fr = run(new Lulu({ seed }), 3600, () => ({ month: 6, clock: 17.4, hour: 17, userIdleSec: 0 }));
    for (const f of fr) {
      const p = f.props.find((x) => x.kind === 'plane');
      if (p) { flew = true; assert.ok(p.y < SCREEN.h, `plane at y=${p.y}`); }
      if (f.action === 'planewatch') watched = true;
    }
  }
  assert.ok(flew, 'no airplane in an hour');
  assert.ok(watched, 'she never watched it');
});

test('airplane within reach: she leaps and bats it upward', () => {
  const win = { id: 1, x: 100, y: 330, w: 1200, h: 500 };
  let batted = false;
  for (const seed of [1, 2, 3, 4]) {
    const l = new Lulu({ seed });
    const fr = run(l, 3600, (t) => ({ month: 6, clock: 17.4, hour: 17, userIdleSec: 0, windows: [win], activeWindow: 1, t, cursor: { x: 20, y: 880 }, cursorIdleSec: 30 }));
    if (names(fr).includes('bat')) { batted = true; break; }
  }
  assert.ok(batted, 'never batted a plane');
});

test('flow sparkle beside her while she loafs after long steady work', () => {
  const fr = run(new Lulu({ seed: 3 }), 60, () => ({ flow: true, focus: 'running' as const, clock: 17.4, hour: 17, userIdleSec: 0 }));
  assert.ok(fr.some((f) => f.props.some((p) => p.kind === 'sparkle')));
  assert.ok(!run(new Lulu({ seed: 3 }), 60, () => ({ focus: 'running' as const, clock: 17.4, hour: 17, userIdleSec: 0 })).some((f) => f.props.some((p) => p.kind === 'sparkle')));
});

test('stretches and yawns stay rare: never more than one per ~100s, however the day goes', () => {
  const l = new Lulu(7);
  const t0 = 0, starts: number[] = [];
  let prev = '';
  // an awkward day: she naps, is woken, naps again, and music starts and stops
  let t = t0;
  for (let i = 0; i < 60 * 40 * 20; i++, t += 0.05) {
    const idle = (Math.floor(t / 90) % 2) ? 120 : 0;                 // 90s of work, 90s away, repeating
    const music = (Math.floor(t / 60) % 3 === 0) ? 'playing' : 'stopped';
    const f = l.step(world({ t, userIdleSec: idle, cursorIdleSec: idle, music: music as World['music'], hour: 18.2 }), {}, 0.05);
    if ((f.pose === 'stretch' || f.pose === 'yawn') && prev !== 'stretch' && prev !== 'yawn') starts.push(t);
    prev = f.pose;
  }
  assert.ok(starts.length > 3, `expected some (${starts.length})`);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 100, `gap ${(starts[i] - starts[i - 1]).toFixed(0)}s at ${starts[i].toFixed(0)}s`);
});
