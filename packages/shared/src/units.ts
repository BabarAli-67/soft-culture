/**
 * How raw materials are measured, and the rules an amount must keep.
 * the kitchen counts in grams, millilitres and pieces, and a
 * recipe line must speak the unit of the material it names.
 */

export const BASE_UNITS = ["g", "ml", "pcs"] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

export const UNIT_WORDS: Record<BaseUnit, string> = { g: "grams", ml: "millilitres", pcs: "pieces" };

/** Amounts are kept to three decimals, which is a tenth of a gram. */
export const UNIT_DECIMALS = 3;

/** How much of one unit may be written: a fifth of a gram, yes; a fifth of a cup lid, no. */
export function smallestStep(unit: BaseUnit): number {
  return unit === "pcs" ? 1 : 10 ** -UNIT_DECIMALS;
}

export type AmountProblem = "NOT_A_NUMBER" | "TOO_PRECISE" | "WHOLE_PIECES_ONLY" | "TOO_LARGE";

/** How much of a material may sit in one recipe line. A sack of beans is 25 000 g. */
export const MOST_PER_LINE = 100_000;

/**
 * Checks an amount against the unit it is written in. Returns null when it is
 * fine, or the reason it is not, so the API and the screen can say the same thing.
 */
export function amountProblem(amount: number, unit: BaseUnit): AmountProblem | null {
  if (!Number.isFinite(amount)) return "NOT_A_NUMBER";
  if (Math.abs(amount) > MOST_PER_LINE) return "TOO_LARGE";
  if (unit === "pcs" && !Number.isInteger(amount)) return "WHOLE_PIECES_ONLY";
  const steps = amount * 10 ** UNIT_DECIMALS;
  // Floating point leaves 0.1 * 1000 at 100.00000000000001, so allow a hair.
  if (Math.abs(steps - Math.round(steps)) > 1e-6) return "TOO_PRECISE";
  return null;
}

export function amountReason(problem: AmountProblem, unit: BaseUnit): string {
  switch (problem) {
    case "NOT_A_NUMBER":
      return "That is not an amount.";
    case "TOO_PRECISE":
      return `Use at most ${UNIT_DECIMALS} decimal places.`;
    case "WHOLE_PIECES_ONLY":
      return "Pieces must be whole numbers.";
    case "TOO_LARGE":
      return `Use at most ${MOST_PER_LINE.toLocaleString("en-PK")} ${UNIT_WORDS[unit]} on one line.`;
  }
}

/** Rounds an amount onto the unit's own step, so the database never holds 0.30000000000000004. */
export function tidyAmount(amount: number, unit: BaseUnit): number {
  if (unit === "pcs") return Math.round(amount);
  return Math.round(amount * 10 ** UNIT_DECIMALS) / 10 ** UNIT_DECIMALS;
}

/** What one recipe line costs, in whole paisa, rounded up so the shop is never short. */
export function lineCostPaisa(amount: number, costPerUnitPaisa: number): number {
  return Math.ceil(Math.abs(amount) * costPerUnitPaisa);
}
