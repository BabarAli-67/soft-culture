/**
 * How long the bar is taking right now. The blueprint drew this over the hero,
 * but the hero is frozen (MASTER_SPEC §3, decision C-02), so it lives here.
 * SC-4.4 makes the number follow the kitchen's real load.
 */
export function BusyChip({ minutes, className = "" }: { minutes: number; className?: string }) {
  if (minutes <= 0) return null;
  return (
    <p
      className={`pointer-events-auto hidden items-center gap-1.5 rounded-full border border-current/25 px-3 py-1 text-xs font-semibold lg:inline-flex ${className}`}
    >
      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-honey" />~{minutes} min prep right now
    </p>
  );
}
