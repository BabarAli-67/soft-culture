import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { Placeholder } from "@/components/panel/Placeholder";
import { requireRight } from "@/lib/guard";

export const metadata: Metadata = { title: "Blog" };

export default async function BlogPage() {
  await requireRight("blog.view");
  return (
    <Allowed permission="blog.view">
      <Placeholder title="Blog" arrives="SC-5.6">
        Posts for the shop's own site.
      </Placeholder>
    </Allowed>
  );
}
