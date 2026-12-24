"use client";

import { useSyncExternalStore } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { StampText } from "@/components/motion/StampText";
import { SITE } from "@/content/site";

const noUpdates = () => () => {};

export function SiteFooter() {
  // The page is built once and served for months, so the visitor's browser fills
  // in the year. The built HTML leaves it out instead of showing an old one.
  const year = useSyncExternalStore(
    noUpdates,
    () => new Date().getFullYear(),
    () => null,
  );
  return (
    <footer id="visit" aria-labelledby="footer-title" className="relative overflow-hidden bg-espresso text-crema">
      <h2 id="footer-title" className="sr-only">
        Visit Soft Culture
      </h2>
      <div className="mx-auto max-w-[96rem] px-5 pt-28 sm:px-10 lg:px-16 lg:pt-36">
        <div className="flex flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
          <StampText
            as="p"
            text="Come for the coffee. / _stay for the culture._"
            className="display text-big max-w-4xl"
            serifClassName="serif-accent text-honey"
          />
          <a href="#top" className="btn btn-ghost self-start lg:self-auto" title="Back to the top of the page">
            Back to the top <span aria-hidden>↑</span>
          </a>
        </div>

        <div className="mt-20 grid gap-10 border-t border-crema/15 pt-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <h3 className="eyebrow mb-4 text-honey">Visit</h3>
            <address className="not-italic leading-relaxed text-crema/75">
              {SITE.visit.address.map((l) => (
                <span key={l} className="block">
                  {l}
                </span>
              ))}
            </address>
          </div>
          <div>
            <h3 className="eyebrow mb-4 text-honey">Hours</h3>
            <ul className="leading-relaxed text-crema/75">
              {SITE.visit.hours.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="eyebrow mb-4 text-honey">Menu</h3>
            <ul className="space-y-1 text-crema/75">
              {SITE.categories.map((c) => (
                <li key={c}>
                  <a href="#menu" className="transition-colors hover:text-crema">
                    {c}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="eyebrow mb-4 text-honey">Follow</h3>
            <ul className="space-y-1 text-crema/75">
              {SITE.social.map((s) => (
                <li key={s.label}>
                  <a href={s.href} target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-crema">
                    {s.label} <span aria-hidden>↗</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-20 max-w-[96rem] px-5 sm:px-10 lg:px-16">
        <Wordmark variant="inline" aria-hidden="true" className="w-full text-caramel" />
      </div>

      <div className="mx-auto flex max-w-[96rem] flex-col gap-2 px-5 py-8 text-xs text-crema/50 sm:flex-row sm:justify-between sm:px-10 lg:px-16">
        <p>© {year} Soft Culture. All pours reserved.</p>
        <p>Coffee · Iced Coffee · Teas · Mocktails · Energizer</p>
      </div>
    </footer>
  );
}
