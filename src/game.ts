/**
 * Game rules, without any DOM: a black hole of {@link START_MASS} grams, emptied one spoonful per
 * click. The matter taken out goes to the player's stock. The run ends when the hole is empty.
 *
 * Each click takes the capacity of the tool in hand, times its material; materials and better
 * tools are bought with matter (`tools.ts`, D2 and D5 in SPEC.md). Workers hired with matter walk to the hole and back on their own,
 * and dump their load into the stock (`workers.ts`, D3); {@link tick} moves them on. Refineries
 * turn matter into refined matter, which builds the buildings that house more workers
 * (`buildings.ts`, D4).
 *
 * Keep the rules pure (the clock is passed in) so they stay easy to test, and keep the save format
 * in one place. `main.ts` wires them to the page and to the slop-cafe SDK.
 * @module
 */

import {
  BUILDINGS,
  buildBuilding as buildCatalogBuilding,
  buildRefinery as buildCatalogRefinery,
  type BuildingsState,
  housingCapacity,
  newBuildings,
  tickRefineries,
  toggleRefineries as toggleCatalogRefineries,
} from './buildings.ts';
import {
  buyNextToolAfterGrades,
  GRADES,
  gradeUpgradePrice,
  nextTool,
  nextToolPriceAfterGrades,
  TOOLS,
  toolCapacity,
  toolPrice,
  upgradeGrade,
} from './tools.ts';
import {
  hireWorker as hireCrewWorker,
  newWorkers,
  tickWorkers,
  TRIPS_BEFORE_BREAK,
  upgradePatch,
  upgradeSpeed,
  upgradeWorkerTool,
  type Worker,
  type WorkerPhase,
  type WorkersState,
} from './workers.ts';

/** Mass of the black hole at the start of a run, in grams (10^15 g, D1 in SPEC.md). */
export const START_MASS = 1e15;

/** Grams removed from the hole (in the current run) that send a `milestone` event. */
export const MILESTONES: readonly { name: string; grams: number }[] = [
  { name: 'removed-1kg', grams: 1e3 },
  { name: 'removed-1t', grams: 1e6 },
  { name: 'removed-1kt', grams: 1e9 },
];

/** Version of the save format. Bump it when the shape of {@link GameState} changes. */
export const SAVE_VERSION = 8;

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
  /** Material of the tool in hand, an index in {@link GRADES} (0: wood, 3: neutronium). */
  toolGrade: number;
  /** The crew: each worker on their way, and the upgrades of the whole group. */
  workers: WorkersState;
  /** Refineries and buildings built. */
  buildings: BuildingsState;
  /** Refined matter in stock, in grams: made by the refineries, spent on buildings. */
  refined: number;
  /**
   * Time of the last {@link tick} (ms since epoch), null before the first one of this session. Not
   * read back by {@link importSave}: time spent with the game closed is not caught up.
   */
  tickedAt: number | null;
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
  | { type: 'x.tool_bought'; payload: { tier: number } }
  | { type: 'x.tool_graded'; payload: { tier: number; grade: number } };

/** A new run. `startMass` is only for tests and the `?mass=` test mode. */
export function newGame(startMass = START_MASS): GameState {
  return {
    version: SAVE_VERSION,
    startMass,
    mass: startMass,
    matter: 0,
    tool: 0,
    toolGrade: 0,
    workers: newWorkers(),
    buildings: newBuildings(),
    refined: 0,
    tickedAt: null,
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

/** Grams removed by one click: the capacity of the tool in hand, times its material. */
export function gramsPerClick(state: GameState): number {
  return toolCapacity(state.tool, state.toolGrade);
}

/** Price of the next material for the tool in hand, or null in neutronium. */
export function toolGradePrice(state: GameState): number | null {
  return gradeUpgradePrice(state.tool, state.toolGrade);
}

/** Price of the next tool, or null at the last tier. It can only be bought in neutronium. */
export function nextToolPrice(state: GameState): number | null {
  return nextTool(state.tool) === null ? null : nextToolPriceAfterGrades(state.tool);
}

/** Grams a worker brings back from each trip: the capacity of the crew's tool. */
export function gramsPerTrip(state: GameState): number {
  return TOOLS[state.workers.toolLevel]?.capacityG ?? 0;
}

/** Seconds between the first and the last click of the current run, rounded to 1/100 s. */
export function runDurationS(state: GameState, now: number): number {
  if (state.startedAt === null) return 0;
  const end = state.completedAt ?? now;
  return Math.round(Math.max(0, end - state.startedAt) / 10) / 100;
}

/**
 * Takes `grams` (or what is left) out of the hole into the stock, at `now`: milestones, and the end
 * of the run when the hole is empty. Shared by clicks and workers.
 */
function take(state: GameState, grams: number, now: number): { state: GameState; events: GameEvent[] } {
  const taken = Math.min(grams, state.mass);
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
 * One click on the black hole: takes {@link gramsPerClick} grams (or what is left) and
 * adds them to the stock. A completed run ignores clicks until {@link restart}.
 */
export function click(state: GameState, now: number): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };
  return take(state, gramsPerClick(state), now);
}

/**
 * Moves the game on to `now`: takes from the hole what the workers dumped since the last tick, then
 * the refineries turn matter from the stock into refined matter. The first tick of a session only
 * starts the clock: a closed game does not progress, but a tab left in the background catches up on
 * its next tick. A completed run does not move.
 */
export function tick(state: GameState, now: number): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };
  const dtMs = state.tickedAt === null ? 0 : now - state.tickedAt;
  const crew = tickWorkers(state.workers, dtMs, gramsPerTrip(state));
  const moved: GameState = { ...state, workers: crew.state, tickedAt: now };
  const { state: next, events } =
    crew.grams > 0 ? take(moved, crew.grams, now) : { state: moved, events: [] };
  const refinery = tickRefineries(next.buildings, dtMs, next.matter);
  if (refinery.refined > 0) {
    next.matter = Math.max(0, next.matter - refinery.consumed);
    next.refined += refinery.refined;
  }
  return { state: next, events };
}

