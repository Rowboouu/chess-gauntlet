"use client";

import { useCallback } from "react";
import type { LinkProps } from "next/link";
import { useChessGame } from "@/hooks/useChessGame";
import { AppHeader } from "@/components/AppHeader";
import { GameStatus, type GameFinishState } from "@/components/GameStatus";
import { Board } from "@/components/Board";
import { Clock } from "@/components/Clock";
import { SoundToggle } from "@/components/SoundToggle";
import { QuitControls } from "@/components/QuitControls";
import type { BotLevel } from "@/lib/bots";
import type { GameResult } from "@/lib/elo";
import type { LocalMatchTiming } from "@/lib/local-clock";
import type { PieceColor } from "@/lib/types";

export interface BotGameProps {
  bot: BotLevel;
  playerColor: PieceColor;
  initialFen?: string;
  initialPgn?: string;
  initialTiming?: LocalMatchTiming;
  onPersist?: (fen: string, pgn: string, timing?: LocalMatchTiming) => void;
  onCheckpoint?: (fen: string, pgn: string, timing: LocalMatchTiming) => void;
  onGameEnd?: (result: GameResult, fen: string, pgn: string) => void;
  onSaveQuit?: (fen: string, pgn: string, timing?: LocalMatchTiming) => void | Promise<void>;
  onDiscardQuit?: () => void | Promise<void>;
  onReturnToLocal?: () => void;
  onReview?: () => void;
  finishState?: GameFinishState;
  newElo?: number | null;
  eloDelta?: number | null;
  storageError?: string | null;
}

export function BotGame({
  bot,
  playerColor,
  initialFen,
  initialPgn,
  initialTiming,
  onPersist,
  onCheckpoint,
  onGameEnd,
  onSaveQuit,
  onDiscardQuit,
  onReturnToLocal,
  onReview,
  finishState = "idle",
  newElo = null,
  eloDelta = null,
  storageError = null,
}: BotGameProps) {
  const { state, move, preMove, queuePreMove, clearPreMove, timing, getTiming } = useChessGame({
    initialFen,
    initialPgn,
    initialTiming,
    playerColor,
    bot,
    onPersist,
    onCheckpoint,
    onGameEnd,
  });

  const saveAndQuit = useCallback(() => {
    return onSaveQuit?.(state.fen, state.pgn, getTiming());
  }, [onSaveQuit, state.fen, state.pgn, getTiming]);

  const discardAndQuit = useCallback(() => {
    return onDiscardQuit?.();
  }, [onDiscardQuit]);

  const interactive =
    !state.isGameOver && !state.isThinking && state.turn === playerColor;
  const botColor = playerColor === "w" ? "b" : "w";
  // Pre-moves are queueable while the bot is thinking (or otherwise it's not
  // the player's turn) and the game is still live.
  const acceptPreMoves =
    !state.isGameOver && (state.isThinking || state.turn !== playerColor);
  const navigateToLocal: LinkProps["onNavigate"] = onReturnToLocal
    ? (event) => {
        event.preventDefault();
        onReturnToLocal();
      }
    : undefined;

  return (
    <>
      <AppHeader
        right={<SoundToggle />}
        homeHref={onReturnToLocal ? "/" : undefined}
        onLocalNavigate={navigateToLocal}
        publicOnly={Boolean(onReturnToLocal)}
      />
      <main className="match-layout live-match-layout flex-1">
        <div className="match-board grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
          <PlayerSeat
            name={bot.name}
            detail={`Stockfish · Level ${bot.level} · ${bot.elo} Elo`}
            color={botColor}
            active={!state.isGameOver && state.turn !== playerColor}
            remainingMs={timing?.remaining[botColor]}
            countdownSound={false}
          />
          <Board
            fen={state.fen}
            orientation={playerColor === "w" ? "white" : "black"}
            lastMove={state.lastMove}
            playerColor={playerColor}
            onMove={move}
            interactive={interactive}
            acceptPreMoves={acceptPreMoves}
            onPreMove={queuePreMove}
            preMove={preMove}
            onClearPreMove={clearPreMove}
          />
          <PlayerSeat
            name="You"
            detail={playerColor === "w" ? "White" : "Black"}
            color={playerColor}
            active={interactive}
            remainingMs={timing?.remaining[playerColor]}
            countdownSound
          />
        </div>
        <GameStatus
          playerColor={playerColor}
          state={state}
          finishState={finishState}
          eloDelta={eloDelta}
          newElo={newElo}
          onNavigateToLocal={navigateToLocal}
          onReview={onReview}
          storageError={storageError}
          quitControls={
            !state.isGameOver && onSaveQuit && onDiscardQuit ? (
              <QuitControls
                onSaveQuit={saveAndQuit}
                onDiscardQuit={discardAndQuit}
              />
            ) : null
          }
        />
      </main>
    </>
  );
}

function PlayerSeat({ name, detail, color, active, remainingMs, countdownSound = false }: {
  name: string;
  detail: string;
  color: PieceColor;
  active: boolean;
  remainingMs?: number;
  countdownSound?: boolean;
}) {
  return (
    <div className={`flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-1.5 ${active ? "border-accent/40 bg-accent/8" : "border-panel-border bg-panel/60"}`}>
      <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-md font-serif text-xl ${color === "w" ? "bg-[var(--board-light)] text-background" : "bg-panel-border text-foreground"}`}>
        {color === "w" ? "♔" : "♚"}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{name}</p>
        <p className="truncate text-xs text-muted">{detail}</p>
      </div>
      {remainingMs !== undefined && (
        <div className="ml-auto w-20 shrink-0 sm:w-24">
          <Clock label="" ariaLabel={color === "w" ? "White" : "Black"} ms={remainingMs} active={active} countdownSound={countdownSound} />
        </div>
      )}
    </div>
  );
}
