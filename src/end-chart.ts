/**
 * The curves of the run in the end credits (D12): the size of the black hole and the matter removed
 * per second over time, with the workers hired and the refineries built marked on the time axis.
 *
 * {@link endChart} computes the chart (scales, points, ticks) without the DOM, so it is tested;
 * {@link renderEndChart} draws it in SVG. The matter removed per second uses a log scale: the values go
 * from a few grams to 10^15 g, and a linear scale would flatten everything but the first minutes.
 * The size of the hole uses a {@link drainScale}: it goes down from the first record to the empty hole
 * all along the run, even when the hole stays at 99.9 % of its size until the last minute.
 *
 * The time axis is compressed (D13): it starts at the first record of the history, and every period
 * of more than {@link IDLE_GAP_S} without activity (the game closed, the player away) shrinks to a
 * break marked « // » with the time it skips. A run spread over days then fills the whole chart.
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

/**
 * Purchases of one kind marked on the chart: one purchase at its time, or several close ones
 * grouped in one mark with their count, so a hundred workers hired in an hour stay readable.
 */
export interface ChartMark {
  x: number;
  item: HistoryPurchase['item'];
  count: number;
}

/** A period without activity, shrunk to a break of the time axis. */
export interface ChartBreak {
  /** Left and right edges of the break, in pixels. */
  x0: number;
  x1: number;
  /** The time it skips, in seconds. */
  durationS: number;
  /** « // 18 h » */
  label: string;
}

/** A label under the chart, on one of its lines: the breaks first, then the times. */
export interface ChartLabel extends ChartTick {
  line: number;
  kind: 'break' | 'time';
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
  breaks: ChartBreak[];
  /** Labels of the time axis and of the breaks, under the marks. */
  axisLabels: ChartLabel[];
  /** Baseline of the first line of labels; the next ones are {@link AXIS_LINE} lower. */
  axisTop: number;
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
const MARK_ROW = 22;
/** Height of a line of labels under the chart. */
export const AXIS_LINE = 14;
const FOOTER = 6;
/** Below this width the chart is squeezed: the modal is never that narrow in practice. */
const MIN_WIDTH = 260;
const MAX_TICKS = 5;
/**
 * Power of the {@link drainScale}: below 1, it shrinks the last powers of 10 removed, which come all
 * at once at the end of a run, and gives more height to the long start.
 */
export const DRAIN_POWER = 0.5;
/** Minimum room between two ticks of the drain scale, in pixels. */
const DRAIN_TICK_SPACING = 14;
/** Lowest power of 10 of the rate scale: 1 mg/s. */
const RATE_FLOOR = -3;
/** Steps of the time axis, in seconds: each one gives whole labels. */
const TIME_STEPS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1_800, 3_600, 7_200, 10_800, 21_600, 43_200, 86_400,
];
/** Minimum room between two time ticks, in pixels. */
const TICK_SPACING = 70;
/**
 * A period longer than this without activity becomes a break, in seconds: the progress reports come
 * every 5 minutes, so a run played in one go never has a longer gap.
 */
export const IDLE_GAP_S = 300;
/** Width of a break, in pixels, when there is room. */
const BREAK_PX = 24;
/** Share of the plot the breaks can take at most. */
const MAX_BREAK_SHARE = 0.4;
/** Purchases closer than this, in pixels, share a mark. */
export const MARK_BIN_PX = 22;
/** Rough width of a character of the labels (11px font), to keep them from overlapping. */
const CHAR_PX = 6.5;
const LABEL_PADDING = 8;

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
 * The scale of the size of the hole, from `[top, bottom]`: the log of the matter removed
 * (`size - mass`), from `firstRemoved` at the top to `size` (the empty hole) at the bottom, raised
 * to the power {@link DRAIN_POWER}. A plain log gives each power of 10 removed the same height, and
 * the last ones, removed in a few seconds by the last tools, take most of the chart: the hole looks
 * full until the end. Masses above `size - firstRemoved` land on the top, an empty hole at the bottom.
 */
