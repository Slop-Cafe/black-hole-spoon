/**
 * Draws the workers (D3 in SPEC.md) on a canvas laid over the black hole: each one walks from the
 * edge to the hole and back with the load, following their phase in the game state, and sits at the
 * edge with a thin trail of smoke during the cigarette break. With a big crew, a sample is drawn and
 * the rest shows as « +N ». When a worker dumps the load, a discreet « +N g » rises over them (D14);
 * past a few per second, the loads are grouped into one label. A worker on a break can be whipped
 * (D15): the whip cracks over them, and a worker who quits walks off the scene.
 *
 * The game ticks every 100 ms; between two ticks the view carries each worker on at the same pace,
 * so the walk stays smooth.
 * @module
 */

import { formatGrams } from './format.ts';
import { BREAK_MS, legMs, type WhipOutcome, type WorkersState } from './workers.ts';

/** Workers drawn at most; the others are counted in the « +N » label. */
const MAX_DRAWN = 24;

/** Lanes per side of the hole: workers share them, slightly shifted. */
const LANES = 6;

/** Height of a worker, as a share of the canvas size. */
const FIGURE = 0.075;

/** Where the walk starts (the edge), as a share of the canvas size from its centre. */
const EDGE = 0.46;
/**
 * Where the walk ends: just outside the shadow of the hole, whose radius is this share of the
 * canvas size when full and shrinks with the mass (as drawn by `blackhole.ts`), down to the minimum.
 */
const SHADOW_FULL = 0.155;
const SHADOW_MIN = 0.04;
const RIM_MARGIN = 0.035;

/** Shortest time between two « +N g » labels: the loads dumped meanwhile wait and are grouped. */
const GAIN_INTERVAL_MS = 400;

/** How long a « +N g » label stays, in ms. */
const GAIN_LIFE_MS = 1_200;

/** How high a « +N g » label rises over its life, as a share of the canvas size. */
const GAIN_RISE = 0.14;

/** How long the crack of the whip shows, in ms. */
const CRACK_MS = 450;

/** How long a worker who quits takes to walk off the scene, in ms. */
const LEAVE_MS = 1_800;

/** How long the « s'est barré » label over a leaving worker stays, in ms. */
const LEAVE_LABEL_MS = 2_400;

/** What the view needs from the game, read on every frame. */
export interface WorkersViewSource {
  crew: WorkersState;
  /** Share of the starting mass still in the hole: the rim gets closer as the hole shrinks. */
  fraction: number;
  /** Grams each worker dumps at the end of a round trip. */
  gramsPerTrip: number;
}

/** A « +N g » label, its position in shares of the canvas size from the centre. */
interface GainLabel {
  text: string;
  x: number;
  y: number;
  bornMs: number;
}

/** A lash of the whip on the worker drawn at `x`, `y` (shares of the canvas size from the centre). */
interface Lash {
  x: number;
  y: number;
  side: -1 | 1;
  bornMs: number;
  quit: boolean;
}

/** What the game can ask of the view. */
export interface WorkersView {
  /**
   * Index of the worker on a cigarette break drawn under a point of the page (`clientX`,
   * `clientY`), the closest one; -1 when there is none.
   */
  workerAt(clientX: number, clientY: number): number;
  /** Shows a lash of the whip on the worker at `index`, and their walk off the scene if they quit. */
  whipped(index: number, outcome: WhipOutcome): void;
}

interface Pose {
  x: number;
  y: number;
  /** 1 facing right, -1 facing left. */
  facing: 1 | -1;
  /** Walking, carrying a load back, or sitting with a cigarette. */
  kind: 'aller' | 'retour' | 'clope';
  /** Seconds, for the swing of the legs and the smoke; shifted per worker so they do not march in step. */
  timeS: number;
}

/**
 * Starts drawing the workers on `canvas`, reading the game through `read` on every frame. Call it
 * once; the loop runs as long as the page is open.
 */
