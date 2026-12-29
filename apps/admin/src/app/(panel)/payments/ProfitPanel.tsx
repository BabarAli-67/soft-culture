"use client";

import { CATEGORY_WORDS, type ProfitView } from "@sc/shared";
import { Figure, money } from "../dashboard/Figures";

/** How a figure moved against the same stretch before it. */
function Moved({ now, before }: { now: number; before: number }) {
  if (before === 0) return <span className="text-xs text-muted-foreground">Nothing to compare with</span>;
  const percent = Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
  const up = percent >= 0;
  return (
    <span className={up ? "text-xs text-emerald-600 dark:text-emerald-400" : "text-xs text-destructive"}>
      {up ? "▲" : "▼"} {Math.abs(percent)}% on the stretch before
    </span>
  );
}

/**
 * Takings, less what the drinks cost to make, less the bills.
 *
 * Stock bought in is deliberately missing from the spending: the drinks' own
 * cost already counts the coffee, and taking it off twice would make a good
 * month look like a bad one.
 */
export function ProfitPanel({ view }: { view: ProfitView }) {
  const { profit, before } = view;

  return (
    <section aria-labelledby="profit-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="profit-heading" className="text-sm font-medium">
        What is left
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {view.from} to {view.to} · {view.orders} {view.orders === 1 ? "order" : "orders"}
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Money in" value={money(profit.takingsPaisa)}>
          <Moved now={profit.takingsPaisa} before={before.takingsPaisa} />
        </Figure>
        <Figure label="What the drinks cost" value={money(profit.costOfDrinksPaisa)}>
          <span className="text-xs text-muted-foreground">At the prices paid at the time</span>
        </Figure>
        <Figure label="Everything else paid out" value={money(profit.expensesPaisa)}>
          <span className="text-xs text-muted-foreground">Rent, bills, wages</span>
        </Figure>
        <Figure
          label="Left at the end"
          value={`${profit.netPaisa < 0 ? "−" : ""}${money(Math.abs(profit.netPaisa))}`}
        >
          {profit.marginPercent === null ? (
            <span className="text-xs text-muted-foreground">Nothing came in</span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {profit.marginPercent < 0 ? "−" : ""}
              {Math.abs(profit.marginPercent)}% of what came in
            </span>
          )}
        </Figure>
      </div>

      <div className="mt-4 rounded-md border border-border p-4">
        <h3 className="text-sm font-medium">How it adds up</h3>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex justify-between">
            <dt>Money in</dt>
            <dd className="tabular-nums">{money(profit.takingsPaisa)}</dd>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <dt>less what the drinks cost</dt>
            <dd className="tabular-nums">−{money(profit.costOfDrinksPaisa)}</dd>
          </div>
          <div className="flex justify-between border-t border-border pt-1">
            <dt>What the counter makes</dt>
            <dd className="tabular-nums">{money(profit.grossPaisa)}</dd>
          </div>
          {view.spending.map((line) => (
            <div key={line.category} className="flex justify-between text-muted-foreground">
              <dt>less {CATEGORY_WORDS[line.category].toLowerCase()}</dt>
              <dd className="tabular-nums">−{money(line.amountPaisa)}</dd>
            </div>
          ))}
          <div className="flex justify-between border-t border-border pt-1 font-medium">
            <dt>Left at the end</dt>
            <dd className="tabular-nums">
              {profit.netPaisa < 0 ? "−" : ""}
              {money(Math.abs(profit.netPaisa))}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
