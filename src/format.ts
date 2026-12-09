/**
 * Readable masses: grams, kilograms and tonnes, then scientific notation for the cosmic scale.
 * @module
 */

const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

function superscript(exponent: number): string {
  const digits = [...String(Math.abs(exponent))].map((digit) => SUPERSCRIPT_DIGITS[Number(digit)]);
  return `${exponent < 0 ? '⁻' : ''}${digits.join('')}`;
}

function decimal(value: number): string {
  return value.toLocaleString('fr-FR', { maximumSignificantDigits: 3 });
}

/**
 * A mass in grams, with 3 significant digits: `999 g`, `1,5 kg`, `23 t`, then `1,00 × 10⁹ g` from
 * a thousand tonnes on.
 */
export function formatGrams(grams: number): string {
  // Round first, so that 999 999 g reads 1 t and not 1 000 kg.
  const rounded = Number(Math.max(0, grams).toPrecision(3));
  if (rounded < 1e3) return `${decimal(rounded)} g`;
  if (rounded < 1e6) return `${decimal(rounded / 1e3)} kg`;
  if (rounded < 1e9) return `${decimal(rounded / 1e6)} t`;
  const [mantissa = '', exponent = '0'] = rounded.toExponential(2).split('e');
  return `${mantissa.replace('.', ',')} × 10${superscript(Number(exponent))} g`;
}
