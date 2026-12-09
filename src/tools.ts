/**
 * The tool catalog (D2 in SPEC.md): what the player digs the black hole with, from the teaspoon to
 * the supertanker. Pure rules, without any DOM; `game.ts` wires them in another issue.
 * @module
 */

/** One tier of the catalog. */
export interface Tool {
  id: string;
  /** Name shown to the player. */
  name: string;
  /** Matter taken from the black hole per click, in grams. */
  capacityG: number;
}

/** The 11 tiers, bought in this order. The teaspoon is the starting tool. */
export const TOOLS: readonly Tool[] = [
  { id: 'teaspoon', name: 'Cuillère à café', capacityG: 1 },
  { id: 'tablespoon', name: 'Cuillère à soupe', capacityG: 25 },
  { id: 'ladle', name: 'Louche', capacityG: 100 },
  { id: 'salad-bowl', name: 'Saladier', capacityG: 500 },
  { id: 'bucket', name: 'Seau', capacityG: 2_500 },
  { id: 'trash-can', name: 'Poubelle', capacityG: 15_000 },
  { id: 'skip', name: 'Benne de chantier', capacityG: 1_500_000 },
  { id: 'dump-truck', name: 'Camion-benne géant', capacityG: 23_000_000 },
  { id: 'freight-train', name: 'Train de marchandises', capacityG: 440_000_000 },
  { id: 'cargo-ship', name: 'Cargo', capacityG: 10_000_000_000 },
  { id: 'supertanker', name: 'Supertanker', capacityG: 275_000_000_000 },
];

/** A tool costs this many times its capacity, in grams of matter. Tune it while playing. */
export const TOOL_PRICE_FACTOR = 20;

/** Price of the tool at `index`, in grams of matter. The starting teaspoon is free. */
export function toolPrice(index: number): number {
  const tool = TOOLS[index];
  if (tool === undefined) throw new RangeError(`Palier d'outil inconnu : ${index}.`);
  return index === 0 ? 0 : TOOL_PRICE_FACTOR * tool.capacityG;
}

/** The tier after `ownedIndex`, or null when the best tool is already owned. */
export function nextTool(ownedIndex: number): Tool | null {
  return TOOLS[ownedIndex + 1] ?? null;
}

/** Result of {@link buyNextTool}: the new state, or why nothing was bought. */
export type BuyToolResult =
  | { ok: true; ownedIndex: number; matter: number }
  | { ok: false; reason: 'max-tier' | 'not-enough-matter' };

/** Buys the next tier with `matter` grams. Tiers are bought in order, one at a time. */
export function buyNextTool(ownedIndex: number, matter: number): BuyToolResult {
  if (nextTool(ownedIndex) === null) return { ok: false, reason: 'max-tier' };
  const price = toolPrice(ownedIndex + 1);
  if (matter < price) return { ok: false, reason: 'not-enough-matter' };
  return { ok: true, ownedIndex: ownedIndex + 1, matter: matter - price };
}
