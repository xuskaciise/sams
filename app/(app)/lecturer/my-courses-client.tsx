"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  FileClock,
  GraduationCap,
  LayoutGrid,
  Link2,
  List,
  Lock,
  School,
  SearchX,
  Sparkles,
  UsersRound,
  Zap,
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
import { courseGroupKey, type MyResultLink } from "./my-courses-shared";
import { ResultLinkButton } from "./result-link-dialog";

type ModeFilter = "ALL" | "FT" | "PT";
const ALL_SEMESTERS = "all";

interface CourseGroup {
  key: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  semesterId: string;
  semesterLabel: string;
  semesterClosed: boolean;
  classes: MyCourseCard[];
  students: number;
  assessments: number;
  drafts: number;
  published: number;
  sessions: number;
}

function groupCourses(cards: MyCourseCard[]): CourseGroup[] {
  const map = new Map<string, CourseGroup>();
  for (const c of cards) {
    const key = courseGroupKey(c.courseId, c.semesterId);
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        courseId: c.courseId,
        courseName: c.courseName,
        courseCode: c.courseCode,
        semesterId: c.semesterId,
        semesterLabel: c.semesterLabel,
        semesterClosed: c.semesterClosed,
        classes: [],
        students: 0,
        assessments: 0,
        drafts: 0,
        published: 0,
        sessions: 0,
      };
      map.set(key, g);
    }
    g.classes.push(c);
    g.students += c.students;
    g.assessments += c.assessments.total;
    g.drafts += c.assessments.draft;
    g.published += c.assessments.published + c.assessments.closed;
    g.sessions += c.sessionsPerWeek;
  }
  const groups = [...map.values()];
  for (const g of groups) g.classes.sort((a, b) => a.classLabel.localeCompare(b.classLabel));
  return groups.sort((a, b) => a.courseName.localeCompare(b.courseName));
}

