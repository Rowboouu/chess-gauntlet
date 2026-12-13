"use client";

import { useState } from "react";

interface QuitControlsProps {
  onSaveQuit: () => void | Promise<void>;
  onDiscardQuit: () => void | Promise<void>;
}

/**
 * In-game quit options. Expands to two explicit choices so leaving is never
 * ambiguous: keep the game (resume later via "Continue") or discard it.
 */
export function QuitControls({ onSaveQuit, onDiscardQuit }: QuitControlsProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"save" | "discard" | null>(null);

  async function run(which: "save" | "discard") {
    setBusy(which);
    try {
      await (which === "save" ? onSaveQuit() : onDiscardQuit());
    } finally {
      setBusy(null);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="button button-secondary w-full"
      >
        Quit game
      </button>
    );
  }

  return (
    <div className="surface flex flex-col gap-2 p-3">
      <p className="px-1 text-xs text-muted">
        Leave this game? You can keep it to resume later, or discard it.
      </p>
      <button
        onClick={() => run("save")}
        disabled={busy !== null}
        className="button button-primary"
      >
        {busy === "save" ? "Saving…" : "Save & Quit"}
      </button>
      <button
        onClick={() => run("discard")}
        disabled={busy !== null}
        className="button border-red-900/50 bg-red-950/30 text-red-300 hover:border-red-700 hover:bg-red-900/30"
      >
        {busy === "discard" ? "Discarding…" : "Quit Without Saving"}
      </button>
      <button
        onClick={() => setOpen(false)}
        disabled={busy !== null}
        className="button text-muted hover:text-foreground"
      >
        Cancel
      </button>
    </div>
  );
}
