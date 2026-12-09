"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowUpRight,
  Award,
  CheckCircle2,
  Cpu,
  Leaf,
  Megaphone,
  Nfc,
  X,
  type LucideIcon,
} from "lucide-react";

const PRIMARY = "#163563";
const ACCENT = "#73e89c";

// The four flagship projects showcased at the expo. Awards are placeholders
// — swap them for the real ones.
type Project = {
  icon: string;
  name: string;
  category: string;
  description: string;
  details: string;
  features: string[];
  image: string;
  award: string;
  from: string;
  to: string;
};

const projects: Project[] = [
  {
    icon: "leaf",
    name: "Dhalaal Naturals",
    category: "Natural Products",
    description:
      "A digital platform focused on innovation, community impact and sustainable natural solutions.",
    details:
      "Dhalaal Naturals connects local producers of natural products with buyers through one simple digital platform. The team built the brand, the supply flow and the online storefront from scratch — and took real orders during the expo.",
    features: [
      "Digital storefront for natural products",
      "Direct link between local producers and buyers",
      "Sustainably sourced, community-made goods",
      "Live orders taken during the expo",
    ],
    image: "/images/Dhalaal.jpg",
    award: "Best Innovation",
    from: "#166534",
    to: "#22c55e",
  },
  {
    icon: "megaphone",
    name: "Dhulqaar Digital Marketing",
    category: "Digital Marketing",
    description:
      "Empowering brands through digital strategy, creative design and smart marketing solutions.",
    details:
      "Dhulqaar is a student-run digital marketing agency offering real services to real clients: brand strategy, creative design and data-driven campaigns. At the expo they pitched live campaigns and signed up new clients on the spot.",
    features: [
      "Brand strategy and visual identity",
      "Creative design for print and social",
      "Data-driven marketing campaigns",
      "Client sign-ups closed at the stall",
    ],
    image: "/images/Digital-marketing.jpg",
    award: "Best Pitch",
    from: "#9d174d",
    to: "#ec4899",
  },
  {
    icon: "cpu",
    name: "Fectify Print 3D",
    category: "3D Printing",
    description:
      "Transforming ideas into reality through advanced 3D design and printing technology.",
    details:
      "Fectify Print 3D brought a working 3D printer to the expo floor and printed products live in front of visitors. From custom gifts to rapid prototypes, the team showed how ideas become physical products in hours, not weeks.",
    features: [
      "Live 3D printing demos at the stall",
      "Custom products and rapid prototypes",
      "Student-designed 3D models",
      "On-demand printing for local businesses",
    ],
    image: "/images/fectify-3D.jpg",
    award: "Best Stall",
    from: "#163563",
    to: "#4f7fd1",
  },
  {
    icon: "nfc",
    name: "somNFC",
    category: "NFC Technology",
    description:
      "Smart NFC cards that share contacts, portfolios and payment links with a single tap.",
    details:
      "somNFC replaces paper business cards with smart, reusable NFC cards. One tap on any phone instantly shares a full digital profile — contacts, social links, portfolio and even payment details. No app needed, no paper wasted.",
    features: [
      "Tap-to-share digital business cards",
      "Instant portfolio and social links",
      "Payment links built into the profile",
      "Reusable, eco-friendly cards — no app required",
    ],
    image: "/images/Untitled.jpg",
    award: "Community Impact",
    from: "#0f766e",
    to: "#14b8a6",
  },
];

const icons: Record<string, LucideIcon> = {
  leaf: Leaf,
  megaphone: Megaphone,
  cpu: Cpu,
  nfc: Nfc,
};

