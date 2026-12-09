/**
 * Game rules, without any DOM: a black hole of {@link START_MASS} grams, emptied one spoonful per
 * click. The matter taken out goes to the player's stock. The run ends when the hole is empty.
 *
 * Each click takes the capacity of the tool in hand; better tools are bought with matter
 * (`tools.ts`, D2 in SPEC.md).
 *
 * Keep the rules pure (the clock is passed in) so they stay easy to test, and keep the save format
 * in one place. `main.ts` wires them to the page and to the slop-cafe SDK.
 * @module
 */

import { buyNextTool, TOOLS } from './tools.ts';

/** Mass of the black hole at the start of a run, in grams (10^15 g, D1 in SPEC.md). */
export const START_MASS = 1e15;

/** Grams removed from the hole (in the current run) that send a `milestone` event. */
export const MILESTONES: readonly { name: string; grams: number }[] = [
  { name: 'removed-1kg', grams: 1e3 },
  { name: 'removed-1t', grams: 1e6 },
  { name: 'removed-1kt', grams: 1e9 },
];

/** Version of the save format. Bump it when the shape of {@link GameState} changes. */
export const SAVE_VERSION = 3;

/** Everything the game remembers, saved in localStorage and exported as JSON. */
export interface GameState {
  version: typeof SAVE_VERSION;
  /** Mass of the black hole at the start of the run, in grams ({@link START_MASS} outside tests). */
  startMass: number;
  /** Mass left in the black hole, in grams (0 to {@link GameState.startMass}). */
  mass: number;
  /** Matter taken out of the hole and kept in stock, in grams. */
  matter: number;
  /** Tier of the tool in hand, an index in {@link TOOLS} (0: the teaspoon). */
  tool: number;
  /** Time of the first click of the current run (ms since epoch), null before it. */
  startedAt: number | null;
  /** Time the hole was emptied, null while it is not empty. */
  completedAt: number | null;
  /** Runs completed so far. */
  runs: number;
  /** Fastest run, in seconds, null before the first completed run. */
  bestDurationS: number | null;
}

/**
 * What the game asks the SDK to send: core types (`milestone`, `game_completed`…) or custom `x.`
 * ones. Declare every custom event in `public/slop.json`.
 */
export type GameEvent =
  | { type: 'milestone'; payload: { name: string; value: number } }
  | { type: 'game_completed'; payload: { duration_s: number } }
  | { type: 'x.hole_emptied'; payload: { duration_s: number } }
  | { type: 'x.tool_bought'; payload: { tier: number } };

/** A new run. `startMass` is only for tests and the `?mass=` test mode. */
export function newGame(startMass = START_MASS): GameState {
  return {
    version: SAVE_VERSION,
    startMass,
    mass: startMass,
    matter: 0,
    tool: 0,
    startedAt: null,
    completedAt: null,
    runs: 0,
    bestDurationS: null,
  };
}

export function isComplete(state: GameState): boolean {
  return state.completedAt !== null;
}

/** Share of the starting mass still in the hole, from 1 (full) to 0 (empty). */
export function remainingFraction(state: GameState): number {
  return state.startMass > 0 ? state.mass / state.startMass : 0;
}

/** Grams removed by one click: the capacity of the tool in hand. */
export function gramsPerClick(state: GameState): number {
  return TOOLS[state.tool]?.capacityG ?? 0;
}

/** Seconds between the first and the last click of the current run, rounded to 1/100 s. */
export function runDurationS(state: GameState, now: number): number {
  if (state.startedAt === null) return 0;
  const end = state.completedAt ?? now;
  return Math.round(Math.max(0, end - state.startedAt) / 10) / 100;
}

/**
 * One click on the black hole: takes {@link gramsPerClick} grams (or what is left) and
 * adds them to the stock. A completed run ignores clicks until {@link restart}.
 */
