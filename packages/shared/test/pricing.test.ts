import { describe, expect, test } from "vitest";
import { checkSelection, formatRs, linePrice, orderTotals, type PricedGroup, type PricedProduct, rupees, unitPrice } from "../src/index.js";

const option = (id: string, price = 0, isAvailable = true) => ({ id, pricePaisa: rupees(price), isAvailable });

const milk: PricedGroup = {
  id: "milk",
  type: "SINGLE",
  min: 1,
  max: 1,
  required: true,
  options: [option("regular"), option("oat", 120), option("almond", 100, false)],
};

/** Blueprint §3.3, with a capped extras group added to exercise `min` and `max`. */
const latte: PricedProduct = {
  basePricePaisa: rupees(650),
  groups: [
    milk,
    { id: "shots", type: "STEPPER", min: 0, max: 1, required: false, options: [option("single"), option("double", 150)] },
    { id: "extras", type: "MULTI", min: 2, max: 3, required: false, options: [option("a", 10), option("b", 20), option("c", 30), option("d", 40)] },
  ],
};

describe("linePrice", () => {
  test("AC-1.4-2 base 650 + Oat 120 + Double 150 is 920, times 2 is Rs 1,840", () => {
    expect(unitPrice(latte, ["oat", "double"])).toBe(rupees(920));
    expect(formatRs(linePrice(latte, ["oat", "double"], 2))).toBe("Rs 1,840");
  });

  test("the order of the options does not matter", () =>
    expect(linePrice(latte, ["double", "oat"], 1)).toBe(linePrice(latte, ["oat", "double"], 1)));

  test("a product without add-ons costs its base price", () =>
    expect(linePrice({ basePricePaisa: rupees(500), groups: [] }, [], 3)).toBe(rupees(1_500)));

  test("takes 1 to 20", () => {
    expect(linePrice(latte, ["regular"], 1)).toBe(rupees(650));
    expect(linePrice(latte, ["regular"], 20)).toBe(rupees(13_000));
  });

  test.each([0, -1, 21, 1.5, Number.NaN])("AC-1.4-2 refuses a quantity of %s", (qty) =>
    expect(() => linePrice(latte, ["regular"], qty)).toThrow(expect.objectContaining({ name: "PricingError", code: "INVALID_QTY" })),
  );

  test("refuses an invalid selection and says what is wrong", () =>
    expect(() => linePrice(latte, ["double"], 1)).toThrow(
      expect.objectContaining({ code: "INVALID_SELECTION", problems: [{ code: "GROUP_REQUIRED", groupId: "milk" }] }),
    ));

  test("refuses a price that is not whole paisa", () =>
    expect(() => linePrice({ basePricePaisa: 0.5, groups: [] }, [], 1)).toThrow(expect.objectContaining({ code: "NOT_WHOLE_PAISA" })));
});

describe("checkSelection", () => {
  test.each([
    ["only the required group", ["regular"], []],
    ["an optional group at its minimum", ["regular", "a", "b"], []],
    ["an optional group at its maximum", ["regular", "a", "b", "c"], []],
    ["a missing required group", [], [{ code: "GROUP_REQUIRED", groupId: "milk" }]],
    ["two options in a single group", ["regular", "oat"], [{ code: "TOO_MANY_OPTIONS", groupId: "milk" }]],
    ["two options in a stepper", ["regular", "single", "double"], [{ code: "TOO_MANY_OPTIONS", groupId: "shots" }]],
    ["fewer than the minimum", ["regular", "a"], [{ code: "TOO_FEW_OPTIONS", groupId: "extras" }]],
    ["more than the maximum", ["regular", "a", "b", "c", "d"], [{ code: "TOO_MANY_OPTIONS", groupId: "extras" }]],
    ["an unavailable option", ["almond"], [{ code: "OPTION_UNAVAILABLE", groupId: "milk", optionId: "almond" }]],
    ["another product's option", ["regular", "size-xl"], [{ code: "UNKNOWN_OPTION", optionId: "size-xl" }]],
    ["a repeated option", ["regular", "regular"], [{ code: "DUPLICATE_OPTION", optionId: "regular" }]],
  ])("%s", (_, optionIds, problems) => expect(checkSelection(latte, optionIds)).toEqual(problems));

  test("reports every problem at once", () =>
    expect(checkSelection(latte, ["a", "nope"]).map((problem) => problem.code)).toEqual([
      "GROUP_REQUIRED",
      "TOO_FEW_OPTIONS",
      "UNKNOWN_OPTION",
    ]));

  test("a single group stays single even if its data allows more", () => {
    const product = { ...latte, groups: [{ ...milk, max: 5 }] };
    expect(checkSelection(product, ["regular", "oat"])).toEqual([{ code: "TOO_MANY_OPTIONS", groupId: "milk" }]);
  });
});

describe("orderTotals", () => {
  test("lines − discount + delivery + tax, with tax on delivery too", () =>
    expect(orderTotals({ linePaisa: [rupees(1_000), rupees(500)], discountPaisa: rupees(300), deliveryFeePaisa: rupees(200), taxBps: 1_600 })).toEqual({
      subtotalPaisa: rupees(1_500),
      discountPaisa: rupees(300),
      deliveryFeePaisa: rupees(200),
      taxPaisa: rupees(224),
      totalPaisa: rupees(1_624),
    }));

  test("a discount can cover the whole subtotal but not more", () => {
    const order = { linePaisa: [rupees(100)], deliveryFeePaisa: 0, taxBps: 0 };
    expect(orderTotals({ ...order, discountPaisa: rupees(100) }).totalPaisa).toBe(0);
    expect(() => orderTotals({ ...order, discountPaisa: rupees(101) })).toThrow(expect.objectContaining({ code: "DISCOUNT_TOO_LARGE" }));
    expect(() => orderTotals({ ...order, discountPaisa: -1 })).toThrow(expect.objectContaining({ code: "NEGATIVE_AMOUNT" }));
  });
});
