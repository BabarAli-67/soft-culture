import { DomainError } from "./errors.js";

/**
 * Money is a whole number of paisa (Rs 1 = 100 paisa), never a fraction. The
 * database stores `bigint`; in TypeScript it is a safe integer.
 */

export type MoneyErrorCode = "NOT_WHOLE_PAISA" | "NEGATIVE_AMOUNT" | "INVALID_RATE" | "DISCOUNT_TOO_LARGE";

export class MoneyError extends DomainError<MoneyErrorCode> {
  override readonly name = "MoneyError";
}

function assertWhole(paisa: number): void {
  if (!Number.isSafeInteger(paisa)) {
    throw new MoneyError("NOT_WHOLE_PAISA", `Expected a whole number of paisa, got ${paisa}`);
  }
}

/** Throws unless `paisa` can be charged: a whole number, zero or more. */
export function assertAmount(paisa: number): void {
  assertWhole(paisa);
  if (paisa < 0) throw new MoneyError("NEGATIVE_AMOUNT", `Expected zero or more, got ${paisa} paisa`);
}

/** Whole rupees to paisa: `rupees(650)` is 65000. */
export function rupees(amount: number): number {
  const paisa = amount * 100;
  if (!Number.isInteger(amount)) throw new MoneyError("NOT_WHOLE_PAISA", `Expected whole rupees, got ${amount}`);
  assertAmount(paisa);
  return paisa;
}

export function addPaisa(amounts: readonly number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertAmount(amount);
    total += amount;
    assertAmount(total);
  }
  return total;
}

/**
 * A rate in basis points (1600 = 16%) of an amount, rounded half up to the
 * paisa. BigInt keeps the division exact.
 */
export function basisPointsOf(paisa: number, bps: number): number {
  assertAmount(paisa);
  if (!Number.isSafeInteger(bps) || bps < 0) throw new MoneyError("INVALID_RATE", `Expected basis points, got ${bps}`);
  const result = Number((BigInt(paisa) * BigInt(bps) + 5_000n) / 10_000n);
  assertAmount(result);
  return result;
}

/** For display only: "Rs 1,840", or "Rs 1,840.50" when there are paisa. */
export function formatRs(paisa: number): string {
  assertWhole(paisa);
  const absolute = Math.abs(paisa);
  const fraction = absolute % 100;
  const whole = String((absolute - fraction) / 100).replace(/\B(?=(\d{3})+$)/g, ",");
  return `${paisa < 0 ? "-" : ""}Rs ${whole}${fraction ? `.${String(fraction).padStart(2, "0")}` : ""}`;
}
