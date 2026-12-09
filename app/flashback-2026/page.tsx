import type { Metadata } from "next";
import {
  Award,
  Building2,
  CalendarDays,
  Camera,
  ChevronDown,
  Clock,
  MapPin,
  PartyPopper,
  Sparkles,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import { ProjectCards } from "./project-cards";

// Public recap page ("flashback") for THE FECT Commerce Expo 2026.
// Declared in proxy.ts ALWAYS_PUBLIC_PATHS — reachable without a session.
// Static content: update the copy, stats and photo slots below as needed.

export const metadata: Metadata = {
  title: "Flashback 2026 — THE FECT Commerce Expo",
  description:
    "Looking back at THE FECT Commerce Expo 2026 — the people, the stalls, the deals and the moments that made it.",
};

const PRIMARY = "#163563";
const ACCENT = "#73e89c";

const stats = [
  { icon: Users, value: "1,500+", label: "Visitors" },
  { icon: Store, value: "60+", label: "Exhibitors" },
  { icon: Building2, value: "25+", label: "Business partners" },
  { icon: TrendingUp, value: "100+", label: "Deals started" },
];

const highlights = [
  {
    icon: PartyPopper,
    title: "Opening ceremony",
    text: "The expo opened with faculty leadership, student founders and invited business partners cutting the ribbon together.",
  },
  {
    icon: Store,
    title: "Student showcases",
    text: "FECT students ran live stalls — pitching products, demonstrating services and taking real orders from visitors.",
  },
  {
    icon: Building2,
    title: "Partner exhibitions",
    text: "Local companies showcased their work, met future interns and scouted talent straight from the classroom.",
  },
  {
    icon: Award,
    title: "Awards & recognition",
    text: "The best stalls, pitches and innovations of the expo were recognised in the closing ceremony.",
  },
];

const timeline = [
  {
    time: "4:00 PM",
    title: "Doors open & guest registration",
    text: "Guests arrive, badges are handed out and the exhibition floor comes alive.",
  },
  {
    time: "4:30 PM",
    title: "Opening ceremony",
    text: "Faculty leadership and invited business partners officially open the expo.",
  },
  {
    time: "5:15 PM",
    title: "Exhibition floor opens",
    text: "Student stalls and partner exhibitions open to all visitors.",
  },
  {
    time: "6:30 PM",
    title: "Business networking hour",
    text: "Students, founders and companies connect over refreshments.",
  },
  {
    time: "7:30 PM",
    title: "Pitch & innovation showcase",
    text: "The flagship projects pitch live on stage to the judges and audience.",
  },
  {
    time: "8:30 PM",
    title: "Awards & closing ceremony",
    text: "Winners are announced and the expo closes in celebration.",
  },
];

export default function Flashback2026Page() {
  const pattern =
    "data:image/svg+xml," +
    encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80' fill='none' stroke='#ffffff' stroke-width='1'><path d='M0 20h20l10 10h20M50 30v20l10 10h20M20 0v10l10 10'/><circle cx='50' cy='30' r='2' fill='#ffffff'/></svg>`
    );

  return (
    <div className="min-h-screen overflow-x-clip bg-[#f7f8fb] text-slate-800">
      {/* HERO */}
      <header
        className="relative overflow-hidden"
        style={{
          background: `radial-gradient(900px 420px at 85% -10%, ${ACCENT}55, transparent 60%), radial-gradient(700px 380px at -10% 110%, #4f7fd155, transparent 60%), linear-gradient(165deg, #0d2247 0%, ${PRIMARY} 45%, #204788 100%)`,
          color: "#ffffff",
        }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: `url("${pattern}")`, backgroundSize: "80px 80px" }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-44 -left-32 size-[30rem] rounded-full blur-3xl"
          style={{ background: ACCENT, opacity: 0.22 }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-24 size-[22rem] rounded-full border-[3rem] border-white/5"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-1/3 -left-20 size-64 rounded-full border-[2.5rem] border-white/5"
        />

        <div className="relative mx-auto flex max-w-6xl flex-col items-center px-5 pt-8 pb-28 text-center sm:px-6 sm:pt-12 sm:pb-36">
          <div className="mb-10 flex w-full items-center justify-between text-[11px] font-semibold tracking-wider uppercase opacity-80 sm:mb-14 sm:text-xs">
            <span className="flex items-center gap-2">
              <Sparkles className="size-3.5" style={{ color: ACCENT }} /> Flashback
            </span>
            <span className="rounded-full border border-white/20 px-3 py-1">2026 Edition</span>
          </div>

          {/* Logos: university + faculty */}
          <div className="mb-8 flex items-center gap-3 sm:mb-10 sm:gap-4">
            <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white p-2.5 shadow-[0_15px_40px_-10px_rgba(0,0,0,0.45)] ring-4 ring-white/15 sm:h-20 sm:w-20 sm:rounded-3xl sm:p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/siu_logo.png" alt="SIU logo" className="max-h-full max-w-full object-contain" />
            </span>
            <span aria-hidden className="h-8 w-px bg-white/25" />
            <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white p-2 shadow-[0_15px_40px_-10px_rgba(0,0,0,0.45)] ring-4 ring-white/15 sm:h-20 sm:w-20 sm:rounded-3xl">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/fect_logo.png" alt="FECT logo" className="max-h-full max-w-full object-contain" />
            </span>
          </div>

          <span
            className="mb-6 flex items-center gap-2 rounded-full px-5 py-2 text-[11px] font-black tracking-[0.28em] uppercase shadow-lg sm:mb-8 sm:text-xs"
            style={{ background: ACCENT, color: PRIMARY }}
          >
            <Sparkles className="size-3.5" /> Flashback 2026
          </span>

          <h1 className="max-w-4xl text-[2.5rem] leading-[1.02] font-black tracking-tight sm:text-6xl lg:text-7xl">
            THE FECT
            <span
              className="block bg-clip-text text-transparent"
              style={{ backgroundImage: `linear-gradient(90deg, ${ACCENT}, #b8f5cf)` }}
            >
              Commerce Expo 2026
            </span>
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed opacity-85 sm:mt-6 sm:text-xl">
            A look back at an evening of ideas, stalls, deals and connections —
            where FECT students met the business world face to face.
          </p>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3 sm:mt-11">
            <span className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold ring-1 ring-white/20 backdrop-blur-sm sm:text-sm">
              <Clock className="size-4" style={{ color: ACCENT }} /> 4:00 PM — 8:30 PM
            </span>
            <span className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold ring-1 ring-white/20 backdrop-blur-sm sm:text-sm">
              <MapPin className="size-4" style={{ color: ACCENT }} /> SIU Campus — FECT
            </span>
          </div>

          <a
            href="#highlights"
            aria-label="Scroll to highlights"
            className="mt-12 flex size-11 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/25 backdrop-blur-sm transition-all hover:scale-110 hover:bg-white/20 sm:mt-14"
          >
            <ChevronDown className="size-5 animate-bounce" />
          </a>
        </div>

        {/* Curve divider */}
        <svg
          aria-hidden
          viewBox="0 0 1440 72"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 h-10 w-full sm:h-14"
        >
          <path d="M0 72h1440V24C1080 64 360 64 0 24v48z" fill="#f7f8fb" />
        </svg>
      </header>

      {/* INFO STRIP */}
      <section className="relative z-10 mx-auto -mt-2 max-w-5xl px-5 sm:px-6">
        <div className="grid gap-px overflow-hidden rounded-3xl bg-slate-200 shadow-[0_20px_50px_-20px_rgba(15,23,42,0.35)] sm:grid-cols-2">
          {[
            { icon: CalendarDays, label: "Taariikh", value: "2026" },
            { icon: MapPin, label: "Goob", value: "SIU Campus — FECT" },
          ].map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex items-start gap-4 bg-white p-5 sm:p-6">
              <span
                className="flex size-11 shrink-0 items-center justify-center rounded-2xl"
                style={{ background: `${PRIMARY}14`, color: PRIMARY }}
              >
                <Icon className="size-5" />
              </span>
              <div>
                <p className="text-xs font-semibold tracking-wider text-slate-400 uppercase">{label}</p>
                <p className="mt-1 text-[15px] leading-snug font-semibold text-slate-800">{value}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <main className="mx-auto flex max-w-5xl flex-col gap-16 px-5 py-14 sm:gap-24 sm:px-6 sm:py-20">
        {/* STATS */}
        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {stats.map(({ icon: Icon, value, label }) => (
            <div
              key={label}
              className="group flex flex-col items-center rounded-3xl border border-slate-200 bg-white p-5 text-center transition-all duration-300 hover:-translate-y-1 hover:shadow-xl sm:p-6"
            >
              <span
                className="flex size-11 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 sm:size-12"
                style={{ background: `${PRIMARY}14`, color: PRIMARY }}
              >
                <Icon className="size-5 sm:size-6" />
              </span>
              <p
                className="mt-3 bg-clip-text text-2xl font-black tracking-tight text-transparent sm:mt-4 sm:text-3xl"
                style={{ backgroundImage: `linear-gradient(135deg, ${PRIMARY}, #204788)` }}
              >
                {value}
              </p>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">{label}</p>
            </div>
          ))}
        </section>

        {/* FEATURED PROJECTS */}
        <section>
          <div className="mb-7 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: PRIMARY }}>
                Mashruucyada
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Featured projects</h2>
              <div className="mt-4 h-1 w-12 rounded-full" style={{ background: ACCENT }} />
            </div>
            <span className="flex items-center gap-1.5 text-sm text-slate-500">
              <Award className="size-4" /> 4 flagship projects
            </span>
          </div>

          <ProjectCards />
        </section>

        {/* HIGHLIGHTS */}
        <section id="highlights">
          <div className="mb-7 sm:mb-8">
            <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: PRIMARY }}>
              Xusuusin
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Highlights of the day</h2>
            <div className="mt-4 h-1 w-12 rounded-full" style={{ background: ACCENT }} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {highlights.map((h) => (
              <div
                key={h.title}
                className="group relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl sm:p-6"
              >
                <div
                  aria-hidden
                  className="absolute top-0 left-0 h-full w-1"
                  style={{ background: `linear-gradient(180deg, ${PRIMARY}, ${ACCENT})` }}
                />
                <span
                  className="flex size-10 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-110"
                  style={{ background: `${ACCENT}26`, color: PRIMARY }}
                >
                  <h.icon className="size-5" />
                </span>
                <h3 className="mt-3.5 text-base font-semibold text-slate-800 sm:text-lg">{h.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-[15px]">{h.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* GALLERY */}
        <section>
          <div className="mb-7 flex items-end justify-between gap-4 sm:mb-8">
            <div>
              <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: PRIMARY }}>
                Sawirro
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Moments captured</h2>
              <div className="mt-4 h-1 w-12 rounded-full" style={{ background: ACCENT }} />
            </div>
            <span className="flex items-center gap-1.5 text-sm text-slate-500">
              <Camera className="size-4" /> Gallery
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
            {gallerySlots.map((n, i) => (
              <div
                key={n}
                className="group relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-3xl transition-all duration-300 hover:-translate-y-1 hover:shadow-xl"
                style={{
                  background: `linear-gradient(${135 + i * 30}deg, ${PRIMARY} 0%, #204788 60%, #2f5aa8 100%)`,
                }}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute -top-8 -right-8 size-24 rounded-full bg-white/10 transition-transform duration-500 group-hover:scale-125"
                />
                {/* Replace each slot with an <img> when expo photos are ready */}
                <Camera className="size-7 text-white/40 transition-transform duration-300 group-hover:scale-110 sm:size-8" />
              </div>
            ))}
          </div>
        </section>

        {/* TIMELINE */}
        <section>
          <div className="mb-7 sm:mb-8">
            <p className="text-xs font-bold tracking-[0.2em] uppercase" style={{ color: PRIMARY }}>
              Jadwalkii
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">How the evening unfolded</h2>
            <div className="mt-4 h-1 w-12 rounded-full" style={{ background: ACCENT }} />
          </div>
          <ol className="relative flex flex-col gap-4 sm:gap-5">
            <span
              aria-hidden
              className="absolute top-2 bottom-2 left-[21px] w-0.5 rounded-full sm:left-[27px]"
              style={{ background: `linear-gradient(180deg, ${PRIMARY}, ${ACCENT})` }}
            />
            {timeline.map((t, i) => (
              <li key={t.time} className="relative flex gap-3.5 sm:gap-6">
                <span
                  className="z-10 flex size-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black text-white shadow-lg ring-4 ring-[#f7f8fb] sm:size-14 sm:text-base"
                  style={{ background: `linear-gradient(135deg, ${PRIMARY}, #204788)` }}
                >
                  {String(i + 1).padStart(2, "0")}
                </span>
                <div className="flex-1 rounded-3xl border border-slate-200 bg-white p-4 transition-all duration-300 hover:-translate-y-1 hover:shadow-xl sm:p-5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold sm:text-xs"
                    style={{ background: `${ACCENT}33`, color: PRIMARY }}
                  >
                    <Clock className="size-3" /> {t.time}
                  </span>
                  <h3 className="mt-2.5 text-[15px] font-bold text-slate-800 sm:text-lg">{t.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">{t.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* CLOSING */}
        <section
          className="relative flex flex-col items-center gap-4 overflow-hidden rounded-3xl p-8 text-center sm:p-12"
          style={{ background: `linear-gradient(160deg, #0d2247, ${PRIMARY} 55%, #204788)`, color: "#ffffff" }}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -top-20 -right-20 size-56 rounded-full blur-3xl"
            style={{ background: ACCENT, opacity: 0.25 }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-24 -left-16 size-56 rounded-full blur-3xl"
            style={{ background: "#4f7fd1", opacity: 0.25 }}
          />
          <span
            className="relative flex size-14 items-center justify-center rounded-2xl sm:size-16"
            style={{ background: `${ACCENT}26` }}
          >
            <Award className="size-7 sm:size-8" style={{ color: ACCENT }} />
          </span>
          <h2 className="relative text-xl font-bold tracking-tight sm:text-3xl">
            Thank you for being part of it
          </h2>
          <p className="relative max-w-xl text-sm text-white/80 sm:text-base">
            THE FECT Commerce Expo 2026 was made possible by our students,
            faculty and business partners. See you at the next one.
          </p>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 px-5 py-8 text-sm text-slate-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-3">
            <span className="size-2.5 rounded-full" style={{ background: ACCENT }} />
            <span className="font-semibold text-slate-700">THE FECT Commerce Expo 2026</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs">Organised with</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/siu_wordmark.png" alt="SIU" width={272} height={111} className="h-8 w-auto" />
          </div>
        </div>
      </footer>
    </div>
  );
}

const gallerySlots = [1, 2, 3, 4, 5, 6];