export function ProjectCards() {
  const [active, setActive] = useState<Project | null>(null);

  const close = useCallback(() => setActive(null), []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [active, close]);

  return (
    <>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {projects.map((p) => {
          const Icon = icons[p.icon];
          return (
            <article
              key={p.name}
              role="button"
              tabIndex={0}
              onClick={() => setActive(p)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActive(p);
                }
              }}
              className="group relative flex cursor-pointer flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_25px_50px_-15px_rgba(15,23,42,0.3)] focus-visible:ring-2 focus-visible:ring-slate-400 focus-visible:outline-none"
            >
              {/* Card header — project photo */}
              <div className="relative h-44 overflow-hidden sm:h-48">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.image}
                  alt={p.name}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-110"
                />
                <div
                  aria-hidden
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(180deg, ${p.from}00 30%, ${p.from}cc 100%)`,
                  }}
                />
                <span
                  className="absolute top-4 right-4 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase shadow backdrop-blur-sm"
                  style={{ color: p.from }}
                >
                  {p.category}
                </span>
                <span
                  className="absolute top-4 left-4 flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase shadow"
                  style={{ background: ACCENT, color: PRIMARY }}
                >
                  <Award className="size-3" /> {p.award}
                </span>
                <span className="absolute bottom-4 left-4 flex size-11 items-center justify-center rounded-2xl bg-white/15 text-white shadow-lg ring-1 ring-white/30 backdrop-blur-md transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 sm:size-12">
                  <Icon className="size-5 sm:size-6" />
                </span>
              </div>

              {/* Card body */}
              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-lg leading-snug font-bold text-slate-800 transition-colors duration-300 group-hover:text-slate-950">
                  {p.name}
                </h3>
                <div
                  className="mt-2 h-0.5 w-8 rounded-full transition-all duration-300 group-hover:w-14"
                  style={{ background: `linear-gradient(90deg, ${p.from}, ${p.to})` }}
                />
                <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-600">{p.description}</p>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                  <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                    Tap for details
                  </span>
                  <span
                    className="flex size-9 items-center justify-center rounded-full transition-all duration-300 group-hover:shadow-md"
                    style={{ background: `${p.to}1f`, color: p.from }}
                  >
                    <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Project detail modal */}
      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={active.name}
          className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6"
        >
          <button
            aria-label="Close"
            onClick={close}
            className="absolute inset-0 cursor-default bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-300"
          />
          <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[2rem] bg-white shadow-2xl animate-in slide-in-from-bottom-8 fade-in duration-300 sm:rounded-[2rem] sm:zoom-in-95 sm:slide-in-from-bottom-4">
            {/* Modal hero image */}
            <div className="relative h-52 shrink-0 overflow-hidden sm:h-64">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={active.image} alt={active.name} className="absolute inset-0 h-full w-full object-cover" />
              <div
                aria-hidden
                className="absolute inset-0"
                style={{
                  background: `linear-gradient(180deg, ${active.from}00 20%, ${active.from}e6 100%)`,
                }}
              />
              <button
                onClick={close}
                aria-label="Close details"
                className="absolute top-4 right-4 flex size-10 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-lg backdrop-blur-sm transition-transform hover:scale-110"
              >
                <X className="size-5" />
              </button>
              <div className="absolute right-4 bottom-4 left-4 sm:right-6 sm:bottom-5 sm:left-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full bg-white/90 px-3 py-1 text-[10px] font-bold tracking-wider uppercase backdrop-blur-sm"
                    style={{ color: active.from }}
                  >
                    {active.category}
                  </span>
                  <span
                    className="flex items-center gap-1 rounded-full px-3 py-1 text-[10px] font-bold tracking-wider uppercase"
                    style={{ background: ACCENT, color: PRIMARY }}
                  >
                    <Award className="size-3" /> {active.award}
                  </span>
                </div>
                <h3 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
                  {active.name}
                </h3>
              </div>
            </div>

            {/* Modal body */}
            <div className="overflow-y-auto p-5 sm:p-7">
              <p className="text-[15px] leading-relaxed text-slate-600 sm:text-base">
                {active.details}
              </p>

              <p
                className="mt-6 text-xs font-bold tracking-[0.2em] uppercase"
                style={{ color: active.from }}
              >
                Highlights
              </p>
              <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
                {active.features.map((f) => (
                  <li
                    key={f}
                    className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700"
                  >
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" style={{ color: active.to }} />
                    {f}
                  </li>
                ))}
              </ul>

              <div
                className="mt-6 flex items-center justify-between rounded-2xl p-4"
                style={{ background: `linear-gradient(135deg, ${active.from}, ${active.to})` }}
              >
                <span className="text-sm font-semibold text-white">FECT Student Venture</span>
                <span className="text-xs font-bold tracking-wider text-white/70 uppercase">
                  Flashback 2026
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
