import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { SessionProvider } from "@/lib/session";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Soft Culture staff", template: "%s · Soft Culture staff" },
  description: "The staff panel for Soft Culture.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#1a110c" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to the main part of the page
        </a>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
