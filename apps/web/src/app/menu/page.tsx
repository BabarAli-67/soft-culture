import type { Metadata } from "next";
import Link from "next/link";
import { SITE } from "@/content/site";
import { getMenu } from "@/lib/api";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ProductCard } from "@/components/sections/products/ProductCard";
import { CategoryRail } from "./CategoryRail";
import { FavouritesRow } from "./FavouritesRow";
import { MenuControls } from "./MenuControls";
import { MenuJsonLd } from "./MenuJsonLd";
import { applyFilters, countProducts, NO_FILTERS, readFilters } from "./filters";

/** Absolute addresses for the structured data, which cannot use relative ones. */
const menuUrl = () => new URL("/menu", process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").href;

type Search = Record<string, string | string[] | undefined>;

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `The full menu — ${SITE.name}`,
    description:
      "Every drink Soft Culture pours — coffee, iced coffee, teas, mocktails and energizers — with prices in rupees and what is pouring today.",
    // The filters are a view of one page, not pages of their own.
    alternates: { canonical: "/menu" },
    openGraph: { title: "The Soft Culture menu", description: "Everything we pour, with today's prices.", type: "website" },
  };
}

/**
 * The full menu. Rendered on the server so every drink is in the page source,
 * and so a filtered link opens on exactly what it promises.
 */
export default async function MenuPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const menu = await getMenu().catch(() => null);
  const filters = menu ? readFilters(params, menu) : NO_FILTERS;
  const sections = menu ? applyFilters(menu, filters) : [];
  const found = countProducts(sections);

  return (
    <>
      <SiteHeader />
      <main id="top" className="bg-crema pt-28 pb-24 text-ink">
        <div className="px-5 sm:px-10 lg:px-16">
          <header className="mx-auto max-w-6xl">
            <p className="eyebrow mb-6 text-bark">The full menu</p>
            {/* Plain markup, not StampText: this heading is the page's largest
                paint, and it should not wait for the animation bundle. */}
            <h1 className="display text-giant">
              <span className="block">Everything</span>
              <span className="block">
                <span className="text-mocha">we</span> <span className="serif-accent text-bark">pour.</span>
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink/70">
              Made to order, one cup at a time. Prices are in rupees and include every bean we can get our hands on.
            </p>
          </header>

          <div className="mx-auto max-w-6xl">
            {menu ? <MenuControls filters={filters} found={found} /> : null}
          </div>
        </div>

        {/* The home page's header and footer both link here with #menu. */}
        {menu && sections.length > 0 ? (
          <div id="menu" className="mx-auto mt-8 max-w-6xl px-5 sm:px-10 lg:px-16">
            <FavouritesRow />
            <CategoryRail sections={sections} current={filters.cat} />

            <div className="mt-14">
              {sections.map((section) => (
                <section
                  key={section.id}
                  id={`sec-${section.slug}`}
                  aria-labelledby={`cat-${section.slug}`}
                  className="mb-20 scroll-mt-40"
                >
                  <h2 id={`cat-${section.slug}`} className="display text-big">
                    {section.name}
                  </h2>
                  <ul className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
                    {section.products.map((product, index) => (
                      <li key={product.id} className="contents">
                        <ProductCard product={product} index={index} animate={false} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        ) : (
          <div id="menu" className="mx-auto mt-16 max-w-xl px-5 text-center">
            <p className="text-2xl font-bold">{menu ? "Nothing matches that — yet." : "The menu is being rewritten."}</p>
            <p className="mt-3 text-ink/65">
              {menu
                ? "Try a different word, or clear the filters to see everything we pour."
                : "We could not reach the kitchen just now. Give it a moment and refresh."}
            </p>
            {menu ? (
              <Link href="/menu" className="btn btn-primary mt-8">
                Show the whole menu
              </Link>
            ) : null}
          </div>
        )}
      </main>
      <SiteFooter />
      {menu ? <MenuJsonLd menu={menu} url={menuUrl()} /> : null}
    </>
  );
}
