import { formatClock } from "@/lib/timeControls";

interface ClockProps {
  label: string;
  ariaLabel?: string;
  ms: number;
  active: boolean;
  /** Show ∞ instead of the time when untimed (initialMs === 0). */
  untimed?: boolean;
}

/** A single player's clock — highlighted when their clock is running. */
export function Clock({ label, ariaLabel = label, ms, active, untimed }: ClockProps) {
  const low = !untimed && ms < 30_000;
  return (
    <div
      role="timer"
      aria-label={`${ariaLabel ? `${ariaLabel}: ` : ""}${untimed ? "unlimited" : formatClock(ms)}${active ? ", active" : ""}`}
      className={`flex min-h-11 items-center justify-between rounded-lg border px-2 py-1.5 transition-colors sm:px-3 sm:py-2 ${
        active
          ? "border-accent bg-accent/15 shadow-[inset_0_0_0_1px_rgba(233,185,97,0.12)]"
          : "border-panel-border bg-background/55"
      }`}
    >
      {label && <span className="text-sm text-muted">{label}</span>}
      <span
        className={`font-mono text-lg font-semibold tabular-nums sm:text-xl ${
          untimed ? "text-muted" : low ? "text-red-300" : active ? "text-accent-strong" : "text-foreground"
        }`}
      >
        {untimed ? "∞" : formatClock(ms)}
      </span>
    </div>
  );
}
