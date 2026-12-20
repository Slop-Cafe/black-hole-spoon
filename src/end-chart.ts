/**
 * The curves of the run in the end credits (D12): the size of the black hole and the matter removed
 * per second over time, with the workers hired and the refineries built marked on the time axis.
 *
 * {@link endChart} computes the chart (scales, points, ticks) without the DOM, so it is tested;
 * {@link renderEndChart} draws it in SVG. Both curves use a log scale: the values go from a few
 * grams to 10^15 g, and a linear scale would flatten everything but the first minutes.
 * @module
 */

import { formatGrams } from './format.ts';
import type { GameHistory, HistoryPurchase } from './game.ts';

/** A point in SVG coordinates (pixels, y going down). */
export interface ChartPoint {
  x: number;
  y: number;
}

/** A tick of an axis: its position in pixels and its label. */
export interface ChartTick {
  at: number;
  label: string;
}

/** One of the two curves, in its own band of the chart. */
export interface ChartPanel {
  title: string;
  /** Top of the plot area of the panel, in pixels. */
  top: number;
  bottom: number;
  /** Points of the curve, left to right. */
  points: ChartPoint[];
  /** Ticks of the log scale, one every few powers of 10. */
  ticks: ChartTick[];
}

/** A purchase marked on the chart. */
export interface ChartMark {
  x: number;
  item: HistoryPurchase['item'];
}

/** The whole chart, ready to draw. */
export interface EndChart {
  width: number;
  height: number;
  /** Left and right edges of the plot areas, in pixels. */
  left: number;
  right: number;
  mass: ChartPanel;
  rate: ChartPanel;
  /** Time ticks, under the marks. */
  timeTicks: ChartTick[];
  /** Rows of the marks, under the rate panel. */
  workerRow: number;
  refineryRow: number;
  marks: ChartMark[];
  workers: number;
  refineries: number;
}

/** Room for the labels of the log scales, on the left. */
const LEFT = 70;
const RIGHT = 12;
const PANEL_HEIGHT = 110;
/** Room above each panel for its title. */
const TITLE = 22;
const GAP = 14;
const MARK_ROW = 16;
const FOOTER = 22;
/** Below this width the chart is squeezed: the modal is never that narrow in practice. */
const MIN_WIDTH = 260;
const MAX_TICKS = 5;
/** Lowest power of 10 of the rate scale: 1 mg/s. */
const RATE_FLOOR = -3;
/** Steps of the time axis, in seconds: each one gives whole labels. */
const TIME_STEPS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1_800, 3_600, 7_200, 10_800, 21_600, 43_200, 86_400,
];

/** A linear scale from `[d0, d1]` to `[r0, r1]`. */
export function linearScale(d0: number, d1: number, r0: number, r1: number): (value: number) => number {
  const span = d1 - d0;
  return (value) => (span === 0 ? r0 : r0 + ((value - d0) / span) * (r1 - r0));
}

/**
 * A log scale from `[lo, hi]` (positive) to `[r0, r1]`. Values at or below `lo`, zero included,
 * land on `r0`: an emptied hole sits at the bottom of the curve.
 */
export function logScale(lo: number, hi: number, r0: number, r1: number): (value: number) => number {
  const scale = linearScale(Math.log10(lo), Math.log10(hi), r0, r1);
  return (value) => scale(Math.log10(Math.max(value, lo)));
}

/**
 * The powers of 10 around the positive values: `[10^floor(log min), 10^ceil(log max)]`, at least one
 * decade wide, its bottom no lower than `10^floor`. `null` when no value is positive.
 */
export function decadeDomain(values: readonly number[], floor = -Infinity): [number, number] | null {
  const positive = values.filter((value) => value > 0 && Number.isFinite(value));
  if (positive.length === 0) return null;
  const lo = Math.max(floor, Math.floor(Math.log10(Math.min(...positive))));
  const hi = Math.max(lo + 1, Math.ceil(Math.log10(Math.max(...positive))));
  return [10 ** lo, 10 ** hi];
}

/** The powers of 10 of `[lo, hi]` to label, one every few decades so there are at most {@link MAX_TICKS}. */
export function decadeTicks(lo: number, hi: number): number[] {
  const from = Math.round(Math.log10(lo));
  const to = Math.round(Math.log10(hi));
  const step = Math.max(1, Math.ceil((to - from) / (MAX_TICKS - 1)));
  const ticks: number[] = [];
  for (let exponent = from; exponent <= to; exponent += step) ticks.push(10 ** exponent);
  return ticks;
}

