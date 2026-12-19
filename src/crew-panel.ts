/**
 * The workers' panel (D9): wires from the stick figure to the crew upgrades.
 *
 * Each button with `data-wire="<name>"` is wired to the point of the figure marked
 * `data-anchor="<name>"` (mouth → nicotine patch, hand → group tool, leg → walking). The wires are
 * redrawn whenever the panel or a button changes size, so they follow the buttons when the window
 * is resized or a price makes a label wrap. A hidden button has no wire.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export function startCrewPanel(rig: HTMLElement): void {
  const wires = rig.querySelector<SVGSVGElement>('.crew-wires');
  if (!wires) return;
  const buttons = [...rig.querySelectorAll<HTMLElement>('[data-wire]')];

  const draw = (): void => {
    const origin = rig.getBoundingClientRect();
    const paths: SVGElement[] = [];
    buttons.forEach((button, index) => {
      const anchor = rig.querySelector<SVGGraphicsElement>(`[data-anchor="${button.dataset.wire}"]`);
      if (!anchor || button.hidden) return;
      const from = anchor.getBoundingClientRect();
      const to = button.getBoundingClientRect();
      if (to.width === 0) return;
      const ax = from.left + from.width / 2 - origin.left;
      const ay = from.top + from.height / 2 - origin.top;
      const bx = to.left - origin.left;
      const by = to.top + to.height / 2 - origin.top;
      // A circuit trace: out of the figure, a vertical run, then into the button's side. Each wire
      // has its own column for the vertical run, so the traces never overlap.
      const mid = ax + ((bx - ax) * (index + 1)) / (buttons.length + 1);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', `M${ax} ${ay} H${mid} V${by} H${bx}`);
      const plug = document.createElementNS(SVG_NS, 'circle');
      plug.setAttribute('cx', String(bx));
      plug.setAttribute('cy', String(by));
      plug.setAttribute('r', '3');
      paths.push(path, plug);
    });
    wires.replaceChildren(...paths);
  };

  const observer = new ResizeObserver(draw);
  observer.observe(rig);
  for (const button of buttons) observer.observe(button);
  draw();
}
