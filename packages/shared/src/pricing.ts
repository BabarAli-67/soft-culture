import { DomainError } from "./errors.js";
import { addPaisa, assertAmount, basisPointsOf, MoneyError } from "./money.js";

export const MAX_QTY_PER_LINE = 20;

/**
 * SINGLE and STEPPER take one option. A stepper is an ordered choice, such as
 * Single, Double or Triple shot: selections are a set of option ids, so they
 * cannot say "the same option three times". MULTI takes between `min` and `max`.
 */
export const ADD_ON_GROUP_TYPES = ["SINGLE", "MULTI", "STEPPER"] as const;
export type AddOnGroupType = (typeof ADD_ON_GROUP_TYPES)[number];

export interface PricedOption {
  id: string;
  pricePaisa: number;
  isAvailable: boolean;
}

export interface PricedGroup {
  id: string;
  type: AddOnGroupType;
  /** Fewest options once the customer picks any. Zero is still allowed unless `required`. */
  min: number;
  max: number;
  required: boolean;
  options: readonly PricedOption[];
}

export interface PricedProduct {
  basePricePaisa: number;
  groups: readonly PricedGroup[];
}

/** One reason a selection cannot be ordered. The UI turns it into a message beside the group. */
export type SelectionProblem =
  | { code: "DUPLICATE_OPTION" | "UNKNOWN_OPTION"; optionId: string }
  | { code: "OPTION_UNAVAILABLE"; groupId: string; optionId: string }
  | { code: "GROUP_REQUIRED" | "TOO_FEW_OPTIONS" | "TOO_MANY_OPTIONS"; groupId: string };

export type PricingErrorCode = "INVALID_SELECTION" | "INVALID_QTY";

export class PricingError extends DomainError<PricingErrorCode> {
  override readonly name = "PricingError";
  readonly problems: readonly SelectionProblem[];

  constructor(code: PricingErrorCode, message: string, problems: readonly SelectionProblem[] = []) {
    super(code, message);
    this.problems = problems;
  }
}

/** Every problem with a selection, or an empty list when it can be ordered. */
export function checkSelection(product: PricedProduct, optionIds: readonly string[]): SelectionProblem[] {
  const problems: SelectionProblem[] = [];
  const selected = new Set<string>();
  for (const optionId of optionIds) {
    if (selected.has(optionId)) problems.push({ code: "DUPLICATE_OPTION", optionId });
    selected.add(optionId);
  }

  const known = new Set<string>();
  for (const group of product.groups) {
    const chosen = group.options.filter((option) => selected.has(option.id));
    for (const option of group.options) known.add(option.id);
    for (const option of chosen) {
      if (!option.isAvailable) problems.push({ code: "OPTION_UNAVAILABLE", groupId: group.id, optionId: option.id });
    }

    const max = group.type === "MULTI" ? group.max : 1;
    if (chosen.length > max) problems.push({ code: "TOO_MANY_OPTIONS", groupId: group.id });
    else if (chosen.length === 0 && group.required) problems.push({ code: "GROUP_REQUIRED", groupId: group.id });
    else if (chosen.length > 0 && chosen.length < group.min) problems.push({ code: "TOO_FEW_OPTIONS", groupId: group.id });
  }

  for (const optionId of selected) {
    if (!known.has(optionId)) problems.push({ code: "UNKNOWN_OPTION", optionId });
  }
  return problems;
}

/** Base price plus the selected add-ons, for one item. Throws if the selection is invalid. */
export function unitPrice(product: PricedProduct, optionIds: readonly string[]): number {
  const problems = checkSelection(product, optionIds);
  if (problems.length > 0) {
    throw new PricingError("INVALID_SELECTION", problems.map((problem) => problem.code).join(", "), problems);
  }
  const options = product.groups.flatMap((group) => group.options).filter((option) => optionIds.includes(option.id));
  return addPaisa([product.basePricePaisa, ...options.map((option) => option.pricePaisa)]);
}

/** (base + add-ons) × quantity. */
export function linePrice(product: PricedProduct, optionIds: readonly string[], qty: number): number {
  if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
    throw new PricingError("INVALID_QTY", `Quantity must be 1 to ${MAX_QTY_PER_LINE}, got ${qty}`);
  }
  const total = unitPrice(product, optionIds) * qty;
  assertAmount(total);
  return total;
}

export interface OrderTotals {
  subtotalPaisa: number;
  discountPaisa: number;
  deliveryFeePaisa: number;
  taxPaisa: number;
  totalPaisa: number;
}

/** Lines − discount + delivery + tax. Tax applies to everything before it, delivery included. */
export function orderTotals(input: {
  linePaisa: readonly number[];
  discountPaisa: number;
  deliveryFeePaisa: number;
  taxBps: number;
}): OrderTotals {
  const { linePaisa, discountPaisa, deliveryFeePaisa, taxBps } = input;
  const subtotalPaisa = addPaisa(linePaisa);
  assertAmount(discountPaisa);
  if (discountPaisa > subtotalPaisa) {
    throw new MoneyError("DISCOUNT_TOO_LARGE", `Discount ${discountPaisa} is more than the subtotal ${subtotalPaisa}`);
  }
  const beforeTax = addPaisa([subtotalPaisa - discountPaisa, deliveryFeePaisa]);
  const taxPaisa = basisPointsOf(beforeTax, taxBps);
  return { subtotalPaisa, discountPaisa, deliveryFeePaisa, taxPaisa, totalPaisa: addPaisa([beforeTax, taxPaisa]) };
}
