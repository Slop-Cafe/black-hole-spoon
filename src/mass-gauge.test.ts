import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { massGaugeFraction, massGaugeTicks } from './mass-gauge.ts';

const START = 1e15;
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-3, `${actual} ≉ ${expected}`);

describe('massGaugeFraction', () => {
  it('is full when nothing has been removed', () => {
    assert.equal(massGaugeFraction(START, START), 1);
  });

  it('starts its scale at 1 g, and moves from the first grams on', () => {
    assert.equal(massGaugeFraction(START, START - 1), 1);
    close(massGaugeFraction(START, START - 2), 1 - Math.log10(2) / 15);
    assert.ok(1 - massGaugeFraction(START, START - 5) > 0.04);
  });

  it('moves one notch per order of magnitude', () => {
    close(massGaugeFraction(START, START - 10), 14 / 15);
    close(massGaugeFraction(START, START - 1e14), 1 / 15);
  });

  it('is half full at half the orders of magnitude', () => {
    close(massGaugeFraction(START, START - 10 ** 7.5), 0.5);
  });

  it('is empty once the 10^15 g are removed', () => {
    assert.equal(massGaugeFraction(START, 0), 0);
  });

  it('follows a smaller starting mass', () => {
    assert.equal(massGaugeFraction(100, 100), 1);
    assert.equal(massGaugeFraction(100, 0), 0);
    close(massGaugeFraction(100, 90), 0.5);
  });
});

describe('massGaugeTicks', () => {
  it('marks each order of magnitude between 1 g and the starting mass', () => {
    const ticks = massGaugeTicks(START);
    assert.equal(ticks.length, 14);
    close(ticks[0] ?? NaN, 14 / 15);
    close(ticks[13] ?? NaN, 1 / 15);
    assert.deepEqual([...ticks].sort((a, b) => b - a), ticks);
  });
});
