import type { Metadata, Viewport } from "next";
import { Instrument_Serif, Manrope, Rubik } from "next/font/google";
import { SmoothScroll } from "@/components/motion/SmoothScroll";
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

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${rubik.variable} ${manrope.variable} ${instrument.variable}`}>
      <body>
        <SmoothScroll>{children}</SmoothScroll>
        <div aria-hidden className="grain" />
      </body>
    </html>
  );
}
