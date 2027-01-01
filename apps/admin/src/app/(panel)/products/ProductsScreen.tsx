"use client";

import type { AdminAddOnGroup, AdminCategory, AdminProductDetail, AdminProductList } from "@sc/shared";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { rupees, useRead } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { AddOnGroups } from "./AddOnGroups";
import { ProductDrawer } from "./ProductDrawer";

type Showing = "hide" | "show" | "only";

const SHOWING: { value: Showing; label: string }[] = [
  { value: "hide", label: "On the menu" },
  { value: "only", label: "Put away" },
  { value: "show", label: "All" },
];

export function ProductsScreen() {
  const { can } = useSession();
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [archived, setArchived] = useState<Showing>("hide");
  const [open, setOpen] = useState<string | "new" | null>(null);

  const query = new URLSearchParams({ archived, ...(search.trim() === "" ? {} : { q: search.trim() }), ...(categoryId === "" ? {} : { categoryId }) });
  const list = useRead<AdminProductList>(`/admin/catalogue/products?${query.toString()}`, "The drinks could not be read.");
  const categories = useRead<{ categories: AdminCategory[] }>("/admin/catalogue/categories", "The categories could not be read.");
  const groups = useRead<{ groups: AdminAddOnGroup[] }>("/admin/catalogue/add-on-groups", "The add-ons could not be read.");
  const chosen = useRead<AdminProductDetail>(open === null || open === "new" ? null : `/admin/catalogue/products/${open}`, "That drink could not be opened.");

  const saved = useCallback(() => {
    setOpen(null);
    list.reload();
    groups.reload();
  }, [groups, list]);

  const rows = list.value?.products ?? [];

  return (
    <section>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Drinks</h1>
          <p className="mt-1 text-sm text-muted-foreground">Everything on the menu, with its price and photo.</p>
        </div>
        {can("products.manage") ? <Button onClick={() => setOpen("new")}>Add a drink</Button> : null}
      </header>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name" className="max-w-xs" aria-label="Search by name" />
        <select
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          aria-label="Category"
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="">Every category</option>
          {(categories.value?.categories ?? []).map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <select
          value={archived}
          onChange={(event) => setArchived(event.target.value as Showing)}
          aria-label="What to show"
          className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
        >
          {SHOWING.map((one) => (
            <option key={one.value} value={one.value}>
              {one.label}
            </option>
          ))}
        </select>
        <span className="text-sm text-muted-foreground">{list.loading ? "Reading…" : `${list.value?.total ?? 0} drink${list.value?.total === 1 ? "" : "s"}`}</span>
      </div>

      {list.error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {list.error}
        </p>
      )}

      <div className="mt-4 overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th scope="col" className="px-4 py-2 font-medium">
                Name
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Category
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                Price
              </th>
              <th scope="col" className="px-4 py-2 font-medium">
                State
              </th>
              <th scope="col" className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.length === 0 && !list.loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-muted-foreground">
                  Nothing matches.
                </td>
              </tr>
            ) : null}
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-2 font-medium">
                  {row.name}
                  <span className="block text-xs font-normal text-muted-foreground">/{row.slug}</span>
                </td>
                <td className="px-4 py-2">{row.categoryName}</td>
                <td className="px-4 py-2 tabular-nums">Rs {rupees(row.basePricePaisa)}</td>
                <td className="px-4 py-2 text-muted-foreground">
                  {row.isArchived ? "Put away" : row.isAvailable ? "On the menu" : "Sold out"}
                  {row.isFeatured ? " · best seller" : ""}
                  {row.needsReview ? " · to be checked" : ""}
                </td>
                <td className="px-4 py-2 text-right">
                  <Button variant="outline" onClick={() => setOpen(row.id)}>
                    Open
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <AddOnGroups groups={groups.value?.groups ?? []} reload={groups.reload} />

      {open === "new" ? (
        <ProductDrawer key="new" product={null} categories={categories.value?.categories ?? []} groups={groups.value?.groups ?? []} onClose={() => setOpen(null)} onSaved={saved} />
      ) : null}
      {open !== null && open !== "new" && chosen.value !== null ? (
        <ProductDrawer
          key={chosen.value.id}
          product={chosen.value}
          categories={categories.value?.categories ?? []}
          groups={groups.value?.groups ?? []}
          onClose={() => setOpen(null)}
          onSaved={saved}
        />
      ) : null}
    </section>
  );
}
