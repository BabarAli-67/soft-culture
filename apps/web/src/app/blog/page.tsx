import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { getBlogList, type BlogList } from "@/lib/api";

export const metadata: Metadata = {
  title: "Journal — Soft Culture",
  description: "Writing from the shop: brews, people, beans, days.",
  alternates: { canonical: "/blog" },
};

interface Search {
  page?: string | string[];
}

export default async function BlogIndex({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const pageParam = Array.isArray(params.page) ? params.page[0] : params.page;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const list: BlogList = await getBlogList(page).catch(() => ({ posts: [], page: 1, pages: 1, total: 0 }));

  return (
    <main className="mx-auto max-w-6xl px-5 py-20 sm:px-10">
      <header className="mb-10">
        <h1 className="display text-giant">Journal</h1>
        <p className="mt-4 max-w-2xl text-lg text-ink/70">Writing from the shop — beans, people, days.</p>
      </header>

      {list.posts.length === 0 ? (
        <p className="text-ink/60">No posts yet. Come back soon.</p>
      ) : (
        <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {list.posts.map((post) => (
            <li key={post.id}>
              <Link href={`/blog/${post.slug}`} className="block">
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-bark/20">
                  {post.coverImageUrl ? <Image src={post.coverImageUrl} alt={post.title} fill sizes="(min-width:1024px) 350px, 100vw" /> : null}
                </div>
                <h2 className="mt-4 text-lg font-semibold text-ink">{post.title}</h2>
                <p className="mt-1 text-sm text-ink/70 line-clamp-3">{post.description}</p>
                <p className="mt-3 text-xs uppercase tracking-wide text-bark">
                  {post.category ? `${post.category.name} · ` : ""}
                  {new Date(post.publishAt).toLocaleDateString()}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {list.pages > 1 ? (
        <nav className="mt-12 flex items-center justify-between">
          <Link href={`/blog?page=${Math.max(1, list.page - 1)}`} className={list.page === 1 ? "pointer-events-none text-ink/30" : "text-ink"}>← Newer</Link>
          <p className="text-sm text-ink/60">Page {list.page} of {list.pages}</p>
          <Link href={`/blog?page=${Math.min(list.pages, list.page + 1)}`} className={list.page === list.pages ? "pointer-events-none text-ink/30" : "text-ink"}>Older →</Link>
        </nav>
      ) : null}
    </main>
  );
}
