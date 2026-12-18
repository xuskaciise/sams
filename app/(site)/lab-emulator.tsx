"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Brain, Code2, Network, ShieldCheck, type LucideIcon } from "lucide-react";

// Home hero: a live-looking virtual lab window. It cycles through the four
// labs (Networking, Programming, Cybersecurity, AI) — each with its own
// picture on the left and a terminal typing its session on the right.
// Pure decoration: nothing here runs real code. Pauses on hover; with
// reduced motion every line is shown at once and it doesn't auto-switch.

type Line = { text: string; tone?: "cmd" | "ok" | "warn" | "dim" };
type Lab = {
  key: string;
  label: string;
  icon: LucideIcon;
  url: string;
  status: string;
  lines: Line[];
};

const LABS: Lab[] = [
  {
    key: "networking",
    label: "Networking",
    icon: Network,
    url: "fect.siu.edu.so/labs/networking",
    status: "Topology running · 7 devices",
    lines: [
      { text: "R1# show ip interface brief", tone: "cmd" },
      { text: "Gi0/0  192.168.1.1   up    up", tone: "dim" },
      { text: "Gi0/1  10.0.0.1      up    up", tone: "dim" },
      { text: "PC1> ping 10.0.0.20", tone: "cmd" },
      { text: "Reply from 10.0.0.20: time=2ms TTL=63", tone: "ok" },
      { text: "Reply from 10.0.0.20: time=1ms TTL=63", tone: "ok" },
      { text: "4 sent, 4 received, 0% loss", tone: "ok" },
    ],
  },
  {
    key: "programming",
    label: "Programming",
    icon: Code2,
    url: "fect.siu.edu.so/labs/programming",
    status: "Python 3.12 · autosaved",
    lines: [
      { text: "$ python grades.py", tone: "cmd" },
      { text: "Reading 32 students…", tone: "dim" },
      { text: "Average   71.4", tone: "ok" },
      { text: "Highest   96.0  (Amina)", tone: "ok" },
      { text: "$ pytest -q", tone: "cmd" },
      { text: "....... 7 passed in 0.18s", tone: "ok" },
    ],
  },
  {
    key: "cybersecurity",
    label: "Cybersecurity",
    icon: ShieldCheck,
    url: "fect.siu.edu.so/labs/cybersecurity",
    status: "Isolated sandbox · safe to attack",
    lines: [
      { text: "$ nmap -sV 10.10.0.5", tone: "cmd" },
      { text: "22/tcp   open  ssh     OpenSSH 8.9", tone: "dim" },
      { text: "80/tcp   open  http    nginx 1.24", tone: "dim" },
      { text: "3306/tcp open  mysql   8.0", tone: "dim" },
      { text: "[!] ssh allows password login", tone: "warn" },
      { text: "[+] report saved: scan-10.10.0.5.md", tone: "ok" },
    ],
  },
  {
    key: "ai",
    label: "AI Lab",
    icon: Brain,
    url: "fect.siu.edu.so/labs/ai",
    status: "Notebook · GPU attached",
    lines: [
      { text: "$ python train.py --epochs 5", tone: "cmd" },
      { text: "epoch 1/5  loss 0.92  acc 0.61", tone: "dim" },
      { text: "epoch 2/5  loss 0.54  acc 0.79", tone: "dim" },
      { text: "epoch 3/5  loss 0.31  acc 0.88", tone: "dim" },
      { text: "epoch 5/5  loss 0.12  acc 0.96", tone: "ok" },
      { text: "model saved → crop-disease.pt", tone: "ok" },
    ],
  },
];

const TONE: Record<NonNullable<Line["tone"]>, string> = {
  cmd: "text-[#1d3578] font-semibold",
  ok: "text-[#1f8f52]",
  warn: "text-amber-600",
  dim: "text-slate-500",
};

const STEP_MS = 420;

