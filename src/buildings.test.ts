import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BUILDINGS,
  buildBuilding,
  type BuildingsState,
  buildRefinery,
  housingCapacity,
  newBuildings,
  REFINERY_BASE_PRICE,
  refineryPrice,
  STARTING_HOUSING,
  tickRefineries,
  toggleRefineries,
} from './buildings.ts';

const withRefineries = (refineries: number): BuildingsState => ({ ...newBuildings(), refineries });

describe('toggleRefineries', () => {
  it('starts on, and flips off then back on', () => {
    assert.equal(newBuildings().refineriesOn, true);
    const off = toggleRefineries(withRefineries(2));
    assert.deepEqual(off, { ...withRefineries(2), refineriesOn: false });
    assert.deepEqual(toggleRefineries(off), withRefineries(2));
  });
});

describe('tickRefineries', () => {
  it('refines 1 g per second per refinery, for 1 000 g of matter each', () => {
    assert.deepEqual(tickRefineries(withRefineries(2), 3_000, 1e9), { consumed: 6_000, refined: 6 });
  });

  it('produces nothing without refinery', () => {
    assert.deepEqual(tickRefineries(newBuildings(), 10_000, 1e9), { consumed: 0, refined: 0 });
  });

  it('produces nothing and consumes nothing while switched off', () => {
    const off = toggleRefineries(withRefineries(3));
    assert.equal(off.refineriesOn, false);
    assert.deepEqual(tickRefineries(off, 10_000, 1e9), { consumed: 0, refined: 0 });
  });

  it('produces nothing without matter', () => {
    assert.deepEqual(tickRefineries(withRefineries(3), 10_000, 0), { consumed: 0, refined: 0 });
  });

  it('never consumes more than the stock', () => {
    const { consumed, refined } = tickRefineries(withRefineries(1), 60_000, 2_500);
    assert.equal(consumed, 2_500);
    assert.equal(refined, 2.5);
  });

  it('gives the same result for one long step as for many short ones', () => {
    const state = withRefineries(4);
    let matter = 1e7;
    let refined = 0;
    for (let i = 0; i < 100; i++) {
      const step = tickRefineries(state, 100, matter);
      matter -= step.consumed;
      refined += step.refined;
    }
    const long = tickRefineries(state, 10_000, 1e7);
    assert.ok(Math.abs(refined - long.refined) < 1e-9);
    assert.ok(Math.abs(1e7 - matter - long.consumed) < 1e-6);
  });
});

describe('buildRefinery', () => {
  it('costs matter, more for each refinery', () => {
    assert.equal(refineryPrice(newBuildings()), REFINERY_BASE_PRICE);
    assert.ok(refineryPrice(withRefineries(1)) > refineryPrice(newBuildings()));
    assert.ok(refineryPrice(withRefineries(5)) > refineryPrice(withRefineries(4)));
  });

  it('builds a refinery and pays its price', () => {
    const result = buildRefinery(newBuildings(), REFINERY_BASE_PRICE + 10);
    assert.ok(result.ok);
    assert.equal(result.state.refineries, 1);
    assert.equal(result.left, 10);
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(buildRefinery(newBuildings(), REFINERY_BASE_PRICE - 1), {
      ok: false,
      reason: 'not-enough',
    });
  });
});

describe('buildings', () => {
  it('has a catalog of 3 to 5 buildings with unique ids', () => {
    assert.ok(BUILDINGS.length >= 3 && BUILDINGS.length <= 5);
    assert.equal(new Set(BUILDINGS.map((building) => building.id)).size, BUILDINGS.length);
  });

  it('houses 5 workers in the starting shack', () => {
    assert.equal(STARTING_HOUSING, 5);
    assert.equal(housingCapacity(newBuildings()), 5);
  });

  it('costs refined matter and adds its housing, every time it is built', () => {
    const [first, second] = BUILDINGS;
    assert.ok(first && second);
    let state = newBuildings();
    let refined = 2 * first.priceRefinedG + second.priceRefinedG + 7;
    for (const id of [first.id, first.id, second.id]) {
      const result = buildBuilding(state, id, refined);
      assert.ok(result.ok);
      ({ state, left: refined } = result);
    }
    assert.equal(refined, 7);
    assert.deepEqual(state.buildings, { [first.id]: 2, [second.id]: 1 });
    assert.equal(housingCapacity(state), 5 + 2 * first.housing + second.housing);
  });

  it('refuses without enough refined matter', () => {
    const first = BUILDINGS[0];
    assert.ok(first);
    assert.deepEqual(buildBuilding(newBuildings(), first.id, first.priceRefinedG - 1), {
      ok: false,
      reason: 'not-enough',
    });
  });

  it('refuses an unknown building', () => {
    assert.deepEqual(buildBuilding(newBuildings(), 'castle', 1e12), {
      ok: false,
      reason: 'unknown-building',
    });
  });
});
