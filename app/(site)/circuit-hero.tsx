"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FlaskConical, LibraryBig, PartyPopper, Wrench, type LucideIcon } from "lucide-react";

// The home hero's centrepiece: a wide printed circuit board under the
// headline. The FECT chip sits in the middle; copper traces run to four
// modules, each a real link. Traces draw in once on load, then signals keep
// travelling along them. Reduced motion: drawn still, no signals. On phones
// the board is replaced by a plain 2x2 list of the same four links.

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
  { key: "labs", label: "Virtual Labs", sub: "Four labs, open 24/7", href: "/labs", icon: FlaskConical, trace: "M430 168 H330 V100 H238", pos: { left: "13%", top: "25%" } },
  { key: "research", label: "Research", sub: "Theses, papers, datasets", href: "/research", icon: LibraryBig, trace: "M430 232 H330 V300 H238", pos: { left: "13%", top: "75%" } },
  { key: "events", label: "Events", sub: "Sports, expo, culture", href: "/events", icon: PartyPopper, trace: "M570 168 H670 V100 H762", pos: { left: "87%", top: "25%" } },
  { key: "tools", label: "Tools", sub: "SAMS apps and AI", href: "/tools", icon: Wrench, trace: "M570 232 H670 V300 H762", pos: { left: "87%", top: "75%" } },
];

// Extra copper so it reads as a board, not a diagram.
const DECOR = [
  "M476 130 V44 H392",
  "M524 130 V22",
  "M476 270 V368 H604",
  "M540 270 V352",
  "M430 200 H372 V246",
  "M570 200 H628 V154",
  "M330 100 V36 H262",
  "M670 300 V366 H748",
  "M330 300 V372",
  "M670 100 V30",
];
const VIAS: [number, number][] = [
  [392, 44], [524, 22], [604, 368], [540, 352], [372, 246], [628, 154], [262, 36], [748, 366], [330, 372], [670, 30],
];

export function CircuitHero() {
  const [hover, setHover] = useState<string | null>(null);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the user's motion setting once
    setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  return (
    <>
      <div className="relative mx-auto hidden aspect-[1000/400] w-full max-w-5xl sm:block">
        <svg viewBox="0 0 1000 400" className="absolute inset-0 size-full" aria-hidden>
          <rect x="4" y="4" width="992" height="392" rx="26" className="fill-white/70 stroke-[#d4dcef]" strokeWidth="1.5" />

          {DECOR.map((d, i) => (
            <path key={d} d={d} className="site-trace" style={{ animationDelay: `${300 + i * 50}ms` }} fill="none" stroke="#c7d2ec" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {VIAS.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill="#fff" stroke="#c7d2ec" strokeWidth="2" />
          ))}

          {MODULES.map((m, i) => (
            <path
              key={m.key}
              id={`trace-${m.key}`}
              d={m.trace}
              className="site-trace transition-[stroke,stroke-width] duration-300"
              style={{ animationDelay: `${i * 120}ms` }}
              fill="none"
              stroke={hover === m.key ? "#2fa866" : "#294898"}
              strokeWidth={hover === m.key ? 3.5 : 2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* chip pins */}
          {Array.from({ length: 8 }, (_, i) => i).map((i) => {
            const x = 444 + i * 16;
            const y = 144 + i * 16;
            return (
              <g key={i} stroke="#294898" strokeWidth="2" strokeLinecap="round">
                <line x1={x} y1="122" x2={x} y2="130" />
                <line x1={x} y1="270" x2={x} y2="278" />
                <line x1="422" y1={y} x2="430" y2={y} />
                <line x1="570" y1={y} x2="578" y2={y} />
              </g>
            );
          })}
          <rect x="430" y="130" width="140" height="140" rx="16" fill="#294898" />
          <rect x="442" y="142" width="116" height="116" rx="10" fill="none" stroke="#5574c0" strokeWidth="1.5" />
          <circle cx="452" cy="152" r="3.5" fill="#73e89c" />
          <text x="500" y="208" textAnchor="middle" className="fill-white font-[family-name:var(--font-display)] text-[30px] font-bold tracking-tight">
            FECT
          </text>
          <text x="500" y="232" textAnchor="middle" className="fill-[#c3d0ef] text-[11px] font-medium">
            Mogadishu
          </text>

          {motion &&
            MODULES.map((m, i) => (
              <circle key={m.key} r="4.5" fill="#73e89c" className="drop-shadow-[0_0_6px_rgba(115,232,156,0.9)]">
                <animateMotion dur={`${2.4 + i * 0.35}s`} begin={`${1.3 + i * 0.45}s`} repeatCount="indefinite" keyPoints="1;0" keyTimes="0;1" calcMode="linear">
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
            style={{ left: m.pos.left, top: m.pos.top, animationDelay: `${650 + i * 120}ms` }}
            className="site-module group absolute w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-[#294898] bg-white px-3.5 py-3 text-left shadow-[0_3px_0_0_#1d3578] transition-all duration-200 hover:-translate-y-[calc(50%+3px)] hover:border-[#2fa866] hover:shadow-[0_6px_0_0_#2fa866] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
          >
            <ModuleBody m={m} />
          </Link>
        ))}
      </div>

      {/* phones */}
      <div className="mx-auto grid max-w-sm grid-cols-2 gap-3 sm:hidden">
        {MODULES.map((m) => (
          <Link
            key={m.key}
            href={m.href}
            className="rounded-xl border-2 border-[#294898] bg-white px-3 py-3 text-left shadow-[0_3px_0_0_#1d3578] active:translate-y-0.5"
          >
            <ModuleBody m={m} />
          </Link>
        ))}
      </div>
    </>
  );
}

function ModuleBody({ m }: { m: Module }) {
  return (
    <span className="flex items-center gap-2.5">
      <m.icon className="size-5 shrink-0 text-[#294898] transition-colors group-hover:text-[#2fa866]" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-[#1d3578]">{m.label}</span>
        <span className="block truncate text-[11px] text-slate-500">{m.sub}</span>
      </span>
    </span>
  );
}
