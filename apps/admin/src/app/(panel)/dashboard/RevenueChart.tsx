"use client";

import type { ChartPoint } from "@sc/shared";
import { money } from "./Figures";

/**
 * Takings a day, drawn against the same run of days before. Plain SVG: it is a
 * few bars, and a charting library would weigh more than the whole screen.
 */
export function RevenueChart({ points }: { points: readonly ChartPoint[] }) {
  const most = Math.max(1, ...points.map((point) => Math.max(point.takingsPaisa, point.beforePaisa)));
  const total = points.reduce((sum, point) => sum + point.takingsPaisa, 0);

  return (
    <section aria-labelledby="chart-heading" className="rounded-lg border border-border bg-card p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chart-heading" className="text-sm font-medium">
          Takings a day
        </h2>
        <p className="text-xs text-muted-foreground">
          <span className="mr-3">
            <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary align-middle" />
            This stretch
          </span>
          <span>
            <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-sm bg-muted-foreground/40 align-middle" />
            The one before
          </span>
        </p>
      </header>

      {points.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No days to draw.</p>
      ) : (
        <>
          <div className="mt-6 flex h-48 items-end gap-1" role="img" aria-label={`Takings a day, ${money(total)} over ${points.length} days`}>
            {points.map((point) => (
              <div key={point.day} className="flex h-full flex-1 flex-col justify-end gap-px" title={`${point.day}: ${money(point.takingsPaisa)}`}>
                <div className="flex h-full items-end gap-px">
                  <div
                    className="flex-1 rounded-t-sm bg-muted-foreground/30"
                    style={{ height: `${(point.beforePaisa / most) * 100}%` }}
                    aria-hidden
                  />
                  <div className="flex-1 rounded-t-sm bg-primary" style={{ height: `${(point.takingsPaisa / most) * 100}%` }} aria-hidden />
                </div>
              </div>
            ))}
          </div>

          {/* The same numbers in words, for a screen reader and for anyone who wants them exactly. */}
          <table className="sr-only">
            <caption>Takings a day, against the stretch before</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Takings</th>
                <th scope="col">The stretch before</th>
                <th scope="col">Orders</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.day}>
                  <th scope="row">{point.day}</th>
                  <td>{money(point.takingsPaisa)}</td>
                  <td>{money(point.beforePaisa)}</td>
                  <td>{point.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="mt-2 flex justify-between text-xs text-muted-foreground">
            <span>{points[0]?.day}</span>
            <span>{points.at(-1)?.day}</span>
          </p>
        </>
      )}
    </section>
  );
}
