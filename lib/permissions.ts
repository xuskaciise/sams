// The single source of truth for permission keys. The DB `permissions`
// table mirrors this list (migration seeds it; prisma/seed.ts re-syncs it
// idempotently). Adding a permission = add it here + seed, never a raw
// insert in feature code.

export const PERMISSION_CATEGORIES = [
  "Academic Structure",
  "Academic Calendar",
  "Curriculum",
  "Students",
  "Users & Security",
  "Assessments",
  "Results",
  "Reports",
  "Timetable",
  "Integrations",
  "Events",
  "Coding Challenges",
  "Finance",
] as const;

export type PermissionCategory = (typeof PERMISSION_CATEGORIES)[number];

export interface PermissionDef {
  key: string;
  description: string;
  category: PermissionCategory;
}

export const PERMISSIONS = [
  // Academic structure (was ADMIN-only)
  {
    key: "structure.manage",
    description: "Manage departments, programs, and classes",
    category: "Academic Structure",
  },
  // Academic calendar — all ADMIN. semester.close moved here from DEAN
  // (global calendar action, not a Dean tool).
  {
    key: "calendar.manage",
    description: "Manage academic years and semesters",
    category: "Academic Calendar",
  },
  {
    key: "semester.open",
    description: "Run the Open Semester wizard (advance classes, bulk-assign, auto-enroll)",
    category: "Academic Calendar",
  },
  {
    key: "semester.close",
    description: "Close the active semester (locks all its assessments)",
    category: "Academic Calendar",
  },
  // Curriculum (was ADMIN-only)
  {
    key: "curriculum.manage",
    description: "Manage courses, course plans, and lecturer-course assignments",
    category: "Curriculum",
  },
  // Students (was ADMIN-only)
  {
    key: "students.manage",
    description: "Register students, manage student accounts, bulk import, transfer students",
    category: "Students",
  },
  // Single-student mid-semester class transfer (TRANSFERRED enrollments +
  // auto-enroll into the target class + carry-over via the enrollment
  // chain). Separate from students.manage because DEAN needs it too
  // (faculty-scoped via dean_departments), while students.manage
  // (registration, accounts, bulk import) stays ADMIN-only.
  {
    key: "students.transfer",
    description: "Transfer a single student to another class mid-semester (moves their active-semester enrollments)",
    category: "Students",
  },
  // Re-course Registration — a student re-taking a planned course of some
  // class, per academic year. ADMIN acts on any student, DEAN only
  // students in their own faculties (dean_departments).
  {
    key: "recourse.manage",
    description: "Register and edit Re-course registrations (student + academic year + class + course)",
    category: "Students",
  },
  // Finance — group contributions. LECTURER creates a group inside a class
  // they teach and names a student LEADER; the leader (STUDENT +
  // finance.leader) then manages members and records the money collected.
  // Both are OWN-scoped by ownership checks in the actions (group creator /
  // group leader), never university-wide.
  {
    key: "finance.groups.manage",
    description: "Create finance (contribution) groups for own classes and choose each group's leader",
    category: "Finance",
  },
  {
    key: "finance.leader",
    description: "Lead a finance group: manage its members and record payments (own groups only)",
    category: "Finance",
  },
  {
    key: "enrollments.manage",
    description: "Manage enrollment exceptions (add, drop, restore, transfer)",
    category: "Students",
  },
  // Special Exam / Missed Exam Registration — a pure registration/
  // reporting record of WHY a student missed a midterm/final exam, with
  // no connection to Assessment/AssessmentResult (no approval workflow,
  // no special-exam scheduling — see CLAUDE.md). Two-step design: an
  // admin-defined SpecialExamPeriod (one per academic year+semester) is
  // the container every record belongs to.
  // - exam.periods.manage: create/manage Special Exam Periods.
  //   ADMIN-only, deliberately NEVER granted to DEAN — this is a
  //   university-wide setup concept (which academic-calendar semester a
  //   "special exam sitting" covers), not a per-faculty one, same
  //   "centrally administered" reasoning as campus.manage/room.manage/
  //   shift.manage.
  // - exam.records.manage: register AND EDIT records against an EXISTING
  //   period. Held by ADMIN and DEAN — same WHAT/WHERE split as every
  //   other dean-scoped feature (dean_departments scopes a dean's own
  //   faculty, re-derived from the caller's role every call); a Dean can
  //   register/edit but never create the period itself.
  // - exam.records.delete: a SEPARATE key from exam.records.manage —
  //   deleting a record is a strictly more destructive action than
  //   creating/editing one, so it's independently grantable/revocable
  //   (e.g. a custom role, or a per-user DENY override on top of a role
  //   that holds both) via the existing per-role/per-user permission
  //   system: an admin can hand someone exam.records.manage (create +
  //   edit) WITHOUT exam.records.delete. Same WHAT/WHERE split as
  //   exam.records.manage — a Dean holding it can only delete records
  //   within their own faculty.
  // - exam.records.view: a SEPARATE, read-only, university-wide key —
  //   deliberately NOT held by ADMIN/DEAN, only by the EXAM_OFFICE role
  //   below, since the exam office's whole job is cross-faculty
  //   visibility into these records, not writing them or the periods.
  {
    key: "exam.periods.manage",
    description: "Create and manage Special Exam Periods (per academic year + semester)",
    category: "Students",
  },
  {
    key: "exam.records.manage",
    description: "Register and edit missed/special exam records against an existing Special Exam Period",
    category: "Students",
  },
  {
    key: "exam.records.delete",
    description: "Delete missed/special exam records (separate from create/edit)",
    category: "Students",
  },
  {
    key: "exam.records.view",
    description: "View missed/special exam records university-wide (read-only)",
    category: "Students",
  },
  // Users & security (was ADMIN-only)
  {
    key: "user.manage",
    description: "Create and edit staff accounts, reset passwords, import lecturers",
    category: "Users & Security",
  },
  {
    key: "user.delete",
    description: "Deactivate and reactivate staff accounts",
    category: "Users & Security",
  },
  {
    key: "roles.manage",
    description: "Manage roles, role permissions, and per-user permission overrides",
    category: "Users & Security",
  },
  {
    key: "audit.view",
    description: "View the audit log",
    category: "Users & Security",
  },
  // Assessments (was LECTURER-only; ownership checks apply on top)
  {
    key: "assessment.view.own",
    description: "View own course assignments and assessments (lecturer module)",
    category: "Assessments",
  },
  {
    key: "assessment.create",
    description: "Create assessments under own course assignments",
    category: "Assessments",
  },
  {
    key: "assessment.edit",
    description: "Edit or delete own draft assessments",
    category: "Assessments",
  },
  {
    key: "assessment.publish",
    description: "Publish own draft assessments",
    category: "Assessments",
  },
  {
    key: "groups.manage",
    description: "Manage student groups under own course assignments",
    category: "Assessments",
  },
  // Results (enter/correct were LECTURER + ownership; view.own was STUDENT)
  {
    key: "results.enter",
    description: "Enter or update marks on own draft assessments",
    category: "Results",
  },
  {
    key: "results.correct",
    description: "Correct published results on own assessments (correction flow)",
    category: "Results",
  },
  {
    key: "results.view.own",
    description: "View own published results (student module)",
    category: "Results",
  },
  // Reports
  {
    key: "reports.view.own",
    description: "View and export reports for own course assignments",
    category: "Reports",
  },
  {
    key: "reports.view.all",
    description: "View and export reports across all courses, classes, and students",
    category: "Reports",
  },
  // Dean administrative
  {
    key: "ownership.transfer",
    description: "Transfer assessment ownership between lecturers",
    category: "Users & Security",
  },
  // Faculty Daily Log — notes/leave notices/problems against a faculty
  // (Department). WHAT (these keys) vs WHERE (dean_departments, see
  // lib/dean-scope.ts) is the same split as every other dean-scoped
  // feature: ADMIN acts on any faculty, DEAN only their own.
  {
    key: "dailylog.create",
    description: "Create daily log entries (leave notices, problems, notes)",
    category: "Users & Security",
  },
  {
    key: "dailylog.view",
    description: "View daily log entries",
    category: "Users & Security",
  },
  // A narrower read-only variant, shared by LECTURER and STUDENT: neither
  // ever sees the faculty log itself (no dailylog.view), only
  // LEAVE_NOTICE entries that name THEM specifically — a lecturer via
  // relatedLecturerId, a student via relatedStudentId. Same "view.own"
  // shape as results.view.own/reports.view.own/assessment.view.own.
  {
    key: "dailylog.view.own",
    description: "View own leave notices (lecturer or student)",
    category: "Users & Security",
  },
  // Class Timetable — scheduling of course + lecturer + day + time + room
  // per class/semester. Same WHAT/WHERE split as every other dean-scoped
  // feature: timetable.manage/view are held by both ADMIN and DEAN, and
  // dean_departments (via assignmentDeanWhere) is the WHERE boundary,
  // re-derived from the caller's role every call.
  {
    key: "timetable.manage",
    description: "Create, edit, and delete timetable slots and rooms",
    category: "Timetable",
  },
  {
    key: "timetable.view",
    description: "View the timetable across classes",
    category: "Timetable",
  },
  // Narrower read-only variant, shared by LECTURER and STUDENT — same
  // "view.own" shape as dailylog.view.own: never the full timetable, only
  // the slots relevant to their own courses.
  {
    key: "timetable.view.own",
    description: "View own timetable (lecturer or student)",
    category: "Timetable",
  },
  // Campus/Room infrastructure is split OUT of timetable.manage into its
  // own keys, deliberately ADMIN-only (not granted to DEAN): a Dean
  // schedules classes into rooms at their faculty (timetable.manage,
  // scoped), but doesn't manage the physical campus/room inventory
  // itself — that's centrally administered, same "ADMIN manages
  // structure, DEAN operates within it" split as everywhere else in this
  // app (e.g. structure.manage vs. Dean's narrower tools).
  {
    key: "campus.manage",
    description: "Create, edit, and deactivate campuses",
    category: "Timetable",
  },
  {
    key: "room.manage",
    description: "Create, edit, and deactivate rooms (including bulk add)",
    category: "Timetable",
  },
  // Shifts are reusable time-of-day templates (a data-entry convenience,
  // not a scheduling constraint) — same ADMIN-only split as campus.manage
  // /room.manage and for the same reason: centrally administered, not a
  // per-faculty concern. Reading/using shifts to fill a session's time
  // needs no separate key — any timetable.manage holder (ADMIN or a
  // scoped DEAN) can see and pick from the shift list, same as the room
  // picker; only creating/editing/deactivating shifts requires this key.
  {
    key: "shift.manage",
    description: "Create, edit, and deactivate shift time templates",
    category: "Timetable",
  },
  // Excel-driven workload import (creates LecturerCourseAssignments with
  // creditHours) and the sequential auto-timetable generator that can
  // follow it — two separate keys since an admin/dean could reasonably
  // hold one without the other (e.g. import workload but always schedule
  // manually). Both ADMIN and DEAN by default: same WHAT/WHERE split as
  // timetable.manage — dean_departments (via classDeanWhere) scopes a
  // dean's run to their own faculty's classes, re-derived from the
  // caller's role every call, same idiom as every other dean-scoped
  // feature.
  {
    key: "workload.import",
    description: "Import course-workload Excel files (creates lecturer-course assignments with credit hours)",
    category: "Timetable",
  },
  {
    key: "timetable.generate",
    description: "Run the sequential auto-timetable generator",
    category: "Timetable",
  },
  // WhatsApp Notifications — best-effort, unofficial, entirely optional
  // (see CLAUDE.md and lib/whatsapp-notify.ts). One key covers the
  // whole admin surface (on/off toggle, connection status, delivery
  // log, manual retry) — ADMIN-only, same "centrally administered"
  // split as campus.manage/room.manage/shift.manage. There is no
  // separate "view" key: nobody but ADMIN has any reason to see this
  // page, and every Server Action it drives is purely administrative.
  {
    key: "whatsapp.manage",
    description:
      "Enable/disable WhatsApp notifications, view delivery status, and retry failed sends",
    category: "Integrations",
  },
  // Message wording is a separate concern from the on/off switch above —
  // its own key so a future custom role could hold one without the
  // other, same "each independent concern gets its own key" pattern as
  // campus.manage/room.manage/shift.manage. ADMIN-only by default, same
  // "centrally administered" reasoning as every other Integrations key.
  {
    key: "notification.templates.manage",
    description: "Edit WhatsApp notification message templates",
    category: "Integrations",
  },
  // Manual/ad-hoc sending is a separate concern from managing templates
  // above — someone can send using a MANUAL template without being able
  // to create/edit one, same "each independent concern gets its own key"
  // pattern as everywhere else in this category. Unlike the two keys
  // above, this one is NOT admin-only: DEAN and LECTURER both hold it too
  // (their own WHERE scoping — faculty via dean_departments, own course
  // assignments via lecturer ownership — is applied inside
  // admin/notifications/send/actions.ts, re-derived from the caller's
  // role every call, same idiom as Daily Log/Timetable). Never STUDENT.
  {
    key: "notification.send.manual",
    description: "Send an ad-hoc WhatsApp notification using a manual template",
    category: "Integrations",
  },
  // Events + content calendar (standalone, non-academic module).
  // event.manage: create events, branding, team, calendar — ADMIN.
  // event.content.own: work on the calendar of events the user is a
  // member of (membership is checked in every action) — EVENT_MEMBER.
  {
    key: "event.manage",
    description: "Create events, set branding, manage the team and the content calendar",
    category: "Events",
  },
  {
    key: "event.content.own",
    description: "Work on the content calendar of events you belong to",
    category: "Events",
  },
  // Coding challenges between classes (a competition, never Results) — ADMIN.
  {
    key: "challenge.manage",
    description: "Create coding challenges between classes, pick contestants, watch them live and score their work",
    category: "Coding Challenges",
  },
] as const satisfies readonly PermissionDef[];

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key) as PermissionKey[];

