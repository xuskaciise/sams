"use client";

import { useEffect, useState } from "react";

// Cycles through words with a slide-and-blur transition. The widest word
// reserves the space so the headline never jumps.
export function RotatingWord({ words, interval = 2400 }: { words: string[]; interval?: number }) {
  const [i, setI] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(id);
  }, [words.length, interval]);

  const widest = words.reduce((a, b) => (b.length > a.length ? b : a), "");

  return (
    <span className="relative inline-grid align-bottom">
      <span className="invisible col-start-1 row-start-1">{widest}</span>
      {words.map((w, n) => (
        <span
          key={w}
          aria-hidden={n !== i}
          className={`site-gradient-text col-start-1 row-start-1 transition-all duration-700 ease-[cubic-bezier(0.2,0.7,0.2,1)] ${
            n === i
              ? "translate-y-0 opacity-100 blur-0"
              : n === (i - 1 + words.length) % words.length
                ? "-translate-y-6 opacity-0 blur-sm"
                : "translate-y-6 opacity-0 blur-sm"
          }`}
        >
          {w}
        </span>
      ))}
    </span>
  );
}
