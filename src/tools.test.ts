import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buyNextTool, nextTool, TOOL_PRICE_FACTOR, TOOLS, toolPrice } from './tools.ts';

describe('TOOLS', () => {
  it('lists the 11 tiers of the spec, from the teaspoon to the supertanker', () => {
    assert.deepEqual(
      TOOLS.map((tool) => [tool.name, tool.capacityG]),
      [
        ['Cuillère à café', 1],
        ['Cuillère à soupe', 25],
        ['Louche', 100],
        ['Saladier', 500],
        ['Seau', 2_500],
        ['Poubelle', 15_000],
        ['Benne de chantier', 1.5e6],
        ['Camion-benne géant', 23e6],
        ['Train de marchandises', 440e6],
        ['Cargo', 10_000e6],
        ['Supertanker', 275_000e6],
      ],
    );
  });

  it('has unique ids', () => {
    assert.equal(new Set(TOOLS.map((tool) => tool.id)).size, TOOLS.length);
  });
});

describe('toolPrice', () => {
  it('gives the starting teaspoon for free', () => {
    assert.equal(toolPrice(0), 0);
  });

  it('costs 20 times the capacity', () => {
    assert.equal(TOOL_PRICE_FACTOR, 20);
    assert.equal(toolPrice(1), 500);
    assert.equal(toolPrice(6), 30e6);
    assert.equal(toolPrice(10), 5.5e12);
  });

  it('rejects an unknown tier', () => {
    assert.throws(() => toolPrice(11), RangeError);
    assert.throws(() => toolPrice(-1), RangeError);
  });
});

describe('nextTool', () => {
  it('gives the next tier', () => {
    assert.equal(nextTool(0)?.name, 'Cuillère à soupe');
    assert.equal(nextTool(9)?.name, 'Supertanker');
  });

  it('gives null at the last tier', () => {
    assert.equal(nextTool(10), null);
  });
});

describe('buyNextTool', () => {
  it('buys the next tier and pays its price', () => {
    assert.deepEqual(buyNextTool(0, 600), { ok: true, ownedIndex: 1, matter: 100 });
  });

  it('buys with exactly the price', () => {
    assert.deepEqual(buyNextTool(1, 2_000), { ok: true, ownedIndex: 2, matter: 0 });
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(buyNextTool(0, 499), { ok: false, reason: 'not-enough-matter' });
  });

  it('buys tiers in order, one at a time', () => {
    let ownedIndex = 0;
    let matter = 1e15;
    for (let expected = 1; expected < TOOLS.length; expected++) {
      const result = buyNextTool(ownedIndex, matter);
      assert.ok(result.ok);
      assert.equal(result.ownedIndex, expected);
      assert.equal(result.matter, matter - toolPrice(expected));
      ({ ownedIndex, matter } = result);
    }
  });

  it('has nothing left to buy at the last tier', () => {
    assert.deepEqual(buyNextTool(10, 1e15), { ok: false, reason: 'max-tier' });
  });
});
