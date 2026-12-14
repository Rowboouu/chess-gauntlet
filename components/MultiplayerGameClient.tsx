"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Chess, type Move, type Square } from "chess.js";
import { createClient } from "@/lib/supabase/client";
import { clocksAsOf, colorOf } from "@/lib/multiplayer";
import { playSound, type SoundType } from "@/lib/sounds";
import { formatClock } from "@/lib/timeControls";
import { AppHeader } from "@/components/AppHeader";
import { Board } from "@/components/Board";
import { Clock } from "@/components/Clock";
import { SoundToggle } from "@/components/SoundToggle";
import type { PreMove } from "@/hooks/useChessGame";
import type { MultiplayerGame, PieceColor, Profile } from "@/lib/types";

type MiniProfile = Pick<Profile, "id" | "username" | "elo">;

/**
 * Decide whether `next` is fresh enough to apply over `prev`.
 *
 * We compare PGN length rather than `updated_at`: an optimistic local move
 * sets updated_at to the *client's* clock, which is usually slightly ahead of
 * the server's clock — a timestamp guard would then reject the legitimate
 * server confirmation. PGN is monotonic by move count: a state with strictly
 * more PGN content can only be newer, and equal-length states are the same
 * move from different sources (broadcast vs. postgres_changes vs. refetch)
 * which are all safe to apply.
 *
 * The status check is the one case where PGN doesn't change but the state
 * does — e.g. game completed via resignation — so we let any status change
 * through regardless.
 */
function isFresherOrEqual(next: MultiplayerGame, prev: MultiplayerGame): boolean {
  if (next.status !== prev.status) return true;
  return next.pgn.length >= prev.pgn.length;
}

function initialMoveCount(pgn: string): number {
  if (!pgn) return 0;
  const c = new Chess();
  try {
    c.loadPgn(pgn);
  } catch {
    return 0;
  }
  return c.history().length;
}

function soundForMove(move: Move, chess: Chess): SoundType {
  if (chess.isGameOver()) return "end";
  if (chess.inCheck()) return "check";
  if (move.flags.includes("p")) return "promote";
  if (move.flags.includes("k") || move.flags.includes("q")) return "castle";
  if (move.flags.includes("c") || move.flags.includes("e")) return "capture";
  return "move";
}

interface Props {
  initialGame: MultiplayerGame;
  viewerId: string;
  whiteProfile: MiniProfile | null;
  blackProfile: MiniProfile | null;
}

