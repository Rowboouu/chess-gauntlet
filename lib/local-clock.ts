import type { PieceColor } from "@/lib/types";

/** Persisted clock state for a local match. Remaining time is in milliseconds. */
export interface LocalMatchTiming {
  timeControlId: string;
  remaining: Record<PieceColor, number>;
  flagged?: PieceColor;
}

export const MAX_LOCAL_MINUTES = 180;
export const MAX_LOCAL_INCREMENT = 60;

type LocalSpeed = "untimed" | "bullet" | "blitz" | "rapid" | "classical";

export function getLocalTimeControl(id: string) {
  const match = /^(0|[1-9]\d{0,2})\+(0|[1-9]\d?)$/.exec(id);
  if (!match) return undefined;

  const minutes = Number(match[1]);
  const incrementSeconds = Number(match[2]);
  if (minutes > MAX_LOCAL_MINUTES || incrementSeconds > MAX_LOCAL_INCREMENT) return undefined;
  if (minutes === 0 && incrementSeconds !== 0) return undefined;

  // Use the Lichess estimate of 40 moves to account for increment.
  const estimatedSeconds = minutes * 60 + incrementSeconds * 40;
  const category: LocalSpeed = minutes === 0 ? "untimed"
    : estimatedSeconds < 180 ? "bullet"
      : estimatedSeconds < 480 ? "blitz"
        : estimatedSeconds < 1500 ? "rapid" : "classical";
  return {
    id,
    label: category === "untimed" ? "Unlimited" : minutes + " + " + incrementSeconds,
    category,
    initialMs: minutes * 60_000,
    incrementMs: incrementSeconds * 1000,
  };
}
