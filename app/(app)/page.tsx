import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarRange,
  ClipboardList,
  FilePenLine,
  GraduationCap,
  Layers,
  type LucideIcon,
  NotebookPen,
  School,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/components/ui/table";
import { getSessionContext } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getMyLeaveNotices,
  getMyLeaveHoursSummary,
} from "@/app/(app)/admin/daily-log/queries";
import { getMyTodayScheduleAsLecturer } from "@/app/(app)/today-schedule-actions";
import { TodayScheduleWidget } from "@/components/timetable/today-schedule-widget";
import { formatLeaveHours } from "@/lib/leave-hours";
import { formatClassLabel } from "@/lib/class-label";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { cn } from "@/lib/utils";

export default async function DashboardPage() {
  const ctx = await getSessionContext();
  if (!ctx) {
    redirect("/login");
  }
  const { user, roleNames } = ctx;

  // Landing priority ADMIN > DEAN > LECTURER > STUDENT (role names are
  // presentation only — every page/action still enforces permissions).
  // Single-role users land exactly where they did before RBAC.
  if (roleNames.includes("ADMIN")) {
    return <AdminOverview name={user.fullName} />;
  }
  if (roleNames.includes("DEAN")) {
    redirect("/dean");
  }
  if (roleNames.includes("LECTURER")) {
    return (
      <LecturerOverview
        name={user.fullName}
        userId={user.id}
        canViewOwnDailyLog={ctx.permissions.has("dailylog.view.own")}
        canViewOwnTimetable={ctx.permissions.has("timetable.view.own")}
      />
    );
  }
  if (roleNames.includes("STUDENT")) {
    redirect("/student");
  }
  if (roleNames.includes("EXAM_OFFICE")) {
    redirect("/exam-office");
  }
  if (ctx.permissions.has("event.content.own")) {
    redirect("/my-events");
  }

  // Custom-role-only user: nothing role-specific to show.
  return (
    <div className="flex flex-col gap-6">
      <Hero eyebrow="Dashboard" name={user.fullName}>
        Use the sidebar to get to your tools.
      </Hero>
    </div>
  );
}

/* ───────────────────────── Shared building blocks ───────────────────────── */

const HERO_PATTERN =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140' fill='none' stroke='#fff' stroke-width='1.3'>` +
      `<path d='M0 35h35l18 18h35M88 53v35l18 18h34M35 0v18l18 17M105 0v26h35M0 105h26l18-18h18M61 140v-26l18-18'/>` +
      `<g fill='#fff' stroke='none'><circle cx='88' cy='53' r='3'/><circle cx='35' cy='18' r='2.6'/><circle cx='105' cy='26' r='2.6'/><circle cx='61' cy='87' r='3'/></g>` +
      `</svg>`,
  );

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: CAMPUS_TIME_ZONE,
    }).format(new Date())
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function todayLabel() {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: CAMPUS_TIME_ZONE,
  }).format(new Date());
}

