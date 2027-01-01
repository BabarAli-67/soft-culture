"use client";

import type { Dashboard } from "@sc/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useRead } from "@/lib/catalogue";
import { readRange } from "@/lib/dates";
import { STATUS_TONE, STATUS_WORDS, isActiveOrProblem } from "../orders/labels";
import { Change, Figure, StatusTile, money } from "./Figures";
import { RevenueChart } from "./RevenueChart";

/** The filter in the address, turned into the API's own words for it. */
function query(params: URLSearchParams): string {
  const { key, range } = readRange(params, new Date());
  const ask = new URLSearchParams({ range: key });
  if (key === "custom") {
    ask.set("from", range.from);
    ask.set("to", range.to);
  }
  return ask.toString();
}

export function DashboardScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<"orders" | "stock">("orders");
  const { value, error, loading } = useRead<Dashboard>(`/admin/reports/dashboard?${query(new URLSearchParams(params))}`, "The figures could not be read.");

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {value === null ? "The day's takings, orders and low stock." : `${value.from} to ${value.to}, ${value.timezone}.`}
        </p>
      </header>

      {error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}

      {value === null ? (
        <p className="mt-6 text-sm text-muted-foreground">{loading ? "Working the numbers out…" : "Nothing to show yet."}</p>
      ) : (
        <>
          {/* The four cards do not move with the filter: they are always these windows. */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label="Today" value={money(value.sales.todayPaisa)} />
            <Figure label="Last 7 days" value={money(value.sales.last7Paisa)} />
            <Figure label="Last 30 days" value={money(value.sales.last30Paisa)} />
            <Figure label="All time" value={money(value.sales.allTimePaisa)} />
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Figure label="Takings in this stretch" value={money(value.takings.now)}>
              <Change compared={value.takings} what="on the stretch before" />
            </Figure>
            <Figure label="Orders" value={String(value.orders.now)}>
              <Change compared={value.orders} what="on the stretch before" />
            </Figure>
            <Figure label="Average order" value={money(value.counts.averageOrderPaisa)}>
              <span className="text-xs text-muted-foreground">Over the orders that brought money in</span>
            </Figure>
            <Figure label="Completed" value={String(value.counts.completed)}>
              <span className="text-xs text-muted-foreground">Picked up or delivered</span>
            </Figure>
          </div>

          {/* Coloured status tiles. Incoming, in-progress, cancelled and
              refunded all glow red so problem and active orders jump out. */}
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatusTile label="Incoming" count={value.counts.incoming} hint="New, waiting to be accepted" tone="red" />
            <StatusTile label="In progress" count={value.counts.inProgress} hint="Being made or on the way" tone="red" />
            <StatusTile label="Cancelled" count={value.counts.cancelled} hint="Dropped before it was made" tone="red" />
            <StatusTile label="Refunded" count={value.counts.refunded} hint="Money given back" tone="red" />
          </div>

          {/* Cash vs online takings, with refunds shown next to them. */}
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Figure label="Cash" value={money(value.takingsSplit.cashPaisa)}>
              <span className="text-xs text-muted-foreground">Counter and cash-on-delivery</span>
            </Figure>
            <Figure label="Online" value={money(value.takingsSplit.onlinePaisa)}>
              <span className="text-xs text-muted-foreground">Card, JazzCash, EasyPaisa</span>
            </Figure>
            <Figure label="Refunds given" value={money(value.takingsSplit.refundsPaisa)}>
              <span className="text-xs text-red-700">Subtract when reconciling</span>
            </Figure>
          </div>

          <div className="mt-6">
            <RevenueChart points={value.chart} />
          </div>

          <section aria-labelledby="sellers-heading" className="mt-6 rounded-lg border border-border bg-card">
            <h2 id="sellers-heading" className="border-b border-border px-4 py-3 text-sm font-medium">
              Top sellers
            </h2>
            {value.topSellers.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground">Nothing sold in this stretch.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-2 font-medium">
                        Drink
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Sold
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Earned
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Cost
                      </th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">
                        Profit
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {value.topSellers.map((row) => (
                      <tr key={row.productId} className="border-t border-border">
                        <td className="px-4 py-2">{row.name}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{row.qty}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.revenuePaisa)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">{money(row.costPaisa)}</td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {money(row.profitPaisa)}
                          {row.marginPercent === null ? null : <span className="ml-2 text-xs text-muted-foreground">{row.marginPercent}%</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {value.money.dueSoon + value.money.overdue === 0 ? null : (
            <section aria-labelledby="money-heading" className="mt-6 rounded-lg border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="money-heading" className="text-sm font-medium">
                  Bills to pay
                  {value.money.overdue === 0 ? null : (
                    <span className="ml-2 rounded-full bg-destructive px-2 py-0.5 text-xs text-destructive-foreground">
                      {value.money.overdue} late, {money(value.money.overduePaisa)}
                    </span>
                  )}
                </h2>
                <Link href="/payments" className="text-xs underline">
                  Open payments and expenses
                </Link>
              </div>
              <ul className="mt-3 space-y-1 text-sm">
                {value.money.worries.map((one) => (
                  <li key={one.id} className={one.kind === "OVERDUE" ? "text-destructive" : "text-muted-foreground"}>
                    {one.body}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="tabs-heading" className="mt-6 rounded-lg border border-border bg-card">
            <h2 id="tabs-heading" className="sr-only">
              Recent orders and low stock
            </h2>
            <div role="tablist" aria-label="Recent orders and low stock" className="flex gap-1 border-b border-border px-2 pt-2">
              {(["orders", "stock"] as const).map((which) => (
                <button
                  key={which}
                  type="button"
                  role="tab"
                  id={`tab-${which}`}
                  aria-selected={tab === which}
                  aria-controls={`panel-${which}`}
                  onClick={() => setTab(which)}
                  className={
                    tab === which
                      ? "rounded-t-md border border-b-card border-border bg-card px-4 py-2 text-sm font-medium"
                      : "px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
                  }
                >
                  {which === "orders" ? "Recent orders" : `Low stock${value.lowStock.length === 0 ? "" : ` (${value.lowStock.length})`}`}
                </button>
              ))}
            </div>

            <div role="tabpanel" id="panel-orders" aria-labelledby="tab-orders" hidden={tab !== "orders"} className="p-4">
              {value.recentOrders.length === 0 ? (
                <p className="text-sm text-muted-foreground">No orders yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {value.recentOrders.map((order) => (
                    <li
                      key={order.code}
                      className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${isActiveOrProblem(order.status) ? "text-red-900" : ""}`}
                    >
                      <Link href={`/orders?code=${order.code}`} className="font-medium underline-offset-4 hover:underline">
                        {order.code}
                      </Link>
                      <span className="text-muted-foreground">{order.customer}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[order.status]}`}>
                        {STATUS_WORDS[order.status]}
                      </span>
                      <span className="tabular-nums">{money(order.totalPaisa)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div role="tabpanel" id="panel-stock" aria-labelledby="tab-stock" hidden={tab !== "stock"} className="p-4">
              {value.lowStock.length === 0 ? (
                <p className="text-sm text-muted-foreground">Every shelf is above its level.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {value.lowStock.map((row) => (
                    <li key={row.materialId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <Link href="/inventory" className="font-medium underline-offset-4 hover:underline">
                        {row.name}
                      </Link>
                      <span className="tabular-nums text-muted-foreground">
                        {row.onHand} {row.unit} left, of {row.lowStockAt} {row.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </section>
  );
}
