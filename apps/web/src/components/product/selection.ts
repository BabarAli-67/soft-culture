import { addPaisa, checkSelection, linePrice, MAX_QTY_PER_LINE, type Product, type SelectionProblem } from "@sc/shared";

export const MAX_QTY = MAX_QTY_PER_LINE;
export const MAX_NOTE = 140;

/** Option ids the customer has chosen, in no particular order. */
export type Selection = readonly string[];

/** Nothing chosen. Required groups start empty on purpose, so the page asks. */
export const emptySelection = (): Selection => [];

const groupOf = (product: Product, optionId: string) => product.groups.find((g) => g.options.some((o) => o.id === optionId));

/**
 * Picking an option. A single-choice or stepper group holds one answer, so a
 * new pick replaces the old one; picking the same one again clears it. A
 * multi-choice group collects answers up to its maximum, and once it is full
 * the next pick is ignored rather than silently dropping someone's earlier one.
 */
export function toggleOption(product: Product, selection: Selection, optionId: string): Selection {
  const group = groupOf(product, optionId);
  if (!group) return selection;
  if (selection.includes(optionId)) return selection.filter((id) => id !== optionId);

  if (group.type === "MULTI") {
    const inGroup = selection.filter((id) => group.options.some((o) => o.id === id));
    if (inGroup.length >= group.max) return selection;
    return [...selection, optionId];
  }
  const others = selection.filter((id) => !group.options.some((o) => o.id === id));
  return [...others, optionId];
}

/** The option this single-choice or stepper group currently holds, if any. */
export const chosenIn = (group: Product["groups"][number], selection: Selection): string | undefined =>
  group.options.find((option) => selection.includes(option.id))?.id;

export interface LivePrice {
  /** What the line comes to right now, shown while the customer is still choosing. */
  totalPaisa: number;
  /** Empty when the line can be ordered. */
  problems: readonly SelectionProblem[];
  canOrder: boolean;
}

/**
 * The price to show and whether it can be added. A complete selection is priced
 * by `linePrice` in @sc/shared, which is the authority. An incomplete one has no
 * orderable price, so the running total is the same sum of base and chosen
 * add-ons — what the customer has picked so far.
 */
export function livePrice(product: Product, selection: Selection, qty: number): LivePrice {
  const problems = checkSelection(product, [...selection]);
  const sound = Number.isInteger(qty) && qty >= 1 && qty <= MAX_QTY;
  if (problems.length === 0 && sound) {
    return { totalPaisa: linePrice(product, [...selection], qty), problems, canOrder: !product.soldOut };
  }
  const chosen = product.groups.flatMap((group) => group.options).filter((option) => selection.includes(option.id));
  const unit = addPaisa([product.basePricePaisa, ...chosen.map((option) => option.pricePaisa)]);
  return { totalPaisa: unit * Math.min(Math.max(1, Math.trunc(qty) || 1), MAX_QTY), problems, canOrder: false };
}

/** Which groups still need an answer, for the message beside each one. */
export function missingGroups(problems: readonly SelectionProblem[]): Set<string> {
  const ids = new Set<string>();
  for (const problem of problems) {
    if (problem.code === "GROUP_REQUIRED" || problem.code === "TOO_FEW_OPTIONS") ids.add(problem.groupId);
  }
  return ids;
}

/** A barista note as it will be sent: trimmed, and never longer than the limit. */
export const tidyNote = (note: string): string => note.trim().slice(0, MAX_NOTE);
