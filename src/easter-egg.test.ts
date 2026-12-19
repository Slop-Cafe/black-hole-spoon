import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CLICKS_NEEDED, countClick, MAX_GAP_MS, type ClickStreak } from './easter-egg.ts';

/** Clicks at the given times, returns how many times the egg fired. */
function fires(times: number[]): number {
  let streak: ClickStreak = { count: 0, last: 0 };
  let fired = 0;
  for (const now of times) {
    const result = countClick(streak, now);
    streak = result.streak;
    if (result.fire) fired++;
  }
  return fired;
}

const quick = (n: number, start = 10_000): number[] => Array.from({ length: n }, (_, i) => start + i * 300);

describe('countClick', () => {
  it('fires on the 7th quick click', () => {
    assert.equal(CLICKS_NEEDED, 7);
    assert.equal(fires(quick(7)), 1);
  });

  it('does nothing after 6 quick clicks', () => {
    assert.equal(fires(quick(6)), 0);
  });

  it('starts over when two clicks are too far apart', () => {
    const times = [...quick(4), 10_900 + MAX_GAP_MS + 1, 10_900 + MAX_GAP_MS + 200, 10_900 + MAX_GAP_MS + 400];
    assert.equal(fires(times), 0);
  });

  it('accepts a gap of exactly 2 s', () => {
    assert.equal(fires(Array.from({ length: 7 }, (_, i) => 10_000 + i * MAX_GAP_MS)), 1);
  });

  it('needs 7 new clicks to fire again', () => {
    assert.equal(fires(quick(13)), 1);
    assert.equal(fires(quick(14)), 2);
  });
});
