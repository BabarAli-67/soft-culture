import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { checkoutOptionsResponseSchema } from "@sc/shared";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SITE } from "@/content/site";
import { apiGet, ASSUME_OPEN, getShopStatus } from "@/lib/api";
import { FLAGS } from "@/lib/flags";
import { CheckoutForm } from "./CheckoutForm";

export const metadata: Metadata = { title: `Checkout — ${SITE.name}`, robots: { index: false } };

/** Asked for on every visit: a payment method that was just switched off must not be offered. */
const FRESH = { revalidate: 0, tags: [] };

export default async function CheckoutPage() {
  if (!FLAGS.checkout) notFound();
  const [options, status] = await Promise.all([
    apiGet("/orders/options", checkoutOptionsResponseSchema, { cache: FRESH }).catch(() => null),
    getShopStatus().catch(() => ASSUME_OPEN),
  ]);

  return (
    <>
      <SiteHeader />
      <main className="bg-crema pt-28 pb-24 text-ink">
        <div className="mx-auto max-w-6xl px-5 sm:px-10">
          <h1 className="display mb-10 text-giant">Checkout</h1>
          {options ? (
            <CheckoutForm options={options} status={status} address={SITE.visit.address} hours={SITE.visit.hours} />
          ) : (
            <div className="py-6">
              <p className="text-2xl font-bold">We cannot reach the shop right now.</p>
              <p className="mt-3 text-ink/70">Your cart is safe. Give it a moment, then refresh this page.</p>
            </div>
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
