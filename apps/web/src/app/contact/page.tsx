import type { Metadata } from "next";
import { getShopStatus, ASSUME_OPEN } from "@/lib/api";
import { SITE } from "@/content/site";
import { ContactForm } from "./ContactForm";

export const metadata: Metadata = {
  title: `Contact — ${SITE.name}`,
  description: "Visit the shop, phone us, or send a message.",
  alternates: { canonical: "/contact" },
};

export default async function ContactPage() {
  const status = await getShopStatus().catch(() => ASSUME_OPEN);
  const openNow = status.isOpen;
  return (
    <main className="mx-auto max-w-5xl px-5 py-20 sm:px-10">
      <header>
        <h1 className="display text-giant">Contact</h1>
        <p className="mt-4 max-w-xl text-lg text-ink/70">Come in, call, WhatsApp, or drop a line below.</p>
      </header>

      <section className="mt-12 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">{SITE.name}</h2>
          <address className="mt-2 not-italic text-ink/80">
            {SITE.visit.address.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </address>
          <p className="mt-4">
            <span className="inline-flex items-center gap-2 text-sm">
              <span className={`inline-block h-2 w-2 rounded-full ${openNow ? "bg-emerald-500" : "bg-red-500"}`} aria-hidden />
              {openNow ? "Open right now" : "Closed just now"}
            </span>
          </p>
          <p className="mt-2 text-sm text-ink/70">
            <a href={SITE.support.href} className="underline">{SITE.support.label}</a>
          </p>

          <ul className="mt-6 flex gap-4 text-sm">
            {SITE.social.map((row) => (
              <li key={row.href}><a className="underline" href={row.href} rel="noopener noreferrer" target="_blank">{row.label}</a></li>
            ))}
          </ul>

          <iframe
            title="Where the shop is"
            src="https://www.google.com/maps/embed/v1/place?key=&q=Lahore,Pakistan"
            className="mt-8 h-72 w-full rounded-xl"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>

        <div>
          <h2 className="text-lg font-semibold text-ink">Send a message</h2>
          <ContactForm />
        </div>
      </section>
    </main>
  );
}
