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
              <th scope="col" className="px-3 py-2 font-medium">Item</th>
              <th scope="col" className="px-3 py-2 font-medium">Type</th>
              <th scope="col" className="px-3 py-2 font-medium">Status</th>
              <th scope="col" className="px-3 py-2 font-medium">Payment</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <OrderGroup key={row.code} row={row} open={row.code === openCode} onOpen={onOpen} />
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

/**
 * One order, expanded into a row per item. The order-level cells (code, time,
 * customer, type, status, payment, total) use rowSpan so they appear once per
 * order; the Item column carries each line on its own row. With no items yet
 * (rare edge case) a single row is still rendered, so staff can still open the
 * drawer. Every <tr> is clickable and opens the same drawer.
 */
function OrderGroup({ row, open, onOpen }: { row: AdminOrderRow; open: boolean; onOpen: (code: string) => void }) {
  const items = row.items.length > 0 ? row.items : [{ name: "—", qty: 0 }];
  const span = items.length;
  const rowClass = `cursor-pointer border-t border-border hover:bg-muted/40 ${open ? "bg-muted/60" : ""}`;
  const merged = "px-3 py-2 align-top";

  return (
    <>
      {items.map((item, index) => (
        <tr
          key={`${row.code}-${index}`}
          className={rowClass + (index === 0 ? "" : " [&>td]:border-t-0")}
          onClick={() => onOpen(row.code)}
          aria-selected={open}
        >
          {index === 0 && (
            <td className={merged} rowSpan={span}>
              <button type="button" className="font-medium underline-offset-4 hover:underline focus-visible:underline" onClick={() => onOpen(row.code)}>
                {row.code}
              </button>
              <span className="block text-xs text-muted-foreground">
                {row.itemCount} {row.itemCount === 1 ? "line" : "lines"}
              </span>
            </td>
          )}
          {index === 0 && (
            <td className={`${merged} whitespace-nowrap`} rowSpan={span}>
              {whenWords(row.placedAt ?? row.createdAt)}
            </td>
          )}
          {index === 0 && (
            <td className={merged} rowSpan={span}>
              {row.customerName}
              <span className="block text-xs text-muted-foreground">··· {row.phoneTail}</span>
            </td>
          )}
          {/* One cell per item, repeated as needed. */}
          <td className="px-3 py-2">
            {item.qty > 0 ? <span className="tabular-nums text-muted-foreground">{item.qty}×</span> : null} {item.name}
          </td>
          {index === 0 && (
            <td className={merged} rowSpan={span}>
              {row.type === "DELIVERY" ? "Delivery" : row.type === "DINE_IN" ? "Dine-in" : "Pickup"}
              {row.type === "DINE_IN" && row.tableNumber !== null ? (
                <span className="block text-xs font-medium text-foreground">Table {row.tableNumber}</span>
              ) : null}
              {row.riderName === null ? null : <span className="block text-xs text-muted-foreground">{row.riderName}</span>}
            </td>
          )}
          {index === 0 && (
            <td className={merged} rowSpan={span}>
              <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[row.status]}`}>{STATUS_WORDS[row.status]}</span>
            </td>
          )}
          {index === 0 && (
            <td className={merged} rowSpan={span}>
              {PAYMENT_WORDS[row.paymentStatus]}
              <span className="block text-xs text-muted-foreground">{METHOD_WORDS[row.paymentMethod]}</span>
            </td>
          )}
          {index === 0 && (
            <td className={`${merged} text-right tabular-nums`} rowSpan={span}>
              {formatRs(row.totalPaisa)}
            </td>
          )}
        </tr>
      ))}
    </>
  );
}
