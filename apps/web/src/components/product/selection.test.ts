import { linePrice, type Product } from "@sc/shared";
import { describe, expect, test } from "vitest";
import { chosenIn, emptySelection, livePrice, MAX_QTY, missingGroups, tidyNote, toggleOption } from "./selection";

const id = (n: number) => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, "0")}`;

const MILK = { regular: id(11), almond: id(12), oat: id(13) };
const SHOTS = { single: id(21), double: id(22) };
const SYRUP = { vanilla: id(31), caramel: id(32) };
const SUGAR = { none: id(41), half: id(42) };

/** A latte shaped like the seeded catalogue: one required single, one required
 *  stepper, one optional multi of two, and one free single. */
const latte: Product = {
  id: id(1),
  slug: "iced-spanish-latte",
  name: "Iced Spanish Latte",
  description: "",
  basePricePaisa: 65_000,
  tags: [],
  temperature: "ICED",
  caffeine: true,
  imageUrl: "/images/product-spanish-latte.jpg",
  isFeatured: true,
  soldOut: false,
  groups: [
    {
      id: id(101),
      name: "Milk",
      type: "SINGLE",
      min: 1,
      max: 1,
      required: true,
      options: [
        { id: MILK.regular, name: "Regular", pricePaisa: 0, isAvailable: true },
        { id: MILK.almond, name: "Almond", pricePaisa: 12_000, isAvailable: true },
        { id: MILK.oat, name: "Oat", pricePaisa: 15_000, isAvailable: false },
      ],
    },
    {
      id: id(102),
      name: "Shots",
      type: "STEPPER",
      min: 1,
      max: 1,
      required: true,
      options: [
        { id: SHOTS.single, name: "Single", pricePaisa: 0, isAvailable: true },
        { id: SHOTS.double, name: "Double", pricePaisa: 18_000, isAvailable: true },
      ],
    },
    {
      id: id(103),
      name: "Syrups",
      type: "MULTI",
      min: 0,
      max: 2,
      required: false,
      options: [
        { id: SYRUP.vanilla, name: "Vanilla", pricePaisa: 9_000, isAvailable: true },
        { id: SYRUP.caramel, name: "Caramel", pricePaisa: 9_000, isAvailable: true },
      ],
    },
    {
      id: id(104),
      name: "Sugar level",
      type: "SINGLE",
      min: 0,
      max: 1,
      required: false,
      options: [
        { id: SUGAR.none, name: "None", pricePaisa: 0, isAvailable: true },
        { id: SUGAR.half, name: "Half", pricePaisa: 0, isAvailable: true },
      ],
    },
  ],
};

const milkGroup = latte.groups[0]!;
const syrupGroup = latte.groups[2]!;

/** Twenty complete, orderable combinations: every one must match @sc/shared. */
const COMBINATIONS: { what: string; options: string[]; qty: number; expected: number }[] = [
  { what: "regular, single shot", options: [MILK.regular, SHOTS.single], qty: 1, expected: 65_000 },
  { what: "regular, double shot", options: [MILK.regular, SHOTS.double], qty: 1, expected: 83_000 },
  { what: "almond, single shot", options: [MILK.almond, SHOTS.single], qty: 1, expected: 77_000 },
  { what: "almond, double shot", options: [MILK.almond, SHOTS.double], qty: 1, expected: 95_000 },
  { what: "regular, single, vanilla", options: [MILK.regular, SHOTS.single, SYRUP.vanilla], qty: 1, expected: 74_000 },
  { what: "regular, single, caramel", options: [MILK.regular, SHOTS.single, SYRUP.caramel], qty: 1, expected: 74_000 },
  { what: "regular, single, both syrups", options: [MILK.regular, SHOTS.single, SYRUP.vanilla, SYRUP.caramel], qty: 1, expected: 83_000 },
  { what: "almond, double, both syrups", options: [MILK.almond, SHOTS.double, SYRUP.vanilla, SYRUP.caramel], qty: 1, expected: 113_000 },
  { what: "regular, single, no sugar", options: [MILK.regular, SHOTS.single, SUGAR.none], qty: 1, expected: 65_000 },
  { what: "regular, single, half sugar", options: [MILK.regular, SHOTS.single, SUGAR.half], qty: 1, expected: 65_000 },
  { what: "almond, double, vanilla, half sugar", options: [MILK.almond, SHOTS.double, SYRUP.vanilla, SUGAR.half], qty: 1, expected: 104_000 },
  { what: "two of the plainest", options: [MILK.regular, SHOTS.single], qty: 2, expected: 130_000 },
  { what: "three doubles", options: [MILK.regular, SHOTS.double], qty: 3, expected: 249_000 },
  { what: "four almond doubles", options: [MILK.almond, SHOTS.double], qty: 4, expected: 380_000 },
  { what: "five with vanilla", options: [MILK.regular, SHOTS.single, SYRUP.vanilla], qty: 5, expected: 370_000 },
  { what: "seven loaded", options: [MILK.almond, SHOTS.double, SYRUP.vanilla, SYRUP.caramel], qty: 7, expected: 791_000 },
  { what: "ten plain", options: [MILK.regular, SHOTS.single], qty: 10, expected: 650_000 },
  { what: "the largest line allowed", options: [MILK.almond, SHOTS.double, SYRUP.caramel], qty: MAX_QTY, expected: 2_080_000 },
  { what: "order of the ids does not matter", options: [SYRUP.caramel, SHOTS.double, MILK.almond], qty: 1, expected: 104_000 },
  { what: "every free choice at once", options: [MILK.regular, SHOTS.single, SUGAR.none], qty: 6, expected: 390_000 },
];

describe("AC-2.6-1 the price shown is the price @sc/shared charges", () => {
  test.each(COMBINATIONS)("$what × $qty", ({ options, qty, expected }) => {
    const live = livePrice(latte, options, qty);
    expect(live.totalPaisa, "matches the shared pricing rule").toBe(linePrice(latte, options, qty));
    expect(live.totalPaisa, "matches the figure worked out by hand").toBe(expected);
    expect(live.problems).toEqual([]);
    expect(live.canOrder).toBe(true);
  });

  test("all twenty are genuinely different orders", () => {
    const seen = new Set(COMBINATIONS.map((c) => `${[...c.options].sort().join()}|${c.qty}`));
    expect(seen.size).toBe(20);
  });
});

describe("an incomplete selection", () => {
  test("cannot be ordered, and says which group is waiting", () => {
    const live = livePrice(latte, [SYRUP.vanilla], 1);
    expect(live.canOrder).toBe(false);
    expect(live.totalPaisa, "the syrup already counts towards the running total").toBe(74_000);
    expect([...missingGroups(live.problems)]).toEqual([latte.groups[0]!.id, latte.groups[1]!.id]);
  });

  test("an unavailable option cannot be ordered", () => {
    const live = livePrice(latte, [MILK.oat, SHOTS.single], 1);
    expect(live.canOrder).toBe(false);
    expect(live.problems.map((p) => p.code)).toContain("OPTION_UNAVAILABLE");
  });

  test("a sold-out drink cannot be ordered even when the choices are complete", () => {
    const live = livePrice({ ...latte, soldOut: true }, [MILK.regular, SHOTS.single], 1);
    expect(live.problems).toEqual([]);
    expect(live.canOrder).toBe(false);
  });

  test("a quantity outside 1 to 20 is not orderable and the total stays sane", () => {
    for (const qty of [0, -3, 21, 1.5]) {
      const live = livePrice(latte, [MILK.regular, SHOTS.single], qty);
      expect(live.canOrder, `qty ${qty}`).toBe(false);
      expect(live.totalPaisa).toBeGreaterThanOrEqual(65_000);
    }
  });
});

describe("choosing", () => {
  test("a single-choice group holds one answer", () => {
    let s = toggleOption(latte, emptySelection(), MILK.regular);
    s = toggleOption(latte, s, MILK.almond);
    expect(s).toEqual([MILK.almond]);
    expect(chosenIn(milkGroup, s)).toBe(MILK.almond);
  });

  test("picking the same answer again clears it", () => {
    const s = toggleOption(latte, [MILK.almond], MILK.almond);
    expect(s).toEqual([]);
    expect(chosenIn(milkGroup, s)).toBeUndefined();
  });

  test("a multi-choice group collects up to its maximum and then ignores more", () => {
    let s = toggleOption(latte, emptySelection(), SYRUP.vanilla);
    s = toggleOption(latte, s, SYRUP.caramel);
    expect(s).toHaveLength(2);
    expect(chosenIn(syrupGroup, s)).toBe(SYRUP.vanilla);
    const full = toggleOption({ ...latte, groups: [{ ...syrupGroup, max: 1 }] }, [SYRUP.vanilla], SYRUP.caramel);
    expect(full, "a full group keeps what was already picked").toEqual([SYRUP.vanilla]);
  });

  test("an option from no group is ignored", () => {
    expect(toggleOption(latte, [MILK.regular], id(999))).toEqual([MILK.regular]);
  });
});

describe("the barista note", () => {
  test("is trimmed and capped at 140 characters", () => {
    expect(tidyNote("  extra hot  ")).toBe("extra hot");
    expect(tidyNote("x".repeat(200))).toHaveLength(140);
    expect(tidyNote("   ")).toBe("");
  });
});
