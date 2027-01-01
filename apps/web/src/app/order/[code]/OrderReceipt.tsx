"use client";

import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { type OnlinePaymentMethod, type OrderStatus, type TrackingResponse, trackingResponseSchema } from "@sc/shared";
import { Field } from "@/app/checkout/Field";
import { get } from "@/app/checkout/api";
import { errorsIn, paymentLabel, tidyPhone } from "@/app/checkout/details";
import { SITE } from "@/content/site";
import { formatPkr } from "@/lib/format";
import { useCart } from "@/lib/cart/store";
import { useLiveOrder } from "./live";
import { OrderSteps } from "./OrderSteps";
import { RiderMap } from "./RiderMap";
import { ASK_FOR, paymentView, waitBefore } from "./payment-state";
import { PaymentPanel } from "./PaymentPanel";
import { recallPhone, releaseCart, rememberPhone } from "./remembered-phone";

const HEADLINE: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Waiting for your payment.",
  PLACED: "Got it. Thank you!",
  PREPARING: "We are making it now.",
  READY: "Your order is ready.",
  OUT_FOR_DELIVERY: "It is on its way.",
  DELIVERED: "Delivered. Enjoy!",
  PICKED_UP: "Picked up. Enjoy!",
  CANCELLED: "This order was cancelled.",
  REFUNDED: "This order was refunded.",
};

type Result = { id: string } & ({ kind: "found"; receipt: TrackingResponse } | { kind: "missing"; detail: string } | { kind: "offline" });

/** One request brings the receipt, every step so far and a pass for the live
 *  updates. Phone is optional — without it the API returns the same tracking
 *  payload (items + status by schema) with no rider contact. */
const fetchOrder = (code: string, phone: string | null, signal?: AbortSignal) =>
  get(`/orders/${code}/track`, phone ? { phone } : {}, trackingResponseSchema, { signal });

const never = () => () => undefined;

function Row({ label, paisa, strong = false }: { label: string; paisa: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "border-t border-ink/15 pt-3 text-xl font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{formatPkr(paisa)}</dd>
    </div>
  );
}

