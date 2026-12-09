import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buyNextTool,
  buyNextToolAfterGrades,
  GRADE_PRICE_CLICKS,
  GRADES,
  gradeUpgradePrice,
  NEXT_TOOL_PRICE_CLICKS,
  nextTool,
  nextToolPriceAfterGrades,
  TOOL_PRICE_FACTOR,
  TOOLS,
  toolCapacity,
  toolPrice,
  upgradeGrade,
} from './tools.ts';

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

describe('GRADES', () => {
  it('lists wood ×1, iron ×3, diamond ×7 and neutronium ×10', () => {
    assert.deepEqual(
      GRADES.map((grade) => [grade.name, grade.multiplier]),
      [
        ['Bois', 1],
        ['Fer', 3],
        ['Diamant', 7],
        ['Neutronium', 10],
      ],
    );
  });
});

describe('toolCapacity', () => {
  it('multiplies the capacity of the tool by its material', () => {
    assert.equal(toolCapacity(2, 3), 1_000);
    assert.equal(toolCapacity(0, 1), 3);
    assert.equal(toolCapacity(0, 0), 1);
    assert.equal(toolCapacity(10, 2), 7 * 275_000e6);
  });

  it('rejects an unknown tool or material', () => {
    assert.throws(() => toolCapacity(11, 0), RangeError);
    assert.throws(() => toolCapacity(0, 4), RangeError);
  });
});

describe('upgradeGrade', () => {
  it('costs 100 clicks in the current material', () => {
    assert.equal(GRADE_PRICE_CLICKS, 100);
    assert.equal(gradeUpgradePrice(1, 0), 100 * 25);
    assert.equal(gradeUpgradePrice(1, 1), 100 * 3 * 25);
    assert.equal(gradeUpgradePrice(1, 2), 100 * 7 * 25);
    assert.equal(gradeUpgradePrice(1, 3), null);
  });

  it('goes from wood to neutronium, one material at a time', () => {
    let grade = 0;
    let matter = 1e6;
    for (const expected of [1, 2, 3]) {
      const result = upgradeGrade(2, grade, matter);
      assert.ok(result.ok);
      assert.equal(result.grade, expected);
      assert.equal(result.matter, matter - (gradeUpgradePrice(2, grade) ?? 0));
      ({ grade, matter } = result);
    }
    assert.equal(toolCapacity(2, grade), 1_000);
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(upgradeGrade(0, 0, 99), { ok: false, reason: 'not-enough-matter' });
  });

  it('cannot go past neutronium', () => {
    assert.deepEqual(upgradeGrade(0, 3, 1e15), { ok: false, reason: 'max-grade' });
  });
});

describe('buyNextToolAfterGrades', () => {
  it('costs 500 clicks of the tool in hand, in neutronium', () => {
    assert.equal(NEXT_TOOL_PRICE_CLICKS, 500);
    assert.equal(nextToolPriceAfterGrades(0), 500 * 10 * 1);
    assert.equal(nextToolPriceAfterGrades(2), 500 * 10 * 100);
  });

  it('refuses the next tool before neutronium', () => {
    for (const grade of [0, 1, 2]) {
      assert.deepEqual(buyNextToolAfterGrades(0, grade, 1e15), { ok: false, reason: 'not-neutronium' });
    }
  });

  it('buys the next tool in neutronium; it comes in wood', () => {
    assert.deepEqual(buyNextToolAfterGrades(0, 3, 5_007), {
      ok: true,
      ownedIndex: 1,
      grade: 0,
      matter: 7,
    });
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(buyNextToolAfterGrades(0, 3, 4_999), { ok: false, reason: 'not-enough-matter' });
  });

  it('has nothing left to buy after the supertanker', () => {
    assert.deepEqual(buyNextToolAfterGrades(10, 3, 1e18), { ok: false, reason: 'max-tier' });
  });
});
