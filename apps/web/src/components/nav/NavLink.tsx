import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A navigation link. Routes go through next/link, so a page change is a client
 * transition; an in-page anchor stays a plain link, which is what Lenis watches
 * for its smooth jump to #pour, #press, #menu and #visit.
 */
export function NavLink({
  href,
  className,
  onNavigate,
  children,
}: {
  href: string;
  className?: string;
  onNavigate?: () => void;
  children: ReactNode;
}) {
  if (href.startsWith("#")) {
    return (
      <a href={href} onClick={onNavigate} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} onClick={onNavigate} className={className}>
      {children}
    </Link>
  );
}