function Details({ receipt, shopAddress }: { receipt: TrackingResponse; shopAddress: readonly string[] }) {
  return (
    <div className="mt-8 rounded-[1.6rem] bg-milk p-5 ring-1 ring-ink/10 sm:p-7" data-receipt>
      <h2 className="text-2xl font-bold">What you ordered</h2>
      <ul className="mt-2 divide-y divide-ink/10">
        {receipt.items.map((item, index) => (
          <li key={index} className="flex justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="font-bold break-words">
                {item.qty} × {item.name}
              </p>
              {item.options.length > 0 && <p className="text-sm text-ink/70">{item.options.join(", ")}</p>}
              {item.note && <p className="text-sm break-words text-ink/70">“{item.note}”</p>}
            </div>
            <p className="shrink-0 font-semibold">{formatPkr(item.lineTotalPaisa)}</p>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-2 border-t border-ink/15 pt-3">
        <Row label="Drinks" paisa={receipt.subtotalPaisa} />
        {receipt.discountPaisa > 0 && <Row label="Discount" paisa={-receipt.discountPaisa} />}
        {receipt.type === "DELIVERY" && <Row label="Delivery" paisa={receipt.deliveryFeePaisa} />}
        {receipt.taxPaisa > 0 && <Row label="Tax" paisa={receipt.taxPaisa} />}
        <Row label="Total" paisa={receipt.totalPaisa} strong />
      </dl>
      <p className="mt-5">
        <strong>Payment:</strong> {paymentLabel(receipt.paymentMethod, receipt.type)}
      </p>
      <p>
        <strong>{receipt.type === "PICKUP" ? "Collect it from:" : "Delivery:"}</strong>{" "}
        {receipt.type === "PICKUP" ? shopAddress.join(", ") : "to the address you gave us"}
      </p>
    </div>
  );
}

/** Shows the order to whoever knows its phone number: remembered from checkout, or typed in. */
interface OrderReceiptProps {
  code: string;
  shopAddress: readonly string[];
  /** The ways to pay online that the shop has switched on right now. */
  payWith: readonly OnlinePaymentMethod[];
}

export function OrderReceipt({ code, shopAddress, payWith }: OrderReceiptProps) {
  // Undefined while the server's HTML is still on screen: only the browser knows.
  const remembered = useSyncExternalStore(never, () => recallPhone(code), () => undefined);
  const [asked, setAsked] = useState<{ phone: string; tries: number } | null>(null);
  const [typed, setTyped] = useState("");
  const [tried, setTried] = useState(false);
  const [held, setHeld] = useState<Result | null>(null);

  const phone = asked?.phone ?? remembered ?? null;
  // Fetch either way: with phone for the full view, without for the public one.
  const id = `${phone ?? "public"}/${asked?.tries ?? 0}`;
  const result = held?.id === id ? held : null;

  useEffect(() => {
    const stop = new AbortController();
    fetchOrder(code, phone, stop.signal)
      .then((answer): Result => {
        if (!answer.ok) return { id, kind: "missing", detail: answer.problem.detail ?? "We could not open that order." };
        if (phone) rememberPhone(code, phone);
        return { id, kind: "found", receipt: answer.value };
      })
      .catch((): Result => ({ id, kind: "offline" }))
      .then((next) => {
        if (!stop.signal.aborted) setHeld(next);
      });
    return () => stop.abort();
  }, [code, id, phone]);

  const view = result?.kind === "found" ? paymentView(result.receipt) : null;

  // While a payment is on its way the page keeps asking our own API how the order is
  // doing. Whatever the payment company put in the web address is never read.
  useEffect(() => {
    if (view !== "waiting" || !phone) return;
    const stop = new AbortController();
    const started = Date.now();
    let timer: number;
    const later = (question: number) => {
      if (stop.signal.aborted || Date.now() - started > ASK_FOR) return;
      timer = window.setTimeout(() => {
        fetchOrder(code, phone, stop.signal)
          .then((answer) => {
            if (answer.ok && !stop.signal.aborted) setHeld({ id, kind: "found", receipt: answer.value });
          })
          .catch(() => undefined)
          .finally(() => later(question + 1));
      }, waitBefore(question));
    };
    later(0);
    return () => {
      stop.abort();
      window.clearTimeout(timer);
    };
  }, [code, id, phone, view]);

  const paid = result?.kind === "found" && (result.receipt.paymentStatus === "PAID" || result.receipt.paymentStatus === "FLAGGED");
  useEffect(() => {
    if (paid && releaseCart(code)) useCart.getState().clear();
  }, [code, paid]);

  const ask = (next: string) => setAsked({ phone: next, tries: (asked?.tries ?? 0) + 1 });

  // Live updates. Every message only means "ask again", so the page is never patched
  // from one: it replaces the whole state, and nothing missed can leave it wrong.
  // The last answer we had, even while a newer one is on its way: dropping the pass
  // in between would close the live connection and open a new one every time.
  const receiptNow = held?.kind === "found" ? held.receipt : null;
  useLiveOrder({
    code,
    token: receiptNow?.trackingToken ?? null,
    tokenExpiresAt: receiptNow?.tokenExpiresAt ?? null,
    refresh: () => {
      if (phone) ask(phone);
    },
  });

  const { phone: phoneError } = errorsIn({ name: "-", phone: typed, type: "PICKUP", address: "", point: null, code: null, tableNumber: null, tableCount: 0 });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (phoneError) return document.getElementById("sc-phone")?.focus();
    ask(tidyPhone(typed));
  };

  const receipt = result?.kind === "found" ? result.receipt : null;

  return (
    <div>
      <p className="eyebrow text-bark">Order number</p>
      <p className="display mt-2 text-big" data-order-code>
        {code}
      </p>
      <h1 role="status" className="mt-4 text-2xl font-bold">
        {receipt ? HEADLINE[receipt.status] : phone && !result ? "Opening your order…" : "Your order"}
      </h1>

      {phone && view && view !== "settled" && receipt && (
        <PaymentPanel
          code={code}
          phone={phone}
          view={view}
          why={receipt.declineMessage}
          payWith={payWith}
          paidWith={receipt.paymentMethod}
          onStale={() => ask(phone)}
        />
      )}
      {/* Manual bank / QR transfer: shown while the payment is still open. No
          JazzCash or EasyPaisa referral code — just the shop's own QR, IBAN
          and number, per SITE.bankTransfer. Edit the details in site.ts. */}
      {receipt && view === "waiting" && (
        <aside className="mt-6 rounded-[1.6rem] bg-milk p-5 ring-1 ring-ink/10 sm:p-7" data-bank-transfer>
          <h2 className="text-xl font-bold">Or pay by bank transfer</h2>
          <p className="mt-2 text-ink/80">Scan the QR with any banking app, or transfer to the account below and send us the screenshot.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
            {/* eslint-disable-next-line @next/next/no-img-element -- placeholder QR served from /public; next/image needs configured remotePatterns for real merchant QRs later. */}
            <img
              src={SITE.bankTransfer.qr}
              alt="Bank transfer QR code"
              width={180}
              height={180}
              className="h-44 w-44 rounded-lg bg-white object-contain p-2 ring-1 ring-ink/10"
            />
            <dl className="space-y-1 text-sm">
              <div><dt className="inline font-semibold">Bank:</dt> <dd className="inline">{SITE.bankTransfer.bankName}</dd></div>
              <div><dt className="inline font-semibold">Title:</dt> <dd className="inline">{SITE.bankTransfer.accountTitle}</dd></div>
              <div><dt className="inline font-semibold">Account:</dt> <dd className="inline font-mono">{SITE.bankTransfer.accountNumber}</dd></div>
              <div><dt className="inline font-semibold">IBAN:</dt> <dd className="inline font-mono">{SITE.bankTransfer.iban}</dd></div>
              <div><dt className="inline font-semibold">Phone:</dt> <dd className="inline"><a className="underline" href={`tel:${SITE.bankTransfer.phone.replace(/\s/g, "")}`}>{SITE.bankTransfer.phone}</a></dd></div>
            </dl>
          </div>
          <p className="mt-3 text-xs text-ink/60">Quote order number <strong className="font-mono">{code}</strong> when you pay.</p>
        </aside>
      )}
      {receipt && receipt.status !== "PENDING_PAYMENT" && (
        <OrderSteps type={receipt.type} status={receipt.status} timeline={receipt.timeline} etaMinutes={receipt.etaMinutes} />
      )}
      {receipt && receipt.status === "OUT_FOR_DELIVERY" && receipt.riderLocation ? (
        <RiderMap lat={receipt.riderLocation.lat} lng={receipt.riderLocation.lng} updatedAt={receipt.riderLocation.updatedAt} />
      ) : null}
      {receipt && <Details receipt={receipt} shopAddress={shopAddress} />}
      {receipt && (
        <p className="mt-6 text-ink/80" data-help>
          Something not right?{" "}
          <a href={SITE.support.href} className="font-bold underline underline-offset-4">
            {SITE.support.label}
          </a>{" "}
          and tell us your order number.
        </p>
      )}

      {phone && result?.kind === "offline" && (
        <div role="alert" className="mt-6">
          <p>We could not reach the shop to show the details. Keep your order number.</p>
          <button type="button" onClick={() => ask(phone)} className="btn btn-ink mt-4">
            Try again
          </button>
        </div>
      )}

      {/* Phone form: shown when the lookup was by order number only (public view),
          or when a typed phone did not match. With a phone the page shows
          payments, rider contact and live updates; without one the tracking
          response is still items + status by schema. */}
      {(phone === null || result?.kind === "missing") && (
        <form noValidate onSubmit={submit} className="mt-6 max-w-md space-y-4">
          {result?.kind === "missing" && (
            <p role="alert" className="font-semibold">
              {result.detail}
            </p>
          )}
          {phone === null && receipt && (
            <p className="text-sm text-ink/70">
              Add the mobile number on the order to pay, see rider contact and get live updates.
            </p>
          )}
          <Field
            id="sc-phone"
            label="Mobile number on the order"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            error={tried ? phoneError : undefined}
          />
          <button type="submit" className="btn btn-primary">
            {phone === null && receipt ? "Add my number" : "Show my order"}
          </button>
        </form>
      )}
    </div>
  );
}