/**
 * Upgrades the tool in hand to the next material with matter from the stock. In the event, `tier`
 * is the tier number of SPEC.md and `grade` the material, from 1 (wood) to 4 (neutronium). Nothing
 * happens in neutronium, without enough matter, or once the run is complete.
 */
export function upgradeTool(state: GameState): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };
  const result = upgradeGrade(state.tool, state.toolGrade, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, toolGrade: result.grade, matter: result.matter },
    events: [{ type: 'x.tool_graded', payload: { tier: state.tool + 1, grade: result.grade + 1 } }],
  };
}

/**
 * Buys the next tool with matter from the stock, once the tool in hand is in neutronium; the new
 * tool comes in wood. `tier` in the event is the tier number of SPEC.md (1 for the teaspoon, 11 for
 * the supertanker). Nothing happens at the last tier, before neutronium, without enough matter, or
 * once the run is complete.
 */
export function buyTool(state: GameState): { state: GameState; events: GameEvent[] } {
  if (isComplete(state)) return { state, events: [] };
  const result = buyNextToolAfterGrades(state.tool, state.toolGrade, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, tool: result.ownedIndex, toolGrade: result.grade, matter: result.matter },
    events: [{ type: 'x.tool_bought', payload: { tier: result.ownedIndex + 1 } }],
  };
}

/** Workers the player can house: the starting shack plus the buildings built. */
export function housing(state: GameState): number {
  return housingCapacity(state.buildings);
}

/** True when the crew is full: every bed of the housing is taken. */
export function crewIsFull(state: GameState): boolean {
  return state.workers.workers.length >= housing(state);
}

/** Price of the crew's next tool, or null when they already have the best one. */
export function crewToolPrice(state: GameState): number | null {
  return nextTool(state.workers.toolLevel) === null ? null : toolPrice(state.workers.toolLevel + 1);
}

/** Applies a purchase of the crew with matter from the stock, or leaves the state as it is. */
function payCrew(
  state: GameState,
  buy: (workers: WorkersState, matter: number) => ReturnType<typeof hireCrewWorker>,
): GameState {
  if (isComplete(state)) return state;
  const result = buy(state.workers, state.matter);
  return result.ok ? { ...state, workers: result.state, matter: result.matter } : state;
}

/** Hires a worker, within the {@link housing} limit. */
export function hireWorker(state: GameState): GameState {
  return crewIsFull(state) ? state : payCrew(state, hireCrewWorker);
}

/** Makes the whole crew, present and future, walk faster. */
export function upgradeCrewSpeed(state: GameState): GameState {
  return payCrew(state, upgradeSpeed);
}

/** Gives the whole crew, present and future, a nicotine patch: more trips between two breaks. */
export function upgradeCrewPatch(state: GameState): GameState {
  return payCrew(state, upgradePatch);
}

/** Gives the whole crew, present and future, the next tool of the catalog. */
export function upgradeCrewTool(state: GameState): GameState {
  const price = crewToolPrice(state);
  if (price === null) return state;
  return payCrew(state, (workers, matter) => upgradeWorkerTool(workers, matter, price));
}

/** Builds a refinery with matter from the stock. Nothing happens without enough matter. */
export function buildRefinery(state: GameState): GameState {
  if (isComplete(state)) return state;
  const result = buildCatalogRefinery(state.buildings, state.matter);
  return result.ok ? { ...state, buildings: result.state, matter: result.left } : state;
}

/**
 * Switches every refinery off, or back on (D9). Off, they keep their stock untouched: no matter
 * consumed, no refined matter made. Nothing happens once the run is complete.
 */
export function toggleRefineries(state: GameState): GameState {
  if (isComplete(state)) return state;
  return { ...state, buildings: toggleCatalogRefineries(state.buildings) };
}

