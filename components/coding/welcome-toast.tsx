"use client";

import { useEffect, useState } from "react";
import { Rocket, Sparkles, Trophy } from "lucide-react";

const SHOW_MS = 5500;
const COLORS = ["#38bdf8", "#a78bfa", "#f472b6", "#facc15", "#34d399", "#fb923c", "#60a5fa", "#f87171"];

// Fixed (not Math.random) so server and client render the same pieces:
// spread round the circle by the golden angle, at varied distances, so the
// confetti bursts out of the centre and flies apart across the screen.
const PIECES = Array.from({ length: 90 }, (_, i) => {
  const angle = i * 2.39996; // golden angle (radians)
  const dist = 38 + ((i * 53) % 62); // 38–99 vmax
  const shape = i % 5;
  return {
    dx: `${(Math.cos(angle) * dist).toFixed(1)}vmax`,
    dy: `${(Math.sin(angle) * dist).toFixed(1)}vmax`,
    rot: `${(i * 137) % 720 - 360}deg`,
    delay: `${((i % 9) * 0.04).toFixed(2)}s`,
    dur: `${(2 + (i % 7) * 0.18).toFixed(2)}s`,
    color: COLORS[i % COLORS.length],
    w: shape === 0 ? 10 : shape === 1 ? 6 : 8,
    h: shape === 0 ? 10 : shape === 1 ? 16 : 8,
    round: shape === 0 || shape === 3 ? "9999px" : "2px",
  };
});
const EMOJI = ["🎉", "⭐", "✨", "🚀", "🏆", "💻", "🎊", "🌟"].flatMap((e, i) => [
  { e, a: i * 0.785 + 0.3, d: 34 },
  { e, a: i * 0.785 + 0.7, d: 46 },
]);

// Shown in the middle of the screen when a student enters a coding
// assignment: a confetti burst, a "Congratulations" card that counts the
// coding assignments they've already handed in, then it fades away.
// Click anywhere to close it early.
export function WelcomeToast({ firstName, submittedBefore }: { firstName: string; submittedBefore: number }) {
  const [phase, setPhase] = useState<"in" | "leaving" | "gone">("in");

  useEffect(() => {
    const t = setTimeout(() => setPhase("leaving"), SHOW_MS);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(() => setPhase("gone"), 550);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;

  const first = submittedBefore === 0;

  return (
    <div
      className="sams-celebrate fixed inset-0 z-[70] flex items-center justify-center overflow-hidden px-4"
      data-leaving={phase === "leaving"}
      role="status"
      aria-live="polite"
      onClick={() => setPhase("leaving")}
    >
      <div className="sams-celebrate-backdrop absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(76,29,149,0.55),rgba(2,6,23,0.82))] backdrop-blur-[3px]" />
      <div className="sams-celebrate-rays pointer-events-none absolute top-1/2 left-1/2 size-[140vmax] -translate-x-1/2 -translate-y-1/2" />
      <div className="sams-celebrate-ring pointer-events-none absolute top-1/2 left-1/2 -mt-40 -ml-40 size-80 rounded-full border-4 border-white/70" />
      <div className="sams-celebrate-ring pointer-events-none absolute top-1/2 left-1/2 -mt-40 -ml-40 size-80 rounded-full border-2 border-fuchsia-300/70 [animation-delay:0.25s]" />

      {PIECES.map((p, i) => (
        <span
          key={i}
          className="sams-burst pointer-events-none"
          style={
            {
              width: p.w,
              height: p.h,
              background: p.color,
              borderRadius: p.round,
              "--dx": p.dx,
              "--dy": p.dy,
              "--rot": p.rot,
              "--delay": p.delay,
              "--dur": p.dur,
            } as React.CSSProperties
          }
        />
      ))}
      {EMOJI.map((m, i) => (
        <span
          key={`e${i}`}
          className="sams-burst pointer-events-none text-2xl"
          style={
            {
              "--dx": `${(Math.cos(m.a) * m.d).toFixed(1)}vmin`,
              "--dy": `${(Math.sin(m.a) * m.d).toFixed(1)}vmin`,
              "--rot": `${(i % 2 ? 1 : -1) * 40}deg`,
              "--delay": `${0.1 + (i % 4) * 0.05}s`,
              "--dur": "2.6s",
            } as React.CSSProperties
          }
        >
          {m.e}
        </span>
      ))}

      <div
        className="sams-celebrate-card relative w-full max-w-md rounded-[28px] bg-gradient-to-br from-sky-400 via-violet-500 to-fuchsia-500 p-[2px] shadow-[0_0_80px_-10px_rgba(168,85,247,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative overflow-hidden rounded-[26px] bg-[#14121c] px-7 pt-9 pb-7 text-center">
          <div className="pointer-events-none absolute -top-24 left-1/2 size-56 -translate-x-1/2 rounded-full bg-violet-500/30 blur-3xl" />
          <div className="sams-celebrate-trophy relative mx-auto flex size-20 items-center justify-center rounded-3xl bg-gradient-to-br from-amber-300 via-amber-400 to-orange-500 shadow-[0_12px_40px_-6px_rgba(251,146,60,0.7)] ring-4 ring-amber-200/30">
            <Trophy className="size-11 text-white drop-shadow" />
            <Sparkles className="absolute -top-2 -right-2 size-6 text-yellow-200" />
          </div>

          <p className="sams-pop-in relative mt-5 text-xs font-semibold tracking-[0.25em] text-violet-300 uppercase [animation-delay:0.5s]">
            {first ? "Welcome, coder" : "Welcome back"}
          </p>
          <h2 className="sams-shine relative mt-1 bg-gradient-to-r from-white via-sky-200 via-50% to-fuchsia-200 bg-clip-text text-3xl font-extrabold text-transparent sm:text-4xl">
            Congratulations!
          </h2>
          <p className="relative mt-1 text-lg font-semibold text-white">{firstName} 🎉</p>

          {first ? (
            <p className="sams-pop-in relative mt-4 text-sm leading-relaxed text-slate-300 [animation-delay:0.7s]">
              This is your <span className="font-semibold text-white">first coding assignment</span> — we&apos;re so
              excited to see what you build!
            </p>
          ) : (
            <div className="sams-pop-in relative mt-4 [animation-delay:0.7s]">
              <div className="mx-auto inline-flex items-center gap-2.5 text-left rounded-2xl border border-white/10 bg-white/5 px-5 py-2.5">
                <span className="bg-gradient-to-b from-emerald-200 to-emerald-400 bg-clip-text text-4xl font-black text-transparent">
                  {submittedBefore}
                </span>
                <span className="text-sm text-slate-300">
                  coding assignment{submittedBefore === 1 ? "" : "s"} submitted
                </span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                We&apos;re so excited — keep moving forward!
              </p>
            </div>
          )}

          <p className="sams-pop-in relative mt-4 inline-flex items-center gap-1.5 rounded-full bg-sky-400/10 px-3 py-1 text-xs font-medium text-sky-300 [animation-delay:0.9s]">
            <Rocket className="size-3.5" /> Keep going — you&apos;ve got this!
          </p>

          <button
            type="button"
            onClick={() => setPhase("leaving")}
            className="relative mt-5 block w-full rounded-xl bg-gradient-to-r from-sky-500 to-violet-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition-transform hover:scale-[1.02] active:scale-95"
          >
            Let&apos;s code 🚀
          </button>

          <div
            className="sams-celebrate-bar absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-sky-400 via-violet-400 to-fuchsia-400"
            style={{ animationDuration: `${SHOW_MS}ms` }}
          />
        </div>
      </div>
    </div>
  );
}
