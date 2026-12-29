import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { CategoriesScreen } from "./CategoriesScreen";

export const metadata: Metadata = { title: "Categories" };

export default async function CategoriesPage() {
  await requireRight("categories.view");
  return (
    <Allowed permission="categories.view">
      <CategoriesScreen />
    </Allowed>
  );
}
