"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ProductResponse } from "@sc/shared";
import { useLenis } from "@/components/motion/SmoothScroll";
import { markModalOpen } from "./modal-state";
import { ProductForm } from "./ProductForm";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The product, opened over whatever the visitor was reading. Escape, the
 * backdrop and the browser's Back button all close it, and the page underneath
 * neither scrolls nor moves while it is open.
 */
export function ProductModal({ product, closedLabel }: { product: ProductResponse; closedLabel?: string }) {
  const router = useRouter();
  const lenis = useLenis();
  const panel = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const headingId = useId();
  // The slot does not always empty the moment the address goes back, so the
  // dialog takes itself off screen and lets the history catch up.
  const [closing, setClosing] = useState(false);

  // Back closes it, because the modal is a history entry of its own.
  const close = useCallback(() => {
    setClosing(true);
    router.back();
  }, [router]);

  useEffect(() => {
    // Once it is closing the dialog is already off screen, so everything it
    // held — the scroll lock, the open flag, the focus — goes back now rather
    // than whenever the slot gets round to unmounting it.
    if (closing) return;
    const released = markModalOpen();
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Hold the page still: Lenis owns the scroll, so asking the body not to
    // scroll would do nothing.
    lenis?.stop();
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      // Keep Tab inside the dialog, wrapping at both ends.
      const stops = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);
      if (stops.length === 0) return;
      const first = stops[0]!;
      const last = stops[stops.length - 1]!;
      const here = document.activeElement;
      if (event.shiftKey && (here === first || !panel.current.contains(here))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && here === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      lenis?.start();
      released();
      returnTo.current?.focus();
    };
  }, [close, closing, lenis]);

  if (closing) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close"
        onClick={close}
        className="absolute inset-0 h-full w-full cursor-default bg-espresso/70 backdrop-blur-sm"
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        data-product-modal
        // Lenis would otherwise swallow the wheel inside the dialog and scroll
        // the page behind it.
        data-lenis-prevent
        className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-[1.8rem] bg-crema px-5 pt-6 pb-0 sm:rounded-[1.8rem] sm:px-8 sm:pt-8"
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute top-4 right-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-ink/8 text-xl text-ink transition-colors hover:bg-ink/15"
        >
          ×
        </button>
        <ProductForm product={product} closedLabel={closedLabel} onAdded={close} headingId={headingId} compact />
      </div>
    </div>
  );
}
