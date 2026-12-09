/**
 * Draws the workers (D3 in SPEC.md) on a canvas laid over the black hole: each one walks from the
 * edge to the hole and back with the load, following their phase in the game state, and sits at the
 * edge with a thin trail of smoke during the cigarette break. With a big crew, a sample is drawn and
 * the rest shows as « +N ».
 *
 * The game ticks every 100 ms; between two ticks the view carries each worker on at the same pace,
 * so the walk stays smooth.
 * @module
 */

import { BREAK_MS, legMs, type WorkersState } from './workers.ts';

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

/** What the view needs from the game, read on every frame. */
export interface WorkersViewSource {
  crew: WorkersState;
  /** Share of the starting mass still in the hole: the rim gets closer as the hole shrinks. */
  fraction: number;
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
export function startWorkersView(canvas: HTMLCanvasElement, read: () => WorkersViewSource): void {
  let crew: WorkersState | null = null;
  let changedAt = 0;

  const frame = (now: number): void => {
    const source = read();
    // A new state from the game: the time since then is added to each worker's progress.
    if (source.crew !== crew) {
      crew = source.crew;
      changedAt = now;
    }
    draw(canvas, source, now - changedAt, now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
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
    const side = i % 2 === 0 ? -1 : 1;
    const lane = Math.floor(i / 2) % LANES;
    const shift = Math.floor(i / (2 * LANES));
    const y = cy + size * (0.04 + 0.055 * (lane - (LANES - 1) / 2) + 0.02 * shift);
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
          : { x: far - side * size * 0.03, facing: side === -1 ? 1 : -1 }),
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
