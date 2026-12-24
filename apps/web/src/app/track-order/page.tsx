import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SITE } from "@/content/site";
import { FLAGS } from "@/lib/flags";
import { TrackForm } from "./TrackForm";

export const metadata: Metadata = { title: `Track your order — ${SITE.name}`, robots: { index: false } };

export default function TrackOrderPage() {
  // The header only links to pages whose flag is on, so the page itself agrees.
  if (!FLAGS.trackOrder) notFound();

  return (
    <>
      <SiteHeader />
      <main className="min-h-[70vh] bg-crema pt-28 pb-24 text-ink">
        <div className="mx-auto max-w-2xl px-5 sm:px-10">
          <p className="eyebrow text-bark">Track your order</p>
          <h1 className="display mt-2 text-big">Where is my coffee?</h1>
          <p className="mt-4 max-w-md text-lg">
            Put in your order number and the mobile number you ordered with, and we will show you how it is getting on.
          </p>
          <TrackForm />
          <p className="mt-10 text-ink/80">
            Lost your order number?{" "}
            <a href={SITE.support.href} className="font-bold underline underline-offset-4">
              {SITE.support.label}
            </a>
            .
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
