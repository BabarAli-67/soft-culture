"use client";

import type { CashUp } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { money } from "../dashboard/Figures";

/** Counted less expected, said in words rather than a bare minus sign. */
function Difference({ paisa }: { paisa: number }) {
  if (paisa === 0) return <span className="text-emerald-600 dark:text-emerald-400">Matches</span>;
  const short = paisa < 0;
  return (
    <span className={short ? "text-destructive" : "text-amber-600 dark:text-amber-400"}>
      {money(Math.abs(paisa))} {short ? "missing" : "over"}
    </span>
  );
}

/**
 * The daily cash count: what the till should hold against what was in it.
 *
 * The expected figure is never typed and never sent up — the server works it
 * out from the orders themselves, so a day cannot be closed against a number
 * somebody wished were true.
 */
export function CashUpPanel({ days, reload }: { days: CashUp[]; reload: () => void }) {
  const { authAsk } = useSession();
  const [counting, setCounting] = useState<string | null>(null);
  const [counted, setCounted] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const open = (day: CashUp) => {
    setCounting(day.onDay);
    setCounted(rupees(day.expectedPaisa));
    setReason("");
    setProblem(null);
  };

  const countedPaisa = paisaOf(counting === null ? "0" : counted || "0");
  const expectedPaisa = days.find((day) => day.onDay === counting)?.expectedPaisa ?? 0;
  const difference = countedPaisa - expectedPaisa;

  const close = async () => {
    if (counting === null) return;
    setBusy(true);
    setProblem(null);
    try {
      await authAsk<CashUp>("/admin/finance/cash-ups", {
        method: "POST",
        body: {
          onDay: counting,
          countedPaisa,
          ...(difference === 0 ? {} : { reason: reason.trim() }),
        },
      });
      setCounting(null);
      reload();
    } catch (error) {
      setProblem(words(error, "The day could not be closed."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="cash-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="cash-heading" className="text-sm font-medium">
        The daily cash count
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        What the till should hold, against what was counted. A difference has to say why.
      </p>

      {days.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">No cash has come in these last two weeks.</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="py-2 font-medium">Day</th>
              <th className="py-2 font-medium">Should hold</th>
              <th className="py-2 font-medium">Counted</th>
              <th className="py-2 font-medium">Difference</th>
              <th className="py-2 font-medium">Why</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.onDay} className="border-t border-border align-top">
                <td className="py-2">
                  {day.onDay}
                  <span className="block text-xs text-muted-foreground">
                    {day.orders} cash {day.orders === 1 ? "order" : "orders"}
                  </span>
                </td>
                <td className="py-2 tabular-nums">{money(day.expectedPaisa)}</td>
                <td className="py-2 tabular-nums">{day.countedPaisa === null ? "—" : money(day.countedPaisa)}</td>
                <td className="py-2 tabular-nums">
                  {day.differencePaisa === null ? "—" : <Difference paisa={day.differencePaisa} />}
                </td>
                <td className="py-2 text-xs text-muted-foreground">{day.reason ?? "—"}</td>
                <td className="py-2 text-right">
                  {day.state === "CLOSED" ? (
                    <span className="text-xs text-muted-foreground">
                      Counted by {day.countedBy ?? "somebody"}
                    </span>
                  ) : (
                    <Button type="button" variant="outline" size="sm" onClick={() => open(day)}>
                      Count it
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {counting === null ? null : (
        <div className="mt-4 rounded-md border border-border p-4">
          <h3 className="text-sm font-medium">Counting {counting}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            The till should hold {money(expectedPaisa)}.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="counted">What was in the till, in rupees</Label>
              <Input
                id="counted"
                inputMode="decimal"
                value={counted}
                onChange={(event) => setCounted(event.target.value)}
                className="mt-1"
              />
            </div>
            <div className="self-end text-sm">
              <Difference paisa={difference} />
            </div>
          </div>

          {difference === 0 ? null : (
            <div className="mt-3">
              <Label htmlFor="reason">Why they do not match</Label>
              <Input
                id="reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="A rider took change and did not return it"
                className="mt-1"
              />
            </div>
          )}

          {problem === null ? null : (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {problem}
            </p>
          )}

          <div className="mt-4 flex gap-2">
            <Button type="button" onClick={() => void close()} disabled={busy || (difference !== 0 && reason.trim().length < 3)}>
              {busy ? "Closing…" : "Close the day"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setCounting(null)}>
              Leave it
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
