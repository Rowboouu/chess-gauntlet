"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { BotGame } from "@/components/BotGame";
import { LocalGameLibrary } from "@/components/LocalGameLibrary";
import { LocalGameReview } from "@/components/LocalGameReview";
import { getBotLevel } from "@/lib/bots";
import type { GameResult } from "@/lib/elo";
import {
  addLocalGame,
  discardLocalGame,
  importLocalGame,
  LOCAL_GAME_LIMIT,
  readLocalGames,
  updateLocalGame,
  type LocalBotGame,
  type LocalGame,
} from "@/lib/local-game";
import type { PieceColor } from "@/lib/types";

const LIBRARY_FULL = "The library is full. Remove a game to make room.";
const STORAGE_UNAVAILABLE = "Browser storage is unavailable. New progress will stay in this tab for now.";

export default function LocalPlayPage() {
  return (
    <Suspense fallback={<LoadingLibrary />}>
      <LocalPlay />
    </Suspense>
  );
}

function LoadingLibrary() {
  return (
    <>
      <AppHeader homeHref="/" publicOnly />
      <main className="shell flex-1 py-10">
        <h1 className="text-3xl font-bold">Local Play</h1>
        <p role="status" className="mt-2 text-sm text-muted">Loading your library…</p>
      </main>
    </>
  );
}

function gameId() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}

function returnToLibrary() {
  window.history.replaceState(null, "", "/local");
}

function openGame(game: LocalGame) {
  const view = game.kind === "bot" && game.result === null ? "play" : "review";
  const query = new URLSearchParams({ [view]: game.id });
  window.history.pushState(null, "", `/local?${query}`);
}

function LocalPlay() {
  const search = useSearchParams();
  const [games, setGames] = useState<LocalGame[] | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    try {
      setGames(readLocalGames(window.localStorage));
    } catch {
      setGames([]);
      setStorageError(STORAGE_UNAVAILABLE);
    }
  }, []);

  if (!games) return <LoadingLibrary />;

  function addGame(game: LocalGame) {
    if (!games || games.length >= LOCAL_GAME_LIMIT) return LIBRARY_FULL;
    try {
      const saved = addLocalGame(window.localStorage, game);
      if (!saved) {
        setGames(readLocalGames(window.localStorage));
        return LIBRARY_FULL;
      }
      setGames(saved);
      setStorageError(null);
    } catch {
      setGames([game, ...games]);
      setStorageError(STORAGE_UNAVAILABLE);
    }
    openGame(game);
    return null;
  }

  function startGame(botLevel: number, color: PieceColor | "random") {
    const game: LocalBotGame = {
      id: gameId(),
      kind: "bot",
      botLevel,
      playerColor: color === "random" ? (Math.random() < 0.5 ? "w" : "b") : color,
      pgn: "",
      updatedAt: Date.now(),
      result: null,
    };
    const error = addGame(game);
    if (error) setStorageError(error);
  }

  function importGame(pgn: string) {
    try {
      return addGame(importLocalGame(pgn, gameId()));
    } catch (error) {
      return error instanceof Error ? error.message : "This PGN could not be imported.";
    }
  }

  function removeGame(id: string) {
    try {
      const saved = discardLocalGame(window.localStorage, id);
      setGames(saved);
      setStorageError(null);
    } catch {
      setStorageError("This game could not be removed from browser storage.");
      setGames((current) => current?.filter((game) => game.id !== id) ?? []);
    }
  }

  const playId = search.get("play");
  const reviewId = search.get("review");
  const activeGame = playId === "1"
    ? games.find((game) => game.kind === "bot")
    : games.find((game) => game.id === (reviewId ?? playId));

  if (activeGame?.kind === "bot" && !reviewId) {
    return (
      <LocalBotMatch
        key={activeGame.id}
        game={activeGame}
        storageError={storageError}
        onSaved={setGames}
        onTemporaryChange={(pgn, result) => {
          setGames((current) => current?.map((game) => (
            game.id === activeGame.id && game.kind === "bot"
              ? { ...game, pgn, result: result ?? game.result, updatedAt: Date.now() }
              : game
          )) ?? []);
        }}
        onStorageError={setStorageError}
        onDiscard={() => removeGame(activeGame.id)}
      />
    );
  }

  if (activeGame) {
    return (
      <>
        <AppHeader homeHref="/" publicOnly onLocalNavigate={navigateToLibrary} />
        <LocalGameReview key={activeGame.id} game={activeGame} onBack={returnToLibrary} />
      </>
    );
  }

  return (
    <>
      <AppHeader homeHref="/" publicOnly onLocalNavigate={navigateToLibrary} />
      <LocalGameLibrary
        games={games}
        storageError={storageError ?? (playId || reviewId ? "This game is no longer in your library." : null)}
        onStart={startGame}
        onOpen={openGame}
        onDelete={removeGame}
        onImport={importGame}
      />
    </>
  );
}

function navigateToLibrary(event: { preventDefault: () => void }) {
  event.preventDefault();
  returnToLibrary();
}

function LocalBotMatch({
  game,
  storageError,
  onSaved,
  onTemporaryChange,
  onStorageError,
  onDiscard,
}: {
  game: LocalBotGame;
  storageError: string | null;
  onSaved: (games: LocalGame[]) => void;
  onTemporaryChange: (pgn: string, result?: GameResult) => void;
  onStorageError: (message: string | null) => void;
  onDiscard: () => void;
}) {
  const lastSavedPgn = useRef(game.pgn);
  const bot = getBotLevel(game.botLevel);
  if (!bot) return null;

  function persist(_fen: string, pgn: string) {
    try {
      const saved = updateLocalGame(window.localStorage, game.id, pgn, lastSavedPgn.current);
      if (saved) {
        lastSavedPgn.current = pgn;
        onSaved(saved);
        onStorageError(null);
        return true;
      }
      onStorageError("This copy could not be saved. The library may have changed in another tab.");
    } catch {
      onStorageError(STORAGE_UNAVAILABLE);
    }
    onTemporaryChange(pgn);
    return false;
  }

  return (
    <BotGame
      bot={bot}
      playerColor={game.playerColor}
      initialPgn={game.pgn}
      onPersist={persist}
      onGameEnd={(result, _fen, pgn) => onTemporaryChange(pgn, result)}
      onSaveQuit={(fen, pgn) => {
        if (persist(fen, pgn)) returnToLibrary();
      }}
      onDiscardQuit={() => {
        onDiscard();
        returnToLibrary();
      }}
      onReturnToLocal={returnToLibrary}
      onReview={() => {
        const query = new URLSearchParams({ review: game.id });
        window.history.replaceState(null, "", `/local?${query}`);
      }}
      storageError={storageError}
    />
  );
}
