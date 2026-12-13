import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/AppHeader";
import { GameClient } from "@/components/GameClient";
import { LocalGameReview } from "@/components/LocalGameReview";
import { getBotLevel } from "@/lib/bots";
import type { Game } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function GamePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ review?: string }>;
}) {
  const [{ id }, { review }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();

  const { data: game } = await supabase
    .from("games")
    .select("*")
    .eq("id", id)
    .single<Game>();

  if (!game) notFound();

  const bot = getBotLevel(game.bot_level);
  if (!bot) notFound();

  if (review === "1" && game.status === "completed") {
    return (
      <>
        <AppHeader />
        <LocalGameReview
          backHref={`/game/${id}`}
          game={{
            id,
            kind: "bot",
            botLevel: game.bot_level,
            playerColor: game.player_color,
            pgn: game.pgn,
            result: game.result,
            updatedAt: Date.parse(game.updated_at),
          }}
        />
      </>
    );
  }

  return <GameClient game={game} bot={bot} />;
}
