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
  whipWorker as whipCrewWorker,
  type WhipOutcome,
  type Worker,
  type WorkerPhase,
  type WorkersState,
} from './workers.ts';

/** Mass of the black hole at the start of a run, in grams (10^15 g, D1 in SPEC.md). */
export const START_MASS = 1e15;

/** Units of the milestone names, one every 3 powers of 10: 1 kg is 10^3 g, 1 Gt is 10^15 g. */
const MILESTONE_UNITS = ['g', 'kg', 't', 'kt', 'Mt', 'Gt'];

/**
 * Grams removed from the hole (in the current run) that send a `milestone` event: each power of 10
 * from 10 g to 10^15 g (D12), named `removed-10g`, `removed-100g`, `removed-1kg`… `removed-1Gt`.
 */
export const MILESTONES: readonly { name: string; grams: number }[] = Array.from(
  { length: 15 },
  (_, i) => {
    const power = i + 1;
    const name = `removed-${10 ** (power % 3)}${MILESTONE_UNITS[Math.floor(power / 3)]}`;
    return { name, grams: 10 ** power };
  },
);

/** A progress report (`x.progress`) is sent every 5 minutes of the run (D12). */
export const PROGRESS_INTERVAL_MS = 5 * 60_000;

/** Version of the save format. Bump it when the shape of {@link GameState} changes. */
export const SAVE_VERSION = 9;

/**
 * A point of the curve of the run (D12): time since the start of the run, mass left in the hole,
 * and matter removed per second since the start (as in the `x.progress` report).
 */
export interface HistoryPoint {
  elapsedS: number;
  mass: number;
  removedPerS: number;
}

/** A purchase marked on the curve of the run (D12): a worker hired or a refinery built. */
export interface HistoryPurchase {
  elapsedS: number;
  item: 'worker' | 'refinery';
}

/**
 * History of the current run, kept in the save so the end credits can draw its curve without the
 * server (D12). A point at the start of the run, every {@link PROGRESS_INTERVAL_MS}, at each power
 * of 10 removed ({@link MILESTONES}), and when the hole is emptied: a few dozen points, not one per
 * tick.
 */
export interface GameHistory {
  points: HistoryPoint[];
  purchases: HistoryPurchase[];
}

/** An empty history, for a new run. */
export function newHistory(): GameHistory {
  return { points: [], purchases: [] };
}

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
  /** Curve and purchases of the current run, for the end credits. */
  history: GameHistory;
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
  | { type: 'x.tool_graded'; payload: { tier: number; grade: number } }
  | { type: 'x.worker_hired'; payload: { workers: number } }
  | { type: 'x.refinery_built'; payload: { refineries: number } }
  | { type: 'x.matter_spent'; payload: { grams: number; item: PurchaseItem } }
  | {
      type: 'x.progress';
      payload: { elapsed_s: number; mass_g: number; removed_g: number; removed_per_s: number };
    };

/**
 * What a purchase bought, in `x.matter_spent`: a material or the next tool for the tool in hand, a
 * worker or an upgrade of the crew, a refinery, or a building (paid in refined matter).
 */
export type PurchaseItem =
  | 'tool_grade'
  | 'tool'
  | 'worker'
  | 'crew_speed'
  | 'crew_patch'
  | 'crew_tool'
  | 'refinery'
  | 'building';

/** Result of an action of the player or of the clock: the new state and the events to send. */
export interface GameStep {
  state: GameState;
  events: GameEvent[];
}

