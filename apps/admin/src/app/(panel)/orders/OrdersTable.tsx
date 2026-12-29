"use client";

import type { AdminOrderListResponse, AdminOrderRow } from "@sc/shared";
import { formatRs } from "@sc/shared";
import { Button } from "@/components/ui/button";
import { METHOD_WORDS, PAYMENT_WORDS, STATUS_TONE, STATUS_WORDS, whenWords } from "./labels";

/** The table itself. A row is a button, so it opens with the keyboard too. */
export function OrdersTable({
  page,
  loading,
  openCode,
  onOpen,
  onPage,
}: {
  page: AdminOrderListResponse;
  loading: boolean;
  openCode: string | null;
  onOpen: (code: string) => void;
  onPage: (page: number) => void;
}) {
  if (page.rows.length === 0) {
    return <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">No orders match what you asked for.</p>;
  }

  const first = (page.page - 1) * page.pageSize + 1;
  const last = Math.min(page.page * page.pageSize, page.total);

  return (
    <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Orders, newest first</caption>
          <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Order</th>
              <th scope="col" className="px-3 py-2 font-medium">When</th>
              <th scope="col" className="px-3 py-2 font-medium">Customer</th>
              <th scope="col" className="px-3 py-2 font-medium">Type</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Payment</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <Row key={row.code} row={row} open={row.code === openCode} onOpen={onOpen} />
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex items-center justify-between gap-4 text-sm text-muted-foreground">
        <p aria-live="polite">
          {first}–{last} of {page.total}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>
            Previous
          </Button>
          <span>
            Page {page.page} of {Math.max(page.totalPages, 1)}
          </span>
          <Button variant="outline" size="sm" disabled={page.page >= page.totalPages} onClick={() => onPage(page.page + 1)}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}

function Row({ row, open, onOpen }: { row: AdminOrderRow; open: boolean; onOpen: (code: string) => void }) {
  return (
    <tr
      className={`cursor-pointer border-t border-border hover:bg-muted/40 ${open ? "bg-muted/60" : ""}`}
      onClick={() => onOpen(row.code)}
      aria-selected={open}
    >
      <td className="px-3 py-2">
        <button type="button" className="font-medium underline-offset-4 hover:underline focus-visible:underline" onClick={() => onOpen(row.code)}>
          {row.code}
        </button>
        <span className="block text-xs text-muted-foreground">
          {row.itemCount} {row.itemCount === 1 ? "line" : "lines"}
        </span>
      </td>
      <td className="px-3 py-2 whitespace-nowrap">{whenWords(row.placedAt ?? row.createdAt)}</td>
      <td className="px-3 py-2">
        {row.customerName}
        <span className="block text-xs text-muted-foreground">··· {row.phoneTail}</span>
      </td>
      <td className="px-3 py-2">
        {row.type === "DELIVERY" ? "Delivery" : "Pickup"}
        {row.riderName === null ? null : <span className="block text-xs text-muted-foreground">{row.riderName}</span>}
      </td>
      <td className="px-3 py-2">
        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[row.status]}`}>{STATUS_WORDS[row.status]}</span>
      </td>
      <td className="px-3 py-2">
        {PAYMENT_WORDS[row.paymentStatus]}
        <span className="block text-xs text-muted-foreground">{METHOD_WORDS[row.paymentMethod]}</span>
      </td>
      <td className="px-3 py-2 text-right tabular-nums">{formatRs(row.totalPaisa)}</td>
    </tr>
  );
}
