import type { Metadata } from "next";
import { ReorderClient } from "./ReorderClient";

/** The reorder page sits behind a token in the URL: no indexing. */
export const metadata: Metadata = {
  title: "Order again",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReorderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6 lg:px-8">
      <ReorderClient token={token} />
    </main>
  );
}
