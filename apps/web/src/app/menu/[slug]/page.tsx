import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { loadProduct } from "@/components/product/load";
import { ProductForm } from "@/components/product/ProductForm";
import { formatPkr } from "@/lib/format";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const { product } = await loadProduct(slug);
  return {
    title: `${product.name} — ${formatPkr(product.basePricePaisa)}`,
    description: product.description || `${product.name} from the Soft Culture ${product.category.name} menu.`,
    alternates: { canonical: `/menu/${product.slug}` },
    openGraph: { title: product.name, description: product.description, type: "website", images: [{ url: product.imageUrl }] },
  };
}

/** The product on a page of its own: a deep link, a shared link, or a reload. */
export default async function ProductPage({ params }: Params) {
  const { slug } = await params;
  const { product, closedLabel } = await loadProduct(slug);

  return (
    <>
      <SiteHeader />
      <main id="top" className="bg-crema pt-28 pb-20 text-ink">
        <div className="mx-auto max-w-5xl px-5 sm:px-10">
          <nav aria-label="Breadcrumb" className="mb-8">
            <Link href="/menu" className="eyebrow text-bark underline-offset-4 hover:underline">
              ← The full menu
            </Link>
          </nav>
          <h1 className="sr-only">
            {product.name} — {product.category.name}
          </h1>
          <ProductForm product={product} closedLabel={closedLabel} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
