import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  CalendarDays,
  CheckCircle2,
  Code2,
  Cpu,
  FlaskConical,
  GraduationCap,
  LibraryBig,
  Network,
  Palette,
  PartyPopper,
  Quote,
  ShieldCheck,
  Store,
  Trophy,
  Wrench,
} from "lucide-react";
import { Reveal } from "../reveal";
import { LabEmulator } from "../lab-emulator";
import { SiteSearch } from "../site-search";
import { CtaBand, IconBadge, SectionHeading } from "../site-ui";
import { SITE_NAV } from "../site-nav";

export const metadata: Metadata = {
  title: { absolute: "FECT Hub — Somali International University" },
};

const pillars = [
  {
    icon: FlaskConical,
    tone: "blue" as const,
    title: "Virtual Labs",
    text: "Networking, programming, cybersecurity and AI labs you can open from any laptop — day or night.",
    href: "/labs",
    cta: "Explore labs",
  },
  {
    icon: PartyPopper,
    tone: "green" as const,
    title: "Events",
    text: "Sports leagues, the FECT Commerce Expo and cultural days that bring the whole faculty together.",
    href: "/events",
    cta: "See events",
  },
  {
    icon: LibraryBig,
    tone: "violet" as const,
    title: "Research Repositories",
    text: "Final-year projects, papers, datasets and code from FECT students and staff — searchable in one place.",
    href: "/research",
    cta: "Browse research",
  },
  {
    icon: Wrench,
    tone: "amber" as const,
    title: "Tools",
    text: "Apps built for the faculty — SAMS, the online code editor, timetables — plus AI assistants for study.",
    href: "/tools",
    cta: "Open tools",
  },
];

const events = [
  {
    icon: Store,
    tag: "Expo",
    tone: "bg-emerald-500",
    date: "7 Jan 2027",
    title: "THE FECT Commerce Expo 2027",
    text: "Student startups, live stalls and business partners under one roof.",
    href: "/events#expo",
  },
  {
    icon: Trophy,
    tag: "Sports",
    tone: "bg-[#294898]",
    date: "Every Thursday",
    title: "Inter-Faculty Football League",
    text: "FECT teams take on the university — season standings on the Events page.",
    href: "/events#sports",
  },
  {
    icon: Palette,
    tag: "Culture",
    tone: "bg-amber-500",
    date: "1 July",
    title: "Somali Heritage Day",
    text: "Poetry, music, traditional food and a celebration of who we are.",
    href: "/events#culture",
  },
];

