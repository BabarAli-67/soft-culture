"use client";

import { useEffect, useState } from "react";
import { saveOrderType, useOrderType } from "@/lib/order-type";

/** A small centered square card that comes up on first load and asks how the
 *  customer is ordering: Takeaway (pickup), Delivery, or Dine-in (with a table
 *  number). Once they pick, the answer is kept so it doesn't ask again.
 *
 *  Props:
 *   - tableCount: how many tables the shop has; zero hides the dine-in option.
 *   - hasDelivery: whether the shop delivers today.
 */
export function OrderTypePopup({ tableCount, hasDelivery }: { tableCount: number; hasDelivery: boolean }) {
  const saved = useOrderType();
  const [open, setOpen] = useState(false);
  const [showTableInput, setShowTableInput] = useState(false);
  const [table, setTable] = useState("");

  useEffect(() => {
    // Open after first client-side read only, so it doesn't flash during SSR.
    const id = window.setTimeout(() => setOpen(saved === null), 200);
    return () => window.clearTimeout(id);
    // Deliberately empty: the popup shows on first load only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!open || saved !== null) return null;

  const close = () => setOpen(false);

  const pick = (choice: "DELIVERY" | "PICKUP") => {
    saveOrderType({ type: choice });
    close();
  };

  const confirmTable = () => {
    const n = Number(table);
    if (!Number.isInteger(n) || n < 1 || n > tableCount) return;
    saveOrderType({ type: "DINE_IN", tableNumber: n });
    close();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-type-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/60 p-4"
    >
      <div className="w-full max-w-sm rounded-[1.6rem] bg-milk p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <h2 id="order-type-title" className="text-xl font-bold">How are you ordering?</h2>
          <button onClick={close} aria-label="Close" className="text-ink/60 hover:text-ink">×</button>
        </div>

        {!showTableInput ? (
          <>
            <p className="mt-1 text-sm text-ink/70">Pick one so the next step fits.</p>
            <div className="mt-5 grid grid-cols-1 gap-2">
              <button onClick={() => pick("PICKUP")} className="btn btn-outline">Takeaway</button>
              {hasDelivery ? (
                <button onClick={() => pick("DELIVERY")} className="btn btn-outline">Delivery</button>
              ) : null}
              {tableCount > 0 ? (
                <button onClick={() => setShowTableInput(true)} className="btn btn-primary">Dine-in</button>
              ) : null}
            </div>
            <p className="mt-4 text-center text-xs text-ink/60">You can change this at checkout.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink/70">Which table are you at?</p>
            <label htmlFor="sc-popup-table" className="sr-only">Table number</label>
            <input
              id="sc-popup-table"
              type="number"
              inputMode="numeric"
              min={1}
              max={tableCount}
              placeholder={`1–${tableCount}`}
              value={table}
              onChange={(event) => setTable(event.target.value)}
              className="mt-4 w-full rounded-md border border-ink/20 bg-white px-3 py-2 text-lg"
              autoFocus
            />
            <div className="mt-5 flex gap-2">
              <button onClick={() => setShowTableInput(false)} className="btn btn-outline flex-1">Back</button>
              <button onClick={confirmTable} disabled={!table} className="btn btn-primary flex-1">Continue</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
