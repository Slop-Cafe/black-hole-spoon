/**
 * Draws the black hole on its canvas, in the style of scientific renderings: a black shadow, a thin
 * bright photon ring, the far side of the accretion disc lensed into a halo around the shadow, and
 * a tilted orange-white disc slowly turning in front of and behind it. Its size follows the mass
 * left (a Schwarzschild radius grows linearly with mass). Each click on the hole makes the disc
 * shiver and spills a few crumbs of matter.
 *
 * {@link drawBlackHole} only records the mass and starts an animation loop on the canvas; the loop
 * stops by itself once the hole is empty or the canvas leaves the page.
 * @module
 */

/** Radius of the empty-looking hole, as a share of the full one, so it stays visible to the end. */
const MIN_RADIUS = 0.04;

/** Shadow radius of the full hole, as a share of the canvas size (the disc reaches 3 times it). */
const FULL_SHADOW = 0.155;

/** The accretion disc, in shadow radii. */
const DISC_INNER = 1.5;
const DISC_OUTER = 3;
/** Vertical squash of the disc: how much it is tilted towards us (1 seen from above, 0 edge-on). */
const DISC_TILT = 0.2;
const DISC_RINGS = 10;
const SEGMENTS = 40;

/** The lensed far side of the disc, around the shadow, in shadow radii. */
const HALO_INNER = 1.12;
const HALO_OUTER = 1.6;
const HALO_RINGS = 6;

/** Angular speed of the inner edge of the disc, in rad/s; outer rings turn slower (Kepler). */
const SPIN = 0.5;

/** How long a click makes the disc shiver, and how long a crumb lives, in ms. */
const KICK_MS = 450;
const CRUMB_MS = 900;
const CRUMBS_PER_CLICK = 4;
const MAX_CRUMBS = 60;

interface Crumb {
  /**
   * Position and speed, in shadow radii of the full hole from the centre (and per second): crumbs
   * keep a visible size and speed however small the hole gets.
   */
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
}

interface Ring {
  /** Radius, in shadow radii. */
  r: number;
  /** Phases of the two waves that make its bright and dark streaks. */
  p1: number;
  p2: number;
}

interface Hole {
  fraction: number;
  running: boolean;
  lastFrame: number | null;
  timeS: number;
  /** Shiver left from the last click, 1 right after it, 0 when calm. */
  kick: number;
  crumbs: Crumb[];
  disc: Ring[];
  halo: Ring[];
}

const holes = new WeakMap<HTMLCanvasElement, Hole>();

const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function rings(count: number, inner: number, outer: number): Ring[] {
  return Array.from({ length: count }, (_, i) => ({
    r: inner + ((outer - inner) * (i + 0.5)) / count,
    p1: Math.random() * Math.PI * 2,
    p2: Math.random() * Math.PI * 2,
  }));
}

/**
 * Colour of the disc at `t` (0 inner edge, 1 outer edge), white-hot inside and deep orange outside,
 * dimmed towards the black of space by `level` (0 to 1).
 */
function discColour(t: number, level: number): string {
  const l = Math.max(0, Math.min(1, level));
  return `rgb(${Math.round(255 * l)},${Math.round((245 - 150 * t) * l)},${Math.round((225 - 200 * t) * l)})`;
}

/** Brightness of a ring at angle `a`: streaks that turn with the disc, brighter on the side coming towards us. */
function brightness(ring: Ring, a: number, timeS: number): number {
  const turned = a - SPIN * (DISC_INNER / ring.r) ** 1.5 * timeS;
  const streaks = 0.55 + 0.25 * Math.sin(3 * turned + ring.p1) + 0.2 * Math.sin(7 * turned + ring.p2);
  const beaming = 1 - 0.45 * Math.cos(a);
  return streaks * beaming;
}

/**
 * Strokes the rings of a tilted disc from angle `from` to `to`. Each ring is one arc painted with a
 * conic gradient, in a frame squashed vertically so that the circle becomes the tilted ellipse.
 */
function strokeRings(
  context: CanvasRenderingContext2D,
  hole: Hole,
  list: Ring[],
  cx: number,
  cy: number,
  shadow: number,
  squash: number,
  from: number,
  to: number,
  inner: number,
  outer: number,
  level: number,
): void {
  context.save();
  context.translate(cx, cy);
  context.scale(1, squash);
  // A hair wider than the gap between rings, so no dark seam shows between them.
  context.lineWidth = ((outer - inner) / list.length) * shadow + 1;
  for (const ring of list) {
    const t = (ring.r - inner) / (outer - inner);
    const r = ring.r * shadow * (1 + hole.kick * 0.04 * Math.sin(ring.r * 9 + hole.timeS * 40));
    const fade = level * (1 - 0.7 * t) * (1 + 0.6 * hole.kick);
    const gradient = context.createConicGradient(0, 0, 0);
    for (let i = 0; i <= SEGMENTS; i++) {
      const a = (i / SEGMENTS) * Math.PI * 2;
      gradient.addColorStop(i / SEGMENTS, discColour(t, fade * brightness(ring, a, hole.timeS)));
    }
    context.strokeStyle = gradient;
    context.beginPath();
    context.arc(0, 0, r, from, to);
    context.stroke();
  }
  context.restore();
}

