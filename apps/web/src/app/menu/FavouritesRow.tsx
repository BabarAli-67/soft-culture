import Link from "next/link";
import Image from "next/image";
import { apiOrigin } from "@/lib/env";
import type { favouritesListSchema } from "@sc/shared";
import type { z } from "zod";

type Favourites = z.infer<typeof favouritesListSchema>["favourites"];

async function readFavourites(): Promise<Favourites> {
  try {
    const response = await fetch(`${apiOrigin()}/v1/reviews/favourites`, { next: { revalidate: 300 } });
    if (!response.ok) return [];
    const data = (await response.json()) as { favourites: Favourites };
    return data.favourites;
  } catch {
    return [];
  }
}

/** Shown on /menu above the category rail. Hidden when fewer than three
 *  products qualify, so the row never looks half-empty. */
export async function FavouritesRow() {
  const favourites = await readFavourites();
  if (favourites.length < 3) return null;
  return (
    <section aria-labelledby="favourites-heading" className="mx-auto mt-10 max-w-6xl px-5 sm:px-10 lg:px-16">
      <h2 id="favourites-heading" className="text-sm font-semibold uppercase tracking-wide text-bark">Customer favourites</h2>
      <ul className="mt-4 flex gap-4 overflow-x-auto pb-2">
        {favourites.map((favourite) => (
          <li key={favourite.productId} className="w-40 shrink-0">
            <Link href={`/menu/${favourite.slug}`} className="block">
              <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-bark/20">
                {favourite.imageUrl ? (
                  <Image src={favourite.imageUrl} alt={favourite.name} fill sizes="160px" />
                ) : null}
              </div>
              <p className="mt-2 text-sm font-medium text-ink">{favourite.name}</p>
              <p className="text-xs text-ink/60">★ {favourite.averageStars.toFixed(1)} · {favourite.ratingCount}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
