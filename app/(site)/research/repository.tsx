"use client";

import { useMemo, useState } from "react";
import {
  BookOpenText,
  Database,
  FileCode2,
  FileText,
  GraduationCap,
  Search,
  type LucideIcon,
} from "lucide-react";

type Kind = "Thesis" | "Paper" | "Dataset" | "Code";
type Item = { kind: Kind; title: string; team: string; year: number; area: string; text: string; tags: string[] };

const ITEMS: Item[] = [
  { kind: "Thesis", title: "Mobile Money Fraud Detection with Machine Learning", team: "BSc Computer Science", year: 2026, area: "Data & AI", text: "Flags suspicious transfers in mobile-money transaction logs using gradient-boosted trees.", tags: ["Machine learning", "Fintech"] },
  { kind: "Thesis", title: "Smart Irrigation for Small Farms", team: "BSc Information Technology", year: 2026, area: "IoT", text: "Soil-moisture sensors and an SMS dashboard that cut water use on pilot farms.", tags: ["IoT", "Agriculture"] },
  { kind: "Paper", title: "Somali Text Classification with Transformer Models", team: "FECT Research Group", year: 2025, area: "Data & AI", text: "Benchmarks multilingual transformers on Somali news topics.", tags: ["NLP", "Somali language"] },
  { kind: "Dataset", title: "Somali News Headlines Corpus", team: "FECT Research Group", year: 2025, area: "Data & AI", text: "Labelled headlines across eight topics for NLP research and teaching.", tags: ["NLP", "Open data"] },
  { kind: "Code", title: "Campus Timetable Generator", team: "BSc Software Engineering", year: 2025, area: "Software", text: "Constraint-based scheduling of classes, rooms and lecturers.", tags: ["Algorithms", "Scheduling"] },
  { kind: "Thesis", title: "Securing University Wi-Fi with 802.1X", team: "BSc Networking", year: 2025, area: "Networks & Security", text: "Design and test of certificate-based Wi-Fi authentication for a campus network.", tags: ["Security", "Wireless"] },
  { kind: "Paper", title: "E-Commerce Adoption Among Somali SMEs", team: "FECT Digital Business", year: 2024, area: "Digital Business", text: "Survey of 200 small businesses on barriers to selling online.", tags: ["E-commerce", "Survey"] },
  { kind: "Code", title: "Hospital Queue Management App", team: "BSc Computer Science", year: 2024, area: "Software", text: "SMS ticketing and live queue screens for outpatient clinics.", tags: ["Mobile", "Healthcare"] },
  { kind: "Dataset", title: "Mogadishu Air-Quality Readings", team: "BSc Information Technology", year: 2024, area: "IoT", text: "A year of low-cost sensor readings from three city locations.", tags: ["Environment", "Open data"] },
];

const KIND: Record<Kind, { icon: LucideIcon; style: string }> = {
  Thesis: { icon: GraduationCap, style: "bg-[#e9eef9] text-[#294898]" },
  Paper: { icon: FileText, style: "bg-violet-50 text-violet-700" },
  Dataset: { icon: Database, style: "bg-emerald-50 text-emerald-700" },
  Code: { icon: FileCode2, style: "bg-amber-50 text-amber-700" },
};

const KINDS: ("All" | Kind)[] = ["All", "Thesis", "Paper", "Dataset", "Code"];
const AREAS = ["All areas", ...Array.from(new Set(ITEMS.map((i) => i.area))).sort()];

export function Repository() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"All" | Kind>("All");
  const [area, setArea] = useState("All areas");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return ITEMS.filter(
      (i) =>
        (kind === "All" || i.kind === kind) &&
        (area === "All areas" || i.area === area) &&
        (!s || `${i.title} ${i.text} ${i.team} ${i.tags.join(" ")}`.toLowerCase().includes(s))
    );
  }, [q, kind, area]);

  return (
    <div>
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-xl shadow-[#1d3578]/5 sm:p-5">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search titles, topics or keywords — e.g. “machine learning”"
            className="h-13 w-full rounded-2xl border border-slate-200 bg-slate-50/60 pl-12 pr-4 text-sm outline-none transition focus:border-[#294898] focus:bg-white focus:ring-4 focus:ring-[#294898]/10"
          />
        </label>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  kind === k ? "bg-[#1d3578] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className="h-9 rounded-full border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 outline-none focus:border-[#294898]"
          >
            {AREAS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </div>
      </div>

      <p className="mt-6 text-sm text-slate-500">
        {shown.length} {shown.length === 1 ? "result" : "results"}
      </p>

      <div className="mt-3 space-y-3">
        {shown.map((i) => {
          const K = KIND[i.kind];
          return (
            <article
              key={i.title}
              className="group flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-[#294898]/25 hover:shadow-lg hover:shadow-[#1d3578]/5 sm:flex-row sm:items-start"
            >
              <span className={`grid size-12 shrink-0 place-items-center rounded-xl ${K.style}`}>
                <K.icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`rounded-md px-2 py-0.5 font-semibold ${K.style}`}>{i.kind}</span>
                  <span className="text-slate-500">{i.area}</span>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-500">{i.year}</span>
                </div>
                <h3 className="mt-1.5 font-semibold text-slate-900 group-hover:text-[#1d3578]">{i.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">{i.text}</p>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 flex items-center gap-1 text-xs text-slate-500">
                    <BookOpenText className="size-3.5" />
                    {i.team}
                  </span>
                  {i.tags.map((t) => (
                    <span key={t} className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          );
        })}
        {shown.length === 0 && (
          <p className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
            Nothing matches yet — try a different word or filter.
          </p>
        )}
      </div>
    </div>
  );
}
