"use client";

import Image from "next/image";
import { useRef } from "react";
import { BeanMark } from "@/components/brand/Wordmark";
import { Marquee } from "@/components/motion/Marquee";
import { gsap, useGSAP } from "@/lib/gsap";

const STATS = [
  { value: 18, unit: "g", label: "Dose", copy: "Weighed to the decigram, every single shot." },
  { value: 9, unit: "bar", label: "Pressure", copy: "Classic pressure. No shortcuts, no bitterness." },
  { value: 28, unit: "s", label: "Extraction", copy: "The sweet spot between bright and bold." },
];

const BAND_A = ["Coffee", "Iced Coffee", "Teas", "Mocktails", "Energizer"];
const BAND_B = ["Pressed to order", "Slow-pulled", "Softly obsessed", "Poured, never rushed"];

function Band({ words, className, reverse }: { words: string[]; className: string; reverse?: boolean }) {
  return (
    <div className={`w-[115vw] -translate-x-[7.5vw] py-3 ${className}`}>
      <Marquee duration={30} reverse={reverse}>
        {words.map((w) => (
          <span key={w} className="display flex items-center gap-6 pr-6 text-[clamp(1.4rem,2.6vw,2.4rem)]">
            {w}
            <BeanMark className="h-[0.9em] w-auto opacity-90" />
          </span>
        ))}
      </Marquee>
    </div>
  );
}

const GRAINS = 16;

/**
 * "Pressed to order" — a coffee-true take on the press/stamp energy:
 * the bean-cup emblem drops from above and presses into the empty "O" of
 * the headline. Impact squashes the letters, rings out a shockwave and
 * kicks up coffee grounds; then a tamping photo irises open from the slot
 * and the three espresso numbers stamp in.
 */
