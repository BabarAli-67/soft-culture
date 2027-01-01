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

  const field = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1.4fr]">
      <section aria-labelledby="posts-heading" className="rounded-lg border border-border bg-card p-5">
        <h2 id="posts-heading" className="text-xl font-semibold tracking-tight">Posts</h2>
        <p className="mt-1 text-sm text-muted-foreground">Everything written and scheduled, newest first.</p>
        <ul className="mt-5 space-y-3">
          {posts.map((post) => {
            const published = post.publishAt !== null && new Date(post.publishAt) <= new Date();
            return (
              <li key={post.id} className="rounded-lg border border-border bg-background p-4 transition-colors hover:border-foreground/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-base font-semibold">{post.title || "Untitled"}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${published ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
                        {published ? "Published" : "Draft"}
                      </span>
                      {post.publishAt ? <span>{new Date(post.publishAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</span> : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-sm">
                    <button onClick={() => edit(post)} className="font-medium text-primary underline-offset-4 hover:underline">Edit</button>
                    <button onClick={() => remove(post.id)} className="font-medium text-destructive underline-offset-4 hover:underline">Delete</button>
                  </div>
                </div>
              </li>
            );
          })}
          {posts.length === 0 ? <li className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nothing written yet.</li> : null}
        </ul>
      </section>

      <section aria-labelledby="editor-heading" className="rounded-lg border border-border bg-card p-5">
        <h2 id="editor-heading" className="text-xl font-semibold tracking-tight">{draft.id ? "Edit post" : "New post"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Leave the publish time empty to keep it as a draft.</p>
        <div className="mt-5 grid gap-4">
          <label className="block">
            <span className="text-sm font-medium">Title</span>
            <input className={`mt-1 ${field}`} placeholder="How we pour the iced latte" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-sm font-medium">URL slug</span>
              <input className={`mt-1 ${field}`} placeholder="how-we-pour" value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Publish at</span>
              <input
                type="datetime-local"
                className={`mt-1 ${field}`}
                value={draft.publishAt ? draft.publishAt.slice(0, 16) : ""}
                onChange={(event) => setDraft({ ...draft, publishAt: event.target.value ? new Date(event.target.value).toISOString() : null })}
              />
            </label>
          </div>
          <label className="block">
            <span className="text-sm font-medium">Description <span className="text-muted-foreground">(for search engines)</span></span>
            <input className={`mt-1 ${field}`} placeholder="One or two sentences" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Cover image URL</span>
            <input className={`mt-1 ${field}`} placeholder="/images/pour-cream.jpg" value={draft.coverImageUrl} onChange={(event) => setDraft({ ...draft, coverImageUrl: event.target.value })} />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Body <span className="text-muted-foreground">(HTML, cleaned on the server)</span></span>
            <textarea className={`mt-1 font-mono text-sm ${field}`} rows={12} placeholder="<p>The first sip…</p>" value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} />
          </label>
          {problem ? <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{problem}</p> : null}
          <div className="flex flex-wrap gap-2 pt-2">
            <button onClick={save} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">Save post</button>
            {draft.id ? <button onClick={() => setDraft(EMPTY)} className="rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted">Cancel</button> : null}
          </div>
        </div>
      </section>
    </div>
  );
}