/** The times to label on `[0, durationS]`: a round step giving at most 6 ticks, 0 included. */
export function timeTicks(durationS: number): number[] {
  const step = TIME_STEPS.find((candidate) => durationS / candidate <= 5) ?? Math.ceil(durationS / 5);
  const ticks: number[] = [];
  for (let at = 0; at <= durationS + 1e-9; at += step) ticks.push(at);
  return ticks;
}

/** A duration on the time axis: `0`, `45 s`, `5 min`, `2 h`, `1 h 30`. */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s === 0) return '0';
  if (s < 60) return `${s} s`;
  if (s < 3_600) return `${Math.round(s / 60)} min`;
  const hours = Math.floor(s / 3_600);
  const minutes = Math.round((s % 3_600) / 60);
  return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, '0')}`;
}

const SUPERSCRIPT_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** A power of 10 in grams, short enough for an axis: `1 g`, `100 kg`, `1 t`, then `10¹² g`. */
export function formatPower(grams: number): string {
  const exponent = Math.round(Math.log10(grams));
  if (exponent < 9) return formatGrams(grams);
  const digits = [...String(exponent)].map((digit) => SUPERSCRIPT_DIGITS[Number(digit)]).join('');
  return `10${digits} g`;
}

/**
 * The chart of a run, `width` pixels wide, or `null` when the history cannot make a curve: an old
 * save without history, or a run with less than two points or no time elapsed.
 */
export function endChart(history: GameHistory, width: number): EndChart | null {
  const points = [...history.points].sort((a, b) => a.elapsedS - b.elapsedS);
  if (points.length < 2) return null;
  const durationS = Math.max(
    ...points.map((point) => point.elapsedS),
    ...history.purchases.map((purchase) => purchase.elapsedS),
  );
  if (!(durationS > 0)) return null;
  // The hole goes down to 0: its scale stops at 1 g, where the emptied hole lands.
  const massDomain = decadeDomain([1, ...points.map((point) => point.mass)], 0);
  // A slow start can remove less than a gram per second: the scale stops at 1 mg/s.
  const rateDomain = decadeDomain(
    points.map((point) => point.removedPerS),
    RATE_FLOOR,
  );
  if (massDomain === null || rateDomain === null) return null;

  const w = Math.max(MIN_WIDTH, Math.round(width));
  const left = LEFT;
  const right = w - RIGHT;
  const x = linearScale(0, durationS, left, right);

  const massTop = TITLE;
  const massBottom = massTop + PANEL_HEIGHT;
  const rateTop = massBottom + GAP + TITLE;
  const rateBottom = rateTop + PANEL_HEIGHT;
  const workerRow = rateBottom + MARK_ROW + 6;
  const refineryRow = workerRow + MARK_ROW;
  const height = refineryRow + FOOTER;

  const [massLo, massHi] = massDomain;
  const massY = logScale(massLo, massHi, massBottom, massTop);
  const [rateLo, rateHi] = rateDomain;
  const rateY = logScale(rateLo, rateHi, rateBottom, rateTop);

  const purchases = [...history.purchases].sort((a, b) => a.elapsedS - b.elapsedS);
  return {
    width: w,
    height,
    left,
    right,
    mass: {
      title: 'Taille du trou noir',
      top: massTop,
      bottom: massBottom,
      points: points.map((point) => ({ x: x(point.elapsedS), y: massY(point.mass) })),
      ticks: decadeTicks(massLo, massHi).map((value) => ({
        at: massY(value),
        label: formatPower(value),
      })),
    },
    rate: {
      title: 'Matière enlevée par seconde',
      top: rateTop,
      bottom: rateBottom,
      // The rate is 0 at the start of the run: the curve starts at the first spoonful counted.
      points: points
        .filter((point) => point.removedPerS > 0)
        .map((point) => ({ x: x(point.elapsedS), y: rateY(point.removedPerS) })),
      ticks: decadeTicks(rateLo, rateHi).map((value) => ({
        at: rateY(value),
        label: `${formatPower(value)}/s`,
      })),
    },
    timeTicks: timeTicks(durationS).map((at) => ({ at: x(at), label: formatDuration(at) })),
    workerRow,
    refineryRow,
    marks: purchases.map((purchase) => ({ x: x(purchase.elapsedS), item: purchase.item })),
    workers: purchases.filter((purchase) => purchase.item === 'worker').length,
    refineries: purchases.filter((purchase) => purchase.item === 'refinery').length,
  };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

const SVG = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number>,
  text?: string,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

function round(value: number): string {
  return value.toFixed(1);
}

function drawPanel(root: SVGSVGElement, chart: EndChart, panel: ChartPanel, kind: string): void {
  root.append(svg('text', { x: chart.left, y: panel.top - 8, class: 'end-chart-title' }, panel.title));
  for (const tick of panel.ticks) {
    root.append(
      svg('line', { x1: chart.left, x2: chart.right, y1: round(tick.at), y2: round(tick.at), class: 'end-chart-grid' }),
      svg('text', { x: chart.left - 6, y: round(tick.at), class: 'end-chart-label end-chart-y' }, tick.label),
    );
  }
  root.append(
    svg('rect', {
      x: chart.left,
      y: panel.top,
      width: chart.right - chart.left,
      height: panel.bottom - panel.top,
      class: 'end-chart-frame',
    }),
  );
  if (panel.points.length > 0) {
    const d = panel.points
      .map((point, i) => `${i === 0 ? 'M' : 'L'}${round(point.x)},${round(point.y)}`)
      .join('');
    root.append(svg('path', { d, class: `end-chart-curve end-chart-${kind}` }));
  }
  for (const point of panel.points) {
    root.append(svg('circle', { cx: round(point.x), cy: round(point.y), r: 2.5, class: `end-chart-dot end-chart-${kind}` }));
  }
}

/**
 * Draws the curves of the run in `container`, `width` pixels wide, with a legend. Without a usable
 * history (an old save), says so instead of drawing an empty chart.
 */
export function renderEndChart(container: HTMLElement, history: GameHistory, width: number): void {
  const chart = endChart(history, width);
  container.replaceChildren();
  container.classList.toggle('empty', chart === null);
  if (chart === null) {
    container.textContent = 'Pas de courbe pour cette partie : elle a commencé avant que le jeu garde son historique.';
    return;
  }

  const root = svg('svg', {
    viewBox: `0 0 ${chart.width} ${chart.height}`,
    width: chart.width,
    height: chart.height,
    role: 'img',
    'aria-label': `Courbes de la partie : taille du trou noir et matière enlevée par seconde, avec ${chart.workers} embauches et ${chart.refineries} raffineurs.`,
  });

  // Purchases first, under the curves: a faint line across both panels, a mark in their row.
  for (const mark of chart.marks) {
    const x = round(mark.x);
    const row = mark.item === 'worker' ? chart.workerRow : chart.refineryRow;
    root.append(
      svg('line', { x1: x, x2: x, y1: chart.mass.top, y2: row, class: `end-chart-guide end-chart-${mark.item}` }),
      mark.item === 'worker'
        ? svg('circle', { cx: x, cy: row, r: 3.5, class: 'end-chart-mark end-chart-worker' })
        : svg('rect', { x: round(mark.x - 3.5), y: row - 3.5, width: 7, height: 7, class: 'end-chart-mark end-chart-refinery' }),
    );
  }
  drawPanel(root, chart, chart.mass, 'mass');
  drawPanel(root, chart, chart.rate, 'rate');

  root.append(
    svg('text', { x: chart.left - 6, y: chart.workerRow, class: 'end-chart-label end-chart-y' }, 'Ouvriers'),
    svg('text', { x: chart.left - 6, y: chart.refineryRow, class: 'end-chart-label end-chart-y' }, 'Raffineurs'),
  );
  const axis = chart.refineryRow + 8;
  for (const tick of chart.timeTicks) {
    root.append(
      svg('text', { x: round(tick.at), y: axis + 10, class: 'end-chart-label end-chart-x' }, tick.label),
    );
  }

  const plural = (count: number): string => (count > 1 ? 's' : '');
  const symbol = (className: string, text: string): HTMLSpanElement => {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
  };
  const legend = document.createElement('p');
  legend.className = 'end-chart-legend';
  legend.append(
    symbol('worker', '●'),
    ` ${chart.workers} ouvrier${plural(chart.workers)} embauché${plural(chart.workers)} · `,
    symbol('refinery', '■'),
    ` ${chart.refineries} raffineur${plural(chart.refineries)} acheté${plural(chart.refineries)}`,
  );
  container.append(root, legend);
}
