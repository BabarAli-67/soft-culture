"use client";

import Image from "next/image";
import { motion } from "motion/react";
import { formatPrice, type Product } from "@/content/products";

export function ProductCard({ product, index }: { product: Product; index: number }) {
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 40, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.2 } }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      aria-labelledby={`p-${product.id}`}
      className="group relative flex flex-col overflow-hidden rounded-[1.6rem] bg-milk ring-1 ring-ink/8 transition-shadow duration-500 hover:shadow-[0_30px_60px_-28px_rgb(20_14_10/0.45)]"
    >
      <div className="relative aspect-[4/5] overflow-hidden" style={{ backgroundColor: product.tint }}>
        <Image
          src={product.image.src}
          alt={product.image.alt}
          title={product.name}
          fill
          sizes="(min-width: 1280px) 22vw, (min-width: 768px) 45vw, 92vw"
          quality={80}
          className="object-cover transition-transform duration-[1.1s] ease-[var(--ease-soft)] group-hover:scale-[1.06]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-espresso/35 via-transparent to-transparent" />
        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-4 text-crema sm:p-5">
          <span className="font-mono text-xs tracking-widest">{String(index + 1).padStart(2, "0")}</span>
          <span className="display rounded-full bg-espresso/55 px-3 py-1.5 text-base backdrop-blur-md">
            {formatPrice(product.price)}
          </span>
        </div>
        {product.tag && (
          <span className="eyebrow absolute bottom-4 left-4 rounded-full bg-crema px-3 py-1.5 text-[0.62rem] text-ink sm:bottom-5 sm:left-5">
            {product.tag}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <h3 id={`p-${product.id}`} className="font-display text-xl font-extrabold uppercase leading-tight tracking-tight text-ink">
            {product.name}
          </h3>
        </div>
        <p className="eyebrow text-[0.64rem] text-bark">
          {product.category} · {product.size}
        </p>
        <ul className="mt-auto flex flex-wrap gap-1.5 pt-2" aria-label="Tasting notes">
          {product.notes.map((n) => (
            <li key={n} className="rounded-full bg-crema px-2.5 py-1 text-xs font-semibold text-ink/70">
              {n}
            </li>
          ))}
        </ul>
      </div>
    </motion.article>
  );
}
