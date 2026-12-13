"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Chess, DEFAULT_POSITION, type Color } from "chess.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "@/components/Board";
import { SoundToggle } from "@/components/SoundToggle";
import { getBotLevel } from "@/lib/bots";
import { analyzeGame, evaluationShare, type GameReview, type ReviewedMove } from "@/lib/game-review";
import { StockfishEngine, type AnalysisLine } from "@/lib/engine/stockfish";
import type { LocalGame } from "@/lib/local-game";
import { playSound } from "@/lib/sounds";

type ReviewMove = {
  san: string;
  color: Color;
  from: string;
  to: string;
  fen: string;
  terminal: boolean;
  sound: "move" | "capture";
};

type MoveRow = {
  number: number;
  white?: number;
  black?: number;
};

type EngineVariation = {
  score: ReviewScore;
  moves: (ReviewMove & { number: string | null })[];
};

type Analysis =
  | { fen: string; score: ReviewScore | null; variations: EngineVariation[] }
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
      sound: move.captured ? "capture" : "move",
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

type ReviewScore = NonNullable<GameReview["positions"][number]>;

function formatScore(score: ReviewScore | null) {
  if (!score) return "—";
  if (score.type === "mate") {
    const side = score.value > 0 ? "White" : "Black";
    return score.terminal ? `${side} checkmates` : `${side} mates in ${Math.abs(score.value)}`;
  }
  if (score.value === 0) return "Equal";
  return (score.value > 0 ? "White" : "Black") + " +" + (Math.abs(score.value) / 100).toFixed(2);
}

function BoardEvaluation({ score, orientation, gameKey, loading }: {
  score: ReviewScore | null;
  orientation: "white" | "black";
  gameKey: string;
  loading: boolean;
}) {
  const [lastScore, setLastScore] = useState<{ gameKey: string; score: ReviewScore } | null>(null);
  useEffect(() => {
    if (score !== null) setLastScore({ gameKey, score });
  }, [gameKey, score]);
  const displayScore = score ?? (loading && lastScore?.gameKey === gameKey ? lastScore.score : null);
  const whiteShare = displayScore !== null ? evaluationShare(displayScore) : 50;
  const whiteOnTop = orientation === "black";
  const magnitude = Math.abs(displayScore?.value ?? 0);
  const label = displayScore?.type === "mate"
    ? displayScore.terminal ? "#" : `M${magnitude}`
    : (magnitude / 100).toFixed(magnitude > 0 && magnitude < 5 ? 2 : 1);
  const onWhite = (displayScore?.value ?? 0) >= 0;
  const labelOnTop = whiteOnTop === onWhite;
  return (
    <div
      role="img"
      aria-label={`Board evaluation: ${displayScore !== null ? formatScore(displayScore) : "Unavailable"}`}
      className={`relative flex overflow-hidden rounded border border-panel-border bg-[#3e3b37] ${whiteOnTop ? "flex-col" : "flex-col-reverse"}`}
    >
      <div aria-hidden="true" className="shrink-0 bg-[#faf9f5] transition-[height] motion-reduce:transition-none" style={{ height: `${whiteShare}%` }} />
      {displayScore !== null && (
        <span aria-hidden="true" className={`absolute inset-x-0 text-center font-mono text-[9px] font-bold leading-none sm:text-[10px] ${labelOnTop ? "top-1.5" : "bottom-1.5"} ${onWhite ? "text-[#2b2926]" : "text-white"}`}>
          {label}
        </span>
      )}
    </div>
  );
}

const gradeLabels: Record<ReviewedMove["grade"], string> = {
  book: "Book", brilliant: "Brilliant !!", great: "Great !", best: "Best", good: "Good", inaccuracy: "Inaccuracy", mistake: "Mistake", blunder: "Blunder", unrated: "Unrated",
};
const gradeTones: Record<ReviewedMove["grade"], string> = {
  book: "text-violet-300", brilliant: "text-teal-300", great: "text-blue-300", best: "text-emerald-300", good: "text-sky-300", inaccuracy: "text-yellow-300", mistake: "text-orange-300", blunder: "text-red-300", unrated: "text-muted",
};
const graphGradeColors: Partial<Record<ReviewedMove["grade"], string>> = {
  brilliant: "bg-[#0a9f95]",
  great: "bg-[#457ed6]",
  inaccuracy: "bg-[#b99b00]",
  mistake: "bg-[#e07425]",
  blunder: "bg-[#d63258]",
};