function Hero({
  eyebrow,
  name,
  children,
  aside,
}: {
  eyebrow: string;
  name: string;
  children?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  const firstName = name.trim().split(/\s+/)[0] ?? name;
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#204788] via-[#1d4280] to-[#163563] px-6 py-7 text-white shadow-[0_18px_40px_-20px_rgba(22,53,99,0.7)] sm:px-8 sm:py-8">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage: `url("${HERO_PATTERN}")`,
          backgroundSize: "140px 140px",
          maskImage: "linear-gradient(100deg, transparent 25%, #000 75%)",
          WebkitMaskImage: "linear-gradient(100deg, transparent 25%, #000 75%)",
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-20 -right-16 size-72 rounded-full bg-[#73E89C] opacity-[0.16] blur-3xl"
      />
      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
          <p className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.2em] text-[#73E89C] uppercase">
            <span className="h-[2px] w-5 rounded-full bg-[#73E89C]" />
            {eyebrow}
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-[28px]">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-white/65">{todayLabel()}</p>
          {children && (
            <p className="mt-3 max-w-xl text-sm text-white/80">{children}</p>
          )}
        </div>
        {aside}
      </div>
    </section>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  href,
  linkLabel,
  tone = "navy",
}: {
  label: string;
  value: number | string;
  icon: LucideIcon;
  href?: string;
  linkLabel?: string;
  tone?: "navy" | "green";
}) {
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(15,27,45,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#204788]/20 hover:shadow-[0_14px_30px_-16px_rgba(32,71,136,0.35)] sm:p-5">
      <div
        aria-hidden
        className={cn(
          "absolute inset-x-0 top-0 h-[3px] origin-left scale-x-0 transition-transform duration-300 group-hover:scale-x-100",
          tone === "green" ? "bg-[#73E89C]" : "bg-[#204788]"
        )}
      />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] leading-snug font-medium text-muted-foreground">
            {label}
          </p>
          <p className="mt-2 text-2xl font-semibold sm:text-3xl tracking-tight text-slate-900 tabular-nums">
            {typeof value === "number" ? value.toLocaleString() : value}
          </p>
        </div>
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-11",
            tone === "green"
              ? "bg-[#73E89C]/20 text-[#1f8a50]"
              : "bg-[#204788]/[0.08] text-[#204788]"
          )}
        >
          <Icon className="size-5" />
        </span>
      </div>
      {href && linkLabel && (
        <Link
          href={href}
          className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#204788] hover:text-[#163563]"
        >
          {linkLabel}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
    </div>
  );
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgba(15,27,45,0.04)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-[15px] font-semibold text-slate-900">{title}</h2>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function humanize(code: string) {
  const s = code.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const RELATIVE = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function relativeTime(date: Date) {
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return RELATIVE.format(diffSec, "second");
  if (abs < 3600) return RELATIVE.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return RELATIVE.format(Math.round(diffSec / 3600), "hour");
  if (abs < 604800) return RELATIVE.format(Math.round(diffSec / 86400), "day");
  return date.toLocaleDateString("en-GB", { timeZone: CAMPUS_TIME_ZONE });
}

function actionTone(action: string) {
  if (/FAIL|DELETE|DENY|LOCK|REJECT/.test(action)) return "bg-red-500";
  if (/CREATE|ADD|PUBLISH|SUCCESS|APPROVE/.test(action)) return "bg-[#2FA866]";
  return "bg-[#204788]";
}

/* ───────────────────────────────── Admin ───────────────────────────────── */

const QUICK_ACTIONS: {
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
}[] = [
  {
    label: "Add user",
    description: "Create staff accounts and assign roles",
    href: "/admin/users",
    icon: Users,
  },
  {
    label: "Register student",
    description: "Enrol a new student into a class",
    href: "/admin/students",
    icon: UserPlus,
  },
  {
    label: "Open semester",
    description: "Manage the academic calendar",
    href: "/admin/calendar?tab=semesters",
    icon: CalendarRange,
  },
  {
    label: "Assignments",
    description: "Link lecturers to courses and classes",
    href: "/admin/curriculum?tab=assignments",
    icon: ClipboardList,
  },
];

async function AdminOverview({ name }: { name: string }) {
  const [
    studentCount,
    lecturerCount,
    activeClassCount,
    courseCount,
    activeSemester,
    recentAudit,
  ] = await Promise.all([
    prisma.student.count(),
    prisma.user.count({
      where: {
        userRoles: { some: { role: { name: "LECTURER" } } },
        deletedAt: null,
        isActive: true,
      },
    }),
    prisma.class.count({
      where: { deletedAt: null, currentSemesterNumber: { not: null } },
    }),
    prisma.course.count({ where: { deletedAt: null } }),
    prisma.semester.findFirst({
      where: { isActive: true },
      include: { academicYear: true },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { user: { select: { fullName: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <Hero
        eyebrow="Administration"
        name={name}
        aside={
          <div className="flex min-w-[260px] items-center gap-4 rounded-xl border border-white/15 bg-white/[0.08] px-5 py-4 backdrop-blur-sm">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#73E89C] text-[#163563]">
              <CalendarRange className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">
                Active semester
              </p>
              {activeSemester ? (
                <>
                  <p className="truncate text-[15px] font-semibold">
                    {activeSemester.name}
                  </p>
                  <p className="text-xs text-white/60">
                    {activeSemester.academicYear.name}
                  </p>
                </>
              ) : (
                <Link
                  href="/admin/calendar?tab=semesters"
                  className="inline-flex items-center gap-1 text-[15px] font-semibold text-white hover:text-[#73E89C]"
                >
                  None — open one
                  <ArrowUpRight className="size-4" />
                </Link>
              )}
            </div>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Students"
          value={studentCount}
          icon={GraduationCap}
          href="/admin/students"
          linkLabel="Manage students"
        />
        <StatCard
          label="Lecturers"
          value={lecturerCount}
          icon={Users}
          href="/admin/lecturers"
          linkLabel="View lecturers"
          tone="green"
        />
        <StatCard
          label="Active classes"
          value={activeClassCount}
          icon={School}
          href="/admin/structure"
          linkLabel="Academic structure"
        />
        <StatCard
          label="Courses"
          value={courseCount}
          icon={BookOpen}
          href="/admin/curriculum"
          linkLabel="Open curriculum"
          tone="green"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel
          title="Recent activity"
          description="Latest actions recorded in the audit log"
          className="lg:col-span-2"
          action={
            <Link
              href="/admin/audit-logs"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#204788] hover:text-[#163563]"
            >
              View all
              <ArrowRight className="size-3.5" />
            </Link>
          }
        >
          {recentAudit.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              No activity yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {recentAudit.map((entry) => {
                const who = entry.user?.fullName ?? "System";
                return (
                  <li
                    key={entry.id}
                    className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-[#204788]/[0.025]"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#204788]/[0.07] text-[11px] font-semibold text-[#204788]">
                      {who
                        .split(/\s+/)
                        .map((w) => w[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-sm font-medium text-slate-800">
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full",
                            actionTone(entry.action)
                          )}
                        />
                        {humanize(entry.action)}
                        <span className="font-normal text-muted-foreground">
                          · {entry.entity}
                        </span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        by {who}
                      </p>
                    </div>
                    <time
                      dateTime={entry.createdAt.toISOString()}
                      title={entry.createdAt.toLocaleString("en-GB", {
                        timeZone: CAMPUS_TIME_ZONE,
                      })}
                      className="shrink-0 text-xs text-muted-foreground tabular-nums"
                    >
                      {relativeTime(entry.createdAt)}
                    </time>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Quick actions" description="Common administrative tasks">
          <div className="flex flex-col p-2">
            {QUICK_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <Link
                  key={action.href}
                  href={action.href}
                  className="group flex items-center gap-3.5 rounded-xl px-3 py-3 transition-colors hover:bg-[#204788]/[0.04]"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-white text-[#204788] shadow-[0_1px_2px_rgba(15,27,45,0.05)] transition-colors group-hover:border-[#204788] group-hover:bg-[#204788] group-hover:text-[#73E89C]">
                    <Icon className="size-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800">
                      {action.label}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {action.description}
                    </p>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-slate-300 transition-all group-hover:translate-x-0.5 group-hover:text-[#204788]" />
                </Link>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ──────────────────────────────── Lecturer ─────────────────────────────── */

async function LecturerOverview({
  name,
  userId,
  canViewOwnDailyLog,
  canViewOwnTimetable,
}: {
  name: string;
  userId: string;
  canViewOwnDailyLog: boolean;
  canViewOwnTimetable: boolean;
}) {
  const [assignedCourseCount, draftAssessments, myLeaveNotices, leaveHoursSummary, todaySchedule] =
    await Promise.all([
      prisma.lecturerCourseAssignment.count({ where: { lecturer: { userId } } }),
      prisma.assessment.findMany({
        where: {
          assignment: { lecturer: { userId } },
          status: "DRAFT",
          deletedAt: null,
        },
        include: { assignment: { include: { course: true, class: true } } },
        orderBy: { createdAt: "desc" },
      }),
      canViewOwnDailyLog ? getMyLeaveNotices(userId) : Promise.resolve([]),
      canViewOwnDailyLog
        ? getMyLeaveHoursSummary(userId)
        : Promise.resolve({ totalHours: 0, entryCount: 0, scopedToSemester: false }),
      canViewOwnTimetable ? getMyTodayScheduleAsLecturer() : Promise.resolve(null),
    ]);

  return (
    <div className="flex flex-col gap-6">
      <Hero
        eyebrow="Lecturer"
        name={name}
        aside={
          <Button
            nativeButton={false}
            render={<Link href="/lecturer" />}
            className="h-11 gap-2 rounded-xl bg-[#73E89C] px-5 font-semibold text-[#163563] shadow-none hover:bg-[#8af0ad]"
          >
            Go to My Courses
            <ArrowRight className="size-4" />
          </Button>
        }
      />

      {todaySchedule && (
        <TodayScheduleWidget
          initial={todaySchedule}
          refresh={getMyTodayScheduleAsLecturer}
          emptyLabel="No sessions scheduled for you today."
        />
      )}

      <div
        className={cn(
          "grid gap-4 sm:grid-cols-2",
          canViewOwnDailyLog && "xl:grid-cols-3"
        )}
      >
        <StatCard
          label="Assigned courses"
          value={assignedCourseCount}
          icon={Layers}
          href="/lecturer"
          linkLabel="My courses"
        />
        <StatCard
          label="Assessments needing attention"
          value={draftAssessments.length}
          icon={FilePenLine}
          tone="green"
        />
        {canViewOwnDailyLog && (
          <StatCard
            label={
              leaveHoursSummary.scopedToSemester
                ? "Leave this semester"
                : "Leave logged"
            }
            value={formatLeaveHours(leaveHoursSummary.totalHours)}
            icon={NotebookPen}
          />
        )}
      </div>

      <Panel
        title="Drafts not yet published"
        description="Enter results and publish to make marks visible to students"
      >
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead className="pl-5">Assessment</TableHead>
              <TableHead>Course</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-10 pr-5" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {draftAssessments.map((assessment) => (
              <TableRow key={assessment.id}>
                <TableCell className="pl-5 font-medium">{assessment.title}</TableCell>
                <TableCell className="text-muted-foreground">
                  {assessment.assignment.course.name} · {formatClassLabel(assessment.assignment.class)}
                </TableCell>
                <TableCell>
                  <Badge variant="draft">Draft</Badge>
                </TableCell>
                <TableCell className="pr-5">
                  <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/lecturer/assessments/${assessment.id}`} />}
                  >
                    Enter results
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {draftAssessments.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  Nothing needs attention — every assessment is published.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Panel>

      {canViewOwnDailyLog && (
        <Panel
          title="My Leave Notices"
          description={
            leaveHoursSummary.totalHours > 0
              ? `${formatLeaveHours(leaveHoursSummary.totalHours)} of leave${
                  leaveHoursSummary.scopedToSemester ? " this semester" : ""
                }`
              : undefined
          }
        >
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="pl-5">Date</TableHead>
                <TableHead>Faculty</TableHead>
                <TableHead>Sessions / Note</TableHead>
                <TableHead>Hours</TableHead>
                <TableHead className="pr-5">Logged by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {myLeaveNotices.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="pl-5 text-muted-foreground">
                    {entry.entryDate.toLocaleDateString()}
                  </TableCell>
                  <TableCell>{entry.department.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {entry.sessions.length > 0
                      ? entry.sessions
                          .map((s) => `${s.courseName} ${s.startTime}–${s.endTime}`)
                          .join(" · ")
                      : (entry.description ?? "—")}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {entry.leaveHours != null
                      ? formatLeaveHours(entry.leaveHours)
                      : "—"}
                  </TableCell>
                  <TableCell className="pr-5 text-muted-foreground">
                    {entry.author.fullName}
                  </TableCell>
                </TableRow>
              ))}
              {myLeaveNotices.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    No leave notices logged for you.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Panel>
      )}
    </div>
  );
}
