/**
 * The workers (D3 in SPEC.md): each one walks to the black hole, scoops, walks back and dumps the
 * load into the stock. Every {@link TRIPS_BEFORE_BREAK} trips, a cigarette break, a bit later with
 * each level of nicotine patch (D8). Upgrades apply to
 * the whole crew, never to one worker. Pure rules, without any DOM; `game.ts` wires them in another
 * issue.
 * @module
 */

/** One leg of a trip (to the hole or back), in ms, at walking speed level 0 (D6 in SPEC.md). */
export const LEG_MS = 2_500;

/** Trips a worker makes before a cigarette break, without nicotine patch. */
export const TRIPS_BEFORE_BREAK = 10;

/** Each level of nicotine patch adds this many trips before the break (D8 in SPEC.md). */
export const PATCH_TRIPS = 5;

/** Length of the cigarette break, in ms. */
export const BREAK_MS = 20_000;

/** Each walking speed level makes the crew this many times faster. */
export const SPEED_FACTOR = 1.25;

/** Price of the first worker, in grams of matter. */
export const WORKER_BASE_PRICE = 100;

/** Each worker costs this many times the previous one. */
export const WORKER_PRICE_GROWTH = 1.15;

/** Price of the first walking speed upgrade, in grams of matter. */
export const SPEED_UPGRADE_BASE_PRICE = 1_000;

/** Each walking speed upgrade costs this many times the previous one. */
export const SPEED_UPGRADE_PRICE_GROWTH = 4;

/** Price of the first nicotine patch, in grams of matter. */
export const PATCH_BASE_PRICE = 2_000;

/** Each nicotine patch costs this many times the previous one. */
export const PATCH_PRICE_GROWTH = 4;

/** `aller`: walking to the hole; `retour`: walking back with the load; `clope`: on a break. */
export type WorkerPhase = 'aller' | 'retour' | 'clope';

export interface Worker {
  phase: WorkerPhase;
  /** Time spent in the current phase, in ms. */
  elapsedMs: number;
  /** Round trips completed (load dumped) since the last break, or since the worker was hired. */
  trips: number;
}

export interface WorkersState {
  workers: Worker[];
  /** Walking speed level of the crew, from 0. */
  speedLevel: number;
  /** Nicotine patch level of the crew, from 0: {@link PATCH_TRIPS} more trips before the break each. */
  patchLevel: number;
  /** Tier of the crew's tool in the tool catalog (0: teaspoon). */
  toolLevel: number;
}

/** A purchase: the new state and the matter left, or why it failed. */
export type Purchase =
  | { ok: true; state: WorkersState; matter: number }
  | { ok: false; reason: 'not-enough-matter' };

export function newWorkers(): WorkersState {
  return { workers: [], speedLevel: 0, patchLevel: 0, toolLevel: 0 };
}

/** Length of one leg at a speed level, in whole ms (at least 1, so time always moves on). */
export function legMs(speedLevel: number): number {
  return Math.max(1, Math.round(LEG_MS / SPEED_FACTOR ** speedLevel));
}

/** Trips a worker makes between two cigarette breaks, at a nicotine patch level. */
export function tripsBeforeBreak(patchLevel: number): number {
  return TRIPS_BEFORE_BREAK + PATCH_TRIPS * patchLevel;
}

function phaseMs(phase: WorkerPhase, leg: number): number {
  return phase === 'clope' ? BREAK_MS : leg;
}

/** How far a worker is in its phase, from 0 to 1: for drawing them on their way. */
export function phaseProgress(state: WorkersState, worker: Worker): number {
  return Math.min(1, worker.elapsedMs / phaseMs(worker.phase, legMs(state.speedLevel)));
}

/** Moves one worker forward by `dtMs`. Returns the worker and the trips completed meanwhile. */
function advance(
  worker: Worker,
  dtMs: number,
  leg: number,
  perBreak: number,
): { worker: Worker; trips: number } {
  let { phase, elapsedMs, trips } = worker;
  let done = 0;
  let left = dtMs;
  // A full cycle (all the trips then a break) from the start of a walk: skip it in one step, so
  // that a tab coming back from the background does not loop over every trip.
  const cycleMs = perBreak * 2 * leg + BREAK_MS;
  for (;;) {
    if (phase === 'aller' && elapsedMs === 0 && trips === 0) {
      const cycles = Math.floor(left / cycleMs);
      done += cycles * perBreak;
      left -= cycles * cycleMs;
    }
    const remaining = phaseMs(phase, leg) - elapsedMs;
    if (left < remaining) {
      elapsedMs += left;
      break;
    }
    left -= remaining;
    elapsedMs = 0;
    if (phase === 'aller') {
      phase = 'retour';
    } else if (phase === 'retour') {
      trips += 1;
      done += 1;
      phase = trips >= perBreak ? 'clope' : 'aller';
    } else {
      trips = 0;
      phase = 'aller';
    }
  }
  return { worker: { phase, elapsedMs, trips }, trips: done };
}

/**
 * Moves the whole crew forward by `dtMs`. Returns the new state and the grams dumped into the stock
 * meanwhile: `gramsPerTrip` per completed round trip (the capacity of the crew's tool). One big
 * `dtMs` gives the same result as many small ones.
 */
