/**
 * Phase 1: static catalogue. In Phase 2 this module is replaced by a typed
 * fetch from the commerce backend — components only depend on `Product`.
 */

export const CATEGORIES = ["Coffee", "Iced Coffee", "Teas", "Mocktails", "Energizer"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Product = {
  id: string;
  name: string;
  category: Category;
  /** price in minor units (cents) to avoid float maths later */
  price: number;
  size: string;
  notes: string[];
  tag?: string;
  image: { src: string; alt: string };
  /** tint used behind the photo while it loads + for the hover glow */
  tint: string;
};

export const CURRENCY = { code: "USD", locale: "en-US" } as const;

export const formatPrice = (cents: number) =>
  new Intl.NumberFormat(CURRENCY.locale, {
    style: "currency",
    currency: CURRENCY.code,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);

export const PRODUCTS: Product[] = [
  {
    id: "velvet-house-blend",
    name: "Velvet House Blend",
    category: "Coffee",
    price: 1800,
    size: "Whole bean · 250 g",
    notes: ["Milk chocolate", "Toffee", "Hazelnut"],
    tag: "Bestseller",
    image: { src: "/images/product-house-blend.jpg", alt: "Kraft bag of Velvet House Blend coffee beans" },
    tint: "#c9a77d",
  },
  {
    id: "iced-spanish-latte",
    name: "Iced Spanish Latte",
    category: "Iced Coffee",
    price: 650,
    size: "16 oz · double shot",
    notes: ["Condensed milk", "Cinnamon", "Silky"],
    tag: "House favourite",
    image: { src: "/images/product-spanish-latte.jpg", alt: "Iced Spanish latte marbling in a tall glass" },
    tint: "#7a5236",
  },
  {
    id: "matcha-cloud",
    name: "Ceremonial Matcha Cloud",
    category: "Teas",
    price: 675,
    size: "16 oz · oat milk",
    notes: ["Uji matcha", "Vanilla foam", "Grassy-sweet"],
    tag: "New",
    image: { src: "/images/product-matcha.jpg", alt: "Layered iced matcha latte with a black straw" },
    tint: "#5f7a45",
  },
  {
    id: "soft-serve-affogato",
    name: "Soft Serve Affogato",
    category: "Coffee",
    price: 700,
    size: "Cup · single shot",
    notes: ["Vanilla soft serve", "Espresso", "Sea-salt caramel"],
    tag: "Signature",
    image: { src: "/images/product-affogato.jpg", alt: "Espresso poured over a swirl of vanilla soft serve" },
    tint: "#b78457",
  },
  {
    id: "18-hour-cold-brew",
    name: "18-Hour Cold Brew",
    category: "Iced Coffee",
    price: 550,
    size: "12 oz · black",
    notes: ["Dark cherry", "Molasses", "Clean finish"],
    image: { src: "/images/product-cold-brew.jpg", alt: "Cold brew coffee over ice on a caramel backdrop" },
    tint: "#9c6a2f",
  },
  {
    id: "hibiscus-berry-spritz",
    name: "Hibiscus Berry Spritz",
    category: "Mocktails",
    price: 600,
    size: "14 oz · zero proof",
    notes: ["Hibiscus", "Raspberry", "Blood orange"],
    image: { src: "/images/product-hibiscus.jpg", alt: "Pink hibiscus spritz with an orange wheel" },
    tint: "#c0575a",
  },
  {
    id: "yuzu-cold-energizer",
    name: "Yuzu Cold Energizer",
    category: "Energizer",
    price: 575,
    size: "12 oz · 80 mg caffeine",
    notes: ["Yuzu", "Green coffee", "Sparkling"],
    tag: "Clean energy",
    image: { src: "/images/product-energizer.jpg", alt: "Sparkling yuzu energizer with lemon over ice" },
    tint: "#a8a05a",
  },
  {
    id: "guji-natural",
    name: "Guji Natural, Ethiopia",
    category: "Coffee",
    price: 2400,
    size: "Single origin · 250 g",
    notes: ["Blueberry", "Jasmine", "Cacao nib"],
    tag: "Limited",
    image: { src: "/images/product-single-origin.jpg", alt: "Open bag of single-origin Ethiopian coffee beans" },
    tint: "#8a5a3a",
  },
];