export function drainScale(
  size: number,
  firstRemoved: number,
  top: number,
  bottom: number,
  power = DRAIN_POWER,
): (mass: number) => number {
  const from = Math.log10(firstRemoved);
  const span = Math.log10(size) - from;
  return (mass) => {
    const removed = size - Math.max(0, mass);
    const share = span > 0 && removed > 0 ? (Math.log10(removed) - from) / span : removed > 0 ? 1 : 0;
    return top + Math.min(1, Math.max(0, share)) ** power * (bottom - top);
  };
}

/**
 * The ticks of a {@link drainScale}: « vide » at the bottom, then each power of 10 removed above
 * `firstRemoved`, « − 1 kg », « − 10¹² g »…, going up, without the ones too close to a tick below.
 */
export function drainTicks(size: number, firstRemoved: number, y: (mass: number) => number): ChartTick[] {
  const ticks: ChartTick[] = [{ at: y(0), label: 'vide' }];
  const top = Math.log10(firstRemoved);
  for (let exponent = Math.ceil(Math.log10(size)) - 1; exponent >= top - 1e-9; exponent--) {
    const at = y(size - 10 ** exponent);
    if (ticks.every((tick) => Math.abs(tick.at - at) >= DRAIN_TICK_SPACING)) {
      ticks.push({ at, label: `− ${formatPower(10 ** exponent)}` });
    }
  }
  return ticks;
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

/**
 * The round times of `[from, to]` to label when a second takes `pxPerS` pixels: the smallest round
 * step leaving {@link TICK_SPACING} pixels between two ticks.
 */
export function timeTicks(from: number, to: number, pxPerS: number): number[] {
  if (!(pxPerS > 0) || to <= from) return [];
  const step =
    TIME_STEPS.find((candidate) => candidate * pxPerS >= TICK_SPACING) ??
    Math.ceil(TICK_SPACING / pxPerS / 86_400) * 86_400;
  const ticks: number[] = [];
  for (let at = Math.ceil(from / step) * step; at <= to + 1e-9; at += step) ticks.push(at);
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
  if (minutes === 60) return `${hours + 1} h`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, '0')}`;
}

/** The time a break skips, short: `12 min`, `1 h 30`, then whole hours from 10 h. */
export function formatGap(seconds: number): string {
  return seconds >= 36_000 ? `${Math.round(seconds / 3_600)} h` : formatDuration(seconds);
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
 * The times when something happened in the run, sorted: the first record, each purchase, each
 * record where the hole moved, and the last record. A progress report on a hole that did not move
 * (the game left open, nobody playing) is not activity.
 */
export function activityTimes(history: GameHistory): number[] {
  const points = [...history.points].sort((a, b) => a.elapsedS - b.elapsedS);
  const times = history.purchases.map((purchase) => purchase.elapsedS);
  points.forEach((point, i) => {
    if (i === 0 || point.mass !== points[i - 1]!.mass) times.push(point.elapsedS);
  });
  const all = [...times, ...points.map((point) => point.elapsedS)];
  if (all.length > 0) times.push(Math.min(...all), Math.max(...all));
  return times.sort((a, b) => a - b);
}

/** A span of the run with activity, from `from` to `to` seconds. */
export interface TimeSegment {
  from: number;
  to: number;
}

/** The spans of activity of sorted `times`: a gap longer than `maxGapS` starts a new one. */
export function timeSegments(times: readonly number[], maxGapS = IDLE_GAP_S): TimeSegment[] {
  const segments: TimeSegment[] = [];
  for (const time of times) {
    const last = segments.at(-1);
    if (last !== undefined && time - last.to <= maxGapS) last.to = Math.max(last.to, time);
    else segments.push({ from: time, to: time });
  }
  return segments;
}

/** The compressed time axis: a scale from seconds to pixels, and its breaks. */
export interface TimeScale {
  x: (seconds: number) => number;
  /** Pixels per second of activity. */
  pxPerS: number;
  /** Left and right edges of each span of activity, in pixels. */
  spans: (TimeSegment & { x0: number; x1: number })[];
  breaks: ChartBreak[];
}

/**
 * The time axis on `[left, right]`: the spans of activity side by side, at the same scale, each
 * gap between them shrunk to a break of {@link BREAK_PX} pixels (less when they are many). A time
 * inside a gap lands inside its break.
 */
export function compressedScale(segments: readonly TimeSegment[], left: number, right: number): TimeScale {
  const plot = right - left;
  const gaps = segments.length - 1;
  const active = segments.reduce((sum, segment) => sum + segment.to - segment.from, 0);
  let breakPx = 0;
  if (gaps > 0) breakPx = active > 0 ? Math.min(BREAK_PX, (plot * MAX_BREAK_SHARE) / gaps) : plot / gaps;
  const pxPerS = active > 0 ? (plot - gaps * breakPx) / active : 0;

  const spans: TimeScale['spans'] = [];
  let at = left;
  for (const segment of segments) {
    const x0 = at;
    at += (segment.to - segment.from) * pxPerS;
    spans.push({ ...segment, x0, x1: at });
    at += breakPx;
  }
  const breaks = spans.slice(1).map((span, i): ChartBreak => {
    const before = spans[i]!;
    const durationS = span.from - before.to;
    return { x0: before.x1, x1: span.x0, durationS, label: `// ${formatGap(durationS)}` };
  });

  const x = (seconds: number): number => {
    const first = spans[0];
    if (first === undefined || seconds <= first.from) return left;
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i]!;
      if (seconds <= span.to) return span.x0 + (seconds - span.from) * pxPerS;
      const next = spans[i + 1];
      if (next !== undefined && seconds < next.from) {
        return linearScale(span.to, next.from, span.x1, next.x0)(seconds);
      }
    }
    return right;
  };
  return { x, pxPerS, spans, breaks };
}

