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
  ShieldCheck,
  Sparkles,
  Store,
  Trophy,
  Wrench,
} from "lucide-react";
import { Reveal } from "../reveal";
import { CtaBand, IconBadge, SectionHeading } from "../site-ui";

export const metadata: Metadata = {
  title: { absolute: "FECT Hub — Somali International University" },
};

const pillars = [
  {
    icon: FlaskConical,
    tone: "blue" as const,
    title: "Virtual Labs",
    text: "Networking, programming, electronics and cybersecurity labs you can open from any laptop — day or night.",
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

const stats = [
  { value: "12", label: "Virtual labs" },
  { value: "40+", label: "Events a year" },
  { value: "150+", label: "Research projects" },
  { value: "24/7", label: "Online access" },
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
    tone: "bg-[#204788]",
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

const marquee = [
  "Computer Science",
  "Information Technology",
  "Software Engineering",
  "Networking",
  "Cybersecurity",
  "Data Science",
  "Electronics",
  "Artificial Intelligence",
  "Cloud Computing",
  "Digital Business",
];

export default function HomePage() {
  return (
    <>
      <Hero />

      {/* Marquee of disciplines */}
      <div className="relative overflow-hidden border-y border-slate-200/70 bg-white py-4">
        <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-white to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-white to-transparent" />
        <div className="site-marquee flex w-max gap-10">
          {[...marquee, ...marquee].map((m, i) => (
            <span key={i} className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-slate-500">
              <Sparkles className="size-3.5 text-[#2fa866]" />
              {m}
            </span>
          ))}
        </div>
      </div>

      {/* Pillars */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <SectionHeading
          center
          eyebrow="Everything in one place"
          title="Four doors into FECT"
          text="Whether you're practicing a lab, joining an event, looking for a past project or opening an app — start here."
        />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {pillars.map((p, i) => (
            <Reveal key={p.href} delay={i * 90}>
              <Link
                href={p.href}
                className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1.5 hover:border-[#204788]/25 hover:shadow-xl hover:shadow-[#163563]/10"
              >
                <div className="pointer-events-none absolute -right-10 -top-10 size-32 rounded-full bg-[#eaf0f8] opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                <div className="relative">
                  <IconBadge icon={p.icon} tone={p.tone} size="lg" />
                  <h3 className="mt-5 text-lg font-semibold text-slate-900">{p.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{p.text}</p>
                </div>
                <span className="relative mt-auto flex items-center gap-1.5 pt-6 text-sm font-semibold text-[#204788]">
                  {p.cta}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Labs spotlight */}
      <section className="relative overflow-hidden bg-[#f4f7fc] py-20">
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
                className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#163563] px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-[#163563]/20 transition-transform hover:-translate-y-0.5"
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
            <Link href="/events" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#204788] hover:underline">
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
              <div className="absolute inset-0 bg-gradient-to-t from-[#0f2547] via-[#0f2547]/50 to-transparent" />
              <div className="relative mt-auto p-7 text-white">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#73e89c] px-3 py-1 text-xs font-bold text-[#0f2547]">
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
                  <ArrowRight className="mt-1 size-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-1 group-hover:text-[#204788]" />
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
    <section className="relative overflow-hidden bg-gradient-to-b from-[#f4f7fc] via-white to-white">
      <div className="site-grid-bg pointer-events-none absolute inset-0" />
      <div className="site-blob pointer-events-none absolute -left-32 -top-32 size-[28rem] rounded-full bg-[#4f7fd1]/20 blur-3xl" />
      <div className="site-blob pointer-events-none absolute -right-24 top-20 size-96 rounded-full bg-[#73e89c]/25 blur-3xl" />

      <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:px-8">
        <div>
          <Reveal>
            <span className="inline-flex items-center gap-2 rounded-full border border-[#204788]/15 bg-white/80 px-3 py-1.5 text-xs font-semibold text-[#204788] shadow-sm">
              <span className="site-live-dot size-2 rounded-full bg-emerald-500" />
              Faculty of Engineering &amp; Computer Technology
            </span>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight text-slate-900 sm:text-6xl">
              Learn by building.
              <br />
              <span className="site-gradient-text">Lead by innovating.</span>
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              One home for FECT&apos;s virtual labs, campus events, research and the tools our students
              build — at Somali International University.
            </p>
          </Reveal>
          <Reveal delay={240}>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/labs"
                className="inline-flex items-center gap-2 rounded-full bg-[#163563] px-6 py-3.5 text-sm font-semibold text-white shadow-xl shadow-[#163563]/25 transition-all hover:-translate-y-0.5 hover:bg-[#204788]"
              >
                <FlaskConical className="size-4" />
                Explore Virtual Labs
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#204788]/40"
              >
                Sign in to SAMS
                <ArrowRight className="size-4" />
              </Link>
            </div>
          </Reveal>
          <Reveal delay={320}>
            <dl className="mt-12 grid max-w-xl grid-cols-2 gap-6 sm:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label}>
                  <dt className="text-2xl font-bold text-[#163563] sm:text-3xl">{s.value}</dt>
                  <dd className="mt-1 text-xs text-slate-500">{s.label}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>

        {/* Collage */}
        <Reveal delay={200} className="relative mx-auto w-full max-w-lg">
          <div className="relative aspect-[4/4.2]">
            <div className="absolute inset-x-6 top-4 bottom-10 overflow-hidden rounded-[2rem] shadow-2xl shadow-[#163563]/25">
              <Image
                src="/images/Digital-marketing.jpg"
                alt="FECT students presenting their project"
                fill
                priority
                sizes="(min-width: 1024px) 40vw, 90vw"
                className="object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0f2547]/50 via-transparent to-transparent" />
            </div>

            <div className="site-float absolute -left-2 top-10 w-52 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur">
              <div className="flex items-center gap-3">
                <IconBadge icon={Network} />
                <div>
                  <p className="text-sm font-semibold">Networking Lab</p>
                  <p className="flex items-center gap-1.5 text-xs text-emerald-600">
                    <span className="site-live-dot size-1.5 rounded-full bg-emerald-500" />
                    32 students online
                  </p>
                </div>
              </div>
            </div>

            <div className="site-float-slow absolute -right-2 top-1/3 w-56 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur">
              <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                <Code2 className="size-3.5 text-[#204788]" />
                index.html
              </p>
              <pre className="mt-2 overflow-hidden rounded-lg bg-[#0f2547] p-3 font-mono text-[11px] leading-relaxed text-blue-100">
                <span className="text-[#73e89c]">&lt;h1&gt;</span>Hello FECT<span className="text-[#73e89c]">&lt;/h1&gt;</span>
                {"\n"}
                <span className="text-amber-300">const</span> ideas = <span className="text-sky-300">Infinity</span>;
              </pre>
            </div>

            <div className="site-float absolute bottom-0 left-8 flex w-60 items-center gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-xl backdrop-blur">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#163563] text-center leading-none text-white">
                <span>
                  <span className="block text-[10px] font-medium text-blue-200">JAN</span>
                  <span className="block text-base font-bold">7</span>
                </span>
              </span>
              <div>
                <p className="text-sm font-semibold">Commerce Expo 2027</p>
                <p className="text-xs text-slate-500">Registration open</p>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
