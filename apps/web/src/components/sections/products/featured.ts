import type { MenuResponse, Product } from "@sc/shared";

/** One tab of the preview: a category and the handful of drinks it leads with. */
export interface FeaturedCategory {
  id: string;
  slug: string;
  name: string;
  products: Product[];
}

/** At most this many cards a tab, so one row stays one row. */
const PER_TAB = 4;

/**
 * The featured few of each category, in the order the API sent them (sortOrder,
 * then id). A category with nothing featured is left out, so no tab is ever empty.
 */
export function featuredByCategory(menu: MenuResponse): FeaturedCategory[] {
  return menu.categories
    .map(({ id, slug, name, products }) => ({ id, slug, name, products: products.filter((p) => p.isFeatured).slice(0, PER_TAB) }))
    .filter((category) => category.products.length > 0);
}

/** What the section should show, and whether it is the freshest answer. */
export interface MenuToShow {
  categories: FeaturedCategory[];
  stale: boolean;
}

/**
 * Picks between what the API just said and what it last said. `fresh` is null
 * when the read failed; an empty menu is a real answer and is shown as one.
 */
export function latest(fresh: FeaturedCategory[] | null, remembered: FeaturedCategory[] | null): MenuToShow {
  if (fresh) return { categories: fresh, stale: false };
  return { categories: remembered ?? [], stale: remembered !== null };
}

/** A drink with a choice to make — size, milk, shots — cannot go straight in. */
export const needsChoosing = (product: Product): boolean => product.groups.some((group) => group.required);
