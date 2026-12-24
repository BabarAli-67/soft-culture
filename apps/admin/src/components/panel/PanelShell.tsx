"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { Sidebar } from "@/components/panel/Sidebar";
import { TopBar } from "@/components/panel/TopBar";
import { useSession } from "@/lib/session";

/**
 * The frame every panel page sits in. If the session has run out by the time
 * the page loads, it sends the person to sign in and remembers where they were
 * going, so they land back on it.
 */
export function PanelShell({ children }: { children: ReactNode }) {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status !== "out") return;
    const search = typeof window === "undefined" ? "" : window.location.search;
    router.replace(`/login?next=${encodeURIComponent(`${pathname}${search}`)}`);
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
    <div className="flex min-h-dvh">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main id="main" className="min-w-0 flex-1 px-6 py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