/** Rough width of a label in pixels, with some room around it. */
function labelWidth(label: string): number {
  return label.length * CHAR_PX + LABEL_PADDING;
}

/**
 * Puts the labels under the chart without overlap, in order: the breaks on the first line or the
 * next ones, then the times on the last line where they fit. A time that would overlap a label
 * already placed is left out; a break too, only when the breaks are so many that all lines are full.
 */
export function placeLabels(
  breaks: readonly ChartTick[],
  times: readonly ChartTick[],
  lines: number,
): ChartLabel[] {
  const placed: ChartLabel[] = [];
  const fits = (candidate: ChartTick, line: number): boolean =>
    placed.every(
      (other) =>
        other.line !== line ||
        Math.abs(other.at - candidate.at) >= (labelWidth(other.label) + labelWidth(candidate.label)) / 2,
    );
  for (const tick of breaks) {
    for (let line = 0; line < lines; line++) {
      if (fits(tick, line)) {
        placed.push({ ...tick, line, kind: 'break' });
        break;
      }
    }
  }
  for (const tick of times) {
    if (fits(tick, lines - 1)) placed.push({ ...tick, line: lines - 1, kind: 'time' });
  }
  return placed;
}

/**
 * The purchases grouped by kind: those falling in the same slice of {@link MARK_BIN_PX} pixels share
 * one mark, at the middle of the slice, with their count. A purchase alone keeps its exact place.
 */
