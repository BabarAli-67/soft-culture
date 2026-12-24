import type { Metadata } from "next";
import { SignOutButton } from "@/components/panel/SignOutButton";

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
