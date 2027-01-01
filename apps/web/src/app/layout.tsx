import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Manrope, Rubik } from "next/font/google";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { UpsellModal } from "@/components/upsell/UpsellModal";
import { SITE } from "@/content/site";
import "./globals.css";

const rubik = Rubik({
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  variable: "--font-rubik",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const instrument = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["italic", "normal"],
  variable: "--font-instrument",
  display: "swap",
});

/** Link previews need the public address, so a production build stops without one. */
function siteUrl() {
  const value = process.env.NEXT_PUBLIC_SITE_URL;
  if (!value && process.env.NODE_ENV !== "production") return new URL("http://localhost:3000");
  if (!value || !/^https?:\/\//.test(value) || !URL.canParse(value)) {
    throw new Error(
      `NEXT_PUBLIC_SITE_URL is ${value ? "not a full web address" : "missing"}. ` +
        "Set it to the public address of the site, for example https://www.example.com. " +
        "To build on your own machine, copy apps/web/.env.example to apps/web/.env.",
    );
  }
  return new URL(value);
}

export const metadata: Metadata = {
  metadataBase: siteUrl(),
  title: `${SITE.name} — ${SITE.tagline}`,
  description: SITE.description,
  openGraph: {
    title: SITE.name,
    description: SITE.description,
    type: "website",
    images: [{ url: "/frames/hero/1920/0250.webp", width: 1920, height: 1080, alt: "Espresso poured over an iced latte" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0e0907",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
  modal,
}: Readonly<{ children: React.ReactNode; modal: React.ReactNode }>) {
  return (
    <html lang="en" className={`${rubik.variable} ${manrope.variable} ${instrument.variable}`} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <SmoothScroll>
          {children}
          {/* The @modal slot: empty unless a product route is intercepted into
              it, and inside SmoothScroll so the dialog can hold Lenis still. */}
          {modal}
          <UpsellModal />
        </SmoothScroll>
        <div aria-hidden className="grain" />
      </body>
    </html>
  );
}
