import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { checkoutOptionsResponseSchema, ONLINE_PAYMENT_METHODS, type OnlinePaymentMethod, orderCodeSchema } from "@sc/shared";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SITE } from "@/content/site";
import { apiGet } from "@/lib/api";

/** Never from a cache: a way to pay can be switched off at any moment. */
const FRESH = { revalidate: 0, tags: [] };
import { OrderReceipt } from "./OrderReceipt";

export const metadata: Metadata = { title: `Your order — ${SITE.name}`, robots: { index: false } };

export default async function OrderPage({ params }: { params: Promise<{ code: string }> }) {
  const code = orderCodeSchema.safeParse((await params).code);
  if (!code.success) notFound();

  // Which ways to pay the shop has switched on, so a customer whose payment did not work
  // can try another one. Not knowing is no reason to hide the order.
  const options = await apiGet("/orders/options", checkoutOptionsResponseSchema, { cache: FRESH }).catch(() => null);
  const payWith = (options?.paymentMethods ?? []).filter((method): method is OnlinePaymentMethod =>
    ONLINE_PAYMENT_METHODS.includes(method as OnlinePaymentMethod),
  );

  return (
    <>
      <SiteHeader />
      <main className="min-h-[70vh] bg-crema pt-28 pb-24 text-ink">
        <div className="mx-auto max-w-2xl px-5 sm:px-10">
          <OrderReceipt code={code.data} shopAddress={SITE.visit.address} payWith={payWith} />
          <Link href="/menu" className="mt-8 inline-block py-2 font-bold underline underline-offset-4">
            Back to the menu
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