export function startWorkersView(canvas: HTMLCanvasElement, read: () => WorkersViewSource): WorkersView {
  let crew: WorkersState | null = null;
  const lashes: Lash[] = [];
  let changedAt = 0;
  const labels: GainLabel[] = [];
  /** Loads dumped since the last label, waiting to be shown together. */
  let pending = { grams: 0, x: 0, y: 0 };
  let lastLabelMs = -Infinity;

  const frame = (now: number): void => {
    const source = read();
    // A new state from the game: the time since then is added to each worker's progress.
    if (source.crew !== crew) {
      if (crew !== null) {
        for (const i of dumped(crew, source.crew)) {
          pending = { grams: pending.grams + source.gramsPerTrip, ...dumpSpot(i) };
        }
      }
      crew = source.crew;
      changedAt = now;
    }
    if (pending.grams > 0 && now - lastLabelMs >= GAIN_INTERVAL_MS) {
      labels.push({ text: `+${formatGrams(pending.grams)}`, x: pending.x, y: pending.y, bornMs: now });
      pending = { grams: 0, x: 0, y: 0 };
      lastLabelMs = now;
    }
    while (labels.length > 0 && now - (labels[0]?.bornMs ?? now) > GAIN_LIFE_MS) labels.shift();
    while (lashes.length > 0 && now - (lashes[0]?.bornMs ?? now) > LEAVE_LABEL_MS) lashes.shift();
    draw(canvas, source, now - changedAt, now / 1000);
    drawGains(canvas, labels, now);
    drawLashes(canvas, lashes, now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  return {
    workerAt(clientX, clientY) {
      const box = canvas.getBoundingClientRect();
      const size = Math.min(box.width, box.height);
      if (size <= 0) return -1;
      const figure = size * FIGURE;
      // A generous target, so that a finger can hit a small figure.
      const reachX = Math.max(figure * 0.7, 18);
      const reachY = Math.max(figure * 0.4, 10);
      let best = -1;
      let bestDistance = Infinity;
      read().crew.workers.slice(0, MAX_DRAWN).forEach((worker, i) => {
        if (worker.phase !== 'clope') return;
        const spot = breakSpot(i);
        const x = box.left + box.width / 2 + spot.x * size;
        const feet = box.top + box.height / 2 + spot.y * size;
        const middle = feet - figure * 0.5;
        const dx = Math.abs(clientX - x);
        const dy = Math.abs(clientY - middle);
        if (dx > reachX || dy > figure * 0.5 + reachY) return;
        const distance = Math.hypot(dx, dy);
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      });
      return best;
    },
    whipped(index, outcome) {
      if (outcome === 'not-on-break') return;
      const spot = index < MAX_DRAWN ? breakSpot(index) : { x: 0, y: 0.32, side: 1 as const };
      lashes.push({ ...spot, bornMs: performance.now(), quit: outcome === 'quit' });
    },
  };
}

/** Where a worker on a cigarette break sits, in shares of the canvas size from the centre. */
function breakSpot(i: number): { x: number; y: number; side: -1 | 1 } {
  const { side, y } = slot(i);
  return { x: side * (EDGE - 0.03), y, side };
}

/** Indexes of the workers who dumped their load between two states of the crew. */
function dumped(before: WorkersState, after: WorkersState): number[] {
  const indexes: number[] = [];
  // A worker quit (D15): the others moved up one place, and nobody dumped anything.
  if (after.workers.length < before.workers.length) return indexes;
  const count = Math.min(before.workers.length, after.workers.length);
  for (let i = 0; i < count; i++) {
    const was = before.workers[i];
    const now = after.workers[i];
    if (was?.phase === 'retour' && now && (now.phase !== 'retour' || now.elapsedMs < was.elapsedMs)) {
      indexes.push(i);
    }
  }
  return indexes;
}

/** Side (-1 left, 1 right) and feet height, in shares of the canvas size from the centre, of a worker. */
function slot(i: number): { side: -1 | 1; y: number } {
  const lane = Math.floor(i / 2) % LANES;
  const shift = Math.floor(i / (2 * LANES));
  return { side: i % 2 === 0 ? -1 : 1, y: 0.04 + 0.055 * (lane - (LANES - 1) / 2) + 0.02 * shift };
}

/**
 * Where the « +N g » of a load shows: over the head of the worker, at the edge where they dump it.
 * Workers not drawn (counted in « +N ») dump theirs over that label, at the bottom.
 */
function dumpSpot(i: number): { x: number; y: number } {
  if (i >= MAX_DRAWN) return { x: 0, y: 0.32 };
  const { side, y } = slot(i);
  return { x: side * (EDGE - 0.02), y: y - FIGURE * 1.3 };
}

/** The « +N g » labels, rising and fading (fading in place when the player prefers less motion). */
function drawGains(canvas: HTMLCanvasElement, labels: GainLabel[], now: number): void {
  if (labels.length === 0) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const ratio = window.devicePixelRatio || 1;
  const size = Math.min(canvas.width, canvas.height);
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  context.font = `700 ${Math.round(size * 0.042)}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'bottom';
  context.lineWidth = 3 * ratio;
  context.lineJoin = 'round';
  for (const label of labels) {
    const t = Math.min(1, (now - label.bornMs) / GAIN_LIFE_MS);
    const x = canvas.width / 2 + label.x * size;
    const y = canvas.height / 2 + (label.y - (still ? 0 : GAIN_RISE * t)) * size;
    context.globalAlpha = t < 0.5 ? 1 : 2 * (1 - t);
    context.strokeStyle = 'rgba(10,8,18,0.85)';
    context.strokeText(label.text, x, y);
    context.fillStyle = '#ffc27a';
    context.fillText(label.text, x, y);
  }
  context.globalAlpha = 1;
}

function draw(canvas: HTMLCanvasElement, source: WorkersViewSource, sinceMs: number, timeS: number): void {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, width, height);

  const { crew, fraction } = source;
  if (crew.workers.length === 0) return;
  const size = Math.min(width, height);
  const cx = width / 2;
  const cy = height / 2;
  const leg = legMs(crew.speedLevel);
  const rim = size * (SHADOW_FULL * Math.max(SHADOW_MIN, Math.min(1, fraction)) + RIM_MARGIN);
  const edge = size * EDGE;

  const drawn = crew.workers.slice(0, MAX_DRAWN);
  drawn.forEach((worker, i) => {
    const { side, y: feet } = slot(i);
    const y = cy + size * feet;
    const length = worker.phase === 'clope' ? BREAK_MS : leg;
    const progress = Math.min(1, (worker.elapsedMs + sinceMs) / length);
    const far = cx + side * edge;
    const near = cx + side * rim;
    const pose: Pose = {
      y,
      kind: worker.phase,
      timeS: timeS + i * 0.37,
      ...(worker.phase === 'aller'
        ? { x: far + (near - far) * progress, facing: side === -1 ? 1 : -1 }
        : worker.phase === 'retour'
          ? { x: near + (far - near) * progress, facing: side === -1 ? -1 : 1 }
          : { x: cx + size * breakSpot(i).x, facing: side === -1 ? 1 : -1 }),
    };
    drawWorker(context, pose, size * FIGURE, ratio);
  });

  const others = crew.workers.length - drawn.length;
  if (others > 0) {
    const label = `+${others.toLocaleString('fr-FR')}`;
    context.font = `600 ${Math.round(size * 0.045)}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    context.lineWidth = 3 * ratio;
    context.strokeStyle = 'rgba(10,8,18,0.85)';
    context.strokeText(label, cx, height - size * 0.03);
    context.fillStyle = '#ffe9c7';
    context.fillText(label, cx, height - size * 0.03);
  }
}

/**
 * The lashes of the whip: a crack over the worker with a « CLAC ! », and, for a worker who quits,
 * the worker walking off the scene, away from the hole, under « Un ouvrier s'est barré ! » (fading
 * in place when the player prefers less motion).
 */
function drawLashes(canvas: HTMLCanvasElement, lashes: Lash[], now: number): void {
  if (lashes.length === 0) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const ratio = window.devicePixelRatio || 1;
  const size = Math.min(canvas.width, canvas.height);
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const figure = size * FIGURE;
  context.textAlign = 'center';
  context.textBaseline = 'bottom';
  context.lineJoin = 'round';
  context.lineCap = 'round';
  for (const lash of lashes) {
    const age = now - lash.bornMs;
    const x = cx + lash.x * size;
    const y = cy + lash.y * size;
    if (lash.quit && age < LEAVE_MS) {
      const t = age / LEAVE_MS;
      // Out past the edge of the canvas, facing away from the hole.
      const walked = still ? 0 : t * (size * 0.12 + Math.max(0, canvas.width / 2 - Math.abs(x - cx)));
      context.globalAlpha = still ? 1 - t : t < 0.7 ? 1 : (1 - t) / 0.3;
      drawWorker(
        context,
        { x: x + lash.side * walked, y, facing: lash.side, kind: 'aller', timeS: now / 1000 },
        figure,
        ratio,
      );
      context.globalAlpha = 1;
    }
    if (lash.quit && age < LEAVE_LABEL_MS) {
      const t = age / LEAVE_LABEL_MS;
      const text = 'Un ouvrier s’est barré !';
      context.font = `700 ${Math.round(size * 0.04)}px system-ui, sans-serif`;
      const half = context.measureText(text).width / 2 + 4 * ratio;
      const labelX = Math.min(canvas.width - half, Math.max(half, x));
      context.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      context.lineWidth = 3 * ratio;
      context.strokeStyle = 'rgba(10,8,18,0.85)';
      context.strokeText(text, labelX, y - figure * 2.4);
      context.fillStyle = '#ff8a7a';
      context.fillText(text, labelX, y - figure * 2.4);
      context.globalAlpha = 1;
    }
    if (age < CRACK_MS) {
      const t = age / CRACK_MS;
      context.globalAlpha = t < 0.5 ? 1 : 2 * (1 - t);
      // The lash: a curve coming down from above, on the hole's side, onto the worker's back.
      const top = y - figure * 1.6;
      const lash1 = new Path2D();
      lash1.moveTo(x - lash.side * figure * 1.3, top);
      lash1.quadraticCurveTo(x - lash.side * figure * 0.2, top - figure * 0.5, x + lash.side * figure * 0.3, y - figure * 0.55);
      context.strokeStyle = 'rgba(10,8,18,0.85)';
      context.lineWidth = Math.max(3 * ratio, figure * 0.1);
      context.stroke(lash1);
      context.strokeStyle = '#d9a066';
      context.lineWidth = Math.max(1.5 * ratio, figure * 0.05);
      context.stroke(lash1);
      // Sparks of the crack, where it lands.
      const hitX = x + lash.side * figure * 0.3;
      const hitY = y - figure * 0.55;
      context.strokeStyle = '#fff3c4';
      context.lineWidth = Math.max(1.5 * ratio, figure * 0.04);
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + 0.3;
        const from = figure * (0.15 + 0.2 * t);
        const to = figure * (0.35 + 0.35 * t);
        context.beginPath();
        context.moveTo(hitX + Math.cos(angle) * from, hitY + Math.sin(angle) * from);
        context.lineTo(hitX + Math.cos(angle) * to, hitY + Math.sin(angle) * to);
        context.stroke();
      }
      context.font = `900 ${Math.round(size * 0.045)}px system-ui, sans-serif`;
      context.lineWidth = 3 * ratio;
      context.strokeStyle = 'rgba(10,8,18,0.85)';
      const half = context.measureText('CLAC !').width / 2 + 4 * ratio;
      const textX = Math.min(canvas.width - half, Math.max(half, hitX));
      context.strokeText('CLAC !', textX, top);
      context.fillStyle = '#fff3c4';
      context.fillText('CLAC !', textX, top);
      context.globalAlpha = 1;
    }
  }
}

