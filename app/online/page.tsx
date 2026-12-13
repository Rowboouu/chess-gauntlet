import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/AppHeader";
import { NewGameForm } from "@/components/NewGameForm";
import { QuitButton } from "@/components/QuitButton";
import { MAX_LEVEL } from "@/lib/bots";
import type { Game, MultiplayerGame, Profile } from "@/lib/types";

export default async function OnlinePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: profile }, { data: savedBotGame }, { data: savedMpGame }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).single<Profile>(),
    supabase.from("games").select("*").eq("user_id", user.id).eq("status", "in_progress").order("updated_at", { ascending: false }).limit(1).maybeSingle<Game>(),
    supabase.from("multiplayer_games").select("*").or(`white_user_id.eq.${user.id},black_user_id.eq.${user.id}`).in("status", ["waiting", "in_progress"]).order("updated_at", { ascending: false }).limit(1).maybeSingle<MultiplayerGame>(),
  ]);

  const continueHref = savedMpGame && (!savedBotGame || new Date(savedMpGame.updated_at).getTime() > new Date(savedBotGame.updated_at).getTime())
    ? `/mp/${savedMpGame.id}`
    : savedBotGame ? `/game/${savedBotGame.id}` : null;
  const isMp = continueHref?.startsWith("/mp/") ?? false;
  const continueTitle = !continueHref ? "No game in progress" : isMp ? "Multiplayer game" : `${savedBotGame?.mode === "gauntlet" ? "Gauntlet" : "Free play"} vs Level ${savedBotGame?.bot_level}`;
  const continueDetail = !continueHref ? "Your next match will appear here." : isMp && savedMpGame?.status === "waiting" ? "Waiting for an opponent" : "Resume where you left off";

  return (
    <>
      <AppHeader />
      <main className="shell flex-1 py-6 sm:py-9">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3 sm:mb-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Online play</p>
            <h1 className="mt-1 font-display text-3xl font-bold">Welcome back{profile?.username ? `, ${profile.username}` : ""}</h1>
          </div>
          {profile && <div className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-2 text-right">
            <p className="font-mono text-2xl font-semibold text-accent">{profile.elo}<span className="ml-1 text-xs text-muted">Elo</span></p>
            <p className="text-xs text-muted">Gauntlet {profile.highest_level_cleared}/{MAX_LEVEL}</p>
          </div>}
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(19rem,0.8fr)] lg:items-start">
          <div className="space-y-5">
            <section aria-labelledby="continue-heading" className="surface p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Current game</p>
                  <h2 id="continue-heading" className="mt-1 font-display text-xl font-bold">{continueTitle}</h2>
                  <p className="mt-1 text-sm text-muted">{continueDetail}</p>
                </div>
                {continueHref && <Link href={continueHref} className="button button-primary min-h-11 px-5 font-semibold">Continue</Link>}
              </div>
            </section>

            <section aria-labelledby="new-game-heading" className="surface p-4 sm:p-6">
              <div className="mb-5">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Choose your next match</p>
                <h2 id="new-game-heading" className="mt-1 font-display text-2xl font-bold">New game</h2>
              </div>
              <NewGameForm highestCleared={profile?.highest_level_cleared ?? 0} playerElo={profile?.elo ?? 1000} />
            </section>
          </div>

          <aside className="space-y-5">
            <section aria-labelledby="stats-heading" className="surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Your record</p><h2 id="stats-heading" className="mt-1 font-display text-lg font-bold">Profile stats</h2></div>
                <Link href="/leaderboard" className="text-sm text-accent-strong underline decoration-accent/40 underline-offset-4 hover:text-accent">Rankings</Link>
              </div>
              {profile && <>
                <div className="mt-5 grid grid-cols-3 divide-x divide-panel-border rounded-xl border border-panel-border bg-background/60 py-3 text-center">
                  <Stat value={profile.wins} label="Wins" tone="text-emerald-300" />
                  <Stat value={profile.losses} label="Losses" tone="text-rose-300" />
                  <Stat value={profile.draws} label="Draws" tone="text-muted" />
                </div>
                <div className="mt-4 flex items-center justify-between text-sm"><span className="text-muted">Games played</span><span className="font-mono">{profile.games_played}</span></div>
                <div className="mt-2 flex items-center justify-between text-sm"><span className="text-muted">Gauntlet progress</span><span className="font-mono">{profile.highest_level_cleared} / {MAX_LEVEL}</span></div>
              </>}
            </section>

            <section className="surface flex items-center justify-between gap-4 p-5">
              <div><h2 className="font-semibold">Account</h2><p className="mt-0.5 text-sm text-muted">{user.email}</p></div>
              <QuitButton />
            </section>
          </aside>
        </div>
      </main>
    </>
  );
}

function Stat({ value, label, tone }: { value: number; label: string; tone: string }) {
  return <div><p className={`font-mono text-xl font-semibold ${tone}`}>{value}</p><p className="mt-0.5 text-xs text-muted">{label}</p></div>;
}
