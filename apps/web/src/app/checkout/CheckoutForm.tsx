"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  type CartQuoteResponse,
  type CheckoutOptionsResponse,
  type OrderCreateResponse,
  orderCreateResponseSchema,
  type OrderType,
  type ShopStatusResponse,
} from "@sc/shared";
import { orderNowState } from "@/components/nav/OrderNowButton";
import { useCartReady } from "@/lib/cart/hooks";
import { useCart } from "@/lib/cart/store";
import { formatPkr } from "@/lib/format";
import { useOrderType, saveOrderType } from "@/lib/order-type";
import { keepCartUntilPaid, rememberPhone } from "../order/[code]/remembered-phone";
import { post, type Problem } from "./api";
import { type Attempt, holdAttempt, isFinal, releaseAttempt, useHeldAttempt } from "./attempt";
import { errorsIn, type Field as FieldName, FIELDS, paymentLabel, type Point, tidyPhone } from "./details";
import { Field } from "./Field";
import { MapPin } from "./MapPin";
import { goToPayment } from "./pay";
import { PhoneCode } from "./PhoneCode";
import { quoteDiff } from "./quote-diff";
import { Review } from "./Review";
import { type QuoteFulfilment, requestLines, useQuote } from "./use-quote";

interface CheckoutFormProps {
  options: CheckoutOptionsResponse;
  status: ShopStatusResponse;
  /** The shop's address, one line each. */
  address: readonly string[];
  hours: readonly string[];
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-[1.6rem] bg-milk/60 p-5 ring-1 ring-ink/10 sm:p-7">
      <legend className="float-left mb-4 w-full text-2xl font-bold">{title}</legend>
      <div className="clear-both space-y-5">{children}</div>
    </fieldset>
  );
}

