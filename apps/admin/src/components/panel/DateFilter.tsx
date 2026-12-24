"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isRangeKey, karachiDay, RANGE_LABELS, RANGES, type RangeKey, rangeDays } from "@/lib/dates";
import { cn } from "@/lib/utils";

/**
 * The date filter for the whole panel. It lives in the web address, so a page
 * can be reloaded or sent to someone else and still show the same days. Days
 * are Karachi days, whatever the laptop is set to.
 */
export function DateFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const fromId = useId();
  const toId = useId();

  const raw = params.get("range");
  const key: RangeKey = isRangeKey(raw) ? raw : "today";
  const today = karachiDay(new Date());
  const shown = rangeDays(key, new Date(), { from: params.get("from") ?? undefined, to: params.get("to") ?? undefined });

  const go = (next: URLSearchParams) => router.replace(`${pathname}?${next.toString()}`, { scroll: false });

  const pick = (chosen: RangeKey) => {
    const next = new URLSearchParams(params);
    next.set("range", chosen);
    if (chosen === "custom") {
      next.set("from", shown.from);
      next.set("to", shown.to);
    } else {
      next.delete("from");
      next.delete("to");
    }
    go(next);
  };

  const setDay = (which: "from" | "to", value: string) => {
    const next = new URLSearchParams(params);
    next.set("range", "custom");
    next.set(which, value);
    next.set(which === "from" ? "to" : "from", which === "from" ? shown.to : shown.from);
    go(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Dates to show" className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
        {RANGES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={key === option}
            onClick={() => pick(option)}
            className={cn(
              "rounded px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              key === option ? "bg-primary text-primary-foreground" : "hover:bg-secondary",
            )}
          >
            {RANGE_LABELS[option]}
          </button>
        ))}
      </div>

      {key === "custom" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={fromId} className="text-muted-foreground">
            From
          </Label>
          <Input id={fromId} type="date" max={today} value={shown.from} onChange={(event) => setDay("from", event.target.value)} className="h-9 w-40" />
          <Label htmlFor={toId} className="text-muted-foreground">
            To
          </Label>
          <Input id={toId} type="date" max={today} value={shown.to} onChange={(event) => setDay("to", event.target.value)} className="h-9 w-40" />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {shown.from === shown.to ? shown.from : `${shown.from} to ${shown.to}`} <span className="sr-only">Karachi time</span>
        </p>
      )}
    </div>
  );
}
