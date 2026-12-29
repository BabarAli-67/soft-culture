import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getBlogPost, getMenu } from "@/lib/api";

interface Params { slug: string }

async function fetchPost(slug: string) {
  try {
    return await getBlogPost(slug);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await fetchPost(slug);
  if (!post) return { title: "Not found — Soft Culture" };
  return {
    title: `${post.title} — Soft Culture`,
    description: post.description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: {
      title: post.title,
      description: post.description,
      type: "article",
      publishedTime: post.publishAt,
      images: post.coverImageUrl ? [{ url: post.coverImageUrl, alt: post.title }] : undefined,
    },
  };
}

export default async function BlogPostPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params;
  const post = await fetchPost(slug);
  if (!post) notFound();

  const menu = await getMenu().catch(() => null);
  const related = menu
    ? menu.categories.flatMap((category) => category.products).filter((product) => post.relatedProductIds.includes(product.id)).slice(0, 4)
    : [];

  const articleSchema = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    datePublished: post.publishAt,
    image: post.coverImageUrl ? [post.coverImageUrl] : undefined,
  };

  return (
    <main className="mx-auto max-w-3xl px-5 py-20 sm:px-10">
      <nav className="mb-6 text-sm"><Link href="/blog" className="text-bark">← Journal</Link></nav>
      <article>
        {post.coverImageUrl ? (
          <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-bark/20">
            <Image src={post.coverImageUrl} alt={post.title} fill sizes="(min-width:1024px) 800px, 100vw" priority />
          </div>
        ) : null}
        <h1 className="mt-8 text-3xl font-semibold text-ink">{post.title}</h1>
        <p className="mt-2 text-sm uppercase tracking-wide text-bark">
          {post.category ? `${post.category.name} · ` : ""}
          {new Date(post.publishAt).toLocaleDateString()}
        </p>
        <p className="mt-4 text-lg text-ink/80">{post.description}</p>
        <div
          className="prose prose-lg mt-8 max-w-none"
          dangerouslySetInnerHTML={{ __html: post.body }}
        />
      </article>

      <div className="mt-12 flex items-center gap-3 text-sm">
        <span className="text-ink/60">Share:</span>
        <a href={`https://wa.me/?text=${encodeURIComponent(post.title)}`} className="text-ink underline">WhatsApp</a>
        <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(post.title)}`} className="text-ink underline">X</a>
      </div>

      {related.length > 0 ? (
        <section className="mt-16">
          <h2 className="text-lg font-semibold text-ink">Related drinks</h2>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {related.map((product) => (
              <li key={product.id} className="rounded-xl border border-ink/10 p-4">
                <p className="font-medium text-ink">{product.name}</p>
                <p className="mt-1 text-sm text-ink/60">Rs {(product.basePricePaisa / 100).toLocaleString()}</p>
                <Link href={`/menu/${product.slug}`} className="mt-3 inline-block rounded-full bg-ink px-4 py-1.5 text-sm text-cream">Order this drink</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleSchema) }}
      />
    </main>
  );
}
