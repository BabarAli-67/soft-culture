"use client";

import { useRef, useState } from "react";
import manifestJson from "../../../../public/frames/hero/manifest.json";
import { Wordmark } from "@/components/brand/Wordmark";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { SITE } from "@/content/site";
import { FrameCanvas } from "./FrameCanvas";
import { LiquidPour } from "./LiquidPour";
import type { FrameManifest } from "./frame-store";

const manifest = manifestJson as FrameManifest;

/** Frames finish at 80% of the section; the final pour frame is then held
 *  while the WebGL liquid rises over it and settles into the next section's
 *  crema. */
const FRAME_END = 0.8;
const LIQUID_START = 0.8;
const pad = (n: number) => String(n).padStart(4, "0");

export function HeroSequence() {
  const sectionRef = useRef<HTMLElement>(null);
  const progress = useRef(0);
  const liquid = useRef(0);
  const counterRef = useRef<HTMLSpanElement>(null);
  const railRef = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(0);
  const reduced = usePrefersReducedMotion();

  useGSAP(
    () => {
      if (reduced) return;
      const q = gsap.utils.selector(sectionRef);

      // Intro: stamp the wordmark glyphs down one by one (load, not scroll).
      // The bean-cup O gets its own single tween (two tweens parsing one SVG
      // transform would bake each other's offsets).
      gsap.from(q("[data-intro-mark] [data-glyph]:not([data-glyph='o'])"), {
        yPercent: -70,
        scaleY: 1.35,
        opacity: 0,
        transformOrigin: "50% 100%",
        duration: 0.9,
        ease: "back.out(2.2)",
        stagger: { each: 0.055, from: "start" },
        delay: 0.15,
      });
      gsap.from(q("[data-intro-mark] [data-glyph='o']"), {
        yPercent: -90,
        rotate: -34,
        opacity: 0,
        transformOrigin: "50% 60%",
        duration: 1.5,
        ease: "elastic.out(1, 0.42)",
        delay: 0.22,
      });
      gsap.from(q("[data-intro-fade]"), {
        y: 18,
        opacity: 0,
        duration: 1,
        ease: "power3.out",
        stagger: 0.08,
        delay: 0.85,
      });

      // Playhead for the canvas
      ScrollTrigger.create({
        trigger: sectionRef.current,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          progress.current = Math.min(1, self.progress / FRAME_END);
          liquid.current = Math.max(0, (self.progress - LIQUID_START) / (1 - LIQUID_START));
          if (railRef.current) railRef.current.style.transform = `scaleY(${self.progress})`;
        },
      });

      // Copy chapters, timed to the film's shots (timeline length = 1 = whole section)
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: sectionRef.current, start: "top top", end: "bottom bottom", scrub: true },
      });

      tl.to(q("[data-chapter='intro']"), { opacity: 0, scale: 1.08, yPercent: -12, filter: "blur(6px)", duration: 0.08 }, 0.04)
        .to(q("[data-scroll-cue]"), { opacity: 0, duration: 0.03 }, 0.02);

      const chapter = (name: string, inAt: number, outAt: number) => {
        const items = q(`[data-chapter='${name}'] [data-reveal]`);
        tl.set(q(`[data-chapter='${name}']`), { visibility: "visible" }, inAt - 0.001)
          .fromTo(
            items,
            { yPercent: 60, opacity: 0, rotate: -2.5 },
            { yPercent: 0, opacity: 1, rotate: 0, duration: 0.05, stagger: 0.012, ease: "power2.out" },
            inAt,
          )
          .to(items, { yPercent: -40, opacity: 0, duration: 0.04, stagger: 0.008, ease: "power1.in" }, outAt);
      };
      chapter("splash", 0.125, 0.28);
      chapter("layer", 0.33, 0.48);

      // final CTA chapter: holds through the last frames, then clears the
      // stage just before the liquid's pour stream arrives
      const pourItems = q("[data-chapter='pour'] [data-reveal]");
      tl.set(q("[data-chapter='pour']"), { visibility: "visible", pointerEvents: "auto" }, 0.539)
        .fromTo(
          pourItems,
          { yPercent: 60, opacity: 0, rotate: -2.5 },
          { yPercent: 0, opacity: 1, rotate: 0, duration: 0.06, stagger: 0.012, ease: "power2.out" },
          0.54,
        )
        .to(pourItems, { yPercent: -30, opacity: 0, duration: 0.035, stagger: 0.006, ease: "power1.in" }, 0.775)
        .set(q("[data-chapter='pour']"), { pointerEvents: "none" }, 0.81)
        .to({}, { duration: 0.001 }, 1);

      // subtle push-in of the whole stage for depth
      tl.fromTo(q("[data-stage]"), { scale: 1 }, { scale: 1.06, duration: 1 }, 0);
    },
    { scope: sectionRef, dependencies: [reduced] },
  );

  return (
    <section
      ref={sectionRef}
      id="top"
      aria-label="Soft Culture — the pour, a scroll-driven film"
      className="relative h-[560vh] motion-reduce:h-svh"
    >
      <div className="sticky top-0 h-svh w-full overflow-hidden bg-espresso">
        {/* ---------------- film ---------------- */}
        <div data-stage className="absolute inset-0 will-change-transform">
          {/* LCP poster: first frame, art-directed for portrait screens */}
          <picture>
            {manifest.portrait && (
              <source
                media="(orientation: portrait)"
                srcSet={`/frames/hero/${manifest.portrait.dir}/${pad(reduced ? manifest.count : 1)}.webp`}
              />
            )}
            { }
            <img
              src={`/frames/hero/1920/${pad(reduced ? manifest.count : 1)}.webp`}
              alt=""
              aria-hidden="true"
              fetchPriority="high"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          </picture>
          {!reduced && (
            <FrameCanvas
              manifest={manifest}
              progress={progress}
              counterRef={counterRef}
              onLoadProgress={(r) => setLoaded(r)}
              onReady={() => setReady(true)}
              label="Cream folding into coffee, a splash, then espresso poured over an iced latte ringed by coffee beans."
              className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}
            />
          )}
        </div>

        {/* legibility: vignette + bottom fade */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_85%_at_50%_45%,transparent_35%,rgb(14_9_7/0.72)_100%)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-espresso/85 to-transparent" />

        {/* ---------------- chapter: intro ---------------- */}
        <div data-chapter="intro" className="absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          <h1 className="sr-only">Soft Culture — coffee, iced coffee, teas, mocktails and energizers</h1>
          <Wordmark
            data-intro-mark
            aria-hidden="true"
            title="Soft Culture"
            className="w-[min(78vw,640px)] text-crema drop-shadow-[0_12px_40px_rgb(0_0_0/0.45)]"
          />
          <p data-intro-fade className="eyebrow mt-8 text-crema/85 sm:mt-10">
            {SITE.categories.join("  ·  ")}
          </p>
          <p data-intro-fade className="serif-accent mt-4 text-2xl text-honey sm:text-3xl">
            {SITE.tagline}
          </p>
          {/* reduced motion: the CTA lives here instead of the scroll chapter */}
          <div className="mt-8 hidden flex-wrap justify-center gap-3 motion-reduce:flex">
            <a href="#menu" className="btn btn-primary" title="Browse the Soft Culture menu">
              Shop the menu
            </a>
            <a href="#pour" className="btn btn-ghost" title="See how we pour">
              Watch the pour
            </a>
          </div>
        </div>

        {/* ---------------- chapter: splash ---------------- */}
        <div
          data-chapter="splash"
          className="invisible absolute inset-x-0 bottom-[14vh] px-5 sm:px-10 lg:bottom-[12vh] lg:px-16 motion-reduce:hidden"
        >
          <p data-reveal className="eyebrow mb-5 text-honey">No. 01 — The Splash</p>
          <h2 className="display text-giant text-crema [text-shadow:0_4px_40px_rgb(14_9_7/0.45)]">
            <span data-reveal className="block">Made loud.</span>
            <span data-reveal className="serif-accent block text-[1.08em] leading-[0.95] text-honey">
              sipped soft.
            </span>
          </h2>
        </div>

        {/* ---------------- chapter: layer ---------------- */}
        <div
          data-chapter="layer"
          className="invisible absolute inset-y-0 right-0 flex max-w-[44rem] flex-col justify-end px-5 pb-[14vh] text-right sm:justify-center sm:px-10 sm:pb-0 lg:px-16 motion-reduce:hidden"
        >
          <p data-reveal className="eyebrow mb-5 text-honey">No. 02 — The Layer</p>
          <h2 className="display text-giant text-crema [text-shadow:0_4px_40px_rgb(14_9_7/0.45)]">
            <span data-reveal className="block">Iced,</span>
            <span data-reveal className="block">layered,</span>
            <span data-reveal className="serif-accent block text-[1.08em] leading-[0.95] text-honey">unhurried.</span>
          </h2>
          <p data-reveal className="ml-auto mt-6 max-w-sm text-base leading-relaxed text-crema/80 sm:text-lg">
            Espresso pulled over cold milk and slow-melting ice. The marble is the point.
          </p>
        </div>

        {/* ---------------- chapter: pour (CTA) ---------------- */}
        <div
          data-chapter="pour"
          className="invisible absolute inset-x-0 bottom-[10vh] flex flex-col items-center px-5 text-center motion-reduce:hidden"
        >
          <p data-reveal className="eyebrow mb-5 text-honey">No. 03 — The Pour</p>
          <h2 className="display text-giant text-crema [text-shadow:0_4px_40px_rgb(14_9_7/0.45)]">
            <span data-reveal className="block">Pour yourself</span>
            <span data-reveal className="serif-accent block text-[1.08em] leading-[0.95] text-honey">a culture.</span>
          </h2>
          <div data-reveal className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a href="#menu" className="btn btn-primary" title="Browse the Soft Culture menu">
              Shop the menu
              <span aria-hidden>→</span>
            </a>
            <a href="#pour" className="btn btn-ghost" title="See how we pour">
              Watch the pour
            </a>
          </div>
        </div>

        {/* ---------------- HUD ---------------- */}
        <div
          data-scroll-cue
          className="absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-3 motion-reduce:hidden"
          aria-hidden
        >
          <span className="eyebrow text-[0.62rem] text-crema/70">Scroll to pour</span>
          <span className="relative h-10 w-px overflow-hidden bg-crema/20">
            <span className="absolute inset-x-0 top-0 h-1/2 animate-[scroll-cue_1.8s_var(--ease-soft)_infinite] bg-honey" />
          </span>
        </div>

        <div className="pointer-events-none absolute bottom-6 left-5 hidden items-center gap-3 font-mono text-[0.68rem] tracking-[0.2em] text-crema/60 sm:flex sm:left-10 lg:left-16 motion-reduce:hidden" aria-hidden>
          <span>SC—FILM 01</span>
          <span className="h-px w-8 bg-crema/30" />
          <span>
            <span ref={counterRef}>001</span>/{manifest.count}
          </span>
          {loaded < 1 && (
            <span className="ml-2 text-honey/80 transition-opacity">brewing {Math.round(loaded * 100)}%</span>
          )}
        </div>

        <div className="absolute right-5 top-1/2 hidden h-40 w-px -translate-y-1/2 bg-crema/15 sm:block sm:right-10 lg:right-16 motion-reduce:hidden" aria-hidden>
          <span ref={railRef} className="absolute inset-0 origin-top scale-y-0 bg-honey" />
        </div>

        {/* ---------------- liquid pour transition (single WebGL context) ---------------- */}
        {!reduced && <LiquidPour progress={liquid} className="pointer-events-none absolute inset-0 z-20" />}
      </div>
    </section>
  );
}
