"use client";

import type { Settings } from "@sc/shared";
import { useRead } from "@/lib/catalogue";
import { BrandPanel } from "./BrandPanel";
import { HoursPanel } from "./HoursPanel";
import { TemplatesPanel } from "./TemplatesPanel";
import { TradingPanel } from "./TradingPanel";

/**
 * Everything the shop can change about itself. Reading is one call; each panel
 * saves its own part, so a half-filled form never overwrites the rest.
 */
export function SettingsScreen() {
  const { value, error, loading, reload, set } = useRead<Settings>("/admin/settings", "The settings could not be read.");

  return (
    <section>
      <header>
        <h1 className="text-3xl font-semibold">Brand and settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">Opening hours, delivery, payment methods and the brand.</p>
      </header>

      {error === null ? null : (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}

      {value === null ? (
        <p className="mt-6 text-sm text-muted-foreground">{loading ? "Reading the settings…" : "Nothing to show."}</p>
      ) : (
        <div className="mt-6 space-y-10">
          <HoursPanel settings={value} saved={set} reload={reload} />
          <BrandPanel settings={value} saved={set} />
          <TradingPanel settings={value} saved={set} />
          <TemplatesPanel settings={value} reload={reload} />
        </div>
      )}
    </section>
  );
}
