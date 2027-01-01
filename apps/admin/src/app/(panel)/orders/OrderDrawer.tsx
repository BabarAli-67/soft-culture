"use client";

import type { AdminOrderDetail } from "@sc/shared";
import { formatRs } from "@sc/shared";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { METHOD_WORDS, PAYMENT_WORDS, STATUS_TONE, STATUS_WORDS, whenWords } from "./labels";
import type { Call } from "./OrderActions";
import { OrderActions } from "./OrderActions";

/**
 * Everything about one order, and the buttons for it. Every change carries the
 * version this panel is showing, so the second of two people to press a button
 * is told to look again rather than quietly overwriting the first.
 */
export function OrderDrawer({
  order,
  error,
  onClose,
  onChanged,
  onReload,
  setOrder,
}: {
  order: AdminOrderDetail | null;
  error: string | null;
  onClose: () => void;
  onChanged: () => void;
  onReload: () => void;
  setOrder: (order: AdminOrderDetail) => void;
}) {
  const { authAsk } = useSession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Escape closes it, the way every other panel on the web does.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (order !== null) panel.current?.focus();
  }, [order]);

  async function act(call: Call, needsVersion = true): Promise<void> {
    if (!order || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const fresh = await authAsk<AdminOrderDetail>(`/admin/orders/${order.code}/${call.path}`, {
        method: "POST",
        body: call.body ?? {},
        headers: needsVersion ? { "If-Match": String(order.version) } : {},
      });
      setOrder(fresh);
      onChanged();
      if (call.path === "receipt") setProblem("Noted. Nothing is actually sent until the messages are built in .");
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "ORDER_CHANGED") {
        setProblem("Somebody else changed this order while you had it open. This is how it stands now.");
        onReload();
        onChanged();
      } else {
        setProblem(failure instanceof Error ? failure.message : "That did not work.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Order details"
      className="h-full overflow-y-auto rounded-lg border border-border bg-card p-4 outline-none"
    >
      {order === null ? (
        <p className="text-sm text-muted-foreground">{error ?? "Pick an order to see everything about it."}</p>
      ) : (
        <div className="space-y-4">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-semibold">{order.code}</h2>
              <p className="text-sm text-muted-foreground">
                {order.type === "DELIVERY" ? "Delivery" : order.type === "DINE_IN" ? `Dine-in${order.tableNumber ? ` · table ${order.tableNumber}` : ""}` : "Pickup"} · {whenWords(order.placedAt ?? order.createdAt)}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close the order">
              <X aria-hidden className="size-4" />
            </Button>
          </header>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[order.status]}`}>{STATUS_WORDS[order.status]}</span>
            <span className="text-muted-foreground">
              {PAYMENT_WORDS[order.paymentStatus]} · {METHOD_WORDS[order.paymentMethod]}
            </span>
          </div>

          {problem === null ? null : (
            <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {problem}
            </p>
          )}

          <OrderActions order={order} busy={busy} onAct={(call, needsVersion) => void act(call, needsVersion)} />

          <Section title="What was ordered">
            <ul className="space-y-2">
              {order.items.map((item, index) => (
                <li key={`${item.name}-${index}`} className="flex justify-between gap-3 text-sm">
                  <span>
                    <span className="font-medium">
                      {item.qty} × {item.name}
                    </span>
                    {item.addOns.length === 0 ? null : (
                      <span className="block text-xs text-muted-foreground">{item.addOns.map((addOn) => addOn.name).join(", ")}</span>
                    )}
                    {item.note === null ? null : <span className="block text-xs italic text-muted-foreground">“{item.note}”</span>}
                  </span>
                  <span className="tabular-nums">{formatRs(item.lineTotalPaisa)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
              <Money label="Lines" value={order.subtotalPaisa} />
              {order.discountPaisa > 0 ? <Money label="Less" value={-order.discountPaisa} /> : null}
              {order.type === "DELIVERY" ? <Money label="Delivery" value={order.deliveryFeePaisa} /> : null}
              {order.taxPaisa > 0 ? <Money label="Tax" value={order.taxPaisa} /> : null}
              <Money label="Total" value={order.totalPaisa} strong />
            </dl>
          </Section>

          <Section title="Who it is for">
            <p className="text-sm">{order.customerName}</p>
            <p className="text-sm text-muted-foreground">{order.phone}</p>
            {order.address === null ? null : (
              <p className="mt-2 text-sm">
                {order.address.text}
                {order.distanceKm === null ? null : (
                  <span className="block text-xs text-muted-foreground">
                    {order.distanceKm} km away · delivery {formatRs(order.deliveryFeePaisa)}
                  </span>
                )}
              </p>
            )}
            {order.riderName === null ? null : <p className="mt-2 text-sm">Rider: {order.riderName}</p>}
            {order.notes === null ? null : <p className="mt-2 text-sm italic">“{order.notes}”</p>}
          </Section>

          {order.payments.length === 0 ? null : (
            <Section title="Payment">
              <ul className="space-y-1 text-sm">
                {order.payments.map((payment, index) => (
                  <li key={`${payment.reference ?? "cash"}-${index}`} className="flex justify-between gap-3">
                    <span>
                      {METHOD_WORDS[payment.provider]} · {PAYMENT_WORDS[payment.status]}
                      {payment.reference === null ? null : <span className="block text-xs text-muted-foreground">{payment.reference}</span>}
                    </span>
                    <span className="tabular-nums">{formatRs(payment.amountPaisa)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Everything that has happened">
            <ol className="space-y-2 text-sm">
              {order.history.map((row, index) => (
                <li key={`${row.to}-${row.at}-${index}`}>
                  <span className="font-medium">{STATUS_WORDS[row.to]}</span>
                  <span className="block text-xs text-muted-foreground">
                    {whenWords(row.at)} · {row.by}
                  </span>
                  {row.reason === null ? null : <span className="block text-xs italic text-muted-foreground">“{row.reason}”</span>}
                </li>
              ))}
            </ol>
          </Section>
        </div>
      )}
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border p-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Money({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "font-semibold" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{formatRs(value)}</dd>
    </div>
  );
}
