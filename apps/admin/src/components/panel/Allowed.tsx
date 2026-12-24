"use client";

import type { Permission } from "@sc/shared";
import Link from "next/link";
import type { ReactNode } from "react";
import { useSession } from "@/lib/session";

/**
 * The second check, with the rights the API itself reported. The page already
 * answered 403 for a role that may not open it; this catches a hint cookie
 * that is out of date, or rights that changed while the panel was open.
 */
export function Allowed({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { can, user } = useSession();
  if (!user) return null;
  if (can(permission)) return children;

  return (
    <section aria-labelledby="not-allowed" className="max-w-xl">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">403</p>
      <h1 id="not-allowed" className="mt-2 text-3xl font-semibold">
        Not allowed
      </h1>
      <p className="mt-3 text-muted-foreground">
        Your role does not open this page. If you think it should, ask a super admin to check your role under Staff and roles.
      </p>
      <p className="mt-4">
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Go to your first page
        </Link>
      </p>
    </section>
  );
}