export function PressMoment() {
  const root = useRef<HTMLElement>(null);
  const pin = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        const q = gsap.utils.selector(pin);
        const stage = q<HTMLElement>("[data-stage]")[0];
        const slot = q<HTMLElement>("[data-slot]")[0];
        const emblem = q<HTMLElement>("[data-emblem]")[0];
        const letters = q<HTMLElement>("[data-letter]");
        const reveal = q<HTMLElement>("[data-reveal-photo]")[0];

        // where the slot sits inside the stage (for the iris + start offset)
        const slotCenter = () => {
          const s = slot.getBoundingClientRect();
          const st = stage.getBoundingClientRect();
          return { x: s.left + s.width / 2 - st.left, y: s.top + s.height / 2 - st.top, w: st.width, h: st.height };
        };

        const impact = () => {
          const it = gsap.timeline();
          it.fromTo(
            letters,
            { scaleY: 0.78, scaleX: 1.08 },
            { scaleY: 1, scaleX: 1, duration: 0.9, ease: "elastic.out(1.1, 0.35)", stagger: { each: 0.018, from: "center" } },
          )
            .fromTo(stage, { x: -7 }, { x: 0, duration: 0.5, ease: "elastic.out(1.4, 0.2)" }, 0)
            .fromTo(q("[data-ring]"), { scale: 0.6, opacity: 0.9 }, { scale: 3.4, opacity: 0, duration: 0.9, ease: "power2.out" }, 0)
            .fromTo(
              q("[data-grain]"),
              { x: 0, y: 0, opacity: 1, scale: () => gsap.utils.random(0.6, 1.3) },
              {
                x: () => gsap.utils.random(-220, 220),
                y: () => gsap.utils.random(-170, 60),
                rotate: () => gsap.utils.random(-180, 180),
                opacity: 0,
                duration: () => gsap.utils.random(0.7, 1.2),
                ease: "power3.out",
              },
              0,
            );
        };

        gsap.set(q("[data-stat]"), { opacity: 0, yPercent: 40 });

        const tl = gsap.timeline({
          defaults: { ease: "none" },
          scrollTrigger: {
            trigger: pin.current,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.6,
            invalidateOnRefresh: true,
          },
        });

        // 1 — letters press in one by one
        tl.fromTo(
          q("[data-line='1'] [data-letter]"),
          { yPercent: -120, rotate: -10, opacity: 0 },
          { yPercent: 0, rotate: 0, opacity: 1, duration: 0.14, stagger: 0.022, ease: "back.out(2)" },
          0,
        ).fromTo(
          q("[data-line='2'] [data-letter]"),
          { yPercent: -120, rotate: 8, opacity: 0 },
          { yPercent: 0, rotate: 0, opacity: 1, duration: 0.14, stagger: 0.022, ease: "back.out(2)" },
          0.08,
        );

        // 2 — emblem descends from above, centred, and lands in the slot
        tl.fromTo(
          emblem,
          {
            x: () => slotCenter().w / 2 - slotCenter().x,
            // fully above the stage even at 3.4× scale
            y: () => -slotCenter().y - slot.offsetHeight * 2.4,
            scale: 3.4,
            rotate: -32,
          },
          { x: 0, y: 0, scale: 1, rotate: 0, duration: 0.3, ease: "power3.in" },
          0.12,
        )
          .fromTo(q("[data-shadow]"), { scale: 2.6, opacity: 0 }, { scale: 1, opacity: 0.7, duration: 0.3, ease: "power3.in" }, 0.12)
          .add(() => {
            if ((tl.scrollTrigger?.direction ?? 1) > 0) impact();
          }, 0.42);

        // 3 — tamping photo irises open from the slot
        tl.fromTo(
          reveal,
          { clipPath: () => `circle(0% at ${slotCenter().x}px ${slotCenter().y}px)` },
          { clipPath: () => `circle(150% at ${slotCenter().x}px ${slotCenter().y}px)`, duration: 0.3, ease: "power2.inOut" },
          0.48,
        ).fromTo(q("[data-photo]"), { scale: 1.3 }, { scale: 1, duration: 0.42, ease: "power2.out" }, 0.48);

        // 4 — numbers stamp in and count up
        q("[data-stat]").forEach((el, i) => {
          const num = el.querySelector<HTMLElement>("[data-num]");
          const target = Number(num?.dataset.num ?? 0);
          const counter = { v: 0 };
          tl.to(el, { opacity: 1, yPercent: 0, duration: 0.08, ease: "back.out(2)" }, 0.74 + i * 0.05).to(
            counter,
            {
              v: target,
              duration: 0.12,
              ease: "power1.out",
              onUpdate: () => {
                if (num) num.textContent = String(Math.round(counter.v));
              },
            },
            0.74 + i * 0.05,
          );
        });
        tl.to({}, { duration: 0.06 });

        return () => tl.scrollTrigger?.kill();
      });
      return () => mm.revert();
    },
    { scope: root },
  );

  const word = (text: string) =>
    text.split("").map((ch, i) => (
      <span key={i} data-letter className="inline-block origin-bottom will-change-transform">
        {ch === " " ? "\u00A0" : ch}
      </span>
    ));

  return (
    <section ref={root} id="press" aria-labelledby="press-title" className="relative bg-espresso text-crema">
      {/* crossing tape bands over the crema → espresso seam */}
      <div aria-hidden className="pointer-events-none relative z-10 -mt-14 h-28 overflow-hidden sm:-mt-16 sm:h-32">
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 rotate-[2.2deg]">
          <Band words={BAND_B} reverse className="bg-crema text-ink" />
        </div>
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 -rotate-[2.6deg]">
          <Band words={BAND_A} className="bg-caramel text-espresso shadow-[0_20px_40px_-20px_rgb(0_0_0/0.6)]" />
        </div>
      </div>

      <div ref={pin} className="relative h-[320svh] motion-reduce:h-auto">
        <div className="sticky top-0 h-svh overflow-hidden motion-reduce:relative motion-reduce:h-auto motion-reduce:py-28">
          {/* photo revealed through an iris from the emblem */}
          <div data-reveal-photo className="absolute inset-0 [clip-path:circle(0%_at_50%_50%)] motion-reduce:[clip-path:none]">
            <div data-photo className="absolute inset-0">
              <Image
                src="/images/press-tamp.jpg"
                alt="A barista tamping fresh coffee grounds into a portafilter"
                title="Tamped by hand"
                fill
                sizes="100vw"
                quality={80}
                className="object-cover"
              />
            </div>
            <div className="absolute inset-0 bg-[radial-gradient(75%_65%_at_50%_45%,rgb(14_9_7/0.22),rgb(14_9_7/0.82))]" />
          </div>

          <div data-stage className="relative flex h-full flex-col items-center justify-center px-5 text-center">
            <p className="eyebrow mb-6 text-honey sm:mb-8">03 — Pressed to order</p>
            <h2
              id="press-title"
              aria-label="Pressed to order."
              className="display leading-[0.84] text-[clamp(2.7rem,12.5vw,12rem)]"
            >
              <span data-line="1" className="block" aria-hidden>
                {word("PRESSED")}
              </span>
              <span data-line="2" className="block whitespace-nowrap" aria-hidden>
                {word("T")}
                <span data-slot className="relative mx-[0.02em] inline-block h-[0.8em] w-[0.72em] align-[-0.02em]">
                  {/* landing shadow + shockwave + grounds */}
                  <span
                    data-shadow
                    className="absolute inset-x-[8%] bottom-[-6%] h-[18%] rounded-[50%] bg-black opacity-0 blur-md"
                  />
                  <span data-ring className="absolute inset-0 rounded-full border-2 border-honey opacity-0" />
                  {Array.from({ length: GRAINS }, (_, i) => (
                    <span
                      key={i}
                      data-grain
                      className="absolute left-1/2 top-1/2 h-[0.06em] w-[0.04em] rounded-full bg-honey opacity-0"
                    />
                  ))}
                  <span data-emblem className="absolute inset-0 block text-caramel will-change-transform">
                    <BeanMark className="h-full w-full" />
                  </span>
                </span>
                {word(" ORDER.")}
              </span>
            </h2>

            <dl className="mt-10 grid w-full max-w-4xl grid-cols-3 gap-3 sm:mt-14 sm:gap-8">
              {STATS.map((s) => (
                <div key={s.label} data-stat className="border-t border-crema/20 pt-4 text-left">
                  <dt className="eyebrow text-[0.62rem] text-honey sm:text-[0.7rem]">{s.label}</dt>
                  <dd className="mt-2">
                    <span className="display text-[clamp(2rem,5vw,4.2rem)]">
                      <span data-num={s.value}>{s.value}</span>
                      <span className="ml-1 text-[0.45em] text-crema/70">{s.unit}</span>
                    </span>
                    <span className="mt-2 hidden text-sm leading-snug text-crema/65 sm:block">{s.copy}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}
