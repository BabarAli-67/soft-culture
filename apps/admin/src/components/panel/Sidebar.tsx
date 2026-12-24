"use client";

import {
  BadgePercent,
  BookOpen,
  ChefHat,
  Coffee,
  FolderTree,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  Truck,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { navFor } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/orders": Receipt,
  "/kds": ChefHat,
  "/delivery": Truck,
  "/products": Coffee,
  "/categories": FolderTree,
  "/inventory": Package,
  "/payments": Receipt,
  "/coupons": BadgePercent,
  "/blog": BookOpen,
  "/settings": Settings,
  "/staff": Users,
};

/** The fixed menu. It lists only what this person's role may open. */
export function Sidebar() {
  const { user } = useSession();
  const pathname = usePathname();
  const groups = navFor(user?.permissions ?? []);

  return (
    <nav aria-label="Panel sections" className="flex h-full w-64 shrink-0 flex-col gap-6 overflow-y-auto bg-sidebar px-4 py-6 text-sidebar-foreground">
      <p className="px-2 text-lg font-semibold tracking-tight">Soft Culture</p>

      {groups.map(({ label, items }) => (
        <div key={label} className="flex flex-col gap-1">
          <h2 className="px-2 pb-1 text-xs font-semibold uppercase tracking-widest text-sidebar-foreground/60">{label}</h2>
          <ul className="flex flex-col gap-0.5">
            {items.map(({ label: name, href }) => {
              const Icon = ICONS[href] ?? LayoutDashboard;
              const here = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={here ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-2 py-2 text-sm transition-colors",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring",
                      here ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/60",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    {name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {groups.length === 0 ? <p className="px-2 text-sm text-sidebar-foreground/70">Your role opens nothing yet.</p> : null}
    </nav>
  );
}
