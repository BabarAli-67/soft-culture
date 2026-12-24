import Link from "next/link";
import { StampText } from "@/components/motion/StampText";
import { getMenu } from "@/lib/api";
import { type FeaturedCategory, featuredByCategory, latest, type MenuToShow } from "./featured";
import { MenuErrorBoundary } from "./MenuErrorBoundary";
import { MenuTabs } from "./MenuTabs";
import { MenuUnavailable } from "./MenuUnavailable";

/**
 * The last of the menu the home page holds: a few featured drinks a category,
 * straight from /v1/menu. Browsing only — the cart drawer comes in SC-2.7.
 */

/**
 * The last menu this server rendered. If the API goes down between two visitors,
 * the second still sees the drinks the first saw, rather than an apology. It is
 * only this process's memory: a server that has just started has none, and the
 * answer is cached for a minute anyway, so this is the second line of defence.
 */
let lastGood: FeaturedCategory[] | null = null;

async function load(): Promise<MenuToShow> {
  // Never rethrow: the hero, the pour and the press do not depend on the API.
  const fresh = await getMenu()
    .then(featuredByCategory)
    .catch(() => null);
  if (fresh) lastGood = fresh;
  return latest(fresh, lastGood);
}

export async function ProductShowcase() {
  const { categories, stale } = await load();

  return (
    <section id="menu" aria-labelledby="menu-title" className="relative bg-crema pb-28 pt-28 text-ink lg:pt-40">
      <div className="mx-auto max-w-[96rem] px-5 sm:px-10 lg:px-16">
        <header className="grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-end">
          <div>
            <p className="eyebrow mb-6 text-bark">04 — The Menu</p>
            <StampText
              text="Choose your / *soft* _spot._"
              className="display text-giant"
              accentClassName="text-caramel"
              serifClassName="serif-accent text-bark"
            />
            <h2 id="menu-title" className="sr-only">
              The menu — choose your soft spot
            </h2>
          </div>
          <p className="max-w-md text-lg leading-relaxed text-ink/70">
            Roasted beans to take home and the bar&apos;s most-poured glasses. Everything is made to order — pick a
            category, or see everything we pour.
          </p>
        </header>

        <MenuErrorBoundary fallback={<MenuUnavailable />}>
          {categories.length > 0 ? <MenuTabs categories={categories} /> : <MenuUnavailable />}
        </MenuErrorBoundary>

        {categories.length > 0 && (
          <div className="mt-14 flex justify-center">
            <Link href="/menu" className="btn btn-ink h-12 px-7" title="See everything we pour">
              View Full Menu <span aria-hidden>→</span>
            </Link>
          </div>
        )}

        {stale && categories.length > 0 && (
          <p role="status" className="mt-4 text-center text-sm text-ink/50">
            Prices and availability may be a few minutes old.
          </p>
        )}
      </div>
    </section>
  );
}
