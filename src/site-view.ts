/**
 * Draws the building site (D9 in SPEC.md) on a canvas in the right-hand column, with simple shapes
 * like the workers around the hole: one refinery per refinery built, whose gear turns and chimney
 * smokes while they are switched on and which stand still when off; the starting shack and every
 * building built, their windows lit for the beds taken; and the pile of refined matter, which grows
 * with the stock and shrinks when it is spent.
 *
 * Everything is redrawn on each animation frame from what `read` returns: no state is kept here.
 * @module
 */

import { BUILDINGS, STARTING_HOUSING } from './buildings.ts';

/** What the view needs from the game, read on every frame. */
export interface SiteViewSource {
  refineries: number;
  refineriesOn: boolean;
  /** Buildings built, by id of the catalog. */
  buildings: Record<string, number>;
  /** Workers hired: they fill the beds, the shack first, then the buildings in the catalog's order. */
  workers: number;
  /** Refined matter in stock, in grams. */
  refined: number;
}

/** Refined matter at which the pile reaches its full size: the price of the biggest building. */
const FULL_PILE_G = 1_000_000;

/** Share of the width given to the refineries and the housing; the pile takes the rest. */
const LEFT = 0.72;

/** What a house looks like: the shack, or one of the catalog's buildings. */
type Kind = 'shack' | (typeof BUILDINGS)[number]['id'];

interface House {
  kind: Kind;
  beds: number;
  taken: number;
}

/** Shape of each kind of house, as shares of its cell: width, height, windows (columns × rows). */
const SHAPES: Record<string, { w: number; h: number; cols: number; rows: number; color: string }> = {
  shack: { w: 0.62, h: 0.42, cols: 1, rows: 1, color: '#8a5a3a' },
  'site-hut': { w: 0.85, h: 0.4, cols: 3, rows: 1, color: '#c9b458' },
  'dark-tower': { w: 0.48, h: 0.95, cols: 2, rows: 5, color: '#2b2240' },
  'spaghetti-hotel': { w: 0.4, h: 0.95, cols: 1, rows: 6, color: '#a0466b' },
  'dyson-dorm': { w: 0.9, h: 0.9, cols: 0, rows: 0, color: '#3c5a8a' },
};

const OUTLINE = 'rgba(10,8,18,0.85)';
const LIGHT = '#ffd36b';
const DARK_WINDOW = '#1a1626';

/**
 * Starts drawing the site on `canvas`, reading the game through `read` on every frame. Call it
 * once; the loop runs as long as the page is open (the browser pauses it in a background tab).
 */
