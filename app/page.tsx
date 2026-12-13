import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { HomeBoard } from "@/components/HomeBoard";

export default function HomePage() {
  return (
    <>
      <AppHeader homeHref="/" publicOnly />
      <main className="shell flex flex-1 items-center py-8 sm:py-12">
        <section className="grid w-full items-center gap-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(24rem,1.05fr)] lg:gap-14">
          <div className="max-w-xl">
            <h1 className="font-brand text-[clamp(2.45rem,7vw,5rem)] leading-[1.04] font-bold tracking-tight">
              Chess <span className="text-accent">Gauntlet</span>
            </h1>
            <p className="mt-4 max-w-md text-base leading-relaxed text-muted sm:text-lg">
              Play Stockfish, climb ten levels in the Gauntlet, or challenge a friend to a live match.
            </p>
            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <Link href="/local" className="button button-primary min-h-12">
                Play Locally <span aria-hidden="true">↗</span>
              </Link>
              <Link href="/online" prefetch={false} className="button button-secondary min-h-12">
                Play Online <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <p className="mt-3 text-sm text-muted">Local play, PGN import, and game review are available without an account.</p>
          </div>

          <div className="surface mx-auto w-full max-w-[35rem] p-2.5 sm:p-3">
            <div className="mb-2 flex items-center justify-between gap-2 px-1 text-xs">
              <span className="font-medium">Italian Game</span>
              <span className="font-mono text-muted">1. e4 e5 2. Nf3 Nc6 3. Bc4</span>
            </div>
            <HomeBoard />
          </div>
        </section>
      </main>
    </>
  );
}
