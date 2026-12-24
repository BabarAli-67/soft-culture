"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "motion/react";
import { useState } from "react";
import type { Product } from "@sc/shared";
import { formatPkr } from "@/lib/format";
import { QuickAddButton } from "./QuickAddButton";

/** Where a product's own page lives. The modal over it arrives in SC-2.6. */
export const productHref = (slug: string) => `/menu/${slug}`;

/** A photo we can actually ask for: a path on this site, or a full web address. */
const looksLoadable = (url: string) => /^\/[^/]/.test(url) || /^https?:\/\//.test(url);

/**
 * `animate` off renders a plain card. The home page stamps a handful of cards
 * in as you scroll; the full menu shows fifteen at once, where the same spring
 * costs more main-thread time than it is worth.
 */
export function ProductCard({ product, index, animate = true }: { product: Product; index: number; animate?: boolean }) {
  const href = productHref(product.slug);
  // A drink with no usable photo, or one the browser cannot fetch, keeps its
  // card: a tinted panel in the house colours stands in for the picture.
  const [broken, setBroken] = useState(false);
  const photo = !broken && looksLoadable(product.imageUrl);

  const shell =
    "group relative flex flex-col overflow-hidden rounded-[1.6rem] bg-milk ring-1 ring-ink/8 transition-shadow duration-500 focus-within:shadow-[0_30px_60px_-28px_rgb(20_14_10/0.45)] hover:shadow-[0_30px_60px_-28px_rgb(20_14_10/0.45)]";
  const Shell = animate ? motion.article : "article";
  const motionProps = animate
    ? {
        layout: true,
        initial: { opacity: 0, y: 40, scale: 0.96 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, scale: 0.92, transition: { duration: 0.2 } },
        transition: { type: "spring" as const, stiffness: 260, damping: 28 },
      }
    : {};

  return (
    <Shell {...motionProps} className={shell}>
      <div className="relative aspect-[4/5] overflow-hidden bg-bark/25">
        {photo ? (
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes="(min-width: 1280px) 22vw, (min-width: 768px) 45vw, 92vw"
            quality={80}
            onError={() => setBroken(true)}
            className={`object-cover transition-transform duration-[1.1s] ease-[var(--ease-soft)] group-hover:scale-[1.06] ${
              product.soldOut ? "opacity-55 grayscale" : ""
            }`}
          />
        ) : (
          <div
            aria-hidden
            data-placeholder="true"
            className={`absolute inset-0 bg-gradient-to-br from-bark/60 via-caramel/30 to-crema ${product.soldOut ? "grayscale" : ""}`}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-espresso/35 via-transparent to-transparent" />
        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-4 text-crema sm:p-5">
          <span className="font-mono text-xs tracking-widest">{String(index + 1).padStart(2, "0")}</span>
          <span className="display rounded-full bg-espresso/55 px-3 py-1.5 text-base backdrop-blur-md">
            {formatPkr(product.basePricePaisa)}
          </span>
        </div>
        {product.soldOut ? (
          <span className="eyebrow absolute bottom-4 left-4 rounded-full bg-ink px-3 py-1.5 text-[0.62rem] text-crema sm:bottom-5 sm:left-5">
            Sold out
          </span>
        ) : (
          product.tags[0] && (
            <span className="eyebrow absolute bottom-4 left-4 rounded-full bg-crema px-3 py-1.5 text-[0.62rem] text-ink sm:bottom-5 sm:left-5">
              {product.tags[0]}
            </span>
          )
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl font-extrabold uppercase leading-tight tracking-tight text-ink">
            {/* Covers the whole card, so the card is one link and one tab stop. */}
            <Link href={href} className="after:absolute after:inset-0 after:content-['']">
              <span className="line-clamp-2">{product.name}</span>
            </Link>
          </h3>
          <QuickAddButton product={product} href={href} />
        </div>
        <p className="line-clamp-2 text-sm leading-relaxed text-ink/65">{product.description}</p>
        {product.tags.length > 0 && (
          <ul className="mt-auto flex flex-wrap gap-1.5 pt-2">
            {product.tags.map((tag) => (
              <li key={tag} className="rounded-full bg-crema px-2.5 py-1 text-xs font-semibold text-ink/70">
                {tag}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
