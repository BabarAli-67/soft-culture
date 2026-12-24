"use client";

import { useEffect, useRef } from "react";
import type { ShopStatusResponse } from "@sc/shared";
import { NavLink } from "./NavLink";
import { OrderNowButton } from "./OrderNowButton";
import type { NavItem } from "./nav-items";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The slide-in panel behind the hamburger. While it is open it holds the focus,
 * Escape closes it, and focus goes back to the button that opened it (AC-2.3-2).
 */
export function MobileMenu({
  id,
  open,
  onClose,
  items,
  status,
  openerRef,
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  items: NavItem[];
  status: ShopStatusResponse;
  openerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      // Only steal the focus back if this panel had it, never on first render.
      if (wasOpen.current) openerRef.current?.focus();
      wasOpen.current = false;
      return;
    }
    wasOpen.current = true;
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const stops = [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      const edge = stops[event.shiftKey ? 0 : stops.length - 1];
      if (!edge) return;
      // Past the last stop, or back before the first: wrap inside the panel.
      if (document.activeElement === edge || !panel.current?.contains(document.activeElement)) {
        event.preventDefault();
        stops[event.shiftKey ? stops.length - 1 : 0]?.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, openerRef]);

  return (
    <div
      hidden={!open}
      className="pointer-events-auto fixed inset-0 z-10 md:hidden"
      // The backdrop is not a control: Escape and the close button do the job for
      // everyone, and a click here is a convenience on top of them.
    >
      <div aria-hidden onClick={onClose} className="absolute inset-0 bg-espresso/70 backdrop-blur-sm" />
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label="Site menu"
        className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col gap-2 bg-roast p-6 text-crema shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          className="mb-4 self-end rounded-full p-2 text-sm font-semibold transition-colors hover:bg-crema/10"
          title="Close the menu"
        >
          Close <span aria-hidden>✕</span>
        </button>
        <nav aria-label="Site">
          <ul className="flex flex-col gap-1">
            {items.map((item) => (
              <li key={item.href}>
                <NavLink
                  href={item.href}
                  onNavigate={onClose}
                  className="block rounded-2xl px-4 py-3 text-lg font-semibold transition-colors hover:bg-crema/10"
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <OrderNowButton status={status} className="mt-4 w-full justify-center" />
      </div>
    </div>
  );
}
