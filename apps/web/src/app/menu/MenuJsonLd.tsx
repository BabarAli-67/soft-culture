import type { MenuResponse } from "@sc/shared";
import { SITE } from "@/content/site";

/** Paisa to the decimal string schema.org expects: 499000 → "4990.00". */
const rupees = (paisa: number): string => (paisa / 100).toFixed(2);

/**
 * schema.org Menu for the whole catalogue, so search engines can list the
 * drinks and their prices. Built from the unfiltered menu: the filters are a
 * reader's view of the page, not a different menu.
 */
export function MenuJsonLd({ menu, url }: { menu: MenuResponse; url: string }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: `${SITE.name} menu`,
    description: SITE.description,
    url,
    inLanguage: "en",
    hasMenuSection: menu.categories.map((category) => ({
      "@type": "MenuSection",
      name: category.name,
      url: `${url}?cat=${category.slug}`,
      hasMenuItem: category.products.map((product) => ({
        "@type": "MenuItem",
        name: product.name,
        ...(product.description ? { description: product.description } : {}),
        image: new URL(product.imageUrl, url).href,
        offers: {
          "@type": "Offer",
          price: rupees(product.basePricePaisa),
          priceCurrency: "PKR",
          availability: product.soldOut ? "https://schema.org/SoldOut" : "https://schema.org/InStock",
          url: `${url}/${product.slug}`,
        },
      })),
    })),
  };

  return (
    <script
      type="application/ld+json"
      // The payload is our own catalogue, serialised here; < is escaped so it
      // can never close the script tag early.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replaceAll("<", "\\u003c") }}
    />
  );
}
