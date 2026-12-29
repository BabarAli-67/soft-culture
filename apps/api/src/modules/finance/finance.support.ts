import { BadRequestException } from "@nestjs/common";
import { type RangeAsk, daysBetween, daysOf, rangeProblem, rangeReason, shiftDay } from "@sc/shared";

/**
 * Bits the finance service and its job both need, kept apart from either so
 * neither has to import the other.
 */

/** An order that brought money in. The same rule the dashboard uses, word for word. */
export const EARNING = `"orders"."placedAt" IS NOT NULL AND "orders"."status" NOT IN ('PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')`;

/** Prisma hands a date column back as midnight UTC, and takes it the same way. */
export const dayOf = (value: Date): string => value.toISOString().slice(0, 10);
export const toDay = (value: string): Date => new Date(`${value}T00:00:00Z`);

/**
 * A stretch of days, worked out once and refused early if it makes no sense,
 * together with the stretch of the same length immediately before it.
 *
 * Plain days all the way through, because that is what the sums are written
 * in: a month is compared with a month, not with thirty times twenty-four
 * hours, and the two stretches never share a day.
 */
export interface Stretch {
  from: string;
  to: string;
  beforeFrom: string;
  beforeTo: string;
}

export function stretchOf(ask: RangeAsk, now: Date, timezone: string): Stretch {
  const problem = rangeProblem(ask);
  if (problem !== null) throw new BadRequestException(rangeReason(problem));
  const { from, to } = daysOf(ask, now, timezone);
  const days = daysBetween(from, to);
  return { from, to, beforeFrom: shiftDay(from, -days), beforeTo: shiftDay(from, -1) };
}
