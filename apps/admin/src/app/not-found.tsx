import Link from "next/link";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-widest text-muted-foreground">404</p>
      <h1 className="text-3xl font-semibold">There is no such page</h1>
      <p className="text-muted-foreground">The address may have changed, or the part of the panel it belongs to is not built yet.</p>
      <p>
        <Link href="/" className="font-medium text-primary underline underline-offset-4">
          Go to your first page
        </Link>
      </p>
    </main>
  );
}
