import { rupees } from "@sc/shared";
import type { AddOnGroupType, Temperature } from "../generated/prisma/enums.js";

/**
 * The first menu and shop settings. Every price is a placeholder until the client
 * signs off docs/data/price-sheet.csv, so keep that file in step with this one.
 *
 * The eight products from the old static catalogue are converted at Rs 277 per
 * dollar (22 December 2026) and rounded to Rs 10. The other seven are invented.
 */

// Karachi, DHA Phase 5 — placeholder coordinates so the delivery area has a
// centre the moment the shop opens. Edit in Branches once the real address is in.
export const BRANCH = { slug: "main", name: "Soft Culture", lat: 24.8015, lng: 67.0466 };

/** Placeholders for decisions D-08 (radius), D-09 (cash on delivery) and D-10 (tax). */
export const SETTINGS = {
  maxRadiusKm: 10,
  taxBps: 0,
  codCapPaisa: rupees(10_000),
  codOtpRequired: false,
  prepTargetMinutes: 15,
};

/** The placeholder hours in the site footer. 1 is Monday. */
export const HOURS = [1, 2, 3, 4, 5, 6, 7].map((weekday) =>
  weekday <= 5 ? { weekday, opensAt: "07:00", closesAt: "19:00" } : { weekday, opensAt: "08:00", closesAt: "20:00" },
);

type SeedGroup = {
  name: string;
  type: AddOnGroupType;
  min: number;
  max: number;
  required: boolean;
  options: { name: string; pricePaisa: number }[];
};

const free = (...names: string[]) => names.map((name) => ({ name, pricePaisa: 0 }));

export const ADD_ON_GROUPS = [
  {
    name: "Milk",
    type: "SINGLE",
    min: 1,
    max: 1,
    required: true,
    options: [...free("Regular"), { name: "Almond", pricePaisa: rupees(220) }, { name: "Oat", pricePaisa: rupees(220) }],
  },
  {
    name: "Shots",
    type: "SINGLE",
    min: 1,
    max: 1,
    required: true,
    options: [...free("Single"), { name: "Double", pricePaisa: rupees(280) }],
  },
  {
    name: "Syrups",
    type: "MULTI",
    min: 0,
    max: 2,
    required: false,
    options: [
      { name: "Vanilla", pricePaisa: rupees(170) },
      { name: "Caramel", pricePaisa: rupees(170) },
    ],
  },
  {
    name: "Sugar level",
    type: "SINGLE",
    min: 0,
    max: 1,
    required: false,
    options: free("No sugar", "Less sugar", "Regular sugar", "Extra sugar"),
  },
  {
    name: "Ice level",
    type: "SINGLE",
    min: 0,
    max: 1,
    required: false,
    options: free("No ice", "Less ice", "Regular ice"),
  },
] as const satisfies readonly SeedGroup[];

type SeedProduct = {
  slug: string;
  name: string;
  description: string;
  pricePaisa: number;
  tags?: string[];
  temperature: Temperature;
  caffeine: boolean;
  imageUrl: string;
  addOns: (typeof ADD_ON_GROUPS)[number]["name"][];
};

