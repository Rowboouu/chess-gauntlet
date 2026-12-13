import { notFound } from "next/navigation";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { joinWaitingGame } from "@/lib/multiplayer-server";
import { colorOf } from "@/lib/multiplayer";
import { AppHeader } from "@/components/AppHeader";
import { LocalGameReview } from "@/components/LocalGameReview";
import { MultiplayerGameClient } from "@/components/MultiplayerGameClient";
import type { MultiplayerGame, Profile } from "@/lib/types";

export const dynamic = "force-dynamic";
export const preferredRegion = "sin1";

export default async function MultiplayerGamePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ review?: string }>;
}) {
  const [{ id }, { review }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  let game = (
    await supabase
      .from("multiplayer_games")
      .select("*")
      .eq("id", id)
      .single<MultiplayerGame>()
  ).data;
  if (!game) notFound();

  // If the viewer isn't a participant yet and the game is waiting, seat them
  // server-side so the first render already shows the joined state — no
  // client-side race against Realtime subscription timing.
  if (game.status === "waiting" && colorOf(game, user.id) === null) {
    const admin = createAdminClient();
    const joined = await joinWaitingGame(admin, game, user.id);
    if (joined.ok) game = joined.game;
  }

  const ids = [game.white_user_id, game.black_user_id].filter(
    (x): x is string => !!x,
  );
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, username, elo")
    .in("id", ids)
    .returns<Pick<Profile, "id" | "username" | "elo">[]>();

  const profileMap = Object.fromEntries(
    (profiles ?? []).map((p) => [p.id, p]),
  );

  if (review === "1" && game.status === "completed") {
    const result = game.result === "white_win" ? "1-0"
      : game.result === "black_win" ? "0-1"
        : game.result === "draw" ? "1/2-1/2" : "*";
    return (
      <>
        <AppHeader />
        <LocalGameReview
          backHref={`/mp/${id}`}
          game={{
            id,
            kind: "import",
            pgn: game.pgn,
            white: profileMap[game.white_user_id]?.username ?? "White",
            black: game.black_user_id ? profileMap[game.black_user_id]?.username ?? "Black" : "Black",
            result,
            updatedAt: Date.parse(game.updated_at),
          }}
        />
      </>
    );
  }

  return (
    <MultiplayerGameClient
      initialGame={game}
      viewerId={user.id}
      whiteProfile={profileMap[game.white_user_id] ?? null}
      blackProfile={
        game.black_user_id ? (profileMap[game.black_user_id] ?? null) : null
      }
    />
  );
}
