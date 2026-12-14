"use client";

import { useEffect, useRef, useState } from "react";
import { SavedPositionPreview } from "@/components/SavedPositionPreview";
import { Dropdown } from "@/components/Dropdown";
import { LocalNewGameCard } from "@/components/LocalNewGameCard";
import { getBotLevel } from "@/lib/bots";
import {
  getLocalGameSizeBytes,
  getLocalLibrarySizeBytes,
  LOCAL_LIBRARY_MAX_BYTES,
  type LocalGame,
} from "@/lib/local-game";
import { getLocalTimeControl } from "@/lib/local-clock";

type ColorFilter = "all" | "w" | "b";
type DateFilter = "all" | "today" | "yesterday" | "week";
type ResultFilter = "all" | "win" | "loss";

type Props = {
  games: LocalGame[];
  storageError?: string | null;
  onStart: (botLevel: number, color: "w" | "b" | "random", timeControlId: string) => void;
  onOpen: (game: LocalGame) => void;
  onDelete: (gameIds: readonly string[]) => boolean;
};

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const FILTER_SELECT = "min-w-0 w-full max-w-32";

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
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [selection, setSelection] = useState(() => new Set<string>());
  const [pendingRemoval, setPendingRemoval] = useState<string[]>([]);
  const [removalFailed, setRemovalFailed] = useState(false);
  const libraryHeading = useRef<HTMLHeadingElement>(null);
  const selectAllCheckbox = useRef<HTMLInputElement>(null);
  const removalDialog = useRef<HTMLDialogElement>(null);
  const removalFocus = useRef<HTMLElement | null>(null);
  const [colorFilter, setColorFilter] = useState<ColorFilter>("all");
  const [dateFilter, setDateFilter] = useState<DateFilter>("all");
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const librarySizeBytes = getLocalLibrarySizeBytes(games);
  const isFull = librarySizeBytes >= LOCAL_LIBRARY_MAX_BYTES;
  const librarySizeLabel = librarySizeBytes < 1024
    ? `${librarySizeBytes} B`
    : `${(librarySizeBytes / 1024).toFixed(1)} KiB`;
  const libraryMaxLabel = `${(LOCAL_LIBRARY_MAX_BYTES / (1024 * 1024)).toFixed(0)} MiB`;
  const recentGames = [...games].sort((left, right) => right.updatedAt - left.updatedAt);
  const latestUnfinished = recentGames.find((game) => game.kind === "bot" && game.result === null);
  const orderedGames = latestUnfinished
    ? [latestUnfinished, ...recentGames.filter((game) => game.id !== latestUnfinished.id)]
    : recentGames;
  const visibleGames = filterGames(orderedGames, colorFilter, dateFilter, resultFilter);
  const selectedIds = visibleGames.filter((game) => selection.has(game.id)).map((game) => game.id);
  const selecting = selectedIds.length > 0;
  const allVisibleSelected = visibleGames.length > 0 && selectedIds.length === visibleGames.length;
  const partiallySelected = selectedIds.length > 0 && !allVisibleSelected;

  useEffect(() => {
    if (selectAllCheckbox.current) selectAllCheckbox.current.indeterminate = partiallySelected;
  }, [partiallySelected]);

  useEffect(() => {
    const dialog = removalDialog.current;
    if (pendingRemoval.length && dialog && !dialog.open) dialog.showModal();
  }, [pendingRemoval]);

  function changeSelection(next: Set<string>) {
    setSelection(next);
  }

  function toggleGame(id: string) {
    const next = new Set(selection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    changeSelection(next);
  }

  function changeFilter<T>(setFilter: (next: T) => void, next: T) {
    setFilter(next);
    changeSelection(new Set());
  }

  function requestRemoval(ids: string[], returnFocus: HTMLElement | null) {
    removalFocus.current = returnFocus;
    setOpenMenuId(null);
    setRemovalFailed(false);
    setPendingRemoval(ids);
  }

  function confirmRemoval() {
    if (!onDelete(pendingRemoval)) {
      setRemovalFailed(true);
      return;
    }
    setSelection((current) => new Set([...current].filter((id) => !pendingRemoval.includes(id))));
    removalFocus.current = libraryHeading.current;
    removalDialog.current?.close();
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
        <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-l-2 border-l-transparent px-3 py-3.5 sm:px-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="library-heading" ref={libraryHeading} tabIndex={-1} className="text-lg font-bold">
              Game Library
            </h2>
            <span
              title="Estimated serialized save size; actual browser storage use may vary."
              aria-label={`Estimated storage used: ${librarySizeLabel} of ${libraryMaxLabel}`}
              className="rounded-full border border-panel-border bg-background px-2.5 py-1 font-mono text-xs text-muted"
            >
              {librarySizeLabel} / {libraryMaxLabel}
            </span>
          </div>
          <div className="grid w-full max-w-[23.5rem] grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:w-[23.5rem]" role="group" aria-label="Filter saved games">
            <Dropdown<ColorFilter>
              label="Color"
              options={[{ label: "White | Black", value: "all" }, { label: "White", value: "w" }, { label: "Black", value: "b" }]}
              value={colorFilter}
              onChange={(next) => changeFilter(setColorFilter, next)}
              compact
              className={FILTER_SELECT}
            />
            <Dropdown<DateFilter>
              label="Date"
              options={[{ label: "Today", value: "today" }, { label: "Yesterday", value: "yesterday" }, { label: "Past week", value: "week" }, { label: "All Time", value: "all" }]}
              value={dateFilter}
              onChange={(next) => changeFilter(setDateFilter, next)}
              compact
              className={FILTER_SELECT}
            />
            <Dropdown<ResultFilter>
              label="Result"
              options={[{ label: "All Results", value: "all" }, { label: "Win", value: "win" }, { label: "Loss", value: "loss" }]}
              value={resultFilter}
              onChange={(next) => changeFilter(setResultFilter, next)}
              compact
              className={FILTER_SELECT}
            />
          </div>
        </header>
        <div className="flex min-h-11 items-center gap-2.5 border-l-2 border-t border-l-transparent border-t-panel-border px-3 py-1 sm:px-4">
          <label className="inline-flex min-h-9 shrink-0 items-center">
            <input
              ref={selectAllCheckbox}
              type="checkbox"
              checked={allVisibleSelected}
              disabled={visibleGames.length === 0}
              aria-label="Select all shown games"
              className="size-4 accent-accent"
              onChange={() => changeSelection(new Set(allVisibleSelected ? [] : visibleGames.map((game) => game.id)))}
            />
          </label>
          {selecting && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
              <span role="status" className="text-xs text-muted">{selectedIds.length} selected</span>
              <button type="button" className="button min-h-9 border-red-900/50 bg-red-950/30 px-2.5 py-1 text-xs text-red-300 hover:bg-red-950/60" onClick={(event) => requestRemoval(selectedIds, event.currentTarget)}>
                Remove selected
              </button>
            </div>
          )}
        </div>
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
                  menuOpen={openMenuId === game.id}
                  setMenuOpen={(open) => setOpenMenuId(open ? game.id : null)}
                  onOpen={() => onOpen(game)}
                  onRemove={(returnFocus) => requestRemoval([game.id], returnFocus)}
                  selecting={selecting}
                  selected={selection.has(game.id)}
                  onToggleSelect={() => toggleGame(game.id)}
                />
              ))}
          </ul>
        )}
      </section>
      <dialog
        ref={removalDialog}
        aria-labelledby="remove-saved-games-title"
        aria-describedby="remove-saved-games-description"
        className="surface fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md p-5 text-foreground shadow-xl backdrop:bg-black/70 sm:p-6"
        onClose={() => {
          setPendingRemoval([]);
          const target = removalFocus.current;
          (target?.isConnected ? target : libraryHeading.current)?.focus();
          removalFocus.current = null;
        }}
      >
        <h2 id="remove-saved-games-title" className="text-lg font-bold">
          {pendingRemoval.length === 1 ? "Remove saved game?" : `Remove ${pendingRemoval.length} saved games?`}
        </h2>
        <p id="remove-saved-games-description" className="mt-2 text-sm text-muted">
          {pendingRemoval.length === 1 ? "This will permanently remove the game from this browser." : "This will permanently remove the selected games from this browser."}
        </p>
        {removalFailed && <p role="alert" className="mt-3 text-sm text-red-300">Browser storage couldn’t be updated. Try again.</p>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button autoFocus type="button" className="button button-secondary" onClick={() => removalDialog.current?.close()}>Cancel</button>
          <button type="button" className="button border-red-900/50 bg-red-950/30 text-red-300 hover:bg-red-950/60" onClick={confirmRemoval}>
            {pendingRemoval.length === 1 ? "Remove game" : "Remove games"}
          </button>
        </div>
      </dialog>
    </main>
  );
}

