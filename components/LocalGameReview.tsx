"use client";

import Link from "next/link";
import { Chess, DEFAULT_POSITION, type Color } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/Board";
import { getBotLevel } from "@/lib/bots";
import { StockfishEngine, type AnalysisResult } from "@/lib/engine/stockfish";
import type { LocalGame } from "@/lib/local-game";

type ReviewMove = {
  san: string;
  color: Color;
  from: string;
  to: string;
  fen: string;
  terminal: boolean;
};

type MoveRow = {
  number: number;
  white?: number;
  black?: number;
};

type Analysis =
  | { fen: string; evaluation: string; bestMove: string }
  | { fen: string; error: string };

function parseGame(pgn: string) {
  const parsed = new Chess();
  if (pgn.trim()) parsed.loadPgn(pgn);
  const history = parsed.history({ verbose: true });
  const start = new Chess(history[0]?.before ?? parsed.fen());
  const startFen = start.fen();
  const startTerminal = start.isGameOver();
  const rows: MoveRow[] = [];
  const moves = history.map((move, index): ReviewMove => {
    const number = Number(start.fen().split(" ")[5]);
    let row = rows.at(-1);
    if (!row || row.number !== number) {
      row = { number };
      rows.push(row);
    }
    row[move.color === "w" ? "white" : "black"] = index + 1;
    start.move(move);
    return {
      san: move.san,
      color: move.color,
      from: move.from,
      to: move.to,
      fen: start.fen(),
      terminal: start.isGameOver(),
    };
  });
  return { startFen, startTerminal, moves, rows };
}

function outcome(game: LocalGame) {
  if (game.result === "win") return "You won";
  if (game.result === "loss") return "You lost";
  if (game.result === "draw" || game.result === "1/2-1/2") return "Draw";
  if (game.result === "1-0") return "White won";
  if (game.result === "0-1") return "Black won";
  return "Unfinished";
}

function describeEvaluation(score: AnalysisResult["score"], turn: Color) {
  if (!score) return "Unavailable";
  const whiteScore = turn === "w" ? score.value : -score.value;
  const side = whiteScore < 0 ? "Black" : "White";
  if (score.type === "mate") return side + " mates in " + Math.abs(score.value);
  if (whiteScore === 0) return "Equal";
  return side + " +" + (Math.abs(whiteScore) / 100).toFixed(2);
}

function usePositionAnalysis(fen: string, enabled: boolean) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let engine: StockfishEngine | undefined;

    async function analyze() {
      try {
        engine = new StockfishEngine();
        const { score, bestMove } = await engine.analyze(fen, { depth: 12, signal: controller.signal });
        if (controller.signal.aborted) return;
        const board = new Chess(fen);
        const evaluation = describeEvaluation(score, board.turn());
        const suggested = bestMove
          ? board.move({ from: bestMove.slice(0, 2), to: bestMove.slice(2, 4), promotion: bestMove[4] }).san
          : "Unavailable";
        setAnalysis({ fen, evaluation, bestMove: suggested });
      } catch {
        if (!controller.signal.aborted) setAnalysis({ fen, error: "Stockfish analysis is unavailable for this position." });
      } finally {
        engine?.terminate();
      }
    }

    // Avoid starting a worker for each intermediate position when stepping quickly.
    const timer = window.setTimeout(() => void analyze(), 140);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      engine?.terminate();
    };
  }, [enabled, fen]);

  return analysis?.fen === fen ? analysis : null;
}

