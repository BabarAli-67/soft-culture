import type { Metadata } from "next";
import { ReviewForm } from "./ReviewForm";

export const metadata: Metadata = {
  title: "Rate your order — Soft Culture",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-2xl font-semibold text-ink">Rate your order</h1>
      <ReviewForm token={token} />
    </main>
  );
}
