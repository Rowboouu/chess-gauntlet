"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Chess, type Move, type Square } from "chess.js";
import { StockfishEngine } from "@/lib/engine/stockfish";
import { playSound, type SoundType } from "@/lib/sounds";
import type { BotLevel } from "@/lib/bots";
import type { GameResult } from "@/lib/elo";
import type { PieceColor } from "@/lib/types";
import { getLocalTimeControl, type LocalMatchTiming } from "@/lib/local-clock";

/** Pick the sound for a just-applied move, given the resulting position. */
function soundForMove(move: Move, game: Chess): SoundType {
  if (game.isGameOver()) return "end";
  if (game.inCheck()) return "check";
  if (move.flags.includes("p")) return "promote";
  if (move.flags.includes("k") || move.flags.includes("q")) return "castle";
  if (move.flags.includes("c") || move.flags.includes("e")) return "capture";
  return "move";
}

function botResponseTime(game: Chess) {
  if (game.moves().length === 1) return 250 + Math.random() * 350;
  const inOpening = game.moveNumber() <= 8;
  return inOpening ? 650 + Math.random() * 750 : 950 + Math.random() * 1400;
}

function waitForBotMove(ms: number, signal: AbortSignal) {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = window.setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

export interface ChessGameState {
  fen: string;
  pgn: string;
  turn: PieceColor;
  isThinking: boolean;
  isGameOver: boolean;
  result: GameResult | null;
  /** Human-readable end reason, e.g. "Checkmate", "Stalemate". */
  endReason: string | null;
  history: string[]; // SAN moves
  lastMove: { from: string; to: string } | null;
  inCheck: boolean;
}

export interface PreMove {
  from: string;
  to: string;
  promotion?: string;
}

interface UseChessGameArgs {
  initialFen?: string;
  initialPgn?: string;
  playerColor: PieceColor;
  bot: BotLevel;
  /** Called after every move with the new fen/pgn for autosave. */
  onPersist?: (fen: string, pgn: string, timing?: LocalMatchTiming) => void;
  initialTiming?: LocalMatchTiming;
  onCheckpoint?: (fen: string, pgn: string, timing: LocalMatchTiming) => void;
  /** Called once when the game ends, with the player-perspective result. */
  onGameEnd?: (result: GameResult, fen: string, pgn: string) => void;
}

/**
 * Owns the chess.js game and a Stockfish opponent. Exposes board state and a
 * `move` action; after a legal player move it asks the engine to reply.
 *
 * The opponent is abstracted to `bot` here — when multiplayer lands, a second
 * branch in `maybeEngineMove` (driven by a Realtime channel) replaces the
 * engine call without touching the rest of the component tree.
 */
export function useChessGame({
  initialFen,
  initialPgn,
  playerColor,
  bot,
  onPersist,
  initialTiming,
  onCheckpoint,
  onGameEnd,
}: UseChessGameArgs) {
  const gameRef = useRef<Chess>(null as unknown as Chess);
  if (gameRef.current === null) {
    const g = new Chess();
    if (initialPgn) {
      try {
        g.loadPgn(initialPgn);
      } catch {
        if (initialFen) g.load(initialFen);
      }
    } else if (initialFen) {
      g.load(initialFen);
    }
    gameRef.current = g;
  }

  const engineRef = useRef<StockfishEngine | null>(null);
  const botTurnRef = useRef<AbortController | null>(null);
  const endedRef = useRef(Boolean(initialTiming?.flagged));
  const timingRef = useRef(initialTiming);
  const [timing, setTiming] = useState<LocalMatchTiming | undefined>(timingRef.current);
  const clockStartedAt = useRef<number | null>(null);
  const clockMount = useRef(0);
  const checkpointRef = useRef(onCheckpoint);
  checkpointRef.current = onCheckpoint;

  const [state, setState] = useState<ChessGameState>(() =>
    initialTiming?.flagged
      ? { ...deriveState(gameRef.current, false, playerColor), isGameOver: true, result: initialTiming.flagged === playerColor ? "loss" : "win", endReason: "Time expired" }
      : deriveState(gameRef.current, false, playerColor),
  );

  // Pre-move: a player move queued while the bot is thinking. Stored in both
  // state (for rendering) and a ref (so maybeEngineMove can read the latest
  // value without re-creating its useCallback closure each pre-move change).
  const [preMove, setPreMoveState] = useState<PreMove | null>(null);
  const preMoveRef = useRef<PreMove | null>(null);
  const commitPreMove = useCallback((pm: PreMove | null) => {
    preMoveRef.current = pm;
    setPreMoveState(pm);
  }, []);

  // Keep latest callbacks without re-subscribing effects.
  const persistRef = useRef(onPersist);
  const endRef = useRef(onGameEnd);
  persistRef.current = onPersist;
  endRef.current = onGameEnd;

  const getTiming = useCallback((): LocalMatchTiming | undefined => {
    const current = timingRef.current;
    if (!current || current.flagged || clockStartedAt.current === null) return current;
    const side = gameRef.current.turn();
    const elapsed = Math.max(0, performance.now() - clockStartedAt.current);
    const left = Math.max(0, current.remaining[side] - elapsed);
    return { ...current, remaining: { ...current.remaining, [side]: left }, flagged: left === 0 ? side : undefined };
  }, []);

  const finishOnTime = useCallback((snapshot: LocalMatchTiming) => {
    if (!snapshot.flagged || endedRef.current) return;
    clockStartedAt.current = null;
    timingRef.current = snapshot;
    setTiming(snapshot);
    endedRef.current = true;
    botTurnRef.current?.abort();
    const game = gameRef.current;
    const result: GameResult = snapshot.flagged === playerColor ? "loss" : "win";
    const next = { ...deriveState(game, false, playerColor), isGameOver: true, result, endReason: "Time expired" };
    setState(next);
    playSound("end");
    persistRef.current?.(next.fen, next.pgn, snapshot);
    endRef.current?.(result, next.fen, next.pgn);
  }, [playerColor]);

  const applyMove = useCallback((move: { from: Square; to: Square; promotion?: string }) => {
    if (endedRef.current) return null;
    const snapshot = getTiming();
    if (snapshot?.flagged) {
      finishOnTime(snapshot);
      return null;
    }
    const game = gameRef.current;
    const applied = game.move(move);
    if (snapshot) {
      const side = applied.color;
      const increment = getLocalTimeControl(snapshot.timeControlId)?.incrementMs ?? 0;
      const remaining = { ...snapshot.remaining, [side]: snapshot.remaining[side] + increment };
      const next = { ...snapshot, remaining };
      timingRef.current = next;
      clockStartedAt.current = performance.now();
      setTiming(next);
    }
    return applied;
  }, [finishOnTime, getTiming]);

  const sync = useCallback(
    (thinking: boolean) => {
      const game = gameRef.current;
      const next = deriveState(game, thinking, playerColor);
      setState(next);
      persistRef.current?.(next.fen, next.pgn, timingRef.current);
      if (next.isGameOver && next.result && !endedRef.current) {
        endedRef.current = true;
        clockStartedAt.current = null;
        endRef.current?.(next.result, next.fen, next.pgn);
      }
      return next;
    },
    [playerColor],
  );

  // Spin up the engine on mount.
  useEffect(() => {
    const engine = new StockfishEngine();
    engineRef.current = engine;
    return () => {
      botTurnRef.current?.abort();
      botTurnRef.current = null;
      engineRef.current = null;
      engine.terminate();
    };
  }, []);

  useEffect(() => {
    if (!timingRef.current || endedRef.current || gameRef.current.isGameOver()) return;
    const mount = ++clockMount.current;

    function refreshClock() {
      if (endedRef.current || clockStartedAt.current === null) return;
      const snapshot = getTiming();
      if (snapshot?.flagged) finishOnTime(snapshot);
      else setTiming(snapshot);
    }

    function startClock() {
      if (endedRef.current || clockStartedAt.current !== null) return;
      clockStartedAt.current = performance.now();
      refreshClock();
    }

    function pauseClock() {
      if (clockStartedAt.current === null || endedRef.current) return;
      const snapshot = getTiming();
      if (!snapshot) return;
      clockStartedAt.current = null;
      timingRef.current = snapshot;
      const game = gameRef.current;
      return { fen: game.fen(), pgn: game.pgn(), snapshot };
    }

    function saveOnPageHide() {
      const paused = pauseClock();
      if (paused) checkpointRef.current?.(paused.fen, paused.pgn, paused.snapshot);
    }

    startClock();
    const interval = window.setInterval(refreshClock, 100);
    window.addEventListener("pagehide", saveOnPageHide);
    window.addEventListener("pageshow", startClock);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", saveOnPageHide);
      window.removeEventListener("pageshow", startClock);
      const paused = pauseClock();
      if (paused) {
        // Strict Mode mounts again before this microtask. A real exit keeps this checkpoint.
        queueMicrotask(() => {
          if (clockMount.current === mount) checkpointRef.current?.(paused.fen, paused.pgn, paused.snapshot);
        });
      }
    };
  }, [finishOnTime, getTiming]);

  // Forward-declared ref so the engine cycle can re-trigger itself after a
  // pre-move executes without forming a useCallback dependency loop.
  const maybeEngineMoveRef = useRef<() => Promise<void>>(null as unknown as () => Promise<void>);

  const maybeEngineMove = useCallback(async () => {
    const game = gameRef.current;
    if (endedRef.current || game.isGameOver()) return;
    if (game.turn() === playerColor) return; // not the bot's turn

    const engine = engineRef.current;
    if (!engine || botTurnRef.current) return;

    const turn = new AbortController();
    const { signal } = turn;
    botTurnRef.current = turn;
    const targetTime = performance.now() + botResponseTime(game);
    setState((s) => ({ ...s, isThinking: true }));
    try {
      const uci = await engine.bestMove(game.fen(), {
        skill: bot.skill,
        movetimeMs: bot.movetimeMs,
        depth: bot.depth,
        signal,
      });
      if (signal.aborted || engineRef.current !== engine) return;
      const timing = getTiming();
      const timeLeft = timing?.remaining[game.turn()] ?? Infinity;
      // Count search time toward the pause and leave a buffer on timed turns.
      const delay = Math.min(targetTime - performance.now(), timeLeft * 0.1, timeLeft - 200);
      await waitForBotMove(delay, signal);
      if (signal.aborted || engineRef.current !== engine) return;
      const mv = applyMove({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length > 4 ? uci[4] : undefined,
      });
      if (!mv) return;
      playSound(soundForMove(mv, game));
      sync(false);

      // Apply a queued pre-move if one is waiting and still legal. Illegal
      // pre-moves (the bot's move changed the position) are silently discarded.
      const pm = preMoveRef.current;
      if (pm && !game.isGameOver() && game.turn() === playerColor) {
        commitPreMove(null);
        try {
          const pmResult = applyMove({
            from: pm.from as Square,
            to: pm.to as Square,
            promotion: pm.promotion ?? "q",
          });
          if (pmResult) {
            playSound(soundForMove(pmResult, game));
            sync(false);
            if (!game.isGameOver()) {
              queueMicrotask(() => void maybeEngineMoveRef.current?.());
            }
          }
        } catch {
          // Pre-move illegal in the new position — drop it.
        }
      }
    } catch {
      // Engine failed — leave it as the player's read of the board.
      if (!signal.aborted && engineRef.current === engine && !endedRef.current) {
        setState((s) => ({ ...s, isThinking: false }));
      }
    } finally {
      if (botTurnRef.current === turn) botTurnRef.current = null;
    }
  }, [bot, playerColor, sync, commitPreMove, applyMove, getTiming]);

  maybeEngineMoveRef.current = maybeEngineMove;

  // If it's the bot's move on load (e.g. player is black), let it move.
  useEffect(() => {
    if (state.turn !== playerColor && !state.isGameOver) {
      maybeEngineMove();
    }
    // run once after engine mounts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Attempt a player move. Returns true if legal and applied. */
  const move = useCallback(
    (from: string, to: string, promotion = "q"): boolean => {
      const game = gameRef.current;
      if (game.isGameOver()) return false;
      if (timingRef.current?.flagged || endedRef.current) return false;
      if (game.turn() !== playerColor) return false;
      try {
        const result = applyMove({
          from: from as Square,
          to: to as Square,
          promotion,
        });
        if (!result) return false;
        playSound(soundForMove(result, game));
      } catch {
        return false;
      }
      // A direct move supersedes any queued pre-move.
      commitPreMove(null);
      const next = sync(false);
      if (!next.isGameOver) {
        void maybeEngineMove();
      }
      return true;
    },
    [playerColor, sync, maybeEngineMove, commitPreMove, applyMove],
  );

  /**
   * Queue a move to play automatically the moment it's the player's turn.
   * Validates that the source actually holds a friendly piece — illegal
   * pre-moves still get caught at execution time, but this rejects obvious
   * mistakes upfront so the UI doesn't show a confusing highlight.
   */
  const queuePreMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      const game = gameRef.current;
      if (game.isGameOver()) return false;
      if (timingRef.current?.flagged || endedRef.current) return false;
      if (game.turn() === playerColor) return false; // it's our turn — just play it
      const piece = game.get(from as Square);
      if (!piece || piece.color !== playerColor) return false;
      commitPreMove({ from, to, promotion });
      return true;
    },
    [playerColor, commitPreMove],
  );

  const clearPreMove = useCallback(() => commitPreMove(null), [commitPreMove]);

  /** Legal destination squares for a given origin (for move hints). */
  const legalMovesFrom = useCallback((square: string): string[] => {
    const game = gameRef.current;
    return game
      .moves({ square: square as Square, verbose: true })
      .map((m) => m.to);
  }, []);

  return { state, move, legalMovesFrom, preMove, queuePreMove, clearPreMove, getTiming, timing };
}

