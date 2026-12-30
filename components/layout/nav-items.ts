import {
  LayoutDashboard,
  Trophy,
  Users,
  Building2,
  CalendarClock,
  BookOpen,
  UserPlus,
  ClipboardList,
  ArrowRightLeft,
  BarChart3,
  ScrollText,
  Star,
  LayoutGrid,
  NotebookPen,
  CalendarDays,
  Landmark,
  MessageCircle,
  FileSpreadsheet,
  GraduationCap,
  Send,
  Shuffle,
  CalendarX,
  CalendarCog,
  FileSearch,
  UserSearch,
  Zap,
  RotateCcw,
  PartyPopper,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { PermissionKey } from "@/lib/permissions";

export interface NavItem {
  label: string;
  // Sidebar group heading. Items render grouped by section, in the order
  // each section first appears in NAV_ITEMS.
  section: string;
  href: string;
  icon: LucideIcon;
  // Visible if the user holds ANY of these permissions. Omitted = visible
  // to every authenticated user. The server-side page/action guards are
  // the real boundary — this only controls what the sidebar shows.
  permissions?: PermissionKey[];
  // For features sharing one implementation across an /admin and /dean
  // route (Daily Log, Timetable, Workload Import) under the SAME
  // permission key(s) — ADMIN and DEAN both hold them, so without this a
  // session would otherwise show the link twice. When set, a DEAN session
  // resolves to this href instead of `href`, mirroring the same
  // `roleNames.includes("DEAN")` precedence the underlying panels already
  // use server-side.
  deanHref?: string;
  // Same idea as deanHref, for a THIRD route sharing one implementation
  // with ADMIN/DEAN (Send Notification — held by ADMIN, DEAN, AND
  // LECTURER all at once). Precedence in app-shell.tsx is DEAN >
  // LECTURER > default href, matching admin/notifications/send/
  // recipients.ts's own resolveSenderScope precedence exactly, so the
  // nav link and the actual scoping behavior always agree.
  lecturerHref?: string;
}

export const NAV_ITEMS: NavItem[] = [
  // One Dashboard entry for everyone: "/" itself redirects DEAN -> /dean
  // and STUDENT -> /student, so no per-role dashboard rows are needed.
  {
    label: "Dashboard",
    href: "/",
    section: "Overview",
    icon: LayoutDashboard,
  },
  {
    label: "My Courses",
    href: "/lecturer",
    section: "Teaching",
    icon: ClipboardList,
    permissions: ["assessment.view.own"],
  },
  {
    label: "My Reports",
    href: "/lecturer/reports",
    section: "Teaching",
    icon: BarChart3,
    permissions: ["reports.view.own"],
  },
  // Student-centric entry point into the SAME marks-entry / late-add /
  // correction actions the per-assessment grid uses, scoped to the
  // lecturer's own course assignments. Gated on results.enter (LECTURER
  // only by default — never ADMIN, per security rule 1).
  // Live quizzes (Kahoot-style): make a quiz per course, start it in class
  // with a PIN, students join at the public /quiz page. Same key as marks
  // entry (results.enter — LECTURER only by default, never ADMIN).
  {
    label: "Live Quizzes",
    href: "/lecturer/quizzes",
    section: "Teaching",
    icon: Zap,
    permissions: ["results.enter"],
  },
  {
    label: "Student Results Lookup",
    href: "/lecturer/student-lookup",
    section: "Teaching",
    icon: UserSearch,
    permissions: ["results.enter"],
  },
  // Lecturer's own read-only weekly teaching schedule (WeeklyGrid, no
  // edit/build — that stays Admin/Dean-only). Coexists with the
  // dashboard's "Today's Schedule" widget: this is the full week, that's
  // a quick daily glance. Gated on assessment.view.own — the
  // LECTURER-signature key (same as "My Courses"/"My Reports" above), NOT
  // timetable.view.own, which STUDENT also holds and would surface this
  // lecturer route in a student's sidebar (mirror of the student "My
  // Schedule" gate below). The page itself is timetable.view.own-scoped
  // data (getMyTimetableForLecturer) and self-gates too.
  {
    label: "My Schedule",
    href: "/lecturer/timetable",
    section: "Teaching",
    icon: CalendarDays,
    permissions: ["assessment.view.own"],
  },
  {
    label: "Results",
    href: "/student/results",
    section: "My studies",
    icon: Star,
    permissions: ["results.view.own"],
  },
  {
    label: "Semester Overview",
    href: "/student/overview",
    section: "My studies",
    icon: LayoutGrid,
    permissions: ["results.view.own"],
  },
  // Gated on results.view.own (the student-portal signature key, same as
  // "Results"/"Semester Overview" above) — NOT timetable.view.own, which
  // LECTURER also holds and would wrongly surface this student route in a
  // lecturer's sidebar. A default STUDENT holds both keys, so students
  // still see it.
  {
    label: "My Schedule",
    href: "/student/timetable",
    section: "My studies",
    icon: CalendarDays,
    permissions: ["results.view.own"],
  },
  // Finance — group contributions. One entry for both a lecturer
  // (finance.groups.manage: creates groups) and a student leader
  // (finance.leader: records payments); each only ever sees their own
  // groups, enforced in the queries/actions, not by this link.
  {
    label: "Finance",
    href: "/finance",
    section: "Operations",
    icon: Wallet,
    permissions: ["finance.groups.manage", "finance.leader"],
  },
  {
    label: "Ownership Transfer",
    href: "/dean/transfers",
    section: "Academics",
    icon: ArrowRightLeft,
    permissions: ["ownership.transfer"],
  },
  {
    label: "Reports",
    href: "/dean/reports",
    section: "Academics",
    icon: BarChart3,
    permissions: ["reports.view.all"],
  },
  {
    label: "Academic Structure",
    href: "/admin/structure",
    section: "Academics",
    icon: Building2,
    permissions: ["structure.manage"],
  },
  {
    label: "Academic Calendar",
    href: "/admin/calendar",
    section: "Academics",
    icon: CalendarClock,
    permissions: ["calendar.manage"],
  },
  {
    label: "Curriculum",
    href: "/admin/curriculum",
    section: "Academics",
    icon: BookOpen,
    permissions: ["curriculum.manage"],
  },
  {
    label: "Students",
    href: "/admin/students",
    section: "Students",
    icon: UserPlus,
    permissions: ["students.manage", "enrollments.manage"],
  },
  // Single-student mid-semester class transfer (enrollments TRANSFERRED +
  // auto-enroll + carry-over via the enrollment chain). students.transfer
  // (ADMIN + DEAN); a Dean is scoped to students whose current AND target
  // class are in their faculty, re-derived in the panel + both actions.
  {
    label: "Transfer Student",
    href: "/admin/student-transfer",
    section: "Students",
    deanHref: "/dean/student-transfer",
    icon: ArrowRightLeft,
    permissions: ["students.transfer"],
  },
  // Re-course Registration — a student re-taking a planned course of a
  // class, per academic year. ADMIN + DEAN (dean scoped to own faculty).
  {
    label: "Re-course",
    href: "/admin/recourse",
    section: "Students",
    deanHref: "/dean/recourse",
    icon: RotateCcw,
    permissions: ["recourse.manage"],
  },
  // Lecturer registration + account generation (phone-based login) —
  // its own section, same "gets its own hub, not a Users tab" pattern as
  // Students. Gated on user.manage, same permission Users itself uses for
  // staff account management (Lecturer accounts are staff accounts too;
  // this only moved WHERE lecturer creation happens, not which key covers
  // it — see CLAUDE.md's "Lecturer registration split" business rule).
  {
    label: "Lecturers",
    href: "/admin/lecturers",
    section: "People & access",
    icon: GraduationCap,
    permissions: ["user.manage"],
  },
  {
    label: "Users",
    href: "/admin/users",
    section: "People & access",
    icon: Users,
    permissions: ["user.manage", "user.delete", "roles.manage"],
  },
  {
    label: "Audit Logs",
    href: "/admin/audit-logs",
    section: "People & access",
    icon: ScrollText,
    permissions: ["audit.view"],
  },
  {
    label: "Daily Log",
    href: "/admin/daily-log",
    section: "Operations",
    deanHref: "/dean/daily-log",
    icon: NotebookPen,
    permissions: ["dailylog.view"],
  },
  {
    label: "Timetable",
    href: "/admin/timetable",
    section: "Operations",
    deanHref: "/dean/timetable",
    icon: CalendarDays,
    permissions: ["timetable.view"],
  },
  // Bulk multi-class room shuffle (chains/cycles) — coexists with the
  // Classes page's single-class "Change room" and pairwise "Swap rooms".
  // timetable.manage (ADMIN + DEAN); a Dean is scoped to their own
  // faculty's classes, re-derived from role in the panel + every action.
  {
    label: "Room Reassignment",
    href: "/admin/room-reassignment",
    section: "Operations",
    deanHref: "/dean/room-reassignment",
    icon: Shuffle,
    permissions: ["timetable.manage"],
  },
  // campus.manage/room.manage are independent of timetable.manage/
  // timetable.view — a user granted only one of these two shows this
  // link without needing Timetable access, and vice versa.
  {
    label: "Campuses",
    href: "/admin/campuses",
    section: "Operations",
    icon: Landmark,
    permissions: ["campus.manage", "room.manage"],
  },
  {
    label: "WhatsApp",
    href: "/admin/whatsapp",
    section: "Communication",
    icon: MessageCircle,
    permissions: ["whatsapp.manage", "notification.templates.manage"],
  },
  // Manual/ad-hoc sending — held by ADMIN, DEAN, and LECTURER at once
  // (unlike WhatsApp above, which is ADMIN-only), so this is the first
  // nav entry needing all three of href/deanHref/lecturerHref. Each
  // route renders the exact same shared panel; see
  // admin/notifications/send/panel.tsx and CLAUDE.md's WhatsApp
  // Notifications section.
  {
    label: "Send Notification",
    href: "/admin/notifications/send",
    section: "Communication",
    deanHref: "/dean/notifications/send",
    lecturerHref: "/lecturer/notifications/send",
    icon: Send,
    permissions: ["notification.send.manual"],
  },
  // Single entry point for the whole Excel-driven workload import + optional
  // sequential auto-timetable generation workflow — see CLAUDE.md's
  // "Workload Excel import + auto-timetable generation" business rule.
  // Either key alone is enough to see the link (a caller could import
  // workload without ever generating, or hold generate without import —
  // though in practice generation is only reachable from a fresh import's
  // own success dialog).
  {
    label: "Workload Import",
    href: "/admin/workload-import",
    section: "Operations",
    deanHref: "/dean/workload-import",
    icon: FileSpreadsheet,
    permissions: ["workload.import", "timetable.generate"],
  },
  // Special Exam Period setup — ADMIN-only, university-wide (Form 1).
  // A separate nav entry/permission from "Missed Exams" below (Form 2):
  // defining the period is a once-per-semester setup step, registering
  // against it is the frequent Admin/Dean action.
  {
    label: "Special Exam Periods",
    href: "/admin/exam-periods",
    section: "Exams",
    icon: CalendarCog,
    permissions: ["exam.periods.manage"],
  },
  // Special Exam / Missed Exam Registration — Admin/Dean write side
  // (registration + a faculty-scoped list), same "one panel, two routes"
  // pattern as Daily Log/Timetable/Workload Import.
  {
    label: "Missed Exams",
    href: "/admin/missed-exams",
    section: "Exams",
    deanHref: "/dean/missed-exams",
    icon: CalendarX,
    permissions: ["exam.records.manage"],
  },
  // Full records list (all periods, with a Period filter) — split from the
  // registration page above; same panel/permission/dean scoping.
  {
    label: "Missed Exam Records",
    href: "/admin/missed-exams/records",
    section: "Exams",
    deanHref: "/dean/missed-exams/records",
    icon: FileSearch,
    permissions: ["exam.records.manage"],
  },
  // Exam Office's own read-only, university-wide report — a completely
  // separate route/permission from the write side above (exam.records.view,
  // held only by the new EXAM_OFFICE role, never ADMIN/DEAN by default).
  {
    label: "Missed Exam Records",
    href: "/exam-office",
    section: "Exams",
    icon: FileSearch,
    permissions: ["exam.records.view"],
  },
  // Coding challenges between classes — a competition, never Results.
  {
    label: "Coding Challenges",
    href: "/admin/challenges",
    section: "Events",
    icon: Trophy,
    permissions: ["challenge.manage"],
  },
  // Events + content calendar — standalone, non-academic module.
  {
    label: "Events",
    href: "/admin/events",
    section: "Events",
    icon: PartyPopper,
    permissions: ["event.manage"],
  },
  {
    label: "My Events",
    href: "/my-events",
    section: "Events",
    icon: Sparkles,
    permissions: ["event.content.own"],
  },
];
