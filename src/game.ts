/**
 * Game rules, without any DOM: one click adds one point, {@link GOAL} points fill the gauge.
 *
 * This is the starting point of a new slop: replace the gauge with your own premise. Keep the rules
 * pure (the clock is passed in) so they stay easy to test, and keep the save format in one place.
 * `main.ts` wires them to the page and to the slop-cafe SDK.
 * @module
 */

/** Clicks needed to fill the gauge and finish a run. */
export const GOAL = 100;

/** Click counts that send a `milestone` event. */
export const MILESTONES: readonly number[] = [10, 50];

/** Version of the save format. Bump it when the shape of {@link GameState} changes. */
export const SAVE_VERSION = 1;

/** Everything the game remembers, saved in localStorage and exported as JSON. */
export interface GameState {
  version: typeof SAVE_VERSION;
  /** Clicks in the current run (0 to {@link GOAL}). */
  clicks: number;
  /** Time of the first click of the current run (ms since epoch), null before it. */
  startedAt: number | null;
  /** Time the gauge was filled, null while it is not full. */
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
  | { type: 'x.gauge_filled'; payload: { clicks: number; duration_s: number } };

export function newGame(): GameState {
  return {
    version: SAVE_VERSION,
    clicks: 0,
    startedAt: null,
    completedAt: null,
    runs: 0,
    bestDurationS: null,
  };
}

export function isComplete(state: GameState): boolean {
  return state.completedAt !== null;
}

/** Seconds between the first and the last click of the current run, rounded to 1/100 s. */
export function runDurationS(state: GameState, now: number): number {
  if (state.startedAt === null) return 0;
  const end = state.completedAt ?? now;
  return Math.round(Math.max(0, end - state.startedAt) / 10) / 100;
}

/** One click. A completed run ignores clicks until {@link restart}. */
export function click(state: GameState, now: number): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };

  const clicks = state.clicks + 1;
  const next: GameState = { ...state, clicks, startedAt: state.startedAt ?? now };
  const events: GameEvent[] = [];

  if (MILESTONES.includes(clicks)) {
    events.push({ type: 'milestone', payload: { name: `clicks-${clicks}`, value: clicks } });
  }
  if (clicks >= GOAL) {
    next.completedAt = now;
    const duration = runDurationS(next, now);
    next.runs = state.runs + 1;
    next.bestDurationS =
      state.bestDurationS === null ? duration : Math.min(state.bestDurationS, duration);
    events.push({ type: 'game_completed', payload: { duration_s: duration } });
    events.push({ type: 'x.gauge_filled', payload: { clicks, duration_s: duration } });
  }
  return { state: next, events };
}

/** Starts a new run. Keeps the completed runs and the best time. */
export function restart(state: GameState): GameState {
  return { ...newGame(), runs: state.runs, bestDurationS: state.bestDurationS };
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
  if (save.version !== SAVE_VERSION) {
    throw new Error(`Version de sauvegarde inconnue : ${String(save.version)}.`);
  }

  const count = (key: string, max = Number.MAX_SAFE_INTEGER): number => {
    const value = save[key];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
      throw new Error(`Champ « ${key} » invalide.`);
    }
    return value;
  };
  const optional = (key: string): number | null => {
    const value = save[key];
    if (value === null || value === undefined) return null;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new Error(`Champ « ${key} » invalide.`);
    }
    return value;
  };

  const state: GameState = {
    version: SAVE_VERSION,
    clicks: count('clicks', GOAL),
    startedAt: optional('startedAt'),
    completedAt: optional('completedAt'),
    runs: count('runs'),
    bestDurationS: optional('bestDurationS'),
  };
  if (state.clicks >= GOAL && state.completedAt === null) {
    throw new Error('Jauge pleine sans date de fin : sauvegarde incohérente.');
  }
  return state;
}
