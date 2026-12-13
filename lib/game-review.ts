import { Chess, DEFAULT_POSITION, type Move } from "chess.js";
import { StockfishEngine, type AnalysisResult } from "./engine/stockfish";

export type ReviewEvaluation = { type: "cp" | "mate"; value: number; terminal?: boolean };
export type MoveGrade = "book" | "brilliant" | "great" | "best" | "good" | "inaccuracy" | "mistake" | "blunder" | "unrated";
export type ReviewedMove = {
  ply: number;
  color: "w" | "b";
  san: string;
  bestSan: string | null;
  before: ReviewEvaluation | null;
  after: ReviewEvaluation | null;
  grade: MoveGrade;
  loss: number | null;
};
export type GameReview = { positions: (ReviewEvaluation | null)[]; moves: ReviewedMove[] };

const DEPTH = 12;
const MOVE_TIME_MS = 100;
const SPECIAL_MOVE_SEARCH = { depth: 16, movetimeMs: 180 };
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Convert an evaluation to White's expected score as a percentage. */
export function evaluationShare(score: ReviewEvaluation): number {
  if (score.type === "mate") return score.value > 0 ? 100 : score.value < 0 ? 0 : 50;
  const cp = Math.max(-10_000, Math.min(10_000, score.value));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

function toWhiteScore(score: AnalysisResult["score"], mover: "w" | "b"): ReviewEvaluation | null {
  if (!score || !Number.isFinite(score.value)) return null;
  return { type: score.type, value: mover === "w" ? score.value : -score.value };
}

function grade(loss: number | null): MoveGrade {
  if (loss === null || !Number.isFinite(loss)) return "unrated";
  if (loss < 1) return "best";
  if (loss < 5) return "good";
  if (loss < 10) return "inaccuracy";
  if (loss < 20) return "mistake";
  return "blunder";
}

function uci(move: Move) {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

function sanForUci(fen: string, move: string | null): string | null {
  if (!move) return null;
  try {
    const board = new Chess(fen);
    const played = board.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] });
    return played.san;
  } catch {
    return null;
  }
}

function moverShare(score: AnalysisResult["score"], turn: Move["color"], mover: Move["color"]) {
  const whiteScore = toWhiteScore(score, turn);
  if (!whiteScore) return null;
  const share = evaluationShare(whiteScore);
  return mover === "w" ? share : 100 - share;
}

function materialBalance(position: Chess, mover: Move["color"]) {
  return position.board().flat().reduce((balance, piece) => {
    if (!piece) return balance;
    const value = PIECE_VALUES[piece.type];
    return balance + (piece.color === mover ? value : -value);
  }, 0);
}

async function isSoundSacrifice(
  engine: StockfishEngine,
  root: Chess,
  played: Move,
  signal?: AbortSignal,
) {
  if (PIECE_VALUES[played.piece] < 3) return false;
  const offered = new Chess(played.after);
  const captures = offered.moves({ verbose: true })
    .filter((reply) => reply.to === played.to && reply.captured === played.piece);
  if (!captures.length) return false;

  const acceptance = captures.length === 1
    ? captures[0]
    : await engine.analyze(played.after, { ...SPECIAL_MOVE_SEARCH, searchMoves: captures.map(uci), signal })
      .then(({ bestMove }) => captures.find((capture) => uci(capture) === bestMove));
  if (!acceptance) return false;

  const accepted = new Chess(acceptance.after);
  const priorMaterial = materialBalance(root, played.color);
  if (priorMaterial - materialBalance(accepted, played.color) < 2 || accepted.isGameOver()) return false;

  // Check the compensation and reject ordinary exchanges where the material is immediately recovered.
  const reply = await engine.analyze(acceptance.after, { ...SPECIAL_MOVE_SEARCH, signal });
  const replyShare = moverShare(reply.score, played.color, played.color);
  const san = sanForUci(acceptance.after, reply.bestMove);
  if (replyShare === null || replyShare < 43 || !san) return false;
  accepted.move(san);
  return priorMaterial - materialBalance(accepted, played.color) >= 2;
}

async function classifySpecialMove(
  engine: StockfishEngine,
  played: Move,
  playedShare: number,
  signal?: AbortSignal,
): Promise<"brilliant" | "great" | null> {
  if (playedShare < 45) return null;
  const position = new Chess(played.before);
  if (position.moves().length < 2) return null;

  const { lines } = await engine.analyze(played.before, { ...SPECIAL_MOVE_SEARCH, multiPv: 2, signal });
  const [top, alternative] = lines;
  if (!top || !alternative) return null;
  const playedUci = uci(played);
  const chosen = lines.find((line) => line.moves[0] === playedUci);
  const strongestOther = top === chosen ? alternative : top;
  const chosenShare = moverShare(chosen?.score ?? null, played.color, played.color);
  const otherShare = moverShare(strongestOther.score, played.color, played.color);
  if (chosenShare === null || otherShare === null) return null;

  if (chosenShare >= 45 && otherShare < 86 && chosenShare + 2 >= otherShare
    && await isSoundSacrifice(engine, position, played, signal)) return "brilliant";

  const savesPosition = chosenShare >= 45 && otherShare <= 33;
  const securesWin = chosenShare >= 72 && otherShare <= 62;
  if ((savesPosition || securesWin) && chosenShare - otherShare >= 18) return "great";
  return null;
}

