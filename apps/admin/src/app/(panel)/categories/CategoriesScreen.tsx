"use client";

import type { AdminCategory } from "@sc/shared";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRead, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

interface Draft {
  name: string;
  slug: string;
  sortOrder: string;
  isVisible: boolean;
}

const emptyDraft: Draft = { name: "", slug: "", sortOrder: "", isVisible: true };
const draftOf = (row: AdminCategory): Draft => ({ name: row.name, slug: row.slug, sortOrder: String(row.sortOrder), isVisible: row.isVisible });

/** The parts of a category the API takes. A blank web address is worked out from the name. */
function body(draft: Draft): Record<string, unknown> {
  return {
    name: draft.name.trim(),
    ...(draft.slug.trim() === "" ? {} : { slug: draft.slug.trim() }),
    ...(draft.sortOrder.trim() === "" ? {} : { sortOrder: Number(draft.sortOrder) }),
    isVisible: draft.isVisible,
  };
}

export function CategoriesScreen() {
  const { authAsk, can } = useSession();
  const [archived, setArchived] = useState(false);
  const list = useRead<{ categories: AdminCategory[] }>(`/admin/catalogue/categories?archived=${archived}`, "The categories could not be read.");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayEdit = can("categories.manage");

  const open = useCallback((row: AdminCategory | null) => {
    setProblem(null);
    setEditing(row === null ? "new" : row.id);
    setDraft(row === null ? emptyDraft : draftOf(row));
  }, []);

  const save = useCallback(
    async (row: AdminCategory | null) => {
      setBusy(true);
      setProblem(null);
      try {
        if (row === null) await authAsk("/admin/catalogue/categories", { method: "POST", body: body(draft) });
        else await authAsk(`/admin/catalogue/categories/${row.id}`, { method: "PATCH", body: body(draft), headers: { "If-Match": String(row.version) } });
        setEditing(null);
        list.reload();
      } catch (failure) {
        setProblem(words(failure, "That could not be saved."));
      } finally {
        setBusy(false);
      }
    },
    [authAsk, draft, list],
  );

  const archive = useCallback(
    async (row: AdminCategory, away: boolean) => {
      setBusy(true);
      setProblem(null);
      try {
        await authAsk(`/admin/catalogue/categories/${row.id}/archive`, { method: "POST", body: { archived: away }, headers: { "If-Match": String(row.version) } });
        list.reload();
      } catch (failure) {
        setProblem(words(failure, "That could not be put away."));
      } finally {
        setBusy(false);
      }
    },
    [authAsk, list],
  );

  const rows = list.value?.categories ?? [];

  return (
    <section className="max-w-3xl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Categories</h1>
          <p className="mt-1 text-sm text-muted-foreground">The parts of the menu, in the order the website shows them.</p>
        </div>
        {mayEdit ? <Button onClick={() => open(null)}>Add a category</Button> : null}
      </header>

      <label className="mt-5 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} className="size-4" />
        Show the ones that have been put away
      </label>

      {problem === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}
      {list.error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {list.error}
        </p>
      )}

      {editing === "new" ? <Editor draft={draft} setDraft={setDraft} busy={busy} onSave={() => void save(null)} onCancel={() => setEditing(null)} /> : null}

      <ul className="mt-5 divide-y rounded-lg border">
        {rows.length === 0 && !list.loading ? <li className="px-4 py-6 text-sm text-muted-foreground">No categories yet.</li> : null}
        {rows.map((row) => (
          <li key={row.id} className="px-4 py-3">
            {editing === row.id ? (
              <Editor draft={draft} setDraft={setDraft} busy={busy} onSave={() => void save(row)} onCancel={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {row.name}
                    {row.isVisible ? null : <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs font-normal">Hidden</span>}
                    {row.isArchived ? <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs font-normal">Put away</span> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    /{row.slug} · position {row.sortOrder} · {row.productCount} drink{row.productCount === 1 ? "" : "s"}
                  </p>
                </div>
                {mayEdit ? (
                  <div className="flex gap-2">
                    <Button variant="outline" disabled={busy} onClick={() => open(row)}>
                      Edit
                    </Button>
                    <Button variant="outline" disabled={busy} onClick={() => void archive(row, !row.isArchived)}>
                      {row.isArchived ? "Bring back" : "Put away"}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Editor({
  draft,
  setDraft,
  busy,
  onSave,
  onCancel,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="grid gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div>
        <Label htmlFor="category-name">Name</Label>
        <Input id="category-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required maxLength={120} />
      </div>
      <div>
        <Label htmlFor="category-slug">Web address</Label>
        <Input id="category-slug" value={draft.slug} onChange={(event) => setDraft({ ...draft, slug: event.target.value })} placeholder="made from the name" />
      </div>
      <div>
        <Label htmlFor="category-order">Position</Label>
        <Input id="category-order" value={draft.sortOrder} onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })} inputMode="numeric" placeholder="last" />
      </div>
      <label className="flex items-end gap-2 text-sm">
        <input type="checkbox" checked={draft.isVisible} onChange={(event) => setDraft({ ...draft, isVisible: event.target.checked })} className="mb-2.5 size-4" />
        Show it on the website
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy || draft.name.trim() === ""}>
          Save
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
