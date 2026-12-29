"use client";

import type { AuditList, StaffRow } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useRead } from "@/lib/catalogue";

const when = (iso: string) => new Date(iso).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });

/** Dots into words: "settings.brand_changed" reads as "settings · brand changed". */
const plainly = (action: string) => action.replace(/\./g, " · ").replace(/_/g, " ");

/**
 * What staff have done, newest first. Paged by the moment of the last row, so a
 * busy day cannot make a page repeat itself.
 */
export function HistoryPanel({ staff }: { staff: readonly StaffRow[] }) {
  const [who, setWho] = useState("");
  const [what, setWhat] = useState("");
  const [before, setBefore] = useState<string | null>(null);

  const ask = new URLSearchParams({ take: "25" });
  if (who !== "") ask.set("staffId", who);
  if (what !== "") ask.set("action", what);
  if (before !== null) ask.set("before", before);

  const { value, error, loading } = useRead<AuditList>(`/admin/staff/history?${ask.toString()}`, "The history could not be read.");

  const narrow = (job: () => void) => {
    setBefore(null);
    job();
  };

  return (
    <section aria-labelledby="history-heading" className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <h2 id="history-heading" className="text-sm font-medium">
          What staff have done
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="history-who" className="sr-only">
            Whose actions
          </label>
          <select
            id="history-who"
            value={who}
            onChange={(event) => narrow(() => setWho(event.target.value))}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Everybody</option>
            {staff.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
          <label htmlFor="history-what" className="sr-only">
            What kind of action
          </label>
          <select
            id="history-what"
            value={what}
            onChange={(event) => narrow(() => setWhat(event.target.value))}
            className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
          >
            <option value="">Everything</option>
            <option value="auth">Signing in</option>
            <option value="order">Orders</option>
            <option value="inventory">The store room</option>
            <option value="catalogue">The menu</option>
            <option value="settings">Settings</option>
            <option value="staff">Staff</option>
          </select>
        </div>
      </div>

      {error === null ? (
        <>
          {value === null ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">{loading ? "Reading the history…" : "Nothing yet."}</p>
          ) : value.rows.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Nothing matches.</p>
          ) : (
            <ul className="divide-y divide-border">
              {value.rows.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <span>
                    <span className="font-medium">{plainly(row.action)}</span>
                    <span className="ml-2 text-muted-foreground">
                      {row.entity}
                      {row.entityId === null ? "" : ` ${row.entityId.slice(0, 8)}`}
                    </span>
                  </span>
                  <span className="text-muted-foreground">
                    {row.by ?? "Nobody signed in"} · {when(row.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {value?.nextBefore == null ? null : (
            <div className="border-t border-border px-4 py-3">
              <Button type="button" variant="outline" onClick={() => setBefore(value.nextBefore)} disabled={loading}>
                {loading ? "Reading…" : "Older still"}
              </Button>
            </div>
          )}
        </>
      ) : (
        <p role="alert" className="px-4 py-6 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
