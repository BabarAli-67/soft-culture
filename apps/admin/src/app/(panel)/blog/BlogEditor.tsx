"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "@/lib/session";

interface Post {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverImageUrl: string;
  body: string;
  publishAt: string | null;
  categoryId: string | null;
  relatedProductIds: string[];
}

const EMPTY: Omit<Post, "id"> = {
  slug: "",
  title: "",
  description: "",
  coverImageUrl: "",
  body: "",
  publishAt: null,
  categoryId: null,
  relatedProductIds: [],
};

export function BlogEditor() {
  const { authAsk } = useSession();
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState<Omit<Post, "id"> & { id?: string }>(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { posts } = await authAsk<{ posts: Post[] }>(`/admin/blog`);
    setPosts(posts);
  }, [authAsk]);

  useEffect(() => {
    void (async () => {
      const { posts } = await authAsk<{ posts: Post[] }>(`/admin/blog`);
      setPosts(posts);
    })();
  }, [authAsk]);

  const save = async () => {
    setProblem(null);
    try {
      const payload = {
        slug: draft.slug,
        title: draft.title,
        description: draft.description,
        coverImageUrl: draft.coverImageUrl,
        body: draft.body,
        publishAt: draft.publishAt,
        categoryId: draft.categoryId,
        relatedProductIds: draft.relatedProductIds,
      };
      if (draft.id) {
        await authAsk(`/admin/blog/${draft.id}`, { method: "PUT", body: payload });
      } else {
        await authAsk(`/admin/blog`, { method: "POST", body: payload });
      }
      setDraft(EMPTY);
      await refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Could not save");
    }
  };

  const remove = async (id: string) => {
    await authAsk(`/admin/blog/${id}`, { method: "DELETE" });
    await refresh();
  };

  const edit = (post: Post) => setDraft(post);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr]">
      <section>
        <h2 className="text-lg font-semibold">Posts</h2>
        <ul className="mt-4 space-y-2">
          {posts.map((post) => (
            <li key={post.id} className="rounded-lg border border-ink/10 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{post.title}</p>
                  <p className="text-xs text-ink/60">
                    {post.publishAt ? `Published ${new Date(post.publishAt).toLocaleString()}` : "Draft"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => edit(post)} className="text-sm underline">Edit</button>
                  <button onClick={() => remove(post.id)} className="text-sm text-red-600 underline">Delete</button>
                </div>
              </div>
            </li>
          ))}
          {posts.length === 0 ? <p className="text-sm text-ink/60">No posts yet.</p> : null}
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold">{draft.id ? "Edit post" : "New post"}</h2>
        <div className="mt-4 space-y-3">
          <input className="w-full rounded border p-2" placeholder="Title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          <input className="w-full rounded border p-2" placeholder="Slug" value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} />
          <input className="w-full rounded border p-2" placeholder="Description (for search engines)" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          <input className="w-full rounded border p-2" placeholder="Cover image URL" value={draft.coverImageUrl} onChange={(event) => setDraft({ ...draft, coverImageUrl: event.target.value })} />
          <textarea className="w-full rounded border p-2 font-mono text-sm" rows={10} placeholder="Body (HTML &mdash; cleaned on the server)" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
          <label className="block text-sm">
            Publish at (blank = draft)
            <input
              type="datetime-local"
              className="mt-1 w-full rounded border p-2"
              value={draft.publishAt ? draft.publishAt.slice(0, 16) : ""}
              onChange={(event) => setDraft({ ...draft, publishAt: event.target.value ? new Date(event.target.value).toISOString() : null })}
            />
          </label>
          {problem ? <p className="text-sm text-red-600">{problem}</p> : null}
          <div className="flex gap-2">
            <button onClick={save} className="rounded-full bg-ink px-4 py-2 text-cream">Save</button>
            {draft.id ? <button onClick={() => setDraft(EMPTY)} className="rounded-full border px-4 py-2">Cancel</button> : null}
          </div>
        </div>
      </section>
    </div>
  );
}