/** The `x.matter_spent` event of a purchase of `grams` grams. */
function spent(grams: number, item: PurchaseItem): GameEvent {
  return { type: 'x.matter_spent', payload: { grams, item } };
}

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
    history: newHistory(),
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
function take(state: GameState, grams: number, now: number): GameStep {
  const taken = Math.min(grams, state.mass);
  const startedAt = state.startedAt ?? now;
  const next: GameState = {
    ...state,
    mass: state.mass - taken,
    matter: state.matter + taken,
    startedAt,
    // The start of the curve: the full hole, before the first spoonful.
    history:
      state.startedAt === null
        ? withPoint(state.history, historyPoint({ ...state, startedAt }, now))
        : state.history,
  };
  const events: GameEvent[] = [];

  const removedBefore = state.startMass - state.mass;
  const removedAfter = next.startMass - next.mass;
  let crossed = false;
  for (const milestone of MILESTONES) {
    if (removedBefore < milestone.grams && removedAfter >= milestone.grams) {
      events.push({ type: 'milestone', payload: { name: milestone.name, value: milestone.grams } });
      crossed = true;
    }
  }
  if (next.mass <= 0) next.mass = 0;
  // One point per power of 10 crossed, and the last one when the hole is empty.
  if (crossed || next.mass === 0) {
    next.history = withPoint(next.history, historyPoint(next, now));
  }
  if (next.mass === 0) {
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
export function click(state: GameState, now: number): GameStep {
  if (isComplete(state)) return { state, events: [] };
  return take(state, gramsPerClick(state), now);
}

/**
 * Moves the game on to `now`: takes from the hole what the workers dumped since the last tick, then
 * the refineries turn matter from the stock into refined matter. The first tick of a session only
 * starts the clock: a closed game does not progress, but a tab left in the background catches up on
 * its next tick. A completed run does not move.
 *
 * Every {@link PROGRESS_INTERVAL_MS} since the start of the run, it sends a progress report. A tab
 * catching up sends each report it missed, the game moved on to the time of each one.
 */
export function tick(state: GameState, now: number): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const events: GameEvent[] = [];
  let current = state;
  const { startedAt, tickedAt } = state;
  if (startedAt !== null && tickedAt !== null) {
    // The first report after the last tick, then each one up to now.
    const first = Math.max(1, Math.floor((tickedAt - startedAt) / PROGRESS_INTERVAL_MS) + 1);
    for (let k = first; startedAt + k * PROGRESS_INTERVAL_MS <= now; k++) {
      const at = startedAt + k * PROGRESS_INTERVAL_MS;
      const step = advance(current, at);
      current = step.state;
      events.push(...step.events);
      if (isComplete(current)) return { state: current, events };
      events.push(progress(current, at));
      current = { ...current, history: withPoint(current.history, historyPoint(current, at)) };
    }
  }
  const step = advance(current, now);
  return { state: step.state, events: [...events, ...step.events] };
}

/** The progress report of the run at `now`: time since the start, mass left and matter removed. */
function progress(state: GameState, now: number): GameEvent {
  const elapsedS = Math.max(0, now - (state.startedAt ?? now)) / 1000;
  const removed = state.startMass - state.mass;
  return {
    type: 'x.progress',
    payload: {
      elapsed_s: elapsedS,
      mass_g: state.mass,
      removed_g: removed,
      removed_per_s: removedPerS(removed, elapsedS),
    },
  };
}

/** Matter removed per second since the start of the run, 0 at the start. */
function removedPerS(removed: number, elapsedS: number): number {
  return elapsedS > 0 ? removed / elapsedS : 0;
}

/** The point of the curve of the run at `now`, with the same numbers as {@link progress}. */
function historyPoint(state: GameState, now: number): HistoryPoint {
  const elapsedS = Math.max(0, now - (state.startedAt ?? now)) / 1000;
  return {
    elapsedS,
    mass: state.mass,
    removedPerS: removedPerS(state.startMass - state.mass, elapsedS),
  };
}

/** The history with one more point. */
function withPoint(history: GameHistory, point: HistoryPoint): GameHistory {
  return { ...history, points: [...history.points, point] };
}

/**
 * The history with one more purchase. Buttons pass no clock: the purchase is dated at the last
 * {@link tick} (the game ticks every 100 ms), or at the start of the run before the first one.
 */
function withPurchase(state: GameState, item: HistoryPurchase['item']): GameHistory {
  const { startedAt } = state;
  const at = state.tickedAt ?? startedAt;
  const elapsedS = startedAt === null || at === null ? 0 : Math.max(0, at - startedAt) / 1000;
  return { ...state.history, purchases: [...state.history.purchases, { elapsedS, item }] };
}

/** One step of {@link tick}, from the last tick to `now`, without progress report. */
function advance(state: GameState, now: number): GameStep {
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
export function upgradeTool(state: GameState): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const result = upgradeGrade(state.tool, state.toolGrade, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, toolGrade: result.grade, matter: result.matter },
    events: [
      { type: 'x.tool_graded', payload: { tier: state.tool + 1, grade: result.grade + 1 } },
      spent(state.matter - result.matter, 'tool_grade'),
    ],
  };
}

/**
 * Buys the next tool with matter from the stock, once the tool in hand is in neutronium; the new
 * tool comes in wood. `tier` in the event is the tier number of SPEC.md (1 for the teaspoon, 11 for
 * the supertanker). Nothing happens at the last tier, before neutronium, without enough matter, or
 * once the run is complete.
 */
export function buyTool(state: GameState): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const result = buyNextToolAfterGrades(state.tool, state.toolGrade, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, tool: result.ownedIndex, toolGrade: result.grade, matter: result.matter },
    events: [
      { type: 'x.tool_bought', payload: { tier: result.ownedIndex + 1 } },
      spent(state.matter - result.matter, 'tool'),
    ],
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

/**
 * Applies a purchase of the crew with matter from the stock, with its `x.matter_spent` event, or
 * leaves the state as it is.
 */
function payCrew(
  state: GameState,
  item: PurchaseItem,
  buy: (workers: WorkersState, matter: number) => ReturnType<typeof hireCrewWorker>,
): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const result = buy(state.workers, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, workers: result.state, matter: result.matter },
    events: [spent(state.matter - result.matter, item)],
  };
}