export function MultiplayerGameClient({
  initialGame,
  viewerId,
  whiteProfile,
  blackProfile,
}: Props) {
  const router = useRouter();
  const [game, setGame] = useState<MultiplayerGame>(initialGame);
  // `now` MUST be deterministic on the first render — using Date.now() in the
  // initializer would mismatch between server and client (React #418) and
  // re-mount the subtree, which has the lovely side-effect of tearing down
  // the Realtime channel mid-game. We seed it to clock_running_since (so
  // elapsed = 0 → clocks display stored values), then snap to real wall time
  // in the mount effect below.
  const [now, setNow] = useState<number>(() =>
    initialGame.clock_running_since
      ? Date.parse(initialGame.clock_running_since)
      : 0,
  );
  // Same pattern for the share URL — window isn't available during SSR.
  const [shareHref, setShareHref] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Track which (if any) named action is in-flight, so we can disable the
  // button and change its label — fixes the "did my click register?" issue.
  const [busy, setBusy] = useState<
    null | "offer" | "accept" | "decline" | "resign"
  >(null);

  // Pre-move state (mirrors the bot-game hook's pattern).
  const [preMove, setPreMoveState] = useState<PreMove | null>(null);
  const preMoveRef = useRef<PreMove | null>(null);
  const setPreMove = useCallback((pm: PreMove | null) => {
    preMoveRef.current = pm;
    setPreMoveState(pm);
  }, []);

  const lastSeenMovesRef = useRef<number>(initialMoveCount(initialGame.pgn));
  const claimedFlagRef = useRef(false);

  const myColor: PieceColor | null = colorOf(game, viewerId);

  // ─── Refetch helper: belt-and-braces sync against the DB ────────────
  // Postgres-changes doesn't backfill events fired before SUBSCRIBED, so we
  // refetch the row on subscribe, on window focus, and on channel reconnect.
  //
  // CRITICAL: this must NOT trample an optimistic local update. If we made a
  // move 50ms ago and the server hasn't finished writing yet, refetch will
  // pull the OLD row — without a freshness guard we'd visibly snap the piece
  // back to its original square until the broadcast catches up.
  const gameIdRef = useRef(initialGame.id);
  const refetch = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("multiplayer_games")
      .select("*")
      .eq("id", gameIdRef.current)
      .single<MultiplayerGame>();
    if (!data) return;
    setGame((prev) => (isFresherOrEqual(data, prev) ? data : prev));
  }, []);

  // ─── Realtime: subscribe to the game's UPDATE events ─────────────────
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let unsubAuth: (() => void) | null = null;

    (async () => {
      // CRITICAL: hand the user's JWT to the Realtime client BEFORE subscribing.
      // Without this, RLS evaluates events as anonymous (auth.uid() = null),
      // so our SELECT policy returns false for in_progress games and every
      // UPDATE gets silently filtered out — channel looks healthy, zero events.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }

      // Keep Realtime's JWT fresh if it gets refreshed mid-game.
      const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
        if (s?.access_token) void supabase.realtime.setAuth(s.access_token);
      });
      unsubAuth = () => sub.subscription.unsubscribe();

      channel = supabase
        .channel(`mp:${game.id}`)
        // Fast path — the server pushes a Realtime broadcast in parallel
        // with the DB write, so this typically arrives ~100 ms before the
        // postgres_changes echo below.
        .on("broadcast", { event: "state" }, (msg) => {
          const next = msg.payload as MultiplayerGame;
          setGame((prev) => (isFresherOrEqual(next, prev) ? next : prev));
        })
        // Slow path / persistence confirmation — still useful for full-state
        // sanity and for clients that join after a broadcast.
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "multiplayer_games",
            filter: `id=eq.${game.id}`,
          },
          (payload) => {
            const next = payload.new as MultiplayerGame;
            setGame((prev) => (isFresherOrEqual(next, prev) ? next : prev));
          },
        )
        .subscribe((status) => {
          // Postgres-changes doesn't backfill events from before SUBSCRIBED;
          // pull the latest row on subscribe (and on reconnect) to be safe.
          if (status === "SUBSCRIBED") void refetch();
        });
    })();

    const onFocus = () => void refetch();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
      if (unsubAuth) unsubAuth();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
    };
  }, [game.id, refetch]);

  // ─── Refresh server-rendered data when the game first goes live so the
  // opponent profile appears for the creator. ─────────────────────────
  const justWentLiveRef = useRef<boolean>(initialGame.status !== "waiting");
  useEffect(() => {
    if (game.status === "in_progress" && !justWentLiveRef.current) {
      justWentLiveRef.current = true;
      router.refresh();
    }
  }, [game.status, router]);

  // ─── Auto-join: if I'm not a participant and the game is waiting, join.
  useEffect(() => {
    if (game.status !== "waiting") return;
    if (myColor) return;
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/mp-join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: game.id }),
      });
      if (cancelled) return;
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? "Could not join the game");
      }
      // Successful join: Realtime will deliver the row update; router.refresh
      // happens via the effect above when status flips to in_progress.
    })();
    return () => {
      cancelled = true;
    };
  }, [game.id, game.status, myColor]);

  // ─── Snap to real wall time / origin after mount (post-hydration) ────
  useEffect(() => {
    setNow(Date.now());
    setShareHref(`${window.location.origin}/mp/${game.id}`);
  }, [game.id]);

  // ─── Tick `now` for live clock display ───────────────────────────────
  useEffect(() => {
    if (game.status !== "in_progress" || game.time_initial_ms === 0) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [game.status, game.time_initial_ms]);

  // ─── Safety-net polling fallback ─────────────────────────────────────
  // Realtime is best-effort: dropped WS frames, RLS edge cases, browser
  // throttling, etc. can leave the game desynced. A low-frequency refetch
  // bounds the worst-case lag at ~3 seconds when in-progress, regardless of
  // Realtime health. Cheap (one indexed lookup) and forgiving.
  useEffect(() => {
    if (game.status !== "in_progress") return;
    const id = setInterval(() => void refetch(), 3000);
    return () => clearInterval(id);
  }, [game.status, refetch]);

  // ─── Sound on new move ───────────────────────────────────────────────
  useEffect(() => {
    if (!game.pgn) {
      lastSeenMovesRef.current = 0;
      return;
    }
    const c = new Chess();
    try {
      c.loadPgn(game.pgn);
    } catch {
      return;
    }
    const moves = c.history({ verbose: true }) as Move[];
    if (moves.length > lastSeenMovesRef.current) {
      const last = moves[moves.length - 1];
      playSound(soundForMove(last, c));
      lastSeenMovesRef.current = moves.length;
    }
  }, [game.pgn]);

  // ─── Pre-move execution: when it becomes my turn, fire the queued move
  const postMove = useCallback(
    async (
      from: string,
      to: string,
      promotion?: string,
      clientTs?: number,
    ) => {
      const res = await fetch("/api/mp-move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameId: game.id,
          from,
          to,
          promotion,
          // The wall-clock moment the player actually moved on this device.
          // The server uses this (bounded) for clock deduction so the player
          // isn't charged for upload latency on every move.
          client_ts: clientTs ?? Date.now(),
        }),
      });
      if (!res.ok) {
        // The optimistic local state diverged from the server (e.g. opponent
        // moved first in a race). Pull the truth.
        void refetch();
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? null);
      } else {
        setError(null);
      }
    },
    [game.id, refetch],
  );

  useEffect(() => {
    if (game.status !== "in_progress" || !myColor) return;
    const sideToMove = (game.fen.split(" ")[1] ?? "w") as PieceColor;
    if (sideToMove !== myColor) return;
    const pm = preMoveRef.current;
    if (!pm) return;
    setPreMove(null);
    // Validate locally before posting (cheaper than a round-trip).
    const c = new Chess(game.fen);
    try {
      const r = c.move({
        from: pm.from as Square,
        to: pm.to as Square,
        promotion: pm.promotion ?? "q",
      });
      if (!r) return;
    } catch {
      return;
    }
    void postMove(pm.from, pm.to, pm.promotion);
  }, [game.fen, game.status, myColor, postMove, setPreMove]);

  // ─── Flag-fall claim: if opponent's clock hit zero, claim victory ────
  useEffect(() => {
    if (game.status !== "in_progress" || game.time_initial_ms === 0) return;
    if (!myColor || claimedFlagRef.current) return;
    const { white, black, sideToMove } = clocksAsOf(game, now);
    if (sideToMove === myColor) return; // can only claim while opponent's clock runs
    const opponentMs = sideToMove === "w" ? white : black;
    if (opponentMs <= 0) {
      claimedFlagRef.current = true;
      void fetch("/api/mp-claim-time", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: game.id }),
      });
    }
  }, [game, now, myColor]);

  // ─── Move handlers ───────────────────────────────────────────────────
  const onMove = useCallback(
    (from: string, to: string, promotion = "q"): boolean => {
      if (!myColor || game.status !== "in_progress") return false;
      const sideToMove = (game.fen.split(" ")[1] ?? "w") as PieceColor;
      if (sideToMove !== myColor) return false;

      // Validate locally and build the new state. chess.js is the same
      // ruleset the server runs, so its verdict matches what /api/mp-move
      // will conclude. We commit this optimistically; the Realtime echo
      // (or a refetch on 4xx) reconciles.
      const c = new Chess();
      try {
        if (game.pgn) c.loadPgn(game.pgn);
        else c.load(game.fen);
      } catch {
        return false;
      }
      try {
        const r = c.move({
          from: from as Square,
          to: to as Square,
          promotion,
        });
        if (!r) return false;
      } catch {
        return false;
      }

      // Compute the new clock state so the opponent's clock starts ticking
      // here too — without this, the local clocksAsOf would keep ticking
      // the mover's stored time against the old running-since, which looks
      // wrong for the ~half-second before the server echoes.
      const nowDate = new Date();
      const nowStr = nowDate.toISOString();
      let newWhiteMs = game.white_time_ms;
      let newBlackMs = game.black_time_ms;
      if (game.time_initial_ms > 0 && game.clock_running_since) {
        const elapsed = Math.max(
          0,
          nowDate.getTime() - new Date(game.clock_running_since).getTime(),
        );
        if (myColor === "w") {
          newWhiteMs = Math.max(0, game.white_time_ms - elapsed) + game.increment_ms;
        } else {
          newBlackMs = Math.max(0, game.black_time_ms - elapsed) + game.increment_ms;
        }
      }

      setGame((prev) => ({
        ...prev,
        fen: c.fen(),
        pgn: c.pgn(),
        white_time_ms: newWhiteMs,
        black_time_ms: newBlackMs,
        clock_running_since: prev.time_initial_ms > 0 ? nowStr : null,
        draw_offer_by: null,
        updated_at: nowStr,
      }));
      setPreMove(null);
      // Pass the SAME wall-clock moment the optimistic state was based on,
      // so the server stamps clock_running_since identically — no snap-back
      // when the echo arrives.
      void postMove(from, to, promotion, nowDate.getTime());
      return true;
    },
    [game, myColor, postMove, setPreMove],
  );

  const onPreMove = useCallback(
    (from: string, to: string, promotion?: string): boolean => {
      if (!myColor || game.status !== "in_progress") return false;
      const sideToMove = (game.fen.split(" ")[1] ?? "w") as PieceColor;
      if (sideToMove === myColor) return false; // play it directly instead
      // Sanity: piece on `from` is ours.
      const c = new Chess(game.fen);
      const piece = c.get(from as Square);
      if (!piece || piece.color !== myColor) return false;
      setPreMove({ from, to, promotion });
      return true;
    },
    [game.fen, game.status, myColor, setPreMove],
  );

  const clearPreMove = useCallback(() => setPreMove(null), [setPreMove]);

  // ─── Action helpers ──────────────────────────────────────────────────
  async function action(
    name: NonNullable<typeof busy>,
    path: string,
    body: object,
  ) {
    if (busy) return;
    setBusy(name);
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error ?? "Request failed");
      } else {
        setError(null);
      }
    } finally {
      setBusy(null);
    }
  }
  const resign = () => action("resign", "/api/mp-resign", { gameId: game.id });
  const offerDraw = () =>
    action("offer", "/api/mp-draw", { gameId: game.id, action: "offer" });
  const acceptDraw = () =>
    action("accept", "/api/mp-draw", { gameId: game.id, action: "accept" });
  const declineDraw = () =>
    action("decline", "/api/mp-draw", { gameId: game.id, action: "decline" });

  // ─── Derived display ─────────────────────────────────────────────────
  const sideToMove = (game.fen.split(" ")[1] ?? "w") as PieceColor;
  const clocks =
    game.time_initial_ms === 0
      ? { white: 0, black: 0, sideToMove }
      : clocksAsOf(game, now);
  const isMyTurn = !!myColor && sideToMove === myColor;
  const interactive =
    !!myColor && isMyTurn && game.status === "in_progress";
  const acceptPreMoves =
    !!myColor && !isMyTurn && game.status === "in_progress";
  const orientation: "white" | "black" =
    myColor === "b" ? "black" : "white";
  const playedMoves = useMemo(() => {
    const chess = new Chess();
    try { if (game.pgn) chess.loadPgn(game.pgn); } catch { return [] as Move[]; }
    return chess.history({ verbose: true }) as Move[];
  }, [game.pgn]);
  const lastMove = playedMoves.at(-1);
  const moveRows = useMemo(() => {
    const rows = new Map<number, { white?: Move; black?: Move }>();
    for (const [index, move] of playedMoves.entries()) {
      const moveNumber = Math.floor(index / 2) + 1;
      const row = rows.get(moveNumber) ?? {};
      row[move.color === "w" ? "white" : "black"] = move;
      rows.set(moveNumber, row);
    }
    return [...rows.entries()];
  }, [playedMoves]);

  // Top clock = opponent (or black if we're not a participant).
  const topProfile = myColor === "b" ? whiteProfile : blackProfile;
  const bottomProfile = myColor === "b" ? blackProfile : whiteProfile;
  const topColor: PieceColor = myColor === "b" ? "w" : "b";
  const bottomColor: PieceColor = myColor === "b" ? "b" : "w";
  const topMs = topColor === "w" ? clocks.white : clocks.black;
  const bottomMs = bottomColor === "w" ? clocks.white : clocks.black;

  const opponentOfferingDraw =
    !!myColor &&
    game.status === "in_progress" &&
    game.draw_offer_by !== null &&
    game.draw_offer_by !== myColor;
  const myOfferPending =
    !!myColor &&
    game.status === "in_progress" &&
    game.draw_offer_by === myColor;

  // Result from viewer's perspective.
  const viewerResult =
    game.status === "completed" && game.result
      ? game.result === "draw"
        ? "Draw"
        : (game.result === "white_win" && myColor === "w") ||
            (game.result === "black_win" && myColor === "b")
          ? "Victory"
          : myColor
            ? "Defeat"
            : game.result === "white_win"
              ? "White wins"
              : "Black wins"
      : null;
  const myDelta =
    myColor === "w" && game.white_elo_after !== null
      ? game.white_elo_after - game.white_elo_before
      : myColor === "b" &&
          game.black_elo_after !== null &&
          game.black_elo_before !== null
        ? game.black_elo_after - game.black_elo_before
        : null;
  const myFinalElo =
    myColor === "w"
      ? game.white_elo_after
      : myColor === "b"
        ? game.black_elo_after
        : null;

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareHref);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  // ─── Render ──────────────────────────────────────────────────────────
  return (
    <>
      <AppHeader right={<SoundToggle />} />
      <main className="match-layout live-match-layout flex-1">
        <div className="match-board">
          <div className="mb-1">
            <PlayerStrip
              profile={topProfile}
              ms={topMs}
              active={
                game.status === "in_progress" && clocks.sideToMove === topColor
              }
              untimed={game.time_initial_ms === 0}
              fallbackLabel={
                topProfile
                  ? topProfile.username
                  : game.status === "waiting"
                    ? "Waiting for opponent…"
                    : "Opponent"
              }
              elo={topProfile?.elo}
            />
          </div>

          <Board
            fen={game.fen}
            orientation={orientation}
            lastMove={lastMove ? { from: lastMove.from, to: lastMove.to } : null}
            playerColor={myColor}
            onMove={onMove}
            interactive={interactive}
            acceptPreMoves={acceptPreMoves}
            onPreMove={onPreMove}
            preMove={preMove}
            onClearPreMove={clearPreMove}
          />

          <div className="mt-1">
            <PlayerStrip
              profile={bottomProfile}
              ms={bottomMs}
              active={
                game.status === "in_progress" &&
                clocks.sideToMove === bottomColor
              }
              untimed={game.time_initial_ms === 0}
              fallbackLabel={bottomProfile?.username ?? "You"}
              elo={bottomProfile?.elo}
              countdownSound={Boolean(myColor)}
            />
          </div>
        </div>

        <aside className="live-match-sidebar flex min-w-0 flex-col gap-2">
          {/* Spectator banner — visible when you're watching someone else's game */}
          {!myColor && game.status !== "waiting" && (
            <div className="surface p-3 text-center">
              <p className="text-xs uppercase tracking-wider text-muted">
                Spectating
              </p>
              <p className="mt-1 text-sm">
                {game.status === "completed"
                  ? "Game over — read-only view."
                  : "Live game — read-only."}
              </p>
            </div>
          )}

          {/* Status / waiting room */}
          {game.status === "waiting" && (
            <div className="surface p-4">
              <p className="text-xs uppercase tracking-wider text-muted">
                Waiting room
              </p>
              <p className="mt-1 font-display text-xl font-bold">
                Share this link
              </p>
              <p className="mt-1 text-sm text-muted">
                The game starts as soon as your opponent opens it.
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  readOnly
                  value={shareHref}
                  className="min-w-0 flex-1 truncate rounded-lg border border-panel-border bg-background px-3 py-2 text-sm"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  onClick={copyShare}
                  className="button button-primary"
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-3 text-xs text-muted">
                Time control:{" "}
                <span className="font-mono">
                  {game.time_initial_ms === 0
                    ? "Unlimited"
                    : `${formatClock(game.time_initial_ms)} + ${
                        game.increment_ms / 1000
                      }s`}
                </span>
              </p>
            </div>
          )}

          {/* Opponent draw offer banner */}
          {opponentOfferingDraw && (
            <div className="surface border-accent/50 p-3">
              <p className="text-sm font-semibold text-accent-strong">
                Opponent offers a draw
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={acceptDraw}
                  disabled={busy !== null}
                  className="button button-primary flex-1"
                >
                  {busy === "accept" ? "Accepting…" : "Accept"}
                </button>
                <button
                  onClick={declineDraw}
                  disabled={busy !== null}
                  className="button button-secondary flex-1"
                >
                  {busy === "decline" ? "Declining…" : "Decline"}
                </button>
              </div>
            </div>
          )}

          {/* In-game actions */}
          {game.status === "in_progress" && myColor && (
            <div className="surface grid grid-cols-2 gap-2 p-2">
              <button
                onClick={offerDraw}
                disabled={busy !== null || myOfferPending}
                className="button button-secondary min-w-0 w-full px-2 text-xs sm:text-sm"
              >
                {busy === "offer"
                  ? "Offering draw…"
                  : myOfferPending
                    ? "Draw offer sent ✓"
                    : "Offer Draw"}
              </button>
              <ConfirmingButton
                disabled={busy !== null}
                pendingLabel={busy === "resign" ? "Resigning…" : null}
                label="Resign"
                confirmLabel="Click again to confirm"
                onConfirm={resign}
              />
            </div>
          )}

          {/* Result */}
          {game.status === "completed" && viewerResult && (
            <div className="surface p-4 text-center">
              <p
                className={`font-display text-2xl font-black ${
                  viewerResult === "Victory"
                    ? "text-teal-300"
                    : viewerResult === "Defeat"
                      ? "text-red-400"
                      : "text-accent-strong"
                }`}
              >
                {viewerResult}
              </p>
              <p className="mt-1 text-sm text-muted">
                {game.end_reason
                  ? game.end_reason.replace(/_/g, " ")
                  : "Game over"}
              </p>
              {myFinalElo !== null && myDelta !== null && (
                <p className="mt-3 text-sm">
                  Elo:{" "}
                  <span className="font-mono text-accent-strong">
                    {myFinalElo}
                  </span>{" "}
                  <span
                    className={
                    myDelta >= 0 ? "text-teal-300" : "text-red-300"
                    }
                  >
                    ({myDelta >= 0 ? "+" : ""}
                    {myDelta})
                  </span>
                </p>
              )}
              <div className="mt-4 flex gap-2">
                <Link
                  href={`/mp/${game.id}?review=1`}
                  className="button button-secondary flex-1"
                >
                  Review Game
                </Link>
              </div>
              <div className="mt-2 flex gap-2">
                <Link
                  href="/new"
                  className="button button-primary flex-1"
                >
                  New Game
                </Link>
                <Link
                  href="/leaderboard"
                  className="button button-secondary flex-1"
                >
                  Leaderboard
                </Link>
              </div>
            </div>
          )}

          <section className="live-match-history surface flex min-h-0 flex-col overflow-hidden" aria-label="Move history">
            <h2 className="shrink-0 border-b border-panel-border px-4 py-2 text-sm font-semibold">
              Move history
            </h2>
            {moveRows.length === 0 ? (
              <p className="px-4 py-5 text-sm text-muted">No moves yet.</p>
            ) : (
              <div className="live-match-move-list min-h-0 overflow-y-auto p-2">
                <div className="grid grid-cols-[2.5rem_1fr_1fr] gap-x-2 text-sm">
                  <span className="px-2 py-1 text-xs text-muted">#</span>
                  <span className="px-2 py-1 text-xs text-muted">White</span>
                  <span className="px-2 py-1 text-xs text-muted">Black</span>
                  {moveRows.map(([number, pair]) => (
                    <Fragment key={number}>
                      <span className="self-center px-2 text-right text-xs text-muted">
                        {number}.
                      </span>
                      <span className="rounded-md px-2 py-1.5">{pair.white?.san ?? ""}</span>
                      <span className="rounded-md px-2 py-1.5">{pair.black?.san ?? ""}</span>
                    </Fragment>
                  ))}
                </div>
              </div>
            )}
          </section>

          {error && (
            <p role="alert" className="rounded-lg border border-red-900/60 bg-red-950/40 px-3 py-2 text-sm text-red-300">
              {error}
            </p>
          )}
        </aside>
      </main>
    </>
  );
}

