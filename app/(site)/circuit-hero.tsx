"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FlaskConical, LibraryBig, PartyPopper, Wrench, type LucideIcon } from "lucide-react";

// The home hero's centrepiece: a printed circuit board. The FECT chip sits in
// the middle; copper traces run to four modules, each a real link. Traces
// draw in once on load, then signals keep travelling along them. With
// reduced motion the board is drawn still and no signals move.

type Module = {
  key: string;
  label: string;
  sub: string;
  href: string;
  icon: LucideIcon;
  trace: string; // SVG path from a chip pin to the module
  pos: { left: string; top: string };
};

const MODULES: Module[] = [
  { key: "labs", label: "Virtual Labs", sub: "Four labs, open 24/7", href: "/labs", icon: FlaskConical, trace: "M210 225 H140 V128", pos: { left: "18%", top: "17%" } },
  { key: "events", label: "Events", sub: "Sports, expo, culture", href: "/events", icon: PartyPopper, trace: "M315 190 V110 H362", pos: { left: "82%", top: "21%" } },
  { key: "research", label: "Research", sub: "Theses, papers, datasets", href: "/research", icon: LibraryBig, trace: "M245 330 V430 H198", pos: { left: "18%", top: "83%" } },
  { key: "tools", label: "Tools", sub: "SAMS apps and AI", href: "/tools", icon: Wrench, trace: "M350 295 H420 V385", pos: { left: "82%", top: "81%" } },
];

// Extra copper that makes it read as a board, not a diagram.
const DECOR = [
  "M210 270 H60 V250",
  "M280 330 V500",
  "M350 240 H525",
  "M265 190 V24 H332",
  "M332 330 V372 H372",
  "M210 300 H118 V340",
  "M350 205 H392 V160",
];
const VIAS: [number, number][] = [
  [60, 250], [280, 500], [525, 240], [332, 24], [372, 372], [118, 340], [392, 160],
];

export function CircuitHero() {
  const [hover, setHover] = useState<string | null>(null);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the user's motion setting once
    setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  return (
    <div className="relative mx-auto aspect-[56/52] w-full max-w-[560px]">
      <svg viewBox="0 0 560 520" className="absolute inset-0 size-full" aria-hidden>
        {/* board outline */}
        <rect x="8" y="8" width="544" height="504" rx="22" className="fill-white/60 stroke-[#d6e0ee]" strokeWidth="1.5" />

        {DECOR.map((d, i) => (
          <path key={d} d={d} className="site-trace" style={{ animationDelay: `${300 + i * 60}ms` }} fill="none" stroke="#c9d6ea" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {VIAS.map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill="#fff" stroke="#c9d6ea" strokeWidth="2" />
        ))}

        {MODULES.map((m, i) => (
          <path
            key={m.key}
            id={`trace-${m.key}`}
            d={m.trace}
            className="site-trace transition-[stroke,stroke-width] duration-300"
            style={{ animationDelay: `${i * 140}ms` }}
            fill="none"
            stroke={hover === m.key ? "#2fa866" : "#204788"}
            strokeWidth={hover === m.key ? 3.5 : 2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {/* chip pins */}
        {Array.from({ length: 8 }, (_, i) => 224 + i * 16).map((p) => (
          <g key={p} stroke="#204788" strokeWidth="2" strokeLinecap="round">
            <line x1={p} y1="182" x2={p} y2="190" />
            <line x1={p} y1="330" x2={p} y2="338" />
            <line x1="202" y1={p - 20} x2="210" y2={p - 20} />
            <line x1="350" y1={p - 20} x2="358" y2={p - 20} />
          </g>
        ))}
        {/* chip */}
        <rect x="210" y="190" width="140" height="140" rx="16" fill="#163563" />
        <rect x="222" y="202" width="116" height="116" rx="10" fill="none" stroke="#2c4f8a" strokeWidth="1.5" />
        <circle cx="232" cy="212" r="3.5" fill="#73e89c" />
        <text x="280" y="268" textAnchor="middle" className="fill-white font-[family-name:var(--font-display)] text-[30px] font-bold tracking-tight">
          FECT
        </text>
        <text x="280" y="292" textAnchor="middle" className="fill-[#9fb6dc] text-[11px] font-medium">
          Mogadishu
        </text>

        {/* signals */}
        {motion &&
          MODULES.map((m, i) => (
            <circle key={m.key} r="4.5" fill="#73e89c" className="drop-shadow-[0_0_6px_rgba(115,232,156,0.9)]">
              <animateMotion dur={`${2.6 + i * 0.35}s`} begin={`${1.4 + i * 0.5}s`} repeatCount="indefinite" keyPoints="1;0" keyTimes="0;1" calcMode="linear">
                <mpath href={`#trace-${m.key}`} />
              </animateMotion>
            </circle>
          ))}
      </svg>

      {MODULES.map((m, i) => (
        <Link
          key={m.key}
          href={m.href}
          onMouseEnter={() => setHover(m.key)}
          onMouseLeave={() => setHover(null)}
          onFocus={() => setHover(m.key)}
          onBlur={() => setHover(null)}
          style={{ left: m.pos.left, top: m.pos.top, animationDelay: `${700 + i * 140}ms` }}
          className="site-module group absolute w-[38%] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#204788] bg-white px-3 py-2.5 shadow-[0_3px_0_0_#163563] transition-all duration-200 hover:-translate-y-[calc(50%+3px)] hover:border-[#2fa866] hover:shadow-[0_6px_0_0_#2fa866] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50 sm:px-4 sm:py-3"
        >
          <span className="flex items-center gap-2.5">
            <m.icon className="size-4 shrink-0 text-[#204788] transition-colors group-hover:text-[#2fa866] sm:size-5" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-[#163563] sm:text-sm">{m.label}</span>
              <span className="hidden truncate text-[11px] text-slate-500 sm:block">{m.sub}</span>
            </span>
          </span>
        </Link>
      ))}
    </div>
  );
}
