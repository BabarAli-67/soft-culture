import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requireRight("categories.view");
  return (
    <Allowed permission="categories.view">
      <Placeholder title="Categories" arrives="SC-4.5">
        How the menu is grouped.
      </Placeholder>
    </Allowed>
  );
}
