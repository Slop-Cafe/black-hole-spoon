/**
 * The tool catalog (D2 in SPEC.md): what the player digs the black hole with, from the teaspoon to
 * the supertanker, and the materials each tool goes through before the next one (D5: wood, iron,
 * diamond, neutronium). Pure rules, without any DOM; `game.ts` wires them.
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

/**
 * The crew's tool costs this many times its capacity, in grams of matter. Tune it while playing.
 * The tool in hand goes through materials instead ({@link nextToolPriceAfterGrades}).
 */
export const TOOL_PRICE_FACTOR = 20;

/** Price of the crew's tool at `index`, in grams of matter. The starting teaspoon is free. */
export function toolPrice(index: number): number {
  const tool = TOOLS[index];
  if (tool === undefined) throw new RangeError(`Palier d'outil inconnu : ${index}.`);
  return index === 0 ? 0 : TOOL_PRICE_FACTOR * tool.capacityG;
}

/** The tier after `ownedIndex`, or null when the best tool is already owned. */
export function nextTool(ownedIndex: number): Tool | null {
  return TOOLS[ownedIndex + 1] ?? null;
}

/**
 * A material of the tool in hand (D5 in SPEC.md): it multiplies the capacity of the tool. The
 * multiplier depends on the gap to the next tool (D7), see {@link toolCapacity}.
 */
export interface Grade {
  id: string;
  /** Name shown to the player. */
  name: string;
  /** Capacity multiplier of the last tool, which has no next one (D5). */
  multiplier: number;
}

/** The 4 materials, upgraded in this order. A new tool comes in wood (index 0). */
export const GRADES: readonly Grade[] = [
  { id: 'wood', name: 'Bois', multiplier: 1 },
  { id: 'iron', name: 'Fer', multiplier: 3 },
  { id: 'diamond', name: 'Diamant', multiplier: 7 },
  { id: 'neutronium', name: 'Neutronium', multiplier: 10 },
];

/** Index of the last material in {@link GRADES}: the next tool can only be bought from it. */
export const LAST_GRADE = GRADES.length - 1;

/** A material costs this many clicks of the tool in its current material. Tune it while playing. */
export const GRADE_PRICE_CLICKS = 100;

/** The next tool costs this many clicks of the tool in hand, in neutronium. */
export const NEXT_TOOL_PRICE_CLICKS = 500;

/**
 * Matter taken per click by the tool at `toolIndex` in the material at `grade`, in grams.
 *
 * No step back when changing tools (D7 in SPEC.md): with r the capacity of the next tool divided by
 * the capacity of this one, wood takes ×1, iron ×r^¼, diamond ×r^½ and neutronium ×r^¾. Each
 * purchase, material or next tool, multiplies the capacity by r^¼. The last tool has no next one:
 * it keeps the fixed multipliers of {@link GRADES}.
 */
export function toolCapacity(toolIndex: number, grade: number): number {
  const tool = TOOLS[toolIndex];
  const material = GRADES[grade];
  if (tool === undefined) throw new RangeError(`Palier d'outil inconnu : ${toolIndex}.`);
  if (material === undefined) throw new RangeError(`Matériau inconnu : ${grade}.`);
  const next = nextTool(toolIndex);
  if (next === null) return tool.capacityG * material.multiplier;
  const ratio = next.capacityG / tool.capacityG;
  return tool.capacityG * ratio ** (grade / GRADES.length);
}

/** Price of the next material, in grams: {@link GRADE_PRICE_CLICKS} clicks in the current one. Null in neutronium. */
export function gradeUpgradePrice(toolIndex: number, grade: number): number | null {
  const capacity = toolCapacity(toolIndex, grade);
  return grade >= LAST_GRADE ? null : GRADE_PRICE_CLICKS * capacity;
}

/** Result of {@link upgradeGrade}: the new material and the matter left, or why nothing changed. */
export type UpgradeGradeResult =
  | { ok: true; grade: number; matter: number }
  | { ok: false; reason: 'max-grade' | 'not-enough-matter' };

/** Upgrades the tool in hand to the next material with `matter` grams. */
export function upgradeGrade(toolIndex: number, grade: number, matter: number): UpgradeGradeResult {
  const price = gradeUpgradePrice(toolIndex, grade);
  if (price === null) return { ok: false, reason: 'max-grade' };
  if (matter < price) return { ok: false, reason: 'not-enough-matter' };
  return { ok: true, grade: grade + 1, matter: matter - price };
}

/** Price of the tool after `toolIndex`, in grams: {@link NEXT_TOOL_PRICE_CLICKS} clicks of the tool in hand in neutronium. */
export function nextToolPriceAfterGrades(toolIndex: number): number {
  return NEXT_TOOL_PRICE_CLICKS * toolCapacity(toolIndex, LAST_GRADE);
}

/** Result of {@link buyNextToolAfterGrades}: the new tool, in wood, and the matter left, or why nothing was bought. */
export type BuyToolAfterGradesResult =
  | { ok: true; ownedIndex: number; grade: number; matter: number }
  | { ok: false; reason: 'max-tier' | 'not-neutronium' | 'not-enough-matter' };

/** Buys the next tool, only once the tool in hand is in neutronium. The new tool comes in wood. */
export function buyNextToolAfterGrades(
  toolIndex: number,
  grade: number,
  matter: number,
): BuyToolAfterGradesResult {
  if (nextTool(toolIndex) === null) return { ok: false, reason: 'max-tier' };
  if (grade < LAST_GRADE) return { ok: false, reason: 'not-neutronium' };
  const price = nextToolPriceAfterGrades(toolIndex);
  if (matter < price) return { ok: false, reason: 'not-enough-matter' };
  return { ok: true, ownedIndex: toolIndex + 1, grade: 0, matter: matter - price };
}