export function groupMarks(
  marks: readonly { x: number; item: HistoryPurchase['item'] }[],
  left: number,
  binPx = MARK_BIN_PX,
): ChartMark[] {
  const groups = new Map<string, { item: HistoryPurchase['item']; bin: number; xs: number[] }>();
  for (const mark of marks) {
    const bin = Math.floor((mark.x - left) / binPx);
    const key = `${mark.item}:${bin}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { item: mark.item, bin, xs: [mark.x] });
    else group.xs.push(mark.x);
  }
  return [...groups.values()]
    .map(({ item, bin, xs }) => ({
      x: xs.length === 1 ? xs[0]! : left + (bin + 0.5) * binPx,
      item,
      count: xs.length,
    }))
    .sort((a, b) => a.x - b.x);
}

/**
 * The chart of a run, `width` pixels wide, or `null` when the history cannot make a curve: an old
 * save without history, or a run with less than two points or no time elapsed.
 */
export function endChart(history: GameHistory, width: number): EndChart | null {
  const points = [...history.points].sort((a, b) => a.elapsedS - b.elapsedS);
  if (points.length < 2) return null;
  const times = activityTimes(history);
  if (!(times.at(-1)! > times[0]!)) return null;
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
  const time = compressedScale(timeSegments(times), left, right);
  const { x } = time;

  const breakTicks = time.breaks.map((gap) => ({ at: (gap.x0 + gap.x1) / 2, label: gap.label }));
  const ends = [times[0]!, times.at(-1)!];
  const timeTickList = [
    // The start and the end of the axis first, then the round times of each span.
    ...ends.map((at) => ({ at: x(at), label: formatDuration(at) })),
    ...time.spans.flatMap((span) =>
      timeTicks(span.from, span.to, time.pxPerS).map((at) => ({ at: x(at), label: formatDuration(at) })),
    ),
  ];
  const lines = time.breaks.length > 0 ? 2 : 1;
  const axisLabels = placeLabels(breakTicks, timeTickList, lines);

  const massTop = TITLE;
  const massBottom = massTop + PANEL_HEIGHT;
  const rateTop = massBottom + GAP + TITLE;
  const rateBottom = rateTop + PANEL_HEIGHT;
  const workerRow = rateBottom + MARK_ROW - 4;
  const refineryRow = workerRow + MARK_ROW;
  const axisTop = refineryRow + MARK_ROW - 2;
  const height = axisTop + (lines - 1) * AXIS_LINE + FOOTER;

  // The size of the hole at the start: 10^15 g in the game, the power of 10 above the largest mass.
  const size = massDomain[1];
  const removed = points.map((point) => size - point.mass).filter((value) => value > 0);
  // The scale starts at the first matter removed: a history kept late in a run starts at the top.
  const firstRemoved = removed.length > 0 ? Math.min(...removed) : size / 10;
  const massY = drainScale(size, firstRemoved, massTop, massBottom);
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
      ticks: drainTicks(size, firstRemoved, massY),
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
    breaks: time.breaks,
    axisLabels,
    axisTop,
    workerRow,
    refineryRow,
    marks: groupMarks(
      purchases.map((purchase) => ({ x: x(purchase.elapsedS), item: purchase.item })),
      left,
    ),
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

  // The breaks first, under everything: a band across both panels, the time it skips on hover.
  for (const gap of chart.breaks) {
    const band = svg('rect', {
      x: round(gap.x0),
      y: chart.mass.top,
      width: round(Math.max(1, gap.x1 - gap.x0)),
      height: chart.rate.bottom - chart.mass.top,
      class: 'end-chart-break',
    });
    band.append(svg('title', {}, `${formatDuration(gap.durationS)} sans activité`));
    root.append(band);
  }
  // Then the purchases, under the curves: a faint line across both panels, a mark in their row,
  // a badge with the count for close purchases grouped together.
  for (const mark of chart.marks) {
    const x = round(mark.x);
    const row = mark.item === 'worker' ? chart.workerRow : chart.refineryRow;
    const size = mark.count > 1 ? 9 : 3.5;
    root.append(
      svg('line', { x1: x, x2: x, y1: chart.mass.top, y2: row, class: `end-chart-guide end-chart-${mark.item}` }),
      mark.item === 'worker'
        ? svg('circle', { cx: x, cy: row, r: size, class: 'end-chart-mark end-chart-worker' })
        : svg('rect', {
            x: round(mark.x - size),
            y: row - size,
            width: 2 * size,
            height: 2 * size,
            rx: mark.count > 1 ? 3 : 0,
            class: 'end-chart-mark end-chart-refinery',
          }),
    );
    if (mark.count > 1) {
      root.append(svg('text', { x, y: row, class: 'end-chart-count' }, String(mark.count)));
    }
  }
  drawPanel(root, chart, chart.mass, 'mass');
  drawPanel(root, chart, chart.rate, 'rate');

  root.append(
    svg('text', { x: chart.left - 6, y: chart.workerRow, class: 'end-chart-label end-chart-y' }, 'Ouvriers'),
    svg('text', { x: chart.left - 6, y: chart.refineryRow, class: 'end-chart-label end-chart-y' }, 'Raffineurs'),
  );
  for (const label of chart.axisLabels) {
    root.append(
      svg(
        'text',
        {
          x: round(label.at),
          y: chart.axisTop + label.line * AXIS_LINE,
          class: `end-chart-label end-chart-x${label.kind === 'break' ? ' end-chart-break-label' : ''}`,
        },
        label.label,
      ),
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
