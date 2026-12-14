"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import type { PreMove } from "@/hooks/useChessGame";
import type { PieceColor } from "@/lib/types";

interface BoardProps {
  fen: string;
  orientation: "white" | "black";
  compact?: boolean;
  lastMove?: { from: string; to: string } | null;
  /** The viewer's color. Only pieces of this color are draggable. */
  playerColor: PieceColor | null;
  /** Apply a player move now. Returns true if it was legal/accepted. */
  onMove: (from: string, to: string, promotion?: string) => boolean;
  /** It's the player's turn — drags execute moves. */
  interactive: boolean;
  /** It's the bot's turn but a pre-move can be queued. */
  acceptPreMoves: boolean;
  /** Queue a pre-move (to fire when it becomes the player's turn). */
  onPreMove: (from: string, to: string, promotion?: string) => boolean;
  /** Currently queued pre-move, if any (highlighted on the board). */
  preMove: PreMove | null;
  /** Cancel the queued pre-move. */
  onClearPreMove: () => void;
}

const RED_MARK = { backgroundColor: "rgba(214, 59, 59, 0.55)" } as const;
const PREMOVE_MARK = { backgroundColor: "rgba(255, 159, 64, 0.55)" } as const;
const SELECTED_MARK = { boxShadow: "inset 0 0 0 3px var(--accent)" } as const;
const LAST_MOVE_MARK = { boxShadow: "inset 0 0 0 100vmax color-mix(in srgb, var(--board-mark) 40%, transparent)" } as const;

/**
 * Thin wrapper over react-chessboard v5 (single `options` prop).
 *
 * - Drag or select two squares during your turn → executes the move.
 * - Do the same during the opponent's turn → queues a pre-move (orange highlight); the
 *   hook auto-plays it when it becomes your turn (or discards it if the bot's
 *   reply made it illegal).
 * - Right-click → cancels the pre-move if one is queued; otherwise toggles a
 *   chess.com-style red marker on that square.
 * - Markers clear on any left-click and on every move.
 * - Pawn promotions auto-queen (default in onMove).
 */
export function Board({
  fen,
  orientation,
  compact = false,
  lastMove,
  playerColor,
  onMove,
  interactive,
  acceptPreMoves,
  onPreMove,
  preMove,
  onClearPreMove,
}: BoardProps) {
  const [marked, setMarked] = useState<Record<string, true>>({});
  const [selection, setSelection] = useState<{ square: string; fen: string } | null>(null);
  const canMove = interactive || acceptPreMoves;
  const selectedSquare = canMove && selection?.fen === fen ? selection.square : null;
  const prevFen = useRef(fen);
  const moveActions = useRef({ interactive, acceptPreMoves, onMove, onPreMove });
  moveActions.current = { interactive, acceptPreMoves, onMove, onPreMove };

  const submitMove = useCallback((from: string, to: string) => {
    const actions = moveActions.current;
    if (from === to) return false;
    if (actions.interactive) return actions.onMove(from, to);
    if (actions.acceptPreMoves) actions.onPreMove(from, to);
    // A queued premove leaves the piece in place until it is actually played.
    return false;
  }, []);

  // Clear right-click markers whenever the position changes (a move happened).
  useEffect(() => {
    if (prevFen.current !== fen) {
      prevFen.current = fen;
      setMarked((m) => (Object.keys(m).length ? {} : m));
    }
  }, [fen]);

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = LAST_MOVE_MARK;
      styles[lastMove.to] = LAST_MOVE_MARK;
    }
    if (preMove) {
      styles[preMove.from] = PREMOVE_MARK;
      styles[preMove.to] = PREMOVE_MARK;
    }
    if (selectedSquare) styles[selectedSquare] = { ...styles[selectedSquare], ...SELECTED_MARK };
    // Red marks layer on top, so right-click can mark a pre-move square too.
    for (const sq of Object.keys(marked)) styles[sq] = RED_MARK;
    return styles;
  }, [lastMove, marked, preMove, selectedSquare]);

  return (
    <div
      className="touch-none overflow-hidden rounded-lg border border-white/10 bg-[var(--board-dark)] shadow-xl shadow-black/25"
      onContextMenu={(e) => e.preventDefault()}
    >
      <Chessboard
        options={{
          id: compact ? "gauntlet-preview-board" : "gauntlet-board",
          position: fen,
          boardOrientation: orientation,
          allowDragging: canMove,
          // Only let the viewer drag their own pieces — opponent pieces are
          // not grabbable, which fixes the "I can drag my opponent's piece
          // and it snaps back" weirdness.
          canDragPiece: ({ piece }) => {
            if (!playerColor) return false;
            // `piece` is a {pieceType: "wP"|"bK"|...} object; first char = color.
            const pColor = String(piece.pieceType ?? "")[0];
            return pColor === playerColor;
          },
          showNotation: !compact,
          animationDurationInMs: compact ? 0 : 200,
          darkSquareStyle: { backgroundColor: "var(--board-dark)" },
          lightSquareStyle: { backgroundColor: "var(--board-light)" },
          darkSquareNotationStyle: { color: "var(--board-light)" },
          lightSquareNotationStyle: { color: "var(--background)" },
          boardStyle: { width: "100%" },
          squareStyles,
          onPieceDrag: () => setSelection(null),
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            setSelection(null);
            return targetSquare ? submitMove(sourceSquare, targetSquare) : false;
          },
          onSquareClick: ({ piece, square }) => {
            setMarked((m) => (Object.keys(m).length ? {} : m));
            if (!canMove || !playerColor) return;
            if (selectedSquare === square) setSelection(null);
            else if (piece?.pieceType[0] === playerColor) setSelection({ square, fen });
            else if (selectedSquare) {
              submitMove(selectedSquare, square);
              setSelection(null);
            }
          },
          onSquareRightClick: ({ square }) => {
            setSelection(null);
            if (preMove) {
              onClearPreMove();
              return;
            }
            setMarked((m) => {
              const next = { ...m };
              if (next[square]) delete next[square];
              else next[square] = true;
              return next;
            });
          },
        }}
      />
    </div>
  );
}