/** Hires a worker, within the {@link housing} limit. The event gives the size of the crew. */
export function hireWorker(state: GameState): GameStep {
  if (crewIsFull(state)) return { state, events: [] };
  const step = payCrew(state, 'worker', hireCrewWorker);
  if (step.state === state) return step;
  const workers = step.state.workers.workers.length;
  const hired = { ...step.state, history: withPurchase(step.state, 'worker') };
  return { state: hired, events: [{ type: 'x.worker_hired', payload: { workers } }, ...step.events] };
}

/**
 * Whips the worker at `index` if they are on a cigarette break (D15): back to work at once, or, one
 * time in ten, they quit for good. Free; nothing happens once the hole is empty. `roll` is for tests.
 */
export function whipWorker(
  state: GameState,
  index: number,
  roll?: number,
): { state: GameState; outcome: WhipOutcome } {
  if (isComplete(state)) return { state, outcome: 'not-on-break' };
  const result = whipCrewWorker(state.workers, index, roll);
  if (result.outcome === 'not-on-break') return { state, outcome: result.outcome };
  return { state: { ...state, workers: result.state }, outcome: result.outcome };
}

/** Makes the whole crew, present and future, walk faster. */
export function upgradeCrewSpeed(state: GameState): GameStep {
  return payCrew(state, 'crew_speed', upgradeSpeed);
}

/** Gives the whole crew, present and future, a nicotine patch: more trips between two breaks. */
export function upgradeCrewPatch(state: GameState): GameStep {
  return payCrew(state, 'crew_patch', upgradePatch);
}

/** Gives the whole crew, present and future, the next tool of the catalog. */
export function upgradeCrewTool(state: GameState): GameStep {
  const price = crewToolPrice(state);
  if (price === null) return { state, events: [] };
  return payCrew(state, 'crew_tool', (workers, matter) => upgradeWorkerTool(workers, matter, price));
}

/**
 * Builds a refinery with matter from the stock. The event gives the number of refineries. Nothing
 * happens without enough matter.
 */
export function buildRefinery(state: GameState): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const result = buildCatalogRefinery(state.buildings, state.matter);
  if (!result.ok) return { state, events: [] };
  return {
    state: {
      ...state,
      buildings: result.state,
      matter: result.left,
      history: withPurchase(state, 'refinery'),
    },
    events: [
      { type: 'x.refinery_built', payload: { refineries: result.state.refineries } },
      spent(state.matter - result.left, 'refinery'),
    ],
  };
}

/**
 * Switches every refinery off, or back on (D9). Off, they keep their stock untouched: no matter
 * consumed, no refined matter made. Nothing happens once the run is complete.
 */
export function toggleRefineries(state: GameState): GameState {
  if (isComplete(state)) return state;
  return { ...state, buildings: toggleCatalogRefineries(state.buildings) };
}

/**
 * Builds the building `id` with refined matter: the grams of refined matter count as matter spent.
 * Nothing happens without enough refined matter.
 */
export function buildBuilding(state: GameState, id: string): GameStep {
  if (isComplete(state)) return { state, events: [] };
  const result = buildCatalogBuilding(state.buildings, id, state.refined);
  if (!result.ok) return { state, events: [] };
  return {
    state: { ...state, buildings: result.state, refined: result.left },
    events: [spent(state.refined - result.left, 'building')],
  };
}

/**
 * Starts a new run from the same starting mass, with a teaspoon again and an empty history. Keeps
 * the completed runs and the best time.
 */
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

const PURCHASES: readonly HistoryPurchase['item'][] = ['worker', 'refinery'];

/** Reads the history of a save, throwing a message for the player if it is broken. */
function readHistory(raw: unknown): GameHistory {
  const invalid = (): never => {
    throw new Error('Champ « history » invalide.');
  };
  const amount = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : invalid();
  const record = (value: unknown): Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : invalid();
  const history = record(raw);
  if (!Array.isArray(history.points) || !Array.isArray(history.purchases)) return invalid();
  return {
    points: history.points.map((item: unknown): HistoryPoint => {
      const point = record(item);
      return {
        elapsedS: amount(point.elapsedS),
        mass: amount(point.mass),
        removedPerS: amount(point.removedPerS),
      };
    }),
    purchases: history.purchases.map((item: unknown): HistoryPurchase => {
      const purchase = record(item);
      const kind = PURCHASES.find((candidate) => candidate === purchase.item) ?? invalid();
      return { elapsedS: amount(purchase.elapsedS), item: kind };
    }),
  };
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
  // refineries come back on. Version 8 had no history: its run starts with an empty one.
  const version = save.version;
  if (
    version !== SAVE_VERSION &&
    version !== 2 &&
    version !== 3 &&
    version !== 4 &&
    version !== 5 &&
    version !== 6 &&
    version !== 7 &&
    version !== 8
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
    history: version === SAVE_VERSION ? readHistory(save.history) : newHistory(),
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
