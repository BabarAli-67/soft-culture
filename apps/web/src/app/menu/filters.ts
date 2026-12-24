import type { MenuResponse, Product } from "@sc/shared";

/** The whole state of the page, as it travels in the address bar. */
export interface MenuFilters {
  /** A category slug to jump to, or "" for the whole menu. */
  cat: string;
  /** Free text, matched against the name, the description and the tags. */
  q: string;
  temp: "" | "HOT" | "ICED";
  /** "yes" is caffeinated, "no" is decaf. */
  caffeine: "" | "yes" | "no";
  /** One tag, exactly as the catalogue spells it. */
  tag: string;
}

export const NO_FILTERS: MenuFilters = { cat: "", q: "", temp: "", caffeine: "", tag: "" };

/** The tags the filter row offers. Any other tag still shows on the cards. */
export const FILTER_TAGS = ["Bestseller", "New"] as const;

const first = (value: string | string[] | undefined): string => (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();

const oneOf = <T extends string>(value: string, allowed: readonly T[]): "" | T =>
  (allowed as readonly string[]).includes(value) ? (value as T) : "";

/**
 * Reads the address bar. Anything unrecognised — a category that does not
 * exist, temp=warm — is dropped rather than shown as an empty page.
 */
export function readFilters(params: Record<string, string | string[] | undefined>, menu: MenuResponse): MenuFilters {
  const cat = first(params.cat).toLowerCase();
  const tag = first(params.tag);
  const known = new Set(menu.categories.map((category) => category.slug));
  const tags = new Set(menu.categories.flatMap((category) => category.products.flatMap((product) => product.tags)));
  return {
    cat: known.has(cat) ? cat : "",
    q: first(params.q).slice(0, 80),
    temp: oneOf(first(params.temp).toUpperCase(), ["HOT", "ICED"] as const),
    caffeine: oneOf(first(params.caffeine).toLowerCase(), ["yes", "no"] as const),
    tag: tags.has(tag) ? tag : "",
  };
}

/** Only the parts that differ from the default, so a plain /menu stays plain. */
export function toQuery(filters: MenuFilters): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `?${text}` : "";
}

const matches = (product: Product, { q, temp, caffeine, tag }: MenuFilters): boolean => {
  if (temp && product.temperature !== temp) return false;
  if (caffeine && product.caffeine !== (caffeine === "yes")) return false;
  if (tag && !product.tags.includes(tag)) return false;
  if (!q) return true;
  const haystack = `${product.name} ${product.description} ${product.tags.join(" ")}`.toLowerCase();
  // Every word must appear somewhere, so "iced matcha" finds the iced matcha.
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

export interface MenuSection {
  id: string;
  slug: string;
  name: string;
  products: Product[];
}

/**
 * The menu as the page shows it: every category that still has something in it
 * after the filters. `cat` is where the rail scrolls, not a filter, so the
 * whole menu stays on the page and stays searchable.
 */
export function applyFilters(menu: MenuResponse, filters: MenuFilters): MenuSection[] {
  return menu.categories
    .map(({ id, slug, name, products }) => ({ id, slug, name, products: products.filter((product) => matches(product, filters)) }))
    .filter((section) => section.products.length > 0);
}

export const countProducts = (sections: MenuSection[]): number =>
  sections.reduce((total, section) => total + section.products.length, 0);
