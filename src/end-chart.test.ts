import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decadeDomain,
  decadeTicks,
  endChart,
  formatDuration,
  formatPower,
  linearScale,
  logScale,
  timeTicks,
} from './end-chart.ts';
import { type GameHistory, newHistory } from './game.ts';

/** A run of 20 minutes on a hole of 10^15 g, as the game records it. */
const RUN: GameHistory = {
  points: [
    { elapsedS: 0, mass: 1e15, removedPerS: 0 },
    { elapsedS: 30, mass: 1e15 - 10, removedPerS: 10 / 30 },
    { elapsedS: 300, mass: 1e15 - 1e6, removedPerS: 1e6 / 300 },
    { elapsedS: 600, mass: 1e15 - 1e12, removedPerS: 1e12 / 600 },
    { elapsedS: 1200, mass: 0, removedPerS: 1e15 / 1200 },
  ],
  purchases: [
    { elapsedS: 60, item: 'worker' },
    { elapsedS: 120, item: 'worker' },
    { elapsedS: 400, item: 'refinery' },
  ],
};

describe('scales', () => {
  it('maps a linear domain on a range, reversed for y', () => {
    const y = linearScale(0, 10, 100, 0);
    assert.equal(y(0), 100);
    assert.equal(y(5), 50);
    assert.equal(y(10), 0);
  });

  it('maps powers of 10 evenly on a log scale', () => {
    const y = logScale(1, 1e15, 150, 0);
    assert.equal(y(1), 150);
    assert.equal(y(1e15), 0);
    assert.ok(Math.abs(y(1e5) - 100) < 1e-9);
  });

  it('puts zero and tiny values at the bottom of a log scale', () => {
    const y = logScale(1, 100, 50, 0);
    assert.equal(y(0), 50);
    assert.equal(y(0.2), 50);
  });

  it('rounds the domain out to powers of 10, ignoring zeros', () => {
    assert.deepEqual(decadeDomain([0, 3, 4_500]), [1, 1e4]);
    assert.deepEqual(decadeDomain([0.02, 7]), [0.01, 10]);
    assert.deepEqual(decadeDomain([0.0001, 7], -3), [0.001, 10]);
    assert.deepEqual(decadeDomain([100]), [100, 1000]);
    assert.equal(decadeDomain([0, 0]), null);
  });

  it('labels at most five powers of 10', () => {
    assert.deepEqual(decadeTicks(1, 1000), [1, 10, 100, 1000]);
    assert.deepEqual(decadeTicks(1, 1e15), [1, 1e4, 1e8, 1e12]);
    assert.ok(decadeTicks(1e-3, 1e15).length <= 5);
  });

  it('labels the time with a round step', () => {
    assert.deepEqual(timeTicks(1200), [0, 300, 600, 900, 1200]);
    assert.deepEqual(timeTicks(45), [0, 10, 20, 30, 40]);
    assert.ok(timeTicks(10 * 86_400).length <= 6);
  });

  it('writes durations and powers of 10 short', () => {
    assert.equal(formatDuration(0), '0');
    assert.equal(formatDuration(30), '30 s');
    assert.equal(formatDuration(300), '5 min');
    assert.equal(formatDuration(7200), '2 h');
    assert.equal(formatDuration(5400), '1 h 30');
    assert.equal(formatPower(1), '1 g');
    assert.equal(formatPower(1e3), '1 kg');
    assert.equal(formatPower(1e12), '10¹² g');
  });
});

describe('endChart', () => {
  const chart = endChart(RUN, 500);

  it('draws the size of the hole from the top left down to the bottom right', () => {
    assert.ok(chart);
    const { mass } = chart;
    assert.equal(mass.points.length, 5);
    const first = mass.points[0]!;
    const last = mass.points.at(-1)!;
    assert.equal(first.x, chart.left);
    assert.equal(first.y, mass.top);
    assert.equal(last.x, chart.right);
    assert.equal(last.y, mass.bottom);
    assert.deepEqual(
      mass.ticks.map((tick) => tick.label),
      ['1 g', '10 kg', '100 t', '10¹² g'],
    );
    assert.equal(mass.ticks[0]!.at, mass.bottom);
  });

  it('draws the matter removed per second from the first spoonful, rising', () => {
    assert.ok(chart);
    const { rate } = chart;
    // The first point, at 0 g/s, is not on the log scale.
    assert.equal(rate.points.length, 4);
    for (let i = 1; i < rate.points.length; i++) {
      assert.ok(rate.points[i]!.y < rate.points[i - 1]!.y);
    }
    for (const point of rate.points) {
      assert.ok(point.y >= rate.top && point.y <= rate.bottom);
      assert.ok(point.x >= chart.left && point.x <= chart.right);
    }
    assert.ok(rate.top > chart.mass.bottom);
  });

  it('marks each worker hired and each refinery bought at its time', () => {
    assert.ok(chart);
    const x = linearScale(0, 1200, chart.left, chart.right);
    assert.deepEqual(chart.marks, [
      { x: x(60), item: 'worker' },
      { x: x(120), item: 'worker' },
      { x: x(400), item: 'refinery' },
    ]);
    assert.equal(chart.workers, 2);
    assert.equal(chart.refineries, 1);
    assert.ok(chart.workerRow > chart.rate.bottom);
    assert.ok(chart.refineryRow > chart.workerRow);
    assert.ok(chart.height > chart.refineryRow);
  });

  it('labels the time axis from 0 to the end of the run', () => {
    assert.ok(chart);
    assert.deepEqual(
      chart.timeTicks.map((tick) => tick.label),
      ['0', '5 min', '10 min', '15 min', '20 min'],
    );
    assert.equal(chart.timeTicks.at(-1)!.at, chart.right);
  });

  it('keeps a minimum width on a narrow screen', () => {
    const narrow = endChart(RUN, 100);
    assert.ok(narrow);
    assert.equal(narrow.width, 260);
    assert.equal(endChart(RUN, 340.4)!.width, 340);
  });

  it('draws nothing without history (an old save)', () => {
    assert.equal(endChart(newHistory(), 500), null);
    assert.equal(endChart({ points: [RUN.points[0]!], purchases: [] }, 500), null);
    // Two points at the same time, or a hole that never moved: no curve to draw.
    assert.equal(endChart({ points: [RUN.points[0]!, RUN.points[0]!], purchases: [] }, 500), null);
  });
});
