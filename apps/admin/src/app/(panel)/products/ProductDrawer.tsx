"use client";

import type { AdminAddOnGroup, AdminCategory, AdminProductDetail } from "@sc/shared";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, useRead, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { PhotoField } from "./PhotoField";

export interface Draft {
  name: string;
  slug: string;
  categoryId: string;
  description: string;
  priceRupees: string;
  tags: string;
  temperature: "HOT" | "ICED";
  caffeine: boolean;
  imageUrl: string;
  sortOrder: string;
  isFeatured: boolean;
  isAvailable: boolean;
  needsReview: boolean;
  groupIds: string[];
}

export function draftOf(product: AdminProductDetail | null, categories: readonly AdminCategory[]): Draft {
  if (product === null) {
    return {
      name: "",
      slug: "",
      categoryId: categories[0]?.id ?? "",
      description: "",
      priceRupees: "",
      tags: "",
      temperature: "HOT",
      caffeine: true,
      imageUrl: "",
      sortOrder: "",
      isFeatured: false,
      isAvailable: true,
      needsReview: false,
      groupIds: [],
    };
  }
  return {
    name: product.name,
    slug: product.slug,
    categoryId: product.categoryId,
    description: product.description,
    priceRupees: rupees(product.basePricePaisa),
    tags: product.tags.join(", "),
    temperature: product.temperature,
    caffeine: product.caffeine,
    imageUrl: product.imageUrl,
    sortOrder: String(product.sortOrder),
    isFeatured: product.isFeatured,
    isAvailable: product.isAvailable,
    needsReview: product.needsReview,
    groupIds: product.groupIds,
  };
}

function body(draft: Draft): Record<string, unknown> {
  return {
    name: draft.name.trim(),
    ...(draft.slug.trim() === "" ? {} : { slug: draft.slug.trim() }),
    categoryId: draft.categoryId,
    description: draft.description.trim(),
    basePricePaisa: paisaOf(draft.priceRupees),
    tags: draft.tags.split(",").map((tag) => tag.trim()).filter((tag) => tag !== ""),
    temperature: draft.temperature,
    caffeine: draft.caffeine,
    imageUrl: draft.imageUrl.trim(),
    ...(draft.sortOrder.trim() === "" ? {} : { sortOrder: Number(draft.sortOrder) }),
    isFeatured: draft.isFeatured,
    isAvailable: draft.isAvailable,
    needsReview: draft.needsReview,
    groupIds: draft.groupIds,
  };
}

/**
 * One drink, in full. A save carries the version the screen read, so the
 * second of two people to press Save is told rather than quietly winning.
 */
