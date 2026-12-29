"use client";

import type { Movement, Movements, StockRow } from "@sc/shared";
import { MOVE_WORDS, UNIT_WORDS } from "@sc/shared";
import { useState } from "react";
import { useRead } from "@/lib/catalogue";

const when = (at: string): string =>
  new Date(at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** One line of the story: what moved, which way, and what it left behind. */
function Row({ row }: { row: Movement }) {
  const sign = row.amount < 0 ? "" : "+";
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
      <div>
        <span className="font-medium">{row.materialName}</span>
        <span className="ml-2 text-muted-foreground">{MOVE_WORDS[row.move].toLowerCase()}</span>
        {row.orderCode === null ? null : (
          <span className="ml-2 text-muted-foreground">
            on {row.orderCode}
            {row.itemName === null ? "" : ` · ${row.itemName}`}
          </span>
        )}
        {row.note === null || row.note === "" ? null : <span className="ml-2 text-muted-foreground">· {row.note}</span>}
      </div>
      <div className="text-right text-muted-foreground">
        <span className={row.amount < 0 ? "font-medium text-destructive" : "font-medium text-foreground"}>
          {sign}
          {row.amount} {UNIT_WORDS[row.unit]}
        </span>
        <span className="ml-3">left {row.onHandAfter}</span>
        <span className="ml-3">{when(row.at)}</span>
        {row.by === null ? <span className="ml-3">by the till</span> : <span className="ml-3">{row.by}</span>}
      </div>
    </li>
  );
}

/**
 * Every change to the store room, newest first. Nothing here can be edited or
 * deleted: a mistake is put right by writing another line, never by rubbing one out.
 */
export function LedgerPanel({ materials }: { materials: readonly StockRow[] }) {
  const [materialId, setMaterialId] = useState("");
  const [pages, setPages] = useState<Movement[]>([]);
  const [before, setBefore] = useState<string | null>(null);

  const path = `/admin/inventory/movements?take=25${materialId === "" ? "" : `&materialId=${materialId}`}${before === null ? "" : `&before=${encodeURIComponent(before)}`}`;
  const page = useRead<Movements>(path, "The ledger could not be read.");

  // The first page replaces what is on screen; "show more" adds to it.
  const shown = before === null ? (page.value?.rows ?? []) : [...pages, ...(page.value?.rows ?? [])];

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Every change</h2>
          <p className="mt-1 text-sm text-muted-foreground">Nothing here is ever edited. A mistake is put right with another line.</p>
        </div>
        <div>
          <label htmlFor="ledger-material" className="mr-2 text-sm">
            Material
          </label>
          <select
            id="ledger-material"
            value={materialId}
            onChange={(event) => {
              setPages([]);
              setBefore(null);
              setMaterialId(event.target.value);
            }}
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
          >
            <option value="">All of them</option>
            {materials.map((row) => (
              <option key={row.materialId} value={row.materialId}>
                {row.name}
              </option>
            ))}
          </select>
        </div>
      </header>

      {page.error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {page.error}
        </p>
      )}

      <ul className="mt-4 divide-y rounded-lg border">
        {shown.length === 0 && !page.loading ? <li className="px-4 py-6 text-sm text-muted-foreground">Nothing has moved yet.</li> : null}
        {shown.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>

      {page.value?.nextBefore == null ? null : (
        <button
          type="button"
          className="mt-3 text-sm underline"
          onClick={() => {
            setPages(shown);
            setBefore(page.value?.nextBefore ?? null);
          }}
        >
          Show more
        </button>
      )}
    </section>
  );
}
