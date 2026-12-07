"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ClipboardList,
  FileClock,
  GraduationCap,
  LayoutGrid,
  List,
  Lock,
  School,
  SearchX,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { TableSearchInput } from "@/components/ui/table-search-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { assignCourseColors } from "@/lib/course-colors";
import { cn } from "@/lib/utils";
import type { MyCourseCard } from "./my-courses-queries";

type ModeFilter = "ALL" | "FT" | "PT";
const ALL_SEMESTERS = "all";

export function MyCoursesClient({
  courses,
  firstName,
}: {
  courses: MyCourseCard[];
  firstName: string;
}) {
  const semesters = useMemo(() => {
    const seen = new Map<string, { id: string; label: string; active: boolean }>();
    for (const c of courses) {
      if (!seen.has(c.semesterId)) {
        seen.set(c.semesterId, { id: c.semesterId, label: c.semesterLabel, active: c.semesterActive });
      }
    }
    return [...seen.values()];
  }, [courses]);

  const activeSemester = semesters.find((s) => s.active);
  const [semesterId, setSemesterId] = useState<string>(activeSemester?.id ?? ALL_SEMESTERS);
  const [mode, setMode] = useState<ModeFilter>("ALL");
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");

  const colors = useMemo(() => assignCourseColors(courses.map((c) => c.courseName)), [courses]);

  const inSemester = useMemo(
    () => courses.filter((c) => semesterId === ALL_SEMESTERS || c.semesterId === semesterId),
    [courses, semesterId]
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inSemester.filter((c) => {
      if (mode !== "ALL" && c.studyMode !== mode) return false;
      if (!q) return true;
      return `${c.courseName} ${c.courseCode} ${c.classLabel}`.toLowerCase().includes(q);
    });
  }, [inSemester, mode, query]);

  const stats = useMemo(() => {
    const courseNames = new Set(inSemester.map((c) => c.courseName));
    return {
      courses: courseNames.size,
      classes: inSemester.length,
      students: inSemester.reduce((n, c) => n + c.students, 0),
      drafts: inSemester.reduce((n, c) => n + c.assessments.draft, 0),
      sessions: inSemester.reduce((n, c) => n + c.sessionsPerWeek, 0),
    };
  }, [inSemester]);

  const modeCounts = {
    ALL: inSemester.length,
    FT: inSemester.filter((c) => c.studyMode === "FT").length,
    PT: inSemester.filter((c) => c.studyMode === "PT").length,
  };

  const selectedSemester = semesters.find((s) => s.id === semesterId);

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1c3d78] via-[#204788] to-[#2a5aa8] p-6 text-white shadow-lg sm:p-7">
        <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-emerald-400/20 blur-3xl" />
        <div className="relative flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-white/70 uppercase">
            <Sparkles className="size-3.5" /> My Courses
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back, {firstName}</h1>
          <p className="text-sm text-white/75">
            {selectedSemester
              ? `You're teaching ${stats.classes} class${stats.classes === 1 ? "" : "es"} in ${selectedSemester.label}.`
              : `${courses.length} course assignment${courses.length === 1 ? "" : "s"} across all semesters.`}
          </p>
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <HeroStat icon={BookOpen} label="Courses" value={stats.courses} />
          <HeroStat icon={School} label="Classes" value={stats.classes} />
          <HeroStat icon={GraduationCap} label="Students" value={stats.students} />
          <HeroStat icon={CalendarDays} label="Sessions / week" value={stats.sessions} />
          <HeroStat
            icon={FileClock}
            label="Drafts to publish"
            value={stats.drafts}
            highlight={stats.drafts > 0}
            className="col-span-2 sm:col-span-1"
          />
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <TableSearchInput
          value={query}
          onChange={setQuery}
          delay={120}
          placeholder="Search course, code or class…"
          className="lg:w-80"
        />
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1 shadow-xs">
            {(
              [
                ["ALL", "All"],
                ["FT", "Fulltime"],
                ["PT", "Parttime"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                className={cn(
                  "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                  mode === key
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {label}
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[11px] tabular-nums",
                    mode === key ? "bg-white/20" : "bg-muted"
                  )}
                >
                  {modeCounts[key]}
                </span>
              </button>
            ))}
          </div>

          {semesters.length > 1 && (
            <Select
              value={semesterId}
              onValueChange={(v) => v && setSemesterId(v)}
              items={[
                { value: ALL_SEMESTERS, label: "All semesters" },
                ...semesters.map((s) => ({ value: s.id, label: s.label })),
              ]}
            >
              <SelectTrigger className="min-w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_SEMESTERS}>All semesters</SelectItem>
                {semesters.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                    {s.active ? " · current" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <div className="ml-auto inline-flex rounded-xl border border-border bg-card p-1 shadow-xs">
            <ViewButton active={view === "grid"} onClick={() => setView("grid")} label="Card view">
              <LayoutGrid className="size-4" />
            </ViewButton>
            <ViewButton active={view === "list"} onClick={() => setView("list")} label="List view">
              <List className="size-4" />
            </ViewButton>
          </div>
        </div>
      </div>

      {/* Content */}
      {courses.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No courses yet"
          text="You haven't been assigned to teach any course yet. Your courses will appear here once the faculty assigns them."
        />
      ) : visible.length === 0 ? (
        <EmptyState icon={SearchX} title="No matches" text="Nothing matches your search or filters." />
      ) : view === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((c) => (
            <CourseCard key={c.id} course={c} color={colors.get(c.courseName)?.hex ?? "#204788"} />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
          {visible.map((c, i) => (
            <CourseRow
              key={c.id}
              course={c}
              color={colors.get(c.courseName)?.hex ?? "#204788"}
              last={i === visible.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HeroStat({
  icon: Icon,
  label,
  value,
  highlight,
  className,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm",
        highlight && "border-amber-300/50 bg-amber-400/20",
        className
      )}
    >
      <div
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/15",
          highlight && "bg-amber-400/40"
        )}
      >
        <Icon className="size-5" />
      </div>
      <div className="min-w-0">
        <div className="text-xl leading-none font-semibold tabular-nums">{value}</div>
        <div className="mt-1 text-xs leading-tight text-white/75">{label}</div>
      </div>
    </div>
  );
}

function ViewButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-8 items-center justify-center rounded-lg transition-colors",
        active ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

function ModeBadge({ mode }: { mode: MyCourseCard["studyMode"] }) {
  if (!mode) return null;
  return (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        mode === "FT" ? "bg-sky-100 text-sky-800" : "bg-violet-100 text-violet-800"
      )}
    >
      {mode === "FT" ? "Fulltime" : "Parttime"}
    </span>
  );
}

function CourseCard({ course: c, color }: { course: MyCourseCard; color: string }) {
  const publishedPct = c.assessments.total
    ? Math.round(((c.assessments.published + c.assessments.closed) / c.assessments.total) * 100)
    : 0;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-transparent hover:shadow-[0_14px_40px_-12px_rgb(15_23_42/0.25)]">
      <div className="h-1.5 w-full" style={{ background: color }} />
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <div
            className="flex size-12 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3"
            style={{ background: `${color}1f`, color }}
          >
            <BookOpen className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 leading-snug font-semibold text-foreground">{c.courseName}</h3>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">{c.courseCode}</p>
          </div>
          {c.semesterClosed && (
            <span
              title="Semester closed — read-only"
              className="flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              <Lock className="size-3" /> Closed
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium">
            <School className="size-3.5 text-muted-foreground" />
            {c.classLabel}
          </span>
          <ModeBadge mode={c.studyMode} />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <MiniStat icon={UsersRound} value={c.students} label="Students" />
          <MiniStat icon={ClipboardList} value={c.assessments.total} label="Assessments" />
          <MiniStat icon={CalendarDays} value={c.sessionsPerWeek} label="Sessions/wk" />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Results published</span>
            {c.assessments.draft > 0 ? (
              <span className="flex items-center gap-1 font-medium text-amber-700">
                <FileClock className="size-3.5" />
                {c.assessments.draft} draft{c.assessments.draft === 1 ? "" : "s"}
              </span>
            ) : (
              <span className="font-medium text-foreground tabular-nums">
                {c.assessments.total ? `${publishedPct}%` : "—"}
              </span>
            )}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full transition-[width] duration-700"
              style={{ width: `${publishedPct}%`, background: color }}
            />
          </div>
        </div>

        <div className="mt-auto flex items-center gap-2 pt-1">
          <Button
            className="flex-1"
            nativeButton={false}
            render={<Link href={`/lecturer/assignments/${c.id}`} />}
          >
            Assessments
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            title="Groups"
            aria-label="Groups"
            nativeButton={false}
            render={<Link href={`/lecturer/assignments/${c.id}/groups`} />}
          >
            <UsersRound className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            title="Reports"
            aria-label="Reports"
            nativeButton={false}
            render={<Link href="/lecturer/reports" />}
          >
            <BarChart3 className="size-4" />
          </Button>
        </div>
      </div>
    </article>
  );
}

function MiniStat({
  icon: Icon,
  value,
  label,
}: {
  icon: React.ElementType;
  value: number;
  label: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-xl bg-muted/50 px-2 py-2.5 text-center">
      <Icon className="size-4 text-muted-foreground" />
      <span className="text-base leading-tight font-semibold tabular-nums">{value}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

function CourseRow({ course: c, color, last }: { course: MyCourseCard; color: string; last: boolean }) {
  return (
    <Link
      href={`/lecturer/assignments/${c.id}`}
      className={cn(
        "group flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-primary/[0.04] sm:flex-row sm:items-center",
        !last && "border-b border-border/70"
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div
          className="flex size-10 shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${color}1f`, color }}
        >
          <BookOpen className="size-5" />
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold">{c.courseName}</div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono">{c.courseCode}</span>
            <span>·</span>
            <span>{c.classLabel}</span>
            <ModeBadge mode={c.studyMode} />
          </div>
        </div>
      </div>
      <div className="flex items-center gap-4 text-sm text-muted-foreground sm:gap-6">
        <span className="flex items-center gap-1.5" title="Students">
          <UsersRound className="size-4" />
          <span className="font-medium text-foreground tabular-nums">{c.students}</span>
        </span>
        <span className="flex items-center gap-1.5" title="Assessments">
          <ClipboardList className="size-4" />
          <span className="font-medium text-foreground tabular-nums">{c.assessments.total}</span>
        </span>
        <span className="flex items-center gap-1.5" title="Sessions per week">
          <CalendarDays className="size-4" />
          <span className="font-medium text-foreground tabular-nums">{c.sessionsPerWeek}</span>
        </span>
        {c.assessments.draft > 0 && (
          <span className="flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
            <FileClock className="size-3.5" />
            {c.assessments.draft}
          </span>
        )}
        <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary sm:ml-0" />
      </div>
    </Link>
  );
}

function EmptyState({
  icon: Icon,
  title,
  text,
}: {
  icon: React.ElementType;
  title: string;
  text: string;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Icon className="size-7" />
      </div>
      <div className="font-semibold">{title}</div>
      <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
