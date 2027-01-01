"use client";

import type { Settings } from "@sc/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

const DAYS = [
  { weekday: 1, name: "Monday" },
  { weekday: 2, name: "Tuesday" },
  { weekday: 3, name: "Wednesday" },
  { weekday: 4, name: "Thursday" },
  { weekday: 5, name: "Friday" },
  { weekday: 6, name: "Saturday" },
  { weekday: 7, name: "Sunday" },
] as const;

interface Row {
  open: boolean;
  opensAt: string;
  closesAt: string;
}

const rowsOf = (settings: Settings): Record<number, Row> => {
  const byDay: Record<number, Row> = {};
  for (const { weekday } of DAYS) {
    const found = settings.hours.find((row) => row.weekday === weekday);
    byDay[weekday] = found ? { open: true, opensAt: found.opensAt, closesAt: found.closesAt } : { open: false, opensAt: "08:00", closesAt: "20:00" };
  }
  return byDay;
};

/**
 * When the shop is open: the weekly hours, the switch that beats them, and the
 * holidays. All three decide together whether the website says OPEN, and the
 * API has the last word.
 */
export function HoursPanel({ settings, saved, reload }: { settings: Settings; saved: (next: Settings) => void; reload: () => void }) {
  const { authAsk } = useSession();
  const [rows, setRows] = useState<Record<number, Row>>(() => rowsOf(settings));
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [holiday, setHoliday] = useState({ startsOn: "", endsOn: "", reason: "" });

  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    setProblem(null);
    try {
      await job();
    } catch (error) {
      setProblem(words(error, "That could not be saved."));
    } finally {
      setBusy(null);
    }
  };

  const saveHours = () =>
    run("hours", async () => {
      const body = {
        rows: DAYS.filter(({ weekday }) => rows[weekday]?.open).map(({ weekday }) => ({
          weekday,
          opensAt: rows[weekday]?.opensAt ?? "08:00",
          closesAt: rows[weekday]?.closesAt ?? "20:00",
        })),
      };
      const next = await authAsk<Settings>("/admin/settings/hours", { method: "PUT", body });
      saved(next);
      setRows(rowsOf(next));
    });

  const setSwitch = (isOpen: boolean | null) =>
    run("switch", async () => {
      const next = await authAsk<Settings>("/admin/settings/open-now", { method: "PUT", body: { isOpen, until: null } });
      saved(next);
    });

  const addHoliday = () =>
    run("holiday", async () => {
      await authAsk("/admin/settings/closures", { method: "POST", body: holiday });
      setHoliday({ startsOn: "", endsOn: "", reason: "" });
      reload();
    });

  const removeHoliday = (id: string) =>
    run(id, async () => {
      await authAsk(`/admin/settings/closures/${id}`, { method: "DELETE" });
      reload();
    });

  const switchSays =
    settings.openNow === null ? "On the weekly hours" : settings.openNow.isOpen ? "Forced open, whatever the hours say" : "Shut, whatever the hours say";

  return (
    <section aria-labelledby="hours-heading" className="rounded-lg border border-border bg-card p-4">
      <h2 id="hours-heading" className="text-xl font-semibold tracking-tight">
        Opening hours
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Weekly times, holidays, and the override switch for today.</p>

      <div className="mt-4 rounded-md border border-border p-3">
        <p className="text-sm font-medium">Right now: {switchSays}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void setSwitch(false)} disabled={busy !== null}>
            Shut the shop now
          </Button>
          <Button type="button" variant="outline" onClick={() => void setSwitch(true)} disabled={busy !== null}>
            Open it now
          </Button>
          <Button type="button" variant="ghost" onClick={() => void setSwitch(null)} disabled={busy !== null || settings.openNow === null}>
            Back to the weekly hours
          </Button>
        </div>
      </div>

      <table className="mt-4 w-full text-sm">
        <caption className="sr-only">The weekly opening hours</caption>
        <thead className="text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 font-medium">
              Day
            </th>
            <th scope="col" className="py-2 font-medium">
              Open
            </th>
            <th scope="col" className="py-2 font-medium">
              From
            </th>
            <th scope="col" className="py-2 font-medium">
              To
            </th>
          </tr>
        </thead>
        <tbody>
          {DAYS.map(({ weekday, name }) => {
            const row = rows[weekday] ?? { open: false, opensAt: "08:00", closesAt: "20:00" };
            return (
              <tr key={weekday} className="border-t border-border">
                <th scope="row" className="py-2 text-left font-normal">
                  {name}
                </th>
                <td className="py-2">
                  <input
                    type="checkbox"
                    aria-label={`Open on ${name}`}
                    checked={row.open}
                    onChange={(event) => setRows((old) => ({ ...old, [weekday]: { ...row, open: event.target.checked } }))}
                    className="size-4"
                  />
                </td>
                <td className="py-2">
                  <Input
                    type="time"
                    aria-label={`${name} opens at`}
                    value={row.opensAt}
                    disabled={!row.open}
                    onChange={(event) => setRows((old) => ({ ...old, [weekday]: { ...row, opensAt: event.target.value } }))}
                    className="h-9 w-32"
                  />
                </td>
                <td className="py-2">
                  <Input
                    type="time"
                    aria-label={`${name} closes at`}
                    value={row.closesAt}
                    disabled={!row.open}
                    onChange={(event) => setRows((old) => ({ ...old, [weekday]: { ...row, closesAt: event.target.value } }))}
                    className="h-9 w-32"
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <Button type="button" className="mt-4" onClick={() => void saveHours()} disabled={busy !== null}>
        {busy === "hours" ? "Saving…" : "Save the week"}
      </Button>

      <div className="mt-6 border-t border-border pt-4">
        <h3 className="text-base font-semibold">Holidays</h3>
        {settings.closures.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No days off booked.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {settings.closures.map((closure) => (
              <li key={closure.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  {closure.startsOn === closure.endsOn ? closure.startsOn : `${closure.startsOn} to ${closure.endsOn}`} · {closure.reason}
                </span>
                <Button type="button" variant="ghost" onClick={() => void removeHoliday(closure.id)} disabled={busy !== null}>
                  Take it off
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="holiday-from" className="text-xs text-muted-foreground">
              First day
            </label>
            <Input
              id="holiday-from"
              type="date"
              value={holiday.startsOn}
              onChange={(event) => setHoliday((old) => ({ ...old, startsOn: event.target.value, endsOn: old.endsOn || event.target.value }))}
              className="h-9 w-40"
            />
          </div>
          <div>
            <label htmlFor="holiday-to" className="text-xs text-muted-foreground">
              Last day
            </label>
            <Input id="holiday-to" type="date" value={holiday.endsOn} onChange={(event) => setHoliday((old) => ({ ...old, endsOn: event.target.value }))} className="h-9 w-40" />
          </div>
          <div className="min-w-48 flex-1">
            <label htmlFor="holiday-reason" className="text-xs text-muted-foreground">
              Why
            </label>
            <Input id="holiday-reason" value={holiday.reason} onChange={(event) => setHoliday((old) => ({ ...old, reason: event.target.value }))} className="h-9" />
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void addHoliday()}
            disabled={busy !== null || holiday.startsOn === "" || holiday.endsOn === "" || holiday.reason.trim() === ""}
          >
            {busy === "holiday" ? "Adding…" : "Add a holiday"}
          </Button>
        </div>
      </div>

      {problem === null ? null : (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {problem}
        </p>
      )}
    </section>
  );
}
