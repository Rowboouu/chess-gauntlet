"use client";

import { useRef, useState } from "react";
import { BOT_LEVELS, getBotLevel } from "@/lib/bots";
import { LOCAL_GAME_LIMIT, MAX_LOCAL_PGN_BYTES, type LocalGame } from "@/lib/local-game";
import type { PieceColor } from "@/lib/types";

type Props = {
  games: LocalGame[];
  storageError?: string | null;
  onStart: (botLevel: number, color: PieceColor | "random") => void;
  onOpen: (game: LocalGame) => void;
  onDelete: (gameId: string) => void;
  onImport: (pgn: string) => string | null;
};

const CONTROL = "mt-1.5 w-full rounded-lg border border-panel-border bg-background px-3 py-2.5 text-foreground outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/40";
function resultLabel(game: LocalGame) {
  if (game.kind === "bot") return game.result ? game.result[0].toUpperCase() + game.result.slice(1) : "In progress";
  if (game.result === "1/2-1/2") return "Draw";
  if (game.result === "1-0") return "White won";
  if (game.result === "0-1") return "Black won";
  return "Unfinished";
}

function actionLabel(game: LocalGame) {
  if (game.kind === "import") return "Review Imported Game";
  return game.result === null ? "Resume Game" : "View Completed Match";
}

