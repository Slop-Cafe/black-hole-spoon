/**
 * Page wiring: renders the game, saves it in localStorage, and talks to slop-cafe through the SDK
 * (`window.Slop`, from `/sdk.js`). The game must keep working if the SDK or the backend is down.
 * @module
 */

import './style.css';
import { drawBlackHole } from './blackhole.ts';
import { formatGrams } from './format.ts';
import {
  buyTool,
  click,
  exportSave,
  type GameEvent,
  type GameState,
  gramsPerClick,
  importSave,
  isComplete,
  newGame,
  remainingFraction,
  restart,
  runDurationS,
  START_MASS,
} from './game.ts';
import { nextTool, TOOLS, toolPrice } from './tools.ts';

/** Build hash used outside slop-cafe (`vite dev`, `vite preview`): any 7+ hex chars. */
const DEV_BUILD = '0000000';

/** True when served by slop-cafe, at `/play/:slug/b/:hash/`. */
const onSlopCafe = /\/play\/[^/]+\/b\/[^/]+\//.test(location.pathname);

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
  mass: $('mass'),
  matter: $('matter'),
  tool: $('tool'),
  toolCapacity: $('tool-capacity'),
  buyTool: $<HTMLButtonElement>('buy-tool'),
  shopNote: $('shop-note'),
  timer: $('timer'),
  end: $('end'),
  result: $('result'),
  restart: $<HTMLButtonElement>('restart'),
  leaderboardTitle: $('leaderboard-title'),
  leaderboard: $('leaderboard'),
  leaderboardNote: $('leaderboard-note'),
  credits: $('credits'),
  creditsNote: $('credits-note'),
  exportButton: $<HTMLButtonElement>('export'),
  importInput: $<HTMLInputElement>('import'),
  saveStatus: $('save-status'),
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

function downloadSave(): void {
  const blob = new Blob([exportSave(state)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${manifest?.slop ?? 'slop'}-save.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
  ui.saveStatus.textContent = 'Sauvegarde exportée.';
}

async function uploadSave(file: File): Promise<void> {
  try {
    state = importSave(await file.text());
    save();
    render();
    ui.saveStatus.textContent = 'Sauvegarde importée.';
    if (isComplete(state)) void showEndScreen();
  } catch (error) {
    ui.saveStatus.textContent = `Import impossible : ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    ui.importInput.value = '';
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function seconds(value: number): string {
  return `${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;
}

function render(): void {
  ui.mass.textContent = formatGrams(state.mass);
  ui.matter.textContent = formatGrams(state.matter);
  drawBlackHole(ui.canvas, remainingFraction(state));
  ui.hole.disabled = isComplete(state);
  renderShop();
  ui.end.hidden = !isComplete(state);
  ui.timer.textContent = state.startedAt === null ? '' : seconds(runDurationS(state, Date.now()));
  if (isComplete(state)) {
    const best = state.bestDurationS === null ? '' : ` Record : ${seconds(state.bestDurationS)}.`;
    ui.result.textContent = `Terminé en ${seconds(runDurationS(state, Date.now()))}. Parties terminées : ${state.runs}.${best}`;
  }
}

function renderShop(): void {
  ui.tool.textContent = TOOLS[state.tool]?.name ?? '';
  ui.toolCapacity.textContent = formatGrams(gramsPerClick(state));
  const next = nextTool(state.tool);
  ui.buyTool.hidden = next === null;
  if (next === null) {
    ui.shopNote.textContent = 'Rien de plus gros à vendre : c’est le meilleur outil.';
    return;
  }
  const price = toolPrice(state.tool + 1);
  ui.buyTool.textContent = `Acheter : ${next.name} (${formatGrams(next.capacityG)} par clic) · ${formatGrams(price)}`;
  ui.buyTool.disabled = isComplete(state) || state.matter < price;
  ui.shopNote.textContent = '';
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

setInterval(() => {
  if (state.startedAt !== null && !isComplete(state)) render();
}, 100);

// ---------------------------------------------------------------------------
// End screen: leaderboard and credits
// ---------------------------------------------------------------------------

async function showEndScreen(): Promise<void> {
  // The game_completed event must reach the backend before reading the leaderboard.
  await window.Slop?.flush();
  await Promise.all([showLeaderboard(), showCredits()]);
}

async function showLeaderboard(): Promise<void> {
  const board = manifest?.leaderboards?.[0];
  if (!manifest || !board) return;
  ui.leaderboardTitle.textContent = board.title;
  ui.leaderboard.replaceChildren();
  try {
    const response = await fetch(`/api/slops/${manifest.slop}/leaderboards/${board.id}?limit=10`);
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
  const credits = (manifest && (await window.Slop?.credits())) || [];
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
// Events
// ---------------------------------------------------------------------------

function send(events: GameEvent[]): void {
  if (manifest) for (const event of events) window.Slop?.event(event.type, event.payload);
}

ui.hole.addEventListener('click', () => {
  const result = click(state, Date.now());
  state = result.state;
  send(result.events);
  save();
  render();
  if (isComplete(state)) void showEndScreen();
});

ui.buyTool.addEventListener('click', () => {
  const result = buyTool(state);
  state = result.state;
  send(result.events);
  save();
  render();
});

ui.restart.addEventListener('click', () => {
  state = restart(state);
  save();
  render();
});

window.addEventListener('resize', () => drawBlackHole(ui.canvas, remainingFraction(state)));
ui.login.addEventListener('click', () => window.Slop?.login());
ui.exportButton.addEventListener('click', downloadSave);
ui.importInput.addEventListener('change', () => {
  const file = ui.importInput.files?.[0];
  if (file) void uploadSave(file);
});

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
    // On slop-cafe the SDK reads slop and build from the URL. With `vite dev`, the page is served at
    // `/`: give them explicitly (the dev server proxies `/sdk.js` and `/api` to the backend).
    await sdk.init(onSlopCafe ? undefined : { slop: manifest.slop, build: DEV_BUILD });
  }
  renderPlayer();
  if (isComplete(state)) await showEndScreen();
}

void start();
