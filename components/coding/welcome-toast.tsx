"use client";

import { useEffect, useState } from "react";
import { Rocket, Trophy, X } from "lucide-react";

const SHOW_MS = 7000;
const COLORS = ["#38bdf8", "#a78bfa", "#f472b6", "#facc15", "#34d399", "#fb923c"];
// Fixed (not random) so server and client render the same pieces.
const CONFETTI = Array.from({ length: 18 }, (_, i) => ({
  left: `${4 + i * 5.3}%`,
  dx: `${((i * 37) % 80) - 40}px`,
  rot: `${(i * 97) % 540}deg`,
  delay: `${(i % 6) * 0.08}s`,
  color: COLORS[i % COLORS.length],
}));

// Shown at the bottom of the editor when a student enters a coding
// assignment: congratulates them, counts the coding assignments they've
// already handed in, then slides away on its own.
export function WelcomeToast({ firstName, submittedBefore }: { firstName: string; submittedBefore: number }) {
  const [phase, setPhase] = useState<"in" | "leaving" | "gone">("in");

  useEffect(() => {
    const leave = setTimeout(() => setPhase("leaving"), SHOW_MS);
    return () => clearTimeout(leave);
  }, []);
  useEffect(() => {
    if (phase !== "leaving") return;
    const t = setTimeout(() => setPhase("gone"), 450);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;

  const message =
    submittedBefore === 0
      ? "Welcome to your first coding assignment — we're so excited to see what you build!"
      : `You've already submitted ${submittedBefore} coding assignment${submittedBefore === 1 ? "" : "s"}. We're so excited — keep moving forward!`;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[60] flex justify-center px-4" role="status" aria-live="polite">
      <div
        data-leaving={phase === "leaving"}
        className="sams-welcome pointer-events-auto relative w-full max-w-md overflow-hidden rounded-2xl bg-gradient-to-r from-sky-500 via-violet-500 to-fuchsia-500 p-[1.5px] shadow-[0_24px_60px_-12px_rgba(124,58,237,0.55)]"
      >
        <div className="relative overflow-hidden rounded-[15px] bg-[#17171c]/95 px-4 py-3.5 backdrop-blur">
          {CONFETTI.map((c, i) => (
            <span
              key={i}
              className="sams-confetti"
              style={
                {
                  left: c.left,
                  top: "100%",
                  background: c.color,
                  animationDelay: c.delay,
                  "--dx": c.dx,
                  "--rot": c.rot,
                } as React.CSSProperties
              }
            />
          ))}
          <div className="relative flex items-start gap-3">
            <div className="sams-welcome-trophy flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 to-orange-500 shadow-lg shadow-orange-500/30">
              <Trophy className="size-6 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="sams-shine bg-gradient-to-r from-white via-sky-200 to-white bg-clip-text text-base font-bold text-transparent">
                Congratulations, {firstName}! 🎉
              </p>
              <p className="mt-0.5 text-[13px] leading-snug text-slate-300">{message}</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-sky-300">
                <Rocket className="size-3.5" /> Keep going — you&apos;ve got this!
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPhase("leaving")}
              className="rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-white"
              title="Close"
            >
              <X className="size-4" />
            </button>
          </div>
          <div
            className="sams-welcome-bar absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-sky-400 via-violet-400 to-fuchsia-400"
            style={{ animationDuration: `${SHOW_MS}ms` }}
          />
        </div>
      </div>
    </div>
  );
}