function frame(canvas: HTMLCanvasElement, hole: Hole, now: number): void {
  if (!canvas.isConnected || hole.fraction <= 0) {
    hole.running = false;
    hole.lastFrame = null;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const dtMs = hole.lastFrame === null ? 0 : Math.min(100, now - hole.lastFrame);
  hole.lastFrame = now;
  if (!reducedMotion()) hole.timeS += dtMs / 1000;
  hole.kick = Math.max(0, hole.kick - dtMs / KICK_MS);

  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (context) render(context, hole, width, height, ratio, dtMs);
  requestAnimationFrame((next) => frame(canvas, hole, next));
}

function render(
  context: CanvasRenderingContext2D,
  hole: Hole,
  width: number,
  height: number,
  ratio: number,
  dtMs: number,
): void {
  context.clearRect(0, 0, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const shadow = Math.min(width, height) * FULL_SHADOW * Math.max(MIN_RADIUS, Math.min(1, hole.fraction));
  context.lineCap = 'butt';
  context.shadowBlur = 0;

  // A patch of deep space, filling the round button, so the disc glows on either page theme.
  const space = context.createRadialGradient(cx, cy, 0, cx, cy, Math.min(width, height) / 2);
  space.addColorStop(0, '#120b1c');
  space.addColorStop(1, '#05040a');
  context.beginPath();
  context.arc(cx, cy, Math.min(width, height) / 2, 0, Math.PI * 2);
  context.fillStyle = space;
  context.fill();

  // The far half of the disc, behind the hole, then its image lensed all around the shadow.
  strokeRings(context, hole, hole.disc, cx, cy, shadow, DISC_TILT, Math.PI, Math.PI * 2, DISC_INNER, DISC_OUTER, 1.2);
  strokeRings(context, hole, hole.halo, cx, cy, shadow, 0.92, 0, Math.PI * 2, HALO_INNER, HALO_OUTER, 0.8);

  // The shadow, and the thin photon ring that hugs it.
  context.beginPath();
  context.arc(cx, cy, shadow, 0, Math.PI * 2);
  context.fillStyle = '#000';
  context.fill();
  context.beginPath();
  context.arc(cx, cy, shadow * 1.04, 0, Math.PI * 2);
  context.lineWidth = Math.max(1, shadow * 0.035);
  context.strokeStyle = 'rgba(255,244,225,0.95)';
  context.shadowColor = 'rgba(255,200,120,0.9)';
  context.shadowBlur = 6 * ratio;
  context.stroke();
  context.shadowBlur = 0;

  // The near half of the disc, passing in front of the shadow.
  strokeRings(context, hole, hole.disc, cx, cy, shadow, DISC_TILT, 0, Math.PI, DISC_INNER, DISC_OUTER, 1.4);

  // Crumbs of matter escaping after a click.
  const full = Math.min(width, height) * FULL_SHADOW;
  hole.crumbs = hole.crumbs.filter((crumb) => (crumb.ageMs += dtMs) < CRUMB_MS);
  for (const crumb of hole.crumbs) {
    crumb.x += (crumb.vx * dtMs) / 1000;
    crumb.y += (crumb.vy * dtMs) / 1000;
    const life = 1 - crumb.ageMs / CRUMB_MS;
    context.beginPath();
    context.arc(cx + crumb.x * full, cy + crumb.y * full, Math.max(ratio, full * 0.05 * Math.sqrt(life)), 0, Math.PI * 2);
    context.fillStyle = discColour(0.2, Math.sqrt(life));
    context.fill();
  }
}

/** A click: the disc shivers and a few crumbs of matter fly off its edge. */
function poke(hole: Hole): void {
  hole.kick = 1;
  const size = Math.max(MIN_RADIUS, Math.min(1, hole.fraction));
  for (let i = 0; i < CRUMBS_PER_CLICK; i++) {
    const a = Math.random() * Math.PI * 2;
    const speed = 1.5 + Math.random() * 2;
    hole.crumbs.push({
      x: Math.cos(a) * DISC_OUTER * 0.8 * size,
      y: Math.sin(a) * DISC_OUTER * 0.8 * DISC_TILT * size,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed * 0.6 - 0.8,
      ageMs: 0,
    });
  }
  hole.crumbs.splice(0, Math.max(0, hole.crumbs.length - MAX_CRUMBS));
}

/**
 * Draws the hole, `fraction` being the share of the starting mass still in it (1 full, 0 empty).
 * Call it whenever the mass changes; the hole animates itself in between. Sizes the canvas backing
 * store to its CSS size, for a sharp picture on high-density screens.
 */
export function drawBlackHole(canvas: HTMLCanvasElement, fraction: number): void {
  let hole = holes.get(canvas);
  if (hole === undefined) {
    const created: Hole = {
      fraction,
      running: false,
      lastFrame: null,
      timeS: 0,
      kick: 0,
      crumbs: [],
      disc: rings(DISC_RINGS, DISC_INNER, DISC_OUTER),
      halo: rings(HALO_RINGS, HALO_INNER, HALO_OUTER),
    };
    // The canvas sits in the hole button: a click there, by mouse or keyboard, pokes the hole.
    (canvas.closest('button') ?? canvas).addEventListener('click', () => poke(created));
    holes.set(canvas, created);
    hole = created;
  }
  hole.fraction = fraction;
  if (!hole.running) {
    hole.running = true;
    frame(canvas, hole, performance.now());
  }
}
