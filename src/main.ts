/**
 * Page wiring: renders the game, saves it in localStorage, and talks to slop-cafe through the SDK
 * (`window.Slop`, from `/sdk.js`). The game must keep working if the SDK or the backend is down.
 * @module
 */

import './style.css';
import { drawBlackHole } from './blackhole.ts';
import { BUILDINGS, refineryPrice } from './buildings.ts';
import { renderEndChart } from './end-chart.ts';
import { formatGrams } from './format.ts';
import { massGaugeFraction, massGaugeTicks } from './mass-gauge.ts';
import {
  buildBuilding,
  buildRefinery,
  buyTool,
  click,
  crewIsFull,
  crewToolPrice,
  exportSave,
  type GameEvent,
  type GameState,
  gramsPerClick,
  gramsPerTrip,
  hireWorker,
  housing,
  importSave,
  isComplete,
  nextToolPrice,
  newGame,
  remainingFraction,
  restart,
  runDurationS,
  START_MASS,
  tick,
  toggleRefineries,
  toolGradePrice,
  upgradeCrewPatch,
  upgradeCrewSpeed,
  upgradeCrewTool,
  upgradeTool,
  whipWorker,
} from './game.ts';
import { GRADES, nextTool, toolCapacity, TOOLS } from './tools.ts';
import {
  firstOnBreak,
  legMs,
  patchUpgradePrice,
  speedUpgradePrice,
  tripsBeforeBreak,
  workerPrice,
  workersOnBreak,
} from './workers.ts';
import { startWorkersView } from './workers-view.ts';
import { startCrewPanel } from './crew-panel.ts';
import { startSiteView } from './site-view.ts';
import { startEasterEgg } from './easter-egg.ts';

/** Build hash used outside slop-cafe (`vite dev`, `vite preview`): any 7+ hex chars. */
const DEV_BUILD = '0000000';

/** The build's hash when served by slop-cafe, at `/play/:slug/b/:hash/`; null elsewhere. */
const buildHash = /\/play\/[^/]+\/b\/([^/]+)\//.exec(location.pathname)?.[1] ?? null;

/** True when served by slop-cafe. */
const onSlopCafe = buildHash !== null;

/**
 * Test mode: `?mass=100` starts from a small black hole, to reach the end screen in a few clicks.
 * It keeps its own save, so the real run is left alone.
 */
const testMass = ((): number | null => {
  const value = Math.floor(Number(new URLSearchParams(location.search).get('mass')));
  return Number.isFinite(value) && value >= 1 ? Math.min(value, START_MASS) : null;
})();

/** The parts of `slop.json` the page uses. */
interface ManifestInfo {
  slop: string;
  leaderboards?: { id: string; title: string }[];
}

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
};

const ui = {
  player: $('player'),
  login: $<HTMLButtonElement>('login'),
  hole: $<HTMLButtonElement>('hole'),
  canvas: $<HTMLCanvasElement>('blackhole'),
  workersLayer: $<HTMLCanvasElement>('workers-layer'),
  mass: $('mass'),
  matter: $('matter'),
  massGauge: $('mass-gauge'),
  massGaugeFill: $('mass-gauge-fill'),
  massGaugeTicks: $('mass-gauge-ticks'),
  floaters: $('floaters'),
  tool: $('tool'),
  toolGrade: $('tool-grade'),
  toolCapacity: $('tool-capacity'),
  toolButton: $<HTMLButtonElement>('tool-button'),
  toolOffer: $('tool-offer'),
  toolArrow: $('tool-arrow'),
  nextTool: $('next-tool'),
  nextToolCapacity: $('next-tool-capacity'),
  nextToolPrice: $('next-tool-price'),
  nextToolButton: $<HTMLButtonElement>('next-tool-button'),
  shopNote: $('shop-note'),
  crewCount: $('crew-count'),
  crewHousing: $('crew-housing'),
  crewBreak: $('crew-break'),
  crewTool: $('crew-tool'),
  crewToolCapacity: $('crew-tool-capacity'),
  crewTrip: $('crew-trip'),
  crewTripsPerBreak: $('crew-trips-per-break'),
  hire: $<HTMLButtonElement>('hire'),
  whip: $<HTMLButtonElement>('whip'),
  whipNote: $('whip-note'),
  crewSpeed: $<HTMLButtonElement>('crew-speed'),
  crewPatch: $<HTMLButtonElement>('crew-patch'),
  crewToolUp: $<HTMLButtonElement>('crew-tool-up'),
  crewNote: $('crew-note'),
  refined: $('refined'),
  refineries: $('refineries'),
  refineriesState: $('refineries-state'),
  housing: $('housing'),
  housingTaken: $('housing-taken'),
  buildRefinery: $<HTMLButtonElement>('build-refinery'),
  toggleRefineries: $<HTMLButtonElement>('toggle-refineries'),
  siteScene: $<HTMLCanvasElement>('site-scene'),
  buildings: $('buildings'),
  timer: $('timer'),
  end: $<HTMLDialogElement>('end'),
  result: $('result'),
  endCharts: $('end-charts'),
  restart: $<HTMLButtonElement>('restart'),
  leaderboardTitle: $('leaderboard-title'),
  leaderboard: $('leaderboard'),
  leaderboardNote: $('leaderboard-note'),
  credits: $('credits'),
  creditsNote: $('credits-note'),
};

