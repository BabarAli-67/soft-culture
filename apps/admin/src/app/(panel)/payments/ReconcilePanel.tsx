"use client";

import { ONLINE_PAYMENT_METHODS, type Reconciliation, type ReconciliationDetail } from "@sc/shared";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { money } from "../dashboard/Figures";
import { METHOD_WORDS } from "../orders/labels";

/** The biggest file worth sending in one go. Past this, it goes month by month. */
const MOST_BYTES = 3_000_000;

/**
 * Reading in the file a payment company gives you, and seeing what did not
 * line up.
 *
 * The file goes to the server to be read, so the result is kept and the same
 * file is never counted twice. Nothing here changes a payment: this is a
 * comparison, and anything that disagrees is for a person to look at.
 */
export function ReconcilePanel({ imports, reload }: { imports: Reconciliation[]; reload: () => void }) {
  const { authAsk } = useSession();
  const picker = useRef<HTMLInputElement>(null);
  const [provider, setProvider] = useState<(typeof ONLINE_PAYMENT_METHODS)[number]>("JAZZCASH");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<ReconciliationDetail | null>(null);

  const upload = async (file: File) => {
    setProblem(null);
    if (file.size > MOST_BYTES) {
      setProblem("That file is too big to send in one go. Split it by month.");
      return;
    }
    setBusy(true);
    try {
      const csv = await file.text();
      const answer = await authAsk<ReconciliationDetail>("/admin/finance/reconciliations", {
        method: "POST",
        body: { provider, filename: file.name, csv },
      });
      setResult(answer);
      reload();
    } catch (error) {
      setProblem(words(error, "That file could not be read."));
    } finally {
      setBusy(false);
      if (picker.current !== null) picker.current.value = "";
    }
  };

  const look = async (id: string) => {
    setProblem(null);
    try {
      setResult(await authAsk<ReconciliationDetail>(`/admin/finance/reconciliations/${id}`));
    } catch (error) {
      setProblem(words(error, "That import could not be read."));
    }
  };

  return (
    <section aria-labelledby="reconcile-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="reconcile-heading" className="text-sm font-medium">
        The payment company&rsquo;s own file
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Each row is matched to one of our payments by its transaction id. Nothing about a payment is changed.
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="provider">Which company</Label>
          <select
            id="provider"
            value={provider}
            onChange={(event) => setProvider(event.target.value as typeof provider)}
            className="mt-1 h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            {ONLINE_PAYMENT_METHODS.map((one) => (
              <option key={one} value={one}>
                {METHOD_WORDS[one]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="statement">Their file, as a CSV</Label>
          <input
            id="statement"
            ref={picker}
            type="file"
            accept=".csv,text/csv,text/plain"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file !== undefined) void upload(file);
            }}
            className="mt-1 block text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
          />
        </div>
        {busy ? <p className="text-sm text-muted-foreground">Reading it…</p> : null}
      </div>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      {imports.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No file has been read in yet.</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">File</th>
              <th className="py-2 font-medium">Rows</th>
              <th className="py-2 font-medium">Matched</th>
              <th className="py-2 font-medium">Not found</th>
              <th className="py-2 font-medium">Disagree</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {imports.map((one) => (
              <tr key={one.id} className="border-t border-border">
                <td className="py-2">
                  {one.filename}
                  <span className="block text-xs text-muted-foreground">
                    {METHOD_WORDS[one.provider]} · {new Date(one.createdAt).toLocaleString("en-PK")}
                  </span>
                </td>
                <td className="py-2 tabular-nums">{one.rowCount}</td>
                <td className="py-2 tabular-nums text-emerald-600 dark:text-emerald-400">{one.matched}</td>
                <td className="py-2 tabular-nums">{one.unmatched === 0 ? "—" : one.unmatched}</td>
                <td className="py-2 tabular-nums">
                  {one.disagreeing === 0 ? "—" : <span className="text-destructive">{one.disagreeing}</span>}
                </td>
                <td className="py-2 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => void look(one.id)}>
                    Look
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {result === null ? null : (
        <div className="mt-4 rounded-md border border-border p-4">
          <div className="flex items-start justify-between gap-4">
            <h3 className="text-sm font-medium">{result.reconciliation.filename}</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setResult(null)}>
              Close
            </Button>
          </div>

          {result.problems.length === 0 ? (
            <p className="mt-2 text-sm text-emerald-600 dark:text-emerald-400">
              Every row in that file matched one of our payments.
            </p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 font-medium">Their id</th>
                  <th className="py-2 font-medium">They say</th>
                  <th className="py-2 font-medium">We say</th>
                  <th className="py-2 font-medium">Order</th>
                  <th className="py-2 font-medium">What is wrong</th>
                </tr>
              </thead>
              <tbody>
                {result.problems.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="py-2 font-mono text-xs">{row.providerTxnId}</td>
                    <td className="py-2 tabular-nums">{money(row.amountPaisa)}</td>
                    <td className="py-2 tabular-nums">{row.oursPaisa === null ? "—" : money(row.oursPaisa)}</td>
                    <td className="py-2">{row.orderCode ?? "—"}</td>
                    <td className="py-2 text-xs text-muted-foreground">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
