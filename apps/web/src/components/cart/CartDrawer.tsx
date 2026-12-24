"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useLenis } from "lenis/react";
import { useCartReady } from "@/lib/cart/hooks";
import { freshMenu, revalidate } from "@/lib/cart/revalidate";
import { useCart } from "@/lib/cart/store";
import { FLAGS } from "@/lib/flags";
import { formatPkr } from "@/lib/format";
import { CartLineRow } from "./CartLineRow";
import { closeCart, useCartOpen } from "./drawer-state";

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])';

/**
 * The cart, as a panel that slides in from the right. It is mounted once, by
 * the header, so the count in the header and the total in the bottom bar open
 * the same drawer over whichever page the customer is reading.
 */
export function CartDrawer({ closedLabel }: { closedLabel?: string }) {
  const open = useCartOpen();
  const ready = useCartReady();
  const lines = useCart((state) => state.lines);
  const warnings = useCart((state) => state.warnings);
  const priceChanges = useCart((state) => state.priceChanges);
  const noteChecked = useCart((state) => state.noteChecked);
  const acknowledge = useCart((state) => state.acknowledge);
  const [checkFailed, setCheckFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const lenis = useLenis();

  const flagged = lines.filter((line) => warnings[line.key]);
  const subtotal = lines.reduce((total, line) => (warnings[line.key] ? total : total + line.unitPricePaisa * line.qty), 0);
  const changed = Object.keys(priceChanges).length > 0;
  const shut = Boolean(closedLabel);

  // What the cart holds is checked against the menu each time it is opened:
  // the customer may have had this tab sitting since before the shop sold out.
  useEffect(() => {
    if (!open || lines.length === 0) return;
    let dropped = false;
    void freshMenu()
      .then((menu) => {
        if (dropped) return;
        const { warnings: found, priceChanges: moved } = revalidate(useCart.getState().lines, menu);
        noteChecked(found, moved);
        setCheckFailed(false);
      })
      .catch(() => {
        // The menu is unreachable. The cart is shown as it stands rather than
        // flagging drinks that are probably fine.
        if (!dropped) setCheckFailed(true);
      });
    return () => {
      dropped = true;
    };
    // Checked on opening, not on every change the customer makes inside it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = useCallback(() => closeCart(), []);

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    // The page behind must hold still while the drawer is being read.
    lenis?.stop();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);
      if (stops.length === 0) return;
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
      lenis?.start();
      returnTo.current?.focus();
    };
  }, [open, close, lenis]);

  if (!ready) return null;

  return (
    <AnimatePresence>
      {open && (
        /* The drawer is mounted inside the header, which lets clicks through to
           the page; the drawer itself must catch them. */
        <div className="pointer-events-auto fixed inset-0 z-50" data-cart-drawer>
          <motion.button
            type="button"
            aria-label="Close your cart"
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 h-full w-full cursor-default bg-espresso/55 backdrop-blur-sm"
          />

          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-lenis-prevent
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 36 }}
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-crema text-ink shadow-2xl sm:max-w-lg"
          >
            <div className="flex items-center justify-between border-b border-ink/10 px-5 py-4">
              <h2 id={titleId} className="display text-2xl">
                Your cart
              </h2>
              <button
                type="button"
                onClick={close}
                aria-label="Close your cart"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-2xl leading-none ring-1 ring-ink/15 hover:bg-ink/5"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5" data-lenis-prevent>
              {lines.length === 0 ? (
                <div className="py-16 text-center">
                  <p className="text-lg font-bold">Nothing in here yet.</p>
                  <p className="mt-2 text-ink/65">Pick something from the menu and it will show up here.</p>
                  <Link href="/menu" onClick={close} className="btn btn-primary mt-6 inline-flex h-11 items-center px-6">
                    See the menu
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-ink/10">
                  {lines.map((line) => (
                    <CartLineRow
                      key={line.key}
                      line={line}
                      warning={warnings[line.key]}
                      priceChange={priceChanges[line.key]}
                      onEdit={close}
                    />
                  ))}
                </ul>
              )}

              {checkFailed && (
                <p className="py-3 text-sm text-ink/65">We could not reach the menu just now, so prices are as you last saw them.</p>
              )}
            </div>

            <div className="border-t border-ink/10 px-5 py-4">
              {FLAGS.coupons ? (
                <CouponField />
              ) : (
                <div className="mb-4">
                  <label htmlFor="sc-coupon" className="eyebrow mb-2 block text-bark">
                    Coupon
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="sc-coupon"
                      disabled
                      placeholder="Coming soon"
                      aria-describedby="sc-coupon-note"
                      className="h-11 flex-1 rounded-full bg-milk px-4 text-ink ring-1 ring-ink/10 placeholder:text-ink/60 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <span id="sc-coupon-note" className="sr-only">
                      Coupons are coming soon.
                    </span>
                  </div>
                </div>
              )}

              {flagged.length > 0 && (
                <p className="mb-3 text-sm font-semibold text-mocha">
                  {flagged.length === 1 ? "One drink is" : `${flagged.length} drinks are`} unavailable and left out of the total.
                </p>
              )}

              {changed && (
                <div className="mb-3 rounded-2xl bg-milk p-3 text-sm">
                  <p className="font-semibold text-mocha">Some prices have changed since you added them.</p>
                  <button type="button" onClick={acknowledge} data-acknowledge-prices className="mt-2 font-bold underline underline-offset-4">
                    Got it, use the new prices
                  </button>
                </div>
              )}

              <p className="flex items-baseline justify-between">
                <span className="eyebrow text-bark">Subtotal</span>
                <span className="display text-2xl" data-cart-subtotal={subtotal}>
                  {formatPkr(subtotal)}
                </span>
              </p>
              <p className="mt-1 text-xs text-ink/65">Delivery and tax are worked out at checkout.</p>

              {FLAGS.checkout && (
                <Link
                  href="/checkout"
                  onClick={close}
                  aria-disabled={lines.length === 0 || shut || changed}
                  data-checkout
                  className={`btn btn-primary mt-4 flex h-12 items-center justify-center text-base ${
                    lines.length === 0 || shut || changed ? "pointer-events-none opacity-55" : ""
                  }`}
                >
                  {shut ? closedLabel : "Checkout →"}
                </Link>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/** Here from SC-5.2; until then the field above stands in its place. */
function CouponField() {
  return null;
}
