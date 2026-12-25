import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessClock, formatClock, validateTimeControl } from '../src/clock.js';

test('clock starts after the first move, increments, pauses and expires', () => {
  const clock = new ChessClock({ initialMs: 10000, incrementMs: 2000 });
  assert.equal(clock.settle(100000), null);
  assert.deepEqual(clock.remaining, { w: 10000, b: 10000 });
  clock.move('w', 'b', false, 100000);
  assert.deepEqual(clock.remaining, { w: 12000, b: 10000 });
  clock.pause(103000);
  assert.equal(clock.remaining.b, 7000);
  clock.resume('b', 200000);
  clock.move('b', 'w', false, 202000);
  assert.deepEqual(clock.remaining, { w: 12000, b: 7000 });
  clock.pause(203000);
  clock.resume('b', 203000);
  assert.deepEqual(clock.remaining, { w: 11000, b: 7000 });
  assert.equal(clock.settle(210000), 'b');
  assert.equal(clock.move('b', 'w', false, 210000), false);
  clock.reset();
  assert.deepEqual(clock.remaining, { w: 10000, b: 10000 });
  assert.equal(clock.started, false);
});

test('time controls reject invalid and unsafe values without an arbitrary short limit', () => {
  for (const control of [
    { initialMs: 0, incrementMs: 0 }, { initialMs: Infinity, incrementMs: 0 },
    { initialMs: 1000, incrementMs: -1 }, { initialMs: 1.5, incrementMs: 0 },
    { initialMs: Number.MAX_SAFE_INTEGER, incrementMs: 1 },
  ]) assert.throws(() => validateTimeControl(control));
  assert.equal(validateTimeControl({ initialMs: 365 * 86400000, incrementMs: 0 }).initialMs, 31536000000);
  assert.equal(formatClock(61001), '1:02');
  assert.equal(formatClock(3600000), '1:00:00');
});
