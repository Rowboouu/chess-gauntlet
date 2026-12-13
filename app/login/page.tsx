"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AppHeader } from "@/components/AppHeader";

type Mode = "signin" | "signup";
const hasSupabaseConfig = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

export default function LoginPage() {
  // useSearchParams requires a Suspense boundary in statically-rendered pages.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = searchParams.get("next") || "/online";
  const nextPath =
    requestedNext.startsWith("/") &&
    !requestedNext.startsWith("//") &&
    !requestedNext.includes("\\")
      ? requestedNext
      : "/online";
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const callbackError = searchParams.get("error") === "callback";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === "signup" && password !== passwordConfirm) {
      setError("Passwords don't match");
      return;
    }

    if (!hasSupabaseConfig) {
      setError("Online sign-in is not configured. You can still play locally.");
      return;
    }

    setLoading(true);
    const supabase = createClient();

    try {
      if (mode === "signup") {
        // Send email-confirmation links back to whatever URL the app is being
        // served on (production domain, ngrok, etc.) — not localhost.
        const emailRedirectTo =
          typeof window !== "undefined"
            ? `${window.location.origin}/auth/callback`
            : undefined;
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { username: username.trim() },
            emailRedirectTo,
          },
        });
        if (error) throw error;
        // If email confirmation is disabled, a session exists immediately.
        if (data.session) {
          router.push(nextPath);
          router.refresh();
        } else {
          setNotice(
            "Account created — check your email to confirm, then sign in.",
          );
          setMode("signin");
          setPasswordConfirm("");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        router.push(nextPath);
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
    <AppHeader homeHref="/" publicOnly />
    <main className="shell flex flex-1 flex-col items-center justify-center py-8 sm:py-12">
      <section className="surface w-full max-w-md p-5 shadow-xl sm:p-7">
      <div className="mb-6">
        <p className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-accent">Online account</p>
        <h1 className="font-brand text-2xl font-bold">{mode === "signin" ? "Welcome back" : "Join the gauntlet"}</h1>
        <p className="mt-2 text-sm text-muted">Sign in to play rated games and track your climb.</p>
      </div>
      <Link href="/local" className="button button-secondary mb-5 w-full text-sm">
        Play locally without signing in
      </Link>

      <form
        onSubmit={handleSubmit}
        className="w-full"
      >
        <div className="mb-5 flex rounded-lg border border-panel-border p-1 text-sm">
          {(["signin", "signup"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                setError(null);
                setNotice(null);
              }}
              className={`flex-1 rounded-md py-2 font-medium transition-colors ${
                mode === m
                  ? "bg-accent text-[#171108]"
                  : "text-muted hover:bg-background hover:text-foreground"
              }`}
            >
              {m === "signin" ? "Sign In" : "Create Account"}
            </button>
          ))}
        </div>

        {mode === "signup" && (
          <label className="mb-3 block">
            <span className="mb-1 block text-xs text-muted">Username</span>
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={20}
              className="w-full rounded-lg border border-panel-border bg-background px-3 py-2.5 outline-none focus:border-accent"
              placeholder="grandmaster99"
            />
          </label>
        )}

        <label className="mb-3 block">
          <span className="mb-1 block text-xs text-muted">Email</span>
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-panel-border bg-background px-3 py-2.5 outline-none focus:border-accent"
            placeholder="you@example.com"
          />
        </label>

        <label className="mb-3 block">
          <span className="mb-1 block text-xs text-muted">Password</span>
          <input
            required
            type="password"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-panel-border bg-background px-3 py-2.5 outline-none focus:border-accent"
            placeholder="••••••••"
          />
          {mode === "signup" && (
            <span className="mt-1 block text-xs text-muted">
              At least 6 characters. Passwords are case-sensitive.
            </span>
          )}
        </label>

        {mode === "signup" && (
          <label className="mb-4 block">
            <span className="mb-1 block text-xs text-muted">
              Confirm password
            </span>
            <input
              required
              type="password"
              minLength={6}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              className="w-full rounded-lg border border-panel-border bg-background px-3 py-2.5 outline-none focus:border-accent"
              placeholder="••••••••"
            />
          </label>
        )}

        {!hasSupabaseConfig && (
          <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent-strong">
            Online sign-in is not configured. Local Stockfish play is available
            without an account.
          </p>
        )}
        {(error || callbackError) && (
          <p className="mb-3 rounded-lg bg-red-950/40 px-3 py-2 text-sm text-red-300">
            {error ||
              "The sign-in link could not be completed. Please try again."}
          </p>
        )}
        {notice && (
          <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent-strong">
            {notice}
          </p>
        )}

        <button
          type="submit"
          disabled={loading || !hasSupabaseConfig}
          className="button button-primary w-full font-display tracking-wide"
        >
          {loading
            ? "Please wait…"
            : mode === "signin"
              ? "Enter the Gauntlet"
              : "Create Account"}
        </button>
      </form>
      </section>
    </main>
    </>
  );
}