export function ProductDrawer({
  product,
  categories,
  groups,
  onClose,
  onSaved,
}: {
  product: AdminProductDetail | null;
  categories: readonly AdminCategory[];
  groups: readonly AdminAddOnGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { authAsk, can } = useSession();
  const [draft, setDraft] = useState<Draft>(() => draftOf(product, categories));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayEdit = can("products.manage");
  const recipe = useRead<{ lines: unknown[]; totalCostPaisa: number }>(
    product === null || !can("inventory.view") ? null : `/admin/catalogue/products/${product.id}/recipe`,
    "The recipe could not be read.",
  );

  const save = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    try {
      if (product === null) await authAsk("/admin/catalogue/products", { method: "POST", body: body(draft) });
      else await authAsk(`/admin/catalogue/products/${product.id}`, { method: "PATCH", body: body(draft), headers: { "If-Match": String(product.version) } });
      onSaved();
    } catch (failure) {
      setProblem(words(failure, "That drink could not be saved."));
    } finally {
      setBusy(false);
    }
  }, [authAsk, draft, onSaved, product]);

  const archive = useCallback(async () => {
    if (product === null) return;
    setBusy(true);
    setProblem(null);
    try {
      await authAsk(`/admin/catalogue/products/${product.id}/archive`, {
        method: "POST",
        body: { archived: !product.isArchived },
        headers: { "If-Match": String(product.version) },
      });
      onSaved();
    } catch (failure) {
      setProblem(words(failure, "That could not be put away."));
    } finally {
      setBusy(false);
    }
  }, [authAsk, onSaved, product]);

  return (
    <aside aria-label={product === null ? "A new drink" : product.name} className="fixed inset-y-0 right-0 z-40 w-full max-w-xl overflow-y-auto border-l bg-background p-6 shadow-xl">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold">{product === null ? "A new drink" : product.name}</h2>
          {product === null ? null : (
            <p className="text-sm text-muted-foreground">
              /{product.slug}
              {product.previousSlugs.length === 0 ? null : <> · was {product.previousSlugs.join(", ")}</>}
            </p>
          )}
        </div>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </header>

      {problem === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}

      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="sm:col-span-2">
          <Label htmlFor="product-name">Name</Label>
          <Input id="product-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={120} disabled={!mayEdit} />
        </div>

        <div>
          <Label htmlFor="product-slug">Web address</Label>
          <Input id="product-slug" value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="made from the name" disabled={!mayEdit} />
        </div>

        <div>
          <Label htmlFor="product-category">Category</Label>
          <select
            id="product-category"
            value={draft.categoryId}
            onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}
            disabled={!mayEdit}
            className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
          >
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <Label htmlFor="product-price">Price in rupees</Label>
          <Input id="product-price" value={draft.priceRupees} onChange={(event) => setDraft({ ...draft, priceRupees: event.target.value })} inputMode="decimal" required disabled={!mayEdit} />
        </div>

        <div>
          <Label htmlFor="product-order">Position</Label>
          <Input id="product-order" value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })} inputMode="numeric" placeholder="0" disabled={!mayEdit} />
        </div>

        <div className="sm:col-span-2">
          <Label htmlFor="product-description">Description</Label>
          <textarea
            id="product-description"
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            rows={3}
            maxLength={2000}
            disabled={!mayEdit}
            className="mt-1 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
          />
        </div>

        <div className="sm:col-span-2">
          <Label htmlFor="product-tags">Tags, separated by commas</Label>
          <Input id="product-tags" value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} placeholder="single origin, seasonal" disabled={!mayEdit} />
        </div>

        <PhotoField value={draft.imageUrl} onChange={(imageUrl) => setDraft({ ...draft, imageUrl })} />

        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium">Served</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            {(["HOT", "ICED"] as const).map((temperature) => (
              <label key={temperature} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="temperature"
                  checked={draft.temperature === temperature}
                  onChange={() => setDraft({ ...draft, temperature })}
                  disabled={!mayEdit}
                  className="size-4"
                />
                {temperature === "HOT" ? "Hot" : "Iced"}
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.caffeine} onChange={(event) => setDraft({ ...draft, caffeine: event.target.checked })} disabled={!mayEdit} className="size-4" />
              Has caffeine
            </label>
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium">On the website</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.isAvailable} onChange={(event) => setDraft({ ...draft, isAvailable: event.target.checked })} disabled={!mayEdit} className="size-4" />
              In stock
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.isFeatured} onChange={(event) => setDraft({ ...draft, isFeatured: event.target.checked })} disabled={!mayEdit} className="size-4" />
              Best seller (show on home page)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={draft.needsReview} onChange={(event) => setDraft({ ...draft, needsReview: event.target.checked })} disabled={!mayEdit} className="size-4" />
              Still to be checked by the client
            </label>
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium">Add-on groups</legend>
          {groups.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">None yet.</p>
          ) : (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {groups.map((group) => (
                <label key={group.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.groupIds.includes(group.id)}
                    disabled={!mayEdit}
                    className="size-4"
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        groupIds: event.target.checked ? [...draft.groupIds, group.id] : draft.groupIds.filter((id) => id !== group.id),
                      })
                    }
                  />
                  {group.name}
                  <span className="text-muted-foreground">({group.options.length})</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        {product === null ? null : (
          <p className="sm:col-span-2 text-sm text-muted-foreground">
            Recipe: {recipe.value === null ? "—" : `${recipe.value.lines.length} material${recipe.value.lines.length === 1 ? "" : "s"}, costing Rs ${rupees(recipe.value.totalCostPaisa)}`}
            {can("inventory.view") ? (
              <>
                {" · "}
                <Link href={`/inventory?recipe=product:${product.id}`} className="font-medium text-primary underline underline-offset-4">
                  Edit the recipe
                </Link>
              </>
            ) : null}
          </p>
        )}

        {mayEdit ? (
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy || draft.name.trim() === "" || draft.categoryId === ""}>
              Save
            </Button>
            {product === null ? null : (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void archive()}>
                {product.isArchived ? "Put it back on the menu" : "Take it off the menu"}
              </Button>
            )}
          </div>
        ) : null}
      </form>
    </aside>
  );
}
