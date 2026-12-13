"use client";

import { Board } from "@/components/Board";

const OPENING_POSITION = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";

export function HomeBoard() {
  return (
    <div aria-hidden="true" className="pointer-events-none select-none">
      <Board
        fen={OPENING_POSITION}
        orientation="white"
        lastMove={{ from: "f1", to: "c4" }}
        playerColor={null}
        interactive={false}
        acceptPreMoves={false}
        onMove={() => false}
        onPreMove={() => false}
        preMove={null}
        onClearPreMove={() => {}}
      />
    </div>
  );
}
