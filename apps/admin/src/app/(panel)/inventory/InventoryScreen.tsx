"use client";

import type { AdminAddOnGroup, AdminMaterial, AdminProductList, DeductionSettings, StockList } from "@sc/shared";
import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { useRead } from "@/lib/catalogue";
import { useSession } from "@/lib/session";
import { DeductionSettingsPanel } from "./DeductionSettings";
import { LedgerPanel } from "./LedgerPanel";
import { MaterialsPanel } from "./MaterialsPanel";
import { StockPanel } from "./StockPanel";
import { RecipeEditor, type Subject } from "./RecipeEditor";

/** "product:<id>" or "option:<id>" in the address, so a link from the menu lands here. */
function subjectOf(asked: string | null): Subject | null {
  const [kind, id] = (asked ?? "").split(":");
  if ((kind !== "product" && kind !== "option") || !id) return null;
  return { kind, id };
}

export function InventoryScreen() {
  const { can } = useSession();
  const asked = useSearchParams().get("recipe");
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = subjectOf(picked ?? asked);

  const materials = useRead<{ materials: AdminMaterial[] }>("/admin/materials?archived=true", "The materials could not be read.");
  const stock = useRead<StockList>("/admin/inventory/stock", "The shelves could not be read.");
  const settings = useRead<DeductionSettings>("/admin/inventory/settings", "The stock settings could not be read.");
  const products = useRead<AdminProductList>(can("products.view") ? "/admin/catalogue/products" : null, "The drinks could not be read.");
  const groups = useRead<{ groups: AdminAddOnGroup[] }>(can("products.view") ? "/admin/catalogue/add-on-groups" : null, "The add-ons could not be read.");
  // Goes up with every change by hand, which also reads the ledger again.
  const [moves, setMoves] = useState(0);
  const reload = useCallback(() => {
    materials.reload();
    stock.reload();
    setMoves((count) => count + 1);
  }, [materials, stock]);

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Inventory</h1>
        <p className="mt-1 text-sm text-muted-foreground">What the kitchen buys, and what goes into each drink.</p>
      </header>

      {materials.error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {materials.error}
        </p>
      )}

      <div className="mt-6">
        <StockPanel stock={stock.value} reload={reload} />
      </div>

      <div className="mt-10">
        <MaterialsPanel materials={materials.value?.materials ?? []} reload={reload} />
      </div>

      <div className="mt-10">
        <DeductionSettingsPanel settings={settings.value} reload={settings.reload} />
      </div>

      <div className="mt-10">
        <label htmlFor="recipe-for" className="text-sm font-medium">
          Recipe for
        </label>
        <select
          id="recipe-for"
          value={picked ?? asked ?? ""}
          onChange={(event) => setPicked(event.target.value)}
          className="mt-1 h-9 w-full max-w-md rounded-md border border-input bg-transparent px-3 text-sm"
        >
          <option value="">Choose a drink or an add-on</option>
          <optgroup label="Drinks">
            {(products.value?.products ?? []).map((product) => (
              <option key={product.id} value={`product:${product.id}`}>
                {product.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Add-ons">
            {(groups.value?.groups ?? []).flatMap((group) =>
              group.options.map((option) => (
                <option key={option.id} value={`option:${option.id}`}>
                  {group.name}: {option.name}
                </option>
              )),
            )}
          </optgroup>
        </select>
      </div>

      {chosen === null ? null : <RecipeEditor key={`${chosen.kind}:${chosen.id}`} subject={chosen} materials={materials.value?.materials ?? []} onSaved={reload} />}

      <div className="mt-10">
        <LedgerPanel key={moves} materials={stock.value?.rows ?? []} />
      </div>
    </section>
  );
}