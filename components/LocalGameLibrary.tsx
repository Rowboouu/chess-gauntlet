"use client";

import { useEffect, useRef, useState } from "react";
import { SavedPositionPreview } from "@/components/SavedPositionPreview";
import { LocalNewGameCard } from "@/components/LocalNewGameCard";
import { getBotLevel } from "@/lib/bots";
import { LOCAL_GAME_LIMIT, type LocalGame } from "@/lib/local-game";
import { getLocalTimeControl } from "@/lib/local-clock";

type RowAction = { id: string; stage: "menu" | "confirm" };
type ColorFilter = "all" | "w" | "b";
type DateFilter = "all" | "today" | "yesterday" | "week";
type ResultFilter = "all" | "win" | "loss";

type Props = {
  games: LocalGame[];
  storageError?: string | null;
  onStart: (botLevel: number, color: "w" | "b" | "random", timeControlId: string) => void;
  onOpen: (game: LocalGame) => void;
  onDelete: (gameId: string) => void;
};

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const FILTER_SELECT = "min-w-0 w-full max-w-32 rounded-lg border border-panel-border bg-background px-2 py-1.5 text-xs text-foreground sm:text-sm";

function resultLabel(game: LocalGame) {
  switch (game.result) {
    case "win": return "Win";
    case "loss": return "Loss";
    case "draw":
    case "1/2-1/2": return "Draw";
    case "1-0": return "White won";
    case "0-1": return "Black won";
    case "*": return "Unfinished";
    default: return "In progress";
  }
}

function actionLabel(game: LocalGame) {
  if (game.kind === "import") return "Review imported game";
  return game.result === null ? "Resume game" : "Review completed match";
}

function localDayStart(timestamp: number) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function localDayOffset(timestamp: number, daysBefore: number) {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBefore).getTime();
}

function filterGames(games: LocalGame[], color: ColorFilter, date: DateFilter, result: ResultFilter) {
  const now = Date.now();
  const today = localDayStart(now);
  const yesterday = localDayOffset(now, 1);
  const weekStart = localDayOffset(now, 6);
  return games.filter((game) => {
    if (color !== "all" && (game.kind !== "bot" || game.playerColor !== color)) return false;
    if (date !== "all") {
      const gameDay = localDayStart(game.updatedAt);
      if (date === "today" && gameDay !== today) return false;
      if (date === "yesterday" && gameDay !== yesterday) return false;
      if (date === "week" && (gameDay < weekStart || gameDay > today)) return false;
    }
    if (result !== "all" && (game.kind !== "bot" || game.result !== result)) return false;
    return true;
  });
}