function Choice({ name, checked, onChange, disabled, children }: { name: string; checked: boolean; onChange: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label
      className={`flex min-h-12 flex-1 items-center gap-3 rounded-2xl px-4 py-3 font-bold ring-1 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bark ${
        checked ? "bg-milk ring-2 ring-ink" : "ring-ink/20"
      } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <input type="radio" name={name} checked={checked} onChange={onChange} disabled={disabled} className="h-4 w-4 accent-ink" />
      {children}
    </label>
  );
}

export function CheckoutForm({ options, status, address: shopAddress, hours }: CheckoutFormProps) {
  const router = useRouter();
  const ready = useCartReady();
  const lines = useCart((state) => state.lines);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const saved = useOrderType();
  // Honor the popup's choice when it fits; fall back to delivery/pickup.
  const initialType: OrderType =
    saved?.type === "DINE_IN" && options.tableCount > 0
      ? "DINE_IN"
      : saved?.type === "DELIVERY" && options.delivery
        ? "DELIVERY"
        : saved?.type === "PICKUP"
          ? "PICKUP"
          : options.delivery
            ? "DELIVERY"
            : "PICKUP";
  const [type, setType] = useState<OrderType>(initialType);
  const [address, setAddress] = useState("");
  const [point, setPoint] = useState<Point | null>(null);
  const [tableNumber, setTableNumber] = useState<string>(
    saved?.type === "DINE_IN" ? String(saved.tableNumber) : "",
  );
  const [method, setMethod] = useState(options.paymentMethods[0]);
  const [codeNeeded, setCodeNeeded] = useState(options.cash.codeRequired);
  const [phoneCode, setPhoneCode] = useState("");
  /** A code the API refused. The error goes away as soon as another one is typed. */
  const [wrongCode, setWrongCode] = useState<{ code: string; detail: string } | null>(null);
  const [tried, setTried] = useState(false);

  const [shop, setShop] = useState(status);
  const [change, setChange] = useState<{ id: string; before: CartQuoteResponse; after: CartQuoteResponse } | null>(null);
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  const [finished, setFinished] = useState(false);
  /** Set at once, unlike state, so a second click in the same instant does nothing. */
  const busy = useRef(false);
  const held = useHeldAttempt();

  // The answer came a moment after the button was pressed, so take them to what is wrong.
  useEffect(() => {
    if (wrongCode) document.getElementById("sc-code")?.focus();
  }, [wrongCode]);

  const fulfilment = useMemo<QuoteFulfilment>(
    () =>
      type === "DELIVERY" && point
        ? { type, ...point }
        : type === "DINE_IN"
          ? { type: "DINE_IN" }
          : { type: "PICKUP" },
    [type, point],
  );
  // The code the cart is holding, priced by the server along with everything
  // else. The phone goes with it because a per-customer limit counts by phone.
  const couponCode = useCart((state) => state.couponCode);
  const setCoupon = useCart((state) => state.setCoupon);
  const coupon = useMemo(() => ({ code: couponCode, phone: tidyPhone(phone) || null }), [couponCode, phone]);
  const { id, result, retry, replace } = useQuote(lines, fulfilment, coupon);

  const asksCode = method === "COD" && codeNeeded;
  const errors = errorsIn({
    name,
    phone,
    type,
    address,
    point,
    code: asksCode ? phoneCode : null,
    tableNumber: type === "DINE_IN" ? tableNumber : null,
    tableCount: options.tableCount,
  });
  if (asksCode && !errors.code && wrongCode?.code === phoneCode) errors.code = wrongCode.detail;
  const shown = tried ? errors : {};
  const needsPin = type === "DELIVERY" && !point;
  const { closed, label: closedLabel } = orderNowState(shop);
  /** Sent, and no answer came: an order may exist. Nothing may change until we know. */
  const unsure = held !== null && !sending;
  const changed = change?.id === id ? change : null;
  const reviewed = result.kind === "ready" && !needsPin ? result.quote : null;
  const overCashLimit = method === "COD" && reviewed !== null && reviewed.totalPaisa > options.cash.capPaisa;

  const finish = ({ code, payment }: OrderCreateResponse, sent: Attempt) => {
    setFinished(true);
    releaseAttempt();
    rememberPhone(code, sent.body.contact.phone);
    // An online order keeps its cart until it is paid for: the order page empties it.
    if (payment.next !== "NONE") {
      keepCartUntilPaid(code);
      // LATER: the order is saved but the payment company could not be reached just now.
      // Its own page says so and offers the payment again.
      if (payment.next !== "LATER") return goToPayment(payment, code);
      return router.replace(`/order/${code}`);
    }
    useCart.getState().clear();
    router.replace(`/order/${code}`);
  };

  const refused = (problem: Problem, before: CartQuoteResponse | null) => {
    if (problem.code === "TOTAL_CHANGED" && problem.quote) {
      // After a reload there is no earlier quote to compare with; the review shows the new one.
      if (before) setChange({ id, before, after: problem.quote });
      replace({ kind: "ready", quote: problem.quote, distanceKm: result.kind === "ready" ? result.distanceKm : undefined });
    } else if (problem.code === "SHOP_CLOSED") {
      setShop({ ...shop, isOpen: false, nextOpenAt: problem.nextOpenAt });
    } else if (problem.code === "PHONE_CODE_REQUIRED" || problem.code === "PHONE_CODE_WRONG") {
      // Also when the shop switched the check on after this page was opened.
      setCodeNeeded(true);
      setWrongCode({ code: phoneCode, detail: problem.detail ?? "That code is not right." });
    } else if (problem.unavailable) {
      replace({ kind: "refused", problem, lineKeys: lines.map((line) => line.key) });
    } else {
      setNotice(problem.detail ?? "We could not place that order. Check your details and try again.");
    }
  };

  const send = async (attempt: Attempt) => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setNotice("");
    const before = reviewed;
    let done = false;
    // Once more by itself: most dropped connections are back within a second.
    for (let tries = 0; tries < 2 && !done; tries++) {
      if (tries > 0) await pause(1_000);
      try {
        const answer = await post("/orders", attempt.body, orderCreateResponseSchema, { headers: { "Idempotency-Key": attempt.key } });
        done = true;
        if (answer.ok) return finish(answer.value, attempt);
        if (isFinal(answer.problem)) {
          releaseAttempt();
          refused(answer.problem, before);
        }
      } catch {
        // No answer. The attempt stays held, so the next try cannot order twice.
      }
    }
    busy.current = false;
    setSending(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    const first = FIELDS.find((field: FieldName) => errors[field]);
    if (first) return document.getElementById(`sc-${first}`)?.focus();
    if (!reviewed || !method || closed || overCashLimit) return;
    const attempt = holdAttempt({
      contact: { name: name.trim(), phone: tidyPhone(phone) },
      fulfilment:
        type === "DELIVERY" && point
          ? { type, address: address.trim(), ...point }
          : type === "DINE_IN"
            ? { type: "DINE_IN", tableNumber: Number(tableNumber) }
            : { type: "PICKUP" },
      lines: requestLines(lines),
      paymentMethod: method,
      reviewedTotalPaisa: reviewed.totalPaisa,
      ...(asksCode ? { phoneCode } : {}),
      // Sent so the server can claim the use. What it is worth is worked out
      // there again, not taken from anything this page says.
      ...(couponCode === null ? {} : { couponCode }),
    });
    if (attempt) void send(attempt);
  };

  if (finished) {
    return (
      <p role="status" className="py-16 text-lg font-bold">
        Order received. One moment…
      </p>
    );
  }

  if (unsure) {
    return (
      <div role="alert" data-unsure className="max-w-xl rounded-[1.6rem] bg-milk p-6">
        <h2 className="text-2xl font-bold">We lost the connection.</h2>
        <p className="mt-3">Your order may already be with us. Check now: this can never order twice.</p>
        <button type="button" onClick={() => void send(held)} className="btn btn-primary mt-6">
          Check my order
        </button>
      </div>
    );
  }

  if (!ready) return <p className="py-16 text-ink/70">Opening your cart…</p>;

  if (lines.length === 0) {
    return (
      <div className="py-10">
        <p className="text-2xl font-bold">Your cart is empty.</p>
        <Link href="/menu" className="btn btn-primary mt-6">
          See the menu
        </Link>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-6 [color-scheme:light] lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
      <fieldset disabled={sending} className="min-w-0 space-y-6">
        <legend className="sr-only">Your details</legend>

        <Card title="You">
          <Field id="sc-name" label="Name" value={name} onChange={(event) => setName(event.target.value)} error={shown.name} autoComplete="name" maxLength={80} required />
          <Field
            id="sc-phone"
            label="Mobile number"
            type="tel"
            inputMode="tel"
            hint="Like 0300 1234567. We use it for this order."
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            onBlur={() => setPhone(tidyPhone(phone))}
            error={shown.phone}
            autoComplete="tel"
            required
          />
          {/* TODO: confirm the extra contact field the client wants (e.g. email
              for receipts, or a second number). Add another <Field /> here,
              extend FIELDS / errorsIn in ./details.ts, extend contact on the
              order create schema in packages/shared/src/schemas/order-create.ts,
              then pass it through attempt.body.contact. */}
        </Card>

        <Card title="How are you ordering?">
          <div className="flex flex-col gap-3 sm:flex-row">
            <Choice name="type" checked={type === "DELIVERY"} onChange={() => { setType("DELIVERY"); saveOrderType({ type: "DELIVERY" }); }} disabled={!options.delivery}>
              Delivery
            </Choice>
            <Choice name="type" checked={type === "PICKUP"} onChange={() => { setType("PICKUP"); saveOrderType({ type: "PICKUP" }); }}>
              Takeaway
            </Choice>
            {options.tableCount > 0 ? (
              <Choice name="type" checked={type === "DINE_IN"} onChange={() => setType("DINE_IN")}>
                Dine-in
              </Choice>
            ) : null}
          </div>
          {!options.delivery && <p className="text-sm text-ink/70">Delivery is not available yet. Takeaway is.</p>}

          {type === "DINE_IN" ? (
            <Field
              id="sc-table"
              label="Table number"
              type="tel"
              inputMode="numeric"
              hint={`Enter the table you're sitting at (1–${options.tableCount}).`}
              value={tableNumber}
              onChange={(event) => {
                const next = event.target.value;
                setTableNumber(next);
                const n = Number(next);
                if (Number.isInteger(n) && n >= 1 && n <= options.tableCount) {
                  saveOrderType({ type: "DINE_IN", tableNumber: n });
                }
              }}
              error={shown.table}
              required
            />
          ) : null}

          {type === "DELIVERY" && options.delivery ? (
            <>
              <Field
                id="sc-address"
                label="Address"
                multiline
                hint="House or flat number, street and area."
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                error={shown.address}
                autoComplete="street-address"
                maxLength={300}
                required
              />
              <MapPin center={options.delivery.center} point={point} onPoint={setPoint} error={shown.pin} />
              <p className="text-sm text-ink/70">We deliver up to {options.delivery.maxRadiusKm} km from the shop.</p>
            </>
          ) : type === "PICKUP" ? (
            <div data-pickup>
              <p className="font-bold">Collect it from</p>
              {shopAddress.map((line) => (
                <p key={line}>{line}</p>
              ))}
              <p className="mt-3 font-bold">Hours</p>
              {hours.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          ) : null}
        </Card>

        <Card title="How you pay">
          {options.paymentMethods.length === 0 ? (
            <p>We cannot take payments right now. Please try again later.</p>
          ) : (
            <div className="space-y-3">
              {options.paymentMethods.map((candidate) => (
                <Choice key={candidate} name="payment" checked={method === candidate} onChange={() => setMethod(candidate)}>
                  {paymentLabel(candidate, type)}
                </Choice>
              ))}
              {overCashLimit && (
                <p role="alert" data-cash-limit className="rounded-2xl bg-crema p-4 font-semibold">
                  We take cash for orders up to {formatPkr(options.cash.capPaisa)}.{" "}
                  {options.paymentMethods.length > 1 ? "Choose another way to pay, or order a little less." : "Please order a little less."}
                </p>
              )}
              {asksCode && !overCashLimit && (
                <PhoneCode
                  phone={errors.phone ? null : tidyPhone(phone)}
                  value={phoneCode}
                  onChange={setPhoneCode}
                  onNoPhone={() => {
                    setTried(true);
                    document.getElementById("sc-phone")?.focus();
                  }}
                  error={shown.code}
                />
              )}
            </div>
          )}
        </Card>
      </fieldset>

      <div className="min-w-0 rounded-[1.6rem] bg-milk p-5 ring-1 ring-ink/10 sm:p-7 lg:sticky lg:top-24">
        <Review result={result} type={type} needsPin={needsPin} etaMinutes={shop.busyEtaMinutes} onPickup={() => setType("PICKUP")} onRetry={retry} onDropCoupon={() => setCoupon(null)} />

        {changed && (
          <div role="alert" data-total-changed className="mt-5 rounded-2xl bg-crema p-4 ring-2 ring-caramel">
            <p className="font-bold">Some prices changed while you were here.</p>
            <ul className="mt-2 space-y-1 text-sm">
              {quoteDiff(changed.before, changed.after).map((row) => (
                <li key={row.label}>
                  {row.label}: was {formatPkr(row.fromPaisa)}, now <strong>{formatPkr(row.toPaisa)}</strong>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm">Nothing has been ordered yet. Confirm below if you are happy with the new total.</p>
          </div>
        )}
        {notice && (
          <p role="alert" className="mt-5 rounded-2xl bg-crema p-4 font-semibold">
            {notice}
          </p>
        )}
        {closed && (
          <p role="alert" data-shop-closed className="mt-5 rounded-2xl bg-crema p-4 font-semibold">
            {closedLabel}. We cannot take orders while the shop is shut, but your cart will be here.
          </p>
        )}

        <button
          type="submit"
          data-place-order
          disabled={sending || closed || !method || overCashLimit || (!reviewed && !needsPin)}
          className="btn btn-primary mt-5 w-full disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? "Placing your order…" : changed && reviewed ? `Confirm new total · ${formatPkr(reviewed.totalPaisa)}` : reviewed ? `Place Order · ${formatPkr(reviewed.totalPaisa)}` : "Place Order"}
        </button>
      </div>
    </form>
  );
}
