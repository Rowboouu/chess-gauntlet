"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BotGame } from "@/components/BotGame";
import type { BotLevel } from "@/lib/bots";
import type { GameResult } from "@/lib/elo";
import type { Game } from "@/lib/types";

type FinishState = "idle" | "saving" | "done" | "error";

export function GameClient({ game, bot }: { game: Game; bot: BotLevel }) {
  const router = useRouter();
  const [finishState, setFinishState] = useState<FinishState>(
    game.status === "completed" ? "done" : "idle",
  );
  const [newElo, setNewElo] = useState<number | null>(game.elo_after);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced autosave of fen/pgn to the in-progress game row.
  const persist = useCallback(
    (fen: string, pgn: string) => {
      if (game.status === "completed") return;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(async () => {
        const supabase = createClient();
        await supabase
          .from("games")
          .update({ fen, pgn, updated_at: new Date().toISOString() })
          .eq("id", game.id)
          .eq("status", "in_progress");
      }, 700);
    },
    [game.id, game.status],
  );

  const handleEnd = useCallback(
    async (_result: GameResult, _fen: string, pgn: string) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      setFinishState("saving");
      try {
        const res = await fetch("/api/finish-game", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ gameId: game.id, pgn }),
        });
        if (!res.ok) throw new Error(await res.text());
        const data = await res.json();
        setNewElo(data.profile?.elo ?? null);
        setFinishState("done");
      } catch {
        setFinishState("error");
      }
    },
    [game.id],
  );

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, []);

  // Flush the latest position immediately so Continue opens the saved board.
  const saveAndQuit = useCallback(
    async (fen: string, pgn: string) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const supabase = createClient();
      await supabase
        .from("games")
        .update({ fen, pgn, updated_at: new Date().toISOString() })
        .eq("id", game.id)
        .eq("status", "in_progress");
      router.push("/online");
    },
    [game.id, router],
  );

  // Discard the game entirely (RLS allows deleting only own in-progress games).
  const discardAndQuit = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const supabase = createClient();
    await supabase
      .from("games")
      .delete()
      .eq("id", game.id)
      .eq("status", "in_progress");
    router.push("/online");
  }, [game.id, router]);

  const eloDelta =
    newElo !== null && game.elo_before !== null
      ? newElo - game.elo_before
      : null;

  return (
    <BotGame
      bot={bot}
      playerColor={game.player_color}
      initialFen={game.fen}
      initialPgn={game.pgn || undefined}
      onPersist={persist}
      onGameEnd={handleEnd}
      onSaveQuit={saveAndQuit}
      onDiscardQuit={discardAndQuit}
      finishState={finishState}
      newElo={newElo}
      eloDelta={eloDelta}
      onReview={finishState === "done" ? () => router.push(`/game/${game.id}?review=1`) : undefined}
    />
  );
}
