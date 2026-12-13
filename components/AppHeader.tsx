"use client";

import Image from "next/image";
import Link, { type LinkProps } from "next/link";
import { useEffect, useId, useRef, useState } from "react";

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
  review: <path d="M3 15.5h14M4.5 12l4-4 3 2.5L16 5.5" strokeLinecap="round" strokeLinejoin="round" />,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const navId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButton.current?.focus();
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <header ref={headerRef} className="relative z-40 border-b border-panel-border bg-background">
      <div className="relative mx-auto grid min-h-[4.25rem] w-full max-w-[120rem] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-[clamp(1rem,4vw,2.5rem)] py-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Link
          href={homeHref}
          onClick={() => setMenuOpen(false)}
          onNavigate={onHomeNavigate}
          aria-label="Chess Gauntlet home"
          className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 justify-self-start rounded-lg"
        >
          <Image
            src="/chess_gauntlet_favicon.png"
            alt=""
            width={250}
            height={250}
            loading="eager"
            unoptimized
            className="size-8 shrink-0 object-contain sm:size-9"
          />
          <Image
            src="/chess_gauntlet_text.png"
            alt=""
            width={1275}
            height={250}
            loading="eager"
            unoptimized
            className="h-auto w-36 min-w-0 object-contain sm:w-48 xl:w-56"
          />
        </Link>
        <div className="col-start-2 row-start-1 flex items-center justify-self-end gap-2 lg:col-start-3">
          {right}
          <button
            ref={menuButton}
            type="button"
            aria-expanded={menuOpen}
            aria-controls={navId}
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            className="grid size-11 shrink-0 place-items-center rounded-lg border border-panel-border text-foreground hover:bg-panel lg:hidden"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg aria-hidden="true" className="size-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d={menuOpen ? "m5 5 10 10M15 5 5 15" : "M3 5h14M3 10h14M3 15h14"} />
            </svg>
          </button>
        </div>
        <nav
          id={navId}
          aria-label="Main navigation"
          className={`${menuOpen ? "flex" : "hidden"} absolute inset-x-4 top-full flex-col gap-1 rounded-lg border border-panel-border bg-background p-2 text-sm font-medium text-muted shadow-xl lg:static lg:col-start-2 lg:row-start-1 lg:flex lg:flex-row lg:items-center lg:justify-center lg:gap-x-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`}
        >
          <NavLink href="/local" icon="local" onClick={() => setMenuOpen(false)} onNavigate={onLocalNavigate}>Local Play</NavLink>
          <NavLink href="/online" icon="online" onClick={() => setMenuOpen(false)} prefetch={publicOnly ? false : undefined}>Online Play</NavLink>
          <NavLink href="/review" icon="review" onClick={() => setMenuOpen(false)}>Review</NavLink>
          {!publicOnly && <NavLink href="/leaderboard" icon="rankings" onClick={() => setMenuOpen(false)}>Rankings</NavLink>}
        </nav>
      </div>
    </header>
  );
}
