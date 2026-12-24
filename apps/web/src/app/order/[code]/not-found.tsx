import Link from "next/link";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";

export default function OrderNotFound() {
  return (
    <>
      <SiteHeader />
      <main className="min-h-[70vh] bg-crema px-5 pt-28 pb-24 text-center text-ink">
        <h1 className="display text-big">That is not an order number.</h1>
        <p className="mt-4 text-lg text-ink/70">They look like SC-7K2M9X. Check it for a typo.</p>
        <Link href="/menu" className="btn btn-primary mt-8">
          See the menu
        </Link>
      </main>
      <SiteFooter />
    </>
  );
}