export const SYSTEM_ROLES = [
  "ADMIN",
  "DEAN",
  "LECTURER",
  "STUDENT",
  "EXAM_OFFICE",
  "EVENT_MEMBER",
] as const;
export type SystemRoleName = (typeof SYSTEM_ROLES)[number];

// EXACTLY the access each enum role effectively had before the RBAC
// migration — post-migration behavior must be identical. In particular
// ADMIN holds ZERO assessment/results keys (security rule 1: admin can
// never touch academic data) and STUDENT holds only results.view.own.
export const DEFAULT_ROLE_GRANTS: Record<SystemRoleName, PermissionKey[]> = {
  ADMIN: [
    "structure.manage",
    "calendar.manage",
    "semester.open",
    "semester.close",
    "curriculum.manage",
    "students.manage",
    "students.transfer",
    "recourse.manage",
    "enrollments.manage",
    "exam.periods.manage",
    "exam.records.manage",
    "exam.records.delete",
    "user.manage",
    "user.delete",
    "roles.manage",
    "audit.view",
    "dailylog.create",
    "dailylog.view",
    "timetable.manage",
    "timetable.view",
    "campus.manage",
    "room.manage",
    "shift.manage",
    "whatsapp.manage",
    "notification.templates.manage",
    "notification.send.manual",
    "workload.import",
    "timetable.generate",
    "event.manage",
    "challenge.manage",
  ],
  DEAN: [
    "ownership.transfer",
    "reports.view.all",
    "dailylog.create",
    "dailylog.view",
    "timetable.manage",
    "timetable.view",
    "workload.import",
    "timetable.generate",
    "notification.send.manual",
    "exam.records.manage",
    "exam.records.delete",
    "students.transfer",
    "recourse.manage",
  ],
  LECTURER: [
    "assessment.view.own",
    "assessment.create",
    "assessment.edit",
    "assessment.publish",
    "groups.manage",
    "results.enter",
    "results.correct",
    "reports.view.own",
    "dailylog.view.own",
    "timetable.view.own",
    "notification.send.manual",
    "finance.groups.manage",
  ],
  STUDENT: [
    "results.view.own",
    "dailylog.view.own",
    "timetable.view.own",
    "finance.leader",
  ],
  EXAM_OFFICE: ["exam.records.view"],
  EVENT_MEMBER: ["event.content.own"],
};

export const SYSTEM_ROLE_DESCRIPTIONS: Record<SystemRoleName, string> = {
  ADMIN:
    "Manages users, academic structure, enrollment, and the academic calendar (including closing semesters); logs faculty daily-log entries for any faculty — read-only on all academic data (assessments, marks, results).",
  DEAN: "Transfers assessment ownership, views all reports, and logs daily-log entries for their own faculty.",
  LECTURER:
    "Creates and publishes assessments, enters and corrects marks — own course assignments only.",
  STUDENT: "Views own published results only.",
  EXAM_OFFICE:
    "Read-only, university-wide view of missed/special exam registrations — no write access anywhere in SAMS.",
  EVENT_MEMBER:
    "Works on an event: ticks off content-calendar days and writes scripts / poster text for events they belong to.",
};
