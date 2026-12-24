import Link from "next/link";

/** Shown when the menu cannot be loaded at all. Never an error page. */
export function MenuUnavailable() {
  return (
    <div className="mt-12 rounded-[1.6rem] bg-milk p-10 text-center ring-1 ring-ink/8">
      <p className="font-display text-xl font-extrabold uppercase text-ink">The menu is being rewritten.</p>
      <p className="mx-auto mt-2 max-w-md text-ink/70">
        Our board is away for a moment. The bar is still pouring — try the full menu, or come back in a minute.
      </p>
      <Link href="/menu" className="btn btn-ink mt-6 h-12 px-7">
        View Full Menu <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
