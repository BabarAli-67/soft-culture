"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { STORIES } from "@/content/site";
import { StampText } from "@/components/motion/StampText";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

const LAND_ROTATION = [-1.5, 2.2, -2.6, 1.2];
const ENTRY_ROTATION = [0, 9, -8, 7];

/**
 * "The Pour Edit" — editorial, Pour-Club-style rhythm: a pinned stage where
 * tall photo cards are dealt onto a stack one by one (scrubbed), the card
 * underneath sinking and dimming, while the story index on the left advances.
 */
export function PourEditorial() {
  const root = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const q = gsap.utils.selector(pin);
        const cards = q<HTMLElement>("[data-card]");
        const shades = q<HTMLElement>("[data-shade]");
        const photos = q<HTMLElement>("[data-photo]");
        const n = cards.length;
        const stack = cards[0].parentElement!;

        // park waiting cards just below the viewport, whatever the layout
        // (on phones the stack is short and sits above the story text)
        const parkedY = () => {
          const top = stack.offsetTop; // relative to the sticky stage
          return ((window.innerHeight - top) / stack.offsetHeight) * 100 + 8;
        };

        cards.forEach((c, i) => gsap.set(c, { zIndex: i + 1, rotate: i === 0 ? LAND_ROTATION[0] : undefined }));
        gsap.set(photos.slice(1), { scale: 1.25 });

        const tl = gsap.timeline({
          defaults: { ease: "power2.inOut" },
          // follow the smoothed playhead (not raw scroll) so the index never
          // disagrees with the card on top; power3.out lands a card visually
          // at ~35% of its tween, hence the +0.65 bias
          onUpdate() {
            const idx = Math.max(0, Math.min(n - 1, Math.floor(this.time() + 0.65)));
            setActive((prev) => (prev === idx ? prev : idx));
          },
          scrollTrigger: {
            trigger: pin.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.7,
            invalidateOnRefresh: true,
          },
        });

        for (let i = 1; i < n; i++) {
          const at = i - 1;
          tl.fromTo(
            cards[i],
            { yPercent: parkedY, rotate: ENTRY_ROTATION[i] },
            { yPercent: 0, rotate: LAND_ROTATION[i], duration: 1, ease: "power3.out" },
            at,
          )
            .to(photos[i], { scale: 1, duration: 1, ease: "power2.out" }, at)
            .to(cards[i - 1], { scale: 0.9, yPercent: -5, rotate: LAND_ROTATION[i - 1] * 2, duration: 1 }, at)
            .to(shades[i - 1], { opacity: 0.6, duration: 1 }, at);
        }
        tl.to({}, { duration: 0.35 }); // hold on the last card

        return () => tl.scrollTrigger?.kill();
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const refresh = () => ScrollTrigger.refresh();

  return (
    <section ref={root} id="pour" aria-labelledby="pour-title" className="relative bg-crema text-ink">
      {/* -------- header -------- */}
      <header className="mx-auto grid max-w-[96rem] gap-10 px-5 pb-16 pt-28 sm:px-10 lg:grid-cols-[1.5fr_1fr] lg:items-end lg:px-16 lg:pb-24 lg:pt-40">
        <div>
          <p className="eyebrow mb-6 text-bark">02 — The Pour Edit</p>
          <StampText
            text="Four pours / worth *slowing* / _down for._"
            className="display text-giant"
            accentClassName="text-caramel"
            serifClassName="serif-accent text-bark"
          />
          <h2 id="pour-title" className="sr-only">
            The Pour Edit — four pours worth slowing down for
          </h2>
        </div>
        <p className="max-w-md text-lg leading-relaxed text-ink/70">
          Every drink on our bar is built around one movement — a pull, a pour, a whisk, a float. Scroll the edit; each
          card is a glass we&apos;d hand you first.
        </p>
      </header>

      {/* -------- pinned stack -------- */}
      <div ref={pin} className="relative" style={{ height: `${STORIES.length * 95}svh` }}>
        <div className="sticky top-0 mx-auto grid h-svh max-w-[96rem] grid-rows-[auto_1fr] items-center gap-6 px-5 pb-8 pt-24 sm:px-10 lg:grid-cols-[1fr_1.05fr] lg:grid-rows-1 lg:gap-16 lg:px-16 lg:py-0">
          {/* story index */}
          <ol className="order-2 lg:order-1" aria-label="Pour stories">
            {STORIES.map((s, i) => {
              const on = i === active;
              return (
                <li
                  key={s.index}
                  aria-current={on ? "step" : undefined}
                  className={`border-t border-ink/15 transition-colors duration-500 last:border-b ${
                    on ? "" : "max-lg:hidden"
                  }`}
                >
                  <div className="flex items-baseline gap-5 py-4 lg:py-5">
                    <span className={`font-mono text-xs tracking-widest ${on ? "text-caramel" : "text-ink/40"}`}>
                      {s.index}
                    </span>
                    <h3
                      className={`display text-big transition-all duration-500 ${
                        on ? "text-ink" : "text-ink/25"
                      }`}
                    >
                      {s.title}
                    </h3>
                    <span className={`eyebrow ml-auto hidden sm:inline ${on ? "text-bark" : "text-ink/30"}`}>
                      {s.drink}
                    </span>
                  </div>
                  <div
                    className={`grid transition-[grid-template-rows,opacity] duration-700 ease-[var(--ease-soft)] ${
                      on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <p className="max-w-md pb-4 text-base leading-relaxed text-ink/70 lg:text-lg">{s.copy}</p>
                      <ul className="flex flex-wrap gap-2 pb-6" aria-label={`${s.drink} specs`}>
                        {s.specs.map((spec) => (
                          <li
                            key={spec}
                            className="rounded-full border border-ink/15 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-ink/75"
                          >
                            {spec}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          {/* card stack */}
          <div className="relative order-1 mx-auto aspect-[4/5] h-[46svh] max-w-full lg:order-2 lg:h-[76svh]">
            {STORIES.map((s, i) => (
              <figure
                key={s.index}
                data-card
                className="absolute inset-0 overflow-hidden rounded-[1.75rem] bg-mocha shadow-[0_40px_80px_-30px_rgb(20_14_10/0.55)] will-change-transform motion-reduce:hidden motion-reduce:first:block"
              >
                <div data-photo className="absolute inset-0 will-change-transform">
                  <Image
                    src={s.image.src}
                    alt={s.image.alt}
                    title={`${s.title} — ${s.drink}`}
                    fill
                    sizes="(min-width: 1024px) 40vw, 80vw"
                    quality={80}
                    className="object-cover"
                    onLoad={i === 0 ? refresh : undefined}
                  />
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-espresso/80 via-espresso/10 to-espresso/30" />
                <div data-shade className="absolute inset-0 bg-espresso opacity-0" />
                <figcaption className="absolute inset-0 flex flex-col justify-between p-6 text-crema sm:p-8">
                  <div className="flex items-center justify-between">
                    <span className="eyebrow rounded-full bg-crema/15 px-3 py-1.5 backdrop-blur-md">{s.drink}</span>
                    <span className="font-mono text-xs tracking-widest text-crema/80">
                      {s.index} / {String(STORIES.length).padStart(2, "0")}
                    </span>
                  </div>
                  <div>
                    <p className="display text-[clamp(2.4rem,5vw,4.6rem)]">{s.title}</p>
                    <p className="mt-2 text-sm text-crema/75">{s.specs.join("  ·  ")}</p>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
