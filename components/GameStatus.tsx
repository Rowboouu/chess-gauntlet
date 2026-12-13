"use client";

import Link, { type LinkProps } from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { GameResult } from "@/lib/elo";
import type { PieceColor } from "@/lib/types";
import type { ChessGameState } from "@/hooks/useChessGame";

export type GameFinishState = "idle" | "saving" | "done" | "error";

interface GameStatusProps {
  playerColor: PieceColor;
  state: ChessGameState;
  finishState?: GameFinishState;
  eloDelta?: number | null;
  newElo?: number | null;
  onNavigateToLocal?: LinkProps["onNavigate"];
  onReview?: () => void;
  storageError?: string | null;
  quitControls?: ReactNode;
}

const RESULTS: Record<GameResult, { title: string; tone: string }> = {
  win: { title: "Victory", tone: "text-emerald-300" },
  loss: { title: "Defeat", tone: "text-red-300" },
  draw: { title: "Draw", tone: "text-accent" },
};

export function GameStatus({
  playerColor,
  state,
  finishState = "idle",
  eloDelta = null,
  newElo = null,
  onNavigateToLocal,
  onReview,
  storageError,
  quitControls,
}: GameStatusProps) {
  const local = Boolean(onNavigateToLocal);
  const moveList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = moveList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [state.history.length]);

  const status = state.isGameOver
    ? "Game over"
    : state.isThinking
      ? "Stockfish thinking…"
      : state.turn === playerColor
        ? "Your move"
        : "Stockfish to move";
  const rows = Array.from({ length: Math.ceil(state.history.length / 2) }, (_, index) => ({
    number: index + 1,
    white: state.history[index * 2],
    black: state.history[index * 2 + 1],
  }));
  const result = state.result ? RESULTS[state.result] : null;

  return (
    <aside className="live-match-sidebar flex min-w-0 flex-col gap-3" aria-label="Match details">
      {state.isGameOver && result && (
        <section className="surface p-4" aria-label="Game result">
          <h1 className={`text-2xl font-bold ${result.tone}`}>{result.title}</h1>
          <p className="mt-1 text-sm text-muted">{state.endReason}{local ? " · Unrated" : ""}</p>
          {!local && finishState === "saving" && <p role="status" className="mt-2 text-sm text-muted">Updating Elo…</p>}
          {!local && finishState === "done" && newElo !== null && (
            <p className="mt-2 text-sm">
              New Elo <span className="font-mono text-accent-strong">{newElo}</span>
              {eloDelta !== null && (
                <span className={`ml-2 font-mono text-xs ${eloDelta >= 0 ? "text-emerald-300" : "text-red-300"}`}>
                  {eloDelta >= 0 ? "+" : ""}{eloDelta}
                </span>
              )}
            </p>
          )}
          {!local && finishState === "error" && <p role="status" className="mt-2 text-sm text-red-300">Couldn’t save the result.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {onReview && <button type="button" onClick={onReview} className="button button-primary flex-1">Review Game</button>}
            <Link
              href={local ? "/local" : "/new"}
              onNavigate={onNavigateToLocal}
              className={`button flex-1 ${onReview ? "button-secondary" : "button-primary"}`}
            >
              {local ? "Game Library" : "New Game"}
            </Link>
            {!local && <Link href="/leaderboard" className="button button-secondary flex-1">Rankings</Link>}
          </div>
        </section>
      )}

      <section className="live-match-history surface flex min-h-0 flex-col overflow-hidden" aria-label="Moves">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-panel-border px-4 py-2.5">
          <h2 className="font-semibold">Moves</h2>
          <p role="status" className="text-xs font-medium text-muted">
            {status}{state.inCheck && !state.isGameOver && <span className="ml-2 text-red-300">Check</span>}
          </p>
        </div>
        <div ref={moveList} className="live-match-move-list min-h-0 overflow-y-auto">
          {rows.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">No moves yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sr-only"><tr><th>Move</th><th>White</th><th>Black</th></tr></thead>
              <tbody className="font-mono">
                {rows.map(({ number, white, black }) => (
                  <tr key={number} className="odd:bg-background/40">
                    <th scope="row" className="w-12 px-4 py-2 text-right text-xs font-normal text-muted">{number}.</th>
                    <td className="w-1/2 px-3 py-2">{white}</td>
                    <td className="w-1/2 px-3 py-2">{black}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
      {quitControls}
      {storageError && <p role="status" className="text-sm text-amber-200">{storageError}</p>}
    </aside>
  );
}
