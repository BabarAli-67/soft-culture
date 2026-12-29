/** How long the kitchen is telling customers to wait. 5. */

/** Anything longer was a ticket somebody forgot, not a drink that took that long. */
export const SENSIBLE_PREP_MINUTES = 180;

/** How many finished tickets the rolling average looks back over. */
export const PREP_SAMPLE_SIZE = 20;

export interface BusyInput {
  /** Tickets placed or being made: everything the kitchen still owes somebody. */
  openTickets: number;
  /** How long a drink has actually been taking lately. */
  averagePrepMinutes: number;
  /** How many people are making drinks at once. Never less than one. */
  activeStations: number;
  /** The shop's own promise, and the floor the answer never goes below. */
  prepTargetMinutes: number;
}

/**
 * Busy ETA = max(prep target, open tickets × average prep minutes ÷ stations).
 *
 * Rounded up, because telling somebody eleven minutes and taking twelve is
 * worse than saying twelve. The target is a floor: an empty kitchen still
 * takes as long as it takes to make the drink.
 */
export function busyEtaMinutes({ openTickets, averagePrepMinutes, activeStations, prepTargetMinutes }: BusyInput): number {
  const target = Math.max(0, Math.round(prepTargetMinutes));
  const tickets = Math.max(0, Math.floor(openTickets));
  const average = Math.max(0, averagePrepMinutes);
  const stations = Math.max(1, Math.floor(activeStations));
  if (!Number.isFinite(average)) return target;
  return Math.max(target, Math.ceil((tickets * average) / stations));
}

/**
 * How long drinks have been taking, from the most recent finished tickets.
 *
 * Minutes that make no sense are left out: a negative one means the clocks
 * disagree, and a very long one means somebody tapped Ready the next morning.
 * With nothing sensible to go on, the shop's target stands in.
 */
export function rollingPrepMinutes(recent: readonly number[], prepTargetMinutes: number): number {
  const usable = recent.filter((minutes) => Number.isFinite(minutes) && minutes >= 0 && minutes <= SENSIBLE_PREP_MINUTES).slice(0, PREP_SAMPLE_SIZE);
  if (usable.length === 0) return Math.max(0, prepTargetMinutes);
  return usable.reduce((total, minutes) => total + minutes, 0) / usable.length;
}