export function LocalGameLibrary({ games, storageError, onStart, onOpen, onDelete, onImport }: Props) {
  const [botLevel, setBotLevel] = useState(1);
  const [color, setColor] = useState<PieceColor | "random">("w");
  const [pgn, setPgn] = useState("");
  const [importError, setImportError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isFull = games.length >= LOCAL_GAME_LIMIT;

  function importPgn(value: string) {
    setImportError("");
    if (!value.trim()) {
      setImportError("Paste a PGN or choose a .pgn file first.");
      return;
    }
    if (isFull) {
      setImportError("Your library is full. Remove a game before importing.");
      return;
    }
    const error = onImport(value);
    if (error) setImportError(error);
    else {
      setPgn("");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function readFile(file?: File) {
    setImportError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pgn")) {
      setImportError("Choose a .pgn file.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    if (file.size > MAX_LOCAL_PGN_BYTES) {
      setImportError("This file is over the 256 KB limit.");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    try {
      const value = await file.text();
      setPgn(value);
    } catch {
      setImportError("The file could not be read. Try pasting the PGN instead.");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-7">
        <div>
          <h1 className="text-3xl font-bold sm:text-4xl">Local Play</h1>
          <p className="mt-1 text-sm text-muted">Unrated · saved in this browser</p>
        </div>
        <div className="rounded-full border border-panel-border bg-panel px-3 py-1.5 font-mono text-sm text-muted" aria-label={`${games.length} of ${LOCAL_GAME_LIMIT} games saved`}>
          <span className="text-foreground">{games.length}</span> / {LOCAL_GAME_LIMIT} saved
        </div>
      </div>

      {storageError && <p role="status" className="mb-5 rounded-lg border border-amber-700/50 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">{storageError}</p>}
      {isFull ? (
        <p className="mb-4 text-sm text-amber-200" role="status">
          Library full. Remove a saved game to start or import another.
        </p>
      ) : (
        <nav aria-label="Local game actions" className="mb-4 flex gap-2 lg:hidden">
          <a href="#new-local-game" className="button button-primary flex-1">New Game</a>
          <a href="#import-local-game" className="button button-secondary flex-1">Import PGN</a>
        </nav>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(18rem,0.85fr)] lg:items-start">
        <section aria-labelledby="library-heading" className="rounded-2xl border border-panel-border bg-panel/90 p-4 sm:p-6">
          <h2 id="library-heading" className="mb-4 text-xl font-bold">Game library</h2>
          {games.length === 0 ? (
            <div className="rounded-xl border border-dashed border-panel-border bg-background/60 px-5 py-8 text-center sm:py-10">
              <div aria-hidden="true" className="mx-auto mb-3 grid size-12 place-items-center rounded-full border border-accent/30 bg-accent/10 font-display text-2xl text-accent-strong">♞</div>
              <h3 className="font-display text-lg font-semibold">Your board is clear</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted">Choose an opponent to begin, or import a PGN to review a match.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {games.map((game) => {
                const bot = game.kind === "bot" ? getBotLevel(game.botLevel) : null;
                const inProgress = game.kind === "bot" && game.result === null;
                const title = game.kind === "bot" ? `${game.playerColor === "w" ? "White" : "Black"} vs ${bot?.name ?? `Level ${game.botLevel}`}` : `${game.white} vs ${game.black}`;
                const date = new Date(game.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
                return (
                  <li key={game.id} className="rounded-xl border border-panel-border bg-background/70 p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words font-semibold">{title}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-xs ${inProgress ? "bg-accent/10 text-accent-strong" : "bg-panel text-muted"}`}>{resultLabel(game)}</span>
                        </div>
                        <p className="mt-1 text-sm text-muted">{game.kind === "bot" ? `Level ${game.botLevel} · ` : "Imported · "}{date}</p>
                      </div>
                      <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
                        <button type="button" onClick={() => onOpen(game)} className="button button-secondary text-accent-strong">
                          {actionLabel(game)}
                        </button>
                        {pendingDelete !== game.id && (
                          <button
                            type="button"
                            aria-label={`Remove ${title}`}
                            onClick={() => setPendingDelete(game.id)}
                            className="button text-xs text-muted hover:text-red-300"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    {pendingDelete === game.id && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-panel-border pt-3" role="group" aria-label={`Confirm removal of ${title}`}>
                        <span className="text-sm text-muted">Remove this saved game?</span>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setPendingDelete(null)} className="min-h-9 rounded-lg border border-panel-border px-3 text-sm hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">Keep</button>
                          <button type="button" onClick={() => { onDelete(game.id); setPendingDelete(null); }} className="min-h-9 rounded-lg border border-red-800/60 bg-red-950/30 px-3 text-sm font-semibold text-red-200 hover:bg-red-900/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/60">Remove</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          <section id="new-local-game" aria-labelledby="new-game-heading" className="surface border-accent/30 bg-gradient-to-br from-accent/8 to-panel p-4 sm:p-6">
            <h2 id="new-game-heading" className="mb-4 text-xl font-bold">New game</h2>
            <div className="space-y-4">
              <label className="block text-sm font-medium text-muted">Opponent
                <select className={CONTROL} value={botLevel} onChange={(event) => setBotLevel(Number(event.target.value))}>
                  {BOT_LEVELS.map((bot) => <option key={bot.level} value={bot.level}>Level {bot.level} · {bot.name} · {bot.elo} Elo</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium text-muted">Play as
                <select className={CONTROL} value={color} onChange={(event) => setColor(event.target.value as PieceColor | "random")}>
                  <option value="w">White</option><option value="b">Black</option><option value="random">Random</option>
                </select>
              </label>
              <button type="button" disabled={isFull} onClick={() => onStart(botLevel, color)} className="button button-primary w-full">
                Start game
              </button>
            </div>
          </section>

          <section id="import-local-game" aria-labelledby="import-heading" className="surface p-4 sm:p-6">
            <h2 id="import-heading" className="font-display text-lg font-bold">Import PGN</h2>
            <p className="mt-1 text-sm text-muted">Paste a game or select one .pgn file (up to 256 KB).</p>
            <label className="mt-4 block text-sm font-medium text-muted" htmlFor="pgn-input">PGN notation</label>
            <textarea id="pgn-input" value={pgn} onChange={(event) => { setPgn(event.target.value); setImportError(""); }} rows={5} placeholder={'[Event "Casual Game"]\n\n1. e4 e5 ...'} className={`${CONTROL} resize-y font-mono text-xs leading-relaxed`} />
            <label className="mt-3 block text-sm font-medium text-muted" htmlFor="pgn-file">PGN file</label>
            <input ref={fileRef} id="pgn-file" type="file" accept=".pgn,text/plain" onChange={(event) => void readFile(event.target.files?.[0])} className="mt-1.5 block w-full text-sm text-muted file:mr-3 file:min-h-10 file:rounded-lg file:border file:border-panel-border file:bg-background file:px-3 file:text-sm file:font-medium file:text-foreground hover:file:border-accent/60" />
            {importError && <p role="alert" className="mt-3 rounded-lg bg-red-950/40 px-3 py-2 text-sm text-red-200">{importError}</p>}
            <button type="button" disabled={isFull} onClick={() => importPgn(pgn)} className="button button-secondary mt-4 w-full">Import game</button>
          </section>
        </div>
      </div>
    </main>
  );
}
