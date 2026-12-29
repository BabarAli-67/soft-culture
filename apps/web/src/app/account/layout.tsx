import type { Metadata } from "next";
import type { ReactNode } from "react";

/**
 * My Account is not for search engines: everything behind the sign-in is a
 * customer's own, and a listing of it would be no good to anyone.
 */
export const metadata: Metadata = {
  title: "Account",
  robots: { index: false, follow: false, nocache: true },
};

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-12 sm:px-6 lg:px-8">
      {children}
    </main>
  );
}
