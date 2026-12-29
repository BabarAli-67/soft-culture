import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Rider — Soft Culture",
  robots: { index: false, follow: false, nocache: true },
};

export default function RiderLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