export function LocalGameLibrary({ games, storageError, onStart, onOpen, onDelete }: Props) {
  const [rowAction, setRowAction] = useState<RowAction | null>(null);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const [colorFilter, setColorFilter] = useState<ColorFilter>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("today");
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const isFull = games.length >= LOCAL_GAME_LIMIT;
  const recentGames = [...games].sort((left, right) => right.updatedAt - left.updatedAt);
  const latestUnfinished = recentGames.find((game) => game.kind === "bot" && game.result === null);
  const orderedGames = latestUnfinished
    ? [latestUnfinished, ...recentGames.filter((game) => game.id !== latestUnfinished.id)]
    : recentGames;
  const visibleGames = filterGames(orderedGames, colorFilter, dateFilter, resultFilter);

  function removeGame(id: string) {
    setRowAction(null);
    onDelete(id);
    libraryHeading.current?.focus();
  }

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 sm:mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Local Play</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted">Unrated games saved in this browser</p>
        </div>
      </header>

      {storageError && (
        <p role="status" className="mb-4 rounded-lg border border-amber-700/50 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          {storageError}
        </p>
      )}

      <LocalNewGameCard onStart={onStart} isFull={isFull} />

      <section aria-labelledby="library-heading" className="surface mt-4 min-w-0">
        <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="library-heading" ref={libraryHeading} tabIndex={-1} className="text-lg font-bold">
              Game Library
            </h2>
            <span className="rounded-full border border-panel-border bg-background px-2.5 py-1 font-mono text-xs text-muted">
              {games.length}/{LOCAL_GAME_LIMIT} saved
            </span>
          </div>
          <div className="grid w-full max-w-[23.5rem] grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:w-[23.5rem]" role="group" aria-label="Filter saved games">
            <select aria-label="Color" className={FILTER_SELECT} value={colorFilter} onChange={(event) => setColorFilter(event.target.value as ColorFilter)}>
              <option value="all">White | Black</option>
              <option value="w">White</option>
              <option value="b">Black</option>
            </select>
            <select aria-label="Date" className={FILTER_SELECT} value={dateFilter} onChange={(event) => setDateFilter(event.target.value as DateFilter)}>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="week">Past week</option>
              <option value="all">All Time</option>
            </select>
            <select aria-label="Result" className={FILTER_SELECT} value={resultFilter} onChange={(event) => setResultFilter(event.target.value as ResultFilter)}>
              <option value="all">All Results</option>
              <option value="win">Win</option>
              <option value="loss">Loss</option>
            </select>
          </div>
        </header>
        {visibleGames.length === 0 ? (
          <p className="border-t border-panel-border px-4 py-5 text-sm text-muted sm:px-5">
            {games.length === 0 ? "Your games will appear here." : "No saved games match these filters."}
          </p>
        ) : (
          <ul className="divide-y divide-panel-border border-t border-panel-border">
              {visibleGames.map((game) => (
                <LibraryRow
                  key={game.id}
                  game={game}
                  featured={game.id === latestUnfinished?.id}
                  stage={rowAction?.id === game.id ? rowAction.stage : undefined}
                  setStage={(stage) => setRowAction(stage ? { id: game.id, stage } : null)}
                  onOpen={() => onOpen(game)}
                  onRemove={() => removeGame(game.id)}
                />
              ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function LibraryRow({ game, featured, stage, setStage, onOpen, onRemove }: {
  game: LocalGame;
  featured: boolean;
  stage?: RowAction["stage"];
  setStage: (stage?: RowAction["stage"]) => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const bot = game.kind === "bot" ? getBotLevel(game.botLevel) : null;
  const title = game.kind === "bot"
    ? (game.playerColor === "w" ? "White" : "Black") + " vs " + (bot?.name ?? "Stockfish")
    : game.white + " vs " + game.black;
  const kind = game.kind === "bot" ? "Level " + game.botLevel : "Imported";
  const timeControlLabel = game.kind === "bot" && game.timing
    ? getLocalTimeControl(game.timing.timeControlId)?.label
    : undefined;
  const date = DATE_FORMAT.format(game.updatedAt);
  const status = resultLabel(game);
  const resultTone = game.result === "win" ? "text-emerald-400"
    : game.result === "loss" ? "text-red-400"
      : game.result === null ? "text-accent-strong" : "text-muted";
  const latest = featured ? "border-l-accent bg-accent/6" : "border-l-transparent";
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const removeOption = useRef<HTMLButtonElement>(null);
  const keepOption = useRef<HTMLButtonElement>(null);
  const menuId = "game-options-" + game.id;

  useEffect(() => {
    if (stage === "menu") removeOption.current?.focus();
    if (stage === "confirm") keepOption.current?.focus();
  }, [stage]);

  return (
    <li className={"border-l-2 px-3 py-2.5 transition-colors hover:bg-panel/70 focus-within:bg-panel/70 sm:px-4 " + latest}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
        <div
          role="button"
          tabIndex={0}
          onClick={onOpen}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onOpen();
            }
          }}
          aria-label={`${actionLabel(game)}: ${title}, ${status}`}
          className="group -m-1 grid min-h-[4.5rem] min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg p-1 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong"
        >
          <SavedPositionPreview pgn={game.pgn} perspective={game.kind === "bot" ? game.playerColor : "w"} />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span className="min-w-0 break-words text-sm font-semibold group-hover:text-accent-strong">{title}</span>
              <span className={"text-xs font-medium " + resultTone}>
                {status}
              </span>
            </span>
            <span className="mt-1 block text-xs text-muted">
              {[kind, timeControlLabel, date].filter(Boolean).join(" \u00b7 ")}
            </span>
          </span>
        </div>
        <div
          ref={menu}
          className="relative self-center"
          onBlur={(event) => {
            if (stage === "menu" && !menu.current?.contains(event.relatedTarget)) setStage();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && stage === "menu") {
              event.preventDefault();
              trigger.current?.focus();
              setStage();
            }
          }}
        >
          <button
            ref={trigger}
            type="button"
            className="grid size-11 place-items-center rounded-lg text-xl text-muted hover:bg-background hover:text-foreground"
            aria-label={"Options for " + title}
            aria-expanded={Boolean(stage)}
            aria-controls={stage ? menuId : undefined}
            onClick={() => setStage(stage ? undefined : "menu")}
          >
            <span aria-hidden="true">&hellip;</span>
          </button>
          {stage === "menu" && (
            <div id={menuId} className="surface absolute right-0 top-full z-10 mt-1 w-max p-1 shadow-xl">
              <button
                ref={removeOption}
                type="button"
                className="button text-red-300 hover:bg-red-950/40"
                onClick={() => setStage("confirm")}
              >
                Remove game
              </button>
            </div>
          )}
        </div>
      </div>
      {stage === "confirm" && (
        <div
          id={menuId}
          role="group"
          aria-label={"Remove " + title}
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-panel-border pt-2"
        >
          <p className="text-sm text-muted">Remove this saved game?</p>
          <div className="flex gap-2">
            <button
              ref={keepOption}
              type="button"
              className="button button-secondary"
              onClick={() => {
                trigger.current?.focus();
                setStage();
              }}
            >
              Keep
            </button>
            <button
              type="button"
              className="button border-red-900/50 bg-red-950/30 text-red-300 hover:bg-red-950/60"
              onClick={onRemove}
            >
              Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