export function LocalGameReview({
  game,
  onBack,
  backHref,
}: {
  game: LocalGame;
  onBack?: () => void;
  backHref?: string;
}) {
  const [ply, setPly] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const moveList = useRef<HTMLDivElement>(null);
  const line = useMemo(() => {
    try {
      return parseGame(game.pgn);
    } catch {
      return null;
    }
  }, [game.pgn]);
  const total = line?.moves.length ?? 0;
  const selected = line?.moves[ply - 1];
  const fen = selected?.fen ?? line?.startFen ?? DEFAULT_POSITION;
  const terminal = selected?.terminal ?? line?.startTerminal ?? false;
  const analysis = usePositionAnalysis(fen, Boolean(line) && !terminal);
  const normallyBlack = game.kind === "bot" && game.playerColor === "b";
  const bot = game.kind === "bot" ? getBotLevel(game.botLevel) : undefined;
  const title = game.kind === "import"
    ? game.white + " vs " + game.black
    : normallyBlack ? (bot?.name ?? "Stockfish") + " vs You" : "You vs " + (bot?.name ?? "Stockfish");
  const go = useCallback((next: number) => setPly(Math.max(0, Math.min(total, next))), [total]);

  useEffect(() => {
    const list = moveList.current;
    const active = list?.querySelector('[aria-current="step"]');
    if (!list || !active) return;
    const bounds = list.getBoundingClientRect();
    const move = active.getBoundingClientRect();
    const headerHeight = list.querySelector("thead")?.offsetHeight ?? 0;
    if (move.top < bounds.top + headerHeight) list.scrollTop += move.top - bounds.top - headerHeight;
    if (move.bottom > bounds.bottom) list.scrollTop += move.bottom - bounds.bottom;
  }, [ply]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
      const next = { ArrowLeft: ply - 1, ArrowRight: ply + 1, Home: 0, End: total };
      if (!(event.key in next)) return;
      event.preventDefault();
      go(next[event.key as keyof typeof next]);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, ply, total]);

  const actions = [
    { label: "First move", symbol: "⏮", target: 0, disabled: ply === 0 },
    { label: "Previous move", symbol: "‹", target: ply - 1, disabled: ply === 0 },
    { label: "Next move", symbol: "›", target: ply + 1, disabled: ply === total },
    { label: "Last move", symbol: "⏭", target: total, disabled: ply === total },
  ];

  return (
    <main className="match-layout flex-1">
      <header className="flex flex-wrap items-start justify-between gap-3 min-[56rem]:col-span-2">
        <div className="min-w-0">
          <h1 className="text-pretty break-words text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-muted">
            Game review · <span className="text-accent-strong">{outcome(game)}</span>
            {game.kind === "bot" && game.timing?.flagged && " · Time expired"}
          </p>
        </div>
        {backHref ? (
          <Link href={backHref} className="button button-secondary">Back to Match</Link>
        ) : onBack && (
          <button type="button" onClick={onBack} className="button button-secondary">Game Library</button>
        )}
      </header>

      {!line ? (
        <p role="alert" className="surface p-4 text-sm text-red-300 min-[56rem]:col-span-2">
          The move history for this game could not be read.
        </p>
      ) : (
        <>
          <section aria-label="Review board" className="match-board grid content-start gap-2.5">
            <Board
              fen={fen}
              orientation={normallyBlack !== flipped ? "black" : "white"}
              lastMove={selected}
              playerColor={null}
              interactive={false}
              acceptPreMoves={false}
              onMove={() => false}
              onPreMove={() => false}
              preMove={null}
              onClearPreMove={() => {}}
            />
            <div className="surface flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <p aria-live="polite" className="text-sm text-muted">
                {selected ? (selected.color === "w" ? "White" : "Black") + " · " + selected.san : "Starting position"}
              </p>
              <div className="flex gap-1" role="group" aria-label="Move navigation">
                {actions.map(({ label, symbol, target, disabled }) => (
                  <button
                    key={label}
                    type="button"
                    className="button button-secondary min-w-9 px-2 text-lg"
                    aria-label={label}
                    title={label}
                    disabled={disabled}
                    onClick={() => go(target)}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <aside className="grid min-w-0 content-start gap-3">
            <section className="surface px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">Stockfish analysis</h2>
                <button type="button" className="button button-secondary" onClick={() => setFlipped((value) => !value)}>
                  Flip board
                </button>
              </div>
              <div className="mt-3 min-h-8 text-sm" role="status">
                {terminal ? (
                  <p className="text-muted">The game ended at this position.</p>
                ) : !analysis ? (
                  <p className="text-muted">Analyzing position…</p>
                ) : "error" in analysis ? (
                  <p className="text-red-300">{analysis.error}</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-3">
                    <div><dt className="text-xs text-muted">Evaluation</dt><dd className="mt-1 font-medium">{analysis.evaluation}</dd></div>
                    <div><dt className="text-xs text-muted">Suggested move</dt><dd className="mt-1 font-mono text-accent-strong">{analysis.bestMove}</dd></div>
                  </dl>
                )}
              </div>
            </section>

            <section className="surface overflow-hidden" aria-label="Move history">
              <div className="flex items-center justify-between border-b border-panel-border px-4 py-3">
                <h2 className="font-semibold">Moves</h2>
                <span className="font-mono text-xs text-muted" aria-label={ply + " of " + total + " half-moves"}>{ply} / {total}</span>
              </div>
              {line.rows.length === 0 ? (
                <p className="p-4 text-sm text-muted">No recorded moves.</p>
              ) : (
                <div ref={moveList} className="max-h-80 overflow-y-auto">
                  <table className="w-full table-fixed text-left text-sm">
                    <thead className="sticky top-0 bg-panel text-xs text-muted">
                      <tr>
                        <th scope="col" className="w-14 px-4 py-2 font-medium">#</th>
                        <th scope="col" className="px-2 py-2 font-medium">White</th>
                        <th scope="col" className="px-2 py-2 font-medium">Black</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      {line.rows.map(({ number, white, black }) => (
                        <tr key={number} className="odd:bg-background/35">
                          <th scope="row" className="px-4 py-2 text-xs font-normal text-muted">{number}.</th>
                          {[white, black].map((moveIndex, side) => (
                            <td key={side} className="p-0.5">
                              {moveIndex !== undefined && (
                                <button
                                  type="button"
                                  aria-current={ply === moveIndex ? "step" : undefined}
                                  onClick={() => go(moveIndex)}
                                  className={"w-full rounded px-2 py-2 text-left " + (ply === moveIndex ? "bg-accent/20 text-accent-strong" : "hover:bg-background")}
                                >
                                  {line.moves[moveIndex - 1].san}
                                </button>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </aside>
        </>
      )}
    </main>
  );
}