function EvaluationGraph({ review, ply, onSelect }: { review: GameReview; ply: number; onSelect: (ply: number) => void }) {
  const scores = review.positions.map((position) => position ? evaluationShare(position) : null);
  const width = 720;
  const height = 112;
  const pad = 8;
  const x = (index: number) => pad + (review.positions.length <= 1 ? 0 : index / (review.positions.length - 1)) * (width - pad * 2);
  const y = (share: number) => pad + (1 - share / 100) * (height - pad * 2);
  const segments: { x: number; y: number }[][] = [];
  let segment: (typeof segments)[number] | undefined;
  scores.forEach((share, index) => {
    if (share === null) {
      segment = undefined;
      return;
    }
    if (!segment) {
      segment = [];
      segments.push(segment);
    }
    const level = y(share);
    if (index === 0) segment.push({ x: 0, y: level });
    segment.push({ x: x(index), y: level });
    if (index === scores.length - 1) segment.push({ x: width, y: level });
  });
  const selectedScore = review.positions[ply] ?? null;
  const selectedMove = review.moves[ply - 1];
  const positionLabel = selectedMove
    ? `${selectedMove.san}, ${gradeLabels[selectedMove.grade]}, ${formatScore(selectedScore)}`
    : `${ply === 0 ? "Starting position" : `Move ${ply}`}, ${formatScore(selectedScore)}`;
  return (
    <section className="surface px-3 py-2.5 sm:px-4" aria-label="Game evaluation graph">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="font-semibold">Evaluation</h2>
        <span className="font-mono text-sm text-accent-strong">{formatScore(selectedScore)}</span>
      </div>
      <div className="relative flex min-w-0 overflow-hidden rounded-lg border border-panel-border">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="h-[4.5rem] min-w-0 flex-1 cursor-pointer touch-pan-y bg-[#454341]" role="slider" tabIndex={0} aria-label="Evaluation graph position" aria-valuemin={0} aria-valuemax={Math.max(0, review.positions.length - 1)} aria-valuenow={ply} aria-valuetext={positionLabel} onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const clickedX = ((event.clientX - bounds.left) / bounds.width) * width;
          const fraction = Math.max(0, Math.min(1, (clickedX - pad) / (width - pad * 2)));
          onSelect(Math.round(fraction * (review.positions.length - 1)));
        }} onKeyDown={(event) => {
          if (["ArrowLeft", "ArrowDown"].includes(event.key)) { event.preventDefault(); onSelect(Math.max(0, ply - 1)); }
          if (["ArrowRight", "ArrowUp"].includes(event.key)) { event.preventDefault(); onSelect(Math.min(review.positions.length - 1, ply + 1)); }
          if (event.key === "Home") { event.preventDefault(); onSelect(0); }
          if (event.key === "End") { event.preventDefault(); onSelect(review.positions.length - 1); }
        }}>
          {segments.map((points, index) => {
            const first = points[0];
            const last = points[points.length - 1];
            const curve = points.map(({ x, y }) => `${x},${y}`).join(" ");
            return <polygon key={index} points={`${first.x},${height} ${curve} ${last.x},${height}`} fill="#e9e5dc" />;
          })}
          <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="#8d8981" vectorEffect="non-scaling-stroke" />
          <line x1={x(ply)} x2={x(ply)} y1="0" y2={height} stroke="#cc3030" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="pointer-events-none absolute inset-0">
          {review.moves.map((move) => {
            const share = scores[move.ply];
            const color = graphGradeColors[move.grade];
            if (!color || share == null) return null;
            const label = `${move.san}, ${gradeLabels[move.grade]}`;
            return (
              <button
                key={move.ply}
                type="button"
                tabIndex={-1}
                aria-label={`Jump to ${label}`}
                aria-current={move.ply === ply ? "step" : undefined}
                title={label}
                data-grade={move.grade}
                className="group pointer-events-auto absolute grid size-3 -translate-x-1/2 -translate-y-1/2 touch-pan-y place-items-center rounded-full"
                style={{ left: `${x(move.ply) / width * 100}%`, top: `${y(share) / height * 100}%` }}
                onClick={() => onSelect(move.ply)}
              >
                <span className={`pointer-events-none size-2 rounded-full transition-[scale,filter] group-hover:scale-150 group-hover:brightness-125 group-focus-visible:scale-150 motion-reduce:transition-none ${color}`} />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function formatVariation(fen: string, line: AnalysisLine): EngineVariation {
  const board = new Chess(fen);
  const score = { ...line.score, value: board.turn() === "w" ? line.score.value : -line.score.value };
  const moves = line.moves.map((uci, index): EngineVariation["moves"][number] => {
    const number = board.moveNumber();
    const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return {
      number: move.color === "w" ? `${number}.` : index === 0 ? `${number}...` : null,
      san: move.san, color: move.color, from: move.from, to: move.to, fen: board.fen(), terminal: board.isGameOver(),
      sound: move.captured ? "capture" : "move",
    };
  });
  return { score, moves };
}

type VariationSelection = { index: number; ply: number };
const ENGINE_LINE_COUNT = 4;
const engineLineRow = "relative grid h-7 grid-cols-[3.75rem_minmax(0,1fr)] items-stretch";

function EngineLines({ variations, loading, message, orientation, selected, onSelect }: {
  variations: EngineVariation[];
  loading: boolean;
  message: string | null;
  orientation: "white" | "black";
  selected: VariationSelection | null;
  onSelect: (selection: VariationSelection) => void;
}) {
  const [peek, setPeek] = useState<(VariationSelection & { above: boolean; source: "pointer" | "focus" }) | null>(null);

  function showPreview(index: number, ply: number, button: HTMLButtonElement, source: "pointer" | "focus") {
    const bounds = button.getBoundingClientRect();
    const below = window.innerHeight - bounds.bottom;
    setPeek({ index, ply, source, above: below < 220 && bounds.top > below });
  }

  return (
    <div className="relative">
      {loading && <span className="sr-only" role="status">Analyzing position…</span>}
      <ol aria-label="Ranked Stockfish lines" aria-busy={loading} className="divide-y divide-panel-border rounded border border-panel-border bg-background/30">
        {Array.from({ length: ENGINE_LINE_COUNT }, (_, index) => {
          const variation = variations[index];
          if (!variation) {
            return (
              <li key={index} aria-hidden="true" className={engineLineRow}>
                <span className="grid place-items-center bg-panel/80">
                  {loading && <span className="h-2 w-7 rounded bg-panel-border motion-safe:animate-pulse" />}
                </span>
                {loading && <span className="my-auto ml-2 h-2 w-3/4 rounded bg-panel-border motion-safe:animate-pulse" />}
              </li>
            );
          }
          const { score, moves } = variation;
          const sign = score.value < 0 ? "−" : score.value > 0 ? "+" : "";
          const value = score.type === "mate" ? `M${Math.abs(score.value)}` : (Math.abs(score.value) / 100).toFixed(2);
          const hoveredMove = peek?.index === index ? moves[peek.ply - 1] : undefined;
          return (
            <li key={index} className={engineLineRow}>
              <span title={formatScore(score)} aria-label={formatScore(score)} className="grid place-items-center bg-panel/80 px-1 font-mono text-xs font-bold tabular-nums text-foreground">
                {sign}{value}
              </span>
              <div className="flex min-w-0 items-center overflow-x-auto whitespace-nowrap px-1 py-0.5 [scrollbar-width:none]" onPointerLeave={() => setPeek((current) => current?.source === "pointer" ? null : current)}>
                {moves.map((move, moveIndex) => {
                  const ply = moveIndex + 1;
                  return (
                    <button
                      key={ply}
                      type="button"
                      aria-label={`Line ${index + 1}, ${move.color === "w" ? "White" : "Black"} ${move.san}`}
                      aria-pressed={selected?.index === index && selected.ply === ply}
                      className={`shrink-0 rounded-sm px-0.5 py-0.5 text-[0.82rem] hover:bg-panel hover:text-accent-strong focus-visible:-outline-offset-2 ${selected?.index === index && selected.ply === ply ? "bg-accent/15 text-accent-strong" : "text-foreground"}`}
                      onPointerEnter={(event) => { if (event.pointerType === "mouse" || event.pointerType === "pen") showPreview(index, ply, event.currentTarget, "pointer"); }}
                      onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) showPreview(index, ply, event.currentTarget, "focus"); }}
                      onBlur={() => setPeek((current) => current?.source === "focus" ? null : current)}
                      onKeyDown={(event) => { if (event.key === "Escape" && peek) { event.preventDefault(); setPeek(null); } }}
                      onClick={() => { setPeek(null); onSelect({ index, ply }); }}
                    >
                      {move.number && <span className="mr-0.5 text-muted">{move.number}</span>}{move.san}
                    </button>
                  );
                })}
              </div>
              {hoveredMove && peek && (
                <div aria-hidden="true" className={`pointer-events-none absolute left-0 z-30 w-52 max-w-full ${peek.above ? "bottom-full" : "top-full"}`} data-engine-preview={hoveredMove.san}>
                  <Board compact fen={hoveredMove.fen} orientation={orientation} lastMove={hoveredMove} playerColor={null} interactive={false} acceptPreMoves={false} onMove={() => false} onPreMove={() => false} preMove={null} onClearPreMove={() => {}} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {message && <p role="status" className="absolute inset-0 grid place-items-center px-2 text-center text-xs text-muted">{message}</p>}
    </div>
  );
}

function usePositionAnalysis(fen: string, enabled: boolean, showLines = true) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let engine: StockfishEngine | undefined;

    async function analyze() {
      try {
        engine = new StockfishEngine();
        const { lines, score } = await engine.analyze(fen, {
          multiPv: showLines ? ENGINE_LINE_COUNT : 1,
          depth: showLines ? 14 : 12,
          movetimeMs: showLines ? 750 : 150,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const whiteScore = score && { ...score, value: new Chess(fen).turn() === "w" ? score.value : -score.value };
        setAnalysis({ fen, score: whiteScore, variations: lines.map((line) => formatVariation(fen, line)) });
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
  }, [enabled, fen, showLines]);

  return analysis?.fen === fen ? analysis : null;
}

export function LocalGameReview({
  game,
  onBack,
  backHref,
  actions: headerActions,
  backLabel,
}: {
  game: LocalGame;
  onBack?: () => void;
  backHref?: string;
  actions?: ReactNode;
  backLabel?: string;
}) {
  const [ply, setPly] = useState(0);
  const [preview, setPreview] = useState<VariationSelection | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [gameReview, setGameReview] = useState<GameReview | null>(null);
  const [reviewRunning, setReviewRunning] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewAttempt, setReviewAttempt] = useState(0);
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
  const variations = analysis && "variations" in analysis ? analysis.variations : [];
  const engineLinesLoading = !terminal && analysis === null;
  const engineLinesMessage = terminal ? "The game ended at this position."
    : analysis && "error" in analysis ? analysis.error
      : !engineLinesLoading && variations.length === 0 ? "No engine lines available." : null;
  const activeVariation = preview ? variations[preview.index] : undefined;
  const isPreviewing = Boolean(activeVariation);
  const previewPly = preview?.ply ?? 0;
  const branchMove = activeVariation && previewPly > 0 ? activeVariation.moves[previewPly - 1] : undefined;
  const boardMove = branchMove ?? selected;
  const boardFen = boardMove?.fen ?? fen;
  const branchAnalysis = usePositionAnalysis(boardFen, Boolean(branchMove && !branchMove.terminal), false);
  const boardTerminal = branchMove?.terminal ?? terminal;
  const terminalScore: ReviewScore | null = useMemo(() => {
    if (!boardTerminal) return null;
    const position = new Chess(boardFen);
    return position.isCheckmate()
      ? { type: "mate", value: position.turn() === "w" ? -1 : 1, terminal: true }
      : { type: "cp", value: 0 };
  }, [boardFen, boardTerminal]);
  const boardAnalysis = branchMove ? branchAnalysis : analysis;
  const boardScore = terminalScore ?? (branchMove ? null : gameReview?.positions[ply])
    ?? (boardAnalysis && "score" in boardAnalysis ? boardAnalysis.score : null);
  const normallyBlack = game.kind === "bot" && game.playerColor === "b";
  const orientation = normallyBlack !== flipped ? "black" : "white";
  const botName = game.kind === "bot" ? getBotLevel(game.botLevel)?.name ?? "Stockfish" : "Stockfish";
  const whiteName = game.kind === "import" ? game.white : normallyBlack ? botName : "You";
  const blackName = game.kind === "import" ? game.black : normallyBlack ? "You" : botName;
  const whiteTitle = whiteName === "White" ? whiteName : `${whiteName} (White)`;
  const blackTitle = blackName === "Black" ? blackName : `${blackName} (Black)`;
  const title = `${whiteTitle} vs ${blackTitle}`;
  const go = useCallback((next: number) => {
    const move = !isPreviewing && next === ply + 1 ? line?.moves[ply] : undefined;
    if (move) playSound(move.sound);
    setPreview(null);
    setPly(Math.max(0, Math.min(total, next)));
  }, [isPreviewing, line, ply, total]);

  const navigationPly = isPreviewing ? previewPly : ply;
  const navigationTotal = activeVariation?.moves.length ?? total;
  const navigate = useCallback((next: number) => {
    if (!activeVariation) {
      go(next);
      return;
    }
    const move = next === previewPly + 1 ? activeVariation.moves[previewPly] : undefined;
    if (move) playSound(move.sound);
    setPreview((current) => current && { ...current, ply: Math.max(0, Math.min(navigationTotal, next)) });
  }, [activeVariation, go, navigationTotal, previewPly]);

  function selectVariation(selection: VariationSelection) {
    if (preview?.index === selection.index && preview.ply === selection.ply) return;
    const move = variations[selection.index]?.moves[selection.ply - 1];
    if (move) playSound(move.sound);
    setPreview(selection);
  }

  useEffect(() => {
    setGameReview(null);
    setReviewError(null);
    setReviewRunning(total > 0);
    if (total === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    void analyzeGame(game.pgn, {
      signal,
      onProgress: (snapshot) => { if (!signal.aborted) setGameReview(snapshot); },
    }).then((result) => {
      if (!signal.aborted) setGameReview(result);
    }).catch((error) => {
      if (!signal.aborted) setReviewError(error instanceof Error ? error.message : "Game analysis failed.");
    }).finally(() => {
      if (!signal.aborted) setReviewRunning(false);
    });
    return () => controller.abort();
  }, [game.pgn, reviewAttempt, total]);

  useEffect(() => {
    setPreview(null);
    setPly(0);
  }, [game.pgn]);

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
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"))) return;
      if (event.key === "Escape" && isPreviewing) {
        setPreview(null);
        return;
      }
      const next = { ArrowLeft: navigationPly - 1, ArrowRight: navigationPly + 1, Home: 0, End: navigationTotal };
      if (!(event.key in next)) return;
      event.preventDefault();
      navigate(next[event.key as keyof typeof next]);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPreviewing, navigate, navigationPly, navigationTotal]);

  const actions = [
    { label: "First move", symbol: "⏮", target: 0, disabled: navigationPly === 0 },
    { label: "Previous move", symbol: "‹", target: navigationPly - 1, disabled: navigationPly === 0 },
    { label: "Next move", symbol: "›", target: navigationPly + 1, disabled: navigationPly === navigationTotal },
    { label: "Last move", symbol: "⏭", target: navigationTotal, disabled: navigationPly === navigationTotal },
  ];

  return (
    <main className="match-layout review-layout flex-1">
      <header className="flex flex-wrap items-start justify-between gap-3 min-[56rem]:col-span-2">
        <div className="min-w-0">
          <h1 className="text-pretty break-words text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-muted">
            Game review · <span className="text-accent-strong">{outcome(game)}</span>
            {game.kind === "bot" && game.timing?.flagged && " · Time expired"}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {headerActions}
          {backHref ? (
            <Link href={backHref} className="button button-secondary">Back to Match</Link>
          ) : onBack && (
            <button type="button" onClick={onBack} className="button button-secondary">{backLabel ?? "Game Library"}</button>
          )}
        </div>
      </header>

      {!line ? (
        <p role="alert" className="surface p-4 text-sm text-red-300 min-[56rem]:col-span-2">
          The move history for this game could not be read.
        </p>
      ) : (
        <>
          <section aria-label="Review board" className="match-board grid grid-cols-[minmax(0,1fr)] content-start gap-2.5">
            <div className="grid min-w-0 grid-cols-[1.375rem_minmax(0,1fr)] gap-1.5 sm:grid-cols-[1.75rem_minmax(0,1fr)] sm:gap-2">
              <BoardEvaluation
                score={boardScore}
                orientation={orientation}
                gameKey={`${game.id}:${game.pgn}`}
                loading={boardScore === null && !boardTerminal && (boardAnalysis === null || (!branchMove && reviewRunning))}
              />
              <Board
                fen={boardFen}
                orientation={orientation}
                lastMove={boardMove}
                playerColor={null}
                interactive={false}
                acceptPreMoves={false}
                onMove={() => false}
                onPreMove={() => false}
                preMove={null}
                onClearPreMove={() => {}}
              />
            </div>
            <div className="surface flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <p aria-live="polite" className="text-sm text-muted">
                {preview && activeVariation
                  ? `Line ${preview.index + 1} · ${previewPly === 0 ? "Starting position" : `${boardMove?.san} (${previewPly}/${activeVariation.moves.length})`}`
                  : selected ? (selected.color === "w" ? "White" : "Black") + " · " + selected.san : "Starting position"}
              </p>
              <div className="flex gap-1" role="group" aria-label="Move navigation">
                {isPreviewing && <button type="button" className="button button-secondary px-2" onClick={() => setPreview(null)}>Return to game</button>}
                {actions.map(({ label, symbol, target, disabled }) => (
                  <button
                    key={label}
                    type="button"
                    className="button button-secondary min-w-9 px-2 text-lg"
                    aria-label={label}
                    title={label}
                    disabled={disabled}
                    onClick={() => navigate(target)}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <aside className="review-sidebar grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
            <section className="surface flex min-h-0 min-w-0 flex-col" aria-labelledby="game-review-heading">
              <div className="shrink-0 px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="game-review-heading" className="font-semibold">Game Review</h2>
                  <div className="flex flex-wrap justify-end gap-2">
                    <SoundToggle />
                    <button type="button" className="button button-secondary" onClick={() => setFlipped((value) => !value)}>
                      Flip board
                    </button>
                  </div>
                </div>
                <div className="mt-3 text-sm">
                  <EngineLines
                    key={fen}
                    variations={terminal ? [] : variations}
                    loading={engineLinesLoading}
                    message={engineLinesMessage}
                    orientation={orientation}
                    selected={preview}
                    onSelect={selectVariation}
                  />
                </div>
              </div>

              <section className="flex min-h-0 min-w-0 flex-1 flex-col border-t border-panel-border" aria-label="Move history">
                {reviewRunning && <p role="status" className="shrink-0 border-b border-panel-border px-4 py-2 text-xs text-muted">Analyzing game · {gameReview?.moves.length ?? 0} / {total} moves</p>}
                {reviewError && (
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-panel-border px-4 py-2 text-xs">
                    <span role="alert" className="text-red-300">{reviewError}</span>
                    <button type="button" className="button button-secondary min-h-8 px-2.5 py-1 text-xs" onClick={() => setReviewAttempt((attempt) => attempt + 1)}>Retry analysis</button>
                  </div>
                )}
                {gameReview && <div className="grid shrink-0 grid-cols-[repeat(3,minmax(0,1fr))] gap-1 border-b border-panel-border px-2 py-2 sm:gap-2 sm:px-3">
                  {(["mistake", "blunder", "inaccuracy"] as const).map((grade) => {
                    const indices = gameReview.moves.flatMap((move, index) => move.grade === grade ? [index] : []);
                    const index = indices.find((moveIndex) => moveIndex + 1 > ply) ?? indices[0];
                    return <button key={grade} type="button" className="button-secondary min-h-8 min-w-0 whitespace-nowrap rounded-md border border-panel-border px-0.5 text-[10px] font-semibold disabled:opacity-50 sm:px-1 sm:text-xs" disabled={index === undefined} onClick={() => index !== undefined && go(index + 1)}>Next {grade}</button>;
                  })}
                </div>}
                {line.rows.length === 0 ? (
                  <p className="p-4 text-sm text-muted">No recorded moves.</p>
                ) : (
                  <div ref={moveList} className="review-move-list min-h-0 flex-1 overflow-y-auto rounded-b-2xl">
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
                                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">{line.moves[moveIndex - 1].san}
                                      {gameReview?.moves[moveIndex - 1] && <span className={`text-[0.62rem] font-sans font-semibold uppercase tracking-wide ${gradeTones[gameReview.moves[moveIndex - 1].grade]}`}>{gradeLabels[gameReview.moves[moveIndex - 1].grade]}</span>}
                                    </span>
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
            </section>
            {gameReview && <EvaluationGraph review={gameReview} ply={ply} onSelect={go} />}
          </aside>
        </>
      )}
    </main>
  );
}
