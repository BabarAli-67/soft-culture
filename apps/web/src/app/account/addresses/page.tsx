"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { customerAddressesListSchema, type CustomerAddressesList } from "@sc/shared";
import { type FormEvent, useEffect, useState } from "react";
import { delMe, getMe, postMe, why } from "@/lib/account/api";

/** Saved addresses. Each has a label, the written address and a map point. */
export default function AccountAddressesPage() {
  const router = useRouter();
  const [data, setData] = useState<CustomerAddressesList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("Home");
  const [text, setText] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");

  useEffect(() => {
    void (async () => {
      const answer = await getMe("/me/addresses", customerAddressesListSchema);
      if (!answer.ok) {
        if (answer.problem.status === 401) router.replace("/account/sign-in?from=/account/addresses");
        else setProblem(why(answer.problem, "Your addresses could not be read."));
        return;
      }
      setData(answer.value);
    })();
  }, [router]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const answer = await postMe(
      "/me/addresses",
      { label: label.trim(), text: text.trim(), lat: Number(lat), lng: Number(lng) },
      customerAddressesListSchema,
    );
    setBusy(false);
    if (!answer.ok) {
      setProblem(why(answer.problem, "That address could not be saved."));
      return;
    }
    setData(answer.value);
    setText("");
    setLat("");
    setLng("");
  };

  const remove = async (id: string) => {
    const answer = await delMe(`/me/addresses/${id}`, customerAddressesListSchema);
    if (!answer.ok) {
      setProblem(why(answer.problem, "That address could not be removed."));
      return;
    }
    setData(answer.value);
  };

  if (problem !== null) return <p role="alert" className="text-sm text-mocha">{problem}</p>;
  if (data === null) return <p className="text-sm text-ink/60">Reading your addresses…</p>;

  return (
    <>
      <p className="eyebrow text-bark"><Link href="/account" className="underline underline-offset-2">Account</Link></p>
      <h1 className="display mt-2 text-3xl">Saved addresses</h1>

      {data.addresses.length === 0 ? (
        <p className="mt-6 text-sm text-ink/70">Nothing saved yet.</p>
      ) : (
        <ul className="mt-6 divide-y divide-ink/10">
          {data.addresses.map((address) => (
            <li key={address.id} className="py-4">
              <div className="flex items-baseline justify-between gap-4">
                <p className="font-bold">{address.label}</p>
                <button type="button" onClick={() => void remove(address.id)} className="text-sm underline underline-offset-2">
                  Remove
                </button>
              </div>
              <p className="mt-1 text-sm text-ink/70">{address.text}</p>
              <p className="mt-1 text-xs text-ink/50">
                {address.lat.toFixed(4)}, {address.lng.toFixed(4)}
              </p>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={(event) => void add(event)} className="mt-10 space-y-4 rounded-2xl bg-milk p-4 ring-1 ring-ink/10">
        <h2 className="text-lg font-bold">Add an address</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Home, work, …"
            required
            maxLength={40}
            className="h-10 rounded-full bg-background px-4 ring-1 ring-ink/10"
          />
          <input
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="The address, as written"
            required
            maxLength={300}
            className="h-10 rounded-full bg-background px-4 ring-1 ring-ink/10"
          />
          <input
            value={lat}
            onChange={(event) => setLat(event.target.value)}
            inputMode="decimal"
            placeholder="Latitude"
            required
            className="h-10 rounded-full bg-background px-4 ring-1 ring-ink/10"
          />
          <input
            value={lng}
            onChange={(event) => setLng(event.target.value)}
            inputMode="decimal"
            placeholder="Longitude"
            required
            className="h-10 rounded-full bg-background px-4 ring-1 ring-ink/10"
          />
        </div>
        <button type="submit" disabled={busy} className="h-10 rounded-full bg-ink px-6 text-sm font-semibold text-milk disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
    </>
  );
}
