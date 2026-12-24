"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { BottomBar } from "./BottomBar";
import { BusyChip } from "./BusyChip";
import { CartButton } from "./CartButton";
import { MobileMenu } from "./MobileMenu";
import { NavLink } from "./NavLink";
import { OrderNowButton, orderNowState } from "./OrderNowButton";
import type { NavData } from "./nav-items";
import { useHeroPassed } from "./useHeroPassed";

/**
 * The site header (MASTER_SPEC §3.1). Transparent over the hero film, solid once
 * the hero has scrolled past — the old mix-blend-difference inverted the page
 * underneath, which no longer works over a white menu page.
 *
 * Everything lives inside the one <header> element: the bottom bar too, so the
 * frozen-section screenshots keep hiding the whole thing with one rule.
 */
export function NavBar({ items, status }: NavData) {
  const shopShut = orderNowState(status);
  const [open, setOpen] = useState(false);
  const hamburger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const pathname = usePathname();
  const passed = useHeroPassed();

  const solid = passed
    ? "bg-espresso/90 text-crema shadow-[0_1px_0_rgb(239_232_220/0.12)] backdrop-blur"
    : "bg-transparent text-crema";

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-50">
      <a
        href="#menu"
        className="pointer-events-auto sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded-full focus:bg-crema focus:px-4 focus:py-2 focus:text-ink"
      >
        Skip to menu
      </a>

      <div className={`transition-colors duration-300 ${solid}`}>
        <div className="relative mx-auto flex h-20 max-w-[96rem] items-center gap-2 px-5 sm:px-10 lg:px-16">
          <button
            ref={hamburger}
            type="button"
            onClick={() => setOpen(true)}
            aria-expanded={open}
            aria-controls={panelId}
            aria-label="Open the site menu"
            title="Menu"
            className="pointer-events-auto -ml-2 inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-current/10 md:hidden"
          >
            <svg viewBox="0 0 24 24" aria-hidden className="h-5 w-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          <Link href="/" aria-label="Soft Culture — home" title="Soft Culture" className="pointer-events-auto absolute left-1/2 block -translate-x-1/2 md:static md:translate-x-0">
            <Wordmark variant="inline" aria-hidden="true" className="h-6 w-auto sm:h-7" />
          </Link>

          <nav aria-label="Primary" className="ml-6 hidden md:block">
            <ul className="flex items-center gap-1">
              {items.map((item) => (
                <li key={item.href}>
                  <NavLink
                    href={item.href}
                    className="pointer-events-auto rounded-full px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-60"
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <BusyChip minutes={status.busyEtaMinutes} />
            <CartButton />
            <OrderNowButton status={status} className="hidden md:inline-flex" />
          </div>
        </div>
      </div>

      <MobileMenu id={panelId} open={open} onClose={() => setOpen(false)} items={items} status={status} openerRef={hamburger} />
      <BottomBar status={status} show={passed && pathname !== "/checkout"} />
      {/* Mounted once here, so the count in the bar and the total below it both
          open the same drawer over whatever page is being read. */}
      <CartDrawer closedLabel={shopShut.closed ? shopShut.label : undefined} />
    </header>
  );
}
