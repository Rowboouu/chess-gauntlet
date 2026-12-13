"use client";

import { useMemo } from "react";
import { Chess } from "chess.js";
import { defaultPieces } from "react-chessboard";
import type { PieceColor } from "@/lib/types";

export function SavedPositionPreview({ pgn, perspective }: { pgn: string; perspective: PieceColor }) {
  const squares = useMemo(() => {
    const chess = new Chess();
    try {
      if (pgn.trim()) chess.loadPgn(pgn);
    } catch {
      return null;
    }

    const position = chess.board().flat();
    return perspective === "b" ? position.reverse() : position;
  }, [pgn, perspective]);

  return (
    <span
      role="img"
      aria-label={squares ? "Last saved position" : "Saved position unavailable"}
      className="grid size-16 shrink-0 grid-cols-8 grid-rows-8 overflow-hidden rounded border border-white/10 bg-panel sm:size-20"
    >
      {squares ? squares.map((piece, index) => {
        const Piece = piece && defaultPieces[piece.color + piece.type.toUpperCase()];
        const isLight = (Math.floor(index / 8) + index % 8) % 2 === 0;
        return (
          <span
            key={index}
            aria-hidden="true"
            className={isLight ? "bg-[var(--board-light)]" : "bg-[var(--board-dark)]"}
          >
            {Piece && <Piece />}
          </span>
        );
      }) : <span aria-hidden="true" className="col-span-8 row-span-8 place-self-center text-muted">—</span>}
    </span>
  );
}
