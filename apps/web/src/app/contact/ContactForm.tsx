"use client";

import { useState } from "react";
import { apiOrigin } from "@/lib/env";

export function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  const [human, setHuman] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    if (!human) {
      setProblem("Please tick the box to confirm you are a person.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiOrigin()}/v1/contact`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          phone: phone.trim() || undefined,
          subject,
          body,
          website,
          iAmHuman: human,
        }),
      });
      if (!response.ok) setProblem("We could not send your message. Try again in a moment.");
      else setSent(true);
    } catch {
      setProblem("No connection. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) return <p className="mt-6 text-ink/80">Thanks — we have your message and will be in touch.</p>;

  return (
    <form onSubmit={submit} className="mt-6 space-y-4">
      <label className="block">
        <span className="text-sm text-ink/70">Your name</span>
        <input required value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-lg border border-ink/20 p-3" maxLength={80} />
      </label>
      <label className="block">
        <span className="text-sm text-ink/70">Email</span>
        <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full rounded-lg border border-ink/20 p-3" />
      </label>
      <label className="block">
        <span className="text-sm text-ink/70">Phone (optional)</span>
        <input value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full rounded-lg border border-ink/20 p-3" />
      </label>
      <label className="block">
        <span className="text-sm text-ink/70">Subject</span>
        <input required value={subject} onChange={(event) => setSubject(event.target.value)} className="mt-1 w-full rounded-lg border border-ink/20 p-3" maxLength={160} />
      </label>
      <label className="block">
        <span className="text-sm text-ink/70">Your message</span>
        <textarea required value={body} onChange={(event) => setBody(event.target.value)} className="mt-1 w-full rounded-lg border border-ink/20 p-3" rows={5} maxLength={4000} />
      </label>

      {/* Honeypot — hidden from humans, a bot usually fills it. */}
      <div className="hidden" aria-hidden="true">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm text-ink/80">
        <input type="checkbox" checked={human} onChange={(event) => setHuman(event.target.checked)} />
        I am a person, not a bot.
      </label>

      {problem ? <p className="text-sm text-red-600">{problem}</p> : null}
      <button disabled={busy} className="rounded-full bg-ink px-5 py-2 text-cream">{busy ? "Sending…" : "Send"}</button>
    </form>
  );
}
