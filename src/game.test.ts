import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  click,
  exportSave,
  type GameEvent,
  type GameState,
  GOAL,
  importSave,
  newGame,
  restart,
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

describe('click', () => {
  it('counts clicks and starts the clock on the first one', () => {
    const { state, events } = clickMany(newGame(), 3);
    assert.equal(state.clicks, 3);
    assert.equal(state.startedAt, 1_000);
    assert.deepEqual(events, []);
  });

  it('sends milestones at 10 and 50 clicks', () => {
    const { events } = clickMany(newGame(), 60);
    assert.deepEqual(events, [
      { type: 'milestone', payload: { name: 'clicks-10', value: 10 } },
      { type: 'milestone', payload: { name: 'clicks-50', value: 50 } },
    ]);
  });

  it('completes the run at the goal with its duration', () => {
    const { state, events } = clickMany(newGame(), GOAL);
    // 99 intervals of 100 ms between the first and the last click.
    assert.equal(state.completedAt, 1_000 + 99 * 100);
    assert.equal(state.runs, 1);
    assert.equal(state.bestDurationS, 9.9);
    assert.deepEqual(events.slice(-2), [
      { type: 'game_completed', payload: { duration_s: 9.9 } },
      { type: 'x.gauge_filled', payload: { clicks: GOAL, duration_s: 9.9 } },
    ]);
  });

  it('ignores clicks once the run is complete', () => {
    const done = clickMany(newGame(), GOAL).state;
    const after = click(done, 99_999);
    assert.equal(after.state, done);
    assert.deepEqual(after.events, []);
  });
});

describe('restart', () => {
  it('starts a new run and keeps the record', () => {
    const first = clickMany(newGame(), GOAL, 0, 100).state;
    const second = clickMany(restart(first), GOAL, 50_000, 10).state;
    assert.equal(second.runs, 2);
    assert.equal(second.bestDurationS, 0.99);
    const third = restart(second);
    assert.equal(third.clicks, 0);
    assert.equal(third.startedAt, null);
    assert.equal(third.bestDurationS, 0.99);
  });
});

describe('save', () => {
  it('round-trips through JSON', () => {
    const state = clickMany(newGame(), GOAL).state;
    assert.deepEqual(importSave(exportSave(state)), state);
  });

  it('rejects broken saves with a readable message', () => {
    assert.throws(() => importSave('nope'), /pas du JSON/);
    assert.throws(() => importSave('[]'), /objet JSON/);
    assert.throws(() => importSave('{"version":2}'), /Version de sauvegarde inconnue/);
    const valid = JSON.parse(exportSave(newGame()));
    assert.throws(() => importSave(JSON.stringify({ ...valid, clicks: -1 })), /clicks/);
    assert.throws(() => importSave(JSON.stringify({ ...valid, clicks: GOAL })), /incohérente/);
  });
});
