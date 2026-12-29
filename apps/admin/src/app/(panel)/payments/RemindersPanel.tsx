"use client";

import type { ReminderList } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

/**
 * Bills due in the next three days, and ones already late.
 *
 * These are written when they become true and kept until somebody reads them,
 * so nothing is missed between one visit and the next.  will send the
 * same reminders as a message; until then this is where they are read.
 */
export function RemindersPanel({ list, saved }: { list: ReminderList; saved: (next: ReminderList) => void }) {
  const { authAsk } = useSession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const mark = async (path: string) => {
    setBusy(true);
    setProblem(null);
    try {
      saved(await authAsk<ReminderList>(path, { method: "POST", body: {} }));
    } catch (error) {
      setProblem(words(error, "That could not be marked as seen."));
    } finally {
      setBusy(false);
    }
  };

  if (list.reminders.length === 0) {
    return (
      <section aria-labelledby="reminders-heading" className="rounded-lg border border-border bg-card p-4">
        <h2 id="reminders-heading" className="text-sm font-medium">
          What needs paying
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">Nothing is due in the next few days.</p>
      </section>
    );
  }

  return (
    <section aria-labelledby="reminders-heading" className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reminders-heading" className="text-sm font-medium">
          What needs paying
          {list.unread === 0 ? null : (
            <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-xs text-destructive-foreground">{list.unread} new</span>
          )}
        </h2>
        {list.unread === 0 ? null : (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void mark("/admin/finance/reminders/read")}>
            Mark all as seen
          </Button>
        )}
      </div>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      <ul className="mt-3 space-y-2">
        {list.reminders.map((one) => (
          <li
            key={one.id}
            className={cn(
              "flex items-start justify-between gap-3 rounded-md border p-3 text-sm",
              one.kind === "OVERDUE" ? "border-destructive/40 bg-destructive/5" : "border-border",
              one.readAt === null ? "" : "opacity-60",
            )}
          >
            <span>
              {one.body}
              <span className="block text-xs text-muted-foreground">
                {one.kind === "OVERDUE" ? "Late" : "Coming up"}
                {one.readAt === null ? "" : " · seen"}
              </span>
            </span>
            {one.readAt === null ? (
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void mark(`/admin/finance/reminders/${one.id}/read`)}>
                Seen
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