export default function HomePage() {
  return (
    <>
      <Hero />

      {/* Pillars */}
      <section id="explore" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6 lg:px-8">
        <SectionHeading
          center
          eyebrow="Everything in one place"
          title="Four doors into FECT"
          text="Whether you're practicing a lab, joining an event, looking for a past project or opening an app — start here."
        />
        <div className="mt-12 grid gap-5 md:grid-cols-2">
          {pillars.map((p, i) => (
            <Reveal key={p.href} delay={i * 80} className="h-full">
              <Door door={p} featured={i === 0} />
            </Reveal>
          ))}
        </div>
      </section>

      {/* Labs spotlight */}
      <section className="relative overflow-hidden bg-[#f3f6fc] py-20">
        <div className="site-grid-bg pointer-events-none absolute inset-0" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <SectionHeading
              eyebrow="Virtual Labs"
              title="A lab bench that fits in your browser"
              text="Configure routers, debug code, simulate circuits and defend a network — without waiting for a free computer room."
            />
            <ul className="mt-8 space-y-3">
              {[
                "Guided exercises with step-by-step instructions",
                "Your work saves automatically — pick up where you left off",
                "Lecturers see progress and give feedback in real time",
              ].map((t, i) => (
                <Reveal key={t} delay={i * 80}>
                  <li className="flex items-start gap-3 text-sm text-slate-700">
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#2fa866]" />
                    {t}
                  </li>
                </Reveal>
              ))}
            </ul>
            <Reveal delay={260}>
              <Link
                href="/labs"
                className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#1d3578] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#1d3578]/20 transition-transform hover:-translate-y-0.5"
              >
                Browse all labs
                <ArrowRight className="size-4" />
              </Link>
            </Reveal>
          </div>
          <Reveal delay={120}>
            <div className="grid grid-cols-2 gap-4">
              {[
                { icon: Network, name: "Networking Lab", meta: "Routing · Switching", tone: "blue" as const },
                { icon: Code2, name: "Programming Lab", meta: "Python · Java · Web", tone: "green" as const },
                { icon: ShieldCheck, name: "Cyber Range", meta: "Defend & attack", tone: "rose" as const },
                { icon: Cpu, name: "Electronics Lab", meta: "Circuits · IoT", tone: "amber" as const },
              ].map((l, i) => (
                <div
                  key={l.name}
                  className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${i % 2 ? "site-float-slow mt-8" : "site-float"}`}
                >
                  <IconBadge icon={l.icon} tone={l.tone} />
                  <p className="mt-4 font-semibold text-slate-900">{l.name}</p>
                  <p className="text-xs text-slate-500">{l.meta}</p>
                  <div className="mt-4 flex items-center gap-2 text-xs font-medium text-emerald-600">
                    <span className="site-live-dot size-2 rounded-full bg-emerald-500" />
                    Open now
                  </div>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* Events */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <SectionHeading eyebrow="What's on" title="Events at FECT" />
          <Reveal>
            <Link href="/events" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#294898] hover:underline">
              All events
              <ArrowRight className="size-4" />
            </Link>
          </Reveal>
        </div>
        <div className="mt-10 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
          <Reveal>
            <Link
              href="/events#expo"
              className="group relative flex h-full min-h-80 overflow-hidden rounded-3xl shadow-lg"
            >
              <Image
                src="/images/fectify-3D.jpg"
                alt="FECT Commerce Expo"
                fill
                sizes="(min-width: 1024px) 50vw, 100vw"
                className="object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1d3578] via-[#1d3578]/50 to-transparent" />
              <div className="relative mt-auto p-7 text-white">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#73e89c] px-3 py-1 text-xs font-bold text-[#1d3578]">
                  <Store className="size-3.5" />
                  Flagship event
                </span>
                <h3 className="mt-3 text-2xl font-bold">THE FECT Commerce Expo</h3>
                <p className="mt-1 max-w-md text-sm text-blue-100">
                  Where student ideas meet real customers. 1,500+ visitors and 60+ exhibitors last year.
                </p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold">
                  See the expo
                  <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              </div>
            </Link>
          </Reveal>
          <div className="grid gap-4">
            {events.map((e, i) => (
              <Reveal key={e.title} delay={i * 90}>
                <Link
                  href={e.href}
                  className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-900/5"
                >
                  <span className={`grid size-12 shrink-0 place-items-center rounded-xl text-white ${e.tone}`}>
                    <e.icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{e.tag}</span>
                      <span className="flex items-center gap-1 text-slate-500">
                        <CalendarDays className="size-3.5" />
                        {e.date}
                      </span>
                    </span>
                    <span className="mt-1 block font-semibold text-slate-900">{e.title}</span>
                    <span className="mt-0.5 block text-sm text-slate-600">{e.text}</span>
                  </span>
                  <ArrowRight className="mt-1 size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-[#294898]" />
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Research + Tools split */}
      <section className="mx-auto grid max-w-7xl gap-5 px-4 pb-6 sm:px-6 lg:grid-cols-2 lg:px-8">
        <Reveal>
          <div className="relative h-full overflow-hidden rounded-3xl border border-violet-100 bg-gradient-to-br from-violet-50 to-white p-8">
            <IconBadge icon={LibraryBig} tone="violet" size="lg" />
            <h3 className="mt-5 text-2xl font-bold tracking-tight">Research Repositories</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">
              Final-year projects, published papers, open datasets and source code — so every new idea builds on the last one.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              {["Theses", "Papers", "Datasets", "Source code"].map((t) => (
                <span key={t} className="rounded-full border border-violet-200 bg-white px-3 py-1 text-xs font-medium text-violet-700">
                  {t}
                </span>
              ))}
            </div>
            <Link href="/research" className="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-violet-700 hover:underline">
              Search the repository
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </Reveal>
        <Reveal delay={100}>
          <div className="relative h-full overflow-hidden rounded-3xl border border-amber-100 bg-gradient-to-br from-amber-50 to-white p-8">
            <IconBadge icon={Bot} tone="amber" size="lg" />
            <h3 className="mt-5 text-2xl font-bold tracking-tight">Apps &amp; AI tools</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">
              Results, timetables and coding assignments in SAMS — and AI assistants that explain, review and summarise.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-2 sm:max-w-sm">
              {[
                { icon: GraduationCap, t: "SAMS" },
                { icon: Code2, t: "Code Editor" },
                { icon: CalendarDays, t: "Timetable" },
                { icon: Bot, t: "AI Assistant" },
              ].map((x) => (
                <span key={x.t} className="flex items-center gap-2 rounded-xl border border-amber-200/70 bg-white px-3 py-2 text-xs font-medium text-slate-700">
                  <x.icon className="size-4 text-amber-600" />
                  {x.t}
                </span>
              ))}
            </div>
            <Link href="/tools" className="mt-8 inline-flex items-center gap-1.5 text-sm font-semibold text-amber-700 hover:underline">
              Open tools
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </Reveal>
      </section>

      <CtaBand
        title="Students and staff — your work lives in SAMS"
        text="Marks, timetables, coding assignments and results. Sign in with your student ID or phone number."
        primary={{ label: "Sign in to SAMS", href: "/login" }}
        secondary={{ label: "Explore tools", href: "/tools" }}
      />
    </>
  );
}

function Hero() {
  return (
    <section className="site-paper relative overflow-hidden border-b border-[#d4dcef]">
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-12 text-center sm:px-6 sm:pb-20 sm:pt-14 lg:px-8">
        <h1 className="mx-auto max-w-4xl font-[family-name:var(--font-display)] text-[2.5rem] font-bold leading-[1.04] tracking-[-0.025em] text-[#1d3578] sm:text-[3.4rem] lg:text-[3.9rem]">
          Engineering and computing, learned by building.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-slate-600">
          Open a networking or programming lab from your laptop, join the faculty&apos;s events, search past
          research and use the apps FECT students rely on every day.
        </p>
        <SiteSearch />
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/labs"
            className="inline-flex items-center gap-2 rounded-xl bg-[#294898] px-6 py-3.5 text-sm font-semibold text-white shadow-[0_3px_0_0_#1d3578] transition-all hover:-translate-y-0.5 hover:bg-[#22408a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
          >
            <FlaskConical className="size-4" />
            Open the labs
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-xl border-2 border-[#294898]/20 bg-white px-6 py-3 text-sm font-semibold text-[#1d3578] transition-colors hover:border-[#294898]/50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
          >
            Sign in to SAMS
          </Link>
        </div>

        <div className="mt-12">
          <LabEmulator />
        </div>

        <DeanWelcome />
      </div>
    </section>
  );
}

// Under the circuit board: the Dean's welcome — his portrait standing in a
// navy panel, one line of his message, and what FECT Hub gives students.
// Full message on /about#leadership.
const HUB_PARTS = [
  { icon: FlaskConical, label: "Virtual labs" },
  { icon: PartyPopper, label: "Events" },
  { icon: LibraryBig, label: "Research" },
  { icon: GraduationCap, label: "SAMS" },
];

function DeanWelcome() {
  return (
    <Reveal className="mx-auto mt-20 max-w-5xl text-left sm:mt-24">
      <article className="grid overflow-visible rounded-[28px] border border-[#d4dcef] bg-white shadow-[0_30px_70px_-40px_rgba(29,53,120,0.55)] md:grid-cols-[340px_1fr]">
        {/* portrait panel: the cut-out stands on the panel and rises above it */}
        <div className="relative h-72 rounded-t-[28px] bg-gradient-to-b from-[#3359b4] to-[#1d3578] md:h-auto md:rounded-l-[28px] md:rounded-tr-none">
          <div aria-hidden className="absolute inset-0 overflow-hidden rounded-[inherit]">
            <div className="absolute inset-0 site-circuit-lines opacity-50" />
            <div className="absolute left-1/2 top-[54%] size-[250px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-white/[0.06]" />
            <div className="absolute left-1/2 top-[54%] size-[330px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-[#73e89c]/30" />
          </div>
          <div className="absolute inset-0" style={{ clipPath: "inset(-30% 0 0 0 round 0 0 0 28px)" }}>
            <Image
              src="/images/dean-cutout.webp"
              alt="Eng. Abdullahi Mohamud Amir, Dean of the Faculty of Engineering & Computer Technology"
              width={1078}
              height={1083}
              sizes="340px"
              className="absolute bottom-0 left-1/2 h-[112%] w-auto max-w-none -translate-x-1/2 drop-shadow-[0_18px_24px_rgba(5,15,45,0.5)]"
            />
          </div>
          <div className="absolute inset-x-4 bottom-4 rounded-2xl bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
            <p className="font-[family-name:var(--font-display)] text-[15px] font-bold leading-tight text-[#1d3578]">
              Eng. Abdullahi Mohamud Amir
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500">Dean, Faculty of Engineering &amp; Computer Technology</p>
          </div>
        </div>

        <div className="relative px-6 py-9 sm:px-11 sm:py-12">
          <Quote aria-hidden className="absolute right-8 top-8 size-16 fill-[#e9eef9] text-[#e9eef9] sm:size-20" />
          <p className="relative text-sm font-semibold text-[#2fa866]">A word from the Dean</p>
          <blockquote className="relative mt-3 font-[family-name:var(--font-display)] text-[1.6rem] font-bold leading-[1.2] tracking-[-0.01em] text-[#1d3578] sm:text-[2.1rem]">
            Who will build the Somalia of the next twenty years? The answer is our students.
          </blockquote>
          <div className="mt-5 h-1 w-14 rounded-full bg-[#73e89c]" />
          <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-slate-600">
            FECT Hub is where they get there &mdash; everything the faculty offers its students, in one place.
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {HUB_PARTS.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2 rounded-full border border-[#d4dcef] bg-[#f6f8fd] px-3.5 py-1.5 text-[13px] font-medium text-[#1d3578]"
              >
                <Icon className="size-4 text-[#294898]" />
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/about#leadership"
              className="inline-flex items-center gap-2 rounded-xl bg-[#294898] px-5 py-3 text-sm font-semibold text-white shadow-[0_3px_0_0_#1d3578] transition-all hover:-translate-y-0.5 hover:bg-[#22408a] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
            >
              Read the full message
              <ArrowRight className="size-4" />
            </Link>
            <Link
              href="/about"
              className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-[#294898] hover:bg-[#f3f6fc] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50"
            >
              About the faculty
            </Link>
          </div>
        </div>
      </article>
    </Reveal>
  );
}

// One "door" on the home page: what the section is, the things inside it
// (taken from the site menu, so they never drift apart) and where to go.
const DOOR_TONE = {
  blue: { line: "bg-[#294898]", tile: "bg-[#e9eef9] text-[#294898]" },
  green: { line: "bg-[#2fa866]", tile: "bg-[#e4f7ec] text-[#1f8f52]" },
  violet: { line: "bg-[#7c3aed]", tile: "bg-[#f1eafe] text-[#6d28d9]" },
  amber: { line: "bg-[#f59e0b]", tile: "bg-[#fff3dc] text-[#b45309]" },
} as const;

function Door({ door, featured }: { door: (typeof pillars)[number]; featured: boolean }) {
  const Icon = door.icon;
  const inside = SITE_NAV.find((n) => n.href === door.href)?.children ?? [];
  const tone = DOOR_TONE[door.tone];
  return (
    <Link
      href={door.href}
      className={`group relative flex h-full flex-col overflow-hidden rounded-3xl border p-7 transition-all duration-300 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#73e89c]/50 sm:p-8 ${
        featured
          ? "border-[#1d3578] bg-gradient-to-br from-[#3359b4] via-[#294898] to-[#1d3578] text-white shadow-[0_30px_60px_-30px_rgba(29,53,120,0.7)]"
          : "border-[#d4dcef] bg-white shadow-[0_20px_45px_-35px_rgba(29,53,120,0.5)] hover:border-[#294898]/30 hover:shadow-[0_30px_60px_-35px_rgba(29,53,120,0.55)]"
      }`}
    >
      {featured ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 site-circuit-lines opacity-40" />
      ) : (
        <span aria-hidden className={`absolute inset-x-0 top-0 h-1 ${tone.line}`} />
      )}

      <div className="relative flex items-start gap-4">
        <span
          className={`grid size-14 shrink-0 place-items-center rounded-2xl ${
            featured ? "bg-white/15 text-[#73e89c] ring-1 ring-white/20" : tone.tile
          }`}
        >
          <Icon className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            className={`font-[family-name:var(--font-display)] text-[1.45rem] font-bold leading-tight ${
              featured ? "text-white" : "text-[#1d3578]"
            }`}
          >
            {door.title}
          </h3>
          <p className={`mt-2 text-[15px] leading-relaxed ${featured ? "text-blue-100/90" : "text-slate-600"}`}>{door.text}</p>
        </div>
        <span
          aria-hidden
          className={`hidden size-10 shrink-0 place-items-center rounded-full transition-all duration-300 group-hover:translate-x-0.5 sm:grid ${
            featured ? "bg-[#73e89c] text-[#1d3578]" : "bg-[#f3f6fc] text-[#294898] group-hover:bg-[#294898] group-hover:text-white"
          }`}
        >
          <ArrowUpRight className="size-5" />
        </span>
      </div>

      {inside.length > 0 && (
        <ul className="relative mt-6 flex flex-wrap gap-2">
          {inside.map(({ label, icon: ItemIcon }) => (
            <li
              key={label}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium ${
                featured ? "bg-white/10 text-white ring-1 ring-white/15" : "border border-[#e3e9f5] bg-[#f8faff] text-[#1d3578]"
              }`}
            >
              <ItemIcon className={`size-3.5 ${featured ? "text-[#73e89c]" : "text-[#294898]"}`} />
              {label}
            </li>
          ))}
        </ul>
      )}

      <span
        className={`relative mt-auto flex items-center gap-1.5 pt-7 text-sm font-semibold ${
          featured ? "text-[#73e89c]" : "text-[#294898]"
        }`}
      >
        {door.cta}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
      </span>
    </Link>
  );
}
