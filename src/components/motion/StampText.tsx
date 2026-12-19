"use client";

import { motion, useReducedMotion, type Variants } from "motion/react";
import { Fragment, type ElementType } from "react";

/**
 * Display headline whose words "stamp" down one at a time — dropped from
 * above, oversized, then slammed into place on a stiff spring.
 *
 * Markup in `text`:
 *   " / "      line break
 *   *word*     accent colour
 *   _word_     serif italic accent
 */

type Tag = "h1" | "h2" | "h3" | "p";

type Props = {
  text: string;
  as?: Tag;
  className?: string;
  accentClassName?: string;
  serifClassName?: string;
  delay?: number;
  stagger?: number;
};

type Word = { text: string; kind: "plain" | "accent" | "serif" };

const MARKERS: Record<string, Word["kind"]> = { "*": "accent", _: "serif" };

/** Splits into lines → words; markers may span several words (`_down for._`). */
function parse(text: string): Word[][] {
  let open: Word["kind"] = "plain";
  return text.split(" / ").map((line) =>
    line
      .split(" ")
      .filter(Boolean)
      .map((raw): Word => {
        let w = raw;
        let kind = open;
        const first = MARKERS[w[0]];
        if (open === "plain" && first) {
          kind = first;
          open = first;
          w = w.slice(1);
        }
        // closing marker, optionally followed by punctuation
        const close = w.match(/^(.*?)([*_])([.,!?:;]*)$/);
        if (close && MARKERS[close[2]] === open) {
          w = close[1] + close[3];
          open = "plain";
        }
        return { text: w, kind };
      }),
  );
}

const word: Variants = {
  hidden: { y: "-0.6em", scale: 1.28, rotate: -5, opacity: 0 },
  visible: {
    y: "0em",
    scale: 1,
    rotate: 0,
    opacity: 1,
    transition: { type: "spring", stiffness: 560, damping: 24, mass: 0.9 },
  },
};

export function StampText({
  text,
  as = "h2",
  className,
  accentClassName = "text-caramel",
  serifClassName = "serif-accent",
  delay = 0,
  stagger = 0.075,
}: Props) {
  const reduced = useReducedMotion();
  const lines = parse(text);
  const MotionTag = motion[as] as ElementType;

  return (
    <MotionTag
      className={className}
      initial={reduced ? "visible" : "hidden"}
      whileInView="visible"
      viewport={{ once: true, amount: 0.5 }}
      transition={{ staggerChildren: stagger, delayChildren: delay }}
    >
      {lines.map((ln, li) => (
        <span key={li} className="block">
          {ln.map((w, wi) => (
            <Fragment key={wi}>
              <motion.span
                variants={word}
                className={`inline-block origin-bottom will-change-transform ${
                  w.kind === "accent" ? accentClassName : w.kind === "serif" ? serifClassName : ""
                }`}
              >
                {w.text}
              </motion.span>
              {wi < ln.length - 1 && " "}
            </Fragment>
          ))}
        </span>
      ))}
    </MotionTag>
  );
}