function LibraryRow({ game, featured, menuOpen, setMenuOpen, onOpen, onRemove, selecting, selected, onToggleSelect }: {
  game: LocalGame;
  featured: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onOpen: () => void;
  onRemove: (returnFocus: HTMLElement | null) => void;
  selecting: boolean;
  selected: boolean;
  onToggleSelect: () => void;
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
  const sizeBytes = getLocalGameSizeBytes(game);
  const sizeLabel = sizeBytes < 1024
    ? `${sizeBytes} B`
    : `${(sizeBytes / 1024).toFixed(1)} KiB`;
  const status = resultLabel(game);
  const resultTone = game.result === "win" ? "text-emerald-400"
    : game.result === "loss" ? "text-red-400"
      : game.result === null ? "text-accent-strong" : "text-muted";
  const rowBorder = featured ? "border-l-accent" : "border-l-transparent";
  const rowBackground = selected ? "bg-accent/10"
    : `${featured ? "bg-accent/6 " : ""}hover:bg-panel/70 focus-within:bg-panel/70`;
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const removeOption = useRef<HTMLButtonElement>(null);
  const menuId = "game-options-" + game.id;

  useEffect(() => {
    if (menuOpen) removeOption.current?.focus();
  }, [menuOpen]);

  const preview = <SavedPositionPreview pgn={game.pgn} perspective={game.kind === "bot" ? game.playerColor : "w"} />;
  const details = (
    <span className="min-w-0">
      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span className="min-w-0 break-words text-sm font-semibold group-hover:text-accent-strong">{title}</span>
        <span className={"text-xs font-medium " + resultTone}>{status}</span>
      </span>
      <span className="mt-1 block text-xs text-muted">
        {[kind, timeControlLabel, date, sizeLabel].filter(Boolean).join(" \u00b7 ")}
      </span>
    </span>
  );
  return (
    <li className={`relative border-l-2 px-3 py-2.5 transition-colors sm:px-4 ${rowBorder} ${rowBackground}`}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          aria-label={`Select ${title}, ${status}, ${date}`}
          className="relative z-10 size-4 accent-accent"
        />
        <button
          type="button"
          onClick={selecting ? onToggleSelect : onOpen}
          aria-pressed={selecting ? selected : undefined}
          aria-label={`${selecting ? "Toggle selection for" : actionLabel(game)}: ${title}, ${status}`}
          className="group -m-1 grid min-h-[4.5rem] min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-lg p-1 text-left after:absolute after:inset-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong"
        >
          {preview}
          {details}
        </button>
        <div
          ref={menu}
          className="relative z-10 self-center"
          onBlur={(event) => {
            if (menuOpen && !menu.current?.contains(event.relatedTarget)) setMenuOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && menuOpen) {
              event.preventDefault();
              trigger.current?.focus();
              setMenuOpen(false);
            }
          }}
        >
          <button
            ref={trigger}
            type="button"
            className="grid size-11 place-items-center rounded-lg text-xl text-muted hover:bg-background hover:text-foreground"
            aria-label={"Options for " + title}
            aria-expanded={menuOpen}
            aria-controls={menuOpen ? menuId : undefined}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <span aria-hidden="true">&hellip;</span>
          </button>
          {menuOpen && (
            <div id={menuId} className="surface absolute right-0 top-full z-10 mt-1 w-max p-1 shadow-xl">
              <button
                ref={removeOption}
                type="button"
                className="button text-red-300 hover:bg-red-950/40"
                onClick={() => onRemove(trigger.current)}
              >
                Remove game
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
