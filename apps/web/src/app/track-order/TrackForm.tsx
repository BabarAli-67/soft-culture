"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { orderCodeSchema, trackingResponseSchema } from "@sc/shared";
import { Field } from "@/app/checkout/Field";
import { get } from "@/app/checkout/api";
import { errorsIn, tidyPhone } from "@/app/checkout/details";
import { rememberPhone } from "@/app/order/[code]/remembered-phone";

type State = { kind: "ready" } | { kind: "asking" } | { kind: "no" } | { kind: "busy" } | { kind: "offline" };

/** The same sentence whatever is wrong with the pair, so nobody can go fishing. */
const NOT_FOUND = "We could not find an order with that number. Please check and try again.";

export function TrackForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [tried, setTried] = useState(false);
  const [state, setState] = useState<State>({ kind: "ready" });

  const codeError = orderCodeSchema.safeParse(code).success ? undefined : "An order number looks like SC-7K2M9X.";
  // Phone is now optional: only validated when the customer actually typed one.
  const phoneError = phone.trim() === ""
    ? undefined
    : errorsIn({ name: "-", phone, type: "PICKUP", address: "", point: null, code: null, tableNumber: null, tableCount: 0 }).phone;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    if (codeError) return document.getElementById("sc-code")?.focus();
    if (phoneError) return document.getElementById("sc-phone")?.focus();

    const number = orderCodeSchema.parse(code);
    const mobile = phone.trim() === "" ? "" : tidyPhone(phone);
    setState({ kind: "asking" });
    try {
      const answer = await get(
        `/orders/${number}/track`,
        mobile ? { phone: mobile } : {},
        trackingResponseSchema,
      );
      if (!answer.ok) return setState({ kind: answer.problem.status === 429 ? "busy" : "no" });
      // Kept for this tab only, so the order page opens without asking again and the
      // number stays out of the address bar. Only if they actually proved ownership.
      if (mobile) rememberPhone(number, mobile);
      router.push(`/order/${number}`);
    } catch {
      setState({ kind: "offline" });
    }
  }

  const problem =
    state.kind === "no"
      ? NOT_FOUND
      : state.kind === "busy"
        ? "That is a lot of tries in one minute. Please wait a minute and try again."
        : state.kind === "offline"
          ? "We could not reach the shop just now. Please try again in a moment."
          : null;

  return (
    <form noValidate onSubmit={submit} className="mt-8 max-w-md space-y-4" data-track-form>
      {problem && (
        <p role="alert" className="font-semibold" data-problem>
          {problem}
        </p>
      )}
      <Field
        id="sc-code"
        label="Order number"
        autoComplete="off"
        value={code}
        onChange={(event) => setCode(event.target.value.toUpperCase())}
        error={tried ? codeError : undefined}
      />
      <Field
        id="sc-phone"
        label="Mobile number (optional)"
        hint="Add it to see rider contact and live updates. Without it you see items and status."
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        error={tried ? phoneError : undefined}
      />
      <button type="submit" className="btn btn-primary" disabled={state.kind === "asking"}>
        {state.kind === "asking" ? "Looking…" : "Show my order"}
      </button>
    </form>
  );
}
