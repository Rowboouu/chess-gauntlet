"use client";

import { useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { LocalGameReview } from "@/components/LocalGameReview";
import {
  addLocalGame,
  importLocalGame,
  LOCAL_GAME_LIMIT,
  MAX_LOCAL_PGN_BYTES,
  readLocalGames,
  type LocalImportedGame,
} from "@/lib/local-game";

const INPUT = "mt-1 block min-h-10 w-full rounded-lg border border-panel-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-accent";

function newGameId() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}

export default function ReviewPage() {
  const [pgn, setPgn] = useState("");
  const [game, setGame] = useState<LocalImportedGame | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const readGeneration = useRef(0);

  function reviewPgn(value: string) {
    setError(null);
    setStatus(null);
    try {
      const imported = importLocalGame(value, newGameId());
      setGame(imported);
      setPgn(value);
      setSaved(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This PGN could not be imported.");
    }
  }

  async function chooseFile(file?: File) {
    const generation = ++readGeneration.current;
    setError(null);
    setStatus(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pgn")) {
      setError("Choose a .pgn file.");
      return;
    }
    if (file.size > MAX_LOCAL_PGN_BYTES) {
      setError("PGN is too large to import (maximum 256 KiB).");
      return;
    }
    try {
      const contents = await file.text();
      if (generation !== readGeneration.current) return;
      reviewPgn(contents);
    } catch {
      if (generation === readGeneration.current) setError("This file could not be read. Try another .pgn file.");
    }
  }

  function saveToLibrary() {
    if (!game) return;
    try {
      const games = addLocalGame(window.localStorage, game);
      if (!games) {
        const current = readLocalGames(window.localStorage);
        setError(current.length >= LOCAL_GAME_LIMIT
          ? "The library is full. Remove a game to make room."
          : "This game is already in your library.");
        return;
      }
      setSaved(true);
      setError(null);
      setStatus("Saved to your local library.");
    } catch {
      setError("Browser storage is unavailable. This review is still open, but could not be saved.");
    }
  }

  function returnToImport() {
    readGeneration.current++;
    setGame(null);
    setStatus(null);
    setError(null);
  }

  return (
    <>
      <AppHeader homeHref="/" publicOnly />
      {game ? (
        <LocalGameReview
          key={game.id}
          game={game}
          onBack={returnToImport}
          backLabel="Import another game"
          actions={
            <>
              <button type="button" onClick={saveToLibrary} disabled={saved} className="button button-secondary">
                {saved ? "Saved to Library" : "Save to Library"}
              </button>
              {status && <p role="status" className="sr-only">{status}</p>}
              {error && <p role="alert" className="w-full text-sm text-red-300">{error}</p>}
            </>
          }
        />
      ) : (
        <main className="shell flex-1 py-10">
          <div className="mx-auto max-w-4xl">
            <h1 className="text-3xl font-bold tracking-tight">Review a PGN</h1>
            <p className="mt-2 text-sm text-muted">Paste a game or upload a PGN file to analyze it with Stockfish.</p>

            <form className="surface mt-6 space-y-5 p-5 sm:p-6" onSubmit={(event) => { event.preventDefault(); readGeneration.current++; reviewPgn(pgn); }}>
              <div>
                <label htmlFor="pgn-text" className="block text-sm font-semibold">Paste PGN</label>
                <textarea
                  id="pgn-text"
                  value={pgn}
                  onChange={(event) => { readGeneration.current++; setPgn(event.target.value); setError(null); }}
                  className={`${INPUT} min-h-64 resize-y font-mono leading-6`}
                  placeholder={'[Event "Casual Game"]\n\n1. e4 e5 2. Nf3 Nc6 *'}
                  aria-describedby="pgn-help"
                />
                <p id="pgn-help" className="mt-2 text-xs text-muted">One game per import, up to 256 KiB.</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className="button button-primary">Review game</button>
                <button type="button" className="button button-secondary" onClick={() => fileInput.current?.click()}>Choose .pgn file</button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pgn,application/x-chess-pgn,text/plain"
                  className="sr-only"
                  aria-label="Choose a PGN file"
                  tabIndex={-1}
                  onChange={(event) => {
                    const selected = event.currentTarget.files?.[0];
                    void chooseFile(selected);
                    event.currentTarget.value = "";
                  }}
                />
              </div>
              {error && <p role="alert" tabIndex={-1} className="text-sm text-red-300">{error}</p>}
            </form>
          </div>
        </main>
      )}
    </>
  );
}
