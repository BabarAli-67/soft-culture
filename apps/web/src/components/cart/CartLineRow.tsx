"use client";

import Image from "next/image";
import Link from "next/link";
import { lineTotal, MAX_PER_LINE } from "@/lib/cart/line";
import { useCart } from "@/lib/cart/store";
import type { CartLine, LineWarning, PriceChange } from "@/lib/cart/types";
import { formatPkr } from "@/lib/format";

export function CartLineRow({
  line,
  warning,
  priceChange,
  onEdit,
}: {
  line: CartLine;
  warning?: LineWarning;
  priceChange?: PriceChange;
  onEdit: () => void;
}) {
  const setQty = useCart((state) => state.setQty);
  const remove = useCart((state) => state.remove);
  const chosen = line.options.map((option) => option.name).join(" · ");

  return (
    <li className={`flex gap-4 py-5 ${warning ? "opacity-70" : ""}`} data-cart-line={line.key}>
      <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-bark/20">
        <Image src={line.imageUrl} alt="" fill sizes="4rem" className={warning ? "grayscale" : ""} />
      </div>

      <div className="min-w-0 flex-1">
        <p className="font-bold">{line.name}</p>
        {chosen && <p className="mt-0.5 text-sm text-ink/65">{chosen}</p>}
        {line.note && <p className="mt-0.5 text-sm italic text-bark">“{line.note}”</p>}

        <p className="mt-1 text-sm text-ink/65">
          {priceChange ? (
            <span data-price-change>
              <span className="line-through">{formatPkr(priceChange.fromPaisa)}</span>{" "}
              <span aria-hidden>→</span> <span className="font-bold text-mocha">{formatPkr(priceChange.toPaisa)}</span>
              <span className="sr-only"> was {formatPkr(priceChange.fromPaisa)}, now {formatPkr(priceChange.toPaisa)}</span>
            </span>
          ) : (
            <>{formatPkr(line.unitPricePaisa)} each</>
          )}
        </p>

        {warning && (
          <p role="status" data-cart-warning={warning.kind} className="mt-2 text-sm font-semibold text-mocha">
            {warning.detail ?? "Unavailable"} — not counted in the total
          </p>
        )}

        <div className="mt-3 flex items-center gap-3">
          <div className="flex items-center rounded-full ring-1 ring-ink/15">
            <button
              type="button"
              onClick={() => setQty(line.key, line.qty - 1)}
              disabled={line.qty <= 1}
              aria-label={`One fewer ${line.name}`}
              className="h-9 w-9 rounded-full text-lg disabled:opacity-35"
            >
              −
            </button>
            <output aria-label={`${line.name}, quantity ${line.qty}`} className="w-7 text-center text-sm font-bold">
              {line.qty}
            </output>
            <button
              type="button"
              onClick={() => setQty(line.key, line.qty + 1)}
              disabled={line.qty >= MAX_PER_LINE}
              aria-label={`One more ${line.name}`}
              className="h-9 w-9 rounded-full text-lg disabled:opacity-35"
            >
              +
            </button>
          </div>

          <Link
            href={`/menu/${line.slug}?edit=${encodeURIComponent(line.key)}`}
            onClick={onEdit}
            data-cart-edit
            className="text-sm font-semibold underline underline-offset-4 hover:text-mocha"
          >
            Edit
          </Link>
          <button
            type="button"
            onClick={() => remove(line.key)}
            aria-label={`Remove ${line.name} from your cart`}
            className="text-sm text-ink/65 underline underline-offset-4 hover:text-mocha"
          >
            Remove
          </button>
        </div>
      </div>

      <p className="shrink-0 font-bold">{formatPkr(lineTotal(line))}</p>
    </li>
  );
}
