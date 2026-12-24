import { DomainError } from "./errors.js";
import { assertAmount } from "./money.js";

export type DeliveryErrorCode = "INVALID_DISTANCE" | "OUT_OF_RANGE";

export class DeliveryError extends DomainError<DeliveryErrorCode> {
  override readonly name = "DeliveryError";
}

export interface DeliverySettings {
  ratePaisa: number;
  maxRadiusKm: number;
  minFeePaisa?: number | null;
  freeOverPaisa?: number | null;
}

function assertDistance(km: number): void {
  if (!Number.isFinite(km) || km < 0) throw new DeliveryError("INVALID_DISTANCE", `Expected a distance in km, got ${km}`);
}

/** The edge of the radius is in range. */
export function isInRange(distanceKm: number, settings: Pick<DeliverySettings, "maxRadiusKm">): boolean {
  assertDistance(distanceKm);
  return distanceKm <= settings.maxRadiusKm;
}

/**
 * Every started kilometre is charged, with no tolerance: 3 km is 3, and
 * 3.0000001 km is 4. Convert a map provider's whole metres with `metres / 1000`,
 * which is exact for round kilometres, and do not add up distances first.
 *
 * The minimum fee applies at any distance. An order at or above `freeOverPaisa`
 * pays nothing, even with a minimum fee.
 */
export function deliveryFee(distanceKm: number, subtotalPaisa: number, settings: DeliverySettings): number {
  if (!isInRange(distanceKm, settings)) {
    throw new DeliveryError("OUT_OF_RANGE", `${distanceKm} km is beyond the ${settings.maxRadiusKm} km delivery radius`);
  }
  assertAmount(subtotalPaisa);
  if (settings.freeOverPaisa != null && subtotalPaisa >= settings.freeOverPaisa) return 0;

  const fee = Math.max(settings.minFeePaisa ?? 0, Math.ceil(distanceKm) * settings.ratePaisa);
  assertAmount(fee);
  return fee;
}
