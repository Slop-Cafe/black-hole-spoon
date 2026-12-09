import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  click,
  exportSave,
  type GameEvent,
  type GameState,
  importSave,
  newGame,
  remainingFraction,
  restart,
  START_MASS,
} from './game.ts';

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
    assert.equal(state.gramsPerClick, 1);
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

  it('sends milestones at 1 kg, 1 t and 1 kt removed', () => {
    const almost = { ...newGame(), mass: START_MASS - 999, matter: 999 };
    assert.deepEqual(click(almost, 0).events, [
      { type: 'milestone', payload: { name: 'removed-1kg', value: 1e3 } },
    ]);
    const tonne = { ...newGame(), mass: START_MASS - 999_999 };
    assert.deepEqual(click(tonne, 0).events, [
      { type: 'milestone', payload: { name: 'removed-1t', value: 1e6 } },
    ]);
    const kilotonne = { ...newGame(), mass: START_MASS - 1e9 + 1 };
    assert.deepEqual(click(kilotonne, 0).events, [
      { type: 'milestone', payload: { name: 'removed-1kt', value: 1e9 } },
    ]);
  });

  it('never takes more than what is left', () => {
    const { state } = click({ ...newGame(10), gramsPerClick: 25 }, 0);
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
    assert.equal(third.startedAt, null);
    assert.equal(third.bestDurationS, 0.99);
  });
});

describe('save', () => {
  it('round-trips through JSON', () => {
    const playing = clickMany(newGame(), 42).state;
    assert.deepEqual(importSave(exportSave(playing)), playing);
    const done = clickMany(newGame(100), 100).state;
    assert.deepEqual(importSave(exportSave(done)), done);
  });

  it('refuses a save of the old gauge with a clear message', () => {
    const gauge = { version: 1, clicks: 12, startedAt: null, completedAt: null, runs: 0 };
    assert.throws(() => importSave(JSON.stringify(gauge)), /ancienne jauge/);
  });

  it('rejects broken saves with a readable message', () => {
    assert.throws(() => importSave('nope'), /pas du JSON/);
    assert.throws(() => importSave('[]'), /objet JSON/);
    assert.throws(() => importSave('{"version":3}'), /Version de sauvegarde inconnue/);
    const valid = JSON.parse(exportSave(newGame()));
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: -1 })), /mass/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, matter: 'beaucoup' })), /matter/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, gramsPerClick: 0 })), /gramsPerClick/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: 2e15 })), /incohérente/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, mass: 0 })), /incohérente/);
  });
});
