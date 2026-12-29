import type { OrderSettingsSnapshot } from "@sc/shared";

/** The settings columns an order keeps a copy of. */
export interface SnapshotSource {
  taxBps: number;
  deliveryRatePaisa: bigint;
  minDeliveryFeePaisa: bigint | null;
  freeDeliveryOverPaisa: bigint | null;
  codCapPaisa: bigint;
  codOtpRequired: boolean;
  prepTargetMinutes: number;
  currency: string;
  timezone: string;
  brandName: string | null;
}

/** What `orders.settingsSnapshot` is selected for. Keep the two in step. */
export const SNAPSHOT_COLUMNS = {
  taxBps: true,
  deliveryRatePaisa: true,
  minDeliveryFeePaisa: true,
  freeDeliveryOverPaisa: true,
  codCapPaisa: true,
  codOtpRequired: true,
  prepTargetMinutes: true,
  currency: true,
  timezone: true,
  brandName: true,
} as const;

/**
 * The rules an order is placed under, as plain JSON. Written once, at placement,
 * and never looked up again: an old order is always read back with its own tax
 * rate, delivery charge and cash limit, whatever the shop changed afterwards.
 */
export function snapshotOf(settings: SnapshotSource): OrderSettingsSnapshot {
  return {
    taxBps: settings.taxBps,
    deliveryRatePaisa: Number(settings.deliveryRatePaisa),
    minDeliveryFeePaisa: settings.minDeliveryFeePaisa === null ? null : Number(settings.minDeliveryFeePaisa),
    freeDeliveryOverPaisa: settings.freeDeliveryOverPaisa === null ? null : Number(settings.freeDeliveryOverPaisa),
    codCapPaisa: Number(settings.codCapPaisa),
    codOtpRequired: settings.codOtpRequired,
    prepTargetMinutes: settings.prepTargetMinutes,
    currency: settings.currency,
    timezone: settings.timezone,
    brandName: settings.brandName,
  };
}
