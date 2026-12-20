/**
 * The remaining-mass gauge of the banner (D16), on a log scale: it moves one notch per order of
 * magnitude of matter removed (1 g, 10 g, 100 g… up to the starting mass), so that the first ten
 * grams move it as much as going from 10^14 to 10^15 g.
 */

/**
 * Share of the gauge still filled, from 1 (nothing removed) to 0 (hole emptied):
 * 1 − log10(removed) / log10(start). The scale starts at 1 g: up to 1 g removed, the gauge is full.
 */
export function massGaugeFraction(startMass: number, mass: number): number {
  if (!(startMass > 1) || mass <= 0) return 0;
  const removed = Math.min(startMass - mass, startMass);
  if (removed <= 1) return 1;
  return 1 - Math.log10(removed) / Math.log10(startMass);
}

/**
 * Where the graduations sit on the gauge: the fraction left once 10 g, 100 g, 1 kg… have been
 * removed, one per order of magnitude strictly between 1 g and the starting mass.
 */
export function massGaugeTicks(startMass: number): number[] {
  const ticks: number[] = [];
  for (let grams = 10; grams < startMass; grams *= 10) {
    ticks.push(massGaugeFraction(startMass, startMass - grams));
  }
  return ticks;
}
