import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  ClipboardCheck,
  Code2,
  FileSearch,
  GraduationCap,
  Languages,
  LayoutGrid,
  Lightbulb,
  MessageSquareText,
  PartyPopper,
  ShieldCheck,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Reveal } from "../reveal";
import { CtaBand, IconBadge, PageHero } from "../site-ui";

export const metadata: Metadata = { title: "Tools — Apps & AI" };

type Tone = "blue" | "green" | "amber" | "violet" | "rose" | "cyan";
type Tool = { icon: LucideIcon; tone: Tone; name: string; text: string; who: string; status: "Live" | "Beta" | "Coming soon" };

const APPS: Tool[] = [
  { icon: GraduationCap, tone: "blue", name: "SAMS", text: "Assessments, marks and results for every course — published marks reach students instantly.", who: "Students · Lecturers · Staff", status: "Live" },
  { icon: Code2, tone: "green", name: "Online Code Editor", text: "A VS Code-style editor with live preview for coding assignments — no installation needed.", who: "Students · Lecturers", status: "Live" },
  { icon: CalendarDays, tone: "cyan", name: "Class Timetable", text: "Your weekly schedule and today's sessions, with rooms and lecturers.", who: "Students · Lecturers", status: "Live" },
  { icon: ClipboardCheck, tone: "violet", name: "Results Links", text: "Lecturers share one link per course; students check their published marks by ID.", who: "Students · Lecturers", status: "Live" },
  { icon: PartyPopper, tone: "amber", name: "Event Planner", text: "Content calendars, team tasks and public landing pages for faculty events.", who: "Event teams", status: "Live" },
  { icon: ShieldCheck, tone: "rose", name: "Exam Office", text: "Special-exam periods and missed-exam records in one place.", who: "Exam office · Deans", status: "Live" },
];

const AI: Tool[] = [
  { icon: MessageSquareText, tone: "violet", name: "Study Assistant", text: "Ask questions about your course topics and get clear, step-by-step explanations.", who: "Students", status: "Beta" },
  { icon: Code2, tone: "green", name: "Code Reviewer", text: "Explains errors and suggests improvements — without writing the assignment for you.", who: "Students", status: "Coming soon" },
  { icon: FileSearch, tone: "blue", name: "Research Summariser", text: "Turns long papers and theses into short summaries with key findings.", who: "Students · Researchers", status: "Coming soon" },
  { icon: Languages, tone: "amber", name: "Somali ⇄ English Helper", text: "Translate technical terms and notes between Somali and English.", who: "Everyone", status: "Coming soon" },
];

const STATUS = {
  Live: "bg-emerald-50 text-emerald-700",
  Beta: "bg-violet-50 text-violet-700",
  "Coming soon": "bg-slate-100 text-slate-600",
} as const;

export default function ToolsPage() {
  return (
    <>
      <PageHero
        icon={Wrench}
        eyebrow="Tools"
        title="Apps and AI,"
        highlight="built for FECT."
        text="The platforms students and staff use every day — and the AI assistants that help you learn faster."
      >
        <div className="mt-8 flex flex-wrap gap-3">
          <a href="#apps" className="inline-flex items-center gap-2 rounded-full bg-[#1d3578] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#1d3578]/20">
            <LayoutGrid className="size-4" /> Apps
          </a>
          <a href="#ai" className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm">
            <Bot className="size-4 text-violet-600" /> AI
          </a>
        </div>
      </PageHero>

      <section id="apps" className="mx-auto max-w-7xl scroll-mt-24 px-4 py-20 sm:px-6 lg:px-8">
        <Heading icon={LayoutGrid} tone="blue" eyebrow="Apps" title="Platforms you can use today" />
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {APPS.map((t, i) => (
            <Reveal key={t.name} delay={(i % 3) * 90}>
              <ToolCard tool={t} href="/login" cta="Open in SAMS" />
            </Reveal>
          ))}
        </div>
      </section>

      <section id="ai" className="relative scroll-mt-24 overflow-hidden bg-gradient-to-b from-violet-50/70 to-white py-20">
        <div className="site-blob pointer-events-none absolute -right-24 top-10 size-96 rounded-full bg-violet-300/25 blur-3xl" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Heading icon={Sparkles} tone="violet" eyebrow="AI" title="Assistants that help you learn" />
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {AI.map((t, i) => (
              <Reveal key={t.name} delay={(i % 2) * 90}>
                <ToolCard tool={t} />
              </Reveal>
            ))}
          </div>
          <Reveal>
            <div className="mt-10 flex items-start gap-4 rounded-2xl border border-violet-200 bg-white p-6">
              <Lightbulb className="mt-0.5 size-6 shrink-0 text-violet-600" />
              <p className="text-sm leading-relaxed text-slate-600">
                <span className="font-semibold text-slate-900">Use AI to learn, not to copy.</span> Coding
                assignments in SAMS are written in the online editor, which blocks pasted code and warns
                lecturers about work that wasn&apos;t typed — so understand it, then write it yourself.
              </p>
            </div>
          </Reveal>
        </div>
      </section>

      <CtaBand
        title="All your apps, one sign-in"
        text="Your student ID or phone number opens SAMS, the code editor, timetables and results."
        primary={{ label: "Sign in to SAMS", href: "/login" }}
        secondary={{ label: "Virtual Labs", href: "/labs" }}
      />
    </>
  );
}

function Heading({ icon, tone, eyebrow, title }: { icon: LucideIcon; tone: Tone; eyebrow: string; title: string }) {
  return (
    <Reveal className="flex items-center gap-4">
      <IconBadge icon={icon} tone={tone} size="lg" />
      <div>
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-[#2fa866]">{eyebrow}</span>
        <h2 className="text-3xl font-bold tracking-tight">{title}</h2>
      </div>
    </Reveal>
  );
}

function ToolCard({ tool: t, href, cta }: { tool: Tool; href?: string; cta?: string }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <IconBadge icon={t.icon} tone={t.tone} size="lg" />
        <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS[t.status]}`}>
          {t.status === "Live" && <span className="site-live-dot size-1.5 rounded-full bg-emerald-500" />}
          {t.status}
        </span>
      </div>
      <h3 className="mt-5 text-lg font-semibold text-slate-900">{t.name}</h3>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{t.text}</p>
      <p className="mt-4 text-xs font-medium text-slate-400">{t.who}</p>
      {href && (
        <span className="mt-auto flex items-center gap-1.5 pt-5 text-sm font-semibold text-[#294898]">
          {cta}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
        </span>
      )}
    </>
  );
  const cls =
    "group flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-[#1d3578]/10";
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
