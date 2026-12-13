import Link, { type LinkProps } from "next/link";
import { Title } from "./Title";

/** Compact header with the small lockup, linking home. */
export function AppHeader({
  right,
  homeHref = "/online",
  onHomeNavigate,
  onLocalNavigate,
  publicOnly = false,
}: {
  right?: React.ReactNode;
  homeHref?: string;
  onHomeNavigate?: LinkProps["onNavigate"];
  onLocalNavigate?: LinkProps["onNavigate"];
  publicOnly?: boolean;
}) {
  return (
    <header className="border-b border-panel-border bg-background/90">
      <div className="shell flex min-h-[4.25rem] flex-wrap items-center gap-x-5 gap-y-1 py-2 sm:flex-nowrap">
        <Link
          href={homeHref}
          onNavigate={onHomeNavigate}
          aria-label="Chess Gauntlet home"
          className="flex shrink-0 items-center gap-2.5 rounded-lg hover:text-accent"
        >
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-lg border border-accent/30 bg-accent/10 font-serif text-2xl text-accent">♞</span>
          <Title size="sm" />
        </Link>
        <nav aria-label="Main navigation" className="order-last flex w-full items-center gap-2 text-sm font-medium text-muted sm:order-0 sm:w-auto sm:gap-3">
          <Link href="/local" onNavigate={onLocalNavigate} className="rounded-md px-2 py-2 hover:bg-panel hover:text-foreground">Local Play</Link>
          <Link href="/online" prefetch={publicOnly ? false : undefined} className="rounded-md px-2 py-2 hover:bg-panel hover:text-foreground">Online Play</Link>
          {!publicOnly && (
            <Link href="/leaderboard" className="rounded-md px-2 py-2 hover:bg-panel hover:text-foreground">Rankings</Link>
          )}
        </nav>
        {right && <div className="ml-auto flex items-center">{right}</div>}
      </div>
    </header>
  );
}
