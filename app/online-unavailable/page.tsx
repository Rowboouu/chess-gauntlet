import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";

export default function OnlineUnavailablePage() {
  return (
    <>
      <AppHeader homeHref="/" publicOnly />
      <main className="shell flex flex-1 items-center justify-center py-8">
        <section className="surface w-full max-w-xl p-5 text-center sm:p-8">
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Online play is unavailable</h1>
          <p className="mt-3 text-sm text-muted">You can play against Stockfish locally or try connecting again.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href="/local" className="button button-primary">Play Locally</Link>
            <form action="/online" method="get">
              <button type="submit" className="button button-secondary">Try Again</button>
            </form>
          </div>
        </section>
      </main>
    </>
  );
}
