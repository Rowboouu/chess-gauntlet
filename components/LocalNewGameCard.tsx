"use client";

import { useMemo, useState, type FormEvent } from "react";
import { defaultPieces } from "react-chessboard";
import { BOT_LEVELS } from "@/lib/bots";
import {
  getLocalTimeControl,
  MAX_LOCAL_INCREMENT,
  MAX_LOCAL_MINUTES,
} from "@/lib/local-clock";
import type { PieceColor } from "@/lib/types";

type ColorChoice = PieceColor | "random";

const INPUT = "mt-1 block min-h-10 w-full rounded-lg border border-panel-border bg-background px-3 text-sm text-foreground outline-none focus:border-accent";
const COLORS = [
  { value: "w", label: "White" },
  { value: "random", label: "Random" },
  { value: "b", label: "Black" },
] as const;
const WhiteKing = defaultPieces.wK;
const BlackKing = defaultPieces.bK;

export function LocalNewGameCard({
  onStart,
  isFull,
}: {
  onStart: (botLevel: number, color: ColorChoice, timeControlId: string) => void;
  isFull: boolean;
}) {
  const [botLevel, setBotLevel] = useState(1);
  const [color, setColor] = useState<ColorChoice>("w");
  const [minutes, setMinutes] = useState("5");
  const [increment, setIncrement] = useState("0");

  const bot = BOT_LEVELS.find((entry) => entry.level === botLevel) ?? BOT_LEVELS[0];
  const parsedMinutes = minutes === "" ? NaN : Number(minutes);
  const parsedIncrement = increment === "" ? NaN : Number(increment);
  const numericFieldsValid = Number.isInteger(parsedMinutes) && Number.isInteger(parsedIncrement)
    && parsedMinutes >= 0 && parsedMinutes <= MAX_LOCAL_MINUTES
    && parsedIncrement >= 0 && parsedIncrement <= MAX_LOCAL_INCREMENT;
  // The helper is the authority for supported time-control combinations and IDs.
  const timeControlId = numericFieldsValid ? `${parsedMinutes}+${parsedIncrement}` : "";
  const timeControl = useMemo(
    () => timeControlId ? getLocalTimeControl(timeControlId) : undefined,
    [timeControlId],
  );
  const categoryLabel = timeControl?.category === "untimed"
    ? "Unlimited"
    : timeControl?.category
      ? timeControl.category[0].toUpperCase() + timeControl.category.slice(1)
      : undefined;
  const canStart = !isFull && Boolean(timeControl);
  const timeGuidance = !numericFieldsValid
    ? `Enter whole minutes from 0 to ${MAX_LOCAL_MINUTES} and increment seconds from 0 to ${MAX_LOCAL_INCREMENT}.`
    : !timeControl
      ? "Choose a valid control: 1–180 minutes with 0–60 seconds increment, or 0 + 0 for Unlimited."
      : "";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (timeControl && !isFull) onStart(botLevel, color, timeControl.id);
  }

  return (
    <section aria-labelledby="local-new-game-heading" className="surface min-w-0 p-4 sm:p-5">
      <h2 id="local-new-game-heading" className="mb-4 font-display text-xl font-bold">New Game</h2>
      <form onSubmit={submit} className="grid items-start gap-5 md:grid-cols-2 md:gap-x-8">
        <div className="min-w-0 space-y-4">
          <fieldset className="min-w-0">
            <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-sm font-semibold">
              <span>Opponent</span>
              <span className="text-xs font-normal text-muted">Level {bot.level} · {bot.name} · {bot.elo} Elo</span>
            </legend>
            <input
              type="range"
              min={BOT_LEVELS[0].level}
              max={BOT_LEVELS[BOT_LEVELS.length - 1].level}
              step={1}
              value={botLevel}
              aria-label="Opponent level"
              aria-valuetext={`Level ${bot.level}, ${bot.name}, ${bot.elo} Elo`}
              onChange={(event) => setBotLevel(Number(event.target.value))}
              className="w-full accent-accent"
            />
            <div className="mt-1 flex justify-between text-[10px] text-muted" aria-hidden="true">
              <span>1 · Pawn</span><span>10 · Grandmaster</span>
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">Play as</legend>
            <div className="flex gap-2">
              {COLORS.map(({ value, label }) => (
                <label
                  key={value}
                  title={label}
                  className="relative grid size-11 cursor-pointer place-items-center rounded-lg border border-panel-border bg-background transition-colors hover:border-muted has-[:checked]:border-accent has-[:checked]:bg-accent/10 has-[:checked]:ring-1 has-[:checked]:ring-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3 has-[:focus-visible]:outline-accent-strong"
                >
                  <input
                    type="radio"
                    name="local-player-color"
                    value={value}
                    aria-label={label}
                    checked={color === value}
                    onChange={() => setColor(value)}
                    className="absolute inset-0 size-full cursor-pointer opacity-0"
                  />
                  <span aria-hidden="true" className="grid size-7 place-items-center">
                    {value === "w" && <WhiteKing />}
                    {value === "b" && <BlackKing />}
                    {value === "random" && (
                      <span className="grid size-6 place-items-center rounded bg-[linear-gradient(112deg,#dedbd4_50%,#383838_50%)]">
                        <span className="font-mono text-lg leading-none font-bold text-white mix-blend-difference">?</span>
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="min-w-0 space-y-4 border-t border-panel-border pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">Time control</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-1.5">
              <label className="min-w-0 text-xs text-muted">
                Minutes
                <input
                  type="number"
                  min={0}
                  max={MAX_LOCAL_MINUTES}
                  step={1}
                  inputMode="numeric"
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                  aria-invalid={Boolean(timeGuidance)}
                  aria-describedby={timeGuidance ? "local-time-guidance" : undefined}
                  className={INPUT}
                />
              </label>
              <span className="pb-2 text-sm font-semibold text-muted" aria-hidden="true">+</span>
              <label className="min-w-0 text-xs text-muted">
                Increment sec
                <input
                  type="number"
                  min={0}
                  max={MAX_LOCAL_INCREMENT}
                  step={1}
                  inputMode="numeric"
                  value={increment}
                  onChange={(event) => setIncrement(event.target.value)}
                  aria-invalid={Boolean(timeGuidance)}
                  aria-describedby={timeGuidance ? "local-time-guidance" : undefined}
                  className={INPUT}
                />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
              <p className="font-semibold text-accent-strong" aria-live="polite">
                {timeControl && categoryLabel
                  ? timeControl.category === "untimed" ? categoryLabel : `${categoryLabel} · ${timeControl.label}`
                  : "Time control unavailable"}
              </p>
              <button type="button" className="text-muted underline decoration-panel-border underline-offset-2 hover:text-foreground" onClick={() => { setMinutes("0"); setIncrement("0"); }}>
                Unlimited
              </button>
            </div>
          </fieldset>

          <div className="flex flex-col gap-2 md:items-end">
            {timeGuidance && <p id="local-time-guidance" className="text-xs text-amber-200" role="status">{timeGuidance}</p>}
            {isFull && <p className="text-sm text-amber-200" role="status">Your game library is full. Remove a saved game to make space.</p>}
            <button
              type="submit"
              disabled={!canStart}
              className="button button-primary min-h-11 w-full font-display font-semibold tracking-wide disabled:cursor-not-allowed disabled:opacity-45 md:w-auto md:min-w-44"
            >
              Start Game
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
