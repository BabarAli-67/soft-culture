"use client";

import { useRef, type ReactNode } from "react";
import { gsap, ScrollTrigger, useGSAP } from "@/lib/gsap";

/**
 * Infinite marquee (pure CSS translate) that leans into scroll velocity:
 * a GSAP quickSetter skews the track and a timeScale tween speeds it up,
 * both easing back to rest. No layout work per frame.
 */
export function Marquee({
  children,
  className,
  duration = 38,
  reverse = false,
}: {
  children: ReactNode;
  className?: string;
  duration?: number;
  reverse?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = track.current;
      if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const setSkew = gsap.quickSetter(el, "skewX", "deg");
      const anims = el.getAnimations();
      let rate = 1;
      let skew = 0;
      let active = false;
      const st = ScrollTrigger.create({
        trigger: root.current,
        start: "top bottom",
        end: "bottom top",
        onToggle: (self) => (active = self.isActive),
        onUpdate: (self) => {
          const v = self.getVelocity();
          rate = Math.max(rate, 1 + Math.min(3, Math.abs(v) / 900));
          skew = gsap.utils.clamp(-7, 7, v / -350);
        },
      });
      // ease both back to rest every frame (only while on screen)
      const tick = () => {
        if (!active) return;
        rate += (1 - rate) * 0.06;
        skew *= 0.88;
        anims.forEach((a) => (a.playbackRate = rate));
        setSkew(skew);
      };
      gsap.ticker.add(tick);
      return () => {
        st.kill();
        gsap.ticker.remove(tick);
      };
    },
    { scope: root },
  );

  return (
    <div ref={root} className={`overflow-hidden ${className ?? ""}`}>
      <div
        ref={track}
        className="marquee-track"
        style={{
          ["--marquee-duration" as string]: `${duration}s`,
          animationDirection: reverse ? "reverse" : "normal",
        }}
      >
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden>
          {children}
        </div>
      </div>
    </div>
  );
}
