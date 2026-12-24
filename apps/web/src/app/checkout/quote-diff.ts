import type { CartQuoteResponse } from "@sc/shared";

export interface DiffRow {
  label: string;
  fromPaisa: number;
  toPaisa: number;
}

/** What moved between two quotes of the same cart. The total comes last. */
export function quoteDiff(before: CartQuoteResponse, after: CartQuoteResponse): DiffRow[] {
  const rows = [
    ...after.lines.map((line, index) => ({
      label: `${line.qty} × ${line.name}`,
      fromPaisa: before.lines[index]?.lineTotalPaisa ?? 0,
      toPaisa: line.lineTotalPaisa,
    })),
    { label: "Discount", fromPaisa: before.discountPaisa, toPaisa: after.discountPaisa },
    { label: "Delivery", fromPaisa: before.deliveryFeePaisa, toPaisa: after.deliveryFeePaisa },
    { label: "Tax", fromPaisa: before.taxPaisa, toPaisa: after.taxPaisa },
    { label: "Total", fromPaisa: before.totalPaisa, toPaisa: after.totalPaisa },
  ];
  return rows.filter((row) => row.fromPaisa !== row.toPaisa);
}