/** Manifest of this build, null until loaded (or if the slug is still the `<slug>` placeholder). */
let manifest: ManifestInfo | null = null;
/** localStorage key, per slop: games served from the same origin must not share saves. */
let saveKey = 'slop.save';
let state = newGame(testMass ?? START_MASS);

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

function loadState(): GameState {
  try {
    const saved = localStorage.getItem(saveKey);
    if (saved) {
      const loaded = importSave(saved);
      if (testMass === null || loaded.startMass === testMass) return loaded;
    }
  } catch {}
  return newGame(testMass ?? START_MASS);
}

function save(): void {
  try {
    localStorage.setItem(saveKey, exportSave(state));
  } catch {}
}

/** Loads an exported save (old versions converted by `importSave`), or throws why it can't. */
function loadSave(text: string): void {
  state = importSave(text);
  save();
  render();
  if (isComplete(state)) void showEndScreen();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function seconds(value: number): string {
  return `${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;
}

/** The starting mass the graduations of the gauge were drawn for. */
let massGaugeTicksFor: number | null = null;

/** The remaining-mass gauge (D16): its fill, and its graduations when the starting mass changes. */
function renderMassGauge(): void {
  const fraction = massGaugeFraction(state.startMass, state.mass);
  ui.massGaugeFill.style.width = `${fraction * 100}%`;
  ui.massGauge.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
  if (massGaugeTicksFor === state.startMass) return;
  massGaugeTicksFor = state.startMass;
  ui.massGaugeTicks.replaceChildren(
    ...massGaugeTicks(state.startMass).map((tick) => {
      const mark = document.createElement('span');
      mark.style.left = `${tick * 100}%`;
      return mark;
    }),
  );
}

function render(): void {
  ui.mass.textContent = formatGrams(state.mass);
  renderMassGauge();
  ui.matter.textContent = formatGrams(state.matter);
  drawBlackHole(ui.canvas, remainingFraction(state));
  ui.hole.disabled = isComplete(state);
  renderShop();
  renderCrew();
  renderSite();
  if (!isComplete(state) && ui.end.open) ui.end.close();
  ui.timer.textContent = state.startedAt === null ? '' : seconds(runDurationS(state, Date.now()));
  if (isComplete(state)) {
    const best = state.bestDurationS === null ? '' : ` Record : ${seconds(state.bestDurationS)}.`;
    ui.result.textContent = `Terminé en ${seconds(runDurationS(state, Date.now()))}. Parties terminées : ${state.runs}.${best}`;
  }
}

function renderShop(): void {
  const done = isComplete(state);
  ui.tool.textContent = TOOLS[state.tool]?.name ?? '';
  ui.toolGrade.textContent = (GRADES[state.toolGrade]?.name ?? '').toLowerCase();
  ui.toolCapacity.textContent = formatGrams(gramsPerClick(state));

  // The tool in hand buys its next material, up to neutronium.
  const gradePrice = toolGradePrice(state);
  const nextGrade = GRADES[state.toolGrade + 1];
  if (gradePrice !== null && nextGrade !== undefined) {
    const capacity = toolCapacity(state.tool, state.toolGrade + 1);
    ui.toolOffer.textContent = `Passer en ${nextGrade.name.toLowerCase()} (${formatGrams(capacity)} par clic) · ${formatGrams(gradePrice)}`;
    ui.toolButton.disabled = done || state.matter < gradePrice;
  } else {
    ui.toolOffer.textContent = `Déjà en ${(GRADES[state.toolGrade]?.name ?? '').toLowerCase()} : matériau maximum`;
    ui.toolButton.disabled = true;
  }

  // The next tool, in wood: greyed out until the tool in hand is in neutronium. Gone at the last tier.
  const next = nextTool(state.tool);
  const price = nextToolPrice(state);
  const last = next === null || price === null;
  ui.toolArrow.hidden = last;
  ui.nextToolButton.hidden = last;
  if (!last) {
    ui.nextTool.textContent = next.name;
    ui.nextToolCapacity.textContent = formatGrams(toolCapacity(state.tool + 1, 0));
    ui.nextToolPrice.textContent = formatGrams(price);
    ui.nextToolButton.disabled = done || gradePrice !== null || state.matter < price;
  }
  ui.shopNote.textContent =
    last && gradePrice === null ? 'Rien de plus gros à vendre : c’est le meilleur outil, dans le meilleur matériau.' : '';
}

function renderCrew(): void {
  const crew = state.workers;
  const done = isComplete(state);
  const onBreak = workersOnBreak(crew);
  ui.crewCount.textContent = String(crew.workers.length);
  ui.crewHousing.textContent = String(housing(state));
  ui.crewBreak.textContent = onBreak === 0 ? 'aucun' : String(onBreak);
  ui.crewTool.textContent = TOOLS[crew.toolLevel]?.name ?? '';
  ui.crewToolCapacity.textContent = formatGrams(gramsPerTrip(state));
  ui.crewTrip.textContent = `${((2 * legMs(crew.speedLevel)) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`;
  ui.crewTripsPerBreak.textContent = String(tripsBeforeBreak(crew.patchLevel));

  const hirePrice = workerPrice(crew.workers.length);
  ui.hire.textContent = `Embaucher · ${formatGrams(hirePrice)}`;
  ui.hire.disabled = done || crewIsFull(state) || state.matter < hirePrice;
  ui.whip.disabled = done || onBreak === 0;
  const speedPrice = speedUpgradePrice(crew.speedLevel);
  ui.crewSpeed.textContent = `Marcher plus vite · ${formatGrams(speedPrice)}`;
  ui.crewSpeed.disabled = done || state.matter < speedPrice;
  const patchPrice = patchUpgradePrice(crew.patchLevel);
  ui.crewPatch.textContent = `Patch de nicotine : ${tripsBeforeBreak(crew.patchLevel + 1)} trajets entre deux pauses · ${formatGrams(patchPrice)}`;
  ui.crewPatch.disabled = done || state.matter < patchPrice;
  const toolPriceForCrew = crewToolPrice(state);
  const next = nextTool(crew.toolLevel);
  ui.crewToolUp.hidden = toolPriceForCrew === null || next === null;
  if (toolPriceForCrew !== null && next !== null) {
    ui.crewToolUp.textContent = `Outil du groupe : ${next.name} · ${formatGrams(toolPriceForCrew)}`;
    ui.crewToolUp.disabled = done || state.matter < toolPriceForCrew;
  }
  ui.crewNote.textContent = crewIsFull(state)
    ? `Logements pleins : construis un bâtiment au chantier.`
    : '';
}

/** One button per building of the catalog, made once: the catalog lives in the code. */
const buildingButtons = BUILDINGS.map((building) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.addEventListener('click', () => {
    const result = buildBuilding(state, building.id);
    state = result.state;
    send(result.events);
    save();
    render();
  });
  ui.buildings.append(button);
  return { building, button };
});

function renderSite(): void {
  const done = isComplete(state);
  const built = state.buildings;
  ui.refined.textContent = formatGrams(state.refined);
  ui.refineries.textContent = String(built.refineries);
  ui.refineriesState.textContent = built.refineriesOn ? 'allumés' : 'éteints';
  ui.housing.textContent = String(housing(state));
  ui.housingTaken.textContent = String(Math.min(state.workers.workers.length, housing(state)));
  const price = refineryPrice(built);
  ui.buildRefinery.textContent = `Acheter un raffineur · ${formatGrams(price)}`;
  ui.buildRefinery.disabled = done || state.matter < price;
  ui.toggleRefineries.textContent = built.refineriesOn ? 'Éteindre les raffineurs' : 'Allumer les raffineurs';
  ui.toggleRefineries.setAttribute('aria-pressed', String(built.refineriesOn));
  ui.toggleRefineries.disabled = done || built.refineries === 0;
  for (const { building, button } of buildingButtons) {
    const count = built.buildings[building.id] ?? 0;
    button.textContent = `${building.name} (+${building.housing} lits${count > 0 ? `, ×${count}` : ''}) · ${formatGrams(building.priceRefinedG)} raffinés`;
    button.disabled = done || state.refined < building.priceRefinedG;
  }
}

function renderPlayer(): void {
  const player = window.Slop?.player();
  if (!player || !manifest) {
    ui.player.textContent = 'Hors ligne : la partie ne sera pas enregistrée.';
    ui.login.hidden = true;
  } else if (player.connected) {
    ui.player.textContent = `Joueur : ${player.name ?? player.id}`;
    ui.login.hidden = true;
  } else {
    ui.player.textContent = 'Joueur anonyme : connecte-toi pour entrer au classement.';
    ui.login.hidden = false;
  }
}

/**
 * Game loop: moves the workers on and refreshes the page. A tab in the background ticks less often
 * and catches up on its next tick; the first tick after loading only starts the workers' clock.
 */
setInterval(() => {
  if (isComplete(state)) return;
  const matterBefore = state.matter;
  const massBefore = state.mass;
  const result = tick(state, Date.now());
  state = result.state;
  send(result.events);
  if (state.matter !== matterBefore) save();
  // Workers brought matter back (D14): the counter reacts, even if refineries ate part of it.
  if (state.mass < massBefore) pulseMatter();
  if (state.startedAt !== null) render();
  if (isComplete(state)) void showEndScreen();
}, 100);

// ---------------------------------------------------------------------------
// End screen: curves of the run, leaderboard and credits
// ---------------------------------------------------------------------------

/**
 * Opens the end credits modal over the game, draws the curves of the run, then fills in the
 * leaderboard and the credits.
 */
async function showEndScreen(): Promise<void> {
  if (!ui.end.open) ui.end.showModal();
  showEndCharts();
  try {
    // The game_completed event must reach the backend before reading the leaderboard.
    await window.Slop?.flush();
  } catch {}
  await Promise.all([showLeaderboard(), showCredits()]);
}

/** The curves of the run (D12), from the history in the save: no server needed. */
function showEndCharts(): void {
  renderEndChart(ui.endCharts, state.history, ui.endCharts.clientWidth);
}

async function showLeaderboard(): Promise<void> {
  const board = manifest?.leaderboards?.[0];
  ui.leaderboard.replaceChildren();
  if (!manifest || !board) {
    ui.leaderboardNote.textContent = 'Classement indisponible.';
    return;
  }
  // On slop-cafe, only the runs of this build (D12); elsewhere (local dev), the global leaderboard.
  ui.leaderboardTitle.textContent = buildHash === null ? board.title : `${board.title} sur ce build`;
  const build = buildHash === null ? '' : `&build=${encodeURIComponent(buildHash)}`;
  try {
    const response = await fetch(`/api/slops/${manifest.slop}/leaderboards/${board.id}?limit=10${build}`);
    if (!response.ok) throw new Error(String(response.status));
    const body = (await response.json()) as {
      entries: { rank: number; name: string; value: number }[];
    };
    for (const entry of body.entries) {
      const item = document.createElement('li');
      item.textContent = `${entry.name} : ${seconds(entry.value)}`;
      ui.leaderboard.append(item);
    }
    const connected = window.Slop?.player().connected ?? false;
    ui.leaderboardNote.textContent =
      body.entries.length === 0
        ? 'Personne au classement pour le moment.'
        : connected
          ? ''
          : 'Les joueurs anonymes ne figurent pas au classement.';
  } catch {
    ui.leaderboardNote.textContent = 'Classement indisponible.';
  }
}

async function showCredits(): Promise<void> {
  ui.credits.replaceChildren();
  const sdk = window.Slop;
  if (!manifest || !sdk) {
    ui.creditsNote.textContent = 'Générique indisponible.';
    return;
  }
  let credits: SlopCredit[];
  try {
    credits = (await sdk.credits()) || [];
  } catch {
    ui.creditsNote.textContent = 'Générique indisponible.';
    return;
  }
  for (const credit of credits) {
    const item = document.createElement('li');
    item.className = credit.kind;
    const name = document.createElement('strong');
    name.textContent = credit.name;
    const title = document.createElement('span');
    title.className = 'job-title';
    title.textContent = credit.job_title;
    item.append(name, ' · ', title);
    if (credit.kind === 'agent') {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = 'agent';
      item.append(' ', badge);
    }
    if (credit.blurb) {
      const blurb = document.createElement('p');
      blurb.textContent = credit.blurb;
      item.append(blurb);
    }
    ui.credits.append(item);
  }
  ui.creditsNote.textContent = credits.length === 0 ? 'Le générique est en cours d’écriture…' : '';
}

// ---------------------------------------------------------------------------
// Feedback on the grams won (D14)
// ---------------------------------------------------------------------------

/**
 * A « +N g » that springs from the black hole and rises to the matter counter of the banner, fading
 * (style.css: just a fade, without moving, when the player prefers reduced motion).
 */
function floatGain(grams: number): void {
  const from = ui.hole.getBoundingClientRect();
  const to = ui.matter.getBoundingClientRect();
  const x = from.left + from.width / 2;
  const y = from.top + from.height / 2;
  const label = document.createElement('span');
  label.className = 'gain-float';
  label.textContent = `+${formatGrams(grams)}`;
  label.style.left = `${x + window.scrollX}px`;
  label.style.top = `${y + window.scrollY}px`;
  label.style.setProperty('--dx', `${to.left + to.width / 2 - x}px`);
  label.style.setProperty('--dy', `${to.top + to.height / 2 - y}px`);
  label.addEventListener('animationend', () => label.remove());
  ui.floaters.append(label);
}

/**
 * Makes the matter counter flash and swell. A pulse under way is left to finish, so that a steady
 * stream of gains keeps it pulsing instead of freezing it on its first frame.
 */
function pulseMatter(): void {
  ui.matter.classList.add('gain');
}

ui.matter.addEventListener('animationend', () => ui.matter.classList.remove('gain'));

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function send(events: GameEvent[]): void {
  if (manifest) for (const event of events) window.Slop?.event(event.type, event.payload);
}

ui.hole.addEventListener('click', (event) => {
  // A click (not a key) on a worker on a cigarette break, drawn over the hole, whips them (D15).
  if (event.detail > 0 && whip(workersView.workerAt(event.clientX, event.clientY))) return;
  const massBefore = state.mass;
  const result = click(state, Date.now());
  state = result.state;
  send(result.events);
  save();
  render();
  const taken = massBefore - state.mass;
  if (taken > 0) {
    floatGain(taken);
    pulseMatter();
  }
  if (isComplete(state)) void showEndScreen();
});

/** Clears the « s'est barré » message of the workers' panel, a few seconds after the last one. */
let whipNoteTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Whips the worker at `index` if they are on a cigarette break (D15): the scene shows the crack,
 * and a worker who quits walks off it while the workers' panel says so. False when nobody was
 * whipped.
 */
function whip(index: number): boolean {
  const result = whipWorker(state, index);
  if (result.outcome === 'not-on-break') return false;
  state = result.state;
  workersView.whipped(index, result.outcome);
  if (result.outcome === 'quit') {
    ui.whipNote.textContent = 'Un ouvrier s’est barré.';
    clearTimeout(whipNoteTimer);
    whipNoteTimer = setTimeout(() => (ui.whipNote.textContent = ''), 4_000);
  }
  save();
  render();
  return true;
}

ui.whip.addEventListener('click', () => whip(firstOnBreak(state.workers)));

for (const [button, buy] of [
  [ui.toolButton, upgradeTool],
  [ui.nextToolButton, buyTool],
  [ui.hire, hireWorker],
  [ui.crewSpeed, upgradeCrewSpeed],
  [ui.crewPatch, upgradeCrewPatch],
  [ui.crewToolUp, upgradeCrewTool],
  [ui.buildRefinery, buildRefinery],
] as const) {
  button.addEventListener('click', () => {
    const result = buy(state);
    state = result.state;
    send(result.events);
    save();
    render();
  });
}

ui.toggleRefineries.addEventListener('click', () => {
  state = toggleRefineries(state);
  save();
  render();
});

// The modal stays until the player starts again: Escape does not close it.
ui.end.addEventListener('cancel', (event) => event.preventDefault());

ui.restart.addEventListener('click', () => {
  state = restart(state);
  save();
  render();
});

window.addEventListener('resize', () => {
  drawBlackHole(ui.canvas, remainingFraction(state));
  if (ui.end.open) showEndCharts();
});
ui.login.addEventListener('click', () => window.Slop?.login());

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function loadManifest(): Promise<ManifestInfo | null> {
  try {
    // Relative path: the build is served from `/play/:slug/b/:hash/`. slop-cafe adds the credits.
    const response = await fetch('./slop.json');
    if (!response.ok) return null;
    const loaded = (await response.json()) as ManifestInfo;
    if (loaded.slop.startsWith('<')) {
      console.warn('slop.json: replace "<slug>" with the slug of the slop (the repository name).');
      return null;
    }
    return loaded;
  } catch {
    return null;
  }
}

async function start(): Promise<void> {
  manifest = await loadManifest();
  if (manifest) saveKey = `${manifest.slop}.save`;
  if (testMass !== null) saveKey += '.test';
  state = loadState();
  render();

  const sdk = window.Slop;
  if (sdk && manifest) {
    // The slop-cafe bar above the game (export, import, reset) goes through the game's own save.
    // `?.`: an older backend's SDK has no registerSave, and the game must still start.
    sdk.registerSave?.({
      export: () => exportSave(state),
      import: loadSave,
      // A run from scratch, at the test mass in test mode; render() also closes the end screen.
      reset: () => {
        state = newGame(testMass ?? START_MASS);
        save();
        render();
      },
    });
    // On slop-cafe the SDK reads slop and build from the URL. With `vite dev`, the page is served at
    // `/`: give them explicitly (the dev server proxies `/sdk.js` and `/api` to the backend).
    await sdk.init(onSlopCafe ? undefined : { slop: manifest.slop, build: DEV_BUILD });
  }
  renderPlayer();
  if (isComplete(state)) await showEndScreen();
}

startCrewPanel($('crew-rig'));
const bannerTitle = document.querySelector<HTMLElement>('.banner h1');
if (bannerTitle) startEasterEgg(bannerTitle);
const workersView = startWorkersView(ui.workersLayer, () => ({
  crew: state.workers,
  fraction: remainingFraction(state),
  gramsPerTrip: gramsPerTrip(state),
}));
startSiteView(ui.siteScene, () => ({
  refineries: state.buildings.refineries,
  refineriesOn: state.buildings.refineriesOn,
  buildings: state.buildings.buildings,
  workers: state.workers.workers.length,
  refined: state.refined,
}));
void start();
