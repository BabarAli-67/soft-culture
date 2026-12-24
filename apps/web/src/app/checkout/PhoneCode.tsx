import { useState } from "react";
import { phoneCodeResponseSchema } from "@sc/shared";
import { post } from "./api";
import { Field } from "./Field";

interface PhoneCodeProps {
  /** As the API wants it, or null while it is not a phone number yet. */
  phone: string | null;
  value: string;
  onChange: (code: string) => void;
  /** Called when a code is asked for without a proper number. */
  onNoPhone: () => void;
  error?: string;
}

/** Sends a code to the customer's phone and takes it back. The API does the checking. */
export function PhoneCode({ phone, value, onChange, onNoPhone, error }: PhoneCodeProps) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
  const sent = phone !== null && sentTo === phone;

  const send = async () => {
    if (!phone) return onNoPhone();
    setSending(true);
    setProblem("");
    try {
      const answer = await post("/otp/request", { phone }, phoneCodeResponseSchema);
      if (answer.ok) {
        setSentTo(phone);
        onChange("");
      } else setProblem(answer.problem.detail ?? "We could not send a code. Please try again.");
    } catch {
      setProblem("We could not reach the shop. Please try again.");
    }
    setSending(false);
  };

  return (
    <div data-phone-code className="space-y-3 rounded-2xl bg-crema p-4">
      <p>For cash orders we check your phone with a 6-digit code.</p>
      <button type="button" onClick={() => void send()} disabled={sending} className="btn btn-ink disabled:opacity-60">
        {sending ? "Sending…" : sent ? "Send a new code" : "Send me a code"}
      </button>
      <p role="status" className="text-sm">
        {sent && !problem ? `Sent to ${phone}. It works for 5 minutes.` : ""}
      </p>
      {problem && (
        <p role="alert" className="text-sm font-semibold">
          {problem}
        </p>
      )}
      <Field
        id="sc-code"
        label="Code from your phone"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, ""))}
        error={error}
      />
    </div>
  );
}
