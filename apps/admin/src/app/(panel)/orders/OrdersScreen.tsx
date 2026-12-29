"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { readRange } from "@/lib/dates";
import { OrderDrawer } from "./OrderDrawer";
import { type FilterValues, OrderFilters } from "./OrderFilters";
import { OrdersTable } from "./OrdersTable";
import { useLiveOrders, useOrderDetail, useOrderList } from "./useOrders";

/** Everything the table asks the server for, kept in the web address. */
const FILTER_KEYS = ["q", "status", "paymentStatus", "paymentMethod", "type"] as const;

export function OrdersScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const values = useMemo<FilterValues>(
    () => ({
      q: params.get("q") ?? "",
      status: params.get("status") ?? "",
      paymentStatus: params.get("paymentStatus") ?? "",
      paymentMethod: params.get("paymentMethod") ?? "",
      type: params.get("type") ?? "",
    }),
    [params],
  );

  const page = Number(params.get("page") ?? "1") || 1;
  const openCode = params.get("order");

  // The days come from the filter in the top bar, so both agree on one period.
  const search = useMemo(() => {
    const { range } = readRange(new URLSearchParams(params.toString()), new Date());
    const query = new URLSearchParams({ from: range.from, to: range.to, page: String(page), pageSize: "25" });
    for (const key of FILTER_KEYS) {
      const value = values[key];
      if (value !== "") query.set(key, value);
    }
    return query.toString();
  }, [params, page, values]);

  /** Writes the new state of the screen into the address, without a new history entry. */
  const go = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === "") next.delete(key);
        else next.set(key, value);
      }
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const list = useOrderList(search);
  const detail = useOrderDetail(openCode);

  const live = useLiveOrders(
    useCallback(
      (code: string) => {
        list.reload();
        if (code === openCode) detail.reload();
      },
      [list, detail, openCode],
    ),
  );

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold">Orders</h1>
          <p className="text-sm text-muted-foreground">Every order in the chosen days, newest first.</p>
        </div>
        <p className="text-xs text-muted-foreground">
          <span aria-hidden className={`mr-1.5 inline-block size-2 rounded-full ${live === "on" ? "bg-emerald-600" : "bg-stone-400"}`} />
          {live === "on" ? "Updating as orders change" : "Not connected to live updates"}
        </p>
      </header>

      <OrderFilters values={values} onChange={(next) => go({ ...next, page: null })} />

      {list.error === null ? null : (
        <p role="alert" className="rounded-md border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900">
          {list.error}
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div>
          {list.page === null ? (
            <p className="text-sm text-muted-foreground">Reading the orders…</p>
          ) : (
            <OrdersTable
              page={list.page}
              loading={list.loading}
              openCode={openCode}
              onOpen={(code) => go({ order: code })}
              onPage={(next) => go({ page: String(next) })}
            />
          )}
        </div>

        {openCode === null ? null : (
          <OrderDrawer
            // A new order means a fresh panel, with no message left from the last one.
            key={openCode}
            order={detail.order}
            error={detail.error}
            onClose={() => go({ order: null })}
            onChanged={list.reload}
            onReload={detail.reload}
            setOrder={detail.setOrder}
          />
        )}
      </div>
    </div>
  );
}
