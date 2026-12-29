"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { customerMeSchema, type CustomerMe } from "@sc/shared";
import { useEffect, useState } from "react";
import { postMe } from "@/lib/account/api";

/**
 * My Account landing: asks who the visitor is, then shows the tabs. A
 * refusal from /v1/customer/auth/me means they are signed out, so we send
 * them to the sign-in page.
 */
export default function AccountHome() {
  const router = useRouter();
  const [me, setMe] = useState<CustomerMe | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    void (async () => {
      const answer = await postMe("/customer/auth/me", undefined, customerMeSchema);
      if (!answer.ok) {
        router.replace("/account/sign-in");
        return;
      }
      setMe(answer.value);
      setChecking(false);
    })();
  }, [router]);

  const signOut = async () => {
    await postMe("/customer/auth/logout", undefined, null);
    router.replace("/account/sign-in");
  };

  if (checking) return <p className="text-sm text-ink/60">Checking you in…</p>;
  if (me === null) return null;

  return (
    <>
      <h1 className="display text-3xl">Hi, {me.name}.</h1>
      <p className="mt-2 text-sm text-ink/70">Signed in as {me.phoneE164}.</p>

      <nav className="mt-8 grid gap-3 sm:grid-cols-2">
        <Link href="/account/orders" className="rounded-2xl bg-milk p-4 ring-1 ring-ink/10 hover:ring-ink/20">
          <p className="font-bold">Past orders</p>
          <p className="mt-1 text-sm text-ink/70">Open an old one, or order it again at today&rsquo;s prices.</p>
        </Link>
        <Link href="/account/addresses" className="rounded-2xl bg-milk p-4 ring-1 ring-ink/10 hover:ring-ink/20">
          <p className="font-bold">Saved addresses</p>
          <p className="mt-1 text-sm text-ink/70">Home, work and anywhere else you order to.</p>
        </Link>
      </nav>

      <button type="button" onClick={() => void signOut()} className="mt-10 text-sm underline underline-offset-2">
        Sign out
      </button>
    </>
  );
}