/** Builds the building `id` with refined matter. Nothing happens without enough refined matter. */
export function buildBuilding(state: GameState, id: string): GameState {
  if (isComplete(state)) return state;
  const result = buildCatalogBuilding(state.buildings, id, state.refined);
  return result.ok ? { ...state, buildings: result.state, refined: result.left } : state;
}

/** Starts a new run from the same starting mass, with a teaspoon again. Keeps the completed runs and the best time. */
export function restart(state: GameState): GameState {
  return { ...newGame(state.startMass), runs: state.runs, bestDurationS: state.bestDurationS };
}

/** The save as pretty JSON, ready to download. */
export function exportSave(state: GameState): string {
  return `${JSON.stringify(state, null, 2)}\n`;
}

const PHASES: readonly WorkerPhase[] = ['aller', 'retour', 'clope'];

/**
 * Reads the crew of a save, throwing a message for the player if it is broken. Before version 7,
 * there was no nicotine patch, and `trips` counted every trip since the hire: the trips since the
 * last break are what is left over the last 10.
 */
function readWorkers(raw: unknown, version: number): WorkersState {
  const invalid = (): never => {
    throw new Error('Champ « workers » invalide.');
  };
  const count = (value: unknown): number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : invalid();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return invalid();
  const crew = raw as Record<string, unknown>;
  if (!Array.isArray(crew.workers)) return invalid();
  const workers = crew.workers.map((item: unknown): Worker => {
    if (typeof item !== 'object' || item === null) return invalid();
    const worker = item as Record<string, unknown>;
    const phase = PHASES.find((candidate) => candidate === worker.phase) ?? invalid();
    const elapsedMs = worker.elapsedMs;
    if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0) invalid();
    const trips = count(worker.trips);
    return {
      phase,
      elapsedMs: elapsedMs as number,
      trips: version < 7 && phase !== 'clope' ? trips % TRIPS_BEFORE_BREAK : trips,
    };
  });
  const toolLevel = count(crew.toolLevel);
  if (toolLevel >= TOOLS.length) invalid();
  const patchLevel = version < 7 ? 0 : count(crew.patchLevel);
  return { workers, speedLevel: count(crew.speedLevel), patchLevel, toolLevel };
}

/**
 * Reads the refineries and buildings of a save, throwing a message for the player if they are
 * broken. Before version 8, there was no switch: the refineries come back on.
 */
function readBuildings(raw: unknown, version: number): BuildingsState {
  const invalid = (): never => {
    throw new Error('Champ « buildings » invalide.');
  };
  const count = (value: unknown): number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : invalid();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return invalid();
  const built = raw as Record<string, unknown>;
  const list = built.buildings;
  if (typeof list !== 'object' || list === null || Array.isArray(list)) return invalid();
  const buildings: Record<string, number> = {};
  for (const [id, value] of Object.entries(list)) {
    if (!BUILDINGS.some((building) => building.id === id)) invalid();
    buildings[id] = count(value);
  }
  const refineriesOn = version < 8 ? true : built.refineriesOn;
  if (typeof refineriesOn !== 'boolean') return invalid();
  return { refineries: count(built.refineries), buildings, refineriesOn };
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
  // Version 2 had no tool catalog: every click took 1 g, with the teaspoon. Version 3 had no
  // workers, version 4 no refinery nor building, version 5 no material: its tool comes in wood.
  // Version 6 had no nicotine patch: its crew gets none. Version 7 had no refinery switch: its
  // refineries come back on.
  const version = save.version;
  if (
    version !== SAVE_VERSION &&
    version !== 2 &&
    version !== 3 &&
    version !== 4 &&
    version !== 5 &&
    version !== 6 &&
    version !== 7
  ) {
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
    tool: version === 2 ? 0 : count('tool'),
    toolGrade: version >= 6 ? count('toolGrade') : 0,
    workers: version === 2 || version === 3 ? newWorkers() : readWorkers(save.workers, version),
    buildings: version === 2 || version === 3 || version === 4 ? newBuildings() : readBuildings(save.buildings, version),
    refined: version === 2 || version === 3 || version === 4 ? 0 : amount('refined'),
    tickedAt: null,
    startedAt: optional('startedAt'),
    completedAt: optional('completedAt'),
    runs: count('runs'),
    bestDurationS: optional('bestDurationS'),
  };
  if (state.startMass <= 0) throw new Error('Champ « startMass » invalide.');
  if (state.tool >= TOOLS.length) throw new Error('Champ « tool » invalide.');
  if (state.toolGrade >= GRADES.length) throw new Error('Champ « toolGrade » invalide.');
  if (state.mass > state.startMass) {
    throw new Error('Plus de masse que le trou noir de départ : sauvegarde incohérente.');
  }
  if (state.mass === 0 && state.completedAt === null) {
    throw new Error('Trou noir vide sans date de fin : sauvegarde incohérente.');
  }
  return state;
}