export function tickWorkers(
  state: WorkersState,
  dtMs: number,
  gramsPerTrip: number,
): { state: WorkersState; grams: number } {
  if (!(dtMs > 0) || state.workers.length === 0) return { state, grams: 0 };
  const leg = legMs(state.speedLevel);
  const perBreak = tripsBeforeBreak(state.patchLevel);
  let trips = 0;
  const workers = state.workers.map((worker) => {
    const result = advance(worker, dtMs, leg, perBreak);
    trips += result.trips;
    return result.worker;
  });
  return { state: { ...state, workers }, grams: trips * gramsPerTrip };
}

/** Number of workers on a cigarette break. */
export function workersOnBreak(state: WorkersState): number {
  return state.workers.filter((worker) => worker.phase === 'clope').length;
}

/** Price of the next worker, in grams of matter: it grows with each hire. */
export function workerPrice(hired: number): number {
  return Math.round(WORKER_BASE_PRICE * WORKER_PRICE_GROWTH ** hired);
}

/** Price of the next walking speed upgrade, in grams of matter. */
export function speedUpgradePrice(speedLevel: number): number {
  return Math.round(SPEED_UPGRADE_BASE_PRICE * SPEED_UPGRADE_PRICE_GROWTH ** speedLevel);
}

/** Price of the next nicotine patch, in grams of matter. */
export function patchUpgradePrice(patchLevel: number): number {
  return Math.round(PATCH_BASE_PRICE * PATCH_PRICE_GROWTH ** patchLevel);
}

function pay(price: number, matter: number, state: WorkersState): Purchase {
  return matter < price
    ? { ok: false, reason: 'not-enough-matter' }
    : { ok: true, state, matter: matter - price };
}

/** Hires a worker, who starts walking to the hole. */
export function hireWorker(state: WorkersState, matter: number): Purchase {
  const worker: Worker = { phase: 'aller', elapsedMs: 0, trips: 0 };
  return pay(workerPrice(state.workers.length), matter, {
    ...state,
    workers: [...state.workers, worker],
  });
}

/**
 * Makes the whole crew walk faster. Workers on their way keep their progress (halfway stays
 * halfway); the break does not get shorter.
 */
export function upgradeSpeed(state: WorkersState, matter: number): Purchase {
  const speedLevel = state.speedLevel + 1;
  const ratio = legMs(speedLevel) / legMs(state.speedLevel);
  const workers = state.workers.map((worker) =>
    worker.phase === 'clope' ? worker : { ...worker, elapsedMs: Math.round(worker.elapsedMs * ratio) },
  );
  return pay(speedUpgradePrice(state.speedLevel), matter, { ...state, speedLevel, workers });
}

/**
 * Gives the whole crew a nicotine patch: {@link PATCH_TRIPS} more trips before each break. Trips
 * already made since the last break still count; the break itself stays as long.
 */
export function upgradePatch(state: WorkersState, matter: number): Purchase {
  return pay(patchUpgradePrice(state.patchLevel), matter, {
    ...state,
    patchLevel: state.patchLevel + 1,
  });
}

/**
 * Gives the whole crew the next tool of the catalog. Its `price` and its capacity (the
 * `gramsPerTrip` of {@link tickWorkers}) come from the tool catalog, when the crew is wired into
 * the game.
 */
export function upgradeWorkerTool(state: WorkersState, matter: number, price: number): Purchase {
  return pay(price, matter, { ...state, toolLevel: state.toolLevel + 1 });
}

/** Chance, on each lash of the whip, that the worker quits the site for good (D15 in SPEC.md). */
export const QUIT_CHANCE = 0.1;

/** Index of the first worker on a cigarette break, or -1 when nobody smokes. */
export function firstOnBreak(state: WorkersState): number {
  return state.workers.findIndex((worker) => worker.phase === 'clope');
}

/**
 * What a lash of the whip did: nothing (the worker is not on a break, or does not exist), the
 * worker went back to work, or the worker quit.
 */
export type WhipOutcome = 'not-on-break' | 'back-to-work' | 'quit';

/**
 * Whips the worker at `index`, if they are on a cigarette break (D15 in SPEC.md): the break ends at
 * once and they walk back to the hole, with the trips before the next break counted from zero. But
 * when `roll` (from 0 to 1, `Math.random()` by default) is under {@link QUIT_CHANCE}, they quit:
 * they leave the crew, freeing their bed, and the next hire costs as much as the crew left.
 */
export function whipWorker(
  state: WorkersState,
  index: number,
  roll: number = Math.random(),
): { state: WorkersState; outcome: WhipOutcome } {
  if (state.workers[index]?.phase !== 'clope') return { state, outcome: 'not-on-break' };
  if (roll < QUIT_CHANCE) {
    return { state: { ...state, workers: state.workers.filter((_, i) => i !== index) }, outcome: 'quit' };
  }
  const workers = state.workers.map((worker, i): Worker =>
    i === index ? { phase: 'aller', elapsedMs: 0, trips: 0 } : worker,
  );
  return { state: { ...state, workers }, outcome: 'back-to-work' };
}
