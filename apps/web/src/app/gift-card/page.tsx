import type { Metadata } from "next";
import { GiftCardForm } from "./GiftCardForm";

export const metadata: Metadata = {
  title: "Gift cards — Soft Culture",
  description: "Buy one, check a balance.",
  alternates: { canonical: "/gift-card" },
};

export default function GiftCardPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-20 sm:px-10">
      <h1 className="display text-giant">Gift cards</h1>
      <p className="mt-4 text-lg text-ink/70">Pick an amount, we&apos;ll send a code and PIN to the recipient on WhatsApp.</p>
      <GiftCardForm />
    </main>
  );
}
