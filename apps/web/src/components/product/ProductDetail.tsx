"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import type { ProductResponse } from "@sc/shared";
import { useCart } from "@/lib/cart/store";
import type { CartLine } from "@/lib/cart/types";
import { formatPkr } from "@/lib/format";
import { OptionGroup } from "./OptionGroup";
import { chosenIn, emptySelection, livePrice, MAX_NOTE, MAX_QTY, missingGroups, type Selection, tidyNote, toggleOption } from "./selection";

/** Long enough that a screen reader is not read a new price on every tap. */
const ANNOUNCE_PAUSE = 700;

export interface ProductDetailProps {
  product: ProductResponse;
  /** What the Add button says when the shop is shut; undefined means open. */
  closedLabel?: string;
  /** Called after a successful add, so the modal can close itself. */
  onAdded?: () => void;
  /** The heading is an h1 on the product's own page and an h2 inside the dialog. */
  headingId?: string;
  compact?: boolean;
  /**
   * A line being edited: its options, quantity and note fill the form, and
   * adding puts the new choices in its place rather than beside it (SC-2.7).
   */
  startFrom?: Pick<CartLine, "key" | "optionIds" | "qty" | "note">;
}

export function ProductDetail({ product, closedLabel, onAdded, headingId, compact = false, startFrom }: ProductDetailProps) {
  // The options an edited line already carries, keeping only what the drink
  // still offers: a group may have changed since the line was put in the cart.
  const known = (ids: readonly string[]) => ids.filter((id) => product.groups.some((g) => g.options.some((o) => o.id === id)));
  const [selection, setSelection] = useState<Selection>(() => (startFrom ? known(startFrom.optionIds) : emptySelection()));
  const [qty, setQty] = useState(() => startFrom?.qty ?? 1);
  const [note, setNote] = useState(() => startFrom?.note ?? "");
  const [tried, setTried] = useState(false);
  const [announced, setAnnounced] = useState("");
  const adding = useRef(false);
  const noteId = useId();
  const qtyId = useId();

  const { totalPaisa, problems, canOrder } = livePrice(product, selection, qty);
  const waiting = missingGroups(problems);
  const shut = Boolean(closedLabel);
  const price = formatPkr(totalPaisa);

  useEffect(() => {
    // Say the new price once the customer has stopped fiddling with the options.
    const timer = setTimeout(() => setAnnounced(`${price} for ${qty === 1 ? "one" : qty}`), ANNOUNCE_PAUSE);
    return () => clearTimeout(timer);
  }, [price, qty]);

  const add = () => {
    setTried(true);
    if (!canOrder || shut) return;
    // A second click while the first is still going would add the drink twice.
    if (adding.current) return;
    adding.current = true;
    const chosen = product.groups.flatMap((group) => group.options).filter((option) => selection.includes(option.id));
    const line = {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      imageUrl: product.imageUrl,
      optionIds: [...selection],
      options: chosen.map((option) => ({ id: option.id, name: option.name, pricePaisa: option.pricePaisa })),
      unitPricePaisa: Math.round(totalPaisa / qty),
      note: tidyNote(note),
    };
    const cart = useCart.getState();
    if (startFrom) cart.replace(startFrom.key, line, qty);
    else cart.add(line, qty);
    window.dispatchEvent(
      new CustomEvent("sc:upsell", {
        detail: { productId: product.id, slug: product.slug, qty, optionIds: [...selection], note: tidyNote(note) },
      }),
    );
    onAdded?.();
    window.setTimeout(() => (adding.current = false), 400);
  };

  const label = shut ? closedLabel : product.soldOut ? "Sold out" : `${startFrom ? "Update" : "Add to"} Cart · ${price}`;

  return (
    <div className="text-ink">
      <div className={compact ? "grid gap-6 sm:grid-cols-[minmax(0,14rem)_1fr]" : "grid gap-10 lg:grid-cols-[minmax(0,26rem)_1fr]"}>
        <div className="relative aspect-[4/5] overflow-hidden rounded-[1.6rem] bg-bark/25">
          <Image
            src={product.imageUrl}
            alt=""
            fill
            sizes={compact ? "(min-width: 640px) 14rem, 90vw" : "(min-width: 1024px) 26rem, 92vw"}
            quality={80}
            priority={!compact}
            className={`object-cover ${product.soldOut ? "opacity-55 grayscale" : ""}`}
          />
          {product.soldOut && (
            <span className="eyebrow absolute bottom-4 left-4 rounded-full bg-ink px-3 py-1.5 text-[0.62rem] text-crema">Sold out</span>
          )}
        </div>

        <div>
          <p className="eyebrow text-bark">{product.category.name}</p>
          <h2 id={headingId} className={`mt-3 font-black tracking-tight uppercase ${compact ? "text-3xl" : "display text-big"}`}>
            {product.name}
          </h2>
          <p className="mt-3 text-lg text-ink/70">{product.description}</p>
          <p className="mt-4 flex items-center gap-3">
            <span className="display text-2xl">{formatPkr(product.basePricePaisa)}</span>
            {/* Ratings arrive with reviews; the space is held so the layout does not jump. */}
            <span className="text-sm text-ink/65" data-rating-placeholder>
              Not yet rated
            </span>
          </p>

          {product.groups.map((group) => (
            <OptionGroup
              key={group.id}
              group={group}
              chosen={chosenIn(group, selection)}
              selection={selection}
              waiting={tried && waiting.has(group.id)}
              onPick={(optionId) => setSelection((current) => toggleOption(product, current, optionId))}
            />
          ))}

          <div className="mt-8">
            <label htmlFor={noteId} className="eyebrow mb-2 block text-bark">
              Anything for the barista?
            </label>
            <textarea
              id={noteId}
              value={note}
              maxLength={MAX_NOTE}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Extra hot, light ice…"
              className="w-full resize-none rounded-2xl bg-milk px-4 py-3 text-ink ring-1 ring-ink/15 placeholder:text-ink/60 focus:outline-2 focus:outline-offset-2 focus:outline-caramel"
            />
            <p className="mt-1 text-right text-xs text-ink/65">
              {note.trim().length} / {MAX_NOTE}
            </p>
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-5 mt-8 flex flex-wrap items-center gap-4 border-t border-ink/10 bg-crema/95 px-5 py-4 backdrop-blur sm:-mx-8 sm:px-8">
        <div className="flex items-center gap-1 rounded-full ring-1 ring-ink/15">
          <button
            type="button"
            onClick={() => setQty((n) => Math.max(1, n - 1))}
            disabled={qty <= 1}
            aria-label="One fewer"
            className="h-11 w-11 rounded-full text-xl disabled:opacity-35"
          >
            −
          </button>
          <output id={qtyId} aria-label={`Quantity: ${qty}`} className="w-8 text-center font-bold">
            {qty}
          </output>
          <button
            type="button"
            onClick={() => setQty((n) => Math.min(MAX_QTY, n + 1))}
            disabled={qty >= MAX_QTY}
            aria-label="One more"
            className="h-11 w-11 rounded-full text-xl disabled:opacity-35"
          >
            +
          </button>
        </div>

        <button
          type="button"
          onClick={add}
          disabled={shut || product.soldOut}
          data-add-to-cart
          className="btn btn-primary h-12 flex-1 px-6 text-base disabled:cursor-not-allowed disabled:opacity-55"
        >
          {label}
        </button>

        {/* The price is announced here rather than on the button, whose own text
            would otherwise be re-read on every single tap. */}
        <p aria-live="polite" className="sr-only">
          {announced}
        </p>
        {tried && waiting.size > 0 && (
          <p role="alert" className="w-full text-sm font-semibold text-mocha">
            Choose {[...waiting].map((gid) => product.groups.find((g) => g.id === gid)?.name).filter(Boolean).join(" and ")} first.
          </p>
        )}
      </div>
    </div>
  );
}
