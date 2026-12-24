import Link from "next/link";

/** Shown with a 403 when `forbidden()` is called, from the page guard. */
export default function Forbidden() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">403</p>
      <h1 className="text-3xl font-semibold">Not allowed</h1>
      <p className="text-muted-foreground">
        Your role does not open this page. If you think it should, ask a super admin to check your role under Staff and roles.
      </p>
      <p>
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Go to your first page
        </Link>
      </p>
    </main>
  );
}
