import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInForm } from "./SignInForm";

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

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-8 px-6 py-16">
      <div>
        <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">Soft Culture</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Staff sign-in</h1>
      </div>
      <Suspense fallback={null}>
        <SignInForm />
      </Suspense>
    </main>
  );
}
