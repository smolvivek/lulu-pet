import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshBreak, tickBreak, NUDGE_SECONDS, REST_SECONDS, WORK_SECONDS, type BreakState } from './breaks.ts';

const work = (s: BreakState, seconds: number, o = {}) => {
  for (let t = 0; t < seconds; t += 5) s = tickBreak(s, { dt: 5, idleSec: 0, enabled: true, watchingTv: false, ...o });
  return s;
};

test('nudges after a long stretch of work, not before', () => {
  assert.equal(work(freshBreak(), WORK_SECONDS - 10).nudging, null);
  assert.notEqual(work(freshBreak(), WORK_SECONDS + 5).nudging, null);
});
test('never nudges when switched off', () => {
  assert.equal(work(freshBreak(), WORK_SECONDS * 2, { enabled: false }).nudging, null);
});
test('stepping away or watching TV resets the clock', () => {
  const s = work(freshBreak(), WORK_SECONDS - 60);
  assert.equal(work(s, 5, { idleSec: REST_SECONDS }).worked, 0);
  assert.equal(work(s, 5, { watchingTv: true }).worked, 0);
});
test('gives up if ignored', () => {
  const s = work(freshBreak(), WORK_SECONDS + 5);
  assert.deepEqual(work(s, NUDGE_SECONDS - s.nudging!), freshBreak());
});
