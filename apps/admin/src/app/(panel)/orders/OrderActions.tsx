"use client";

import type { AdminOrderDetail, OrderStatus } from "@sc/shared";
import { ORDER_STATUSES, triggerFor } from "@sc/shared";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/lib/session";
import { STATUS_WORDS } from "./labels";

/** What a button sends: where to, and anything the server asks for with it. */
interface Call {
  path: string;
  body?: Record<string, string>;
}

const SETTLED: OrderStatus[] = ["CANCELLED", "REFUNDED"];

/**
 * The buttons under an order. A button is drawn only when this person's role
 * carries the right for it and the order is in a state where it makes sense.
 * The server checks the same things again: hiding a button is a courtesy, not
 * a lock.
 */
export function OrderActions({
  order,
  busy,
  onAct,
}: {
  order: AdminOrderDetail;
  busy: boolean;
  onAct: (call: Call, needsVersion?: boolean) => void;
}) {
  const { can } = useSession();
  const [open, setOpen] = useState<"override" | "rider" | "cancel" | "refund" | null>(null);
  const settled = SETTLED.includes(order.status);

  // The moves this order could make next, kept to the ones this role may make.
  const moves = order.nextStatuses
    .filter((to) => to !== "CANCELLED" && to !== "REFUNDED")
    .filter((to) => {
      const trigger = triggerFor(order.status, to, order.type);
      return trigger !== null && trigger !== "system" && can(trigger);
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {order.status === "PLACED" && can("kds.advance") ? (
          <Button disabled={busy} onClick={() => onAct({ path: "accept" })}>
            Accept the order
          </Button>
        ) : null}

        {moves.map((to) => (
          <Button key={to} variant="outline" disabled={busy} onClick={() => onAct({ path: "status", body: { to } })}>
            Move to {STATUS_WORDS[to].toLowerCase()}
          </Button>
        ))}

        {order.type === "DELIVERY" && !settled && can("delivery.assign") ? (
          <Button variant="outline" disabled={busy} onClick={() => setOpen(open === "rider" ? null : "rider")}>
            {order.riderName === null ? "Give it to a rider" : "Change the rider"}
          </Button>
        ) : null}

        {order.paymentMethod === "COD" && order.paymentStatus === "COD_PENDING" && can("orders.collect_cod") ? (
          <Button variant="outline" disabled={busy} onClick={() => onAct({ path: "cash-collected" })}>
            Cash collected
          </Button>
        ) : null}

        {can("orders.update_status") ? (
          <Button variant="ghost" disabled={busy} onClick={() => onAct({ path: "receipt" }, false)}>
            Send the receipt again
          </Button>
        ) : null}

        {!settled && can("orders.override_status") ? (
          <Button variant="ghost" disabled={busy} onClick={() => setOpen(open === "override" ? null : "override")}>
            Jump to another status
          </Button>
        ) : null}

        {order.nextStatuses.includes("CANCELLED") && can("orders.cancel") ? (
          <Button variant="ghost" className="text-rose-800" disabled={busy} onClick={() => setOpen(open === "cancel" ? null : "cancel")}>
            Cancel
          </Button>
        ) : null}

        {order.nextStatuses.includes("REFUNDED") && can("orders.refund") ? (
          <Button variant="ghost" className="text-rose-800" disabled={busy} onClick={() => setOpen(open === "refund" ? null : "refund")}>
            Refund
          </Button>
        ) : null}
      </div>

      {open === "rider" ? (
        <RiderForm busy={busy} current={order.riderName} onSend={(riderName) => onAct({ path: "rider", body: { riderName } })} />
      ) : null}

      {open === "override" ? (
        <OverrideForm busy={busy} order={order} onSend={(to, reason) => onAct({ path: "override", body: { to, reason } })} />
      ) : null}

      {open === "cancel" ? (
        <ReasonForm
          busy={busy}
          title="Why is it being cancelled?"
          action="Cancel the order"
          onSend={(reason) => onAct({ path: "cancel", body: { reason } })}
        />
      ) : null}

      {open === "refund" ? (
        <ReasonForm
          busy={busy}
          title="Why is the money going back?"
          action="Refund in full"
          onSend={(reason) => onAct({ path: "refund", body: { reason } })}
        />
      ) : null}
    </div>
  );
}

/** Riders have no records of their own until , so the name is typed in. */
function RiderForm({ busy, current, onSend }: { busy: boolean; current: string | null; onSend: (name: string) => void }) {
  const id = useId();
  const [name, setName] = useState(current ?? "");
  return (
    <form
      className="rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(name.trim());
      }}
    >
      <Label htmlFor={id}>Rider</Label>
      <div className="mt-1 flex gap-2">
        <Input id={id} value={name} onChange={(event) => setName(event.target.value)} placeholder="Who is taking it" required minLength={2} />
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          Save
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">A ready delivery goes out as soon as it has a rider.</p>
    </form>
  );
}

function OverrideForm({ busy, order, onSend }: { busy: boolean; order: AdminOrderDetail; onSend: (to: OrderStatus, reason: string) => void }) {
  const statusId = useId();
  const reasonId = useId();
  const [to, setTo] = useState<OrderStatus>(order.nextStatuses[0] ?? "PREPARING");
  const [reason, setReason] = useState("");
  // Everything but where it already is, and never into the two that settle it.
  const choices = ORDER_STATUSES.filter((status) => status !== order.status && !SETTLED.includes(status));

  return (
    <form
      className="space-y-2 rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(to, reason.trim());
      }}
    >
      <div>
        <Label htmlFor={statusId}>Jump to</Label>
        <select
          id={statusId}
          className="mt-1 block h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={to}
          onChange={(event) => setTo(event.target.value as OrderStatus)}
        >
          {choices.map((status) => (
            <option key={status} value={status}>
              {STATUS_WORDS[status]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor={reasonId}>Why</Label>
        <Input
          id={reasonId}
          className="mt-1"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Kept on the order for good"
          required
          minLength={5}
        />
      </div>
      <Button type="submit" disabled={busy || reason.trim().length < 5}>
        Jump the order
      </Button>
    </form>
  );
}

function ReasonForm({ busy, title, action, onSend }: { busy: boolean; title: string; action: string; onSend: (reason: string) => void }) {
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <form
      className="rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(reason.trim());
      }}
    >
      <Label htmlFor={id}>{title}</Label>
      <div className="mt-1 flex gap-2">
        <Input id={id} value={reason} onChange={(event) => setReason(event.target.value)} required minLength={5} />
        <Button type="submit" variant="outline" className="text-rose-800" disabled={busy || reason.trim().length < 5}>
          {action}
        </Button>
      </div>
    </form>
  );
}

export type { Call };
