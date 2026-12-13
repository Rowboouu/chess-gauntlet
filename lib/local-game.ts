import { Chess } from "chess.js";
import { getBotLevel } from "./bots";
import type { GameResult } from "./elo";

const LOCAL_GAMES_KEY = "chess-gauntlet:local-games";
const LEGACY_LOCAL_GAME_KEY = "chess-gauntlet:local-game";
export const MAX_LOCAL_PGN_BYTES = 256 * 1024;

function pgnByteLength(pgn: string): number {
  return new TextEncoder().encode(pgn).byteLength;
}

export const LOCAL_GAME_LIMIT = 5;

export interface LocalBotGame {
  id: string;
  kind: "bot";
  botLevel: number;
  playerColor: "w" | "b";
  pgn: string;
  updatedAt: number;
  result: GameResult | null;
}

export interface LocalImportedGame {
  id: string;
  kind: "import";
  pgn: string;
  updatedAt: number;
  white: string;
  black: string;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
}

export type LocalGame = LocalBotGame | LocalImportedGame;

function resultFromChess(chess: Chess, playerColor: "w" | "b"): GameResult | null {
  if (chess.isCheckmate()) return chess.turn() !== playerColor ? "win" : "loss";
  return chess.isDraw() ? "draw" : null;
}

function terminalResult(chess: Chess): "1-0" | "0-1" | "1/2-1/2" | "*" {
  if (chess.isCheckmate()) return chess.turn() === "w" ? "0-1" : "1-0";
  return chess.isDraw() ? "1/2-1/2" : "*";
}

function loadPgn(pgn: string): Chess | null {
  if (pgnByteLength(pgn) > MAX_LOCAL_PGN_BYTES) return null;
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
    return chess;
  } catch {
    return null;
  }
}

function isResult(value: unknown): value is GameResult {
  return value === "win" || value === "loss" || value === "draw";
}

function isPgnResult(value: unknown): value is "1-0" | "0-1" | "1/2-1/2" {
  return value === "1-0" || value === "0-1" || value === "1/2-1/2";
}

function playerName(name: string | undefined, fallback: string) {
  const trimmed = name?.trim();
  return trimmed && trimmed !== "?" ? trimmed : fallback;
}

function isLocalGame(value: unknown): value is LocalGame {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.id !== "string" || candidate.id.length === 0 ||
    typeof candidate.pgn !== "string" || pgnByteLength(candidate.pgn) > MAX_LOCAL_PGN_BYTES ||
    typeof candidate.updatedAt !== "number" || !Number.isFinite(candidate.updatedAt)
  ) return false;

  if (candidate.kind === "bot") {
    return typeof candidate.botLevel === "number" && Number.isInteger(candidate.botLevel) &&
      !!getBotLevel(candidate.botLevel) &&
      (candidate.playerColor === "w" || candidate.playerColor === "b") &&
      (candidate.result === null || isResult(candidate.result));
  }
  return candidate.kind === "import" && typeof candidate.white === "string" &&
    typeof candidate.black === "string" &&
    (isPgnResult(candidate.result) || candidate.result === "*");
}

function sortGames(games: LocalGame[]): LocalGame[] {
  return games.sort((a, b) => b.updatedAt - a.updatedAt);
}

function readStoredGames(raw: string): LocalGame[] {
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return sortGames(value.filter(isLocalGame)).slice(0, LOCAL_GAME_LIMIT);
  } catch {
    return [];
  }
}

/**
 * Migrate the prior singleton save into the library on first read. The new
 * library key is written before removing the old key, so a failed write leaves
 * the legacy save available for retry. Once the library exists it is always
 * authoritative; this prevents a deliberately discarded migrated game from
 * being resurrected from the legacy key.
 */
export function readLocalGames(storage: Storage): LocalGame[] {
  const current = storage.getItem(LOCAL_GAMES_KEY);
  if (current !== null) return readStoredGames(current);

  const legacyRaw = storage.getItem(LEGACY_LOCAL_GAME_KEY);
  if (legacyRaw === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(legacyRaw);
  } catch {
    return [];
  }
  if (typeof value !== "object" || value === null) return [];
  const legacy = value as Record<string, unknown>;
  if (typeof legacy.id !== "string" || !legacy.id ||
      typeof legacy.botLevel !== "number" || !Number.isInteger(legacy.botLevel) ||
      !getBotLevel(legacy.botLevel) ||
      (legacy.playerColor !== "w" && legacy.playerColor !== "b") ||
      typeof legacy.pgn !== "string") return [];
  const chess = loadPgn(legacy.pgn);
  if (!chess) return [];
  const game: LocalBotGame = {
    id: legacy.id, kind: "bot", botLevel: legacy.botLevel,
    playerColor: legacy.playerColor, pgn: legacy.pgn,
    updatedAt: Date.now(), result: resultFromChess(chess, legacy.playerColor),
  };
  storage.setItem(LOCAL_GAMES_KEY, JSON.stringify([game]));
  storage.removeItem(LEGACY_LOCAL_GAME_KEY);
  return [game];
}

function writeGames(storage: Storage, games: LocalGame[]): LocalGame[] {
  const sorted = sortGames(games);
  storage.setItem(LOCAL_GAMES_KEY, JSON.stringify(sorted));
  return sorted;
}

export function addLocalGame(storage: Storage, game: LocalGame): LocalGame[] | null {
  const games = readLocalGames(storage);
  if (games.length >= LOCAL_GAME_LIMIT || games.some((item) => item.id === game.id)) return null;
  if (!isLocalGame(game)) throw new Error("This game cannot be saved. Check its details and PGN.");
  return writeGames(storage, [...games, game]);
}

/** Update a bot save only if its PGN still matches the editor's starting copy. */
export function updateLocalGame(
  storage: Storage,
  gameId: string,
  pgn: string,
  expectedPgn: string,
): LocalGame[] | null {
  if (pgnByteLength(pgn) > MAX_LOCAL_PGN_BYTES) throw new Error("Game history is too large to save (maximum 256 KiB).");
  const chess = loadPgn(pgn);
  if (!chess) return null;
  const games = readLocalGames(storage);
  const index = games.findIndex((game) => game.id === gameId && game.kind === "bot");
  if (index === -1) return null;
  const game = games[index] as LocalBotGame;
  if (game.pgn !== expectedPgn) return null;
  const updated: LocalBotGame = { ...game, pgn, updatedAt: Date.now(), result: resultFromChess(chess, game.playerColor) };
  const next = games.slice();
  next[index] = updated;
  return writeGames(storage, next);
}

export function discardLocalGame(storage: Storage, gameId: string): LocalGame[] {
  const games = readLocalGames(storage);
  return writeGames(storage, games.filter((game) => game.id !== gameId));
}

export function importLocalGame(pgn: string, id: string): LocalImportedGame {
  if (pgnByteLength(pgn) > MAX_LOCAL_PGN_BYTES) {
    throw new Error("PGN is too large to import (maximum 256 KiB).");
  }
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch {
    throw new Error("This PGN could not be read. Import one game with legal moves.");
  }
  if (chess.history().length === 0) throw new Error("The PGN must contain at least one legal move.");
  const headers = chess.getHeaders();
  const taggedResult = headers.Result;
  const result = isPgnResult(taggedResult) ? taggedResult : terminalResult(chess);
  return {
    id, kind: "import", pgn, updatedAt: Date.now(),
    white: playerName(headers.White, "White"),
    black: playerName(headers.Black, "Black"),
    result,
  };
}
