/**
 * The Black Hole Spoon easter egg (D10, Damso's idea): 7 clicks in a row on the title show
 * `public/easter-egg.png` full screen. A click or Escape closes it; the game keeps running behind.
 *
 * The image is only requested when the egg is triggered: the `<img>` is created at that moment.
 */

/** Clicks in a row needed to show the image. */
export const CLICKS_NEEDED = 7;
/** Longest pause between two clicks of the same streak, in milliseconds. */
export const MAX_GAP_MS = 2000;

export interface ClickStreak {
  count: number;
  last: number;
}

/** Counts one click at time `now` (ms). Returns the new streak, and whether it fires the egg. */
export function countClick(streak: ClickStreak, now: number): { streak: ClickStreak; fire: boolean } {
  const count = streak.count > 0 && now - streak.last <= MAX_GAP_MS ? streak.count + 1 : 1;
  if (count >= CLICKS_NEEDED) return { streak: { count: 0, last: now }, fire: true };
  return { streak: { count, last: now }, fire: false };
}

export function startEasterEgg(title: HTMLElement): void {
  let streak: ClickStreak = { count: 0, last: 0 };
  let overlay: HTMLElement | null = null;

  const close = (): void => {
    overlay?.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };

  const show = (): void => {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'easter-egg';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'Black Hole Spoon');
    const image = document.createElement('img');
    image.src = './easter-egg.png';
    image.alt = 'Deux types assis dans l’herbe versent le trou noir dans leur tasse de thé à la petite cuillère.';
    overlay.append(image);
    overlay.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
  };

  title.addEventListener('click', () => {
    const result = countClick(streak, performance.now());
    streak = result.streak;
    if (result.fire) show();
  });
}
