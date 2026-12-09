import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatGrams } from './format.ts';

describe('formatGrams', () => {
  it('writes small masses in grams', () => {
    assert.equal(formatGrams(0), '0 g');
    assert.equal(formatGrams(1), '1 g');
    assert.equal(formatGrams(999), '999 g');
  });

  it('switches to kilograms, then tonnes', () => {
    assert.equal(formatGrams(1_000), '1 kg');
    assert.equal(formatGrams(1_500), '1,5 kg');
    assert.equal(formatGrams(12_345), '12,3 kg');
    assert.equal(formatGrams(2_500_000), '2,5 t');
    assert.equal(formatGrams(440_000_000), '440 t');
  });

  it('rounds before picking the unit', () => {
    assert.equal(formatGrams(999_999), '1 t');
    assert.equal(formatGrams(999.6), '1 kg');
  });

  it('uses scientific notation from a thousand tonnes', () => {
    assert.equal(formatGrams(1e9), '1,00 × 10⁹ g');
    assert.equal(formatGrams(2.75e11), '2,75 × 10¹¹ g');
    assert.equal(formatGrams(1e15), '1,00 × 10¹⁵ g');
    assert.equal(formatGrams(1e15 - 1), '1,00 × 10¹⁵ g');
  });
});
