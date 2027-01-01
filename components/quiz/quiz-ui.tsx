import { cn } from "@/lib/utils";

// Shared pieces of the live quiz screens (lecturer host + student phone).

/** Kahoot-style answer colours + shapes, one per choice (A..F). */
export const CHOICE_TONES = [
  { bg: "bg-[#e21b3c]", ring: "ring-[#e21b3c]", text: "text-white", shape: "triangle", name: "Red" },
  { bg: "bg-[#1368ce]", ring: "ring-[#1368ce]", text: "text-white", shape: "diamond", name: "Blue" },
  { bg: "bg-[#c98a00]", ring: "ring-[#c98a00]", text: "text-white", shape: "circle", name: "Yellow" },
  { bg: "bg-[#26890c]", ring: "ring-[#26890c]", text: "text-white", shape: "square", name: "Green" },
  { bg: "bg-[#864cbf]", ring: "ring-[#864cbf]", text: "text-white", shape: "star", name: "Purple" },
  { bg: "bg-[#0a7f8c]", ring: "ring-[#0a7f8c]", text: "text-white", shape: "hexagon", name: "Teal" },
] as const;

/** True = blue diamond, False = red triangle (as in Kahoot). */
export const TRUE_FALSE_TONES = [CHOICE_TONES[1], CHOICE_TONES[0]] as const;

export type ChoiceShapeName = (typeof CHOICE_TONES)[number]["shape"];

const SHAPE_PATHS: Record<ChoiceShapeName, string> = {
  triangle: "M12 3 22 20H2Z",
  diamond: "M12 2 22 12 12 22 2 12Z",
  circle: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
  square: "M3 3h18v18H3Z",
  star: "M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7Z",
  hexagon: "M7 3h10l5 9-5 9H7l-5-9Z",
};

/** The white shape that marks a choice (triangle, diamond, circle, …). */
export function ChoiceShape({ shape, className }: { shape: ChoiceShapeName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-6 fill-current", className)}>
      <path d={SHAPE_PATHS[shape]} />
    </svg>
  );
}

/** Tone for choice `i` of a question (True/False use their own pair). */
export function toneFor(type: string, i: number) {
  return type === "TRUE_FALSE" ? TRUE_FALSE_TONES[i % 2] : CHOICE_TONES[i % CHOICE_TONES.length];
}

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
