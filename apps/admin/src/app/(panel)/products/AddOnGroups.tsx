"use client";

import type { AdminAddOnGroup, AdminAddOnOption } from "@sc/shared";
import { ADD_ON_GROUP_TYPES } from "@sc/shared";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { paisaOf, rupees, words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

const TYPE_WORDS: Record<(typeof ADD_ON_GROUP_TYPES)[number], string> = {
  SINGLE: "Choose one",
  MULTI: "Choose any",
  STEPPER: "Choose how many",
};

interface GroupDraft {
  name: string;
  type: (typeof ADD_ON_GROUP_TYPES)[number];
  min: string;
  max: string;
  required: boolean;
}

const emptyGroup: GroupDraft = { name: "", type: "SINGLE", min: "0", max: "1", required: false };

/** The add-on groups and their options, in one place under the drinks. */
export function AddOnGroups({ groups, reload }: { groups: readonly AdminAddOnGroup[]; reload: () => void }) {
  const { authAsk, can } = useSession();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<GroupDraft>(emptyGroup);
  const [optionFor, setOptionFor] = useState<string | null>(null);
  const [option, setOption] = useState({ name: "", priceRupees: "0" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mayEdit = can("products.manage");

  const run = useCallback(
    async (work: () => Promise<unknown>, fallback: string) => {
      setBusy(true);
      setProblem(null);
      try {
        await work();
        setEditing(null);
        setOptionFor(null);
        reload();
      } catch (failure) {
        setProblem(words(failure, fallback));
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  const groupBody = () => ({
    name: draft.name.trim(),
    type: draft.type,
    min: Number(draft.min),
    max: Number(draft.max),
    required: draft.required,
  });

  return (
    <section className="mt-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold">Add-ons</h2>
          <p className="mt-1 text-sm text-muted-foreground">Milk, shots, syrups: the choices a drink offers.</p>
        </div>
        {mayEdit ? (
          <Button
            variant="outline"
            onClick={() => {
              setDraft(emptyGroup);
              setEditing("new");
            }}
          >
            Add a group
          </Button>
        ) : null}
      </header>

      {problem === null ? null : (
        <p role="alert" className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {problem}
        </p>
      )}

      {editing === "new" ? (
        <GroupEditor
          draft={draft}
          setDraft={setDraft}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={() => void run(() => authAsk("/admin/catalogue/add-on-groups", { method: "POST", body: groupBody() }), "That group could not be saved.")}
        />
      ) : null}

      <ul className="mt-4 space-y-3">
        {groups.map((group) => (
          <li key={group.id} className="rounded-lg border p-4">
            {editing === group.id ? (
              <GroupEditor
                draft={draft}
                setDraft={setDraft}
                busy={busy}
                onCancel={() => setEditing(null)}
                onSave={() =>
                  void run(
                    () => authAsk(`/admin/catalogue/add-on-groups/${group.id}`, { method: "PATCH", body: groupBody(), headers: { "If-Match": String(group.version) } }),
                    "That group could not be saved.",
                  )
                }
              />
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {group.name}
                    {group.isArchived ? <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs font-normal">Put away</span> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {TYPE_WORDS[group.type]} · {group.min} to {group.max} · {group.required ? "must be chosen" : "optional"} · on {group.productCount} drink
                    {group.productCount === 1 ? "" : "s"}
                  </p>
                </div>
                {mayEdit ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setDraft({ name: group.name, type: group.type, min: String(group.min), max: String(group.max), required: group.required });
                        setEditing(group.id);
                      }}
                    >
                      Edit
                    </Button>
                    <Button variant="outline" disabled={busy} onClick={() => setOptionFor(optionFor === group.id ? null : group.id)}>
                      Add an option
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            authAsk(`/admin/catalogue/add-on-groups/${group.id}/archive`, {
                              method: "POST",
                              body: { archived: !group.isArchived },
                              headers: { "If-Match": String(group.version) },
                            }),
                          "That group could not be put away.",
                        )
                      }
                    >
                      {group.isArchived ? "Bring back" : "Put away"}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}

            {optionFor === group.id ? (
              <form
                className="mt-3 flex flex-wrap items-end gap-3 rounded-md bg-muted/30 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(
                    () =>
                      authAsk(`/admin/catalogue/add-on-groups/${group.id}/options`, {
                        method: "POST",
                        body: { name: option.name.trim(), pricePaisa: paisaOf(option.priceRupees) },
                      }),
                    "That option could not be added.",
                  );
                  setOption({ name: "", priceRupees: "0" });
                }}
              >
                <div>
                  <Label htmlFor={`option-name-${group.id}`}>Name</Label>
                  <Input id={`option-name-${group.id}`} value={option.name} onChange={(event) => setOption({ ...option, name: event.target.value })} required />
                </div>
                <div>
                  <Label htmlFor={`option-price-${group.id}`}>Extra, in rupees</Label>
                  <Input id={`option-price-${group.id}`} value={option.priceRupees} onChange={(event) => setOption({ ...option, priceRupees: event.target.value })} inputMode="decimal" />
                </div>
                <Button type="submit" disabled={busy || option.name.trim() === ""}>
                  Add
                </Button>
              </form>
            ) : null}

            <ul className="mt-3 divide-y border-t">
              {group.options.length === 0 ? <li className="pt-2 text-sm text-muted-foreground">No options yet.</li> : null}
              {group.options.map((row) => (
                <Option key={row.id} option={row} busy={busy} mayEdit={mayEdit} run={run} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Option({
  option,
  busy,
  mayEdit,
  run,
}: {
  option: AdminAddOnOption;
  busy: boolean;
  mayEdit: boolean;
  run: (work: () => Promise<unknown>, fallback: string) => Promise<void>;
}) {
  const { authAsk, can } = useSession();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
      <span>
        {option.name} · Rs {rupees(option.pricePaisa)}
        {option.isAvailable ? null : <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs">Not available</span>}
        {option.isArchived ? <span className="ml-2 rounded bg-muted px-2 py-0.5 text-xs">Put away</span> : null}
      </span>
      <span className="flex gap-2">
        {can("inventory.view") ? (
          <a href={`/inventory?recipe=option:${option.id}`} className="font-medium text-primary underline underline-offset-4">
            What it changes
          </a>
        ) : null}
        {mayEdit ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(
                () => authAsk(`/admin/catalogue/add-on-options/${option.id}/archive`, { method: "POST", body: { archived: !option.isArchived } }),
                "That option could not be put away.",
              )
            }
          >
            {option.isArchived ? "Bring back" : "Put away"}
          </Button>
        ) : null}
      </span>
    </li>
  );
}

function GroupEditor({
  draft,
  setDraft,
  busy,
  onSave,
  onCancel,
}: {
  draft: GroupDraft;
  setDraft: (draft: GroupDraft) => void;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <form
      className="grid gap-3 rounded-md bg-muted/30 p-3 sm:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="sm:col-span-2">
        <Label htmlFor="group-name">Name</Label>
        <Input id="group-name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required />
      </div>
      <div>
        <Label htmlFor="group-type">How it is chosen</Label>
        <select
          id="group-type"
          value={draft.type}
          onChange={(event) => setDraft({ ...draft, type: event.target.value as GroupDraft["type"] })}
          className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
        >
          {ADD_ON_GROUP_TYPES.map((type) => (
            <option key={type} value={type}>
              {TYPE_WORDS[type]}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-end gap-2 text-sm">
        <input type="checkbox" checked={draft.required} onChange={(event) => setDraft({ ...draft, required: event.target.checked })} className="mb-2.5 size-4" />
        Must be chosen
      </label>
      <div>
        <Label htmlFor="group-min">Fewest</Label>
        <Input id="group-min" value={draft.min} onChange={(event) => setDraft({ ...draft, min: event.target.value })} inputMode="numeric" />
      </div>
      <div>
        <Label htmlFor="group-max">Most</Label>
        <Input id="group-max" value={draft.max} onChange={(event) => setDraft({ ...draft, max: event.target.value })} inputMode="numeric" />
      </div>
      <div className="flex items-end gap-2 sm:col-span-2">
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
