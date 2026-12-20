import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activityTimes,
  compressedScale,
  decadeDomain,
  decadeTicks,
  drainScale,
  drainTicks,
  endChart,
  formatDuration,
  formatGap,
  formatPower,
  groupMarks,
  linearScale,
  logScale,
  placeLabels,
  timeSegments,
  timeTicks,
} from './end-chart.ts';
import { type GameHistory, type HistoryPoint, type HistoryPurchase, newHistory } from './game.ts';

/**
 * A run of 20 minutes on a hole of 10^15 g, played in one go, as the game records it: a point at
 * the start, at each power of 10 removed, every 5 minutes, and when the hole is emptied.
 */
const RUN: GameHistory = {
  points: [
    { elapsedS: 0, mass: 1e15, removedPerS: 0 },
    { elapsedS: 30, mass: 1e15 - 10, removedPerS: 10 / 30 },
    { elapsedS: 300, mass: 1e15 - 1e6, removedPerS: 1e6 / 300 },
    { elapsedS: 600, mass: 1e15 - 1e12, removedPerS: 1e12 / 600 },
    { elapsedS: 900, mass: 1e15 - 1e14, removedPerS: 1e14 / 900 },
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

  it('drains the hole from the first matter removed at the top to the empty hole at the bottom', () => {
    const y = drainScale(1e15, 1e8, 0, 100);
    assert.equal(y(1e15), 0);
    assert.equal(y(1e15 - 1e8), 0);
    assert.equal(y(0), 100);
    assert.equal(y(-5), 100);
    // The square root of the log: 1 power of 10 removed out of 7 goes down 38 % of the height, not 14 %.
    assert.ok(Math.abs(y(1e15 - 1e9) - 100 * Math.sqrt(1 / 7)) < 1e-6);
    assert.ok(Math.abs(drainScale(1e15, 1e8, 0, 100, 1)(1e15 - 1e9) - 100 / 7) < 1e-6);
  });

  it('labels the empty hole, then the powers of 10 removed that have room', () => {
    const y = drainScale(1e15, 1e8, 0, 100);
    const ticks = drainTicks(1e15, 1e8, y);
    assert.deepEqual(ticks[0], { at: 100, label: 'vide' });
    assert.equal(ticks.at(-1)!.label, '− 100 t');
    assert.ok(ticks.length < 8, 'the last powers of 10 are too close to all be labelled');
    for (let i = 1; i < ticks.length; i++) {
      assert.ok(ticks.slice(0, i).every((tick) => Math.abs(tick.at - ticks[i]!.at) >= 14));
    }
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

  it('labels the time with a round step, at least 70 px apart', () => {
    assert.deepEqual(timeTicks(0, 1200, 400 / 1200), [0, 300, 600, 900, 1200]);
    assert.deepEqual(timeTicks(0, 45, 400 / 45), [0, 10, 20, 30, 40]);
    // A span in the middle of the run: its round times, not its edges.
    assert.deepEqual(timeTicks(65_000, 72_000, 0.02), [68_400, 72_000]);
    assert.ok(timeTicks(0, 10 * 86_400, 400 / (10 * 86_400)).length <= 6);
    assert.deepEqual(timeTicks(10, 10, 1), []);
  });

  it('writes durations and powers of 10 short', () => {
    assert.equal(formatDuration(0), '0');
    assert.equal(formatDuration(30), '30 s');
    assert.equal(formatDuration(300), '5 min');
    assert.equal(formatDuration(7200), '2 h');
    assert.equal(formatDuration(5400), '1 h 30');
    assert.equal(formatDuration(7199), '2 h');
    assert.equal(formatGap(720), '12 min');
    assert.equal(formatGap(5400), '1 h 30');
    assert.equal(formatGap(18 * 3600 + 1234), '18 h');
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
    assert.equal(mass.points.length, 6);
    const first = mass.points[0]!;
    const last = mass.points.at(-1)!;
    assert.equal(first.x, chart.left);
    assert.equal(first.y, mass.top);
    assert.equal(last.x, chart.right);
    assert.equal(last.y, mass.bottom);
    assert.deepEqual(
      mass.ticks.map((tick) => tick.label),
      ['vide', '− 10¹¹ g', '− 100 t', '− 100 kg', '− 1 kg', '− 10 g'],
    );
    assert.equal(mass.ticks[0]!.at, mass.bottom);
    assert.equal(mass.ticks.at(-1)!.at, mass.top);
  });

  it('draws the matter removed per second from the first spoonful, rising', () => {
    assert.ok(chart);
    const { rate } = chart;
    // The first point, at 0 g/s, is not on the log scale.
    assert.equal(rate.points.length, 5);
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
    assert.deepEqual(
      chart.marks.map((mark) => ({ ...mark, x: Math.round(mark.x * 1e6) / 1e6 })),
      [
        { x: x(60), item: 'worker', count: 1 },
        { x: x(120), item: 'worker', count: 1 },
        { x: x(400), item: 'refinery', count: 1 },
      ].map((mark) => ({ ...mark, x: Math.round(mark.x * 1e6) / 1e6 })),
    );
    assert.equal(chart.workers, 2);
    assert.equal(chart.refineries, 1);
    assert.ok(chart.workerRow > chart.rate.bottom);
    assert.ok(chart.refineryRow > chart.workerRow);
    assert.ok(chart.height > chart.refineryRow);
  });

  it('has no break when the run is played in one go', () => {
    assert.ok(chart);
    assert.deepEqual(chart.breaks, []);
  });

  it('labels the time axis from 0 to the end of the run, on one line', () => {
    assert.ok(chart);
    const labels = [...chart.axisLabels].sort((a, b) => a.at - b.at);
    assert.deepEqual(
      labels.map((label) => label.label),
      ['0', '5 min', '10 min', '15 min', '20 min'],
    );
    assert.ok(labels.every((label) => label.line === 0 && label.kind === 'time'));
    assert.equal(labels[0]!.at, chart.left);
    assert.equal(labels.at(-1)!.at, chart.right);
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

describe('compressed time axis', () => {
  it('ignores the progress reports of a hole that did not move', () => {
    const history: GameHistory = {
      points: [
        { elapsedS: 0, mass: 100, removedPerS: 0 },
        { elapsedS: 50, mass: 90, removedPerS: 0.2 },
        { elapsedS: 300, mass: 90, removedPerS: 0.03 },
        { elapsedS: 600, mass: 90, removedPerS: 0.015 },
        { elapsedS: 5000, mass: 80, removedPerS: 0.004 },
      ],
      purchases: [{ elapsedS: 40, item: 'worker' }],
    };
    assert.deepEqual(activityTimes(history), [0, 0, 40, 50, 5000, 5000]);
    assert.deepEqual(activityTimes(newHistory()), []);
  });

  it('cuts the times into spans at each gap of more than 5 minutes', () => {
    assert.deepEqual(timeSegments([0, 100, 400, 701, 702]), [
      { from: 0, to: 400 },
      { from: 701, to: 702 },
    ]);
    assert.deepEqual(timeSegments([]), []);
  });

  it('puts the spans side by side, each gap shrunk to a break', () => {
    const time = compressedScale(
      [
        { from: 0, to: 100 },
        { from: 1000, to: 1100 },
      ],
      0,
      224,
    );
    assert.equal(time.x(0), 0);
    assert.equal(time.x(100), 100);
    assert.equal(time.x(550), 112);
    assert.equal(time.x(1000), 124);
    assert.equal(time.x(1100), 224);
    assert.deepEqual(time.breaks, [{ x0: 100, x1: 124, durationS: 900, label: '// 15 min' }]);
  });

  it('spreads the breaks over the axis when nothing lasts', () => {
    const time = compressedScale(
      [
        { from: 0, to: 0 },
        { from: 1000, to: 1000 },
      ],
      0,
      200,
    );
    assert.equal(time.x(0), 0);
    assert.equal(time.x(1000), 200);
  });

  it('places the breaks first, on a second line when they overlap, then the times that fit', () => {
    const labels = placeLabels(
      [
        { at: 100, label: '// 18 h' },
        { at: 110, label: '// 40 h' },
      ],
      [
        { at: 0, label: '0' },
        { at: 105, label: '12 h' },
        { at: 300, label: '80 h' },
      ],
      2,
    );
    assert.deepEqual(labels, [
      { at: 100, label: '// 18 h', line: 0, kind: 'break' },
      { at: 110, label: '// 40 h', line: 1, kind: 'break' },
      { at: 0, label: '0', line: 1, kind: 'time' },
      { at: 300, label: '80 h', line: 1, kind: 'time' },
    ]);
  });

  it('groups close purchases of the same kind with their count', () => {
    assert.deepEqual(
      groupMarks(
        [
          { x: 0, item: 'worker' },
          { x: 5, item: 'worker' },
          { x: 21, item: 'worker' },
          { x: 10, item: 'refinery' },
          { x: 50, item: 'worker' },
        ],
        0,
        22,
      ),
      [
        { x: 10, item: 'refinery', count: 1 },
        { x: 11, item: 'worker', count: 3 },
        { x: 50, item: 'worker', count: 1 },
      ],
    );
  });
});

const HOUR = 3_600;

/**
 * A run close to Damso's (D13): about 142 h from the first record to the hole emptied, a few minutes
 * of clicks then a long absence, sessions far apart, and most purchases at the end. The game was
 * left open without workers after the first session: its progress reports do not move the hole.
 */
function damsoRun(): GameHistory {
  const points: HistoryPoint[] = [];
  const purchases: HistoryPurchase[] = [];
  const START = 1e15;
  let removed = 0;
  const point = (elapsedS: number): void => {
    points.push({ elapsedS, mass: START - removed, removedPerS: elapsedS > 0 ? removed / elapsedS : 0 });
  };
  point(0);
  removed = 10;
  point(40);
  removed = 100;
  point(150);
  // Left open, nobody playing: a report every 5 minutes for an hour, the hole does not move.
  for (let at = 300; at <= HOUR; at += 300) point(at);
  /** A session from `from`, `hours` long, removing up to `to` grams with purchases spread over it. */
  const session = (from: number, hours: number, to: number, workers: number, refineries: number): void => {
    const reports = (hours * HOUR) / 300;
    const before = removed;
    for (let k = 1; k <= reports; k++) {
      removed = before * (to / before) ** (k / reports);
      point(Math.ceil(from / 300) * 300 + k * 300 - 300);
    }
    for (let i = 0; i < workers; i++) purchases.push({ elapsedS: from + ((i + 0.5) / workers) * hours * HOUR, item: 'worker' });
    for (let i = 0; i < refineries; i++) {
      purchases.push({ elapsedS: from + ((i + 0.5) / refineries) * hours * HOUR, item: 'refinery' });
    }
  };
  session(19 * HOUR, 1, 1e8, 10, 0);
  session(60 * HOUR, 2, 1e11, 40, 3);
  session(138 * HOUR, 4, 1e15 - 1, 117, 12);
  removed = START;
  point(142 * HOUR + 120);
  return { points, purchases };
}

describe('endChart with a history kept late in the run', () => {
  // Like Damso's save: the history starts at 100 t removed, 50 minutes at a steady rate up to
  // 800 t, then every power of 10 up to the empty hole in the last 90 seconds.
  const points: HistoryPoint[] = [];
  for (let k = 0; k <= 10; k++) {
    const removed = 1e8 + k * 7e7;
    points.push({ elapsedS: 300 * k, mass: 1e15 - removed, removedPerS: 2.5e5 });
  }
  for (let exponent = 9; exponent <= 15; exponent++) {
    points.push({ elapsedS: 3000 + 15 * (exponent - 8), mass: 1e15 - 10 ** exponent, removedPerS: 10 ** exponent / 30 });
  }
  const chart = endChart({ points, purchases: [] }, 500);

  it('shows the hole going down during the long start, not only at the end', () => {
    assert.ok(chart);
    const { mass } = chart;
    assert.equal(mass.points[0]!.y, mass.top);
    assert.equal(mass.points.at(-1)!.y, mass.bottom);
    const start = mass.points[10]!.y - mass.top;
    assert.ok(start > 0.3 * (mass.bottom - mass.top), `${start} px in 50 minutes`);
  });
});

describe('endChart with long absences (D13)', () => {
  const run = damsoRun();
  const last = run.points.at(-1)!.elapsedS;

  for (const width of [500, 260]) {
    describe(`${width} px wide`, () => {
      const chart = endChart(run, width);

      it('fills the whole width, from the first record to the end of the run', () => {
        assert.ok(chart);
        assert.ok(last > 140 * HOUR);
        assert.equal(chart.mass.points[0]!.x, chart.left);
        assert.equal(chart.mass.points.at(-1)!.x, chart.right);
        // Without breaks, the last 4 hours would take less than 3 % of the width; with them, about half.
        const lastSession = chart.mass.points.filter((_, i) => run.points[i]!.elapsedS >= 138 * HOUR);
        const spread = lastSession.at(-1)!.x - lastSession[0]!.x;
        assert.ok(spread > 0.3 * (chart.right - chart.left), `last session ${spread} px`);
      });

      it('shrinks each absence to a break showing the time it skips', () => {
        assert.ok(chart);
        assert.deepEqual(
          chart.breaks.map((gap) => gap.label),
          ['// 19 h', '// 40 h', '// 76 h'],
        );
        const breakLabels = chart.axisLabels.filter((label) => label.kind === 'break');
        assert.deepEqual(
          breakLabels.map((label) => label.label),
          chart.breaks.map((gap) => gap.label),
        );
        const taken = chart.breaks.reduce((sum, gap) => sum + gap.x1 - gap.x0, 0);
        assert.ok(taken <= 0.4 * (chart.right - chart.left) + 1e-9);
      });

      it('puts the reports of the game left open inside the first break', () => {
        assert.ok(chart);
        const first = chart.breaks[0]!;
        const idle = chart.mass.points.filter((_, i) => {
          const at = run.points[i]!.elapsedS;
          return at > 150 && at <= HOUR;
        });
        assert.equal(idle.length, 12);
        for (const point of idle) assert.ok(point.x >= first.x0 && point.x <= first.x1);
      });

      it('keeps the time labels apart from each other', () => {
        assert.ok(chart);
        for (const line of [0, 1]) {
          const xs = chart.axisLabels
            .filter((label) => label.line === line)
            .map((label) => label.at)
            .sort((a, b) => a - b);
          for (let i = 1; i < xs.length; i++) assert.ok(xs[i]! - xs[i - 1]! > 20);
        }
        assert.ok(chart.axisLabels.some((label) => label.kind === 'time' && label.label === '0'));
      });

      it('groups the purchases of the end, keeping their count', () => {
        assert.ok(chart);
        assert.equal(chart.workers, 167);
        assert.equal(chart.refineries, 15);
        const count = (item: string): number =>
          chart.marks.filter((mark) => mark.item === item).reduce((sum, mark) => sum + mark.count, 0);
        assert.equal(count('worker'), 167);
        assert.equal(count('refinery'), 15);
        assert.ok(chart.marks.length < 40, `${chart.marks.length} marks`);
        assert.ok(chart.marks.some((mark) => mark.count > 1));
      });
    });
  }
});
