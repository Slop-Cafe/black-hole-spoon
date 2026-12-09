/**
 * Draws the black hole on its canvas. For now a plain black disc whose radius follows the mass left
 * (a Schwarzschild radius grows linearly with mass); the accretion disc comes in another issue.
 * @module
 */

/** Radius of the empty-looking hole, as a share of the full one, so it stays visible to the end. */
const MIN_RADIUS = 0.04;

/**
 * Draws the hole, `fraction` being the share of the starting mass still in it (1 full, 0 empty).
 * Sizes the canvas backing store to its CSS size, for a sharp disc on high-density screens.
 */
export function drawBlackHole(canvas: HTMLCanvasElement, fraction: number): void {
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
  if (fraction <= 0) return;

  const full = Math.min(width, height) * 0.45;
  const radius = full * Math.max(MIN_RADIUS, Math.min(1, fraction));
  // A thin glow in the accent colour, so the black disc stands out on a dark page.
  const glow = getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#9d86ff';
  context.beginPath();
  context.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
  context.fillStyle = '#000';
  context.shadowColor = glow;
  context.shadowBlur = 12 * ratio;
  context.fill();
}
