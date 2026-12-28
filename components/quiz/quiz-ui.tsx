import { cn } from "@/lib/utils";

// Shared pieces of the live quiz screens (lecturer host + student phone).

export const CHOICE_TONES = [
  { bg: "bg-[#294898]", ring: "ring-[#294898]", text: "text-white" },
  { bg: "bg-[#0f8a6a]", ring: "ring-[#0f8a6a]", text: "text-white" },
  { bg: "bg-[#c2410c]", ring: "ring-[#c2410c]", text: "text-white" },
  { bg: "bg-[#7c3aed]", ring: "ring-[#7c3aed]", text: "text-white" },
  { bg: "bg-[#0e7490]", ring: "ring-[#0e7490]", text: "text-white" },
  { bg: "bg-[#be185d]", ring: "ring-[#be185d]", text: "text-white" },
] as const;

export const LETTERS = ["A", "B", "C", "D", "E", "F"];

/** Circular countdown. `remainingMs` / `totalMs`. */
export function TimerRing({
  remainingMs,
  totalMs,
  size = 96,
  className,
}: {
  remainingMs: number;
  totalMs: number;
  size?: number;
  className?: string;
}) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const frac = totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const secs = Math.ceil(remainingMs / 1000);
  const urgent = secs <= 5;
  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="white" stroke="#e5eaf5" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={urgent ? "#dc2626" : "#294898"}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: "stroke-dashoffset 0.25s linear, stroke 0.3s" }}
        />
      </svg>
      <span
        className={cn(
          "absolute inset-0 flex items-center justify-center font-[family-name:var(--font-display)] font-bold tabular-nums",
          urgent ? "text-red-600" : "text-[#1d3578]"
        )}
        style={{ fontSize: size * 0.34 }}
      >
        {secs}
      </span>
    </div>
  );
}

export interface PodiumEntry {
  name: string;
  emoji: string;
  points: number;
  rank: number;
}

/** 2nd · 1st · 3rd columns rising in turn. */
export function Podium({ entries, compact = false }: { entries: PodiumEntry[]; compact?: boolean }) {
  const slots = [entries[1], entries[0], entries[2]];
  const heights = compact ? ["h-20", "h-28", "h-14"] : ["h-32", "h-48", "h-24"];
  const delays = ["0.5s", "1.1s", "0s"];
  const medals = ["🥈", "🥇", "🥉"];
  return (
    <div className="mx-auto flex w-full max-w-2xl items-end justify-center gap-2 sm:gap-4">
      {slots.map((e, i) => (
        <div key={i} className="flex flex-1 flex-col items-center">
          {e ? (
            <div className="quiz-rise flex flex-col items-center" style={{ animationDelay: delays[i] }}>
              <span className={cn("quiz-bob leading-none", compact ? "text-4xl" : "text-6xl sm:text-7xl")}>{e.emoji}</span>
              <span className={cn("mt-2 max-w-full truncate text-center font-semibold text-[#1d3578]", compact ? "text-xs" : "text-sm sm:text-base")}>
                {e.name}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">{e.points.toLocaleString()} pts</span>
            </div>
          ) : (
            <div className="h-6" />
          )}
          <div
            className={cn(
              "quiz-rise mt-2 flex w-full items-start justify-center rounded-t-xl pt-2",
              heights[i],
              i === 1 ? "bg-[#294898]" : i === 0 ? "bg-[#4f6fbe]" : "bg-[#8ea3d6]"
            )}
            style={{ animationDelay: delays[i] }}
          >
            <span className={compact ? "text-2xl" : "text-4xl"}>{e ? medals[i] : ""}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A few emoji drifting up the screen for the final podium. */
export function EmojiShower({ emojis, contained = false }: { emojis: string[]; contained?: boolean }) {
  const pool = emojis.length ? emojis : ["🎉"];
  const items = Array.from({ length: 22 }, (_, i) => ({
    e: i % 3 === 0 ? "🎉" : pool[i % pool.length],
    left: (i * 37) % 100,
    delay: (i * 0.41) % 5,
    dur: 5 + ((i * 7) % 4),
    size: 18 + ((i * 11) % 22),
  }));
  return (
    <div aria-hidden className={cn("pointer-events-none inset-0 z-0 overflow-hidden", contained ? "absolute" : "fixed")}>
      {items.map((it, i) => (
        <span
          key={i}
          className="quiz-float absolute bottom-[-10%]"
          style={{ left: `${it.left}%`, animationDelay: `${it.delay}s`, animationDuration: `${it.dur}s`, fontSize: it.size }}
        >
          {it.e}
        </span>
      ))}
    </div>
  );
}
