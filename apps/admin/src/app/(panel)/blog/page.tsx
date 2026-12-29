import type { Metadata } from "next";
import { Allowed } from "@/components/panel/Allowed";
import { requireRight } from "@/lib/guard";
import { BlogEditor } from "./BlogEditor";

export const metadata: Metadata = { title: "Blog" };

export default async function BlogPage() {
  await requireRight("blog.view");
  return (
    <Allowed permission="blog.view">
      <BlogEditor />
    </Allowed>
  );
}
