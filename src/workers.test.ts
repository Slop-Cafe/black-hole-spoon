import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BREAK_MS,
  firstOnBreak,
  hireWorker,
  LEG_MS,
  legMs,
  newWorkers,
  PATCH_BASE_PRICE,
  PATCH_TRIPS,
  patchUpgradePrice,
  phaseProgress,
  QUIT_CHANCE,
  speedUpgradePrice,
  tickWorkers,
  TRIPS_BEFORE_BREAK,
  tripsBeforeBreak,
  upgradePatch,
  upgradeSpeed,
  upgradeWorkerTool,
  whipWorker,
  WORKER_BASE_PRICE,
  workerPrice,
  workersOnBreak,
  type WorkersState,
} from './workers.ts';

/** Unwraps a purchase that must succeed. */
function bought(result: ReturnType<typeof hireWorker>): WorkersState {
  assert.ok(result.ok);
  return result.state;
}

/** A crew of `count` workers, hired for free. */
function crew(count: number): WorkersState {
  let state = newWorkers();
  for (let i = 0; i < count; i++) state = bought(hireWorker(state, Infinity));
  return state;
}

/** Ticks `count` times by `stepMs`, adding up the grams. */
function tickMany(state: WorkersState, count: number, stepMs: number, gramsPerTrip = 1) {
  let grams = 0;
  for (let i = 0; i < count; i++) {
    const result = tickWorkers(state, stepMs, gramsPerTrip);
    state = result.state;
    grams += result.grams;
  }
  return { state, grams };
}

const TRIP_MS = 2 * LEG_MS;

describe('trips', () => {
  it('walks 2.5 s to the hole, then 2.5 s back', () => {
    assert.equal(LEG_MS, 2_500);
    let state = crew(1);
    state = tickWorkers(state, 1_250, 1).state;
    assert.deepEqual(state.workers[0], { phase: 'aller', elapsedMs: 1_250, trips: 0 });
    assert.equal(phaseProgress(state, state.workers[0]!), 0.5);
    state = tickWorkers(state, 1_250, 1).state;
    assert.equal(state.workers[0]!.phase, 'retour');
  });

  it('dumps its load at the end of the round trip, not before', () => {
    const state = crew(1);
    const almost = tickWorkers(state, TRIP_MS - 1, 25);
    assert.equal(almost.grams, 0);
    const done = tickWorkers(almost.state, 1, 25);
    assert.equal(done.grams, 25);
    assert.deepEqual(done.state.workers[0], { phase: 'aller', elapsedMs: 0, trips: 1 });
  });

  it('brings one load per worker', () => {
    assert.equal(tickWorkers(crew(3), TRIP_MS, 10).grams, 30);
  });

  it('does nothing without workers or without time', () => {
    const empty = newWorkers();
    assert.deepEqual(tickWorkers(empty, 60_000, 1), { state: empty, grams: 0 });
    const state = crew(1);
    assert.equal(tickWorkers(state, 0, 1).state, state);
    assert.equal(tickWorkers(state, -5, 1).state, state);
  });
});

describe('cigarette break', () => {
  it('takes a 20 s break after 10 trips, bringing nothing, then walks again, counting from 0', () => {
    assert.equal(TRIPS_BEFORE_BREAK, 10);
    assert.equal(BREAK_MS, 20_000);
    let { state, grams } = tickMany(crew(1), TRIPS_BEFORE_BREAK, TRIP_MS);
    assert.equal(grams, 10);
    assert.deepEqual(state.workers[0], { phase: 'clope', elapsedMs: 0, trips: 10 });
    assert.equal(workersOnBreak(state), 1);

    const smoking = tickWorkers(state, BREAK_MS - 1, 1);
    assert.equal(smoking.grams, 0);
    assert.equal(smoking.state.workers[0]!.phase, 'clope');

    state = tickWorkers(smoking.state, 1, 1).state;
    assert.deepEqual(state.workers[0], { phase: 'aller', elapsedMs: 0, trips: 0 });
    assert.equal(workersOnBreak(state), 0);
    ({ state, grams } = tickMany(state, 1, TRIP_MS));
    assert.equal(grams, 1);
  });
});

