"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { useSession } from "@/lib/session";

/** Like the panel frame, but with no menu and no top bar. */
export function KioskFrame({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "out") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, router, pathname]);

  if (status !== "in") {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <p role="status" className="text-muted-foreground">
          {status === "checking" ? "Checking your sign-in…" : "Taking you to sign in…"}
        </p>
      </div>
    );
  }

  return (
    <main id="main" className="min-h-dvh px-8 py-8">
      {children}
    </main>
  );
}