/** Analyze a PGN progressively with one cancellable Stockfish worker. */
export async function analyzeGame(
  pgn: string,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (review: GameReview, completed: number, total: number) => void } = {},
): Promise<GameReview> {
  if (signal?.aborted) throw new DOMException("Analysis cancelled", "AbortError");
  const parsed = new Chess();
  parsed.loadPgn(pgn);
  const history = parsed.history({ verbose: true });
  const terminalPly = parsed.isGameOver() ? history.length : null;
  const review: GameReview = { positions: Array(history.length + 1).fill(null), moves: [] };
  if (!history.length) {
    onProgress?.(review, 0, 0);
    return review;
  }

  const openingBook: Record<string, string> = history[0].before === DEFAULT_POSITION
    ? await import("./opening-book.json").then((data) => data.default.movesByPosition).catch(() => ({}))
    : {};
  if (signal?.aborted) throw new DOMException("Analysis cancelled", "AbortError");

  const engine = new StockfishEngine();
  try {
    for (let index = 0; index < history.length; index++) {
      if (signal?.aborted) throw new DOMException("Analysis cancelled", "AbortError");
      const played = history[index];
      const mover = played.color;
      const fen = played.before;
      const playedUci = uci(played);
      const bestResult = await engine.analyze(fen, { depth: DEPTH, movetimeMs: MOVE_TIME_MS, signal, timeoutMs: 5000 });
      const before = toWhiteScore(bestResult.score, mover);
      const bestSan = sanForUci(fen, bestResult.bestMove);
      let playedResult: AnalysisResult = bestResult;
      let after = toWhiteScore(playedResult.score, mover);
      if (index === history.length - 1 && parsed.isCheckmate()) {
        after = { type: "mate", value: mover === "w" ? 1 : -1, terminal: true };
      } else if (index === history.length - 1 && parsed.isDraw()) {
        after = { type: "cp", value: 0 };
      } else if (bestResult.bestMove && bestResult.bestMove !== playedUci) {
        playedResult = await engine.analyze(fen, {
          depth: DEPTH,
          movetimeMs: MOVE_TIME_MS,
          searchMoves: [playedUci],
          signal,
          timeoutMs: 5000,
        });
        after = toWhiteScore(playedResult.score, mover);
      }
      review.positions[index] = before;
      const bestShare = before ? evaluationShare(before) : null;
      const playedShare = after ? evaluationShare(after) : null;
      const loss = bestShare === null || playedShare === null
        ? null
        : Math.max(0, Math.min(100, (mover === "w" ? bestShare - playedShare : playedShare - bestShare)));
      const engineGrade = grade(loss);
      const positionKey = fen.split(" ").slice(0, 4).join(" ");
      // The catalogue also includes traps, so preserve any negative engine grade.
      const isBook = index + 1 !== terminalPly && (engineGrade === "best" || engineGrade === "good")
        && openingBook[positionKey]?.split(" ").includes(playedUci);
      const specialGrade = !isBook && loss !== null && loss <= 2 && playedShare !== null
        ? await classifySpecialMove(engine, played, mover === "w" ? playedShare : 100 - playedShare, signal)
        : null;
      review.moves.push({
        ply: index + 1,
        color: mover,
        san: played.san,
        bestSan,
        before,
        after,
        grade: isBook ? "book" : specialGrade ?? engineGrade,
        loss,
      });
      onProgress?.({ positions: [...review.positions], moves: [...review.moves] }, index + 1, history.length);
    }
    // The terminal position is meaningful even when Stockfish has no legal move.
    if (parsed.isCheckmate()) review.positions[history.length] = { type: "mate", value: parsed.turn() === "w" ? -1 : 1, terminal: true };
    else if (parsed.isDraw()) review.positions[history.length] = { type: "cp", value: 0 };
    else {
      const finalEval = await engine.analyze(parsed.fen(), { depth: DEPTH, movetimeMs: MOVE_TIME_MS, signal, timeoutMs: 5000 });
      review.positions[history.length] = toWhiteScore(finalEval.score, parsed.turn());
    }
    return review;
  } finally {
    engine.terminate();
  }
}
