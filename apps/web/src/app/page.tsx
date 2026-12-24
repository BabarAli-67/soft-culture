import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { HeroSequence } from "@/components/sections/hero/HeroSequence";
import { PourEditorial } from "@/components/sections/pour/PourEditorial";
import { PressMoment } from "@/components/sections/press/PressMoment";
import { ProductShowcase } from "@/components/sections/products/ProductShowcase";

/**
 * Home — the landing experience.
 *  01 Hero film      250-frame scroll-scrubbed canvas → WebGL liquid pour hand-off
 *  02 The Pour Edit  pinned, layered editorial cards
 *  03 Pressed        emblem-into-wordmark press moment
 *  04 The Menu       featured products + single Checkout CTA
 *     Footer
 */
export default function HomePage() {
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
    </>
  );
}
