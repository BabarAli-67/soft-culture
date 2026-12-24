import Link from "next/link";
import type { ShopStatusResponse } from "@sc/shared";
import { formatShopTime } from "@/lib/format";

/** What the main button says and does, open or closed. Used by the bar and the panel. */
export function orderNowState(status: ShopStatusResponse): { label: string; closed: boolean } {
  if (status.isOpen) return { label: "Order Now", closed: false };
  const opens = status.nextOpenAt ? formatShopTime(status.nextOpenAt) : "";
  return { label: opens ? `Closed — opens ${opens}` : "Closed right now", closed: true };
}

/**
 * The one primary call to action. While the shop is shut it says when it opens
 * again and cannot be pressed — the menu stays browsable either way (AC-2.3-3).
 */
export function OrderNowButton({ status, className = "" }: { status: ShopStatusResponse; className?: string }) {
  const { label, closed } = orderNowState(status);

  if (closed) {
    return (
      <span
        role="link"
        aria-disabled="true"
        data-closed="true"
        title="The shop is closed, so ordering is paused"
        className={`pointer-events-auto inline-flex h-11 cursor-not-allowed items-center rounded-full border border-current/30 px-5 text-sm font-bold opacity-60 ${className}`}
      >
        {label}
      </span>
    );
  }

  return (
    <Link href="/menu" title="Start your order" className={`btn btn-primary pointer-events-auto h-11 px-5 text-sm ${className}`}>
      {label}
    </Link>
  );
}
