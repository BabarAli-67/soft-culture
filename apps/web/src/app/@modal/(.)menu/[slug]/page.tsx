import { loadProduct } from "@/components/product/load";
import { ProductModal } from "@/components/product/ProductModal";

/**
 * The same product, intercepted when a visitor opens it from a card, so it
 * arrives over the page they were reading instead of replacing it.
 */
export default async function ProductModalRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { product, closedLabel } = await loadProduct(slug);
  return <ProductModal product={product} closedLabel={closedLabel} />;
}