export function click(state: GameState, now: number): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };

  const taken = Math.min(gramsPerClick(state), state.mass);
  const next: GameState = {
    ...state,
    mass: state.mass - taken,
    matter: state.matter + taken,
    startedAt: state.startedAt ?? now,
  };
  const events: GameEvent[] = [];

  const removedBefore = state.startMass - state.mass;
  const removedAfter = next.startMass - next.mass;
  for (const milestone of MILESTONES) {
    if (removedBefore < milestone.grams && removedAfter >= milestone.grams) {
      events.push({ type: 'milestone', payload: { name: milestone.name, value: milestone.grams } });
    }
  }
  if (next.mass <= 0) {
    next.mass = 0;
    next.completedAt = now;
    const duration = runDurationS(next, now);
    next.runs = state.runs + 1;
    next.bestDurationS =
      state.bestDurationS === null ? duration : Math.min(state.bestDurationS, duration);
    events.push({ type: 'game_completed', payload: { duration_s: duration } });
    events.push({ type: 'x.hole_emptied', payload: { duration_s: duration } });
  }
  return { state: next, events };
}

/**
 * Buys the next tool with matter from the stock. `tier` in the event is the tier number of SPEC.md
 * (1 for the teaspoon, 11 for the supertanker). Nothing happens at the last tier, without enough
 * matter, or once the run is complete.
 */
export function buyTool(state: GameState): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };
  const result = buyNextTool(state.tool, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, tool: result.ownedIndex, matter: result.matter },
    events: [{ type: 'x.tool_bought', payload: { tier: result.ownedIndex + 1 } }],
  };
}

/** Starts a new run from the same starting mass, with a teaspoon again. Keeps the completed runs and the best time. */
export function restart(state: GameState): GameState {
  return { ...newGame(state.startMass), runs: state.runs, bestDurationS: state.bestDurationS };
}

/** The save as pretty JSON, ready to download. */
export function exportSave(state: GameState): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

/**
 * Reads a save exported by {@link exportSave}. Throws an `Error` with a message for the player if
 * the text is not a valid save. When the format changes, convert older versions here: builds change
 * often, and players rely on this to keep their progress.
 */
export function importSave(text: string): GameState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Ce fichier n'est pas du JSON.");
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error("Cette sauvegarde n'est pas un objet JSON.");
  }
  const save = raw as Record<string, unknown>;
  if (save.version === 1) {
    // Version 1 was the gauge of the slop template: nothing in it maps to the black hole.
    throw new Error(
      "Cette sauvegarde vient de l'ancienne jauge (version 1) : elle ne sert plus avec le trou noir. Commence une nouvelle partie.",
    );
  }
  // Version 2 had no tool catalog: every click took 1 g, with the teaspoon.
  if (save.version !== SAVE_VERSION && save.version !== 2) {
    throw new Error(`Version de sauvegarde inconnue : ${String(save.version)}.`);
  }

  const amount = (key: string): number => {
    const value = save[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(`Champ « ${key} » invalide.`);
    }
    return value;
  };
  const count = (key: string): number => {
    const value = amount(key);
    if (!Number.isInteger(value)) throw new Error(`Champ « ${key} » invalide.`);
    return value;
  };
  const optional = (key: string): number | null => {
    const value = save[key];
    if (value === null || value === undefined) return null;
    return amount(key);
  };

  const state: GameState = {
    version: SAVE_VERSION,
    startMass: amount('startMass'),
    mass: amount('mass'),
    matter: amount('matter'),
    tool: save.version === 2 ? 0 : count('tool'),
    startedAt: optional('startedAt'),
    completedAt: optional('completedAt'),
    runs: count('runs'),
    bestDurationS: optional('bestDurationS'),
  };
  if (state.startMass <= 0) throw new Error('Champ « startMass » invalide.');
  if (state.tool >= TOOLS.length) throw new Error('Champ « tool » invalide.');
  if (state.mass > state.startMass) {
    throw new Error('Plus de masse que le trou noir de départ : sauvegarde incohérente.');
  }
  if (state.mass === 0 && state.completedAt === null) {
    throw new Error('Trou noir vide sans date de fin : sauvegarde incohérente.');
  }
  return state;
}