export function LabEmulator() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const lab = LABS[active];

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setTimeout(
      () => setActive((i) => (i + 1) % LABS.length),
      lab.lines.length * STEP_MS + 3600,
    );
    return () => window.clearTimeout(t);
  }, [active, paused, lab.lines.length]);

  return (
    <div
      className="mx-auto max-w-5xl text-left"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* lab switcher */}
      <div role="tablist" aria-label="Virtual labs" className="mb-4 flex flex-wrap justify-center gap-2">
        {LABS.map((l, i) => {
          const Icon = l.icon;
          const on = i === active;
          return (
            <button
              key={l.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setActive(i)}
              className={`relative inline-flex items-center gap-2 overflow-hidden rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50 ${
                on
                  ? "border-[#294898] bg-[#294898] text-white"
                  : "border-[#d4dcef] bg-white text-[#1d3578] hover:border-[#294898]/40"
              }`}
            >
              <Icon className="size-4" />
              {l.label}
              {on && !paused && (
                <span
                  key={`bar-${active}`}
                  aria-hidden
                  className="site-lab-progress absolute inset-x-0 bottom-0 h-[3px] bg-[#73e89c]"
                  style={{ animationDuration: `${lab.lines.length * STEP_MS + 3600}ms` }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* the lab window */}
      <div className="overflow-hidden rounded-[22px] border border-[#d4dcef] bg-white shadow-[0_40px_90px_-45px_rgba(29,53,120,0.45)]">
        <div className="flex items-center gap-3 border-b border-[#e3e9f5] bg-[#f6f8fd] px-4 py-2.5">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-3 rounded-full bg-[#ff6b6b]" />
            <span className="size-3 rounded-full bg-[#ffd166]" />
            <span className="size-3 rounded-full bg-[#73e89c]" />
          </span>
          <span className="flex-1 truncate rounded-md border border-[#e3e9f5] bg-white px-3 py-1 text-center font-mono text-[12px] text-slate-500">
            {lab.url}
          </span>
          <span className="hidden items-center gap-1.5 text-[12px] font-semibold text-[#1f8f52] sm:inline-flex">
            <span className="size-2 animate-pulse rounded-full bg-[#2fa866]" />
            Live
          </span>
        </div>

        <div key={lab.key} className="grid md:grid-cols-[1.15fr_1fr]">
          <div className="relative min-h-[260px] border-b border-[#e3e9f5] bg-[#f8faff] md:min-h-[330px] md:border-b-0 md:border-r">
            <div aria-hidden className="absolute inset-0 site-paper opacity-60" />
            <div className="relative h-full p-4">
              <LabPicture lab={lab.key} />
            </div>
            <p className="absolute bottom-3 left-4 rounded-full border border-[#e3e9f5] bg-white px-3 py-1 text-[11.5px] font-medium text-slate-500">
              {lab.status}
            </p>
          </div>

          <div className="flex flex-col p-5 font-mono text-[13px] leading-[1.75]">
            <p className="mb-2 text-[11px] font-semibold text-slate-400">Terminal</p>
            {lab.lines.map((line, i) => (
              <p
                key={i}
                className={`site-term-line truncate whitespace-pre ${TONE[line.tone ?? "dim"]}`}
                style={{ animationDelay: `${i * STEP_MS}ms` }}
              >
                {line.tone === "cmd" && <span className="text-[#2fa866]">› </span>}
                {line.text}
              </p>
            ))}
            <span
              className="site-term-line mt-0.5 inline-block h-4 w-2 animate-pulse bg-[#294898]"
              style={{ animationDelay: `${lab.lines.length * STEP_MS}ms` }}
              aria-hidden
            />
            <div className="mt-auto pt-5">
              <Link
                href={`/labs#${lab.key}`}
                className="inline-flex items-center gap-2 rounded-xl bg-[#294898] px-4 py-2.5 font-sans text-sm font-semibold text-white shadow-[0_3px_0_0_#1d3578] transition-all hover:-translate-y-0.5 hover:bg-[#22408a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
              >
                Open the {lab.label === "AI Lab" ? "AI lab" : `${lab.label.toLowerCase()} lab`}
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function LabPicture({ lab }: { lab: string }) {
  if (lab === "networking") return <NetworkPicture />;
  if (lab === "programming") return <CodePicture />;
  if (lab === "cybersecurity") return <ScanPicture />;
  return <TrainPicture />;
}

function Device({ x, y, label, kind }: { x: number; y: number; label: string; kind: "router" | "switch" | "pc" }) {
  const w = kind === "pc" ? 54 : 66;
  return (
    <g>
      <rect
        x={x - w / 2}
        y={y - 17}
        width={w}
        height={34}
        rx={kind === "router" ? 17 : 8}
        fill={kind === "router" ? "#294898" : "#ffffff"}
        stroke={kind === "router" ? "#1d3578" : "#c9d5ef"}
        strokeWidth={1.5}
      />
      <text x={x} y={y + 4} textAnchor="middle" fill={kind === "router" ? "#ffffff" : "#1d3578"} fontSize="11" fontWeight="600" fontFamily="ui-monospace, monospace">
        {label}
      </text>
    </g>
  );
}

function NetworkPicture() {
  const links: [number, number, number, number, string][] = [
    [210, 60, 110, 140, "a"],
    [210, 60, 310, 140, "b"],
    [110, 140, 55, 230, "c"],
    [110, 140, 165, 230, "d"],
    [310, 140, 255, 230, "e"],
    [310, 140, 365, 230, "f"],
  ];
  return (
    <svg viewBox="0 0 420 270" className="h-full w-full" role="img" aria-label="A network topology with a router, two switches and four PCs">
      {links.map(([x1, y1, x2, y2, id]) => (
        <path key={id} id={`net-${id}`} d={`M${x1} ${y1} L${x2} ${y2}`} stroke="#b8c6e6" strokeWidth="2" />
      ))}
      {links.map(([, , , , id], i) => (
        <circle key={`p-${id}`} r="4" fill="#2fa866">
          <animateMotion dur="1.8s" begin={`${i * 0.3}s`} repeatCount="indefinite">
            <mpath href={`#net-${id}`} />
          </animateMotion>
        </circle>
      ))}
      <Device x={210} y={60} label="R1" kind="router" />
      <Device x={110} y={140} label="SW1" kind="switch" />
      <Device x={310} y={140} label="SW2" kind="switch" />
      <Device x={55} y={230} label="PC1" kind="pc" />
      <Device x={165} y={230} label="PC2" kind="pc" />
      <Device x={255} y={230} label="PC3" kind="pc" />
      <Device x={365} y={230} label="PC4" kind="pc" />
    </svg>
  );
}

function CodePicture() {
  const rows = [
    <>
      <span className="text-[#7c3aed]">def</span> <span className="text-[#294898]">average</span>(marks):
    </>,
    <>
      {"    "}
      <span className="text-[#7c3aed]">return</span> <span className="text-[#294898]">sum</span>(marks) / <span className="text-[#294898]">len</span>(marks)
    </>,
    <>&nbsp;</>,
    <>
      students = <span className="text-[#294898]">load</span>(<span className="text-[#1f8f52]">&quot;class.csv&quot;</span>)
    </>,
    <>
      <span className="text-[#7c3aed]">for</span> s <span className="text-[#7c3aed]">in</span> students:
    </>,
    <>
      {"    "}
      <span className="text-[#294898]">print</span>(s.name, <span className="text-[#294898]">average</span>(s.marks))
    </>,
  ];
  return (
    <div className="h-full rounded-xl border border-[#e3e9f5] bg-white font-mono text-[12.5px] leading-[1.9] text-slate-700 shadow-sm">
      <div className="flex gap-1 border-b border-[#e3e9f5] px-3 py-1.5 text-[11px]">
        <span className="rounded bg-[#e9eef9] px-2 py-0.5 font-semibold text-[#1d3578]">grades.py</span>
        <span className="px-2 py-0.5 text-slate-400">test_grades.py</span>
      </div>
      <div className="px-3 py-2">
        {rows.map((r, i) => (
          <div key={i} className="site-term-line flex whitespace-pre" style={{ animationDelay: `${i * 160}ms` }}>
            <span className="mr-4 w-4 select-none text-right text-slate-300">{i + 1}</span>
            <span className="min-w-0 truncate">{r}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ScanPicture() {
  const hosts = [
    { x: 96, y: 78, warn: false },
    { x: 300, y: 70, warn: false },
    { x: 330, y: 190, warn: true },
    { x: 120, y: 205, warn: false },
    { x: 220, y: 230, warn: false },
  ];
  return (
    <svg viewBox="0 0 420 270" className="h-full w-full" role="img" aria-label="A scan sweeping across five hosts, one flagged">
      {[40, 80, 120].map((r) => (
        <circle key={r} cx="210" cy="135" r={r} fill="none" stroke="#d4dcef" />
      ))}
      <g className="site-radar" style={{ transformOrigin: "210px 135px" }}>
        <path d="M210 135 L210 15 A120 120 0 0 1 314 75 Z" fill="url(#sweep)" />
      </g>
      <defs>
        <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2fa866" stopOpacity="0.35" />
          <stop offset="1" stopColor="#2fa866" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="210" cy="135" r="6" fill="#294898" />
      {hosts.map((h, i) => (
        <g key={i}>
          <circle cx={h.x} cy={h.y} r="7" fill={h.warn ? "#f59e0b" : "#294898"} />
          {h.warn && (
            <circle cx={h.x} cy={h.y} r="7" fill="none" stroke="#f59e0b" strokeWidth="2">
              <animate attributeName="r" from="7" to="22" dur="1.4s" repeatCount="indefinite" />
              <animate attributeName="opacity" from="1" to="0" dur="1.4s" repeatCount="indefinite" />
            </circle>
          )}
        </g>
      ))}
      <text x="346" y="215" fill="#b45309" fontSize="11" fontWeight="600" fontFamily="ui-monospace, monospace">10.10.0.5</text>
    </svg>
  );
}

function TrainPicture() {
  const loss = "M30 60 C 90 150, 140 190, 200 205 S 330 225, 395 228";
  const acc = "M30 225 C 90 140, 150 95, 220 72 S 340 52, 395 48";
  return (
    <svg viewBox="0 0 420 270" className="h-full w-full" role="img" aria-label="Training chart: loss falls while accuracy rises">
      {[60, 110, 160, 210].map((y) => (
        <line key={y} x1="30" x2="395" y1={y} y2={y} stroke="#e3e9f5" />
      ))}
      <path d={loss} fill="none" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" className="site-trace" />
      <path d={acc} fill="none" stroke="#2fa866" strokeWidth="3" strokeLinecap="round" className="site-trace" style={{ animationDelay: "0.3s" }} />
      <g fontSize="11" fontFamily="ui-monospace, monospace">
        <circle cx="40" cy="22" r="5" fill="#2fa866" />
        <text x="50" y="26" fill="#334155">accuracy 0.96</text>
        <circle cx="160" cy="22" r="5" fill="#f59e0b" />
        <text x="170" y="26" fill="#334155">loss 0.12</text>
      </g>
    </svg>
  );
}
