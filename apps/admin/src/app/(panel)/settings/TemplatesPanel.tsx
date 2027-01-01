"use client";

import { EVENT_WORDS, MESSAGE_CHANNELS, MESSAGE_EVENTS, type MessageChannel, type MessageEvent, type Settings, TEMPLATE_FIELDS } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

const CHANNEL_WORDS: Record<MessageChannel, string> = { sms: "Text message", whatsapp: "WhatsApp" };

const bodyOf = (settings: Settings, event: MessageEvent, channel: MessageChannel) =>
  settings.templates.find((row) => row.event === event && row.channel === channel)?.body ?? "";

/** What a message to a customer says. The sending itself arrives with . */
export function TemplatesPanel({ settings, reload }: { settings: Settings; reload: () => void }) {
  const { authAsk } = useSession();
  const [event, setEvent] = useState<MessageEvent>("order_placed");
  const [channel, setChannel] = useState<MessageChannel>("sms");
  const [body, setBody] = useState(() => bodyOf(settings, "order_placed", "sms"));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const pick = (nextEvent: MessageEvent, nextChannel: MessageChannel) => {
    setEvent(nextEvent);
    setChannel(nextChannel);
    setBody(bodyOf(settings, nextEvent, nextChannel));
    setDone(false);
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await authAsk("/admin/settings/templates", { method: "PUT", body: { event, channel, body, isActive: true } });
      setDone(true);
      reload();
    } catch (error) {
      setProblem(words(error, "The message could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="templates-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="templates-heading" className="text-xl font-semibold tracking-tight">
        What customers are told
      </h2>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="template-event" className="text-sm font-medium">
            When
          </label>
          <select
            id="template-event"
            value={event}
            onChange={(change) => pick(change.target.value as MessageEvent, channel)}
            className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          >
            {MESSAGE_EVENTS.map((one) => (
              <option key={one} value={one}>
                {EVENT_WORDS[one]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="template-channel" className="text-sm font-medium">
            Sent by
          </label>
          <select
            id="template-channel"
            value={channel}
            onChange={(change) => pick(event, change.target.value as MessageChannel)}
            className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          >
            {MESSAGE_CHANNELS.map((one) => (
              <option key={one} value={one}>
                {CHANNEL_WORDS[one]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4">
        <label htmlFor="template-body" className="text-sm font-medium">
          The message
        </label>
        <textarea
          id="template-body"
          rows={4}
          value={body}
          onChange={(change) => {
            setBody(change.target.value);
            setDone(false);
          }}
          className="mt-1 w-full rounded-md border border-input bg-transparent p-3 text-sm"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          You can use {TEMPLATE_FIELDS.map((one) => `{${one}}`).join(", ")}. Anything else in braces is refused.
        </p>
      </div>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}

      <div className="mt-4 flex items-center gap-3">
        <Button type="button" onClick={() => void save()} disabled={busy || body.trim() === ""}>
          {busy ? "Saving…" : "Save the message"}
        </Button>
        {done ? <span className="text-sm text-muted-foreground">Saved.</span> : null}
      </div>
    </section>
  );
}