describe('nicotine patch', () => {
  it('adds 5 trips before the break at each level: 10, 15, 20', () => {
    assert.equal(PATCH_TRIPS, 5);
    assert.equal(tripsBeforeBreak(0), 10);
    assert.equal(tripsBeforeBreak(1), 15);
    assert.equal(tripsBeforeBreak(2), 20);
  });

  it('makes the whole crew walk 15 trips before a break that still lasts 20 s', () => {
    let state = bought(upgradePatch(crew(2), Infinity));
    state = bought(hireWorker(state, Infinity));
    let grams: number;
    ({ state, grams } = tickMany(state, 14, TRIP_MS));
    assert.equal(grams, 3 * 14);
    assert.equal(workersOnBreak(state), 0);
    ({ state, grams } = tickMany(state, 1, TRIP_MS));
    assert.equal(grams, 3);
    assert.equal(workersOnBreak(state), 3);
    assert.deepEqual(state.workers[0], { phase: 'clope', elapsedMs: 0, trips: 15 });
    state = tickWorkers(state, BREAK_MS - 1, 1).state;
    assert.equal(workersOnBreak(state), 3);
    state = tickWorkers(state, 1, 1).state;
    assert.equal(workersOnBreak(state), 0);
  });

  it('counts the trips already made since the last break', () => {
    let state = tickMany(crew(1), 8, TRIP_MS).state;
    state = bought(upgradePatch(state, Infinity));
    assert.equal(tickMany(state, 6, TRIP_MS).state.workers[0]!.phase, 'aller');
    assert.equal(tickMany(state, 7, TRIP_MS).state.workers[0]!.phase, 'clope');
  });

  it('catches up a long absence with the longer cycle', () => {
    const state = bought(upgradePatch(bought(upgradePatch(crew(1), Infinity)), Infinity));
    const cycle = 20 * TRIP_MS + BREAK_MS;
    const { grams } = tickWorkers(state, 1_000 * cycle, 1);
    assert.equal(grams, 1_000 * 20);
  });

  it('costs matter, more at each level', () => {
    assert.equal(patchUpgradePrice(0), PATCH_BASE_PRICE);
    assert.ok(patchUpgradePrice(1) > patchUpgradePrice(0));
    const result = upgradePatch(newWorkers(), PATCH_BASE_PRICE);
    assert.ok(result.ok);
    assert.equal(result.matter, 0);
    assert.equal(result.state.patchLevel, 1);
    assert.deepEqual(upgradePatch(newWorkers(), PATCH_BASE_PRICE - 1), {
      ok: false,
      reason: 'not-enough-matter',
    });
  });
});

describe('big ticks', () => {
  it('give the same result as many small ones', () => {
    // Workers hired at different times, so they are out of step.
    let state = crew(1);
    state = tickWorkers(state, 3_217, 1).state;
    state = bought(hireWorker(state, Infinity));
    state = tickWorkers(state, 41_003, 1).state;
    state = bought(hireWorker(state, Infinity));

    const total = 1_000_000;
    const big = tickWorkers(state, total, 7);
    const small = tickMany(state, total / 16, 16, 7);
    assert.deepEqual(big.state, small.state);
    assert.equal(big.grams, small.grams);
    assert.ok(big.grams > 0);
  });

  it('catch up a long absence in one call', () => {
    // A full cycle is 10 trips of 5 s and a 20 s break: 70 s at speed 0. A thousand of them is
    // about 19 hours.
    const cycle = TRIPS_BEFORE_BREAK * TRIP_MS + BREAK_MS;
    assert.equal(cycle, 70_000);
    const { state, grams } = tickWorkers(crew(1), 1_000 * cycle, 1);
    assert.equal(grams, 1_000 * TRIPS_BEFORE_BREAK);
    assert.deepEqual(state.workers[0], { phase: 'aller', elapsedMs: 0, trips: 0 });
  });
});

describe('hiring', () => {
  it('costs more for each worker', () => {
    assert.equal(workerPrice(0), WORKER_BASE_PRICE);
    assert.ok(workerPrice(1) > workerPrice(0));
    assert.ok(workerPrice(10) > workerPrice(9));
  });

  it('pays the price and adds a worker who starts walking', () => {
    const result = hireWorker(newWorkers(), 150);
    assert.deepEqual(result, {
      ok: true,
      state: {
        workers: [{ phase: 'aller', elapsedMs: 0, trips: 0 }],
        speedLevel: 0,
        patchLevel: 0,
        toolLevel: 0,
      },
      matter: 50,
    });
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(hireWorker(newWorkers(), WORKER_BASE_PRICE - 1), {
      ok: false,
      reason: 'not-enough-matter',
    });
  });
});