function ConfirmingButton({
  label,
  confirmLabel,
  pendingLabel,
  disabled,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  pendingLabel: string | null;
  disabled?: boolean;
  onConfirm: () => void | Promise<void>;
}) {
  const [armed, setArmed] = useState(false);

  // Reset the confirm state if the user wanders away without committing.
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <button
      onClick={() => {
        if (pendingLabel) return;
        if (!armed) {
          setArmed(true);
          return;
        }
        void onConfirm();
        setArmed(false);
      }}
      disabled={disabled}
      className={`w-full min-w-0 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors disabled:opacity-50 sm:text-sm ${
        armed
          ? "border-red-500 bg-red-700/40 text-red-100"
          : "border-red-900/50 bg-red-950/30 text-red-300 hover:border-red-700 hover:bg-red-900/30"
      }`}
    >
      {pendingLabel ?? (armed ? confirmLabel : label)}
    </button>
  );
}

function PlayerStrip({
  profile,
  ms,
  active,
  untimed,
  fallbackLabel,
  elo,
  countdownSound = false,
}: {
  profile: MiniProfile | null;
  ms: number;
  active: boolean;
  untimed: boolean;
  fallbackLabel: string;
  elo?: number;
  countdownSound?: boolean;
}) {
  return (
    <div aria-current={active ? "true" : undefined} className={`surface flex items-center justify-between gap-3 px-3 py-2 ${active ? "border-accent/80 ring-1 ring-accent/20" : ""}`}>
      <div className="flex items-baseline gap-2 truncate">
        <span className="truncate font-medium">
          {profile?.username ?? fallbackLabel}
        </span>
        {elo !== undefined && (
          <span className="text-xs text-accent">{elo}</span>
        )}
        {active && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wide text-accent-strong">To move</span>}
      </div>
      <div className="w-32 shrink-0">
        <Clock label="" ms={ms} active={active} untimed={untimed} countdownSound={countdownSound} />
      </div>
    </div>
  );
}