function deriveState(
  game: Chess,
  thinking: boolean,
  playerColor: PieceColor,
): ChessGameState {
  const over = game.isGameOver();
  let result: GameResult | null = null;
  let endReason: string | null = null;

  if (over) {
    if (game.isCheckmate()) {
      endReason = "Checkmate";
      // Side to move is checkmated → they lost.
      result = game.turn() === playerColor ? "loss" : "win";
    } else if (game.isStalemate()) {
      endReason = "Stalemate";
      result = "draw";
    } else if (game.isInsufficientMaterial()) {
      endReason = "Insufficient material";
      result = "draw";
    } else if (game.isThreefoldRepetition()) {
      endReason = "Threefold repetition";
      result = "draw";
    } else if (game.isDraw()) {
      endReason = "Draw (50-move rule)";
      result = "draw";
    } else {
      endReason = "Game over";
      result = "draw";
    }
  }

  const moves = game.history({ verbose: true });
  const lastMove = moves.at(-1);
  return {
    fen: game.fen(),
    pgn: game.pgn(),
    turn: game.turn() as PieceColor,
    isThinking: thinking,
    isGameOver: over,
    result,
    endReason,
    history: moves.map((move) => move.san),
    lastMove: lastMove ? { from: lastMove.from, to: lastMove.to } : null,
    inCheck: game.inCheck(),
  };
}
