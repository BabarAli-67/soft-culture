"use client";

import { ROLES, type Role, type StaffInvited, type StaffList, type StaffRow } from "@sc/shared";
/* StaffInvited stays imported: the reset-password endpoint returns the same shape. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRead, words } from "@/lib/catalogue";
import { ROLE_LABELS } from "@/lib/roles";
import { useSession } from "@/lib/session";
import { HistoryPanel } from "./HistoryPanel";

const when = (iso: string | null) => (iso === null ? "Never" : new Date(iso).toLocaleString("en-PK", { timeZone: "Asia/Karachi" }));

/** Who works here, what each of them may do, and what they have been doing. */
export function StaffScreen() {
  const { authAsk, user } = useSession();
  const { value, error, reload, loading } = useRead<StaffList>("/admin/staff", "The staff list could not be read.");
  const [form, setForm] = useState<{ email: string; name: string; role: Role }>({ email: "", name: "", role: "cashier" });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [password, setPassword] = useState<{ name: string; password: string } | null>(null);
  const [moves, setMoves] = useState(0);

  const after = () => {
    reload();
    setMoves((count) => count + 1);
  };

  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await job();
    } catch (fault) {
      setProblem(words(fault, "That could not be done."));
    } finally {
      setBusy(null);
    }
  };

  const add = () =>
    run("add", async () => {
      const made = await authAsk<StaffInvited>("/admin/staff", { method: "POST", body: form });
      setPassword({ name: made.staff.name, password: made.oneTimePassword });
      setForm({ email: "", name: "", role: "cashier" });
      after();
    });

  const changeRole = (row: StaffRow, role: Role) =>
    run(row.id, async () => {
      await authAsk(`/admin/staff/${row.id}/role`, { method: "PUT", body: { role } });
      after();
    });

  const setActive = (row: StaffRow, isActive: boolean) =>
    run(row.id, async () => {
      await authAsk(`/admin/staff/${row.id}/active`, { method: "PUT", body: { isActive } });
      after();
    });

  const resetPassword = (row: StaffRow) => {
    if (!window.confirm(`Reset ${row.name}'s password? They will be signed out and given a new one-time password.`)) return;
    void run(row.id, async () => {
      const made = await authAsk<StaffInvited>(`/admin/staff/${row.id}/reset-password`, { method: "POST" });
      setPassword({ name: made.staff.name, password: made.oneTimePassword });
      after();
    });
  };

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Staff and roles</h1>
        <p className="mt-1 text-sm text-muted-foreground">Who works here and what each role may do.</p>
      </header>

      {error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {problem === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {problem}
        </p>
      )}

      {password === null ? null : (
        <div role="status" className="mt-4 rounded-md border border-border bg-secondary p-4 text-sm">
          <p className="font-medium">{password.name} can sign in with this password now.</p>
          <p className="mt-1 font-mono text-base">{password.password}</p>
          <p className="mt-1 text-muted-foreground">Write it down and give it to them in person. It is shown once and cannot be read again.</p>
          <Button type="button" variant="ghost" className="mt-2" onClick={() => setPassword(null)}>
            I have written it down
          </Button>
        </div>
      )}

      <section aria-labelledby="add-heading" className="mt-6 rounded-lg border border-border bg-card p-4">
        <h2 id="add-heading" className="text-sm font-medium">
          Add somebody
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          <div>
            <Label htmlFor="staff-name">Name</Label>
            <Input id="staff-name" value={form.name} onChange={(event) => setForm((old) => ({ ...old, name: event.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="staff-email">Email</Label>
            <Input id="staff-email" type="email" value={form.email} onChange={(event) => setForm((old) => ({ ...old, email: event.target.value }))} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="staff-role">Role</Label>
            <select
              id="staff-role"
              value={form.role}
              onChange={(event) => setForm((old) => ({ ...old, role: event.target.value as Role }))}
              className="mt-1 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <Button type="button" onClick={() => void add()} disabled={busy !== null || form.name.trim() === "" || form.email.trim() === ""}>
              {busy === "add" ? "Adding…" : "Add them"}
            </Button>
          </div>
        </div>
      </section>

      <section aria-labelledby="people-heading" className="mt-6 rounded-lg border border-border bg-card">
        <h2 id="people-heading" className="border-b border-border px-4 py-3 text-sm font-medium">
          Everybody who works here
        </h2>
        {value === null ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">{loading ? "Reading the list…" : "Nobody to show."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Role
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Last signed in
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Working
                  </th>
                </tr>
              </thead>
              <tbody>
                {value.staff.map((row) => {
                  const self = row.id === user?.id;
                  return (
                    <tr key={row.id} className="border-t border-border">
                      <td className="px-4 py-2">
                        <span className="font-medium">{row.name}</span>
                        <span className="block text-xs text-muted-foreground">{row.email}</span>
                        {row.mustChangePassword ? <span className="text-xs text-muted-foreground">Still on their first password</span> : null}
                        {row.lockedUntil === null ? null : <span className="block text-xs text-destructive">Locked out until {when(row.lockedUntil)}</span>}
                      </td>
                      <td className="px-4 py-2">
                        <select
                          aria-label={`What ${row.name} may do`}
                          value={row.role}
                          disabled={self || busy !== null}
                          onChange={(event) => void changeRole(row, event.target.value as Role)}
                          className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-2 text-muted-foreground">{when(row.lastLoginAt)}</td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant={row.isActive ? "ghost" : "outline"}
                            disabled={self || busy !== null}
                            onClick={() => void setActive(row, !row.isActive)}
                          >
                            {row.isActive ? "Switch off" : "Switch on"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={self || busy !== null}
                            onClick={() => resetPassword(row)}
                          >
                            Reset password
                          </Button>
                          {self ? <span className="text-xs text-muted-foreground">That is you</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="mt-10">
        <HistoryPanel key={moves} staff={value?.staff ?? []} />
      </div>
    </section>
  );
}