export const CATEGORIES: { slug: string; name: string; products: SeedProduct[] }[] = [
  {
    slug: "coffee",
    name: "Coffee",
    products: [
      {
        slug: "velvet-house-blend",
        name: "Velvet House Blend",
        description: "Whole beans, 250 g. Milk chocolate, toffee and hazelnut.",
        pricePaisa: rupees(4_990),
        tags: ["Bestseller"],
        temperature: "HOT",
        caffeine: true,
        imageUrl: "/images/product-house-blend.jpg",
        addOns: [],
      },
      {
        slug: "soft-serve-affogato",
        name: "Soft Serve Affogato",
        description: "Espresso over vanilla soft serve, with sea-salt caramel.",
        pricePaisa: rupees(1_940),
        tags: ["Signature"],
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-affogato.jpg",
        addOns: ["Shots"],
      },
      {
        slug: "guji-natural",
        name: "Guji Natural, Ethiopia",
        description: "Single-origin whole beans, 250 g. Blueberry, jasmine and cacao nib.",
        pricePaisa: rupees(6_650),
        tags: ["Limited"],
        temperature: "HOT",
        caffeine: true,
        imageUrl: "/images/product-single-origin.jpg",
        addOns: [],
      },
    ],
  },
  {
    slug: "iced-coffee",
    name: "Iced Coffee",
    products: [
      {
        slug: "iced-spanish-latte",
        name: "Iced Spanish Latte",
        description: "Espresso, milk and condensed milk with a little cinnamon. 16 oz.",
        pricePaisa: rupees(1_800),
        tags: ["House favourite"],
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-spanish-latte.jpg",
        addOns: ["Milk", "Shots", "Syrups", "Sugar level", "Ice level"],
      },
      {
        slug: "18-hour-cold-brew",
        name: "18-Hour Cold Brew",
        description: "Slow-steeped and served black. Dark cherry and molasses. 12 oz.",
        pricePaisa: rupees(1_520),
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-cold-brew.jpg",
        addOns: ["Syrups", "Sugar level", "Ice level"],
      },
      {
        slug: "iced-caramel-latte",
        name: "Iced Caramel Latte",
        description: "Espresso and cold milk over ice with caramel. 16 oz.",
        pricePaisa: rupees(1_800),
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/pour-cream.jpg",
        addOns: ["Milk", "Shots", "Syrups", "Sugar level", "Ice level"],
      },
    ],
  },
  {
    slug: "teas",
    name: "Teas",
    products: [
      {
        slug: "matcha-cloud",
        name: "Ceremonial Matcha Cloud",
        description: "Uji matcha and milk over ice under vanilla foam. 16 oz.",
        pricePaisa: rupees(1_870),
        tags: ["New"],
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-matcha.jpg",
        addOns: ["Milk", "Syrups", "Sugar level", "Ice level"],
      },
      {
        slug: "iced-matcha",
        name: "Iced Matcha",
        description: "Whisked matcha over ice, without milk. 12 oz.",
        pricePaisa: rupees(1_520),
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/pour-matcha.jpg",
        addOns: ["Syrups", "Sugar level", "Ice level"],
      },
      {
        slug: "karak-chai",
        name: "Karak Chai",
        description: "Strong black tea simmered with milk and cardamom.",
        pricePaisa: rupees(1_110),
        temperature: "HOT",
        caffeine: true,
        imageUrl: "/images/product-spanish-latte.jpg",
        addOns: ["Milk", "Sugar level"],
      },
    ],
  },
  {
    slug: "mocktails",
    name: "Mocktails",
    products: [
      {
        slug: "hibiscus-berry-spritz",
        name: "Hibiscus Berry Spritz",
        description: "Hibiscus, raspberry and blood orange with a sparkle. 14 oz.",
        pricePaisa: rupees(1_660),
        temperature: "ICED",
        caffeine: false,
        imageUrl: "/images/product-hibiscus.jpg",
        addOns: ["Sugar level", "Ice level"],
      },
      {
        slug: "mint-margarita",
        name: "Mint Margarita",
        description: "Fresh mint and lime blended with ice. 14 oz.",
        pricePaisa: rupees(1_390),
        temperature: "ICED",
        caffeine: false,
        imageUrl: "/images/product-energizer.jpg",
        addOns: ["Sugar level", "Ice level"],
      },
      {
        slug: "pineapple-punch",
        name: "Pineapple Punch",
        description: "Pineapple, raspberry and lime over ice. 14 oz.",
        pricePaisa: rupees(1_520),
        temperature: "ICED",
        caffeine: false,
        imageUrl: "/images/product-hibiscus.jpg",
        addOns: ["Sugar level", "Ice level"],
      },
    ],
  },
  {
    slug: "energizer",
    name: "Energizer",
    products: [
      {
        slug: "yuzu-cold-energizer",
        name: "Yuzu Cold Energizer",
        description: "Yuzu and green coffee, sparkling. 12 oz, 80 mg caffeine.",
        pricePaisa: rupees(1_590),
        tags: ["Clean energy"],
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-energizer.jpg",
        addOns: ["Ice level"],
      },
      {
        slug: "lemon-cold-energizer",
        name: "Lemon Cold Energizer",
        description: "Lemon and green coffee, sparkling. 12 oz.",
        pricePaisa: rupees(1_590),
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-energizer.jpg",
        addOns: ["Ice level"],
      },
      {
        slug: "berry-cold-energizer",
        name: "Berry Cold Energizer",
        description: "Mixed berries and green coffee, sparkling. 12 oz.",
        pricePaisa: rupees(1_590),
        temperature: "ICED",
        caffeine: true,
        imageUrl: "/images/product-hibiscus.jpg",
        addOns: ["Ice level"],
      },
    ],
  },
];
