"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  Cloud,
  Code2,
  Cpu,
  Database,
  Globe,
  Network,
  Radio,
  Search,
  ShieldCheck,
  Smartphone,
  Terminal,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { IconBadge } from "../site-ui";

type Tone = "blue" | "green" | "amber" | "violet" | "rose" | "cyan";
type Lab = {
  icon: LucideIcon;
  tone: Tone;
  name: string;
  area: string;
  text: string;
  tools: string[];
  level: "Beginner" | "Intermediate" | "Advanced";
  status: "Open 24/7" | "Scheduled";
};

const LABS: Lab[] = [
  { icon: Network, tone: "blue", name: "Routing & Switching", area: "Networking", text: "Build LANs, configure VLANs and routing protocols on simulated Cisco devices.", tools: ["Packet Tracer", "GNS3"], level: "Beginner", status: "Open 24/7" },
  { icon: Radio, tone: "blue", name: "Wireless Networks", area: "Networking", text: "Plan Wi-Fi coverage, secure access points and troubleshoot interference.", tools: ["Packet Tracer"], level: "Intermediate", status: "Scheduled" },
  { icon: Code2, tone: "green", name: "Web Development", area: "Programming", text: "HTML, CSS and JavaScript with a live preview — the same editor used for coding assignments.", tools: ["SAMS Code Editor"], level: "Beginner", status: "Open 24/7" },
  { icon: Terminal, tone: "green", name: "Python & Problem Solving", area: "Programming", text: "Algorithms, data structures and practice problems with instant feedback.", tools: ["Python 3", "Jupyter"], level: "Beginner", status: "Open 24/7" },
  { icon: Smartphone, tone: "green", name: "Mobile Apps", area: "Programming", text: "Design and build Android apps, from layouts to publishing.", tools: ["Flutter", "Android Studio"], level: "Intermediate", status: "Scheduled" },
  { icon: ShieldCheck, tone: "rose", name: "Cyber Range", area: "Cybersecurity", text: "Defend a live network: find vulnerabilities, read logs and stop attacks safely.", tools: ["Kali Linux", "Wireshark"], level: "Advanced", status: "Scheduled" },
  { icon: Globe, tone: "rose", name: "Web Security", area: "Cybersecurity", text: "OWASP Top 10 in practice — injection, XSS and broken authentication.", tools: ["Burp Suite", "DVWA"], level: "Intermediate", status: "Open 24/7" },
  { icon: Cpu, tone: "amber", name: "Digital Electronics", area: "Electronics", text: "Logic gates, flip-flops and counters on a virtual breadboard.", tools: ["Logisim", "Tinkercad"], level: "Beginner", status: "Open 24/7" },
  { icon: Workflow, tone: "amber", name: "IoT & Microcontrollers", area: "Electronics", text: "Program Arduino sensors and actuators, then connect them to the cloud.", tools: ["Arduino", "Wokwi"], level: "Intermediate", status: "Open 24/7" },
  { icon: Database, tone: "violet", name: "Databases & SQL", area: "AI", text: "Design schemas, write queries and tune them on real-world datasets.", tools: ["PostgreSQL", "MySQL"], level: "Beginner", status: "Open 24/7" },
  { icon: BrainCircuit, tone: "violet", name: "Machine Learning", area: "AI", text: "Train and evaluate models — from linear regression to neural networks.", tools: ["Python", "scikit-learn"], level: "Advanced", status: "Scheduled" },
  { icon: Cloud, tone: "cyan", name: "Cloud & DevOps", area: "Cloud", text: "Deploy apps with containers, CI/CD pipelines and a Linux server.", tools: ["Docker", "Linux"], level: "Advanced", status: "Scheduled" },
];

const AREAS = ["All", ...Array.from(new Set(LABS.map((l) => l.area)))];

// Menu links like /labs#networking open the grid on that area.
const HASH_AREA: Record<string, string> = {
  networking: "Networking",
  programming: "Programming",
  cybersecurity: "Cybersecurity",
  ai: "AI",
  electronics: "Electronics",
  cloud: "Cloud",
};

const LEVEL_STYLE = {
  Beginner: "bg-emerald-50 text-emerald-700",
  Intermediate: "bg-amber-50 text-amber-700",
  Advanced: "bg-rose-50 text-rose-700",
} as const;

export function LabsGrid() {
  const [area, setArea] = useState("All");
  const [q, setQ] = useState("");
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const apply = () => {
      const a = HASH_AREA[window.location.hash.slice(1).toLowerCase()];
      if (!a) return;
      setArea(a);
      topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return LABS.filter(
      (l) =>
        (area === "All" || l.area === area) &&
        (!s || `${l.name} ${l.area} ${l.text} ${l.tools.join(" ")}`.toLowerCase().includes(s))
    );
  }, [area, q]);

  return (
    <div ref={topRef} className="scroll-mt-32">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {AREAS.map((a) => {
            const count = a === "All" ? LABS.length : LABS.filter((l) => l.area === a).length;
            const active = a === area;
            return (
              <button
                key={a}
                type="button"
                onClick={() => setArea(a)}
                className={`rounded-full border px-4 py-2 text-sm font-medium transition-all ${
                  active
                    ? "border-[#1d3578] bg-[#1d3578] text-white shadow-md shadow-[#1d3578]/20"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#294898]/40 hover:text-[#1d3578]"
                }`}
              >
                {a}
                <span className={`ml-1.5 text-xs ${active ? "text-blue-200" : "text-slate-400"}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <label className="relative block lg:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search labs or tools…"
            className="h-11 w-full rounded-full border border-slate-200 bg-white pl-10 pr-4 text-sm shadow-sm outline-none transition focus:border-[#294898] focus:ring-4 focus:ring-[#294898]/10"
          />
        </label>
      </div>

      {shown.length === 0 ? (
        <p className="mt-12 rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
          No lab matches “{q}”.
        </p>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((l) => (
            <article
              key={l.name}
              className="group flex flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-[#1d3578]/10"
            >
              <div className="flex items-start justify-between gap-3">
                <IconBadge icon={l.icon} tone={l.tone} size="lg" />
                <span
                  className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    l.status === "Open 24/7" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {l.status === "Open 24/7" && <span className="site-live-dot size-1.5 rounded-full bg-emerald-500" />}
                  {l.status}
                </span>
              </div>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-slate-400">{l.area}</p>
              <h3 className="mt-1 text-lg font-semibold text-slate-900">{l.name}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{l.text}</p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${LEVEL_STYLE[l.level]}`}>{l.level}</span>
                {l.tools.map((t) => (
                  <span key={t} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    {t}
                  </span>
                ))}
              </div>
              <Link
                href="/login"
                className="mt-auto flex items-center justify-between pt-6 text-sm font-semibold text-[#294898]"
              >
                Open lab
                <span className="grid size-8 place-items-center rounded-full bg-[#e9eef9] transition-all group-hover:bg-[#1d3578] group-hover:text-white">
                  <ArrowRight className="size-4" />
                </span>
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
