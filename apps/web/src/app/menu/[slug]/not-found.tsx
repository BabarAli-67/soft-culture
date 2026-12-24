import Link from "next/link";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";

/** A drink we no longer pour, or a mistyped link. Either way, here is the menu. */
export default function ProductNotFound() {
  return (
    <>
      <SiteHeader />
      <main id="top" className="grid min-h-[70vh] place-items-center bg-crema px-5 pt-28 pb-20 text-center text-ink">
        <div>
          <p className="eyebrow text-bark">Not on the menu</p>
          <h1 className="display mt-4 text-big">We don&apos;t pour that one.</h1>
          <p className="mx-auto mt-4 max-w-md text-lg text-ink/70">
            It may have been a seasonal drink, or the link may have a typo in it. Everything we pour today is one tap away.
          </p>
          <Link href="/menu" className="btn btn-primary mt-8">
            See the full menu
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
