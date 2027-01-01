import { checkoutOptionsResponseSchema } from "@sc/shared";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { OrderTypePopup } from "@/components/OrderTypePopup";
import { HeroSequence } from "@/components/sections/hero/HeroSequence";
import { PourEditorial } from "@/components/sections/pour/PourEditorial";
import { PressMoment } from "@/components/sections/press/PressMoment";
import { ProductShowcase } from "@/components/sections/products/ProductShowcase";
import { apiGet } from "@/lib/api";

const FRESH = { revalidate: 0, tags: [] };

/**
 * Home — the landing experience.
 *  01 Hero film      250-frame scroll-scrubbed canvas → WebGL liquid pour hand-off
 *  02 The Pour Edit  pinned, layered editorial cards
 *  03 Pressed        emblem-into-wordmark press moment
 *  04 The Menu       featured products + single Checkout CTA
 *     Footer
 */
export default async function HomePage() {
  const options = await apiGet("/orders/options", checkoutOptionsResponseSchema, { cache: FRESH }).catch(() => null);
  return (
    <>
      <SiteHeader />
      <main>
        <HeroSequence />
        <PourEditorial />
        <PressMoment />
        <ProductShowcase />
      </main>
      <SiteFooter />
      <OrderTypePopup tableCount={options?.tableCount ?? 0} hasDelivery={options?.delivery !== null && options?.delivery !== undefined} />
    </>
  );
}
