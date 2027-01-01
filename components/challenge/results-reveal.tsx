"use client";

import { Trophy, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface RevealClass {
  className: string;
  total: number;
  percent: number;
  rank: number;
}

// Ranks classes by points (ties share a rank), best first.
export function rankClasses(list: { className: string; total: number }[], maxScore: number): RevealClass[] {
  const sorted = [...list].sort((a, b) => b.total - a.total || a.className.localeCompare(b.className));
  let rank = 0;
  let last: number | null = null;
  return sorted.map((c, i) => {
    if (c.total !== last) rank = i + 1;
    last = c.total;
    return {
      className: c.className,
      total: c.total,
      percent: maxScore > 0 ? Math.round((c.total / maxScore) * 1000) / 10 : 0,
      rank,
    };
  });
}

const MEDAL: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
const PODIUM_ORDER = [2, 1, 3]; // 2nd on the left, 1st in the middle, 3rd on the right
const PODIUM_HEIGHT: Record<number, string> = { 1: "h-44 sm:h-56", 2: "h-32 sm:h-40", 3: "h-24 sm:h-32" };
const PODIUM_COLOR: Record<number, string> = {
  1: "from-amber-300 to-amber-500 text-amber-950",
  2: "from-slate-200 to-slate-400 text-slate-900",
  3: "from-orange-300 to-orange-500 text-orange-950",
};
const CONFETTI_COLORS = ["#73e89c", "#294898", "#fbbf24", "#f472b6", "#60a5fa", "#f97316"];

// Full-screen results: a podium for the top three (with confetti and a
// congratulation for the winners) and every class below it. Used by the
// contestants' page and the hall's live screen.
export function ResultsReveal({
  title,
  maxScore,
  classes,
  highlight,
  onClose,
  closeLabel = "Close",
  className,
}: {
  title: string;
  maxScore: number;
  classes: RevealClass[];
  // The viewer's own class, to point it out.
  highlight?: string | null;
  onClose?: () => void;
  closeLabel?: string;
  className?: string;
}) {
  const winners = classes.filter((c) => c.rank === 1);
  const podium = PODIUM_ORDER.map((r) => classes.find((c) => c.rank === r) ?? null);
  const mine = highlight ? classes.find((c) => c.className === highlight) : undefined;

  return (
    <div
      className={cn(
        "fixed inset-0 z-[80] flex flex-col overflow-y-auto bg-[radial-gradient(ellipse_at_top,#294898_0%,#13255a_55%,#0b1530_100%)] text-white",
        className
      )}
      role="dialog"
      aria-label="Results"
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        {Array.from({ length: 48 }, (_, i) => (
          <span
            key={i}
            className="sams-confetti"
            style={{
              left: `${(i * 37) % 100}%`,
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              animationDelay: `${(i % 12) * 0.35}s`,
              animationDuration: `${4 + (i % 5) * 0.7}s`,
              width: i % 3 === 0 ? 8 : 6,
              height: i % 3 === 0 ? 14 : 10,
            }}
          />
        ))}
      </div>

      <div className="relative mx-auto flex w-full max-w-4xl flex-1 flex-col items-center px-4 py-8 sm:py-12">
        {onClose && (
          <button
            onClick={onClose}
            className="absolute top-4 right-4 flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
          >
            <X className="size-4" /> {closeLabel}
          </button>
        )}
        <p className="flex items-center gap-2 text-sm font-medium text-white/70">
          <Trophy className="size-4 text-amber-300" /> Results · {title}
        </p>
        <h2 className="sams-reveal-in mt-3 text-center font-[family-name:var(--font-display)] text-3xl font-bold sm:text-5xl">
          {winners.length > 0 ? (
            <>
              Congratulations, {winners.map((w) => w.className).join(" & ")}! 🎉
            </>
          ) : (
            "Results"
          )}
        </h2>
        {winners.length > 0 && (
          <p className="mt-2 text-center text-white/75">
            {winners.length > 1 ? "Joint winners" : "Winner"} with {winners[0].percent}% ({winners[0].total} / {maxScore})
          </p>
        )}
        {mine && (
          <p className="mt-4 rounded-full bg-white/10 px-4 py-1.5 text-sm">
            Your class <b>{mine.className}</b>: {ordinal(mine.rank)} place · {mine.percent}%
          </p>
        )}

        <div className="mt-10 flex w-full items-end justify-center gap-3 sm:gap-5">
          {podium.map((c, i) =>
            c ? (
              <div
                key={c.className}
                className="sams-podium-in flex w-1/3 max-w-52 flex-col items-center"
                style={{ animationDelay: `${[0.5, 0.15, 0.85][i]}s` }}
              >
                <span className={cn("text-4xl sm:text-5xl", c.rank === 1 && "sams-medal-bounce")}>{MEDAL[c.rank]}</span>
                <p className="mt-2 line-clamp-2 text-center text-sm font-semibold sm:text-base">{c.className}</p>
                <p className="text-2xl font-bold tabular-nums sm:text-3xl">{c.percent}%</p>
                <p className="text-xs text-white/60 tabular-nums">
                  {c.total} / {maxScore}
                </p>
                <div
                  className={cn(
                    "mt-3 flex w-full items-start justify-center rounded-t-xl bg-gradient-to-b pt-3 text-3xl font-black shadow-2xl",
                    PODIUM_HEIGHT[c.rank],
                    PODIUM_COLOR[c.rank],
                    highlight === c.className && "ring-4 ring-[#73e89c]"
                  )}
                >
                  {c.rank}
                </div>
              </div>
            ) : (
              <div key={`empty-${i}`} className="w-1/3 max-w-52" />
            )
          )}
        </div>

        <ol className="mt-8 w-full max-w-2xl divide-y divide-white/10 overflow-hidden rounded-2xl bg-white/10 backdrop-blur">
          {classes.map((c) => (
            <li
              key={c.className}
              className={cn("flex items-center gap-3 px-4 py-3", highlight === c.className && "bg-[#73e89c]/20")}
            >
              <span className="w-8 text-center text-lg">{MEDAL[c.rank] ?? c.rank}</span>
              <span className="flex-1 font-medium">{c.className}</span>
              <span className="hidden h-2 w-32 overflow-hidden rounded-full bg-white/15 sm:block">
                <span className="block h-full rounded-full bg-[#73e89c]" style={{ width: `${Math.min(100, c.percent)}%` }} />
              </span>
              <span className="w-24 text-right tabular-nums">
                <span className="block font-bold">{c.percent}%</span>
                <span className="block text-xs text-white/60">
                  {c.total} / {maxScore}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}