/** A stick figure, its feet at (x, y): a dark outline under a light line, to read on any background. */
function drawWorker(context: CanvasRenderingContext2D, pose: Pose, height: number, ratio: number): void {
  const { x, y, facing, kind, timeS } = pose;
  const head = height * 0.14;
  const sitting = kind === 'clope';
  const hip = sitting ? y - height * 0.28 : y - height * 0.45;
  const neck = hip - height * 0.33;
  const swing = sitting ? 0 : Math.sin(timeS * 9) * height * 0.16;
  const forward = facing * height * 0.22;

  const path = new Path2D();
  // Body and legs.
  path.moveTo(x, neck);
  path.lineTo(x, hip);
  if (sitting) {
    path.lineTo(x + forward, hip);
    path.lineTo(x + forward, y);
    path.moveTo(x, hip);
    path.lineTo(x + forward * 1.1, hip + height * 0.02);
    path.lineTo(x + forward * 1.1, y);
  } else {
    path.lineTo(x + swing, y);
    path.moveTo(x, hip);
    path.lineTo(x - swing, y);
  }
  // Arms: held forward with the load or the tool, raised to the mouth for the cigarette.
  const shoulder = neck + height * 0.06;
  path.moveTo(x, shoulder);
  if (sitting) {
    path.lineTo(x + forward * 0.6, shoulder + height * 0.1);
    path.lineTo(x + forward * 0.45, neck - head * 0.6);
  } else {
    path.lineTo(x + forward * 0.9, shoulder + height * 0.12 - swing * 0.2);
  }
  path.moveTo(x, shoulder);
  path.lineTo(x - forward * 0.5 + swing * 0.3, shoulder + height * 0.2);

  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = 'rgba(10,8,18,0.85)';
  context.lineWidth = Math.max(2.5 * ratio, height * 0.11);
  context.stroke(path);
  context.beginPath();
  context.arc(x, neck - head, head + context.lineWidth * 0.35, 0, Math.PI * 2);
  context.fillStyle = 'rgba(10,8,18,0.85)';
  context.fill();

  context.strokeStyle = '#f2e6d4';
  context.lineWidth = Math.max(1.2 * ratio, height * 0.055);
  context.stroke(path);
  context.beginPath();
  context.arc(x, neck - head, head, 0, Math.PI * 2);
  context.fillStyle = '#f2e6d4';
  context.fill();

  const hand = { x: x + forward * 0.9, y: shoulder + height * 0.12 };
  if (kind === 'retour') {
    // The load of matter, glowing like the disc it was scooped from.
    context.beginPath();
    context.arc(hand.x + facing * head * 0.6, hand.y, head * 0.9, 0, Math.PI * 2);
    context.fillStyle = '#ff9a3c';
    context.fill();
  } else if (kind === 'aller') {
    // The empty tool, swinging a little.
    context.beginPath();
    context.moveTo(hand.x, hand.y);
    context.lineTo(hand.x + facing * head * 1.4, hand.y - head * 0.4);
    context.stroke();
  } else {
    smoke(context, x + forward * 0.45 + facing * head * 0.9, neck - head * 0.6, head, timeS);
  }
}

/** The cigarette and its thin trail of smoke, puffs rising and fading in a loop. */
function smoke(context: CanvasRenderingContext2D, x: number, y: number, unit: number, timeS: number): void {
  context.beginPath();
  context.arc(x, y, Math.max(1, unit * 0.25), 0, Math.PI * 2);
  context.fillStyle = '#ff5a2a';
  context.fill();
  for (let i = 0; i < 4; i++) {
    const t = (timeS * 0.6 + i / 4) % 1;
    context.beginPath();
    context.arc(
      x + Math.sin(t * 6 + i) * unit * 0.6,
      y - t * unit * 5,
      unit * (0.25 + t * 0.6),
      0,
      Math.PI * 2,
    );
    context.fillStyle = `rgba(210,210,220,${(0.55 * (1 - t)).toFixed(3)})`;
    context.fill();
  }
}
