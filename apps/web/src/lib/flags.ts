import { isOn } from "./env";

/**
 * Which parts of the storefront exist yet. A page that has not been built must
 * stay off, because the header only links to routes whose flag is on (AC-2.3-4).
 * Turn one on in the sub-phase that adds the route, not before.
 */
export const FLAGS = {
  /** /blog and /blog/:slug — SC-5.6. */
  blog: isOn(process.env.NEXT_PUBLIC_FEATURE_BLOG),
  /** /contact — SC-5.6. */
  contact: isOn(process.env.NEXT_PUBLIC_FEATURE_CONTACT),
  /** /track-order and the live order page — SC-3.7. */
  trackOrder: isOn(process.env.NEXT_PUBLIC_FEATURE_TRACK_ORDER),
  /** Coupon field in the cart and checkout — SC-5.2. */
  coupons: isOn(process.env.NEXT_PUBLIC_FEATURE_COUPONS),
  /** /checkout and the cart's Checkout button — SC-3.3. */
  checkout: isOn(process.env.NEXT_PUBLIC_FEATURE_CHECKOUT),
  /** "Goes well with" suggestions — SC-5.4. */
  upsell: isOn(process.env.NEXT_PUBLIC_FEATURE_UPSELL),
} as const;

export type FlagName = keyof typeof FLAGS;
