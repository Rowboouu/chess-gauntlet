import Image from "next/image";
import Link, { type LinkProps } from "next/link";

const NAV_ICONS = {
  local: (
    <>
      <rect x="2.5" y="2.5" width="15" height="15" rx="2" />
      <path d="M7.5 2.5v15m5-15v15m-10-10h15m-15 5h15" />
    </>
  ),
  online: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M2.8 10h14.4M10 2.5c2 2.1 3 4.6 3 7.5s-1 5.4-3 7.5c-2-2.1-3-4.6-3-7.5s1-5.4 3-7.5Z" />
    </>
  ),
  rankings: <path d="M3 16.5h14M5 14V9m5 5V4m5 10V7" strokeLinecap="round" />,
};

function NavLink({ href, icon, children, ...props }: React.ComponentProps<typeof Link> & { icon: keyof typeof NAV_ICONS }) {
  return (
    <Link href={href} {...props} className="inline-flex items-center gap-2 rounded-md px-2.5 py-2 hover:bg-panel hover:text-foreground">
      <svg aria-hidden="true" className="size-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
        {NAV_ICONS[icon]}
      </svg>
      {children}
    </Link>
  );
}

/** Wide header with a replaceable brand lockup and centered navigation. */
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
    <header className="border-b border-panel-border bg-background">
      <div className="mx-auto grid min-h-[4.25rem] w-full max-w-[120rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-[clamp(1rem,4vw,2.5rem)] py-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Link
          href={homeHref}
          onNavigate={onHomeNavigate}
          aria-label="Chess Gauntlet home"
          className="col-start-1 row-start-1 flex min-w-0 items-center rounded-lg hover:text-accent"
        >
          <Image
            src="/brand-lockup-placeholder.png"
            alt=""
            width={520}
            height={96}
            loading="eager"
            unoptimized
            className="h-8 w-auto max-w-[10.5rem] object-contain sm:h-9 sm:max-w-[14rem]"
          />
        </Link>
        <nav aria-label="Main navigation" className="col-span-2 row-start-2 flex flex-wrap items-center justify-center gap-x-1 text-sm font-medium text-muted md:col-span-1 md:col-start-2 md:row-start-1 md:gap-x-3">
          <NavLink href="/local" icon="local" onNavigate={onLocalNavigate}>Local Play</NavLink>
          <NavLink href="/online" icon="online" prefetch={publicOnly ? false : undefined}>Online Play</NavLink>
          {!publicOnly && <NavLink href="/leaderboard" icon="rankings">Rankings</NavLink>}
        </nav>
        {right && <div className="col-start-2 row-start-1 flex items-center justify-self-end md:col-start-3">{right}</div>}
      </div>
    </header>
  );
}
