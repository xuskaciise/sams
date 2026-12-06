"use client";

import { useEffect, useState } from "react";

function parts(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(s / 86400),
    hours: Math.floor((s % 86400) / 3600),
    minutes: Math.floor((s % 3600) / 60),
    seconds: s % 60,
  };
}

export function Countdown({
  startsAt,
  endsAt,
  accent,
  accentText,
}: {
  startsAt: string;
  endsAt: string | null;
  accent: string;
  accentText: string;
}) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // First tick deferred to a timeout (not a synchronous setState) so the
    // server/first client render match — the clock only exists client-side.
    const first = setTimeout(() => setNow(Date.now()), 0);
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);

  if (now === null) return <div className="h-[92px]" />;
  const start = new Date(startsAt).getTime();
  const end = endsAt ? new Date(endsAt).getTime() : start + 6 * 3600 * 1000;

  if (now >= start && now < end) {
    return (
      <div
        className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold shadow-lg"
        style={{ background: accent, color: accentText }}
      >
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-current" />
        </span>
        Happening now
      </div>
    );
  }
  if (now >= end) {
    return (
      <div className="inline-flex rounded-full bg-white/15 px-5 py-2.5 text-sm font-semibold backdrop-blur">
        Thank you for joining us
      </div>
    );
  }

  const p = parts(start - now);
  const cells: [number, string][] = [
    [p.days, "Maalmood"],
    [p.hours, "Saacadood"],
    [p.minutes, "Daqiiqo"],
    [p.seconds, "Ilbiriqsi"],
  ];
  return (
    <div className="flex gap-2 sm:gap-3">
      {cells.map(([v, label]) => (
        <div
          key={label}
          className="flex w-[70px] flex-col items-center rounded-2xl border border-white/20 bg-white/10 py-3 backdrop-blur-md sm:w-[84px]"
        >
          <span className="font-mono text-2xl font-bold tabular-nums sm:text-3xl">
            {String(v).padStart(2, "0")}
          </span>
          <span className="mt-0.5 text-[10px] tracking-wider uppercase opacity-75">{label}</span>
        </div>
      ))}
    </div>
  );
}
