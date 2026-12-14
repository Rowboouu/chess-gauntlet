'use client';

import { useEffect, useRef } from "react";
import { formatClock } from "@/lib/timeControls";
import { playSound } from "@/lib/sounds";

interface ClockProps {
  label: string;
  ariaLabel?: string;
  ms: number;
  active: boolean;
  /** Show ∞ instead of the time when untimed (initialMs === 0). */
  untimed?: boolean;
  /** Play a short tone as the clock counts down its final ten seconds. */
  countdownSound?: boolean;
}

function formatDisplayClock(ms: number) {
  if (ms > 10_000) return formatClock(ms);
  // Round upward so a positive clock never displays 0.0 before flagging.
  const tenths = Math.ceil(Math.max(0, ms) / 100);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** A single player's clock — highlighted when their clock is running. */
export function Clock({ label, ariaLabel = label, ms, active, untimed, countdownSound = false }: ClockProps) {
  const lastSoundBucket = useRef<number | null>(null);
  const previousMs = useRef(ms);

  useEffect(() => {
    if (ms > previousMs.current) lastSoundBucket.current = null;
    previousMs.current = ms;

    if (!countdownSound || !active || untimed || ms <= 0 || ms > 10_000) return;

    const bucket = Math.ceil(ms / 1_000);
    if (lastSoundBucket.current !== bucket) {
      lastSoundBucket.current = bucket;
      playSound("countdown");
    }
  }, [active, countdownSound, ms, untimed]);

  const low = !untimed && ms < 30_000;
  const display = untimed ? "∞" : formatDisplayClock(ms);
  return (
    <div
      role="timer"
      aria-label={`${ariaLabel ? `${ariaLabel}: ` : ""}${untimed ? "unlimited" : display}${active ? ", active" : ""}`}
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
        {display}
      </span>
    </div>
  );
}
