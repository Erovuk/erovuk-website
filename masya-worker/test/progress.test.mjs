import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, InvalidProgress, replay } from '../src/progress.mjs';

const start = 1_000_000;
const game = events => replay(initialState(start), events, events.at(-1)[0]);

test('prices, purchased levels and click multipliers follow the actual shop', () => {
  const result = game([[start, 'c', 8], [start, 'b', 0, 0], [start, 'c', 10],
    [start, 'b', 0, 1], [start, 'c', 1]]);
  assert.equal(result.balance, 10);
  assert.equal(result.totalEarned, 31);
  assert.equal(result.state.levels[0], 2);
});

test('passive income respects timed double rewards and the four-hour offline cap', () => {
  const proof = 13; // Scheme 0 uses contacts 1, 3 and 4.
  const result = game([[start, 'c', 20], [start + 500, 'c', 10], [start + 500, 'b', 1, 0],
    [start + 1000, 'g', 0, proof], [start + 1000, 'c', 1], [start + 5000, 'p']]);
  assert.equal(result.balance, 10);
  const resumed = replay(result.state, [[start + 20_000_000, 'p']], start + 20_000_000);
  assert.equal(resumed.balance, 14_410);
});

test('legacy local levels provide no rated accrual or purchasing power', () => {
  const result = game([[start, 'c', 10], [start, 'b', 1, 24], [start + 70_000, 'p']]);
  assert.equal(result.state.levels[1], 0);
  assert.equal(result.balance, 0);
  assert.equal(result.totalEarned, 10);
});

test('client can claim only a bounded rate of taps per elapsed time', () => {
  const result = game([[start, 'c', 999], [start + 1000, 'c', 999]]);
  assert.equal(result.balance, 45);
  assert.equal(result.limited, true);
});

test('future, negative, malformed and impossible events are rejected', () => {
  for (const events of [[[start, 'b', 0, 25]], [[start, 'b', 1, -1]], [[start, 'c', -1]],
    [[start, 'b', 1e17, 0]], [[start, 'c', Infinity]], [[start, 'g', 0, 31]],
    [[start - 1, 'p']], [[start + 2001, 'p']], [[start, 'p', 1]], [[start, 'balance', 1e12]]]) {
    assert.throws(() => replay(initialState(start), events, start), InvalidProgress);
  }
  assert.throws(() => game([[start, 'b', 1, 4], [start, 'b', 1, 4]]), InvalidProgress);
});

test('ranked monetary cap is exact in integer thousandths', () => {
  const state = initialState(start);
  state.earned = state.balance = 999_999_999_999_999;
  const result = replay(state, [[start, 'c', 1]], start);
  assert.equal(result.balance, 1e12);
  assert.equal(result.state.balance, 1e15);
});
