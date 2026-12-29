import { describe, expect, it } from "vitest";
import { type MaterialFacts, needsCostPaisa, needsOf, runningLow, shouldDeduct, shouldReverse, soldOut } from "../src/stock.js";

const facts = new Map<string, MaterialFacts>([
  ["beans", { name: "House beans", unit: "g", costPerUnitPaisa: 9 }],
  ["milk", { name: "Regular milk", unit: "ml", costPerUnitPaisa: 2 }],
  ["oat", { name: "Oat milk", unit: "ml", costPerUnitPaisa: 5 }],
  ["lid", { name: "Cup lids", unit: "pcs", costPerUnitPaisa: 1200 }],
]);

const latte = [
  { materialId: "beans", amount: 18 },
  { materialId: "milk", amount: 180 },
  { materialId: "lid", amount: 1 },
];

describe("needsOf", () => {
  it("adds up a plain latte", () => {
    const needs = needsOf({ qty: 1, recipe: latte, options: [] }, facts);
    expect(needs.map((need) => [need.materialId, need.amount])).toEqual([
      ["beans", 18],
      ["lid", 1],
      ["milk", 180],
    ]);
  });

  it("takes an almond-milk double-shot latte to the recipe plus what the add-ons change", () => {
    const needs = needsOf(
      {
        qty: 2,
        recipe: latte,
        options: [
          // Oat milk instead of regular.
          [
            { materialId: "milk", amount: -180 },
            { materialId: "oat", amount: 180 },
          ],
          // A double shot adds another 18 g of beans.
          [{ materialId: "beans", amount: 18 }],
        ],
      },
      facts,
    );
    expect(needs.map((need) => [need.materialId, need.perOne, need.amount])).toEqual([
      ["beans", 36, 72],
      ["lid", 1, 2],
      ["oat", 180, 360],
    ]);
  });

  it("leaves out a material the add-ons cancel out exactly", () => {
    const needs = needsOf({ qty: 1, recipe: [{ materialId: "milk", amount: 180 }], options: [[{ materialId: "milk", amount: -180 }]] }, facts);
    expect(needs).toEqual([]);
  });

  it("keeps an amount the add-ons turn negative, so the ledger still adds up", () => {
    const needs = needsOf({ qty: 1, recipe: [{ materialId: "milk", amount: 100 }], options: [[{ materialId: "milk", amount: -180 }]] }, facts);
    expect(needs[0]?.amount).toBe(-80);
  });

  it("ignores a material that is no longer there", () => {
    expect(needsOf({ qty: 1, recipe: [{ materialId: "gone", amount: 5 }], options: [] }, facts)).toEqual([]);
  });

  it("rounds pieces and keeps millilitres to three places", () => {
    const needs = needsOf({ qty: 3, recipe: [{ materialId: "milk", amount: 0.3333 }], options: [] }, facts);
    expect(needs[0]?.perOne).toBe(0.333);
    expect(needs[0]?.amount).toBe(0.999);
  });

  it("costs a line, rounding every material up", () => {
    const needs = needsOf({ qty: 1, recipe: latte, options: [] }, facts);
    // 18 g at 9 = 162, one lid at 1200, 180 ml at 2 = 360.
    expect(needsCostPaisa(needs)).toBe(1722);
  });

  it("takes a negative amount off the cost", () => {
    const needs = needsOf({ qty: 1, recipe: [{ materialId: "milk", amount: -10 }], options: [] }, facts);
    expect(needsCostPaisa(needs)).toBe(-20);
  });
});

describe("soldOut", () => {
  const needs = [
    { materialId: "beans", perOne: 18 },
    { materialId: "milk", perOne: 180 },
  ];

  it("is false while every material has a serving and the reserve", () => {
    expect(soldOut(needs, new Map([["beans", 100], ["milk", 1000]]), 10)).toBe(false);
  });

  it("is true once one material is below a serving plus the reserve", () => {
    expect(soldOut(needs, new Map([["beans", 19], ["milk", 1000]]), 10)).toBe(true);
  });

  it("is true for a material nobody has any of", () => {
    expect(soldOut(needs, new Map([["beans", 100]]), 0)).toBe(true);
  });

  it("is false for a drink with no recipe", () => {
    expect(soldOut([], new Map(), 10)).toBe(false);
  });

  it("ignores a material an add-on only ever puts back", () => {
    expect(soldOut([{ materialId: "milk", perOne: -180 }], new Map(), 10)).toBe(false);
  });
});

describe("runningLow", () => {
  it("warns at the level itself, not only below it", () => {
    expect(runningLow(2000, 2000)).toBe(true);
    expect(runningLow(2000.5, 2000)).toBe(false);
    expect(runningLow(-5, 0)).toBe(true);
  });
});

describe("when stock moves", () => {
  it("waits for the hand-over by default", () => {
    expect(shouldDeduct("ON_COMPLETED", "PREPARING")).toBe(false);
    expect(shouldDeduct("ON_COMPLETED", "READY")).toBe(false);
    expect(shouldDeduct("ON_COMPLETED", "DELIVERED")).toBe(true);
    expect(shouldDeduct("ON_COMPLETED", "PICKED_UP")).toBe(true);
  });

  it("goes as soon as the barista starts, when the shop asks for that", () => {
    expect(shouldDeduct("ON_PREPARING", "PLACED")).toBe(false);
    expect(shouldDeduct("ON_PREPARING", "PREPARING")).toBe(true);
    expect(shouldDeduct("ON_PREPARING", "OUT_FOR_DELIVERY")).toBe(true);
  });

  it("never goes for an order nobody has started", () => {
    expect(shouldDeduct("ON_PREPARING", "PENDING_PAYMENT")).toBe(false);
    expect(shouldDeduct("ON_COMPLETED", "CANCELLED")).toBe(false);
  });

  it("puts stock back when the sale goes away", () => {
    expect(shouldReverse("CANCELLED")).toBe(true);
    expect(shouldReverse("REFUNDED")).toBe(true);
    expect(shouldReverse("DELIVERED")).toBe(false);
  });
});