describe('group upgrades', () => {
  it('make every worker walk faster, including those hired later', () => {
    let state = bought(upgradeSpeed(crew(2), Infinity));
    state = bought(hireWorker(state, Infinity));
    const leg = legMs(1);
    assert.ok(leg < LEG_MS);
    const { state: after, grams } = tickWorkers(state, 2 * leg, 1);
    assert.equal(grams, 3);
    assert.ok(after.workers.every((worker) => worker.trips === 1));
  });

  it('keep the progress of workers on their way', () => {
    let state = tickWorkers(crew(1), LEG_MS / 2, 1).state;
    state = bought(upgradeSpeed(state, Infinity));
    assert.equal(state.workers[0]!.phase, 'aller');
    assert.equal(phaseProgress(state, state.workers[0]!), 0.5);
  });

  it('cost matter, more at each level', () => {
    const result = upgradeSpeed(newWorkers(), speedUpgradePrice(0));
    assert.ok(result.ok);
    assert.equal(result.matter, 0);
    assert.equal(result.state.speedLevel, 1);
    assert.ok(speedUpgradePrice(1) > speedUpgradePrice(0));
    assert.deepEqual(upgradeSpeed(newWorkers(), 0), { ok: false, reason: 'not-enough-matter' });
  });

  it('give the whole crew the next tool, at the price of the catalog', () => {
    const result = upgradeWorkerTool(crew(2), 600, 500);
    assert.ok(result.ok);
    assert.equal(result.state.toolLevel, 1);
    assert.equal(result.matter, 100);
    assert.deepEqual(upgradeWorkerTool(crew(2), 499, 500), {
      ok: false,
      reason: 'not-enough-matter',
    });
  });
});

describe('whip', () => {
  /** A crew of `count` workers, all on a cigarette break, halfway through it. */
  function smoking(count: number): WorkersState {
    const state = crew(count);
    const worker = { phase: 'clope' as const, elapsedMs: BREAK_MS / 2, trips: TRIPS_BEFORE_BREAK };
    return { ...state, workers: state.workers.map(() => ({ ...worker })) };
  }

  it('ends the break at once: the worker walks back to the hole, trips counted from zero', () => {
    const state = smoking(2);
    const { state: whipped, outcome } = whipWorker(state, 1, 0.5);
    assert.equal(outcome, 'back-to-work');
    assert.deepEqual(whipped.workers[1], { phase: 'aller', elapsedMs: 0, trips: 0 });
    assert.deepEqual(whipped.workers[0], state.workers[0]);
    assert.equal(workersOnBreak(whipped), 1);
    // A full cycle of trips again before the next break.
    const later = tickWorkers(whipped, (TRIPS_BEFORE_BREAK * 2 - 1) * LEG_MS, 1).state;
    assert.equal(later.workers[1]!.phase, 'retour');
  });

  it('makes the worker quit when the roll is under 10 %: the crew shrinks and the next hire costs less', () => {
    assert.equal(QUIT_CHANCE, 0.1);
    const state = smoking(3);
    const { state: left, outcome } = whipWorker(state, 0, 0.05);
    assert.equal(outcome, 'quit');
    assert.equal(left.workers.length, 2);
    assert.equal(workerPrice(left.workers.length), workerPrice(2));
    assert.ok(workerPrice(left.workers.length) < workerPrice(state.workers.length));
    assert.equal(whipWorker(state, 0, QUIT_CHANCE).outcome, 'back-to-work');
  });

  it('does nothing to a worker who is walking, or to nobody', () => {
    const state = crew(2);
    assert.deepEqual(whipWorker(state, 0, 0), { state, outcome: 'not-on-break' });
    assert.deepEqual(whipWorker(state, 5, 0), { state, outcome: 'not-on-break' });
    const back = tickWorkers(state, LEG_MS + 10, 1).state;
    assert.equal(back.workers[0]!.phase, 'retour');
    assert.deepEqual(whipWorker(back, 0, 0), { state: back, outcome: 'not-on-break' });
  });

  it('finds the first worker on a break, or -1', () => {
    assert.equal(firstOnBreak(crew(3)), -1);
    const state = crew(3);
    state.workers[2] = { phase: 'clope', elapsedMs: 0, trips: TRIPS_BEFORE_BREAK };
    assert.equal(firstOnBreak(state), 2);
  });

  it('sends about 10 % of the whipped workers away over many lashes', () => {
    let quit = 0;
    const lashes = 1_000;
    for (let i = 0; i < lashes; i++) {
      // Rolls spread evenly over [0, 1), like Math.random() over many lashes.
      if (whipWorker(smoking(1), 0, (i * 0.618_033_988_75) % 1).outcome === 'quit') quit += 1;
    }
    assert.ok(Math.abs(quit / lashes - QUIT_CHANCE) < 0.01, `${quit} / ${lashes}`);
  });
});
