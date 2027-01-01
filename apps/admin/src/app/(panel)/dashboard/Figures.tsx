"use client";

import type { Compared } from "@sc/shared";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Rupees, with thousands separated, for reading rather than for arithmetic. */
export function money(paisa: number): string {
  return new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 }).format(paisa / 100);
}

/** One figure in a box, with an optional line under it. */
export function Figure({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
      {children === undefined ? null : <p className="mt-1">{children}</p>}
    </div>
  );
}

/**
 * A coloured status tile for the dashboard: prominent number, short hint,
 * red border/text when the tone says so (incoming, in-progress, cancelled,
 * refunded). Zero counts stay muted so a clean day still reads calm.
 */
export function StatusTile({ label, count, hint, tone }: { label: string; count: number; hint: string; tone: "red" | "green" | "neutral" }) {
  const quiet = count === 0;
  const skin =
    quiet
      ? "border-border bg-card"
      : tone === "red"
        ? "border-red-200 bg-red-50"
        : tone === "green"
          ? "border-emerald-200 bg-emerald-50"
          : "border-border bg-card";
  const ink = quiet ? "text-muted-foreground" : tone === "red" ? "text-red-900" : tone === "green" ? "text-emerald-900" : "text-foreground";
  return (
    <div className={cn("rounded-lg border p-4", skin)}>
      <p className={cn("text-sm font-medium", quiet ? "text-muted-foreground" : ink)}>{label}</p>
      <p className={cn("mt-2 text-3xl font-bold tabular-nums", ink)}>{count}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

/** How a figure moved against the stretch of time before it. */
export function Change({ compared, what }: { compared: Compared; what: string }) {
  if (compared.changePercent === null) {
    return <span className="text-xs text-muted-foreground">Nothing to compare with</span>;
  }
  const up = compared.changePercent >= 0;
  return (
    <span className={cn("text-xs", up ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
      {up ? "▲" : "▼"} {Math.abs(compared.changePercent)}% {what}
    </span>
  );
}
