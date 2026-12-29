"use client";

import { firstPageFor, roleMayOpen } from "@/lib/nav";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { StaffUser } from "@sc/shared";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";

/** Only a path on this site, so a crafted link cannot send anyone elsewhere. */
const safeNext = (value: string | null): string | null => (value && value.startsWith("/") && !value.startsWith("//") ? value : null);

export function SignInForm() {
  const { signIn, status, user } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const emailId = useId();
  const passwordId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = safeNext(params.get("next"));

  /**
   * Back to the page they were asked to sign in for, unless their role cannot
   * open it: landing straight on a "not allowed" page helps nobody.
   */
  const landing = useCallback(
    (who: StaffUser) => (next !== null && roleMayOpen(who.role, next.split("?")[0] ?? next) ? next : firstPageFor(who.permissions)),
    [next],
  );

  // Someone who still has a session should not be looking at this page.
  useEffect(() => {
    if (status === "in" && user) router.replace(landing(user));
  }, [status, user, router, landing]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const form = new FormData(event.currentTarget);
    try {
      router.replace(landing(await signIn(String(form.get("email") ?? ""), String(form.get("password") ?? ""))));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 429
          ? "Too many tries. Wait a minute, then try again."
          : error instanceof ApiError && error.code === "OFFLINE"
            ? error.message
            : "Wrong email or password, or the account is not available.",
      );
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor={emailId}>Email</Label>
        <Input id={emailId} name="email" type="email" autoComplete="username" required autoFocus aria-invalid={problem !== null} />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={passwordId}>Password</Label>
        <Input id={passwordId} name="password" type="password" autoComplete="current-password" required aria-invalid={problem !== null} />
      </div>

      {/* One message for every kind of failure, as the API gives it. */}
      <p role="alert" aria-live="polite" className="min-h-5 text-sm text-destructive">
        {problem}
      </p>

      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>

      <p className="text-sm text-muted-foreground">
        Lost your password? There is no email yet, so ask a super admin to make you a new one.
      </p>
    </form>
  );
}
