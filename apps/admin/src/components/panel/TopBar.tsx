"use client";

import { Suspense } from "react";
import { DateFilter } from "@/components/panel/DateFilter";
import { SignOutButton } from "@/components/panel/SignOutButton";
import { ROLE_LABELS } from "@/lib/roles";
import { useSession } from "@/lib/session";

export function TopBar() {
  const { user } = useSession();

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-card px-6 py-3">
      {/* useSearchParams needs a boundary so the rest of the bar can still be prerendered. */}
      <Suspense fallback={<div className="h-10" />}>
        <DateFilter />
      </Suspense>

      <div className="flex items-center gap-4">
        {user ? (
          <p className="text-sm leading-tight">
            <span className="font-medium">{user.name}</span>
            <span className="block text-muted-foreground">{ROLE_LABELS[user.role]}</span>
          </p>
        ) : null}
        <SignOutButton compact />
      </div>
    </header>
  );
}