export function MyCoursesClient({
  courses,
  links,
  firstName,
}: {
  courses: MyCourseCard[];
  links: Record<string, MyResultLink>;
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

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = inSemester.filter((c) => {
      if (mode !== "ALL" && c.studyMode !== mode) return false;
      if (!q) return true;
      return `${c.courseName} ${c.courseCode} ${c.classLabel}`.toLowerCase().includes(q);
    });
    return groupCourses(filtered);
  }, [inSemester, mode, query]);

  const stats = useMemo(
    () => ({
      courses: new Set(inSemester.map((c) => courseGroupKey(c.courseId, c.semesterId))).size,
      classes: inSemester.length,
      students: inSemester.reduce((n, c) => n + c.students, 0),
      drafts: inSemester.reduce((n, c) => n + c.assessments.draft, 0),
      sessions: inSemester.reduce((n, c) => n + c.sessionsPerWeek, 0),
    }),
    [inSemester]
  );

  const modeCounts = {
    ALL: inSemester.length,
    FT: inSemester.filter((c) => c.studyMode === "FT").length,
    PT: inSemester.filter((c) => c.studyMode === "PT").length,
  };

  const selectedSemester = semesters.find((s) => s.id === semesterId);
  const allGroups = useMemo(() => groupCourses(inSemester), [inSemester]);
  const [linkKey, setLinkKey] = useState<string>("");
  const linkGroup = allGroups.find((g) => g.key === linkKey) ?? allGroups[0];
  const colorOf = (name: string) => colors.get(name)?.hex ?? "#204788";

  return (
    <div className="flex flex-col gap-6">
      {/* Header — white with a thin brand line */}
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="h-1 bg-gradient-to-r from-[#204788] via-[#3b6fc4] to-[#73E89C]" />
        <div className="p-6 sm:p-7">
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-primary uppercase">
              <Sparkles className="size-3.5" /> My Courses
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Welcome back, {firstName}</h1>
            <p className="text-sm text-muted-foreground">
              {selectedSemester
                ? `You're teaching ${stats.courses} course${stats.courses === 1 ? "" : "s"} across ${stats.classes} class${stats.classes === 1 ? "" : "es"} in ${selectedSemester.label}.`
                : `${courses.length} course assignment${courses.length === 1 ? "" : "s"} across all semesters.`}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <HeaderStat icon={BookOpen} label="Courses" value={stats.courses} tone="blue" />
            <HeaderStat icon={School} label="Classes" value={stats.classes} tone="indigo" />
            <HeaderStat icon={GraduationCap} label="Students" value={stats.students} tone="emerald" />
            <HeaderStat icon={CalendarDays} label="Sessions / week" value={stats.sessions} tone="sky" />
            <HeaderStat
              icon={FileClock}
              label="Drafts to publish"
              value={stats.drafts}
              tone={stats.drafts > 0 ? "amber" : "slate"}
              className="col-span-2 sm:col-span-1"
            />
          </div>

          {linkGroup && (
            <div className="mt-5 flex flex-col gap-3 rounded-xl border border-primary/15 bg-primary/[0.03] p-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3 sm:flex-1">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <Link2 className="size-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold">Public results page</div>
                  <div className="text-xs text-muted-foreground">
                    Pick a course and share one link — students enter their ID and see their marks.
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Select
                  value={linkGroup.key}
                  onValueChange={(v) => v && setLinkKey(v)}
                  items={allGroups.map((g) => ({ value: g.key, label: g.courseName }))}
                >
                  <SelectTrigger className="w-full sm:w-64">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {allGroups.map((g) => (
                      <SelectItem key={g.key} value={g.key}>
                        {g.courseName}
                        <span className="text-xs text-muted-foreground">· {g.classes.length} classes</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ResultLinkButton
                  key={linkGroup.key}
                  courseId={linkGroup.courseId}
                  semesterId={linkGroup.semesterId}
                  courseName={linkGroup.courseName}
                  classCount={linkGroup.classes.length}
                  initial={links[linkGroup.key] ?? null}
                  label={links[linkGroup.key] ? "Open link" : "Generate link"}
                />
              </div>
            </div>
          )}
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
      ) : groups.length === 0 ? (
        <EmptyState icon={SearchX} title="No matches" text="Nothing matches your search or filters." />
      ) : view === "grid" ? (
        <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {groups.map((g) => (
            <CourseGroupCard
              key={g.key}
              group={g}
              color={colorOf(g.courseName)}
              link={links[g.key] ?? null}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {groups.map((g) => (
            <CourseGroupList key={g.key} group={g} color={colorOf(g.courseName)} link={links[g.key] ?? null} />
          ))}
        </div>
      )}
    </div>
  );
}

const TONES = {
  blue: "bg-blue-50 text-blue-700",
  indigo: "bg-indigo-50 text-indigo-700",
  emerald: "bg-emerald-50 text-emerald-700",
  sky: "bg-sky-50 text-sky-700",
  amber: "bg-amber-100 text-amber-700",
  slate: "bg-slate-100 text-slate-600",
} as const;

function HeaderStat({
  icon: Icon,
  label,
  value,
  tone,
  className,
}: {
  icon: React.ElementType;
  label: string;
  value: number;
  tone: keyof typeof TONES;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border border-border bg-background/60 p-3.5 transition-colors hover:bg-background",
        tone === "amber" && "border-amber-200 bg-amber-50/60",
        className
      )}
    >
      <div className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", TONES[tone])}>
        <Icon className="size-5" />
      </div>
      <div className="min-w-0">
        <div className="text-2xl leading-none font-semibold text-foreground tabular-nums">{value}</div>
        <div className="mt-1 text-xs leading-tight text-muted-foreground">{label}</div>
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

function CourseGroupCard({
  group: g,
  color,
  link,
}: {
  group: CourseGroup;
  color: string;
  link: MyResultLink | null;
}) {
  const [open, setOpen] = useState(true);
  const pct = g.assessments ? Math.round((g.published / g.assessments) * 100) : 0;
  const single = g.classes.length === 1;

  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-shadow hover:shadow-[0_12px_32px_-14px_rgb(15_23_42/0.22)]">
      <div className="flex flex-col gap-3.5 p-4">
        {/* Header */}
        <div className="flex items-start gap-3">
          <div
            className="flex size-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: `${color}1f`, color }}
          >
            <BookOpen className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate leading-snug font-semibold text-foreground" title={g.courseName}>
              {g.courseName}
            </h3>
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{g.courseCode}</span> · {g.semesterLabel}
            </p>
          </div>
          {g.semesterClosed && (
            <span className="flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Lock className="size-3" /> Closed
            </span>
          )}
        </div>

        {/* Stat chips */}
        <div className="flex flex-wrap gap-1.5 text-xs">
          <Chip icon={School} value={g.classes.length} label={g.classes.length === 1 ? "class" : "classes"} />
          <Chip icon={UsersRound} value={g.students} label="students" />
          <Chip icon={ClipboardList} value={g.assessments} label="assessments" />
          {g.drafts > 0 && (
            <span className="flex items-center gap-1 rounded-md bg-amber-100 px-2 py-1 font-medium text-amber-800">
              <FileClock className="size-3.5" />
              {g.drafts} draft{g.drafts === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {/* Thin published bar */}
        <div className="h-1 overflow-hidden rounded-full bg-muted" title={`Results published: ${pct}%`}>
          <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: color }} />
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {single ? (
            <>
              <Button size="sm" className="flex-1" nativeButton={false} render={<Link href={`/lecturer/assignments/${g.classes[0].id}`} />}>
                Open class <ArrowRight className="size-3.5" />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                title="Groups"
                aria-label="Groups"
                nativeButton={false}
                render={<Link href={`/lecturer/assignments/${g.classes[0].id}/groups`} />}
              >
                <UsersRound className="size-4" />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant={open ? "default" : "outline"}
              className="flex-1"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
            >
              <School className="size-3.5" />
              {g.classes.length} classes
              <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} />
            </Button>
          )}
          <ResultLinkButton
            courseId={g.courseId}
            semesterId={g.semesterId}
            courseName={g.courseName}
            classCount={g.classes.length}
            initial={link}
            compact
          />
          <Button
            size="icon-sm"
            variant="outline"
            title="Live quizzes"
            aria-label="Live quizzes"
            nativeButton={false}
            render={<Link href={`/lecturer/quizzes?course=${encodeURIComponent(g.key)}`} />}
          >
            <Zap className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            title="Reports"
            aria-label="Reports"
            nativeButton={false}
            render={<Link href={`/lecturer/reports?course=${encodeURIComponent(g.key)}`} />}
          >
            <BarChart3 className="size-4" />
          </Button>
        </div>
      </div>

      {/* Class dropdown */}
      {!single && (
        <div
          className={cn(
            "grid transition-[grid-template-rows] duration-300 ease-out",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
        >
          <div className="overflow-hidden">
            <div className="border-t border-border bg-muted/20">
              {g.classes.map((c) => (
                <div key={c.id} className="flex items-center border-b border-border/60 last:border-0">
                  <Link
                    href={`/lecturer/assignments/${c.id}`}
                    tabIndex={open ? 0 : -1}
                    className="group/row flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-2 pl-4 text-sm transition-colors hover:bg-primary/[0.05]"
                  >
                  <School className="size-4 shrink-0 text-muted-foreground group-hover/row:text-primary" />
                  <span className="min-w-0 flex-1 truncate font-medium">{c.classLabel}</span>
                  <ModeBadge mode={c.studyMode} />
                  <span className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums" title="Students">
                    <UsersRound className="size-3.5" />
                    {c.students}
                  </span>
                  {c.assessments.draft > 0 && (
                    <span className="rounded bg-amber-100 px-1 text-[11px] font-medium text-amber-800" title="Drafts">
                      {c.assessments.draft}
                    </span>
                  )}
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover/row:translate-x-0.5 group-hover/row:text-primary" />
                  </Link>
                  <GroupsButton assignmentId={c.id} tabIndex={open ? 0 : -1} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

function GroupsButton({ assignmentId, tabIndex }: { assignmentId: string; tabIndex?: number }) {
  return (
    <Link
      href={`/lecturer/assignments/${assignmentId}/groups`}
      tabIndex={tabIndex}
      title="Groups"
      className="mr-2 flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
    >
      <UsersRound className="size-3.5" />
      Groups
    </Link>
  );
}

function Chip({ icon: Icon, value, label }: { icon: React.ElementType; value: number; label: string }) {
  return (
    <span className="flex items-center gap-1 rounded-md bg-muted/70 px-2 py-1 text-muted-foreground">
      <Icon className="size-3.5" />
      <span className="font-semibold text-foreground tabular-nums">{value}</span>
      {label}
    </span>
  );
}

function CourseGroupList({
  group: g,
  color,
  link,
}: {
  group: CourseGroup;
  color: string;
  link: MyResultLink | null;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `${color}1f`, color }}>
          <BookOpen className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{g.courseName}</div>
          <div className="text-xs text-muted-foreground">
            <span className="font-mono">{g.courseCode}</span> · {g.classes.length} class{g.classes.length === 1 ? "" : "es"} ·{" "}
            {g.students} students
          </div>
        </div>
        <ResultLinkButton
          courseId={g.courseId}
          semesterId={g.semesterId}
          courseName={g.courseName}
          classCount={g.classes.length}
          initial={link}
        />
      </div>
      {g.classes.map((c) => (
        <div key={c.id} className="flex items-center border-b border-border/70 last:border-0">
        <Link
          href={`/lecturer/assignments/${c.id}`}
          className="group flex min-w-0 flex-1 flex-wrap items-center gap-3 px-4 py-3 hover:bg-primary/[0.04]"
        >
          <School className="size-4 text-muted-foreground" />
          <span className="text-sm font-medium">{c.classLabel}</span>
          <ModeBadge mode={c.studyMode} />
          <div className="ml-auto flex items-center gap-4 text-sm text-muted-foreground">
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
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          </div>
        </Link>
        <GroupsButton assignmentId={c.id} />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text }: { icon: React.ElementType; title: string; text: string }) {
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
