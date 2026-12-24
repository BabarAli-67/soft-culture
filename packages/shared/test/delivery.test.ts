import { describe, expect, test } from "vitest";
import { deliveryFee, isInRange, rupees } from "../src/index.js";

const settings = { ratePaisa: rupees(50), maxRadiusKm: 8 };
const code = (value: string) => expect.objectContaining({ name: "DeliveryError", code: value });

describe("AC-1.4-1 fee at Rs 50 per started km", () => {
  test.each([
    [0, 0],
    [0.1, 50],
    [3, 150],
    [3.4, 200],
    [8, 400],
  ])("%d km costs Rs %i", (km, fee) => expect(deliveryFee(km, 0, settings)).toBe(rupees(fee)));

  test("no tolerance: 3.0000001 km is a fourth started kilometre", () => expect(deliveryFee(3.0000001, 0, settings)).toBe(rupees(200)));

  test("whole metres divided by 1000 never spill into the next kilometre", () => {
    const anywhere = { ...settings, maxRadiusKm: 1_000 };
    for (let metres = 0; metres <= 1_000_000; metres += 1_000) {
      expect(deliveryFee(metres / 1_000, 0, anywhere)).toBe(metres * 5);
    }
  });
});

describe("AC-1.4-1 range", () => {
  test("the edge of the radius is in range, just past it is not", () => {
    expect(isInRange(8, settings)).toBe(true);
    expect(isInRange(8.0001, settings)).toBe(false);
  });

  test("an address out of range never gets a fee, even when delivery would be free", () => {
    expect(() => deliveryFee(8.0001, 0, settings)).toThrow(code("OUT_OF_RANGE"));
    expect(() => deliveryFee(8.0001, rupees(9_999), { ...settings, freeOverPaisa: 0 })).toThrow(code("OUT_OF_RANGE"));
  });

  test.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("refuses a distance of %s", (km) =>
    expect(() => deliveryFee(km, 0, settings)).toThrow(code("INVALID_DISTANCE")),
  );
});

test("the minimum fee applies until the distance costs more", () => {
  const withMinimum = { ...settings, minFeePaisa: rupees(120) };
  expect(deliveryFee(0, 0, withMinimum)).toBe(rupees(120));
  expect(deliveryFee(2, 0, withMinimum)).toBe(rupees(120));
  expect(deliveryFee(3, 0, withMinimum)).toBe(rupees(150));
});

test("delivery is free from the threshold itself, minimum fee included", () => {
  const free = { ...settings, minFeePaisa: rupees(120), freeOverPaisa: rupees(2_000) };
  expect(deliveryFee(3, rupees(2_000) - 1, free)).toBe(rupees(150));
  expect(deliveryFee(3, rupees(2_000), free)).toBe(0);
  expect(deliveryFee(3, rupees(9_999), { ...free, freeOverPaisa: null })).toBe(rupees(150));
});
