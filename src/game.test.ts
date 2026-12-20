import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildBuilding,
  buildRefinery,
  buyTool,
  click,
  crewIsFull,
  exportSave,
  type GameEvent,
  type GameState,
  gramsPerClick,
  gramsPerTrip,
  hireWorker,
  housing,
  importSave,
  isComplete,
  MILESTONES,
  newGame,
  newHistory,
  nextToolPrice,
  remainingFraction,
  restart,
  SAVE_VERSION,
  START_MASS,
  tick,
  toggleRefineries,
  toolGradePrice,
  upgradeCrewPatch,
  upgradeCrewSpeed,
  upgradeCrewTool,
  upgradeTool,
  whipWorker,
} from './game.ts';
import { BUILDINGS, newBuildings, REFINERY_BASE_PRICE } from './buildings.ts';
import { TOOLS, toolPrice } from './tools.ts';
import { BREAK_MS, LEG_MS, legMs, newWorkers, patchUpgradePrice, workerPrice } from './workers.ts';

/** Clicks `count` times, one every `stepMs`, from `start`. */
function clickMany(state: GameState, count: number, start = 1_000, stepMs = 100) {
  const events: GameEvent[] = [];
  for (let i = 0; i < count; i++) {
    const result = click(state, start + i * stepMs);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

describe('newGame', () => {
  it('starts with a full black hole of 10^15 g and a teaspoon', () => {
    const state = newGame();
    assert.equal(state.startMass, START_MASS);
    assert.equal(state.mass, 1e15);
    assert.equal(state.matter, 0);
    assert.equal(state.tool, 0);
    assert.equal(gramsPerClick(state), 1);
    assert.equal(remainingFraction(state), 1);
  });
});

describe('click', () => {
  it('takes 1 g from the hole into the stock and starts the clock', () => {
    const { state, events } = clickMany(newGame(), 3);
    assert.equal(state.mass, START_MASS - 3);
    assert.equal(state.matter, 3);
    assert.equal(state.startedAt, 1_000);
    assert.deepEqual(events, []);
  });

  it('shrinks the remaining fraction', () => {
    const { state } = clickMany(newGame(100), 25);
    assert.equal(remainingFraction(state), 0.75);
  });

  it('sends a milestone at 10 g, 1 kg and 1 Gt removed', () => {
    const ten = { ...newGame(), mass: START_MASS - 9, matter: 9 };
    assert.deepEqual(click(ten, 0).events, [
      { type: 'milestone', payload: { name: 'removed-10g', value: 10 } },
    ]);
    const kilo = { ...newGame(), mass: START_MASS - 999 };
    assert.deepEqual(click(kilo, 0).events, [
      { type: 'milestone', payload: { name: 'removed-1kg', value: 1e3 } },
    ]);
    const last = { ...newGame(), mass: 1 };
    assert.deepEqual(click(last, 0).events[0], {
      type: 'milestone',
      payload: { name: 'removed-1Gt', value: 1e15 },
    });
  });

  it('sends a milestone at each power of 10 crossed in a run, once each', () => {
    let state: GameState = newGame();
    const events: GameEvent[] = [];
    let now = 0;
    // A few clicks with each tool, then the supertanker in neutronium until the hole is empty.
    for (let tool = 0; tool < TOOLS.length && !isComplete(state); tool++) {
      for (let i = 0; i < 30 && !isComplete(state); i++) {
        const result = click({ ...state, tool, toolGrade: tool === TOOLS.length - 1 ? 3 : 0 }, now++);
        state = result.state;
        events.push(...result.events);
      }
    }
    while (!isComplete(state)) {
      const result = click(state, now++);
      state = result.state;
      events.push(...result.events);
    }
    const milestones = events.flatMap((event) => (event.type === 'milestone' ? [event.payload] : []));
    assert.deepEqual(
      milestones.map((milestone) => milestone.name),
      ['10g', '100g', '1kg', '10kg', '100kg', '1t', '10t', '100t', '1kt', '10kt', '100kt', '1Mt', '10Mt', '100Mt', '1Gt'].map(
        (name) => `removed-${name}`,
      ),
    );
    assert.deepEqual(
      milestones.map((milestone) => milestone.value),
      Array.from({ length: 15 }, (_, i) => 10 ** (i + 1)),
    );
  });

  it('never takes more than what is left', () => {
    const { state } = click({ ...newGame(10), tool: 1 }, 0);
    assert.equal(state.mass, 0);
    assert.equal(state.matter, 10);
  });

  it('completes the run when the hole is empty, with its duration', () => {
    const { state, events } = clickMany(newGame(100), 100);
    // 99 intervals of 100 ms between the first and the last click.
    assert.equal(state.mass, 0);
    assert.equal(state.matter, 100);
    assert.equal(state.completedAt, 1_000 + 99 * 100);
    assert.equal(state.runs, 1);
    assert.equal(state.bestDurationS, 9.9);
    assert.equal(remainingFraction(state), 0);
    assert.deepEqual(events.slice(-2), [
      { type: 'game_completed', payload: { duration_s: 9.9 } },
      { type: 'x.hole_emptied', payload: { duration_s: 9.9 } },
    ]);
  });

  it('ignores clicks once the run is complete', () => {
    const done = clickMany(newGame(100), 100).state;
    const after = click(done, 99_999);
    assert.equal(after.state, done);
    assert.deepEqual(after.events, []);
  });
});

describe('tool materials', () => {
  it('goes from wood to iron, diamond and neutronium, each click taking more', () => {
    // The teaspoon is 25 times smaller than the tablespoon: each material multiplies a click by 25^¼ = √5 (D7).
    const root5 = Math.sqrt(5);
    let state: GameState = { ...newGame(), matter: 100 * (1 + root5 + 5) };
    const events: GameEvent[] = [];
    const perClick = [gramsPerClick(state)];
    for (let i = 0; i < 3; i++) {
      const result = upgradeTool(state);
      state = result.state;
      events.push(...result.events);
      perClick.push(gramsPerClick(state));
    }
    const expected = [1, root5, 5, 5 * root5];
    perClick.forEach((grams, i) => assert.ok(Math.abs(grams - (expected[i] ?? 0)) < 1e-9, `${grams}`));
    assert.equal(state.toolGrade, 3);
    assert.ok(Math.abs(state.matter) < 1e-9);
    assert.deepEqual(
      events.filter((event) => event.type === 'x.tool_graded'),
      [
        { type: 'x.tool_graded', payload: { tier: 1, grade: 2 } },
        { type: 'x.tool_graded', payload: { tier: 1, grade: 3 } },
        { type: 'x.tool_graded', payload: { tier: 1, grade: 4 } },
      ],
    );
    const spent = events.flatMap((event) => (event.type === 'x.matter_spent' ? [event.payload] : []));
    assert.deepEqual(spent.map((payload) => payload.item), ['tool_grade', 'tool_grade', 'tool_grade']);
    [100, 100 * root5, 500].forEach((price, i) =>
      assert.ok(Math.abs((spent[i]?.grams ?? 0) - price) < 1e-9, `${spent[i]?.grams}`),
    );
  });

  it('costs 100 clicks in the current material', () => {
    assert.equal(toolGradePrice({ ...newGame(), tool: 1 }), 2_500);
    assert.equal(toolGradePrice({ ...newGame(), tool: 1, toolGrade: 2 }), 100 * 2 * 25);
    assert.equal(toolGradePrice({ ...newGame(), toolGrade: 3 }), null);
  });

  it('does nothing in neutronium, or without enough matter', () => {
    const neutronium = { ...newGame(), toolGrade: 3, matter: 1e15 };
    assert.deepEqual(upgradeTool(neutronium), { state: neutronium, events: [] });
    const broke = { ...newGame(), matter: 99 };
    assert.deepEqual(upgradeTool(broke), { state: broke, events: [] });
  });

  it('does nothing once the run is complete', () => {
    const done = { ...clickMany(newGame(100), 100).state, matter: 1e6 };
    assert.deepEqual(upgradeTool(done), { state: done, events: [] });
  });
});

describe('buyTool', () => {
  it('buys the next tool in neutronium, for 500 clicks; it comes in wood', () => {
    const price = 500 * 25 ** 0.75;
    const state = { ...newGame(), toolGrade: 3, matter: price + 100 };
    assert.equal(nextToolPrice(state), price);
    const { state: next, events } = buyTool(state);
    assert.equal(next.tool, 1);
    assert.equal(next.toolGrade, 0);
    assert.ok(Math.abs(next.matter - 100) < 1e-9);
    assert.deepEqual(events.slice(0, 1), [{ type: 'x.tool_bought', payload: { tier: 2 } }]);
    const [, spent] = events;
    assert.equal(spent?.type, 'x.matter_spent');
    assert.ok(spent?.type === 'x.matter_spent' && Math.abs(spent.payload.grams - price) < 1e-9);
    assert.equal(spent.payload.item, 'tool');
  });

  it('makes each click take the capacity of the new tool, in wood', () => {
    const state = buyTool({ ...newGame(), toolGrade: 3, matter: 6_000 }).state;
    assert.equal(gramsPerClick(state), 25);
    const after = click(state, 0).state;
    assert.equal(after.mass, START_MASS - 25);
    assert.equal(after.matter, 6_000 - 500 * 25 ** 0.75 + 25);
  });

  it('does nothing before neutronium', () => {
    for (const toolGrade of [0, 1, 2]) {
      const state = { ...newGame(), toolGrade, matter: 1e15 };
      assert.deepEqual(buyTool(state), { state, events: [] });
    }
  });

  it('does nothing without enough matter', () => {
    const state = { ...newGame(), toolGrade: 3, matter: 5_590 };
    assert.deepEqual(buyTool(state), { state, events: [] });
  });

  it('climbs from the teaspoon to the supertanker, then has nothing left to buy', () => {
    let state: GameState = { ...newGame(), matter: 1e18 };
    const tiers: number[] = [];
    for (let i = 1; i < TOOLS.length; i++) {
      for (let grade = 0; grade < 3; grade++) state = upgradeTool(state).state;
      const result = buyTool(state);
      state = result.state;
      for (const event of result.events) if (event.type === 'x.tool_bought') tiers.push(event.payload.tier);
    }
    assert.deepEqual(tiers, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    assert.equal(gramsPerClick(state), 275_000e6);
    for (let grade = 0; grade < 3; grade++) state = upgradeTool(state).state;
    assert.equal(gramsPerClick(state), 10 * 275_000e6);
    assert.equal(nextToolPrice(state), null);
    assert.deepEqual(buyTool(state), { state, events: [] });
  });

  it('does nothing once the run is complete', () => {
    const done = { ...clickMany(newGame(100), 100).state, toolGrade: 3, matter: 1e6 };
    assert.deepEqual(buyTool(done), { state: done, events: [] });
  });
});

/** A started run with `count` workers hired, and nothing left in stock. */
function hired(count: number, startMass = START_MASS): GameState {
  let state: GameState = { ...newGame(startMass), startedAt: 0, matter: 1e6 };
  for (let i = 0; i < count; i++) state = hireWorker(state).state;
  return { ...state, matter: 0 };
}

/** Ticks every `stepMs` from `from` to `to`. */
function tickMany(state: GameState, from: number, to: number, stepMs = 100) {
  const events: GameEvent[] = [];
  for (let now = from; now <= to; now += stepMs) {
    const result = tick(state, now);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

describe('workers', () => {
  it('hires workers with matter, at a growing price', () => {
    const state = hireWorker({ ...newGame(), matter: workerPrice(0) + 5 }).state;
    assert.equal(state.workers.workers.length, 1);
    assert.equal(state.matter, 5);
    const broke = { ...newGame(), matter: workerPrice(0) - 1 };
    assert.deepEqual(hireWorker(broke), { state: broke, events: [] });
  });

  it('houses 5 workers at most in the starting shack', () => {
    const state = hired(7);
    assert.equal(housing(state), 5);
    assert.equal(state.workers.workers.length, 5);
  });

  it('starts the clock on the first tick, without progress', () => {
    const { state } = tick(hired(1), 50_000);
    assert.equal(state.tickedAt, 50_000);
    assert.equal(state.matter, 0);
    assert.equal(state.workers.workers[0]?.elapsedMs, 0);
  });

  it('brings a load back at the end of each round trip, not before', () => {
    let state = tick(hired(1), 0).state;
    state = tick(state, 2 * LEG_MS - 1).state;
    assert.equal(state.matter, 0);
    state = tick(state, 2 * LEG_MS).state;
    assert.equal(state.matter, gramsPerTrip(state));
    assert.equal(state.mass, START_MASS - 1);
  });

  it('smokes for 20 s after 10 trips, bringing nothing, then goes back to work', () => {
    const cycle = 10 * 2 * LEG_MS;
    let state = tickMany(tick(hired(1), 0).state, 0, cycle).state;
    assert.equal(state.matter, 10);
    assert.equal(state.workers.workers[0]?.phase, 'clope');
    state = tickMany(state, cycle, cycle + BREAK_MS + 2 * LEG_MS - 100).state;
    assert.equal(state.matter, 10);
    state = tick(state, cycle + BREAK_MS + 2 * LEG_MS).state;
    assert.equal(state.matter, 11);
  });

  it('catches up in one tick after a while in the background', () => {
    const start = tick(hired(2), 0).state;
    const slow = tickMany(start, 0, 120_000, 250).state;
    const fast = tick(start, 120_000).state;
    assert.equal(fast.matter, slow.matter);
    assert.deepEqual(fast.workers, slow.workers);
  });

  it('upgrades the whole crew, workers hired later included', () => {
    let state = { ...hired(2), matter: 1e9 };
    state = upgradeCrewSpeed(upgradeCrewTool(state).state).state;
    assert.equal(state.workers.speedLevel, 1);
    assert.equal(state.workers.toolLevel, 1);
    assert.equal(state.matter, 1e9 - toolPrice(1) - 1_000);
    state = hireWorker(state).state;
    assert.equal(state.workers.workers.length, 3);
    // Every worker, the new one too, brings the tablespoon's 25 g, at the faster pace.
    state = tick(tick({ ...state, matter: 0 }, 0).state, 2 * legMs(1)).state;
    assert.equal(state.matter, 3 * 25);
  });

  it('gives the whole crew a nicotine patch for matter: 15 trips before the break', () => {
    let state = upgradeCrewPatch({ ...hired(1), matter: patchUpgradePrice(0) }).state;
    assert.equal(state.workers.patchLevel, 1);
    assert.equal(state.matter, 0);
    assert.deepEqual(upgradeCrewPatch(state), { state, events: [] });
    state = hireWorker({ ...state, matter: 1e9 }).state;
    state = tick({ ...state, matter: 0 }, 0).state;
    state = tick(state, 15 * 2 * LEG_MS - 1).state;
    assert.equal(state.matter, 2 * 14);
    state = tick(state, 15 * 2 * LEG_MS).state;
    assert.equal(state.matter, 2 * 15);
    assert.ok(state.workers.workers.every((worker) => worker.phase === 'clope'));
  });

  it('gives the crew no tool past the supertanker', () => {
    const state = { ...hired(1), matter: 1e15, workers: { ...newWorkers(), toolLevel: TOOLS.length - 1 } };
    assert.deepEqual(upgradeCrewTool(state), { state, events: [] });
  });

  it('can empty the hole on their own and finish the run', () => {
    const start = tick(hired(5, 20), 0).state;
    const { state, events } = tick(start, 4 * 2 * LEG_MS);
    assert.equal(state.mass, 0);
    assert.equal(state.matter, 20);
    assert.equal(state.completedAt, 4 * 2 * LEG_MS);
    assert.deepEqual(
      events.map((event) => event.type),
      ['milestone', 'game_completed', 'x.hole_emptied'],
    );
    assert.deepEqual(tick(state, 60_000), { state, events: [] });
  });
});

describe('whip', () => {
  /** A full shack whose workers are all on a cigarette break. */
  function smokingShack(): GameState {
    const state = hired(5);
    const workers = state.workers.workers.map(() => ({ phase: 'clope' as const, elapsedMs: 0, trips: 10 }));
    return { ...state, workers: { ...state.workers, workers } };
  }

  it('sends a smoker back to work, for free', () => {
    const state = smokingShack();
    const { state: whipped, outcome } = whipWorker(state, 0, 0.9);
    assert.equal(outcome, 'back-to-work');
    assert.equal(whipped.workers.workers[0]?.phase, 'aller');
    assert.equal(whipped.matter, state.matter);
  });

  it('frees a bed when the worker quits: hiring is possible again, at the price of the crew left', () => {
    const state = smokingShack();
    assert.equal(crewIsFull(state), true);
    const { state: left, outcome } = whipWorker(state, 2, 0);
    assert.equal(outcome, 'quit');
    assert.equal(left.workers.workers.length, 4);
    assert.equal(crewIsFull(left), false);
    const rehired = hireWorker({ ...left, matter: workerPrice(4) });
    assert.equal(rehired.state.workers.workers.length, 5);
    assert.equal(rehired.state.matter, 0);
  });

  it('does nothing once the hole is empty', () => {
    const done = { ...smokingShack(), completedAt: 1 };
    assert.deepEqual(whipWorker(done, 0, 0), { state: done, outcome: 'not-on-break' });
  });
});

describe('progress reports', () => {
  const progress = (events: GameEvent[]) =>
    events.flatMap((event) => (event.type === 'x.progress' ? [event.payload] : []));

  it('sends a report every 5 minutes of the run', () => {
    const start = tick(hired(2), 0).state;
    const { state, events } = tickMany(start, 100, 10 * 60_000 + 50_000);
    const reports = progress(events);
    assert.deepEqual(
      reports.map((report) => report.elapsed_s),
      [300, 600],
    );
    const [first] = reports;
    assert.ok(first);
    assert.equal(first.mass_g + first.removed_g, START_MASS);
    assert.ok(first.removed_g > 0);
    assert.equal(first.removed_per_s, first.removed_g / 300);
    assert.ok(state.mass < START_MASS);
  });

  it('sends every report it missed when a tab in the background catches up', () => {
    const start = tick(hired(2), 0).state;
    const slow = tickMany(start, 100, 16 * 60_000);
    const fast = tick(start, 16 * 60_000);
    assert.equal(progress(fast.events).length, 3);
    assert.deepEqual(progress(fast.events), progress(slow.events));
    assert.equal(fast.state.matter, slow.state.matter);
    // Each report once: the next tick sends nothing until the next 5 minutes.
    assert.deepEqual(progress(tick(fast.state, 16 * 60_000 + 100).events), []);
  });

  it('sends no report before the first click, nor after the end of the run', () => {
    const idle = tick({ ...newGame(), tickedAt: 0 }, 20 * 60_000);
    assert.deepEqual(progress(idle.events), []);
    const start = tick(hired(5, 20), 0).state;
    const done = tick(start, 20 * 60_000);
    assert.ok(isComplete(done.state));
    assert.deepEqual(progress(done.events), []);
  });
});

describe('purchases', () => {
  it('sends the hire and the matter spent when a worker is hired', () => {
    const { events } = hireWorker({ ...newGame(), matter: 1e6 });
    assert.deepEqual(events, [
      { type: 'x.worker_hired', payload: { workers: 1 } },
      { type: 'x.matter_spent', payload: { grams: workerPrice(0), item: 'worker' } },
    ]);
  });

  it('sends the refinery and the matter spent when a refinery is bought', () => {
    const { events } = buildRefinery({ ...newGame(), matter: 1e6 });
    assert.deepEqual(events, [
      { type: 'x.refinery_built', payload: { refineries: 1 } },
      { type: 'x.matter_spent', payload: { grams: REFINERY_BASE_PRICE, item: 'refinery' } },
    ]);
  });

  it('sends the matter spent on each upgrade of the crew', () => {
    const state = { ...hired(1), matter: 1e9 };
    assert.deepEqual(upgradeCrewSpeed(state).events, [
      { type: 'x.matter_spent', payload: { grams: 1_000, item: 'crew_speed' } },
    ]);
    assert.deepEqual(upgradeCrewPatch(state).events, [
      { type: 'x.matter_spent', payload: { grams: patchUpgradePrice(0), item: 'crew_patch' } },
    ]);
    assert.deepEqual(upgradeCrewTool(state).events, [
      { type: 'x.matter_spent', payload: { grams: toolPrice(1), item: 'crew_tool' } },
    ]);
  });

  it('sends the refined matter spent on a building', () => {
    const [first] = BUILDINGS;
    assert.ok(first);
    const { events } = buildBuilding({ ...newGame(), refined: first.priceRefinedG }, first.id);
    assert.deepEqual(events, [
      { type: 'x.matter_spent', payload: { grams: first.priceRefinedG, item: 'building' } },
    ]);
  });
});

describe('refineries and buildings', () => {
  it('builds a refinery with matter', () => {
    const state = buildRefinery({ ...newGame(), matter: REFINERY_BASE_PRICE + 7 }).state;
    assert.equal(state.buildings.refineries, 1);
    assert.equal(state.matter, 7);
    const broke = { ...newGame(), matter: REFINERY_BASE_PRICE - 1 };
    assert.deepEqual(buildRefinery(broke), { state: broke, events: [] });
  });

  it('turns matter into refined matter on each tick', () => {
    const start = { ...newGame(), startedAt: 0, matter: 1e6, buildings: { ...newBuildings(), refineries: 2 } };
    let state = tick(start, 0).state;
    state = tick(state, 5_000).state;
    assert.equal(state.refined, 10);
    assert.equal(state.matter, 1e6 - 10_000);
    assert.equal(state.mass, START_MASS);
  });

  it('refines nothing without matter, and never more than the stock', () => {
    const start = { ...newGame(), startedAt: 0, matter: 1_500, buildings: { ...newBuildings(), refineries: 1 } };
    const state = tick(tick(start, 0).state, 60_000).state;
    assert.equal(state.matter, 0);
    assert.equal(state.refined, 1.5);
    assert.deepEqual(tick(state, 120_000).state.refined, 1.5);
  });

  it('switched off for 10 s, leaves matter and refined matter as they are', () => {
    const start = { ...newGame(), startedAt: 0, matter: 1e6, refined: 4, buildings: { ...newBuildings(), refineries: 2 } };
    let state = toggleRefineries(tick(start, 0).state);
    assert.equal(state.buildings.refineriesOn, false);
    state = tick(state, 10_000).state;
    assert.equal(state.matter, 1e6);
    assert.equal(state.refined, 4);
  });

  it('switched back on, refines again at the same pace', () => {
    const start = { ...newGame(), startedAt: 0, matter: 1e6, buildings: { ...newBuildings(), refineries: 2 } };
    let state = toggleRefineries(tick(start, 0).state);
    state = toggleRefineries(tick(state, 10_000).state);
    assert.equal(state.buildings.refineriesOn, true);
    state = tick(state, 15_000).state;
    assert.equal(state.refined, 10);
    assert.equal(state.matter, 1e6 - 10_000);
  });

  it('leaves the switch alone once the run is complete', () => {
    const done = clickMany(newGame(100), 100).state;
    assert.deepEqual(toggleRefineries(done), done);
  });

  it('builds a building with refined matter, which lets the crew grow', () => {
    const [first] = BUILDINGS;
    assert.ok(first);
    const full = { ...hired(5), refined: first.priceRefinedG + 3, matter: 1e9 };
    assert.deepEqual(hireWorker(full), { state: full, events: [] });
    const state = buildBuilding(full, first.id).state;
    assert.equal(state.refined, 3);
    assert.equal(state.matter, 1e9);
    assert.equal(housing(state), 5 + first.housing);
    assert.equal(hireWorker(state).state.workers.workers.length, 6);
  });

  it('builds nothing without enough refined matter', () => {
    const [first] = BUILDINGS;
    assert.ok(first);
    const broke = { ...newGame(), matter: 1e12, refined: first.priceRefinedG - 1 };
    assert.deepEqual(buildBuilding(broke, first.id), { state: broke, events: [] });
  });
});

describe('restart', () => {
  it('starts a new run from the same mass and keeps the record', () => {
    const first = clickMany(newGame(100), 100, 0, 100).state;
    const second = clickMany(restart(first), 100, 50_000, 10).state;
    assert.equal(second.runs, 2);
    assert.equal(second.bestDurationS, 0.99);
    const third = restart(second);
    assert.equal(third.startMass, 100);
    assert.equal(third.mass, 100);
    assert.equal(third.matter, 0);
    assert.equal(third.tool, 0);
    assert.equal(third.startedAt, null);
    assert.equal(third.bestDurationS, 0.99);
  });

  it('empties the history of the run', () => {
    const first = hireWorker({ ...clickMany(newGame(100), 100).state, matter: 1e6 }).state;
    assert.notDeepEqual(first.history, newHistory());
    assert.deepEqual(restart(first).history, newHistory());
  });
});

describe('history', () => {
  it('starts empty', () => {
    assert.deepEqual(newGame().history, newHistory());
  });

  it('marks the start of the run, each power of 10 removed and the empty hole', () => {
    // 100 clicks of 1 g, one every 100 ms from 1 s: 10 g at 1.9 s, empty at 10.9 s.
    const { state } = clickMany(newGame(100), 100);
    assert.deepEqual(state.history.points, [
      { elapsedS: 0, mass: 100, removedPerS: 0 },
      { elapsedS: 0.9, mass: 90, removedPerS: 10 / 0.9 },
      { elapsedS: 9.9, mass: 0, removedPerS: 100 / 9.9 },
    ]);
  });

  it('adds a point every 5 minutes, and stays small: not one per tick', () => {
    const start = tick(hired(2), 0).state;
    const { state, events } = tickMany(start, 100, 10 * 60_000 + 50_000);
    const elapsed = state.history.points.map((point) => point.elapsedS);
    assert.ok(elapsed.includes(300));
    assert.ok(elapsed.includes(600));
    const milestones = events.filter((event) => event.type === 'milestone').length;
    assert.ok(milestones > 0);
    assert.equal(state.history.points.length, milestones + 2);
    assert.ok(state.history.points.length <= MILESTONES.length + 2);
    assert.deepEqual(elapsed, [...elapsed].sort((a, b) => a - b));
    const at300 = state.history.points.find((point) => point.elapsedS === 300);
    const report = events.find((event) => event.type === 'x.progress');
    assert.ok(at300 && report?.type === 'x.progress');
    assert.equal(at300.mass, report.payload.mass_g);
    assert.equal(at300.removedPerS, report.payload.removed_per_s);
  });

  it('lists the workers hired and the refineries bought, at the time of the last tick', () => {
    let state = { ...click(newGame(), 1_000).state, matter: 1e9 };
    state = tick(tick(state, 1_000).state, 4_000).state;
    state = hireWorker(state).state;
    state = buildRefinery(state).state;
    state = upgradeCrewSpeed(state).state;
    state = hireWorker({ ...state, tickedAt: 7_500 }).state;
    assert.deepEqual(state.history.purchases, [
      { elapsedS: 3, item: 'worker' },
      { elapsedS: 3, item: 'refinery' },
      { elapsedS: 6.5, item: 'worker' },
    ]);
    const broke = { ...state, matter: 0 };
    assert.deepEqual(hireWorker(broke).state.history, broke.history);
    assert.deepEqual(buildRefinery(broke).state.history, broke.history);
  });
});

describe('save', () => {
  it('round-trips through JSON', () => {
    const playing = upgradeTool(buyTool({ ...clickMany(newGame(), 42).state, toolGrade: 3, matter: 1e4 }).state).state;
    assert.equal(playing.tool, 1);
    assert.equal(playing.toolGrade, 1);
    assert.deepEqual(importSave(exportSave(playing)), playing);
    const done = clickMany(newGame(100), 100).state;
    assert.deepEqual(importSave(exportSave(done)), done);
  });

  it('converts a save of version 2 with the teaspoon in hand', () => {
    const v2 = {
      version: 2,
      startMass: 1e15,
      mass: 1e15 - 42,
      matter: 42,
      gramsPerClick: 1,
      startedAt: 1_000,
      completedAt: null,
      runs: 1,
      bestDurationS: 12.5,
    };
    assert.deepEqual(importSave(JSON.stringify(v2)), {
      version: SAVE_VERSION,
      startMass: 1e15,
      mass: 1e15 - 42,
      matter: 42,
      tool: 0,
      toolGrade: 0,
      workers: newWorkers(),
      buildings: newBuildings(),
      refined: 0,
      tickedAt: null,
      startedAt: 1_000,
      completedAt: null,
      runs: 1,
      bestDurationS: 12.5,
      history: newHistory(),
    });
  });

  it('converts a save of version 3 with no worker', () => {
    const v3 = { ...JSON.parse(exportSave({ ...newGame(), tool: 2 })), version: 3 };
    delete v3.toolGrade;
    delete v3.workers;
    delete v3.buildings;
    delete v3.refined;
    delete v3.tickedAt;
    const state = importSave(JSON.stringify(v3));
    assert.equal(state.version, SAVE_VERSION);
    assert.equal(state.tool, 2);
    assert.deepEqual(state.workers, newWorkers());
  });

  it('converts a save of version 4 with no refinery nor building, and keeps the crew', () => {
    const crewed = hired(2);
    const v4 = { ...JSON.parse(exportSave(crewed)), version: 4 };
    delete v4.toolGrade;
    delete v4.buildings;
    delete v4.refined;
    const state = importSave(JSON.stringify(v4));
    assert.equal(state.version, SAVE_VERSION);
    assert.deepEqual(state.workers, crewed.workers);
    assert.deepEqual(state.buildings, newBuildings());
    assert.equal(state.refined, 0);
  });

  it('converts a save of version 5: its tool comes in wood', () => {
    const v5 = { ...JSON.parse(exportSave({ ...hired(1), tool: 4, refined: 12 })), version: 5 };
    delete v5.toolGrade;
    const state = importSave(JSON.stringify(v5));
    assert.equal(state.version, SAVE_VERSION);
    assert.equal(state.tool, 4);
    assert.equal(state.toolGrade, 0);
    assert.equal(state.refined, 12);
    assert.equal(state.workers.workers.length, 1);
  });

  it('converts a save of version 6: no nicotine patch, trips counted since the last break', () => {
    const playing = { ...hired(2), toolGrade: 2 };
    const crew = {
      ...playing.workers,
      workers: [
        { phase: 'retour', elapsedMs: 100, trips: 37 },
        { phase: 'clope', elapsedMs: 5_000, trips: 30 },
      ],
    };
    const v6 = { ...JSON.parse(exportSave(playing)), version: 6, workers: crew };
    delete v6.workers.patchLevel;
    const state = importSave(JSON.stringify(v6));
    assert.equal(state.version, SAVE_VERSION);
    assert.equal(state.toolGrade, 2);
    assert.equal(state.workers.patchLevel, 0);
    assert.deepEqual(state.workers.workers, [
      { phase: 'retour', elapsedMs: 100, trips: 7 },
      { phase: 'clope', elapsedMs: 5_000, trips: 30 },
    ]);
  });

  it('converts a save of version 7: its refineries come back on', () => {
    const v7 = { ...JSON.parse(exportSave(buildRefinery({ ...newGame(), matter: 2e6 }).state)), version: 7 };
    delete v7.buildings.refineriesOn;
    const state = importSave(JSON.stringify(v7));
    assert.equal(state.version, SAVE_VERSION);
    assert.equal(state.buildings.refineries, 1);
    assert.equal(state.buildings.refineriesOn, true);
  });

  it('converts a save of version 8: its run starts with an empty history', () => {
    const v8 = { ...JSON.parse(exportSave(clickMany(newGame(), 42).state)), version: 8 };
    delete v8.history;
    const state = importSave(JSON.stringify(v8));
    assert.equal(state.version, SAVE_VERSION);
    assert.equal(state.matter, 42);
    assert.deepEqual(state.history, newHistory());
  });

  it('round-trips the history of the run', () => {
    const playing = hireWorker({ ...clickMany(newGame(100), 50).state, matter: 1e6 }).state;
    assert.equal(playing.history.points.length, 2);
    assert.equal(playing.history.purchases.length, 1);
    assert.deepEqual(importSave(exportSave(playing)), playing);
  });

  it('round-trips refineries switched off', () => {
    const off = toggleRefineries(buildRefinery({ ...newGame(), matter: 2e6 }).state);
    assert.equal(off.buildings.refineriesOn, false);
    assert.deepEqual(importSave(exportSave(off)), off);
  });

  it('round-trips the nicotine patch level', () => {
    const patched = upgradeCrewPatch(upgradeCrewPatch({ ...hired(1), matter: 1e9 }).state).state;
    assert.equal(patched.workers.patchLevel, 2);
    assert.deepEqual(importSave(exportSave(patched)), patched);
  });

  it('round-trips refineries, buildings and refined matter', () => {
    const [first] = BUILDINGS;
    assert.ok(first);
    const built = buildBuilding(
      { ...buildRefinery({ ...newGame(), startedAt: 0, matter: 2e6 }).state, refined: 1e3 },
      first.id,
    ).state;
    assert.deepEqual(importSave(exportSave(built)), built);
  });

  it('keeps the crew but not the clock: no progress while the game is closed', () => {
    const playing = tick(tick(hired(3), 0).state, 7_000).state;
    const loaded = importSave(exportSave(playing));
    assert.deepEqual(loaded.workers, playing.workers);
    assert.equal(loaded.tickedAt, null);
    const reopened = tick(loaded, 10 * 60_000);
    assert.equal(reopened.state.matter, loaded.matter);
    assert.deepEqual(reopened.state.workers, loaded.workers);
  });

  it('refuses a save of the old gauge with a clear message', () => {
    const gauge = { version: 1, clicks: 12, startedAt: null, completedAt: null, runs: 0 };
    assert.throws(() => importSave(JSON.stringify(gauge)), /ancienne jauge/);
  });

  it('rejects broken saves with a readable message', () => {
    assert.throws(() => importSave('nope'), /pas du JSON/);
    assert.throws(() => importSave('[]'), /objet JSON/);
    assert.throws(() => importSave('{"version":10}'), /Version de sauvegarde inconnue/);
    const valid = JSON.parse(exportSave(newGame()));
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: -1 })), /mass/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, matter: 'beaucoup' })), /matter/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, tool: TOOLS.length })), /tool/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, tool: 1.5 })), /tool/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, toolGrade: 4 })), /toolGrade/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: 2e15 })), /incohérente/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: 0 })), /incohérente/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, workers: [] })), /workers/);
    const crew = { ...newWorkers(), workers: [{ phase: 'sieste', elapsedMs: 0, trips: 0 }] };
    assert.throws(() => importSave(JSON.stringify({ ...valid, workers: crew })), /workers/);
    const unpatched = { ...newWorkers(), patchLevel: -1 };
    assert.throws(() => importSave(JSON.stringify({ ...valid, workers: unpatched })), /workers/);
    const castle = { refineries: 0, buildings: { castle: 1 }, refineriesOn: true };
    assert.throws(() => importSave(JSON.stringify({ ...valid, buildings: castle })), /buildings/);
    const unswitched = { refineries: 0, buildings: {}, refineriesOn: 'oui' };
    assert.throws(() => importSave(JSON.stringify({ ...valid, buildings: unswitched })), /buildings/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, refined: -1 })), /refined/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, history: [] })), /history/);
    const negative = { points: [{ elapsedS: -1, mass: 0, removedPerS: 0 }], purchases: [] };
    assert.throws(() => importSave(JSON.stringify({ ...valid, history: negative })), /history/);
    const castleBought = { points: [], purchases: [{ elapsedS: 1, item: 'castle' }] };
    assert.throws(() => importSave(JSON.stringify({ ...valid, history: castleBought })), /history/);
  });
});
