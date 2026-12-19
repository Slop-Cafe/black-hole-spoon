/**
 * The production chain (D4 in SPEC.md): refineries turn matter into refined matter, and buildings
 * built with refined matter house the workers. Pure rules, without any DOM; `game.ts` wires them
 * in another issue.
 * @module
 */

/** Matter a refinery consumes for each gram of refined matter it produces. */
export const MATTER_PER_REFINED_G = 1_000;

/** Refined matter each refinery produces per second, in grams, while matter lasts. */
export const REFINED_G_PER_S = 1;

/** Price of the first refinery, in grams of matter. */
export const REFINERY_BASE_PRICE = 1_000_000;

/** Each refinery costs this many times the previous one. */
export const REFINERY_PRICE_GROWTH = 1.15;

/** Workers housed by the starting shack, before any building. */
export const STARTING_HOUSING = 5;

/** A building of the catalog. */
export interface Building {
  id: string;
  /** Name shown to the player. */
  name: string;
  /** Price, in grams of refined matter. */
  priceRefinedG: number;
  /** Workers it houses. */
  housing: number;
}

/** The buildings, cheapest first. Each one can be built several times. */
export const BUILDINGS: readonly Building[] = [
  { id: 'site-hut', name: 'Préfabriqué de chantier', priceRefinedG: 100, housing: 10 },
  { id: 'dark-tower', name: 'Barre HLM en matière noire', priceRefinedG: 2_000, housing: 50 },
  { id: 'spaghetti-hotel', name: 'Hôtel spaghettifié', priceRefinedG: 40_000, housing: 250 },
  { id: 'dyson-dorm', name: 'Sphère-dortoir de Dyson', priceRefinedG: 1_000_000, housing: 1_500 },
];

/** What the production chain remembers. */
export interface BuildingsState {
  /** Refineries built. */
  refineries: number;
  /** Buildings built, by {@link Building.id}. Missing ids count as 0. */
  buildings: Record<string, number>;
  /** One switch for every refinery (D9): off, they neither consume matter nor refine any. */
  refineriesOn: boolean;
}

export function newBuildings(): BuildingsState {
  return { refineries: 0, buildings: {}, refineriesOn: true };
}

/** Flips the switch of every refinery: on becomes off, off becomes on. */
export function toggleRefineries(state: BuildingsState): BuildingsState {
  return { ...state, refineriesOn: !state.refineriesOn };
}

/** Price of the next refinery, in grams of matter. */
export function refineryPrice(state: BuildingsState): number {
  return Math.round(REFINERY_BASE_PRICE * REFINERY_PRICE_GROWTH ** state.refineries);
}

/**
 * Runs the refineries for `dtMs` with `matter` grams in stock. Production is continuous: one long
 * step gives the same result as many short ones. Never consumes more than the stock, and nothing
 * at all while the refineries are switched off.
 */
export function tickRefineries(
  state: BuildingsState,
  dtMs: number,
  matter: number,
): { consumed: number; refined: number } {
  if (!state.refineriesOn || dtMs <= 0 || matter <= 0) return { consumed: 0, refined: 0 };
  const refined = Math.min(
    (state.refineries * REFINED_G_PER_S * dtMs) / 1_000,
    matter / MATTER_PER_REFINED_G,
  );
  return { consumed: Math.min(matter, refined * MATTER_PER_REFINED_G), refined };
}

/** Workers the player can house: the starting shack plus every building built. */
export function housingCapacity(state: BuildingsState): number {
  return BUILDINGS.reduce(
    (total, building) => total + building.housing * (state.buildings[building.id] ?? 0),
    STARTING_HOUSING,
  );
}

/** Result of a construction: the new state and what is left, or why nothing was built. */
export type BuildResult =
  | { ok: true; state: BuildingsState; left: number }
  | { ok: false; reason: 'not-enough' | 'unknown-building' };

/** Builds a refinery with `matter` grams of matter. `left` is the matter left. */
export function buildRefinery(state: BuildingsState, matter: number): BuildResult {
  const price = refineryPrice(state);
  if (matter < price) return { ok: false, reason: 'not-enough' };
  return { ok: true, state: { ...state, refineries: state.refineries + 1 }, left: matter - price };
}

/** Builds the building `id` with `refined` grams of refined matter. `left` is the refined matter left. */
export function buildBuilding(state: BuildingsState, id: string, refined: number): BuildResult {
  const building = BUILDINGS.find((candidate) => candidate.id === id);
  if (building === undefined) return { ok: false, reason: 'unknown-building' };
  if (refined < building.priceRefinedG) return { ok: false, reason: 'not-enough' };
  return {
    ok: true,
    state: { ...state, buildings: { ...state.buildings, [id]: (state.buildings[id] ?? 0) + 1 } },
    left: refined - building.priceRefinedG,
  };
}
