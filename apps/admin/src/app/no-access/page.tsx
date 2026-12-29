import type { Metadata } from "next";
import { SignOutButton } from "@/components/panel/SignOutButton";

/**
 * Rendered fresh for every request, not prerendered.
 *
 * The policy carries a nonce made per request, and Next only puts that nonce
 * on its script tags while it is rendering. A page held as prerendered HTML
 * would keep whatever nonce it was built with, the policy would carry another,
 * and the browser would refuse every script on the page — the sign-in screen
 * would come up blank. Nothing here is worth caching anyway.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "No access" };

/** For a signed-in role with nothing at all to open. */
export default function NoAccess() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold">Nothing to show you yet</h1>
      <p className="text-muted-foreground">
        You are signed in, but your role does not open any part of the panel. Ask a super admin to give your role the access you need.
      </p>
      <div>
        <SignOutButton />
      </div>
    </main>
  );
}
