"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { FILTER_TAGS, type MenuFilters, toQuery } from "./filters";

/** How long to wait after the last keystroke before asking the server. */
const PAUSE = 400;

interface Choice {
  label: string;
  of: keyof MenuFilters;
  value: string;
}

const CHOICES: Choice[] = [
  { label: "Hot", of: "temp", value: "HOT" },
  { label: "Iced", of: "temp", value: "ICED" },
  { label: "Caffeine", of: "caffeine", value: "yes" },
  { label: "De-caf", of: "caffeine", value: "no" },
  ...FILTER_TAGS.map((tag) => ({ label: tag === "Bestseller" ? "Bestsellers" : tag, of: "tag" as const, value: tag })),
];

/**
 * Search and filters. Every change goes into the address bar and the server
 * answers with the new list, so a link, a reload and the Back button all land
 * on exactly what the reader was looking at.
 */
export function MenuControls({ filters, found }: { filters: MenuFilters; found: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchId = useId();
  const [text, setText] = useState(filters.q);
  const [shown, setShown] = useState(filters.q);

  // Back and Forward change the filters under us; follow them. Adjusted while
  // rendering rather than in an effect, so the box never shows a stale word.
  if (shown !== filters.q) {
    setShown(filters.q);
    setText(filters.q);
  }

  const go = (next: MenuFilters) => router.push(`${pathname}${toQuery(next)}`, { scroll: false });

  useEffect(() => {
    if (text === filters.q) return;
    const timer = setTimeout(() => go({ ...filters, q: text }), PAUSE);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the typing drives this
  }, [text]);

  const toggle = ({ of, value }: Choice) => go({ ...filters, [of]: filters[of] === value ? "" : value });
  const clear = () => {
    setText("");
    router.push(pathname, { scroll: false });
  };
  const anyOn = Boolean(filters.q || filters.temp || filters.caffeine || filters.tag);

  return (
    <search className="mt-10">
      <form role="search" onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-4">
        <div className="relative max-w-md">
          <label htmlFor={searchId} className="eyebrow mb-2 block text-bark">
            Search the menu
          </label>
          <input
            id={searchId}
            type="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Matcha, cold brew, decaf…"
            autoComplete="off"
            className="h-12 w-full rounded-full bg-milk px-5 text-ink ring-1 ring-ink/15 placeholder:text-ink/40 focus:outline-2 focus:outline-offset-2 focus:outline-caramel"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {CHOICES.map((choice) => {
            const on = filters[choice.of] === choice.value;
            return (
              <button
                key={choice.label}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(choice)}
                className={`rounded-full px-4 py-2 text-sm font-bold transition-colors duration-300 ${
                  on ? "bg-caramel text-espresso" : "text-ink/70 ring-1 ring-ink/15 hover:text-ink hover:ring-ink/40"
                }`}
              >
                {choice.label}
              </button>
            );
          })}
          {anyOn && (
            <button type="button" onClick={clear} className="rounded-full px-4 py-2 text-sm font-semibold text-bark underline">
              Clear
            </button>
          )}
        </div>
      </form>
      <p role="status" aria-live="polite" className="mt-4 text-sm text-ink/60">
        {found === 1
          ? anyOn
            ? "1 drink matches your filters"
            : "1 drink on the menu"
          : `${found} drinks ${anyOn ? "match your filters" : "on the menu"}`}
      </p>
    </search>
  );
}