export function startSiteView(canvas: HTMLCanvasElement, read: () => SiteViewSource): void {
  const frame = (now: number): void => {
    draw(canvas, read(), now / 1000);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** The houses in the order they are filled: the shack, then each building of the catalog. */
function houses(source: SiteViewSource): House[] {
  const list: House[] = [{ kind: 'shack', beds: STARTING_HOUSING, taken: 0 }];
  for (const building of BUILDINGS) {
    for (let i = 0; i < (source.buildings[building.id] ?? 0); i++) {
      list.push({ kind: building.id, beds: building.housing, taken: 0 });
    }
  }
  let left = source.workers;
  for (const house of list) {
    house.taken = Math.min(house.beds, Math.max(0, left));
    left -= house.taken;
  }
  return list;
}

/**
 * Lays `count` square cells out in a `width` × `height` box: the number of rows that gives the
 * biggest cells. Returns the cell size and the number of columns.
 */
function grid(count: number, width: number, height: number): { cell: number; cols: number } {
  let best = { cell: 0, cols: 1 };
  for (let rows = 1; rows <= Math.max(1, count); rows++) {
    const cols = Math.ceil(count / rows);
    const cell = Math.min(width / cols, height / rows);
    if (cell > best.cell) best = { cell, cols };
  }
  return best;
}

function draw(canvas: HTMLCanvasElement, source: SiteViewSource, timeS: number): void {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (width === 0 || height === 0) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, width, height);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  const style = getComputedStyle(canvas);
  const muted = style.getPropertyValue('--muted').trim() || '#6b6585';
  const pad = 4 * ratio;
  const leftWidth = width * LEFT;
  const middle = height * 0.45;

  // Two strips of ground: the refineries on top, the housing below; the pile on the right.
  context.strokeStyle = muted;
  context.lineWidth = ratio;
  for (const y of [middle - pad, height - pad]) {
    context.beginPath();
    context.moveTo(pad, y);
    context.lineTo(width - pad, y);
    context.stroke();
  }

  drawRefineries(context, source, pad, pad, leftWidth - 2 * pad, middle - 2 * pad, timeS, ratio, muted);
  drawHousing(context, houses(source), pad, middle + pad, leftWidth - 2 * pad, height - middle - 2 * pad, timeS, ratio);
  drawPile(context, source.refined, leftWidth, height - pad, width - leftWidth - pad, height * 0.8, timeS);
}

function drawRefineries(
  context: CanvasRenderingContext2D,
  source: SiteViewSource,
  x: number,
  y: number,
  width: number,
  height: number,
  timeS: number,
  ratio: number,
  muted: string,
): void {
  if (source.refineries === 0) {
    // The empty plot, waiting for its first refinery.
    context.setLineDash([4 * ratio, 4 * ratio]);
    context.strokeStyle = muted;
    context.strokeRect(x + width * 0.05, y + height * 0.35, height * 0.6, height * 0.6);
    context.setLineDash([]);
    return;
  }
  const { cell, cols } = grid(source.refineries, width, height);
  const rows = Math.ceil(source.refineries / cols);
  for (let i = 0; i < source.refineries; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    // Bottom row on the ground, the others stacked above, like scaffolding.
    const bottom = y + height - (rows - 1 - row) * cell;
    drawRefinery(context, x + col * cell + cell / 2, bottom, cell, source.refineriesOn, timeS + i * 0.61, ratio);
  }
}

/** A refinery, its base centred on (x, y): a block, a gear that turns and a chimney that smokes when on. */
function drawRefinery(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  on: boolean,
  timeS: number,
  ratio: number,
): void {
  const line = Math.max(ratio, size * 0.03);
  const bodyW = size * 0.62;
  const bodyH = size * 0.42;
  const left = x - bodyW / 2;
  const top = y - bodyH;
  // Running, the block hums: a tiny shake.
  const shake = on ? Math.sin(timeS * 40) * size * 0.006 : 0;

  // Chimney first, behind the block.
  const chimneyX = left + bodyW * 0.72;
  const chimneyTop = y - size * 0.78;
  context.fillStyle = '#5b5570';
  context.strokeStyle = OUTLINE;
  context.lineWidth = line;
  context.fillRect(chimneyX, chimneyTop, size * 0.12, y - chimneyTop);
  context.strokeRect(chimneyX, chimneyTop, size * 0.12, y - chimneyTop);

  context.fillStyle = '#4a4560';
  context.fillRect(left + shake, top, bodyW, bodyH);
  context.strokeRect(left + shake, top, bodyW, bodyH);

  // The gear: spokes turning while on, still when off.
  const gx = left + bodyW * 0.32 + shake;
  const gy = top + bodyH * 0.5;
  const radius = bodyH * 0.32;
  const angle = on ? timeS * 3 : 0;
  context.strokeStyle = '#c8c2dc';
  context.lineWidth = Math.max(ratio, size * 0.025);
  context.beginPath();
  context.arc(gx, gy, radius, 0, Math.PI * 2);
  for (let k = 0; k < 3; k++) {
    const a = angle + (k * Math.PI) / 3;
    context.moveTo(gx - Math.cos(a) * radius, gy - Math.sin(a) * radius);
    context.lineTo(gx + Math.cos(a) * radius, gy + Math.sin(a) * radius);
  }
  context.stroke();

  // The status light: green and blinking on, red off.
  context.beginPath();
  context.arc(left + bodyW * 0.62 + shake, top + bodyH * 0.25, Math.max(ratio, size * 0.035), 0, Math.PI * 2);
  context.fillStyle = on ? (Math.sin(timeS * 4) > -0.3 ? '#5dff8a' : '#2c7a45') : '#d8433a';
  context.fill();

  if (on) smoke(context, chimneyX + size * 0.06, chimneyTop, size * 0.09, timeS, 'rgba(200,200,215,');
}

function drawHousing(
  context: CanvasRenderingContext2D,
  list: House[],
  x: number,
  y: number,
  width: number,
  height: number,
  timeS: number,
  ratio: number,
): void {
  const { cell, cols } = grid(list.length, width, height);
  const rows = Math.ceil(list.length / cols);
  list.forEach((house, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const bottom = y + height - (rows - 1 - row) * cell;
    drawHouse(context, house, x + col * cell + cell / 2, bottom, cell, timeS + i * 1.3, ratio);
  });
}

/**
 * A house, its base centred on (x, y): its shape, windows lit in proportion to the beds taken (they
 * flicker now and then), and a bar of beds under it, taken and free.
 */
function drawHouse(
  context: CanvasRenderingContext2D,
  house: House,
  x: number,
  y: number,
  size: number,
  timeS: number,
  ratio: number,
): void {
  const shape = SHAPES[house.kind] ?? SHAPES.shack!;
  const barH = Math.max(2 * ratio, size * 0.06);
  const ground = y - barH - size * 0.04;
  const w = size * shape.w * 0.9;
  const h = (size * shape.h - barH) * 0.9;
  const left = x - w / 2;
  const top = ground - h;
  const share = house.beds === 0 ? 0 : house.taken / house.beds;
  context.lineWidth = Math.max(ratio, size * 0.03);
  context.strokeStyle = OUTLINE;
  context.fillStyle = shape.color;

  const windows: { x: number; y: number; w: number; h: number }[] = [];
  if (house.kind === 'dyson-dorm') {
    // A sphere on its stand, a ring of round windows.
    const r = Math.min(w, h) / 2;
    const cy = ground - r;
    context.beginPath();
    context.arc(x, cy, r, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    const count = 8;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2;
      const s = r * 0.2;
      windows.push({ x: x + Math.cos(a) * r * 0.62 - s / 2, y: cy + Math.sin(a) * r * 0.62 - s / 2, w: s, h: s });
    }
  } else if (house.kind === 'spaghetti-hotel') {
    // Stretched by the hole's tides: a tower that bends.
    const bend = w * 0.25;
    context.beginPath();
    context.moveTo(left, ground);
    context.bezierCurveTo(left - bend, ground - h * 0.4, left + bend, ground - h * 0.7, left + bend * 0.5, top);
    context.lineTo(left + w + bend * 0.5, top);
    context.bezierCurveTo(left + w + bend, ground - h * 0.7, left + w - bend, ground - h * 0.4, left + w, ground);
    context.closePath();
    context.fill();
    context.stroke();
  } else {
    context.fillRect(left, top, w, h);
    context.strokeRect(left, top, w, h);
    if (house.kind === 'shack') {
      // Its roof and chimney, which smokes when someone sleeps inside.
      context.beginPath();
      context.moveTo(left - w * 0.1, top);
      context.lineTo(x, top - h * 0.6);
      context.lineTo(left + w * 1.1, top);
      context.closePath();
      context.fillStyle = '#5a3624';
      context.fill();
      context.stroke();
      if (house.taken > 0) smoke(context, left + w * 0.8, top - h * 0.35, size * 0.04, timeS, 'rgba(190,190,200,');
    } else if (house.kind === 'site-hut') {
      // The yellow-and-black stripe of a site prefab.
      context.fillStyle = OUTLINE;
      context.fillRect(left, top + h * 0.82, w, h * 0.08);
    }
  }

  if (shape.cols > 0) {
    const ww = (w * 0.7) / shape.cols;
    const wh = (h * 0.75) / shape.rows;
    for (let row = 0; row < shape.rows; row++) {
      for (let col = 0; col < shape.cols; col++) {
        const wx = left + w * 0.15 + col * ww + ww * 0.15;
        const wy = top + h * 0.12 + row * wh + wh * 0.15;
        // The hotel bends: its windows follow the curve.
        const lean = house.kind === 'spaghetti-hotel' ? Math.sin((1 - row / shape.rows) * Math.PI) * w * 0.12 : 0;
        windows.push({ x: wx + lean, y: wy, w: ww * 0.7, h: wh * 0.65 });
      }
    }
  }
  // Windows lit from the ground up, as many as the beds taken; each lit one flickers off now and then.
  const lit = Math.round(share * windows.length);
  const fromBottom = [...windows].sort((a, b) => b.y - a.y);
  fromBottom.forEach((window, k) => {
    const on = k < lit && Math.sin(timeS * 0.7 + k * 2.3) > -0.95;
    context.fillStyle = on ? LIGHT : DARK_WINDOW;
    context.fillRect(window.x, window.y, window.w, window.h);
  });

  // The bar of beds: taken in light, free in dark.
  const barW = size * 0.8;
  context.fillStyle = DARK_WINDOW;
  context.fillRect(x - barW / 2, y - barH, barW, barH);
  context.fillStyle = LIGHT;
  context.fillRect(x - barW / 2, y - barH, barW * share, barH);
}

/** The pile of refined matter, its base centred in the `width` box, growing with the stock. */
function drawPile(
  context: CanvasRenderingContext2D,
  refined: number,
  x: number,
  ground: number,
  width: number,
  maxHeight: number,
  timeS: number,
): void {
  if (refined <= 0) return;
  // On a log scale: a few grams already show, a million fill the corner.
  const share = Math.min(1, Math.max(0.06, Math.log10(1 + refined) / Math.log10(1 + FULL_PILE_G)));
  const base = width * 0.95 * Math.max(0.3, share);
  const h = maxHeight * 0.7 * share;
  const cx = x + width / 2;
  const left = cx - base / 2;
  // A mound: the top half of an ellipse.
  context.beginPath();
  context.ellipse(cx, ground, base / 2, h, 0, Math.PI, 2 * Math.PI);
  context.closePath();
  const gradient = context.createLinearGradient(0, ground - h, 0, ground);
  gradient.addColorStop(0, '#d9c8ff');
  gradient.addColorStop(1, '#6b4fd0');
  context.fillStyle = gradient;
  context.fill();
  context.strokeStyle = OUTLINE;
  context.lineWidth = Math.max(1, width * 0.015);
  context.stroke();

  // A few sparkles crawling over the pile.
  for (let k = 0; k < 5; k++) {
    const t = (timeS * 0.25 + k / 5) % 1;
    const sx = left + base * (0.2 + 0.6 * ((k * 0.37) % 1));
    const sy = ground - h * (0.15 + 0.6 * ((k * 0.53) % 1)) * (1 - Math.abs(sx - cx) / base);
    context.globalAlpha = Math.sin(t * Math.PI);
    context.fillStyle = '#ffffff';
    context.fillRect(sx - 1, sy - 1, Math.max(2, width * 0.02), Math.max(2, width * 0.02));
  }
  context.globalAlpha = 1;
}

/** Puffs of smoke rising from (x, y) and fading in a loop; `rgba` is the colour without its alpha. */
function smoke(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  unit: number,
  timeS: number,
  rgba: string,
): void {
  for (let i = 0; i < 4; i++) {
    const t = (timeS * 0.5 + i / 4) % 1;
    context.beginPath();
    context.arc(x + Math.sin(t * 5 + i) * unit * 0.8, y - t * unit * 6, unit * (0.5 + t), 0, Math.PI * 2);
    context.fillStyle = `${rgba}${(0.6 * (1 - t)).toFixed(3)})`;
    context.fill();
  }
}
