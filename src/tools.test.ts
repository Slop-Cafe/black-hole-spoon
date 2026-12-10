import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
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

describe('GRADES', () => {
  it('lists wood ×1, iron ×3, diamond ×7 and neutronium ×10 (the supertanker keeps them)', () => {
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

/** Asserts that `actual` is within 0.5 g of `expected`. */
function assertGrams(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 0.5, `${actual} g, ${expected} g attendus`);
}

describe('toolCapacity', () => {
  it('multiplies the capacity by r^¼ per material, r being the gap to the next tool', () => {
    // Ladle → salad bowl: r = 5, so 100 g, ≈150 g, ≈224 g, ≈334 g, then 500 g in wood.
    const ladle = [0, 1, 2, 3].map((grade) => toolCapacity(2, grade));
    [100, 149.5, 223.6, 334.4].forEach((grams, i) => assertGrams(ladle[i] ?? 0, grams));
    assert.equal(toolCapacity(3, 0), 500);
    assert.equal(toolCapacity(0, 0), 1);
    assert.equal(toolCapacity(0, 2), 5);
  });

  it('multiplies the capacity by the same factor at each purchase, material or next tool', () => {
    for (let tool = 0; tool < TOOLS.length - 1; tool++) {
      const steps = [0, 1, 2, 3].map((grade) => toolCapacity(tool, grade));
      steps.push(toolCapacity(tool + 1, 0));
      const factor = ((TOOLS[tool + 1]?.capacityG ?? 0) / (TOOLS[tool]?.capacityG ?? 1)) ** 0.25;
      for (let i = 1; i < steps.length; i++) {
        const ratio = (steps[i] ?? 0) / (steps[i - 1] ?? 1);
        assert.ok(Math.abs(ratio - factor) < 1e-9, `${TOOLS[tool]?.name}, achat ${i} : ×${ratio}`);
      }
    }
  });

  it('never steps back: neutronium takes less than the next tool in wood', () => {
    for (let tool = 0; tool < TOOLS.length - 1; tool++) {
      assert.ok(toolCapacity(tool, 3) < toolCapacity(tool + 1, 0), TOOLS[tool]?.name);
    }
  });

  it('keeps ×1, ×3, ×7 and ×10 for the supertanker, which has no next tool', () => {
    assert.deepEqual(
      [0, 1, 2, 3].map((grade) => toolCapacity(10, grade)),
      [1, 3, 7, 10].map((multiplier) => multiplier * 275_000e6),
    );
  });

  it('rejects an unknown tool or material', () => {
    assert.throws(() => toolCapacity(11, 0), RangeError);
    assert.throws(() => toolCapacity(0, 4), RangeError);
  });
});

describe('upgradeGrade', () => {
  it('costs 100 clicks in the current material', () => {
    assert.equal(GRADE_PRICE_CLICKS, 100);
    // Tablespoon → ladle: r = 4.
    assert.equal(gradeUpgradePrice(1, 0), 100 * 25);
    assert.equal(gradeUpgradePrice(1, 1), 100 * 25 * 4 ** 0.25);
    assert.equal(gradeUpgradePrice(1, 2), 100 * 2 * 25);
    assert.equal(gradeUpgradePrice(1, 3), null);
    assert.equal(gradeUpgradePrice(10, 1), 100 * 3 * 275_000e6);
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
    assertGrams(toolCapacity(2, grade), 334.4);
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
    assert.equal(nextToolPriceAfterGrades(0), 500 * 25 ** 0.75);
    assert.equal(nextToolPriceAfterGrades(2), 500 * 100 * 5 ** 0.75);
  });

  it('refuses the next tool before neutronium', () => {
    for (const grade of [0, 1, 2]) {
      assert.deepEqual(buyNextToolAfterGrades(0, grade, 1e15), { ok: false, reason: 'not-neutronium' });
    }
  });

  it('buys the next tool in neutronium; it comes in wood', () => {
    const price = nextToolPriceAfterGrades(0);
    assert.deepEqual(buyNextToolAfterGrades(0, 3, price + 7), {
      ok: true,
      ownedIndex: 1,
      grade: 0,
      matter: price + 7 - price,
    });
  });

  it('refuses without enough matter', () => {
    assert.deepEqual(buyNextToolAfterGrades(0, 3, 5_590), { ok: false, reason: 'not-enough-matter' });
  });

  it('has nothing left to buy after the supertanker', () => {
    assert.deepEqual(buyNextToolAfterGrades(10, 3, 1e18), { ok: false, reason: 'max-tier' });
  });
});
