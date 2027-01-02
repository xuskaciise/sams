# SAMS — Student Assessment Management System

University Continuous Assessment (CA) management system. Replaces Excel-based
activity marks management. NOT an LMS, NOT an SIS — no online exams, no
attendance, no course materials, no messaging.

Full specification: `docs/spec.md`
Database schema: `prisma/schema.prisma` (source of truth — do not restructure
without explicit approval)

## Stack

- Next.js (App Router, Server Actions — no separate API routes unless necessary)
- TypeScript, strict mode
- Prisma ORM + PostgreSQL (Neon: pooled DATABASE_URL + DIRECT_URL for migrations)
- Custom auth: argon2id password hashing + database sessions (httpOnly, secure,
  sameSite=lax cookies). NO Supabase, NO NextAuth, NO Clerk.
  **Session policy** (applies uniformly to every role — admin/dean/
  lecturer/student, no "remember me"/"stay logged in" feature exists
  anywhere in the app): the session cookie is a browser-SESSION cookie —
  no `maxAge`/`expires` is ever set on it (`app/login/actions.ts`) — so
  the browser discards it on close and a new browser session always
  requires a fresh login, even if the underlying DB `Session` row is
  still otherwise valid. On top of that, the DB `Session` row itself has
  TWO independent expiry mechanisms, both enforced in `proxy.ts` (every
  request) and again in `lib/auth.ts`'s `getCurrentUser()` (defense in
  depth, same dual-check pattern as before this policy existed):
  `expiresAt`, an absolute 7-day ceiling set at login and never extended,
  and `lastActivityAt`, a sliding 30-minute idle timeout
  (`IDLE_TIMEOUT_MS` in `lib/auth.ts`) bumped on every authenticated
  request in `proxy.ts` — the one gate every request passes through,
  including Server Actions (which POST to the same route). Either expiry
  is treated identically: the request is rejected, the cookie is cleared,
  and the browser is redirected to `/login` — an idle-timeout redirect
  additionally carries `?reason=idle_timeout`, which the login page
  (`app/login/page.tsx`) surfaces as "Your session expired due to
  inactivity — please log in again." An idle-timed-out `Session` row is
  never deleted (same "just treat it as invalid" convention the
  pre-existing `expiresAt` check already used) — it simply keeps
  evaluating as idle-expired on every future request, since
  `lastActivityAt` is never bumped for a session nothing is
  authenticating with anymore.
- Zod for all input validation
- Tailwind CSS

## Authorization model — RBAC + granular overrides (permission keys are the law)

The old fixed 4-role enum is GONE (Phase 7). Authorization is now:

- **Permission** rows (`permissions` table) mirror `lib/permissions.ts` —
  the single source of truth for keys (e.g. `assessment.publish`,
  `results.correct`, `semester.close`, `user.manage`), descriptions, and
  categories. Every Server Action maps to exactly ONE key. Adding a
  permission = add it to `lib/permissions.ts` + seed; never a raw insert.
- **Role** rows (`roles` table): ADMIN/DEAN/LECTURER/STUDENT are
  `isSystem` — never deletable or renamable, but their GRANTS are
  editable. Custom roles can be created/edited/deleted from the
  Roles & Permissions tab (`/admin/users?tab=roles`).
- **UserRole**: a user can hold MULTIPLE roles.
  **UserPermissionOverride**: per-user GRANT or DENY of one permission.
- **Effective permissions = union of all role grants − DENY overrides +
  GRANT overrides. DENY always wins over any role grant.** Computed by
  `getUserAccess()` in lib/auth.ts, cached in-memory (60s TTL,
  `lib/permission-cache.ts`) — every action that mutates roles/grants/
  overrides MUST call the matching invalidate helper.
- `requirePermission(key)` replaced `requireRole(...)` — no Server Action
  may check a role name. Ownership checks (`requireAssessmentOwner`,
  `requireAssignmentOwner`) and status checks (DRAFT/PUBLISHED/CLOSED)
  stay ON TOP of permissions — permissions replaced ROLE checks only.
- Role NAMES are presentation only: landing-page priority
  (ADMIN > DEAN > LECTURER > STUDENT in `app/(app)/page.tsx`), the
  top-bar badges, and the "which dashboard variant" branch. Never use a
  role name for authorization.
- Sidebar renders from effective permissions (`NavItem.permissions` =
  any-of list in nav-items.ts); section layouts gate on "any permission
  in this section"; each page/action still checks its own specific key —
  the server-side checks are the real boundary, the nav is cosmetic.
- Lockout guards (server-enforced, `lib/access-guards.ts`, checked
  INSIDE the transaction after applying changes so violations roll
  back): you cannot remove your own effective `user.manage`
  (SELF_LOCKOUT); no change may leave zero active users holding
  `user.manage` (LAST_USER_MANAGER — also blocks deactivating the last
  holder). STUDENT role membership is managed only via Student
  Accounts, never the access dialog (INVALID_ROLE).
- Every role/permission change is audit-logged with old->new:
  ROLE_CREATED/ROLE_UPDATED/ROLE_DELETED/USER_ACCESS_UPDATED.
- Permissions answer WHAT a user can do; for DEAN there is a second,
  orthogonal WHERE dimension: `dean_departments` (see the Dean module
  section) scopes a dean's `ownership.transfer`/`reports.view.all` to
  specific Departments ("faculties"). This is NOT a permission — no
  permission key changes based on it, `getUserAccess()`/`requirePermission`
  are untouched — it's a separate, always-fresh-queried lookup
  (`lib/dean-scope.ts`) applied inside dean-facing queries/actions on top
  of the permission check.

## NON-NEGOTIABLE SECURITY RULES

These are academic-integrity rules. Never relax them, even "temporarily".
Restated in permission terms — the seed grants in `lib/permissions.ts`
(DEFAULT_ROLE_GRANTS) encode them and `lib/permissions.test.ts` pins them:

1. **The ADMIN role holds ZERO assessment/results/groups permissions.**
   Admin can never create, edit, publish, or delete assessments, marks,
   or results — read-only on all academic data. Admin's grants are the
   management keys only (structure/calendar/curriculum/students/
   enrollments/user/roles/audit). Never grant an assessment or results
   key to ADMIN.
2. **Only the assessment's effective owner may edit it** — permission
   keys (`assessment.edit`, `results.enter`, …) are necessary but NOT
   sufficient; `requireAssessmentOwner` still applies on top. Other
   lecturers on the same course may not edit.
3. **Ownership transfer requires `ownership.transfer`** (seeded to DEAN
   only) — recorded in ownership_transfers with mandatory reason. Semester
   close requires `semester.close`, a global Academic Calendar action
   seeded to ADMIN only (see the "Semester lifecycle" bullet below).
4. **Students see ONLY published results** (`results.view.own` grants
   the student module; draft-invisibility is enforced in the query, not
   the UI). STUDENT's seed grant was originally exactly `results.view.own`
   and nothing else; deliberately extended (explicit user confirmation
   required and obtained — see the Faculty Daily Log roadmap entry) to
   also include `dailylog.view.own`, the same narrow read-only "entries
   that name me" grant LECTURER already holds — never `dailylog.view`
   (the full faculty log), never `dailylog.create`. Any FUTURE addition
   to STUDENT's grants needs the same explicit confirmation — this rule
   is about deliberateness, not about the grant list being literally
   frozen at one key forever.
5. **Published results are never edited directly.** Changes go through
   the correction flow (`results.correct` + owner + PUBLISHED status):
   ResultCorrection row (old_mark, new_mark, mandatory reason),
   is_corrected = true. Corrections are append-only.
6. **Every Server Action starts with `requirePermission(key)`** plus any
   ownership/status checks (lib/auth.ts). No exceptions. Prisma bypasses
   RLS, so the app layer is the ONLY security boundary.
7. **Audit log every critical action:** login (success + failure),
   assessment create/edit, marks entry/update, publish, correction,
   ownership transfer, enrollment transfer, user create/deactivate, and
   every role/permission change.
8. **Soft delete only** (deleted_at) for academic data. Never hard-delete
   assessments, results, enrollments, or audit logs.

## Business rules

- Marks are DECIMAL(5,2). Valid range: 0 <= mark <= assessment.maximum_marks.
  Enforce in Zod AND rely on DB constraint.
- mark is nullable: ABSENT / EXEMPT results have null mark + attendance_status.
- Results link to StudentCourseEnrollment (NOT directly to student+class).
  Class transfer = old enrollment status TRANSFERRED + new enrollment; marks
  stay with the old enrollment and are linked/carried per system setting.
- Enrollment is AUTOMATIC, not manual data entry:
  1. Registering a student (or moving one to a new class) auto-creates
     ACTIVE enrollments for every course assigned to that class in any
     currently-active semester (LecturerCourseAssignment where
     semester.is_active = true). Existing enrollments are skipped, not
     duplicated.
  2. Creating a new LecturerCourseAssignment auto-enrolls every current
     student of that class into that course, for that assignment's
     semester.
  3. Both run inside a transaction and audit-log each created row as
     AUTO_ENROLLED (see lib/enrollment.ts — shared by student
     registration, class transfer, and assignment creation).
  Admin -> Enrollments is a management view, not a data-entry form:
  filter by class/course, see status, and handle exceptions only —
  drop, restore, or transfer. A small "Add manually" action remains for
  edge cases (e.g. a student joining one course from a different class).
- Classes model a real BATCH/COHORT structure, not a flat list: a class
  row is BATCH + SECTION + STUDY MODE (e.g. batchCode "CMS26" + section
  "A" + studyMode "FT" -> display name "CMS26-A-FT"). A batch is
  permanent — students never move between class rows for normal
  progression. What advances each term is Class.currentSemesterNumber
  (1..8), bumped by the "Open semester" wizard. `name` is auto-composed
  from batchCode+section+studyMode whenever all three are set; legacy/
  edge-case classes may keep a manually-typed `name` instead (all four
  batch fields are nullable for exactly this reason — an admin can leave
  them blank and fill them in later without being blocked).
  `batchCode` itself is never free-typed — it's auto-derived at class
  creation from `program.code` + the last 2 digits of an admin-picked
  "intake year" (the batch's starting/cohort year, e.g. program "CMS" +
  intake 2026 -> "CMS26"), computed server-side in `composeClassData`
  (`admin/classes/actions.ts`) and shown read-only/live in the form
  (`admin/classes/classes-client.tsx`) as the admin fills it in — never
  trusted from client input. This is FIXED per cohort: it does NOT
  recompute from "today's" year on every view — `Class.intakeYear` (new
  nullable column, migration `20260721000000_class_intake_year`, no
  backfill so every pre-existing class keeps its original manually-typed
  batchCode untouched) stores the ORIGINAL intake year so an edit later
  re-shows and re-derives from that same stored value, not a value drawn
  from whatever year it happens to be when the admin opens the form. It
  only changes if an admin deliberately edits intake year/section/study
  mode on that class afterward. The "intake year" input defaults to the
  active AcademicYear's `startDate` year but is fully editable (for
  late-registered or backdated cohorts). Uniqueness of
  batchCode+section+studyMode is enforced via the composed `name`'s
  existing `@@unique([programId, name])` constraint, pre-checked before
  create/update with a friendly "A class named X already exists in this
  program" error — same pattern as every other duplicate guard in this
  app. No other place in the app enters a batchCode manually: Students
  bulk import's `class_code` column already matches against `Class.name`
  (an existing, already-created class), never a typed batchCode, and
  Courses/Lecturers bulk import don't reference classes at all — so
  nothing else needed to change for this.
- ClassCoursePlan is a reusable curriculum template, per semester level:
  a plan row is (classId + semesterNumber + courseId). A class recurs
  through semesterNumber 1..8 as its batch advances, so the same class
  can have a different planned course list at each level. Managed from
  the standalone "Course Plans" page (class picker + semester-level
  picker), with a "copy plan from another class" action scoped to the
  selected level, and a **"Move semester"** bulk action that re-points
  EVERY course planned for the selected class at one semesterNumber to a
  different semesterNumber in one transaction (the "bulk-fix a mistake"
  case — e.g. the whole plan entered under level 3 instead of 5).
  Conflict handling is **merge with duplicate-skip**: a source course
  already planned at the target level can't have its row's semesterNumber
  updated (collides with the existing target row on
  `@@unique([classId, semesterNumber, courseId])`), so those source rows
  are DELETED and only the non-colliding ones are moved (one
  `deleteMany` + one `updateMany`, both bounded, no per-row loop).
  The confirm dialog previews the source course list, the target level's
  current count, exactly which courses will be skipped as duplicates, and
  — since `LecturerCourseAssignment`/`TimetableSlot` key on the
  academic-calendar `semesterId`, NOT `semesterNumber`, so the move never
  touches them — an amber warning counting any existing assignments (and
  their timetable sessions) for that class that reference the moved
  courses, telling the admin to review those separately. Audited as
  `COURSE_PLAN_SEMESTER_MOVED` (class, source/target semesterNumber,
  moved/skipped counts, moved course names, by whom).
- Semester lifecycle: only ONE semester can be Active at a time, globally
  (not per academic year) — the Semesters page's "Open semester" wizard is
  the only way to activate one, and it is now a 3-step flow:
  (1) **Advance** — every class with a semester number and a course plan
  gets a single "advance to next semester" checkbox, default-checked iff
  that class had a LecturerCourseAssignment in the semester being
  succeeded (unchecked just means "stay at the current level, still
  included below" — there is no separate include/exclude control). Warns
  per class if the semester being succeeded isn't closed yet.
  (2) **Assign** — for each class, shows the ClassCoursePlan rows at
  whatever semester level it resolves into (current, or +1 if advancing)
  and requires a lecturer pick per course.
  (3) **Confirm** — a summary, then in one transaction: deactivates other
  active semesters, activates this one, bumps currentSemesterNumber for
  advancing classes, creates a LecturerCourseAssignment per
  class/course/lecturer (skipping any that already exist), and
  auto-enrolls each class's students (reusing lib/enrollment.ts).
  Audit-logged as SEMESTER_OPENED, plus AUTO_ENROLLED per enrollment. The
  Assignments page remains for mid-semester exceptions (single assignment
  add/change, or the "Bulk assign" dialog below) — the wizard does not
  replace it.
- Close semester is a global ADMIN calendar action (`semester.close`,
  seeded to ADMIN, NOT Dean — moved off the Dean role; see the Dean module
  bullet below), not a separate page: it's an action on the active
  semester's row in Academic Calendar > Semesters
  (`admin/semesters/actions.ts`'s `closeSemester`, invoked from a "Close
  semester" item in that row's `...` menu in `semesters-client.tsx`).
  Targets ONLY the current active semester (there's only ever one).
  Confirmation dialog shows total assessment count and a specific warning
  for still-DRAFT ones — closing is one-way, so a draft closed here can
  never be published afterward and its marks never reach students.
  `closeSemester` sets Semester.is_closed = true and every DRAFT/PUBLISHED
  assessment in that semester to CLOSED, in one transaction
  (Semester.is_active is untouched — is_active/is_closed are orthogonal;
  the next Open Semester run is what eventually flips is_active). CLOSED
  immutability needs no per-action semester check anywhere: every write
  action already only allows exactly one prior status
  (saveResult/publishAssessment require DRAFT, correctResult requires
  PUBLISHED, applySameMarkToGroup requires DRAFT) — CLOSED matches none of
  them, so it's locked out automatically (this is also why the Open
  Semester wizard's "previous semester not closed" warning has always
  just read the single global `Semester.is_closed` boolean — nothing
  about that check needed to change with this move).`createAssessment`
  also checks `assignment.semester.isClosed` first, since assessment
  creation has no DRAFT/PUBLISHED/CLOSED status of its own to gate on.
  Audited as SEMESTER_CLOSED with the closed count and the still-draft
  count at close time, actor = the admin who closed it.
- Add/Edit Semester picks a semester NUMBER (1 or 2 — a "Semester" dropdown,
  not free text), not a name — `name` ("Semester 1"/"Semester 2") is
  derived server-side from `semesterNumber`. This `semesterNumber` (one
  per academic year) is a completely different concept from
  `Class.currentSemesterNumber`/`ClassCoursePlan.semesterNumber` (1..8,
  a batch's level in its cycle) — same field name pattern, unrelated
  numbering scheme, never conflate them. An academic year can have at
  most one Semester 1 and one Semester 2: `createSemester`/
  `updateSemester` pre-check `(academicYearId, semesterNumber)` before
  writing (update excludes its own id) and throw `"This academic year
  already has Semester {n}."` directly — same
  thrown-message-not-generic-code pattern as the one-lecturer-per-
  course-class-semester conflict message. `semesterNumber` is nullable
  at the DB level (`@@unique([academicYearId, semesterNumber])`, and
  Postgres treats NULLs as distinct so any number of unmapped rows can
  coexist) purely for the migration that added it: existing semesters
  got backfilled by exact case/whitespace-insensitive name match
  ("Semester 1" -> 1, "Semester 2" -> 2), anything else was left null for
  an admin to set via Edit — the Edit form intentionally does NOT
  default an unset semester to "1", it leaves the dropdown empty so
  submitting without picking one fails validation.
- One lecturer per course+class+semester — LecturerCourseAssignment is
  unique on (courseId, classId, semesterId) alone, not lecturerId+that
  triple. No co-teaching in V1. Enforced everywhere an assignment can be
  created: the manual "Add Assignment" action pre-checks for an existing
  assignment and, if found, rejects with "This course in this class
  already has a lecturer (name). Use Dean ownership transfer to replace
  them."; the Open Semester wizard and the "Bulk assign" dialog (see
  below) both do the same pre-check per row before their transaction (a
  row already assigned to the SAME lecturer is skipped as normal — only
  a DIFFERENT lecturer is a conflict), collecting every conflict instead
  of failing the whole bulk operation on the first one found
  mid-transaction. There is no reassignment flow yet — swapping the
  lecturer on an existing assignment is Dean ownership transfer, Phase 6.
- "Bulk assign" (Assignments page, mid-semester/ad-hoc — NOT a replacement
  for the Open Semester wizard, which stays the tool for a normal
  semester open) lets an admin create many LecturerCourseAssignments at
  once from two entry directions that both flatten to the same
  {lecturerId, courseId, classId} rows before hitting the server:
  lecturer-first (one semester + one lecturer + rows of course/class) or
  class-first (one semester + one class + rows of course/lecturer).
  `bulkCreateAssignments` (app/(app)/admin/assignments/actions.ts) runs
  ONE transaction; rows that already exist, conflict with a different
  lecturer, or repeat a course+class within the same submitted batch are
  skipped with a per-row reason instead of failing the batch (same
  pre-check-before-any-create pattern as the wizard). Auto-enrollment
  fires per newly created assignment as usual. Audit-logged as
  BULK_ASSIGNED with requested/created/skipped counts; the client shows a
  "X created, Y skipped" summary with the reason per skipped row.
- Course pickers on the manual Assignments page (both "Add assignment" and
  "Bulk assign", both bulk directions) are scoped to the selected class,
  never a flat all-courses list — same source of truth the Open Semester
  wizard's Assign step already used (`ClassCoursePlan` at the class's
  CURRENT `currentSemesterNumber`; never +1, since these forms are for the
  semester already running, not for advancing a class). Class must be
  picked before the course field enables (placeholder reads "Select a
  class first" until then); picking a class (or, for the shared bulk
  Semester field, changing it) clears any now-stale course selection
  rather than leaving an invalid one in place. Courses already assigned a
  lecturer for the selected class+semester are excluded from the list
  entirely (the one-lecturer-per-course+class+semester rule), so the
  picker can't offer a course that would just bounce back with the
  "already has a lecturer" error. All of this lives in helper functions
  in `assignments-client.tsx` (`plansForClass`/`courseOptionsForClass`/
  `courseEmptyMessage`), reusing `assignments` and `classesWithPlans`
  already fetched in `panel.tsx` — no new queries needed. Fixed a real
  bug where the Course dropdown listed every course unfiltered, duplicates
  included; the duplicates turned out to be genuine duplicate `Course`
  rows in the data (same name, different ids — a data-quality issue from
  course creation/import, not a query join), so the picker also
  defensively dedupes by normalized name — the underlying duplicate rows
  themselves are NOT merged/cleaned up by this fix, that's a separate,
  bigger data-cleanup task if wanted.
- Transfer Students (`/admin/students?tab=transfer-students`) is an
  exceptions-only tool — repeaters, section changes — NOT how normal
  progression happens (that's the Open Semester wizard advancing
  currentSemesterNumber in place). Admin picks a source class, a target
  class in the SAME program (existing or newly created inline), and a
  checklist of the source class's current students (default all checked
  — uncheck students who should stay behind). Confirming updates ONLY
  Student.class_id for the checked students, in one transaction. Existing
  StudentCourseEnrollment rows are never touched — they keep their
  original class_id/semester_id as the historical record, and marks stay
  linked to those enrollments exactly as before. Creates NO enrollments
  for the target class; those come from "Open semester" once its course
  plan is set up. Warns (but allows, with an explicit acknowledgement
  checkbox) if the current active semester isn't closed yet.
  Audit-logged as STUDENTS_TRANSFERRED with the student count and both
  class ids. For moving ONE student mid-semester WITH their enrollments,
  use Transfer Student instead (next bullet) — the two tools are
  deliberately separate: this one is between-semester and classId-only.
- **Transfer Student (single student, mid-semester, with carry-over)** —
  `/admin/student-transfer` and `/dean/student-transfer` (one shared
  `admin/student-transfer/panel.tsx`), plus a "Transfer class" row action
  on the Students list that deep-links with `?studentId=`. Gated on its
  own key, `students.transfer` (ADMIN + DEAN — separate from
  `students.manage`, which stays ADMIN-only, because deans need this one).
  Pick one student (searchable by ID/name) + a target class (searchable,
  current class excluded) -> a preview (`previewStudentClassTransfer`,
  read-only) listing every enrollment that becomes TRANSFERRED (tagged
  "Carries over" when the target class also teaches that course, else
  "Archived"), every new enrollment, and every group left -> confirm
  (`transferStudentClass`). Both actions re-build the plan from scratch via
  `admin/student-transfer/plan.ts`'s `buildStudentTransferPlan` — never
  trusting a client-echoed plan.
  - **Transaction (all-or-nothing, `BULK_TRANSACTION_OPTIONS`)**: the
    student's ACTIVE enrollments in the active semester -> TRANSFERRED
    (never deleted; an `updateMany` whose count must match the plan, else
    the whole thing aborts as stale) -> `Student.classId` = target ->
    `autoEnrollStudentIntoClassCourses` (the ONE shared helper, not
    duplicated) creates ACTIVE enrollments for the target class's
    active-semester assignments -> each old enrollment whose course got a
    new enrollment gets `transferredToId` = that new id -> the student's
    `GroupMember` rows under the OLD class's active-semester assignments
    are deleted (existing results keep their `groupId`, snapshot model).
    If the active semester is CLOSED (or there is none), ONLY `classId`
    changes — no enrollment/group is touched; closed-semester data is
    never modified in any case (only the active semester's enrollments are
    ever queried).
  - **Results are NEVER moved or copied.** `AssessmentResult` rows stay on
    the TRANSFERRED enrollment under the old assignment's assessments,
    owned by the old lecturer — so the ownership rule is untouched (only
    the old assessment's owner can ever edit/correct them).
  - **Carry-over via the enrollment chain** (`lib/carry-over.ts`'s
    `getCarriedOverMarks(enrollmentIds)`): walks `transferredToId`
    BACKWARD from the current enrollment(s) (bounded depth) and returns the
    predecessors' PUBLISHED marks as plain display data (title/type/mark/
    max/attendance/isCorrected + class label + old lecturer + semester — no
    result ids or `updatedAt` tokens, so nothing reachable from it can feed
    `saveResult`/`correctResult`). Shown READ-ONLY, labeled "Carried over
    from CMS-3A (Dr. X) — Quiz 1: 8.5/10", in the new lecturer's marks
    grid (`lecturer/assessments/[assessmentId]` — a line under the student
    name), the lecturer Reports matrix (+ two Excel columns), and the
    student's own course page (`student/results/[enrollmentId]`, its own
    "Carried over from your previous class" card). A still-DRAFT old mark
    is never carried over. Old-class-only courses stay on their
    TRANSFERRED enrollment as an archive — the student's Results page
    lists them under "From a previous class (transferred)" (each still
    opens its own course page); `getStudentCourseDetail` works for them
    unchanged since it only checks ownership, not status.
  - **Totals policy (DECIDED)**: carried-over marks are ALWAYS shown
    separately, labeled by their original class and lecturer, and are
    NEVER merged into the new class's own earned/possible/percentage or
    the student's progress hero. **No combined (carried + new) total is
    ever shown**, to the lecturer or the student — only the carried-over
    subtotal on its own (`lib/carry-over-format.ts`'s
    `carryOverSubtotal`; lecturer Reports row field `carriedSubtotal`).
    An earlier conditional "combined total when no assessment title
    overlaps" (`combineCarryOverTotals`) was removed by decision. Pure/
    DB-free (types + formatting live in `lib/carry-over-format.ts` so client
    components can import them without Prisma).
  - **Guards**: inactive student -> blocked with a clear message; student
    already in the target class -> blocked; target class with no
    active-semester assignments -> the server rejects unless
    `acknowledgeNoCourses: true` (the confirm dialog's "Transfer anyway"
    checkbox). A student CAN be transferred again in the same semester
    (A -> B -> A -> C …): the enrollment uniqueness is a PARTIAL index —
    one ACTIVE row per student+course+semester (`uniq_active_enrollment`,
    migration `20261231040000_enrollment_active_unique_partial`); old
    TRANSFERRED/DROPPED rows may repeat. **Dean scoping**: the
    student is looked up through `studentDeanWhere` (their CURRENT class)
    and the target through `classDeanWhere` — both must be in the dean's
    `dean_departments`, server-side, out-of-scope = "not found".
  - **Timetable**: no change needed — `getMyTimetableForStudent` resolves
    slots from the student's ACTIVE enrollments' course+class+semester
    tuples, so after the transfer the new class's schedule shows
    automatically and the old one drops out.
  - **Notifications**: none — the transfer is SILENT by decision. No
    in-app notification exists in this app (see the "In-app notification
    bell" roadmap item — deferred), and no WhatsApp or email is sent.
  - Audited as ONE `STUDENT_CLASS_TRANSFERRED` (entity `Student`; old/new
    class id+label, semester, transferred/created/linked counts, groups
    left, course names, actor) plus the standard per-row `AUTO_ENROLLED`
    entries from `auditAutoEnrollments`.
- Groups are course-assignment-level, not assessment-level: a StudentGroup
  belongs to a LecturerCourseAssignment and is reusable across every
  assessment in that course/class/semester. Managed from a standalone
  "Groups" page, not from inside an assessment.
- A student can belong to at most ONE group per course assignment (DB unique
  constraint on group_members: assignment_id + student_id).
- Group grading is SNAPSHOT model: "same mark" copies the mark to every
  member's result row in one transaction. group_id on the result is a
  reference only. Individual overrides within a group are allowed.
- The lecturer's assessment Results tab (`app/(app)/lecturer/assessments/
  [assessmentId]/`) branches on `assessment.mode`, not just a "Groups" side
  tab: INDIVIDUAL renders the flat per-student `ResultGrid` as before;
  GROUP renders `GroupResultGrid` instead — it never lists individual
  students directly. Each `StudentGroup` is its own card with a
  same-mark/different-marks toggle (defaulting to "different" only when
  the group's existing marks already vary, otherwise "same"); switching
  the toggle TO "same" over a group with genuinely varying existing marks
  asks for confirmation first, since saving will overwrite them.
  "Same mark" keeps attendance per-member even though there's one shared
  mark input — a member marked ABSENT/EXEMPT still gets a null mark via
  `applySameMarkToGroup`, never the shared value. "Different marks" (and
  the read-only/published view for every group, regardless of its last
  toggle state — there's nothing left to "enter" once published) just
  reuses `ResultGrid` scoped to that group's members, passing its
  `groupId` through `saveResult` for the reference-only link, which is
  also how the existing per-row "Correct" flow keeps working for group
  members post-publish. Students enrolled but in no group for a GROUP
  assessment appear in a separate amber-flagged "ungrouped" `ResultGrid`
  section instead of being silently dropped.
- Deleting a group or changing its members must never affect already-saved
  results (snapshot model holds). Renaming/removing members is always
  allowed; deleting a group entirely is blocked if any PUBLISHED result
  still references it.
- Assessment status flow: DRAFT -> PUBLISHED -> CLOSED. Closed = immutable,
  no corrections. Only DEAN closes (via semester close).
- Dean module — standalone sidebar links, NOT a tabbed hub like the admin
  pages (`/dean` = Dashboard, `/dean/transfers` = Ownership Transfer,
  `/dean/reports` = Reports; see the "Dean sidebar" bullet below for why
  this one diverges from the hub convention). Dean scope is deliberately
  narrow: ownership transfers, reports, and the dashboard — Close
  Semester is NOT a Dean tool (see the "Close semester is a global ADMIN
  calendar action" bullet above). Old `/dean?tab=transfers|close-semester
  |reports` links still work — `/dean/page.tsx` redirects them (the old
  close-semester tab now forwards to `/admin/calendar?tab=semesters`
  instead of a Dean route), so nothing bookmarked or shared before this
  change breaks.
  - **Faculty scoping (`dean_departments`)**: permissions
    (`ownership.transfer`, `reports.view.all`) define WHAT a dean can do;
    `dean_departments` defines WHERE — a dean's visible/actionable
    universe is exactly the classes whose Program belongs to one of their
    overseen Departments ("faculty" = `Department` in this schema; there
    is no separate `Faculty` entity), plus everything under those classes:
    students, enrollments, LecturerCourseAssignments, assessments,
    results, and the lecturers currently teaching them. A dean can oversee
    zero, one, or many departments (`DeanDepartment` join table,
    `user_id`+`department_id`, unique pair, university-wide dean = linked
    to every department). Zero departments (the default for every
    existing dean after the schema-only migration — no backfill) means
    the dean sees a friendly "No faculties assigned yet" empty state
    everywhere (dashboard, transfers, reports), never all data — this
    falls out of the scoping mechanism itself, not a special case: every
    helper's Prisma `{ in: [] }` clause matches zero rows by construction.
    Managed from Admin -> Users: any row currently holding the DEAN role
    gets a "Faculties overseen" `...`-menu item (checkbox list of
    Departments, `admin/users/dean-departments-dialog.tsx`) calling
    `updateDeanDepartments` (`admin/roles/actions.ts`, gated on
    `roles.manage` like its sibling `updateUserAccess` — replace-all
    transaction, audited as DEAN_FACULTIES_CHANGED with old/new
    department-name lists). All scoping logic is ONE helper module,
    `lib/dean-scope.ts`: `getDeanDepartmentIds(userId)` reads the join
    table, and a family of where-builders
    (`classDeanWhere`/`assignmentDeanWhere`/`enrollmentDeanWhere`/
    `assessmentDeanWhere`/`resultDeanWhere`/`studentDeanWhere`/
    `lecturerDeanWhere`/`dailyLogDeanWhere`) all compose from one base
    predicate (`{ program: { departmentId: { in: departmentIds } } }`,
    since Class has no department FK directly — only via
    `Class.programId -> Program.departmentId`) nested at the right
    relation depth for each entity (`dailyLogDeanWhere` is the one
    exception — `DailyLogEntry.departmentId` is direct, no Class/Program
    nesting needed, see the Faculty Daily Log bullet below). Every dean
    query/action applies the matching builder as part
    of the lookup itself (`findFirst({ where: { id, ...xDeanWhere(ids) }
    })`, never a plain `findUnique` + separate check) — same
    "ownership-check-IS-the-query" idiom as `requireAssignmentOwner` and
    the lecturer/student portals, so an id from another faculty simply
    doesn't come back (NOT_FOUND), not a 403 that would leak its
    existence. No caching layer for department scope (unlike
    `getUserAccess`'s 60s permission cache) — it's queried fresh per
    request, same as every other dean/report query in this codebase; see
    the reasoning in `lib/dean-scope.ts`'s design notes if this ever
    needs revisiting under load. `lecturerDeanWhere` (lecturers with at
    least one in-scope assignment) is also the candidate pool for
    ownership transfer's "new lecturer" picker — a dean can only
    reassign to a lecturer already visible to them, not any lecturer
    university-wide. A user can hold DEAN and LECTURER at once (multi-
    role is normal); the two scoping systems are fully independent —
    dean_departments never touches lecturer-side ownership queries
    (`lecturer: { userId }`, unchanged) and vice versa.
  - **Ownership transfer** (`dean/transfers/`): Dean picks an existing
    LecturerCourseAssignment (course+class+semester, scoped to their
    departments — both the list shown and the server-side lookup in
    `transferOwnership`) and a new lecturer (scoped to
    `lecturerDeanWhere`), with a mandatory reason. `transferOwnership`
    updates LecturerCourseAssignment.lecturerId to the new lecturer AND
    creates one ownership_transfers row (from/to/transferredBy/reason)
    per existing, non-deleted assessment under that assignment — in one
    transaction. Assessment.created_by is NEVER changed (kept as
    permanent history of who first made it); "who can currently edit" is
    instead resolved by `requireAssessmentOwner` (lib/auth.ts) as the
    most recent ownership_transfers row's `toLecturer` for that
    assessment, falling back to created_by when there's no transfer. This
    is what makes "Draft/published rules keep working for the new owner"
    true — DRAFT assessments become editable/publishable and PUBLISHED
    ones become correctable by the new lecturer immediately, with zero
    special-casing in saveResult/publishAssessment/correctResult/
    updateAssessment (they all already just call requireAssessmentOwner).
    The old lecturer loses access for free too: every "My
    Courses"/assignment-detail query is scoped through `lecturer: {
    userId }` on the assignment's CURRENT lecturerId, which the transfer
    already flipped. Blocked for an assignment in a closed semester
    (CLOSED_SEMESTER), a no-op transfer to the same lecturer
    (SAME_LECTURER), an out-of-scope assignment (NOT_FOUND), or an
    out-of-scope new lecturer (LECTURER_NOT_FOUND). Audited as
    OWNERSHIP_TRANSFERRED on the assignment, with the reason and affected
    assessment count.
  - **Reports** (`dean/reports/`, read-only, Excel export via the `xlsx`
    package already used for bulk-import templates): per-course (one
    LecturerCourseAssignment — class performance avg/top/lowest plus a
    per-assessment avg/top/lowest breakdown), per-class (one class+
    semester — every course's average side by side, reusing the per-course
    calculation), per-student (full cross-semester enrollment history).
    All three are faculty-scoped (the assignment/class/student lookup
    itself is the scope check, `queries.ts` takes `departmentIds` as a
    parameter resolved once per action call in `actions.ts`) AND
    PUBLISHED-results-only, same rule as the student portal — a Dean
    report is not a backdoor into draft marks. Per-student history is
    additionally scoped per-ENROLLMENT, not just via the student's
    current class: a past enrollment under an out-of-scope class (e.g.
    before a transfer in from another faculty) stays invisible even
    though the student themselves now resolves in-scope. A still-draft
    assessment still appears in the per-course breakdown (so the Dean can
    see grading isn't done) but contributes nothing to any average/top/
    lowest figure. A null (absent/exempt) published mark counts as 0
    toward earned, consistent with the student portal's semester-progress
    math. Report data crosses the Server Action boundary via `select`
    (not `include`) on the lecturer relation — no password hashes riding
    along in the payload just to show a name.
  - Dean dashboard's assessment counts (`dean/queries.ts`'s
    `getDeanAssessmentCounts`) are scoped the same way — an unassigned
    dean gets the zeroed shape without a DB round-trip at all.
  - Dean is read-only on results everywhere else — no entry/edit/publish
    or close-semester action exists under `/dean`, only ownership
    transfer, the reports, and the Daily Log (below).
- Faculty Daily Log — notes/leave notices/problems logged against a
  faculty (Department), written by ADMIN or DEAN, full log visible to
  ADMIN and DEAN only (still no STUDENT access at all; LECTURER gets a
  narrow read-only exception — see below). Lives at BOTH
  `/admin/daily-log` and `/dean/daily-log` — genuinely one feature with
  two entry points, not two separate implementations: both routes render
  the exact same `admin/daily-log/panel.tsx`'s `DailyLogPanel` (imported
  directly into `dean/daily-log/page.tsx`, no separate Dean panel file
  exists). Two permission keys, `dailylog.create`/`dailylog.view`,
  seeded to BOTH ADMIN and DEAN (migration `20260722010000_
  dailylog_permissions`, same idempotent role_permissions-grant pattern
  as `close_semester_to_admin`) — deliberately shared, since permissions
  answer WHAT, not WHERE. Because the same two keys are held by both
  roles, the route/nav-item split is cosmetic ONLY, same as everywhere
  else in this app — the REAL scoping boundary is re-derived from the
  caller's actual ROLE inside the shared logic itself, every single
  call, regardless of which URL got them there:
  - **Read** (`admin/daily-log/queries.ts`'s `getDailyLogPanelData`):
    checks `getUserAccess(userId).roleNames` for `"DEAN"`. A pure ADMIN
    gets every faculty, unscoped. A DEAN (including a DEAN+ADMIN
    multi-role user — role check, not permission check) always gets
    exactly their own `dean_departments` scope for entries/faculties,
    via a new `dailyLogDeanWhere` in `lib/dean-scope.ts` (reusing the
    same helper module and "ownership-check-IS-the-query" idiom as
    Ownership Transfer/Reports — never a new/duplicate scoping
    mechanism). An unassigned DEAN gets the same "No faculties assigned
    yet" empty-state shape as every other dean-scoped feature. The
    lecturer list is the one deliberate exception — see below.
  - **Write** (`admin/daily-log/actions.ts`'s `createDailyLogEntry`):
    same role branch — ADMIN may set `departmentId` to any faculty; DEAN
    must submit a `departmentId` inside their own `dean_departments`
    (FORBIDDEN_DEPARTMENT otherwise, including for an unassigned DEAN,
    whose empty scope array rejects every department by construction).
  - `DailyLogEntry.type` is `LEAVE_NOTICE | PROBLEM | NOTE`. "Who this is
    about" — `relatedLecturerId` or `relatedStudentId` (both nullable,
    never both set on the same row, enforced by a Zod `.refine` and
    re-checked server-side) — is the SAME optional lecturer-or-student
    choice for ALL THREE types, via one shared "About a lecturer" /
    "About a student" toggle component, `RelatedPersonField`
    (`admin/daily-log/daily-log-client.tsx`) — not duplicated per type.
    LEAVE_NOTICE requires exactly one (`allowNone={false}`, no "Neither"
    button — a leave notice without a subject doesn't make sense);
    PROBLEM/NOTE make it fully optional (`allowNone={true}`, defaulting
    to "Neither"). Quick-add friction on a LEAVE_NOTICE is cut by never
    asking for a typed title: the server derives `title` from whichever
    of lecturer/student was picked (`"Leave notice — {fullName}"`) — this
    used to only handle the lecturer case; fixed to handle either,
    uniformly, in `createDailyLogEntry`. The lecturer lookup is
    deliberately UNSCOPED by faculty for every type (not
    `lecturerDeanWhere`) — there is no Lecturer->Department relation in
    the schema, only a transitive one through current course assignments,
    and scoping by "currently teaching in-scope" made the picker empty
    for any faculty with no active assignments yet (found during manual
    testing). The student lookup IS dean-scoped (`studentDeanWhere`, both
    in `createDailyLogEntry`'s validation and the picker's options in
    `getDailyLogPanelData`) for every type — a student always has a real
    home department via `class -> program`, so there's no "quiet faculty"
    empty-picker problem the way there was for lecturers; reusing the
    existing helper is simply correct here, not a compromise. The
    entry's own `departmentId` stays fully dean-scoped either way; who
    gets named inside it is the narrower, per-field question above. A
    "Quick leave notice" button opens the identical dialog pre-set to
    `type = LEAVE_NOTICE` and the toggle defaulted to "About a lecturer"
    (the common case; still fully switchable to student), rather than
    being a second form to maintain. Display: the list table's "Related"
    column shows whichever of `relatedLecturer`/`relatedStudent` is set
    — same rendering for all three types, unconditional on `type` —
    falling back to "—" like every other empty cell in that table; no
    separate always-visible "Student" column, which would just be empty
    clutter for the common case.
  - **Leave hours are computed from linked timetable sessions at logging
    time, then snapshotted** — a LEAVE_NOTICE no longer just counts as
    one entry, it carries a real `leaveHours` number. New
    `DailyLogEntrySession` join table (`dailyLogEntryId`, nullable
    `timetableSlotId`, migration `20260830230016_daily_log_leave_sessions`)
    — one row per `TimetableSlot` a leave covers, so a single entry can
    span several sessions on the same day. In the create form (both the
    lecturer and student "About" flows, at `/admin/daily-log` and
    `/dean/daily-log`), once a LEAVE_NOTICE has a person + a date, a live
    lookup (`getLeaveNoticeSessions` action -> shared
    `fetchLeaveSessionSlots` in `queries.ts`) shows that date's
    day-of-week sessions for them — **lecturer**: every session they
    teach that day across any class; **student**: their own class's
    sessions that day (resolved via `Student.classId`) — both scoped to
    the active `Semester`. Checkboxes + "Select all"; the live total is
    the sum of each checked session's own `endTime − startTime` span
    (`lib/leave-hours.ts`'s `sessionDurationHours`/`sumSessionHours` —
    `TimetableSlot` has NO FK to `Shift`, so a slot's stored times ARE
    its real length, whether from a shift preset or hand-typed). A day
    with NO sessions (a day off, or no timetable built yet) falls back to
    the pre-existing simple date+note entry with `leaveHours = null` and
    zero linked sessions. On submit, `createDailyLogEntry` re-resolves
    the selected slot ids through the SAME `fetchLeaveSessionSlots` (a
    tampered/stale id that isn't one of that person's real sessions for
    that day is silently dropped), computes `leaveHours` as their summed
    span, and writes the entry + `DailyLogEntrySession` rows in one
    transaction (only when there are session rows; the common
    note/problem path stays a plain single create). Every session row
    also SNAPSHOTS `courseName`/`className`/`startTime`/`endTime`/`hours`
    — so the entry stays fully readable and its total never shifts even
    if the slot is later retimed or deleted (`timetableSlotId` is
    `SetNull` on slot delete, never Cascade). `leaveHours` is NEVER
    recomputed from the linked sessions afterward. The admin/dean list
    and the lecturer/student "My Leave Notices" widgets show each entry's
    covered sessions (course + time) and its hours; the widgets' header
    now shows a real total — `getMyLeaveHoursSummary` sums the stored
    `leaveHours` snapshot (via `prisma.aggregate`) across ALL the
    person's leave notices in the active semester (the widget lists only
    the 5 most recent but totals every one), e.g. "12.5 hours of leave
    this semester" instead of a bare notice count. Audited: `newValue`
    on `DAILYLOG_CREATED` gained `leaveHours` + `sessionCount`.
  - **Student-facing visibility deliberately NOT extended**: no STUDENT
    role permission for Daily Log exists at all (STUDENT holds
    `results.view.own` only) — this was verified directly against the
    schema/permission catalog before any of the `relatedStudentId` work
    above, since the request that added it repeated a false premise
    (that a student-facing `dailylog.view.own` already existed and was
    scoped by `relatedStudentId`). It doesn't. A student named in a
    NOTE/PROBLEM entry today has exactly the same (zero) visibility into
    Daily Log as before this feature — only ADMIN/DEAN (full log) and
    LECTURER (`dailylog.view.own`, LEAVE_NOTICE-only, see above) can see
    any entry. If student-facing visibility is wanted later, it needs an
    explicit new decision (a `dailylog.view.own` grant to STUDENT plus a
    student-facing query scoped through `relatedStudent: { userId }`) —
    deliberately not added here per the "ask before exposing PROBLEM/NOTE
    to students" instruction that came with this request.
  - The faculty picker (Select/`SearchableSelect`, both in the filter bar
    and the create dialog) is shown only when there's more than one
    department to choose from — for ADMIN that's effectively always;
    for a DEAN it's hidden (auto-set to their one faculty) unless they
    oversee more than one, matching every other "faculty picker" rule in
    this app.
  - List view reuses the standard pagination/filter toolkit (`lib/
    pagination.ts` + `lib/use-url-table-state.ts` +
    `TablePagination`/`TableSearchInput`, same as Audit Logs) — filters:
    free-text search (title/description), type, faculty (when shown),
    and a single-day date filter (`entryDate` between that day's start
    and end, UTC). Every filter ANDs on top of the role-derived scope,
    so a filter value outside a Dean's own scope just yields zero rows,
    never a leak.
  - Audited as DAILYLOG_CREATED (department/type/title/lecturer in
    `newValue`, no diff — matches the plain "created X" audit convention
    used elsewhere, e.g. `ENROLLMENT_CREATED`). No edit/delete action
    exists — entries are append-only, consistent with this app's
    soft-delete/audit-log philosophy elsewhere (nothing in the spec
    asked for correction/removal, so none was added).
  - **LECTURER and STUDENT read-only exception**: a third permission key,
    `dailylog.view.own` (same "view.own" shape as
    `results.view.own`/`reports.view.own`/`assessment.view.own`), seeded
    to LECTURER (migration `20260723000000_dailylog_view_own`) AND
    STUDENT (migration `20260727000000_dailylog_view_own_student`) — NOT
    `dailylog.view` (the full-faculty-log permission stays ADMIN/DEAN-
    exclusive) and NOT `dailylog.create` for either. Neither role ever
    sees the faculty log itself, only LEAVE_NOTICE entries that name THEM
    specifically: `getMyLeaveNotices` (`admin/daily-log/queries.ts`)
    filters through `type: "LEAVE_NOTICE", relatedLecturer: { userId }`
    for a lecturer; `getMyLeaveNoticesForStudent` filters through
    `type: "LEAVE_NOTICE", relatedStudent: { userId }` for a student —
    same query-IS-the-ownership-check idiom, same file, mirrored exactly.
    A LEAVE_NOTICE about a student has `relatedLecturer: null` (and vice
    versa), so each widget only ever shows entries actually about that
    specific person — "leave notices about me", not "leave notices I
    might care about". Surfaced as a "My Leave Notices" read-only widget
    (5 most recent) on the Lecturer dashboard (`app/(app)/page.tsx`'s
    `LecturerOverview`) and, separately, on the Student dashboard
    (`app/(app)/student/page.tsx`) — both gated on
    `ctx.permissions.has("dailylog.view.own")` so a custom role without
    it never even queries for the widget; `student/layout.tsx`'s section
    gate was extended from a single `results.view.own` check to an
    any-of-`[results.view.own, dailylog.view.own]` array, matching the
    multi-permission pattern every other section layout already uses.
    Neither role can write — `dailylog.create` was never granted to
    either, only ADMIN/DEAN; `dailylog.view.own` is read-only by
    construction (no corresponding action exists for it). The STUDENT
    grant is a deliberate, explicitly-confirmed exception to this app's
    "STUDENT holds only results.view.own" rule — see NON-NEGOTIABLE
    SECURITY RULE 4 above, updated to describe this as intentional rather
    than removing the rule.
- Class Timetable — scheduling of course + lecturer + day + time + room per
  class/semester, with server-side conflict detection. `Room(id, name,
  capacity nullable, deletedAt)` is a shared, faculty-independent physical
  resource (no Department relation in the schema); `TimetableSlot(id,
  lecturerCourseAssignmentId, dayOfWeek [MON..SAT], startTime, endTime,
  roomId)` hangs off an existing `LecturerCourseAssignment`, so course +
  class + semester + lecturer are already resolved through it rather than
  duplicated onto the slot. `startTime`/`endTime` are zero-padded "HH:MM"
  24h strings, not a DB `TIME` column — sidesteps timezone-of-a-time-with-
  no-date ambiguity entirely and still compares correctly both
  lexicographically and via the minutes-since-midnight conversion conflict
  detection uses. Three permission keys, same WHAT/WHERE split as every
  other dean-scoped feature: `timetable.manage`/`timetable.view` seeded to
  ADMIN (any class) and DEAN (their own faculty only, via
  `assignmentDeanWhere`/`classDeanWhere` reused from `lib/dean-scope.ts` —
  never duplicated), and a narrower `timetable.view.own` seeded to
  LECTURER and STUDENT for their own read-only schedule (same "view.own"
  shape as `dailylog.view.own`/`results.view.own`).
  - **Room is a class-registration property, not a scheduling-time
    choice.** `Class.roomId` (nullable FK to `Room`) is the class's single
    default room, set from the Class create/edit form under Academic
    Structure > Classes (optional there — a class can exist before its
    room is finalized) — never asked for at build/generate time anymore.
    Both the drag-and-drop Build Timetable
    (`admin/timetable/build-timetable-client.tsx`) and the auto-timetable
    generator (`admin/auto-timetable/`) read `Class.roomId` directly and
    use it for every session of that class; a class with no room set
    blocks building/generating FOR THAT CLASS SPECIFICALLY (other classes
    in the same session/batch are unaffected) with a message naming the
    class and a direct link to its edit form
    (`/admin/structure?tab=classes&editClassId=<id>`, which
    `classes-client.tsx` reads to auto-open that class's edit dialog) —
    never silently guessed, never blocking the whole page/batch. The
    pre-existing per-session room OVERRIDE (Build Timetable's "different
    room for this session" toggle on a placed card) is unchanged — it's
    still how a genuine one-off exception (e.g. a lab) gets a different
    room than the class's default; it just no longer doubles as how the
    class's PRIMARY room gets set. See the "Room assignment moves to
    class registration" roadmap entry for the full migration/backfill
    mechanics.
  - **Changing `Class.roomId` bulk-propagates to EVERY existing
    `TimetableSlot` for that class**, in the SAME transaction as the class
    update — not just future sessions (`updateClass` in
    `admin/classes/actions.ts`). This DOES reset any per-session room
    override on those slots (they all move to the new room) — a
    deliberate, decisive action; re-apply a genuine lab exception
    afterward. First, `checkNewRoomForClassSlots` conflict-checks the NEW
    room against every affected session's own day+time (per its own
    `semesterId` — a room conflict is always same-semester) via the same
    `findTimetableConflicts`; if the new room is already booked by a
    DIFFERENT class at any of those times the WHOLE class update is
    blocked (no writes) with a message listing the specific clashes. A
    same-class session at the new room+time is NOT a blocker (the class
    moves together). Clearing the room to null never touches slots
    (`TimetableSlot.roomId` is required). On success:
    `class.update` + one `timetableSlot.updateMany`, audited as
    `CLASS_ROOM_BULK_UPDATED` (class, old room, new room, session count),
    and the client toasts "N sessions moved to <room>". `updateClass` now
    returns `{ roomChange: { movedSessions, newRoomName } | null }`.
  - **Manual room conflict → immediate "open rooms for this shift"
    picker** (BUG-2 fix): when a manual placement (drag-and-drop grid, or
    the single-slot Add/Edit dialog) hits a room-ONLY conflict (same
    room, same day+time, different class — and NO lecturer/class conflict,
    since another room can't resolve those), the UI immediately offers the
    rooms that ARE free at that exact day+time to swap in with one click,
    instead of a dead-end error. `getOpenRoomsForSlot(query, excludeSlotId?)`
    (`admin/timetable/actions.ts`, `timetable.manage`) runs the same
    per-room `findTimetableConflicts` ROOM check the create/update
    pre-check uses, over `getRoomOptions()`, optionally scoped to one
    `campusId` (the conflicting room's campus — same "identically-named
    rooms across campuses" convention as the grid's Room-narrows-by-Campus
    filter); returns `{ openRooms, roomsInScope }` so the UI shows "No
    rooms available for this shift" (`roomsInScope > 0`) vs "No rooms
    exist" distinctly. `createTimetableSlot`/`updateTimetableSlot` prefix
    the thrown message with `ROOM_CONFLICT_PREFIX` ("ROOM_CONFLICT::",
    defined in `lib/timetable-conflicts.ts`, stripped for display by
    `lib/action-error.ts`) ONLY when every conflict is a ROOM conflict —
    that's the signal both manual clients key on
    (`isRoomOnlyConflictError`) to open the picker; the drag grid then
    retries the same drop with the picked room. The auto-generate
    algorithm is UNCHANGED — its backtracking already handles this; the
    picker is the human-in-the-loop case only.
  - **Conflict detection** (`lib/timetable-conflicts.ts`) is a pure,
    DB-free function — `findTimetableConflicts(input, candidates,
    excludeSlotId?)` — reused identically by the real pre-check inside
    `createTimetableSlot`/`updateTimetableSlot` (blocking, throws a
    message naming every conflict found — never just the first one, same
    "collect everything, don't fail on the first hit" convention as
    bulk-assign/open-semester) and by a separate `checkTimetableConflicts`
    preview action the Add/Edit dialog calls live (debounced) for the
    inline warning before submit. The preview is advisory only — the real
    action re-validates server-side regardless, same trust boundary as
    everywhere else in this app. Three independent rules, all requiring a
    genuine day+time overlap (`timeRangesOverlap`, any range intersection;
    a slot ending exactly when another starts does NOT overlap) AND
    matching same semester (candidates are always fetched scoped to the
    target assignment's own `semesterId` — reusing a Monday-9am slot
    across different semesters is normal, not a conflict): same room +
    different assignment; same lecturer (via the assignment) + different
    class; same class (via the assignment) + overlapping time regardless
    of lecturer. Conflict-free-ness is NOT a DB constraint (overlap can't
    be expressed as a simple unique index) — enforced in application code
    before every create/update, per this app's established
    query-for-what-exists-before-writing convention. Room conflicts are
    checked across EVERY caller's slots, not just the caller's own faculty
    — a Dean must be blocked from double-booking a room another faculty
    already holds, not just their own, so `getConflictCandidates` is
    deliberately unscoped by dean_departments even though the rest of the
    feature is scoped by it.
  - **Who manages**: `/admin/timetable` and `/dean/timetable` render the
    exact same shared panel (`admin/timetable/panel.tsx`, imported
    directly by `dean/timetable/page.tsx` — no separate Dean panel file),
    same "one implementation, two routes" pattern as Faculty Daily Log.
    Because `timetable.manage`/`timetable.view` are held by both roles,
    the route alone can't be the scoping boundary — `getTimetablePanelData`
    and every mutating action in `admin/timetable/actions.ts`
    (`resolveScopedAssignment`/`resolveScopedSlot`) re-derive the real
    boundary from the caller's actual ROLE every call
    (`getUserAccess(userId).roleNames.includes("DEAN")`), same idiom as
    Daily Log. An unassigned DEAN gets the same "No faculties assigned
    yet"-shaped empty state as every other dean-scoped feature. Editing an
    existing slot re-checks scope on BOTH the slot being edited AND the
    newly-chosen assignment — a Dean can't retarget an in-scope assignment
    onto an out-of-scope existing slot id, or vice versa.
  - **Campus** — a top-level entity Rooms belong to (`Campus(id, name
    unique, address nullable, deletedAt)`, migration `20260727030000_
    campus`). Same shared/unscoped/`timetable.manage`-gated resource as
    Room, same deactivate/reactivate soft-delete convention as every other
    simple-CRUD entity in this app (Department/Program/Room) — no separate
    `isActive` boolean was introduced, to keep Campus consistent with
    Room's own active/inactive pattern rather than a one-off shape.
    `Room.campusId` is a REQUIRED FK (not nullable) — the existing DB had
    4 pre-existing Room rows with no campus concept at all when this
    landed; rather than guess, the app owner was asked directly whether to
    auto-create a default "Main Campus" and backfill them, or require
    manual assignment first. Confirmed: auto-create + backfill. The
    migration creates "Main Campus" (only if at least one Room already
    exists — a fresh DB with zero rooms gets no phantom default campus),
    assigns every existing Room to it, then tightens `campus_id` straight
    to `NOT NULL` in that same migration. **Room.name's uniqueness moved
    from global to per-campus** (`@@unique([campusId, name])`, was a plain
    `name @unique`) — this is a deliberate, necessary consequence of the
    feature's own stated reasoning, not incidental: the whole point of
    showing "Room name — Campus" in every picker is that a large
    university may have identically-named rooms at different campuses, so
    the old global-uniqueness constraint would have made that scenario
    impossible to create in the first place.
  - **UI**: `components/timetable/weekly-grid.tsx` (a time-row/day-column
    grid, MON-SAT-ish columns sorted by day then start time rather than
    pixel-positioning a real calendar) is now used ONLY by Lecturer/
    Student's own read-only pages — Admin/Dean no longer render it at all.
    Admin/Dean's own view is a single unified, read-only GRID (Shift-rows
    x Day-columns, one per studyMode/period structure group, reusing
    `ScheduleGrid` in non-interactive mode — see the "Timetable 'super
    filter' report view is now a GRID" roadmap entry below, the
    authoritative description of the current Admin/Dean UI: Now/shift/day/
    Class/Lecturer/Room/Campus/Semester filters, a per-cell ⋯ Edit/Delete
    menu opening the Add/Edit dialog, Export Excel); this bullet is
    intentionally not duplicating it. The Add/Edit
    dialog itself (assignment/day/room pickers + start/end time inputs +
    the inline conflict warning) is unchanged by that move — the Room
    picker's items are labelled `"{room.name} — {room.campus.name}"` with
    the campus name also added as a search keyword; picking a course
    assignment prefills the Room field with whichever room already
    accounts for most of that class's OTHER existing sessions — matching
    the "one room per class" norm — but only while the field is still
    empty, so it never overwrites a room already chosen, still fully
    editable regardless, see the "Business rule change — One room per
    class" roadmap entry for the full reasoning. Room/Campus CRUD itself
    (including the "Bulk add rooms" dialog) does NOT live on this page —
    see the "Business rule change — Campus & Room management moved to its
    own section" roadmap entry: this page only READS `Room`/`Campus` as
    reference data.
    LECTURER and STUDENT each get a dedicated read-only page
    (`/lecturer/timetable` and `/student/timetable`, both labelled
    "My Schedule" in the nav) rendering `WeeklyGrid`(s) with no
    edit/delete handlers passed in, which is what hides the per-slot menu
    entirely — a full weekly view of their own sessions. The lecturer
    page splits into separate FT (Sat–Wed) and PT (Thu–Fri) grid
    sections (plus an "Other" section for study-mode-less classes) — see
    the "Lecturer 'My Schedule' splits into separate FT and PT grids"
    roadmap entry; the student page is a single grid. This coexists
    with, and is separate from, the Lecturer/Student dashboard's
    "Today's Schedule" widget (a quick daily glance). Each nav entry is
    gated on its ROLE-signature key — LECTURER on `assessment.view.own`,
    STUDENT on `results.view.own` — NOT the shared `timetable.view.own`
    (which both roles hold and would cross-surface the other role's
    route); the pages self-gate on the same key and their section
    layouts no longer admit `timetable.view.own` alone. See the
    "Lecturer 'My Schedule' — removed then restored" roadmap entry for
    the full history.
  - **Read-only own views**: `getMyTimetableForLecturer` scopes through
    `assignment: { lecturer: { userId } }`, the query-IS-the-ownership-
    check idiom used everywhere. `getMyTimetableForStudent` is one step
    more involved — there is no direct relation from
    `StudentCourseEnrollment` to `LecturerCourseAssignment` (enrollments
    key on course+class+semester; assignments are the
    lecturer+course+class+semester tuple, matched only implicitly) — so it
    first resolves the student's own ACTIVE enrollments (itself scoped via
    `student: { userId }`) into course/class/semester tuples, then matches
    `TimetableSlot`s whose assignment exactly equals one of those tuples.
    A student with no active enrollments gets an empty schedule without
    ever querying slots, never another student's.
  - Audited as `TIMETABLE_SLOT_CREATED`/`_UPDATED`/`_DELETED` via the
    standard `lib/audit.ts` helper, old/new values on update, old value
    only on delete — same shape as every other CRUD audit entry in this
    app.
  - **FT/PT valid teaching days**: a class's valid teaching days depend on
    its `studyMode` — FT is Saturday through Wednesday, PT is Thursday and
    Friday only (`VALID_DAYS_BY_STUDY_MODE` in `lib/timetable-days.ts`;
    times themselves are free-form within those days, no fixed shift
    hours). `DayOfWeek` gained `SUN` (migration
    `20260727040000_dayofweek_sunday`) specifically for this — the
    original 6-value enum had no Sunday at all. A class with no
    `studyMode` set yet (nullable, legacy/incomplete batch data) has NO
    day restriction — every day is allowed, matching this app's
    established fallback for other nullable batch fields. Enforced
    server-side on every path that creates/edits a slot
    (`createTimetableSlot`/`updateTimetableSlot`/`buildClassTimetable` all
    call the same `isValidDayForStudyMode` check) with a clear rejection
    message naming the day; the Add/Edit Slot dialog's Day dropdown also
    only OFFERS the valid days for whichever assignment is selected
    (narrows live as the assignment changes, clearing an now-invalid
    picked day rather than leaving a stale one), so an admin/dean can't
    even select an invalid day in the first place, not just get blocked
    on submit.
  - **Period (Morning/Afternoon) — FT-only**: a second, independent
    FT-only dimension on top of studyMode. `Class.period` and
    `Shift.period` (`Period` enum: `MORNING` | `AFTERNOON`, nullable at
    the DB level, migration `20260806155730_ft_period`) — "Subax"
    (Morning) vs "Galab" (Afternoon). PT has no period concept at all;
    both fields are always `null` for PT (app-enforced, not a DB
    constraint — `composeClassData`/`composeShiftData` force it). Required
    going forward whenever studyMode is FT: the Class and Shift
    create/edit forms both show a required Period picker only when FT is
    selected (hidden entirely for PT), enforced by a Zod `.refine` on each
    schema. `Class.period` is set explicitly on EACH class row at
    creation/edit — it does NOT inherit from a predecessor class at
    promotion (a batch can switch periods across semesters, e.g. Subax
    through semester 3, Galab from semester 5 on), matching how none of
    the other per-row batch fields inherit either. The auto-timetable
    generator (`lib/auto-timetable.ts`) restricts an FT assignment's
    shift search to ONLY shifts sharing its class's own period — a
    Morning-period class only ever tries Subax shifts, an
    Afternoon-period one only ever tries Galab, with no fallback across
    periods even when the matching-period shifts are fully booked (an FT
    session that can't be placed within its own period lands in
    Unscheduled, never spills into the other period). PT scheduling is
    completely unaffected — no period filtering is applied to it at all.
    An FT class/shift with no period assigned yet (pre-existing rows from
    before this field existed) is never guessed: `previewAutoTimetableBatch`
    reports it via `classesWithoutPeriod` (same "report and exclude"
    treatment as `classesWithoutRoom`) with a direct link to set it, and
    the generator's shift-override picker is itself narrowed to the
    class's own period so an admin/dean can't even pick a wrong-period
    override shift. The MANUAL tools enforce the identical restriction,
    via their own separate client-side filtering (they don't route
    through `lib/auto-timetable.ts`): the drag-and-drop weekly builder's
    grid rows (`build-timetable-client.tsx`) and the single-slot Add/Edit
    dialog's shift picker (`timetable-client.tsx`) both filter
    `shiftsForClass` by the selected class's own period for FT, and the
    weekly builder additionally blocks opening the grid at all for an FT
    class with no period set (same amber-block-with-a-link pattern as its
    "no room assigned" check) — see the "Period filtering was missing
    from the manual Timetable Builder" changelog entry below for why this
    needed a separate fix from the auto-generator's own restriction.
  - **Cross-period override — manual, per-session, opt-in ONLY, never
    automatic**: `TimetableSlot.crossPeriodOverride` (`Boolean @default(false)`,
    migration `20260807123111_timetable_slot_cross_period_override`) lets
    an admin/dean deliberately place ONE exceptional session on the
    OTHER period's shift (a Morning-period class occasionally using a
    Galab shift, or vice versa) without weakening the strict default
    above. The auto-generate algorithm (`lib/auto-timetable.ts`) is
    untouched by this and structurally CANNOT use it — `ScheduledSession`
    carries no such field, so a batch-confirmed slot always gets the
    column's own `false` default; an assignment the algorithm can't place
    within its own period still lands in Unscheduled exactly as before,
    for the admin/dean to place manually with this override if they
    choose to. Enforced/offered manually on every session-editing
    surface, all sharing the SAME `ScheduleGrid` component
    (`components/timetable/schedule-grid.tsx`) rather than three separate
    implementations:
    - `ScheduleGridRow` gained an optional `crossPeriod` marker, and
      `ScheduleGridProps` gained `crossPeriodRows` (the OTHER period's
      shifts, supplied by the caller ONLY for an FT class with a period
      set — empty/omitted for PT or a period-less FT class, so the
      control never even appears there) plus `onSetCrossPeriodOverride`.
      A small "Show cross-period shifts (N)" toggle appears above the
      grid whenever `crossPeriodRows` is non-empty; OFF by default every
      time (never remembered as "on" — matches "the default stays
      strict"). Turning it on ADDS those as extra, visually tinted rows
      (violet, with a "cross-period" row label) rather than mixing them
      silently into the normal row list. Dropping a chip or moving a
      session onto one of those extra rows is what actually sets the
      flag — the ROW itself is the intent signal, so `scheduleChipInClass`/
      `moveSessionInClass` (`lib/auto-timetable-preview-state.ts`) and
      `build-timetable-client.tsx`'s `scheduleAssignment`/`moveSlot`
      simply derive `crossPeriodOverride` from `row.crossPeriod` — moving
      a cross-period session back onto a normal row clears the flag
      again, since it always reflects CURRENT placement, not a
      separately-tracked intent.
    - `PlacedCard` (full scale — every scale except the truly-compact
      mini-grid, which has no inline editing at all) also gained an
      explicit "Cross-period override" checkbox plus, once checked, an
      inline shift-picker offering `crossPeriodShiftOptions` (the same
      list as `crossPeriodRows`) — picking one fills the time fields the
      same "shift-pick is a time autofill convenience" way every other
      shift picker in this app already works. The checkbox alone (no
      shift picked) is enough to flag an already-placed session someone
      retimed by hand. Wired through a new pure
      `setCrossPeriodOverrideInClass` (flag-only, no conflict re-check
      needed since day/time/room are untouched) for the auto-generate
      preview, and `editSessionTimeInClass` gained an optional 5th
      `crossPeriodOverride` param (omitted = preserve the session's
      current flag unchanged; provided = set it explicitly) so the same
      function serves both a plain retype and the inline picker.
      `build-timetable-client.tsx`'s live `updateSlot` mirrors this
      exactly (patch omitted = preserve `before.crossPeriodOverride`).
    - The standalone single-slot Add/Edit dialog
      (`admin/timetable/timetable-client.tsx`) gained the identical
      checkbox (shown only when `crossPeriodEligible` — FT with a period
      set) which widens ITS "Use a shift" picker to also list the other
      period's shifts (each labelled "— cross-period" in that dropdown).
    - Visual flag (requirement 5): a violet left-border/badge — distinct
      from the amber spacing-fallback `flagged` treatment — at every
      scale, including a violet-tinted compact pill in the mini-grid, so
      it's unambiguous from the fallback flag at a glance. The two are
      never realistically both true on the same session in practice
      (`flagged` only comes from the algorithm, `crossPeriodOverride`
      only from a manual action, and any manual edit already clears
      `flagged`), but the styling still prioritizes `flagged` if it ever
      happened.
    - Hard conflict rules (room/lecturer/class) are completely unaffected
      — `findTimetableConflicts` has no period awareness at all, so they
      apply identically regardless of which period's shift is used.
    - Tests: `lib/auto-timetable-preview-state.test.ts` gained coverage
      for deriving the flag from `row.crossPeriod` on
      schedule/move (including clearing it when moved back to a normal
      row), `editSessionTimeInClass`'s preserve-vs-explicit-set behavior,
      and a full `setCrossPeriodOverrideInClass` suite.
      `admin/timetable/actions.test.ts` and
      `admin/auto-timetable/actions.test.ts` each gained a persistence
      test confirming `crossPeriodOverride: true` survives through to the
      actual `prisma.timetableSlot.create`/`update`/`createMany` call.
      `crossPeriodOverride` was made a plain required `z.boolean()` in
      both `admin/timetable/schema.ts` and `admin/auto-timetable/schema.ts`
      (not `.optional().default(false)`) specifically because an
      optional-with-default field's diverging input/output types broke
      react-hook-form's `zodResolver` generics in `timetable-client.tsx`
      — every real caller already supplies the field explicitly (every
      form default/reset, the live builder, every test fixture, and
      `CommitSession` which always carries it), so requiring it costs
      nothing.
  - **Bulk update period** (Academic Structure > Classes, `structure.manage`
    — ADMIN only, same as every other Class action, no new permission key):
    a "Bulk update period" button opens a two-step dialog for changing many
    FT classes' period at once instead of one-by-one. Step 1: Program and
    Semester-level filters narrow a checkbox list of active FT classes
    (client-side only, filtered from the already-loaded full class list —
    PT classes and deactivated classes are excluded from the list
    entirely, never offered). Step 2 (`previewBulkClassPeriodUpdate`, a
    read-only server call): shows each selected class's CURRENT period
    plus whether it already has any `TimetableSlot` rows, with an amber
    warning ("N of these classes already have a scheduled timetable under
    their current period — changing period will NOT move existing
    sessions automatically...") whenever any do — changing period never
    touches existing `TimetableSlot` rows, by design, so this is purely an
    informational flag, never a block. Picking the new period and
    confirming (`bulkUpdateClassPeriod`) re-verifies every id is still a
    real, currently-FT class server-side (never trusts the client's own
    filtering — a non-FT/no-longer-existing id is silently excluded and
    counted in `skipped`, not force-updated) and writes via ONE
    `class.updateMany` call (a single atomic `UPDATE ... WHERE id IN
    (...)`, not a per-row loop) — genuinely one transaction, no
    `$transaction` wrapper needed for a single statement. Audited as
    `CLASS_PERIOD_BULK_UPDATED` with `oldValue` (each class's id/name/
    period BEFORE the change) and `newValue` (the new period + each
    class's id/name) — a real old->new diff, not just counts.
  - **Campus/Room permissions split from timetable.manage**: two new ADMIN
    -only keys, `campus.manage` and `room.manage` (migration
    `20260727050000_campus_room_permissions`), replacing the
    `timetable.manage` check that used to gate Campus/Room CRUD. DEAN
    keeps `timetable.manage`/`timetable.view` (scheduling classes into
    rooms, scoped to their faculty) but does NOT get the two new keys —
    the physical campus/room inventory is centrally administered, not a
    per-faculty concern, same "ADMIN manages structure, DEAN operates
    within it" split as `structure.manage`. Originally this just hid the
    Add/Bulk-add/Edit/Deactivate controls on Rooms/Campuses tabs that
    still lived inside the Timetable page (`TimetablePanel` computing
    `canManageCampuses`/`canManageRooms`); since the "Campus & Room
    management moved to its own section" change below, that whole
    section is ADMIN-only end to end (a DEAN with only `timetable.manage`
    can no longer reach `/admin/campuses` at all — see the Admin nav
    bullet's `AdminLayout` gate) rather than being reachable-but-read-only
    from Timetable.
  - **Shifts — optional time-entry templates, never a hard constraint**:
    `Shift(id, name, studyMode [FT|PT], startTime, endTime, deletedAt)`
    (migration `20260727060000_shifts`) is a reusable time-of-day preset
    (e.g. "Shift 1 (FT): 08:00-12:00") scoped to a studyMode — a study
    mode can have several. Gated by a third ADMIN-only key,
    `shift.manage` (migration `20260727070000_shift_permission`, same
    "centrally administered, not per-faculty" reasoning as campus.manage/
    room.manage, same `canManageShifts`-hides-the-controls UI treatment
    via a new "Shifts" tab, `admin/timetable/shifts/`). Critically,
    `TimetableSlot` has NO relation to `Shift` at all — a shift pick is
    purely a client-side convenience that copies its `startTime`/
    `endTime` into the (always-editable, never-locked) time fields
    already on the form; the slot itself only ever stores the resulting
    plain strings, exactly like a hand-typed time. This is why reading/
    picking a shift needs no permission beyond `timetable.manage` itself
    (unlike creating one) — a `getShiftOptions` list in
    `admin/timetable/queries.ts`, unscoped like campuses/rooms. Offered
    in both places a session's time is entered: the single-slot Add/Edit
    dialog (filtered to the SELECTED ASSIGNMENT's class's studyMode,
    recomputed live as the assignment changes, same pattern as the Day
    picker) and the Build Timetable week builder (filtered to the ONE
    selected class's studyMode, shared by every row since every session
    in that builder already belongs to the same class). Because picking
    a shift only ever calls `setValue`/`updateSession` on the plain
    startTime/endTime fields, conflict detection (`findTimetableConflicts`
    /`findWeekBuilderConflicts`) needed zero changes — it already only
    ever looks at the resulting time, never caring where it came from.
  - **"Build timetable" — the whole-week builder**
    (`admin/timetable/build-timetable-client.tsx`, the default-selected
    tab on the Timetable page): builds an ENTIRE class's week in one
    submit instead of one slot at a time. Pick a class (dean-scoped,
    reusing the panel's existing scoped `classes` list — no new scoping
    logic needed) and a semester; the class's `studyMode` determines which
    day-columns are even OFFERED (FT: Sat-Wed, PT: Thu-Fri) — an
    unavailable day never appears as a section to add sessions under, not
    just rejected on submit. **Room is picked ONCE per class, at the top
    of the form** (business rule: a class normally uses the SAME room for
    its entire week, not a different one per session) — every session
    added below automatically uses that one room, computed at submit time
    as `row.roomOverride ? row.roomId : mainRoomId` per session, so
    changing the top picker re-applies to every non-overridden row with no
    extra sync needed. Each day section has its own free-form list of
    sessions (course-assignment picker restricted to that class's actual
    assignments for the selected semester, start/end time, and a
    secondary, off-by-default "Different room for this session" checkbox
    for the genuine exception case — e.g. one course needing a lab —
    which reveals a normal `"Room — Campus"` picker seeded with the
    class's main room but freely changeable; unchecking it drops the row
    back to silently following the main room), add/remove per row, no
    fixed count, any day can stay empty. `buildClassTimetable`
    (`admin/timetable/actions.ts`) is deliberately NOT shaped like the
    single-slot actions — it returns a structured `{ok: true, created} |
    {ok: false, violations: {sessionKey, message}[]}` result instead of
    throwing one joined error string, because a whole-week submission can
    have many independent problems across many rows and the UI needs to
    show each one against the specific row that caused it. Validates, in
    order, per session: day-valid-for-studyMode, the assignment actually
    belongs to the selected class+semester (defends against a tampered
    assignmentId), then a full conflict check via
    `findWeekBuilderConflicts` (`lib/timetable-conflicts.ts`) — the new
    piece here versus the single-slot path is that every session is
    checked BOTH against existing DB slots for that semester (via the
    already-existing `getConflictCandidates`) AND against every OTHER
    session in the same submitted batch, since two sessions in one
    submission can conflict with each other before either exists in the
    DB. All-or-nothing: if ANY violation exists anywhere, NOTHING is
    created — the UI keeps every row's entered data in place (nothing is
    ever cleared on failure, only on a genuine success) and shows each
    row's own violation messages inline beneath it, so an admin can fix
    just the flagged rows and resubmit without re-entering the whole
    week. On success, all sessions are created via one `createMany` call
    and audited as a single `TIMETABLE_WEEK_BUILT` entry (classId,
    semesterId, sessionCount) — not one audit row per session, matching
    the existing BULK_ASSIGNED/BULK_IMPORT "one summary entry per batch
    operation" convention. Single-session add/edit/delete for later
    mid-semester adjustments continues to use the pre-existing Weekly
    Grid tab's Add/Edit dialog and delete action unchanged — the week
    builder is for building a week from scratch, not the only way to
    touch a slot afterward.
  - **Lecturer availableDays — OPTIONAL per-lecturer availability, DAY
    or DAY+SHIFT granularity, HARD constraint when set, RE-ENTERED EVERY
    GENERATION CYCLE**: a `LecturerAvailability` join table (`id,
    lecturerId, dayOfWeek, shiftId` nullable — migration
    `20260807160000_lecturer_availability_day_shift`, replacing the
    earlier flat `Lecturer.availableDays DayOfWeek[]` column, which this
    migration drops) restricts which (day, shift) combinations a
    specific lecturer can ever be scheduled on. Zero rows for a lecturer
    = fully unrestricted (today's default). A day can be restricted at
    either granularity: one row with `shiftId = null` means "every shift
    that day is allowed" (day-level only, the original granularity); one
    or more rows with `shiftId` SET for that same day means "ONLY those
    shifts on that day" (day+shift level — e.g. Tue: Subax 1st+2nd only,
    Sat: Subax 2nd+3rd only, different shifts on different days for the
    same lecturer). A day never mixes both row shapes — guaranteed by
    the app layer (never a DB constraint), since the save action always
    replaces a lecturer's ENTIRE rule set atomically (delete-all-then-
    recreate), never a partial merge. The pure logic lives in
    `lib/timetable-days.ts`: `LecturerAvailabilityDayRule`
    (`{dayOfWeek, shifts: LecturerAvailabilityShiftRef[]}`, empty
    `shifts` = whole day) is the shape every consumer below passes
    around; `restrictedDaysForLecturer` (day-level intersection),
    `isShiftAllowedForLecturerOnDay` (the per-cell (day,shift) check),
    `formatAvailabilityRules` (e.g. "Tue (Subax 1aad, Subax 2aad) and
    Sat"), and `groupLecturerAvailabilityRows` (raw DB rows ->
    `LecturerAvailabilityDayRule[]`, the one place this grouping logic
    lives, reused by every server-side fetch) are all pure/unit-tested.
    **NOT a permanent Lecturer Registration field** — a lecturer's
    availability can change every semester, so it is deliberately set
    fresh as part of EACH auto-generate run rather than once at
    registration (an earlier version of this feature put a checkbox-
    per-day field on Lecturer Registration/Edit; that was reverted in
    favor of the wizard step below once it became clear availability
    isn't a one-time fact about a lecturer). Lecturer Registration
    (`admin/lecturers/`) does not ask for it at all.
    - **The "Lecturer availability" wizard step**
      (`admin/auto-timetable/lecturer-availability-step.tsx`): inserted
      into the auto-generate flow, between picking a semester level and
      the algorithm actually running for that level's batch. Lists
      every DISTINCT lecturer among that batch's schedulable
      assignments (deduped by lecturerId, derived client-side from the
      already-loaded `CreatedAssignmentSummary[]` — no extra query).
      Each lecturer's row is a collapsible list of day checkboxes;
      checking a day reveals an optional shift multi-select scoped to
      that lecturer's OWN FT/PT shift catalog (the union of studyModes
      among their own assignments in this batch) — leaving every shift
      box unchecked for a checked day means "any shift that day," same
      as the original day-only granularity; checking specific shifts
      narrows it further. Pre-filled from whatever `lecturerAvailability`
      that assignment already carries (the DB value as of when the
      assignments were fetched — i.e. from a prior generation run, if
      any); a lecturer with an existing restriction starts expanded, an
      unrestricted one starts collapsed. Confirming
      (`saveLecturerAvailableDaysForGeneration`,
      `admin/auto-timetable/actions.ts`, gated on `timetable.generate`
      — not `user.manage`, since this is part of the generation
      workflow) REPLACES each listed lecturer's entire
      `LecturerAvailability` rule set in one transaction (a per-row
      `tx.lecturerAvailability.deleteMany` + `createMany` — necessarily
      a delete-then-recreate, since each lecturer/day gets a genuinely
      different value, unlike `CLASS_PERIOD_BULK_UPDATED`'s single
      shared new value — with `BULK_TRANSACTION_OPTIONS`, the
      established variable-sized-batch-loop convention), scoped to
      lecturers the caller can actually see (`lecturerDeanWhere` for a
      Dean, silently skipping the rest — never trusting client-supplied
      lecturer ids) and defended against a stale/deleted shift id
      (silently dropped, never written as a dangling reference — a
      `prisma.shift.findMany` existence check before writing), audited
      as `LECTURER_AVAILABLE_DAYS_SET_FOR_GENERATION` with old/new
      `{dayOfWeek, shiftIds}` per lecturer, THEN proceeds straight to
      `previewAutoTimetableBatch` (which reads the just-written values
      fresh from the DB, so the algorithm sees exactly what was just
      set — no extra plumbing needed for that part).
    - **Shown once per level per session, re-shown for a different
      level, and explicitly re-openable**: a per-level
      `availabilityConfirmedKeys` set (`auto-timetable-generator-
      client.tsx`) gates the existing auto-preview effect — selecting a
      level whose key isn't in the set shows the availability step
      INSTEAD of auto-fetching a preview; confirming the step both
      updates the set and fetches the preview directly (the effect's
      own `[effectiveKey]`-only dependency array is intentionally left
      alone, matching its existing pattern for `shiftOverrideCounts`).
      Switching to a level not yet visited this session (a DIFFERENT
      `semesterId:level` key) always shows the step fresh — this is
      what makes "re-run generation for a different semesterNumber
      later, set different days/shifts for the same lecturer" hold,
      since `LecturerAvailability` is one shared rule set per lecturer,
      overwritten per run, not a per-level snapshot. An "Edit lecturer
      availability for this level" link (shown once schedulable
      assignments exist) lets the admin/dean deliberately re-open the
      step for the level they're currently on, without switching away
      and back. A local `savedAvailabilityByLecturer` map (keyed by
      lecturerId, valued `LecturerAvailabilityDayRule[]` resolved back
      from the save payload's raw shift ids against the already-loaded
      shift catalog) layers ON TOP of the (never refetched mid-session)
      `createdAssignments` prop when pre-filling the step and when
      building `assignmentMetaById`'s own `lecturerAvailability` (used
      when manually dragging a previously-unscheduled chip in the
      overview) — so re-opening the step, or dragging a chip, after a
      save earlier in the SAME session reflects what was actually just
      saved, not the page-load-time snapshot.
    - Nothing about how the restriction is READ changed in kind — every
      consumer below still just reads `Lecturer.availability` (now at
      whichever granularity was set) exactly as before, regardless of
      where or when it was last set; each was upgraded from a flat
      `DayOfWeek[]` check to the richer `LecturerAvailabilityDayRule[]`
      check:
    - **Auto-generate** (`lib/auto-timetable.ts`): for each assignment,
      `restrictedDaysForLecturer` narrows the class's own FT/PT+Period
      valid days down to the intersection with the lecturer's available
      DAYS (day-level only — a shift-restricted day is still "available"
      at this stage; empty `lecturerAvailability` leaves the class's
      valid days untouched — zero behavior change for an unrestricted
      lecturer). Within that day set, `findFirstOpenSlot` additionally
      checks `isShiftAllowedForLecturerOnDay(day, shift.id, ...)` for
      EVERY (day, shift) pair it tries — so a day present in the
      day-level set can still reject a specific shift not on that day's
      own allowed list. Both placement passes (the day-reuse spacing
      rule and its fallback) search within this same restricted
      (day,shift) space — the fallback pass may still reuse the SAME
      allowed day at a DIFFERENT allowed shift/time, but it can never
      use a day OR a shift outside the restriction; an explicit
      per-assignment shift OVERRIDE is checked the same way and is
      NEVER exempt from this hard constraint (unlike its exemption from
      the day-reuse fallback). Reported as `Unscheduled` with a specific
      reason naming the exact restriction via `formatAvailabilityRules`
      — either "none of those day(s) are valid teaching days for this
      class" (zero day overlap at all, checked upfront, before any
      shift-combo work) or "no open slot within those" (the day overlap
      exists but nothing in the allowed (day,shift) space is free).
    - **Manual Timetable Builder & fullscreen auto-generate review**:
      `components/timetable/schedule-grid.tsx`'s `ScheduleGrid` — the
      one shared drag-and-drop component behind the Timetable Builder,
      the auto-generate overview's mini-cards, and its fullscreen modal
      — greys out and disables (as a real drop target, via dnd-kit's
      `disabled` droppable option, not just a CSS treatment) every CELL
      (a specific Shift-row x Day-column intersection — `GridCell`'s
      `restrictedCellBlocked`, computed via `isShiftAllowedForLecturerOnDay(day,
      row.id, ...)` since a grid row's id IS the real Shift id it
      represents) not allowed for the CURRENTLY-DRAGGED chip/session's
      own lecturer, for the duration of that one drag only. A
      day-level-only restriction blocks every cell in that whole
      day-column (same as before this upgrade); a day+shift restriction
      blocks only the non-listed shift-ROWS within that one day,
      leaving the allowed shift-rows droppable — this is what makes "a
      shift-restricted day greys out just the disallowed shift rows for
      that day, not the whole day" hold. Per-drag, not per-row/per-class
      — one class's grid can contain sessions from several different
      lecturers with different (or no) restrictions; dragging an
      unrestricted lecturer's chip never greys anything out.
      `ScheduleGridSession`/`ScheduleGridChip` both carry an optional
      `lecturerAvailability: LecturerAvailabilityDayRule[]`, threaded
      through end-to-end: `LecturerCourseAssignment`-adjacent queries
      (`getAssignmentOptions`/`getTimetableSlots` in
      `admin/timetable/queries.ts`, whose shared `lecturerWithAvailability`
      include resolves `lecturer.availability` with each row's `shift`
      relation — a plain `lecturer: true` only returns scalars, never
      relations), `AssignmentToSchedule`/`ScheduledSession`/
      `UnscheduledItem` (`lib/auto-timetable.ts`), and the auto-generate
      preview's local editing model (`PreviewSession`/`PreviewChip`/
      `PreviewAssignmentMeta` in `lib/auto-timetable-preview-state.ts`).
    - **Single-slot Add/Edit dialog** (`admin/timetable/
      timetable-client.tsx`): the Day dropdown's options are narrowed by
      `restrictedDaysForLecturer` on top of the existing FT/PT-narrowing
      (day-level, unchanged in kind); the Shift picker (`shiftsForClass`)
      gained a NEW narrowing on top of its existing period-based one —
      once a day is picked, `isShiftAllowedForLecturerOnDay(pickedDay,
      shift.id, ...)` filters it down to exactly that day's own allowed
      shifts, so picking Tue only ever offers Tue's allowed shifts and
      picking Sat only Sat's, even for the SAME lecturer/assignment. A
      small note (via `formatAvailabilityRules`) explains the narrowing
      when only some days/shifts are hidden; an amber "no day can be
      picked" banner appears when the restriction leaves zero valid days
      for the selected assignment's class, pointing at the "Lecturer
      availability" wizard step (Workload Import & Auto-Timetable)
      rather than Lecturer Registration — there's no per-lecturer edit
      surface left on the Lecturers page to link to.
    - **Workload Excel import validation** (all three variants — Bulk,
      By Class, By Semester): `lecturerAvailabilityConflictReason`
      (`lib/timetable-days.ts`, now taking `(studyMode, period, rules)`)
      flags a row as an ERROR in either of two cheap-to-detect,
      unambiguous cases — never a full bin-packing feasibility check
      against the row's own credit_hours, which stays the generation
      algorithm's job: (1) the matched lecturer's availability has ZERO
      DAY overlap with the target class's valid days at all (same check
      as before this upgrade), or (2) NEW — every day that DOES overlap
      has a shift-level restriction whose listed shifts all belong to a
      DIFFERENT studyMode/period than the class needs (e.g. every
      allowed shift on the one overlapping day is an Afternoon shift
      while the class is Morning) — so literally no (day,shift)
      combination could ever work. A PARTIAL match (some usable day
      exists) is never flagged at import time — the row is still
      genuinely schedulable, just more constrained. `WorkloadImportRow`
      (`admin/workload-import/schema.ts`) carries `lecturerAvailability`
      (the full `LecturerAvailabilityDayRule[]`, including each shift's
      name/studyMode/period so it round-trips without another lookup)
      through to `CreatedAssignmentSummary` (and therefore into the
      auto-generate preview/overview), resolved fresh from the DB via
      `groupLecturerAvailabilityRows` at confirm time for the By
      Class/By Semester variants (their own narrower round-tripped row
      shapes don't carry it) rather than trusted from the client.
- Result entry uses optimistic locking: compare updated_at before writing;
  reject stale writes with a clear error.
- **Late-add a result to an already-PUBLISHED assessment** — **UPDATED
  (app owner's decision): the new result is now created already PUBLISHED**
  (`addLateResult` also requires `assessment.publish`, sets
  `publishedBy`/`publishedAt`, audits `LATE_RESULT_ADDED` + `LATE_RESULT_PUBLISHED`
  with `automatic: true`) — no per-row Publish click; the grid / Review mark
  box / Student Lookup don't autosave such a row (Enter, Tab or leaving the
  box saves = publishes), and changing it later is the correction flow.
  `publishLateResult` + the row Publish button remain only for late rows
  created as DRAFT before this change. The original description below is
  otherwise unchanged history. — distinct from
  the correction flow (which changes an EXISTING published mark with a
  mandatory reason): this is for a student who is actively enrolled in the
  assessment's course/class/semester but currently has NO result row on it
  at all — a late enrollment, a class transfer, or a repeater added to the
  class after the original publish. Lecturer -> assessment's Results tab ->
  "Add result" on that student's row (only ever shown when the assessment is
  PUBLISHED — never DRAFT, where the row is just normally editable, and
  never CLOSED, which is fully immutable — and only for a row with no
  `resultId` yet; a student who already has a result never sees this
  button, so there is no way to reach it for someone correction should
  handle instead). `addLateResult`
  (`app/(app)/lecturer/assessments/[assessmentId]/actions.ts`,
  `results.enter` + `requireAssessmentOwner`) creates a NEW
  `AssessmentResult` row with `status: DRAFT` after re-verifying the
  enrollment actually belongs to this course+class+semester and is ACTIVE,
  and that no result row already exists for it (`ALREADY_HAS_RESULT`
  otherwise). It goes through the normal draft flow from there — the new
  row renders inline in the grid with a "Draft" badge, still editable
  (mark/attendance) via the ordinary `saveResult` path even though the rest
  of the grid is read-only, since `saveResult` now allows editing an
  EXISTING result that's still `DRAFT` regardless of the assessment's own
  status (blocked outright once the assessment is `CLOSED`) — and must be
  explicitly published separately via a per-row "Publish" button ->
  `publishLateResult` (same `assessment.publish` permission as the bulk
  Publish action, but scoped to this ONE result id) before a student can
  see it; nothing here ever re-touches any other student's already-
  published mark, and there is no bulk/automatic publish for late-added
  rows. Audited distinctly from a normal publish/correction:
  `LATE_RESULT_ADDED` (on create) and `LATE_RESULT_PUBLISHED` (on that
  row's own publish) — never `RESULTS_PUBLISHED`/`RESULT_CORRECTED`.
  Works identically for GROUP-mode assessments (the "Add result"/"Publish"
  controls live in `ResultGrid`, which every group card and the ungrouped
  section already reuse) — a late-added group member appears the same way
  a late ungrouped student does, since `getActiveEnrollments` already
  returns every active enrollment regardless of whether a result exists
  yet. Deliberately does NOT fire the WhatsApp/email "results published"
  notification hooks (`notifyResultsPublished`/`emailResultsPublished`) —
  those are scoped to "every PUBLISHED result on this assessment", so
  calling them here would silently re-notify every already-published
  student a second time; a later, single-recipient notification could be
  added if wanted, but wasn't part of this feature.
- **Result coverage summary** — a live "X of Y students have a result" line
  (` — N missing` appended only when N > 0) shown above the Marks Entry
  Grid on `AssessmentDetailClient`, for BOTH DRAFT and PUBLISHED
  assessments (useful before publishing, to see who's still missing, and
  after, to confirm coverage) — CLOSED is included too since it renders
  through the same component, though nothing changes it by then. Y is the
  total actively-enrolled students (`gridRows.length`, unchanged for the
  page's lifetime); X counts a student as "having a result" the instant a
  real `AssessmentResult` row exists for them on this assessment —
  DRAFT or PUBLISHED both count equally, the question is "does a row
  exist", not "is it visible to the student yet". Kept live WITHOUT a page
  reload via a `hasResultByEnrollment` map lifted into
  `AssessmentDetailClient` and updated through a plain `onResultRecorded`
  callback invoked directly at every place a result row gets created
  (`ResultGrid`'s own `saveResult`/`addLateResult` success paths, and
  `GroupResultGrid`'s "same mark" save, once per member) — deliberately
  NOT derived by re-reading the `gridRows` prop after a `router.refresh()`,
  since a client component's own `useState` is seeded once at mount and
  does not resync itself just because a parent Server Component later
  re-renders with new props (a plain React fact, not Next.js-specific);
  driving it through direct callbacks at the exact mutation site sidesteps
  that entirely and updates instantly for every entry path, including the
  ones that also happen to call `router.refresh()` afterward. The callback
  is intentionally idempotent (`markResultRecorded` no-ops if already
  true) so it's safe to call liberally rather than tracking "was this the
  first save" precisely.
- **Student Results Lookup** (`/lecturer/student-lookup`, nav "Student
  Results Lookup", `results.enter`) — a lecturer CONVENIENCE view, not a
  new write path: enter one `student_no` and see one row per assessment
  across the lecturer's OWN course assignments (`lecturer: { userId }`,
  same ownership predicate as My Courses/Reports) for which that student
  has a non-DROPPED enrollment. Unknown student and "not in any of your
  courses" are deliberately the same "No results found for this student in
  your courses" (no probing). Each row's action is decided by the pure
  `resolveLookupRowAction` (`student-lookup/row-action.ts`) and calls the
  EXACT existing actions from `lecturer/assessments/[assessmentId]/
  actions.ts`: no result + DRAFT assessment → inline `saveResult`; no
  result + PUBLISHED → `addLateResult` (lands DRAFT); DRAFT result →
  inline `saveResult` (+ `publishLateResult` when the assessment is
  PUBLISHED); PUBLISHED result → `correctResult` (mandatory reason);
  CLOSED assessment or non-ACTIVE enrollment → read-only with the reason.
  Every rule (permission, `requireAssessmentOwner`, status, optimistic
  lock, mark range) is re-enforced inside those actions; audit actions are
  whatever they already log. The existing result's `groupId` (or, for a
  GROUP-mode assessment with no result, the student's current group) is
  passed back so a save never clears the snapshot group reference.
- No CA total cap — lecturers decide their own assessment weights.
- Login rate limiting: 5 failed attempts -> lock 15 minutes (locked_until).
- Admin creates all accounts with temp password; must_change_password forces
  reset on first login. There is NO public signup and NO email flows in V1.
- No notifications in V1.
- Student registration is separate from account creation. Registering a
  student (student_no, full_name, gender, class) creates only a Student
  row — user_id is nullable, so a student can exist with no login. Accounts
  are generated later, per class or per student, from the standalone
  "Student Accounts" page: username = student_no, a synthetic email
  (student_no@students.sams.local) satisfies the User.email constraint,
  random temp password, must_change_password = true. Temp passwords are
  shown once (CSV download + print view) and never persisted in plaintext.
  `Student.email` is a SEPARATE, optional, real address (nullable, format-
  validated when given, never required — same "validate-if-present, skip-
  if-blank" pattern as `Student.phoneNumber`; captured on the Student
  Registration form and the Students bulk-import `email` column). It is
  NOT a login identifier (that's still `studentNo`) — it exists purely as
  a real notification channel: when it IS set, generating that student's
  account (single or "Generate accounts by class") ALSO emails their
  username + temp password automatically (`emailStudentCredentials`,
  `STUDENT_LOGIN_CREDENTIALS_EMAIL` template — a REAL send via Resend, not
  a share link, since email carries no ban risk), and publishing an
  assessment's results ALSO emails every affected student who has one a
  mark-free "your result is available, log in to view it" notice
  (`emailResultsPublished`, `RESULTS_PUBLISHED_EMAIL` template —
  deliberately NO `{mark}` placeholder, for privacy). (There is no in-app
  notification bell — see the deferred "In-app notification bell" roadmap
  item.) When `Student.email` is ABSENT the existing fallbacks are
  unchanged: credentials are shown once + CSV-downloaded, and results get
  no email. Both emails are fire-and-forget (see the WhatsApp
  Notifications section's email bullet) — a missing address, an unset
  `RESEND_API_KEY`, or a provider failure NEVER blocks account generation
  or result publishing.
  The ONE deliberate exception: a lecturer's still-unused temp password
  is also kept **encrypted at rest** (`User.pendingCredential`, AES-256-GCM,
  `lib/credential-crypto.ts`) so the persistent "Send credentials" action
  on Lecturer Accounts can re-send the SAME still-valid credential over
  WhatsApp without a password reset — decrypted only server-side, wiped
  the moment the lecturer changes their password (`mustChangePw` -> false)
  or an admin resets it. Never plaintext at rest; null when the
  `CREDENTIAL_ENCRYPTION_KEY` env var isn't configured (the feature then
  just degrades — the entry point is disabled).
- `Student.isActive` (`Boolean @default(true)`) is the student's OVERALL
  status (e.g. graduated, withdrawn, suspended) — a THIRD, independent
  concept alongside two that already existed: `EnrollmentStatus` (per
  COURSE, on `StudentCourseEnrollment` — ACTIVE/TRANSFERRED/DROPPED/
  COMPLETED) and `User.isActive` (the login account's own gate, moot for
  the many students with no account at all). Toggled manually from
  Student Registration's row menu (`deactivateStudent`/`reactivateStudent`,
  `students.manage`, audited as `STUDENT_DEACTIVATED`/
  `STUDENT_REACTIVATED`) — same Deactivate/Reactivate-never-delete
  convention as Users/Rooms/Campuses/Shifts, never a real delete. Setting
  it to false does NOT touch anything else — the student stays fully
  visible in every table/report, keeps every existing enrollment/result
  untouched, and can still log in if they have an account (deactivating
  the account itself is still the separate, existing `User.isActive`
  toggle on Admin -> Users). The ONE behavior change: `lib/enrollment.ts`'s
  two auto-enroll functions (`autoEnrollStudentIntoClassCourses`/
  `autoEnrollClassIntoAssignment`) both skip an inactive student going
  forward — a withdrawn/on-leave student stops being swept into new
  semesters' course plans or new course assignments, at the one shared
  choke point every auto-enroll caller (registration, class transfer,
  bulk import, new assignment, Open Semester, Bulk Assign, Workload
  Import) already goes through. The Students table gained a Status
  column (Active/Inactive badge) and filter, alongside the existing Class
  filter.
- Lecturer registration is likewise separate from account creation,
  mirroring Student exactly (see the "Lecturer registration split"
  roadmap entry for the full mechanics): registering a lecturer (staff_no,
  full_name, phone_number, title, department) at Admin -> Lecturers
  creates only a Lecturer row — `Lecturer.userId` is nullable, so a
  lecturer can be assigned to teach a course (LecturerCourseAssignment
  requires no account) before ever getting a login. Accounts are
  generated later, per lecturer or by department, from the standalone
  Lecturer Accounts page: **username = phone_number, not email** —
  `Lecturer.phoneNumber` is required and unique for exactly this reason
  (same role `Student.studentNo` plays), `User.email` is left `null` for
  these accounts (nullable at the DB level now). `Lecturer.fullName` is
  its own canonical field (independent of any User, same reasoning as
  Student.fullName) since `Lecturer.userId` being nullable means
  `lecturer.user.fullName` can no longer be relied on anywhere in the
  app — every lecturer-name display reads `lecturer.fullName` directly.
- User.username is unique and always set: ADMIN/DEAN/custom-role staff
  and legacy lecturer accounts use their email; students use their
  student_no; lecturer accounts generated via Lecturer Accounts use their
  phone_number. Login accepts EITHER username or email (case-insensitive),
  resolved with a single OR query — this already worked unmodified for
  phone-based lecturer login, since phone numbers never collide with the
  email pattern.
- Admin -> Users manages ADMIN/DEAN/custom-role staff accounts —
  email-based, created via the "Add user" dialog. It does **not** create
  or edit LECTURER accounts/profiles at all anymore (`createUser` rejects
  role LECTURER outright; `updateUser` rejects editing an existing
  LECTURER row, since overwriting a phone-based account's required-email
  form field would silently corrupt its username/login) — lecturer
  accounts are created exclusively via Lecturer Registration + Lecturer
  Accounts. Existing (pre-this-feature) LECTURER rows still list here for
  their non-profile account lifecycle — Roles & permissions, "Faculties
  overseen" is DEAN-only anyway, Reset password, Deactivate/Reactivate —
  none of which touch email/username, so they stay safe regardless of
  login method. STUDENT accounts are managed exclusively through Student
  Registration + Student Accounts. Each row's ... menu has Edit (disabled
  for LECTURER rows), "Roles & permissions" (RBAC — see the Authorization
  model section), "Faculties overseen" (DEAN rows only — dean_departments
  scoping, see the Dean module section), Reset password, and
  Deactivate/Reactivate. Reset password (`resetUserPassword`) generates a
  fresh temp
  password the same way account creation does (random, argon2id-hashed,
  mustChangePw forced true, failedLogins/lockedUntil cleared), shown
  exactly once in the same temp-password dialog used right after creating
  a user (title switches between "User created" and "Password reset") —
  never persisted or logged in plaintext, only the hash is stored and only
  the email goes into the audit row (PASSWORD_RESET). An admin can't
  reset or deactivate their OWN row — both menu items are disabled there
  (`user.id === currentUserId`, passed down from `getCurrentUser()` in
  page.tsx) so the lockout risk never even reaches the server-side
  CANNOT_RESET_SELF/CANNOT_DEACTIVATE_SELF guards that back them up.
- Bulk import (admin-only) exists for Students, Courses, Lecturers, and
  staff Users via one reusable flow: `components/admin/bulk-import-dialog.tsx`
  (generic Upload -> Preview -> Confirm dialog) driven by shared helpers in
  `lib/import/` (`parse.ts` for SheetJS parsing + 5MB/2000-row limits,
  `template.ts` for xlsx template generation, `preview.ts` for the
  duplicate-in-file/already-exists/OK row classification, `types.ts` for
  the shared shapes) plus a `bulk-import-actions.ts` per entity
  (students/courses/lecturers dirs) that supplies the template/preview/confirm
  Server Actions. Preview writes nothing — it parses server-side and
  returns a per-row status (OK / DUPLICATE_IN_FILE / ALREADY_EXISTS /
  ERROR with an exact reason); every row sharing a duplicate key is
  flagged, not just the 2nd+ occurrence, since there's no safe way to
  guess which is authoritative. Confirm imports ONLY the OK rows the
  client already computed, in one transaction, re-checking for conflicts
  immediately before the transaction (same catch-and-continue-is-unsafe
  rule as below — never discovered via a failed create). Students import
  creates Student rows only and auto-enrolls via `lib/enrollment.ts`
  exactly like manual registration; Courses import upserts nothing, only
  creates, uppercasing codes like the manual form; Lecturers import (now
  at `admin/lecturers/bulk-import-actions.ts`, moved off Users — see the
  "Lecturer registration split" roadmap entry) creates ONLY Lecturer rows
  (staff_no, full_name, phone_number, department), no User/account,
  mirroring Students import exactly — accounts are generated afterward
  from Lecturer Accounts, never by this import. Its dedup logic checks
  TWO independent unique keys (staff_no AND phone_number, either of which
  can collide alone) instead of the generic single-key `lib/import/preview.ts`
  helper every other import uses. Every import is audit-logged as
  `BULK_IMPORT` with entity type, filename, and row counts. Re-uploading
  an already-imported file is naturally idempotent — the second preview
  marks every row ALREADY_EXISTS, so confirm has zero OK rows to act on.
- **Historical Enrollments Import** (`admin/enrollments/historical-import-actions.ts`,
  a "Bulk import historical" button on Admin -> Students -> Enrollments,
  `enrollments.manage`) is a SEPARATE backfill tool for
  `StudentCourseEnrollment` records that were never entered when the
  system launched (e.g. a student now at semester level 7 with nothing
  recorded for levels 1-6) — genuinely distinct from every OTHER way an
  enrollment gets created (registration, class transfer, a new
  assignment, Open Semester, Workload Import), all of which go through
  `lib/enrollment.ts`'s `autoEnrollStudentIntoClassCourses`/
  `autoEnrollClassIntoAssignment`. This import deliberately NEVER calls
  either — it's pure historical record-keeping, not a real-time
  enrollment event, so it must never fire their side effects (no
  WhatsApp/email notify hook, no `AUTO_ENROLLED` audit rows, nothing
  semester-open-adjacent) — a single, direct `createMany` is the only
  write. Columns: `student_no`, `course_code`, `semester_level` (1-8),
  `year` (an `AcademicYear.name`, e.g. "2022-2023"). Preview validates
  each independently (unknown student/course/year is a real ERROR, not a
  skip) then resolves the real `Semester` row: **odd levels (1,3,5,7)
  require that year's Semester 1, even levels (2,4,6,8) require Semester
  2** — the same parity rule already established for auto-timetable
  eligibility and Missed Exam Registration's Form 2 filter, never
  reinvented. **No matching Semester record for that year is a flagged
  ERROR, never guessed/silently created** — an admin must add it via
  Academic Calendar first. Duplicate check (and therefore idempotency —
  re-uploading the same file skips every row the second time) is on the
  exact (student, course, semester) triple, reusing the generic
  `lib/import/preview.ts` dedup machinery every other bulk import here
  uses. **`classId` is resolved from the student's CURRENT
  `Student.classId`** — the input has no class column, and
  `Student.classId`'s own schema comment says exactly this is what it's
  for ("the CURRENT class; history is held by enrollments" — once
  created, an enrollment's own `classId` becomes the fixed historical
  record regardless of any later transfer); for the normal case (a
  batch's class row never changes across a student's 8 semester levels)
  this is exactly correct — the one edge case it can't get right (a
  student transferred to a different class row partway through their
  history) needs a manual fix afterward via the Enrollments page's own
  tools. Every created row is written with `status: "COMPLETED"` (not
  the default `ACTIVE` — these are finished past semesters, not ones the
  student is currently taking) and `enrolledAt` backdated to the
  resolved semester's own `startDate` (never "now" — these represent
  something that happened in the past, and defaulting to today would
  make a whole backfilled history look freshly enrolled in every
  list/report that sorts or displays by `enrolledAt`). Audited as the
  same `BULK_IMPORT` action every other import uses, `entity:
  "StudentCourseEnrollment"`, `entityType: "HistoricalEnrollment"` in
  `newValue`, with row counts and filename.
- Special Exam / Missed Exam Registration is a pure registration/reporting
  feature — a record of WHY a student missed a midterm/final exam, with
  NO connection to Assessment/AssessmentResult anywhere (no approval
  workflow, no special-exam scheduling — recording the reason is
  completely separate from grading, which stays out of SAMS's scope per
  the original spec). It is a deliberate TWO-STEP flow: an admin-defined
  **Special Exam Period** (Form 1) is the container every record belongs
  to; registering missed exams (Form 2) always happens against an
  EXISTING period, never a bare semester picked ad hoc. A new system
  role, **EXAM_OFFICE**, is read-only and university-wide: it holds
  exactly `exam.records.view` and nothing else, seeded like every other
  system role (`SYSTEM_ROLES`/`DEFAULT_ROLE_GRANTS` in `lib/
  permissions.ts`) and assignable to any user via the existing multi-role
  "Roles & permissions" access dialog on Admin -> Users — no
  special-casing was needed there beyond the pre-existing STUDENT
  exclusion, since a new Role row just works with every generic role
  picker in that page. `/` redirects an EXAM_OFFICE session straight to
  `/exam-office` (landing priority ADMIN > DEAN > LECTURER > STUDENT >
  EXAM_OFFICE, same "role names are presentation only" convention as
  every other landing redirect).
  - **`SpecialExamPeriod`** (`id`, `academicYearId`, `semesterId`, `name`
    — auto-composed server-side as `"{academicYear.name} — {semester.name}"`,
    never free-typed — `status`, `createdById`, `createdAt`).
    `academicYearId` is denormalized off `semesterId` (a Semester already
    belongs to exactly one AcademicYear) purely so the year+semester
    combo can be uniqueness-checked and displayed without an extra join —
    same "denormalize, keep in lock-step at creation" convention this
    feature's own records already use elsewhere.
    `@@unique([academicYearId, semesterId])` — one period per real
    academic-calendar semester, full stop. `status` (`SpecialExamPeriodStatus`:
    `OPEN`/`CLOSED`, default `OPEN`) gates whether the period still
    accepts NEW registrations — NOT a "one open period globally" rule;
    several periods for different semesters can be open at once. Closing
    is REOPENABLE (an admin mistake shouldn't need a support ticket to
    fix, same reversible-status-toggle convention as Room/Campus/Shift
    deactivate/reactivate) and never touches any already-recorded
    `MissedExamRecord` — Edit/Delete on existing records stay governed
    purely by `exam.records.manage`/`.delete`, regardless of the period's
    current status; closing only blocks NEW registrations. Enforced in
    TWO places, not just the UI: Form 2's period picker only ever offers
    `status: "OPEN"` periods (a closed one simply isn't selectable), AND
    `recordMissedExamsBulk` independently re-checks status server-side
    before writing, throwing `PERIOD_CLOSED` otherwise — a real boundary
    a stale page cannot route around.
    `MissedExamRecord` carries `specialExamPeriodId` (replacing a bare
    `semesterId` it briefly had) — every record belongs to exactly one
    period. **`MissedExamRecord` references `courseId` DIRECTLY** (a bare
    `Course`, not a specific `StudentCourseEnrollment`) — see the FORM 2
    bullet below for why (the course list is no longer derived from the
    student's own enrollment history at all) and the "Form 2 shows ALL
    system courses" changelog entry for the full migration history
    (this field has gone `courseId+assignmentId` -> `enrollmentId` ->
    back to `courseId`, as the feature's design evolved). `studentId` is
    simply which student the record is about (the office looks the
    student up directly by student_no) — not a denormalization of
    anything else on this model.
  - **FORM 1 — Special Exam Period management** (`/admin/exam-periods`,
    `exam.periods.manage` — **ADMIN-only**, deliberately never granted to
    DEAN: this is a university-wide setup concept, same "centrally
    administered" reasoning as `campus.manage`/`room.manage`/
    `shift.manage`, NOT the faculty-scoped concern `exam.records.manage`
    is). A simple, infrequent action: "Create period" -> pick an
    Academic Year -> pick one of ITS Semesters (the picker excludes
    semesters that already have a period, computed client-side from the
    already-loaded period list — a smoother UX on top of the real guard)
    -> confirm. `createSpecialExamPeriod` re-verifies the semester
    actually belongs to the given academic year and pre-checks the
    duplicate with a friendly, specific thrown message ("A Special Exam
    Period already exists for {year} — {semester}.") before ever relying
    on the raw unique-constraint violation — same
    thrown-message-not-generic-code pattern as `createSemester`'s own
    `(academicYearId, semesterNumber)` conflict check. A list of existing
    periods (name, year, semester, record count, Open/Closed badge,
    created by) with a Close/Reopen `...`-menu action
    (`setSpecialExamPeriodStatus`) — Close asks for confirmation first
    ("This will prevent any further missed-exam registrations for this
    period. This can be reopened later if needed."), Reopen doesn't (same
    reactivate-needs-no-confirm convention as Room/Campus/Shift). Neither
    touches any already-recorded `MissedExamRecord` — closing only
    removes the period from Form 2's picker for NEW registrations.
    Audited as `SPECIAL_EXAM_PERIOD_CREATED`/`_CLOSED`/`_REOPENED`.
  - **FORM 2 — student lookup + ALL-system-courses registration grid**
    (`exam.records.manage`, ADMIN + DEAN — same WHAT/WHERE split as every
    other dean-scoped feature): lives at `/admin/missed-exams` and
    `/dean/missed-exams`, one shared panel (`admin/missed-exams/panel.tsx`),
    scope re-derived from the caller's ROLE every call via
    `lib/dean-scope.ts`'s `missedExamRecordDeanWhere` (nests through
    `student` -> class -> program -> department directly, reusing
    `studentDeanWhere`, not duplicated — `MissedExamRecord` carries no
    enrollment/class of its own to nest through anymore) and
    `studentDeanWhere` again (for the student lookup itself). **No Class/
    Semester-Level picker, and — as of this design — no enrollment
    derivation of any kind**: flow is (1) pick an EXISTING, OPEN Special
    Exam Period (dropdown — a CLOSED period is never offered here at all,
    see the `SpecialExamPeriod` bullet above) — if **zero** OPEN periods
    exist at all, the whole rest of the form is replaced by a blocking
    "No Special Exam Period set up yet" message with a direct link to
    Form 1, rather than silently blocking or letting the grid render with
    nothing selected; (2) office staff types the student's `student_no`
    directly and clicks "Look up" (or presses Enter) —
    `lookupStudentForMissedExam(studentNo)` resolves the student
    (case-insensitive, dean-scoped via `studentDeanWhere`; an unknown or
    out-of-scope student_no returns null, never leaking whether they
    exist elsewhere) and returns **ALL active courses in the system**
    (`getAllCourseOptions`, university-wide, completely unscoped by the
    student — deliberately NOT filtered by enrollment, semester level, or
    parity, which is the whole point of this design: office staff know
    from paperwork/context which courses the student actually took, and
    a student's own enrollment records can themselves be incomplete or
    wrong, which is exactly the situation a missed-exam registration
    exists to handle — deriving the course list FROM that same
    potentially-incomplete data was the wrong foundation, see the "Form 2
    shows ALL system courses" changelog entry for the full history of why
    this replaced the earlier enrollment/parity-derived design). Because
    the course list never depends on the period, picking a different
    period after a lookup no longer invalidates the grid — the period
    only matters at Save time (which period the records attach to, and
    whether it's still OPEN). (3) Each row is one **course** — Course
    Name | Midterm | Final | All | Reason Type | Reason Note — with a
    client-side search box (`TableSearchInput`, matching this app's
    established "searchable list" pattern, e.g. `SearchableSelect`
    pickers elsewhere) filtering the potentially-large course list by
    name or code. Checking Midterm or Final for a row enables (un-disables)
    that row's Reason Type/Note fields — they're inert until a row is
    actually checked. "All" is a derived checkbox (`checked = midterm &&
    final`) that sets both together — there is no separately-stored "all"
    state. "Save" submits only the rows with at least one of Midterm/
    Final checked, with `examType` derived as `BOTH`/`MIDTERM`/`FINAL`.
    `recordMissedExamsBulk` re-resolves the student (dean-scoped), the
    period (existence + OPEN status), and re-verifies every submitted
    `courseId` against real, active `Course` rows before writing — never
    trusting the client's own copy of the picker list; an invalid/stale
    courseId is silently skipped (never force-created), and the client is
    told how many were skipped. Courses themselves are NEVER
    faculty-scoped in this flow (there's no department relation on
    `Course` and the picker is deliberately university-wide) — the
    Dean-scoping check is entirely on the STUDENT, not the course list,
    which is exactly what "a Dean can only register for students in their
    own faculty even though the course list isn't faculty-filtered"
    means in practice. The valid rows are created via ONE `createMany`
    (no interactive transaction needed — every check is a plain read done
    before the single write), each record referencing `courseId`
    directly. Audited as ONE `MISSED_EXAM_BULK_RECORDED` summary entry
    per submission (entity `Student`, entityId = the student — period
    name, student_no/name, created/skipped counts) — matching the
    established one-entry-per-batch-operation convention
    (`BULK_ASSIGNED`, `TIMETABLE_WEEK_BUILT`), never one row per record.
    A separate, already-recorded-records list (filterable, paginated)
    sits below the grid for visibility into what's already been logged —
    its "Class" column shows the student's CURRENT `Student.classId`
    (there's no per-record class anymore, since the record doesn't
    reference an enrollment) — with per-row **Edit** and **Delete**
    actions:
    - **Edit** (`exam.records.manage` — the SAME key that gates recording
      a new record; per-user/per-role tailoring is expected to happen via
      the granular permission system, not a separate key) opens a small
      dialog to change Exam Type (Midterm/Final/Both — "Both" is this
      dialog's equivalent of the bulk grid's "All"), Reason Type
      (`SearchableSelect`, matching the same visual/UX treatment as
      everywhere else Reason Type appears in this module — see the
      "Reason Type" bullet below), and Reason Note. Who/which course/
      which period a record is for never changes here — that's a
      different record, not an edit. `updateMissedExamRecord` re-scopes
      the lookup through the caller's own dean scope (a record outside a
      Dean's faculty resolves as `NOT_FOUND`, never leaking its
      existence) and audits `MISSED_EXAM_UPDATED` with the full
      old->new value.
    - **Delete** (`exam.records.delete` — see the dedicated permission
      bullet immediately below) removes the record after a
      `window.confirm` (same lightweight per-row destructive-confirm
      pattern as `deleteLecturer`/`deleteTimetableSlot` — no bespoke
      `AlertDialog` component exists in this app for this). A genuine
      hard delete (`MissedExamRecord` has no `deletedAt` column, same
      "narrow, deliberately hard-delete" precedent as `deleteLecturer` —
      this isn't in the "assessments/results/enrollments/audit logs"
      category the soft-delete-only rule is about). `deleteMissedExamRecord`
      re-scopes the same way as edit and audits `MISSED_EXAM_DELETED`
      with what was deleted (student, course, exam/reason type) and by
      whom. The Delete button is only rendered client-side when the
      session holds `exam.records.delete` — `canDelete`, computed in
      `panel.tsx` from `ctx.permissions.has(...)` and passed down as a
      prop; Edit has no such gate since reaching this page at all already
      requires `exam.records.manage`. Either way, the SERVER-side
      `requirePermission` check inside each action is the real boundary —
      the client-side `canDelete` flag is cosmetic, same rule as every
      other permission-gated UI control in this app.
  - **`exam.records.delete` is SEPARATE from `exam.records.manage`**:
    `exam.records.manage` now covers create AND edit (both were always
    the same "you may write this record" concern); deleting is a
    strictly more destructive action, so it's its own independently
    grantable/revocable key. Both default to the same holders
    (ADMIN + DEAN, same as before this split) — the point isn't a
    different default population, it's that the granular per-role/
    per-user permission system (custom roles, or a per-user DENY
    override layered on top of a role that holds both) can now produce a
    user who can create/edit missed-exam records but NOT delete them,
    which was impossible while a single key covered all three actions.
    Same WHAT/WHERE split as every other dean-scoped feature — a Dean
    holding `exam.records.delete` can still only delete records within
    their own faculty (the dean scope is unaffected by which specific
    key is being checked).
  - **Reason Type field uses `SearchableSelect`, not a plain `Select`**,
    everywhere it appears in this module (the records list's filter bar,
    the bulk grid's per-row picker, and the Edit dialog) — a deliberate
    visual/UX-consistency choice for this feature specifically, even
    though Reason Type is a small, fixed 4-value list that would
    otherwise fall under this app's general "keep truly small fixed
    lists as plain `Select`" convention (see the Conventions section).
    No change to the options themselves (ILLNESS/CHEATING/EMERGENCY/
    OTHER) — purely the picker component.
  - **Exam Office report** (`exam.records.view`, EXAM_OFFICE only — never
    granted to ADMIN/DEAN by default): `/exam-office`, its own standalone
    section (own `layout.tsx` gate, no hub/tabs — a single-purpose
    read-only report, same shape as `/admin/whatsapp`). Deliberately
    **NOT** scoped by `dean_departments` anywhere — the whole point of
    this role is cross-faculty visibility, so `exam-office`'s query
    module has no dean-scoping helper applied at all, ever, and a faculty
    is instead just one plain filter among several: free-text search
    (student name/no or course), **Special Exam Period** (which
    inherently filters by academic year + semester — there is no
    separate raw semester dropdown), Faculty, Course, Exam Type, Reason
    Type — same server-paginated table toolkit as every other large
    table in this app (`lib/pagination.ts` + `lib/use-url-table-state.ts`
    + `TablePagination`/`TableSearchInput`). Every period (active or not)
    is offered here — the report is a historical view, unlike Form 2's
    registration picker, which only offers active ones. No write/approve/
    edit action exists anywhere on this page — genuinely read-only,
    matching the feature's own no-approval-workflow design. Export to
    Excel via the same `xlsx` + base64 + `lib/download.ts`'s
    `downloadBase64` pattern Dean/Lecturer Reports already use,
    respecting the exact same filters as the on-screen table.

## WhatsApp Notifications (optional, unofficial, best-effort)

**This is NOT the official Meta Business API.** It automates a real
WhatsApp number via an unofficial library (Baileys, using the WhatsApp
Web protocol) run as a separate, self-hosted Node.js process
(`whatsapp-service/`) on a VPS — never inside the Next.js app's
request/response cycle. This violates WhatsApp's ToS and risks the
number being banned at any time; that risk is accepted knowingly. **The
main app must be fully functional with this feature entirely off** — no
core flow (auth, marks, results, timetable, anything) may ever depend on
a WhatsApp send succeeding, or on the worker process even being alive.

- **Zero direct coupling between the two processes.** The Next.js app
  (Vercel, serverless) and the WhatsApp worker (VPS, long-running) never
  call each other over the network — they coordinate ENTIRELY through
  two shared Postgres tables. This is deliberate: a serverless function
  calling out to a VPS endpoint would need public exposure + auth and
  could hang/time out; a DB-mediated queue needs neither, and the DB
  connection is already a hard dependency both sides have anyway.
  - `whatsapp_notification_logs` is both the outbox QUEUE and the
    delivery LOG — one row per notification attempt (`PENDING` ->
    `SENT`/`FAILED`), with `recipientType`/`recipientId` (Student.id or
    Lecturer.id, no FK — polymorphic, mirrors AuditLog's entity/entityId
    shape) plus a `recipientName`/`phoneNumber` snapshot so the log stays
    readable even if the profile is later changed/deleted.
  - `whatsapp_settings` is a single row (`id = "singleton"`,
    `WHATSAPP_SETTINGS_ID` in `lib/whatsapp-notify.ts`): `enabled` (the
    admin kill switch) and `connectionStatus`/`lastHeartbeatAt`, written
    exclusively by the worker so the admin page can show Connected /
    Disconnected / Needs QR re-scan without ever pinging the worker
    directly.
- **Enqueueing (Next.js side, `lib/whatsapp-notify.ts`) never throws.**
  `notifyResultsPublished`/`notifyLeaveNotice` (the passive hooks) each
  wrap their entire body in try/catch and swallow every error — a missing
  phone number, the feature being off, or a DB hiccup all just silently
  no-op. This is what makes the hook safe to `await` directly inside a
  core Server Action (publish, leave-notice create) without any extra
  try/catch at the call site: publishing results, for example, always
  succeeds regardless of whether WhatsApp is enabled, configured, or
  working. Enqueueing itself (one Prisma insert per row) is fast enough
  to just await rather than defer — the real "fire-and-forget" boundary
  is the SEND, which happens later, out-of-process, on the worker's own
  poll cycle. `sendTimetableNotifications` (the timetable one — MANUAL
  now, see the "Trigger points" bullet) and `sendManualNotification` are
  called from Server Actions the caller is waiting on, so they RETURN an
  enqueued/skipped count (still never throw per recipient) rather than
  being pure fire-and-forget. **`LECTURER_LOGIN_CREDENTIALS` and
  `TIMETABLE_READY` don't enqueue at ALL** — they build a `wa.me`
  manual-share link the admin opens themselves
  (`buildLecturerCredentialsShareUrl` / `buildTimetableReadyShareUrl`);
  the worker never sees them. See the "Lecturer login credentials" and
  "Timetable Ready" bullets below.
- **Sending (VPS side, `whatsapp-service/`) is a separate deployable**
  with its own `package.json` — plain `pg` (not Prisma), so it never
  needs to track the main app's schema.prisma or run `prisma generate`.
  It polls `whatsapp_notification_logs` for `PENDING` rows (batches of
  10, oldest first), sends each via Baileys, and writes back
  `SENT`/`FAILED` + the error. **The queue is drained at a controlled ONE
  MESSAGE PER 5 SECONDS** (`INTER_MESSAGE_DELAY_MS`, default 5000, env-
  overridable) — never a burst — which matters most for the manual "Send
  timetable notifications" action that can enqueue hundreds of rows in
  one click. A `batchInFlight` flag makes only one poll batch run at a
  time (the `setInterval` fires every 5s but a tick that lands mid-batch
  just returns), so overlapping ticks can't re-fetch the same PENDING
  rows and send them in parallel — without it the 5s pacing would be
  defeated and rows could double-send. See `whatsapp-service/README.md`
  for VPS setup, session persistence, and re-scanning the QR code.
- **Phone numbers live on the Student/Lecturer PROFILE, not User** —
  `Student.phoneNumber`/`Lecturer.phoneNumber`, both nullable. Deliberate:
  a Student often has no User at all (see Student registration below),
  but should still be able to receive notifications; keeping it at the
  same profile level for Lecturer (who always has a User) keeps the two
  symmetric. Notifications only ever send if the field is set —
  `PHONE_NUMBER_PATTERN` in `lib/whatsapp-notify.ts` is the one shared
  format validator (optional "+", 8-15 digits) used by every form that
  captures it (student registration + a small standalone "edit phone"
  dialog on the Students table, since there was no general student-edit
  form before this and most existing students were registered before
  the field existed; the Lecturer create/edit form under Admin -> Users).
- **Trigger points** — two passive hooks (each a thin call at the end of
  an existing Server Action, never new business logic of its own) plus
  ONE manual, explicit-click sender:
  - `publishAssessment` (lecturer) -> `notifyResultsPublished` -> every
    student with a newly-PUBLISHED result on that assessment.
  - `createDailyLogEntry`, only when `type === "LEAVE_NOTICE"` ->
    `notifyLeaveNotice` -> whichever single party the entry names
    (`relatedLecturerId` or `relatedStudentId` — identical handling
    either way, same pattern the daily-log action itself already uses).
    NOTE/PROBLEM entries never notify.
  - **Timetable notifications are MANUAL and per-batch, NOT an automatic
    per-edit hook** (see the "Manual, per-batch, rate-limited timetable
    notifications" roadmap entry). `createTimetableSlot`/
    `updateTimetableSlot`/`deleteTimetableSlot`/`clearClassTimetable`/
    `confirmAutoTimetableBatch`/`clearSemesterLevelTimetable` enqueue
    NOTHING — a drag-and-drop session, a single-slot form edit, an
    auto-generate confirm, a clear: none of them message anyone. Instead
    an admin/dean clicks **"Send timetable notifications"** once the
    timetable is in its final shape, from either of two places:
    - **Per semester-number batch** — a persistent card on Workload
      Import & Auto-Timetable (`/admin/workload-import`,
      `/dean/workload-import`), sibling to "Clear timetable for a
      semester level", gated on `timetable.generate`. Pick a
      `Class.currentSemesterNumber` level -> a preview dialog (student/
      lecturer counts, per-class breakdown, "already sent at [time]"
      warning) -> `sendTimetableBatchNotifications(semesterNumber, force?)`
      resolves every ACTIVE student in every class at that level that has
      a built timetable in the active semester, PLUS every lecturer with
      a `TimetableSlot` in that batch (dean-scoped via `classDeanWhere`),
      and hands them to `sendTimetableNotifications`.
    - **Per class** — a "Send notifications" button next to "Clear
      timetable" on the Timetable Builder
      (`build-timetable-client.tsx`), gated on `timetable.manage`,
      scoped to the currently-picked class + semester
      (`sendClassTimetableNotifications(classId, semesterId, force?)`).
    Both funnel into `lib/whatsapp-notify.ts`'s `sendTimetableNotifications`
    — fills the shared `TIMETABLE_CHANGE` template once (both
    `{studentName}` and the newly-added `{recipientName}` placeholder
    hold the recipient's own name, since the audience is now mixed
    student/lecturer), enqueues one `WhatsAppNotificationLog` row per
    recipient (`entity: "Class"`, `entityId: classId`), returns
    `{enqueuedStudents, enqueuedLecturers, skipped}`. The worker then
    paces the actual sends at one message / 5s. Recipient resolution
    lives in ONE place, `admin/timetable/queries.ts`'s
    `resolveTimetableNotificationRecipients(classes, semesterId)`, reused
    by both actions (the caller passes an already-dean-scoped class
    list). Audited as `TIMETABLE_NOTIFICATIONS_SENT` (one entry per
    click, `scope: "batch" | "class"`, counts, `resent` flag).
  - **Duplicate-send guard**: `getRecentTimetableSend(classIds)`
    (`lib/whatsapp-notify.ts`) returns the most recent `TIMETABLE_CHANGE`
    log row for those classes within 24h + how many are still `PENDING`.
    The preview surfaces it as an amber "already queued at [time] ([N]
    still sending) — resend anyway?" banner and flips the button to
    "Resend anyway"; the send action ALSO re-checks server-side and
    throws `RECENTLY_SENT` (mapped to a clear message in
    `lib/action-error.ts`) if a send happened within
    `TIMETABLE_RESEND_GUARD_MS` (10 min) unless `force: true` — belt-and-
    braces against a stale preview / rapid double-click.
- **Admin controls** live at `/admin/whatsapp` (nav-gated on the one
  `whatsapp.manage` permission, ADMIN-only — same "centrally
  administered" split as campus.manage/room.manage/shift.manage): an
  on/off toggle (`setWhatsAppEnabled`), a connection-status card (with
  client-side staleness detection — a heartbeat older than 2 minutes
  shows as "stale" even if the stored status still says CONNECTED, since
  the worker may have died without updating anything), and a paginated,
  filterable delivery log with per-row **Retry** on `FAILED` rows
  (`retryWhatsAppNotification` just flips the row back to `PENDING` for
  the worker's next poll — the admin page never talks to the worker
  directly, same DB-mediated coordination as everything else here). A
  second tab on the same page, **Notification Templates** (gated on its
  own `notification.templates.manage` permission — ADMIN-only,
  independent of `whatsapp.manage` so the two concerns, on/off vs.
  wording, can be granted separately), lets an admin customize the
  message text for each notification event type.
- **Message templates / extensible event types** (`WhatsAppMessageTemplate`
  — see the "Custom notification event types + manual send" section below
  for the full current-state design; the paragraph immediately below
  covers only what didn't change from the original built-in-3-triggers
  version) hold the `templateText` sent for each event, with
  `{placeholder}` tokens filled in per recipient — e.g. `{studentName}`,
  `{mark}`, `{changeSummary}`. The 3 original triggers
  (RESULTS_PUBLISHED/LEAVE_NOTICE/TIMETABLE_CHANGE) are still seeded with
  the EXACT text each hardcoded before this table existed, so nothing
  about an outgoing message changed when this table (or later, its
  extensibility) was added, until an admin deliberately edits one.
  `updateWhatsAppTemplate` (`admin/whatsapp/actions.ts`) rejects a save
  containing any `{placeholder}` outside the known set for that row's
  OWN triggerKind/eventKey (real typo protection, e.g. `{studnetName}`,
  or a placeholder that's valid for a different event), audited as
  `WHATSAPP_TEMPLATE_UPDATED` with old/new text; "Reset to default"
  (`resetWhatsAppTemplate`, AUTOMATIC only — see below) restores the
  registry's coded default and audits `WHATSAPP_TEMPLATE_RESET` the same
  way. `lib/whatsapp-notify.ts`'s three AUTOMATIC notify functions fetch
  the effective template via `getEffectiveAutomaticTemplate` — a 60s
  in-memory cache (same shape as `lib/permission-cache.ts`, explicitly
  invalidated right after a save/reset/create/deactivate/reactivate) so a
  fan-out (e.g. one call per student on a class-wide timetable change)
  hits the DB once, not once per recipient — then fill it with
  `fillTemplate`. **Fallback safety**: `getEffectiveAutomaticTemplate`
  only ever returns a DB-stored template if it's non-blank AND uses only
  known placeholders for that event; anything else (missing row, empty
  string, a placeholder that somehow became invalid, e.g. edited directly
  in the DB) falls back to the seeded default rather than risk a
  broken/literal `{typo}` reaching an outgoing message — a MANUAL
  template has no such default to fall back to, see below. The Templates
  tab's textarea shows the same available-placeholders list as clickable
  chips, a live preview (sample data, filled client-side via the same
  pure `fillTemplate`/`findUnknownPlaceholders` from
  `lib/whatsapp-templates.ts` — safe to import client-side since that
  module has no `prisma` import), and disables Save on an empty or
  invalid template. A user with `whatsapp.manage` but not
  `notification.templates.manage` sees the tab read-only (textarea
  disabled, Save/Reset hidden) rather than not seeing it at all — same
  "hide the controls, not the whole view" pattern as
  Campus/Room/Shift's own manage-vs-view split.

### Custom notification event types + manual send

Event types are no longer a fixed 3-entry enum, and notifications are no
longer only ever automatic. Two kinds, per `WhatsAppMessageTemplate.
triggerKind`:

- **AUTOMATIC** — tied to a code hook. `lib/whatsapp-templates.ts`'s
  `AUTOMATIC_EVENTS` is the ONE place these hooks are enumerated (key,
  label, description, placeholder list, default text) — currently six:
  `RESULTS_PUBLISHED` and `LEAVE_NOTICE` (passive hooks),
  `TIMETABLE_CHANGE` (still uses the Baileys worker; sent only by the
  explicit "Send timetable notifications" button — per-batch or per-class
  — not automatically on slot edits; its placeholder set gained
  `{recipientName}` alongside the original `{studentName}` since the
  audience is now mixed student/lecturer), `TIMETABLE_READY`,
  `LECTURER_LOGIN_CREDENTIALS`, and `CLASS_TIMETABLE_GROUP_SHARE` (all
  three **delivered by a `wa.me` MANUAL SHARE LINK, NOT the worker** — the
  admin opens WhatsApp and hits Send themselves; see the three bullets
  below). `TIMETABLE_READY` placeholders: `{semesterName}`,
  `{academicYear}`, `{domainName}`, `{facultyName}`, deliberately NO
  username/password. `CLASS_TIMETABLE_GROUP_SHARE` placeholders:
  `{className}`, `{semesterName}`, `{academicYear}`, `{domainName}` — NO
  phone/username/faculty, since it's a group broadcast the admin forwards
  themselves.
  "AUTOMATIC" here means "its placeholder set and default text live in
  code" (not "sent by the worker" — three of the six now bypass it) —
  which is what lets `LECTURER_LOGIN_CREDENTIALS` carry its own
  credential-specific tokens (`{academicYear}`, `{semesterName}`,
  `{domainName}`, `{username}`, `{tempPassword}`, `{facultyName}`); a
  MANUAL row is locked to the one shared `MANUAL_TEMPLATE_PLACEHOLDERS`
  set and could not. **A new automatic type can only be
  created for a hook that ALREADY EXISTS in this registry** — creating
  one from the admin UI never makes a new automatic trigger fire on its
  own; a genuinely new automatic event always starts with a real code
  change (a new `lib/whatsapp-notify.ts` notify function + a new
  `AUTOMATIC_EVENTS` entry), and only THEN can an admin register its
  template row. The "Create new event type" dialog's AUTOMATIC picker
  only ever offers registry keys that don't already have a row (today:
  none, since all 6 are seeded) — enforced again server-side in
  `createWhatsAppTemplate`, never trusted from the client. All 6
  are `isSystem = true`: never deletable, fully editable
  (templateText, via the same `updateWhatsAppTemplate`/
  `resetWhatsAppTemplate` as before), exactly as before this feature.
- **Timetable Ready** (`TIMETABLE_READY`, AUTOMATIC, seeded `isSystem` by
  migration `20260902120000_timetable_ready` with the exact Somali text —
  byte-identical to `TIMETABLE_READY_DEFAULT` in
  `lib/whatsapp-templates.ts` so "Reset to default" agrees): a
  LECTURER-ONLY "your timetable for {semesterName} {academicYear} is
  ready, view it at {domainName}" message — carries NO login credentials.
  **Delivered by a `wa.me` MANUAL SHARE LINK, not the Baileys worker**
  (see the "wa.me manual share" change below): clicking "Share via
  WhatsApp" opens WhatsApp (app or Web) with the filled message
  pre-composed in a chat with that lecturer's number; the admin hits Send
  themselves — this app transmits nothing on its own for this message
  type, and no `WhatsAppNotificationLog` row is created. **COMPLETELY
  INDEPENDENT of `LECTURER_LOGIN_CREDENTIALS`**: different template,
  different button, a different tracking field
  (`LecturerTimetableNotification.linkOpenedAt`, a per-(lecturer,
  semester) row) that `User.credentialsLinkOpenedAt`/
  `User.pendingCredential` never touch and vice versa. **Students get
  nothing here.** Lives as a `SendTimetableReadyCard` on **Workload
  Import & Auto-Timetable** (`/admin/workload-import`,
  `/dean/workload-import`), alongside the "Send timetable notifications"
  and "Clear timetable" batch cards — the one place "a semester batch" is
  a first-class concept (`Class.currentSemesterNumber` level picker).
  Gated on `timetable.generate` (no new permission). Pick a semester
  level → `previewSendTimetableReady(level)` lists every lecturer with a
  built timetable at that level in the active semester (dean-scoped via
  `resolveAffectedBatchClasses` → `resolveAffectedBatchLecturers` in
  `admin/auto-timetable/actions.ts`; list membership IS the scope check)
  with per-lecturer status "Link opened {date}" vs "Share via WhatsApp".
  **There is NO bulk send** — the bulk case is this per-lecturer list of
  "Share via WhatsApp" buttons the admin clicks through one at a time
  (each needs its own wa.me link opened); each row marks itself "Link
  opened" and the header shows an "N of M opened" progress line.
  `shareTimetableReady(lecturerId, level, force?)` builds the wa.me URL
  via `buildTimetableReadyShareUrl`, returns it for the client to open in
  a new tab (the tab is opened synchronously on click, then redirected,
  to dodge popup blockers), upserts `LecturerTimetableNotification`
  (`linkOpenedAt`/`openedById`), and audits
  `LECTURER_TIMETABLE_READY_LINK_OPENED` per lecturer (`semesterId` +
  `reopened` flag). A repeat share is soft-blocked (`ALREADY_OPENED`)
  unless `force` (the "Share again" button) — always allowed, since it's
  admin-initiated, not automatic spam. `{facultyName}` resolves from
  `Lecturer.departmentId`, else a class they teach in the batch, else
  blank; `{domainName}` from `WhatsAppSettings.domainName` — refused
  (`DOMAIN_NOT_CONFIGURED`) until set. NOT gated by the WhatsApp on/off
  toggle (a manual link doesn't use the worker).
- **Lecturer login credentials** (`LECTURER_LOGIN_CREDENTIALS`,
  AUTOMATIC, seeded `isSystem` by migration
  `20260831120000_lecturer_credentials_send` with the exact Somali
  message text — byte-identical to `LECTURER_LOGIN_CREDENTIALS_DEFAULT`
  in `lib/whatsapp-templates.ts` so "Reset to default" agrees):
  **delivered by a `wa.me` MANUAL SHARE LINK, not the Baileys worker**
  (see the "wa.me manual share" change below) — a SEPARATE, explicit
  "Share via WhatsApp" click, never automatic on account generation.
  Reachable from the post-generation results dialog / "Reset password"
  dialog (per-lecturer buttons — this list IS the bulk case, one wa.me
  link per row, no single bulk action) AND — the persistent entry point
  — a per-row "Share via WhatsApp" action on the main Lecturer Accounts
  table itself. `shareLecturerCredentials` (`admin/lecturer-accounts/
  actions.ts`, gated on `user.manage`; there is NO `...Batch`) fills the
  template with the lecturer's real `username`, the temp password from
  EITHER the client (the still-open results dialog, in memory) OR the
  decrypted `User.pendingCredential` — the latter is what lets the table
  re-share the SAME still-valid credential anytime without a
  `resetLecturerPassword`. Plus their faculty (`Lecturer.departmentId`,
  else a class they teach, else blank), the active `AcademicYear.name` +
  `Semester.name`, and `WhatsAppSettings.domainName` — then
  `buildLecturerCredentialsShareUrl` returns the `wa.me` URL the client
  opens in a new tab (opened synchronously on click, then redirected, to
  dodge popup blockers). NO `WhatsAppNotificationLog` row is created.
  A table share with no client-supplied password AND no decryptable
  stored credential fails `NO_STORED_CREDENTIAL` / shows "Reset password
  to share".
  **Configured domain**: `WhatsAppSettings.domainName` (nullable, set on
  `/admin/whatsapp` via `setWhatsAppDomain`, `whatsapp.manage`) is the
  `{domainName}` shown to every lecturer; sharing is refused
  (`DOMAIN_NOT_CONFIGURED`) until it's set. **Link-opened tracking**:
  `User.credentialsLinkOpenedAt` (renamed from `passwordSentAt`) is
  stamped when the wa.me link is OPENED — NOT a delivery confirmation
  (the admin still hits Send inside WhatsApp themselves) — and cleared on
  every `resetLecturerPassword` (a fresh temp password is un-shared
  again). `User.pendingCredential` (the encrypted stored copy) is
  written by generate/`resetLecturerPassword` and wiped by the lecturer's
  own `changePassword` and by the Users-page `resetUserPassword`. Once
  `credentialsLinkOpenedAt` is set, "Share via WhatsApp" is soft-blocked
  (`ALREADY_OPENED`) with a "Share again" override (`force: true`, behind
  a confirm). Once the lecturer has logged in and changed the password
  (`mustChangePw === false`) it's HARD-blocked (`PASSWORD_CHANGED`) —
  `force` does NOT override that. Audited per lecturer as
  `LECTURER_CREDENTIALS_LINK_OPENED` (who, lecturer, when, `reopened`
  flag), never one batch entry. NOT gated by the WhatsApp on/off toggle
  (a manual link doesn't use the worker). Not offered on the generic
  Send Notification compose form — that path is strictly `triggerKind ===
  "MANUAL"`.
- **Class Timetable — Group Share** (`CLASS_TIMETABLE_GROUP_SHARE`,
  AUTOMATIC, seeded `isSystem` by migration
  `20260903120000_class_timetable_share` with the exact Somali text —
  byte-identical to `CLASS_TIMETABLE_GROUP_SHARE_DEFAULT` in
  `lib/whatsapp-templates.ts`): a per-class **"Share to WhatsApp Group"**
  button on the Timetable Builder (next to "Send notifications" /
  "Clear timetable", gated on `timetable.manage`, dean-scoped via
  `classDeanWhere`), for classes that already coordinate via a student
  WhatsApp group. `buildClassTimetableGroupShareUrl` fills the template
  with `formatClassLabel(class)`, the semester name + academic year, and
  `WhatsAppSettings.domainName`, then `buildWaMeShareUrl` returns a
  **PHONE-NUMBER-LESS** `https://wa.me/?text=<message>` URL — opening it
  launches WhatsApp's **own chat/GROUP picker** so the admin/dean forwards
  it to that class's group and hits Send themselves. **The app never
  learns which group, sends nothing, enqueues no `WhatsAppNotificationLog`
  row, and does NOT touch the Baileys worker.** Refused
  (`DOMAIN_NOT_CONFIGURED`) until the domain is set; NOT gated by the
  WhatsApp on/off toggle. Tracked ONLY by a `ClassTimetableShare` row per
  `(class, semester)` — `sharedAt` / `sharedById` (no FK; the audit is
  authoritative) — which drives the same "already shared … Share again"
  soft-block (`ALREADY_SHARED`, cleared by `force`, guard window
  `TIMETABLE_RESEND_GUARD_MS` = 10 min) as credentials/timetable-ready.
  Audited per share as `CLASS_TIMETABLE_GROUP_SHARED` (class, semester,
  `reshared` flag). **COMPLETELY SEPARATE** from the per-lecturer
  `TIMETABLE_READY` share (different template, different table, `{className}`
  not `{facultyName}`, no phone) AND from any student notification
  (there is no in-app bell — deferred) — an additional, optional, manual channel. **Students
  still get ZERO automated WhatsApp** — this is a link the admin forwards
  by hand.
- **MANUAL** — no code hook; created by an admin with a free-typed name
  (e.g. "University Holiday", "Assignment Reminder") — `eventKey` is
  slugified from that name (`slugifyEventKey`, e.g. "University Holiday"
  -> `UNIVERSITY_HOLIDAY`) and immutable after creation, rejected if it
  collides with an existing template's key OR a built-in AUTOMATIC key.
  Every MANUAL template shares ONE fixed placeholder set —
  `MANUAL_TEMPLATE_PLACEHOLDERS` in `lib/whatsapp-templates.ts`:
  `{recipientName}`, `{senderName}`, `{className}`, `{facultyName}`,
  `{date}`, and `{message}` — never a per-template custom list.
  `{message}` is the one placeholder the SENDER fills in at send time (a
  free-text box on the Send Notification compose form, shown only when
  the picked template actually uses `{message}`); every other one is
  auto-filled per recipient/scope, always present as `""` when not
  applicable (e.g. `{facultyName}` is blank for an individual-recipient
  send) so a sent message never shows a literal leftover `{token}`.
  MANUAL templates are `isSystem = false` and soft-deactivatable
  (`deactivateWhatsAppTemplate`/`reactivateWhatsAppTemplate`, `deletedAt`
  — same convention as Room/Campus/Shift's own deactivate/reactivate,
  never a hard delete) — a deactivated template disappears from the Send
  Notification picker and from "Create new event type"'s reuse, but its
  past deliveries stay in the delivery log untouched (no FK from
  `WhatsAppNotificationLog`, which stores its own `eventKey` string
  snapshot either way). `resetWhatsAppTemplate` refuses a MANUAL row —
  there's no coded default to restore.
- **Send Notification** (`admin/notifications/send/`, one shared panel
  rendered at THREE routes — `/admin/notifications/send`,
  `/dean/notifications/send`, `/lecturer/notifications/send` — same "one
  implementation, multiple routes" pattern as Daily Log/Timetable/
  Workload Import): pick a MANUAL template -> pick recipient(s) ->
  preview the filled-in message -> "Send Notification" -> a confirm
  dialog showing the live-resolved recipient count -> "Confirm & Send"
  enqueues via `lib/whatsapp-notify.ts`'s `sendManualNotification`
  (the same `enqueue` helper and phone-number/enabled-toggle rules every
  AUTOMATIC trigger already uses — fully respected, never bypassed).
  Gated on a new permission, `notification.send.manual` — held by ADMIN,
  DEAN, AND LECTURER by default (never STUDENT), independent of
  `notification.templates.manage` (which stays ADMIN-only: anyone with
  send access can USE a template, only ADMIN can CREATE/EDIT one).
  - **WHERE-scoping is a THIRD tier, re-derived from the caller's ROLE
    every call** (`admin/notifications/send/recipients.ts`'s
    `resolveSenderScope` — same `getUserAccess(userId).roleNames`-based
    idiom as Daily Log/Timetable, DEAN taking precedence over LECTURER
    over the ADMIN default for a multi-role user, matching
    `app-shell.tsx`'s nav-href precedence exactly): **ADMIN** —
    unrestricted, any student/lecturer/class/faculty. **DEAN** —
    faculty-scoped via `dean_departments`/`lib/dean-scope.ts`, reusing
    `classDeanWhere`/`studentDeanWhere` (individual student, whole class)
    and `lecturerDeanWhere` (individual lecturer — "currently teaching
    in-scope", same candidate pool as Ownership Transfer's picker); a
    picked faculty for the "whole faculty" scope must be one of the
    dean's own `dean_departments` entries (checked, `FORBIDDEN`
    otherwise). **LECTURER** — scoped to their OWN
    `LecturerCourseAssignment` rows only: "individual student" is scoped
    to students enrolled (ACTIVE) in any of the lecturer's own
    assignments (matched by the same courseId+classId+semesterId tuple
    `getMyTimetableForStudent`/lecturer reports already use — there's no
    direct enrollment-to-assignment relation in the schema); "class"
    scope is really "my course" — picking one of the lecturer's own
    assignments, recipients = students ACTIVE-enrolled in that exact
    course+class+semester, never the whole class's roster if the class
    has other courses too. A lecturer can NEVER pick recipientKind
    LECTURER (no lecturer-to-lecturer manual notify) and NEVER "whole
    faculty" scope — both rejected server-side (`FORBIDDEN`) even if
    somehow requested, not just hidden in the UI. Recipients are ALWAYS
    re-resolved server-side from `(recipientKind, scope, targetId)` plus
    the caller's own tier — never trusted from a client-supplied
    recipient list, same "ownership-check-IS-the-query" idiom as
    `requireAssignmentOwner`/the rest of this app's dean-scoped features.
    `resolveManualRecipients` is the ONE place this resolution happens,
    used identically by both the live preview action
    (`previewManualNotificationRecipients`) and the real send
    (`sendManualNotification`), so a sender can never see a preview the
    send itself would resolve differently. Verified directly against a
    real Prisma 6.19 query that `OR: []` (used when a lecturer has zero
    course assignments) matches zero rows, never "no filter at all" — an
    empty tuple/department list is always a safe, explicit zero-result
    guard, never a silent widen to "everyone."
  - **Faculty-wide LECTURER broadcasts use `Lecturer.departmentId`** (the
    lecturer's registered home faculty — a plain profile field, see the
    "Lecturer registration split" business rule), NOT `lecturerDeanWhere`
    — deliberately a different lookup than the individual-lecturer picker
    above: "every lecturer IN this faculty" is a distinct, equally valid
    question from "lecturers currently teaching in-scope," and
    `Lecturer.departmentId` is the exact field Lecturer Accounts' own
    "generate accounts by department" bulk action already established
    for this "by home faculty" grouping.
  - Audited as ONE `WHATSAPP_MANUAL_SENT` entry per send (template name/
    key, recipientKind, scope, recipientCount, enqueued/skipped counts) —
    matching the established one-entry-per-batch-operation convention
    (BULK_ASSIGNED, WORKLOAD_IMPORTED, …), never one row per recipient
    (the per-recipient record already lives in
    `WhatsAppNotificationLog`).

## Workload Excel import + auto-timetable generation

Two-step, entirely optional workflow that sits ON TOP OF the existing
manual tools — it never replaces or weakens the manual "Add Assignment" /
"Bulk Assign" forms or the drag-and-drop Build Timetable grid, which
remain fully functional and are the fallback path for anything this
workflow doesn't fully handle. The full setup order this workflow assumes
is: Academic Structure/Calendar → Course Plans (`ClassCoursePlan`) →
workload Excel import (creates `LecturerCourseAssignment` rows) →
optional sequential auto-timetable generation → manual drag-and-drop for
anything left unscheduled. Gated behind two independent permission keys,
`workload.import` and `timetable.generate` (seeded to ADMIN and DEAN —
same WHAT/WHERE split as `timetable.manage`: a Dean's run is scoped to
their own faculty's classes via `dean_departments`/`lib/dean-scope.ts`,
re-derived from the caller's role every call, never trusting which route
— `/admin/workload-import` or `/dean/workload-import`, same shared-panel
pattern as Daily Log/Timetable — got them there). Both keys are
independent on purpose (a caller could import workload without ever
generating, or vice versa).

- **Step 1 — Workload Excel import** (`admin/workload-import/`), THREE
  variants sharing one Tabs UI (`panel.tsx`) — **"By Semester
  (Recommended)"** is the default/primary tab, **"By Class"** a secondary
  one for a quick single-class fix, **"Bulk Import (Advanced)"** the
  original multi-class flow, kept unmodified for admins who prefer one
  free-form file across many classes at once. All three variants funnel
  into the SAME `finalizeWorkloadImport` helper (`actions.ts`) for the
  actual create/audit/summary work, so the success dialog and the
  "Continue to auto-generate timetable" handoff are byte-for-byte
  identical regardless of which one was used.
  - **By Semester (Recommended)** (`semester-actions.ts`,
    `semester-workload-import-client.tsx`): pick ONE OR MORE
    `Class.currentSemesterNumber` levels (`Checkbox` multi-select, e.g. 1
    and 3 together — options computed in `panel.tsx`'s
    `getSemesterNumberOptions`, itself just an aggregation over the SAME
    already-filtered class list `getWorkloadImportClasses` produces for
    the "By Class" tab, so the two pickers can never disagree about which
    levels are usable). `downloadSemesterWorkloadTemplate(semesterNumbers)`
    resolves EVERY class (dean-scoped) currently at one of the picked
    levels and builds ONE ROW PER (class, course) COMBINATION across all
    of them — `semester_level`/`class`/`course_code`/`course_name` all
    pre-filled straight from the DB (never freely typed); only `lecturer`
    and `credit_hours` are left blank. Course-plan rows are filtered to
    EXACTLY each class's OWN `currentSemesterNumber` (`getRelevantPlanRows`)
    — deliberately NOT just "any plan row at one of the selected levels",
    since `ClassCoursePlan` recurs per class across 1..8 and a class could
    coincidentally have a stray plan row filed under a DIFFERENT selected
    level too, which must never leak into that class's own rows.
    `previewSemesterWorkloadImport(semesterNumbers, formData)` re-validates
    anyway (defense in depth against a hand-edited file): `class` is
    matched ONLY within the resolved candidate set (dean scope + the
    picked levels — a class outside them is a real ERROR, "not among the
    selected semester levels"), `course_code` ONLY against THAT SPECIFIC
    resolved class's own plan at its own level (keyed by
    `${classId}:${courseCode}`, never a bare code lookup — a code
    belonging to a DIFFERENT selected class's plan is exactly as invalid
    as an unknown one), lecturer matched by staff number or full name,
    `credit_hours` must be a positive number, duplicate-in-file keyed by
    `(classId, courseId)`, and the same lecturer-conflict-is-an-ERROR rule
    as every other variant — same `finalizeWorkloadImport` handoff as
    Bulk Assign already uses for "one lecturer across many rows" (a
    lecturer appearing on multiple courses/classes across the selected
    levels in one file is completely normal, nothing special-cased).
    `confirmSemesterWorkloadImport(semesterNumbers, rows, fileName,
    errorsInFile)` re-resolves the candidate class set fresh — a row whose
    class fell out of scope since preview is silently dropped, not
    thrown, same "keep the rest of a large batch going" convention as the
    Bulk variant's own confirm — assembles the full `WorkloadImportRow`
    shape per row from its own resolved class's room/studyMode, and
    delegates to `finalizeWorkloadImport` in ONE transaction across every
    class/level in the file. The real academic-calendar Semester still
    defaults to whichever `Semester.isActive` is true (throws
    `NO_ACTIVE_SEMESTER` if none) — same convention as the By Class
    variant below, no separate semester picker. Selecting levels 1 and 3
    together here lines up directly with the sequential auto-timetable
    generator's own odd-level order (Step 2 below): confirm this import,
    hit Continue, generate semester 1, confirm it, generate semester 3.
    The success dialog's summary line (`ConfirmResultView`, shared by all
    three variants) now also shows "across N classes / M semester levels"
    whenever a result spans more than one class — computed from the
    created rows themselves, not a dedicated field, so the Bulk variant
    benefits too whenever it happens to span multiple classes.
  - **By Class** (`class-actions.ts`, `class-workload-import-client.tsx`,
    unchanged from when this was the primary/recommended tab — kept as
    the quick path for a one-off fix to a single class): pick ONE class
    first (`SearchableSelect`, dean-scoped, offering only classes with a
    current semester level AND at least one course actually planned at
    that level — computed in `panel.tsx`'s `getWorkloadImportClasses`, so
    the picker can never land on a class with an empty/blocked template).
    Both the real academic-calendar Semester (defaults to whichever
    `Semester` is currently `isActive` — same "defaults to the active
    semester" convention as the Assignments/Timetable/Reports pickers
    elsewhere in this app; throws `NO_ACTIVE_SEMESTER` if none) and the
    course-plan level (`Class.currentSemesterNumber`) are resolved
    automatically from the picked class — there is no semester column or
    picker at all. `downloadClassWorkloadTemplate(classId)` builds a
    template with ONE ROW PER COURSE already in that class's
    `ClassCoursePlan` at its current level (`course_code`/`course_name`
    pre-filled straight from the DB, never freely typed) — only
    `lecturer` and `credit_hours` are left blank. This is what makes "a
    course not in this class's plan can never appear as an option" hold
    structurally, not just by validation: the template is generated
    exclusively from the real plan, so there is no free-text "class"
    column through which a wrong-class/wrong-level course could ever be
    typed in the first place.
    `previewClassWorkloadImport(classId, formData)` re-validates anyway
    (defense in depth against a hand-edited file) — `course_code` is
    matched ONLY against courses in THIS class's plan at its current
    level (a code for a real course elsewhere in the system is exactly as
    invalid as an unknown one), lecturer matched by staff number or full
    name, `credit_hours` must be a positive number — same OK/
    `DUPLICATE_IN_FILE`/`ALREADY_EXISTS`/ERROR shape and same
    lecturer-conflict-is-an-ERROR rule as the other variants, just scoped
    to one class+semester instead of parsed per row.
    `confirmClassWorkloadImport(classId, rows, fileName, errorsInFile)`
    re-resolves the class (dean scope + current level) and the active
    semester fresh — never trusts anything round-tripped from the client
    — assembles the full `WorkloadImportRow` shape from that resolved
    context plus each narrow row, and delegates to
    `finalizeWorkloadImport`. To do MULTIPLE classes at once, the By
    Semester variant above is the recommended path now — this one stays
    for a single-class touch-up.
  - **Bulk Import (Advanced)** (`actions.ts`,
    `workload-import-client.tsx`, unchanged from when this was the only
    flow) — one file across many classes/courses/lecturers at once.
    Columns: `semester`, `program`, `class`, `course`, `lecturer`,
    `credit_hours`. Upload → Preview validates EVERY row server-side
    before any write (`previewWorkloadImport`), resolving each cell
    against the DB (semester by name, preferring the active one on an
    ambiguous match across academic years; program by code or name; class
    by name WITHIN that program, dean-scoped; course by code or name;
    lecturer by staff number or full name) and producing one of four
    statuses per row (same shared `ImportRowStatus` shape as every other
    bulk import in this app, no new status needed):
  - **OK** — everything resolves and there's no conflict.
  - **Error**, with the exact reason — unknown class, course not in that
    class's `ClassCoursePlan` for its CURRENT `currentSemesterNumber`
    level (never created for it), unknown lecturer, non-positive
    `credit_hours`, or a **lecturer conflict**: an assignment already
    exists for that course+class+semester with a DIFFERENT lecturer —
    this is an ERROR, not a silent overwrite, same "existing assignment
    with a different lecturer must be named and rejected" rule the
    manual Add Assignment / Bulk Assign forms already enforce.
  - **Duplicate in file** — every row sharing a (class, course, semester)
    key is flagged, not just the 2nd+ occurrence (same convention as
    every other bulk import here).
  - **Already exists** — an assignment already exists for that
    course+class+semester with the SAME lecturer: a harmless no-op, only
    ever skipped, never re-created or updated (credit hours on an
    existing assignment are never changed by re-importing).
  Confirm (`confirmWorkloadImport`) creates ONLY the OK rows, in one
  transaction (`BULK_TRANSACTION_OPTIONS`), setting the new
  `LecturerCourseAssignment.creditHours` field (nullable `Decimal(4,2)`,
  additive migration — every assignment created any other way, manual or
  bulk-assign, simply never sets it and is therefore not eligible for
  auto-generation) and auto-enrolling via the existing
  `autoEnrollClassIntoAssignment` (same as `createAssignment`/
  `bulkCreateAssignments`). Re-checks for conflicts immediately before
  writing (never inside the loop's catch, per the P2002-in-a-loop
  convention) and re-verifies every submitted class is still in the
  caller's dean scope — defense in depth, since confirm is a separate
  server call from preview and must never blindly trust round-tripped
  ids. Audited as `WORKLOAD_IMPORTED` with row counts and filename. After
  Confirm, a SUCCESS DIALOG (never silent, never auto-advancing) shows
  "Course assignments created: X new, Y skipped, Z errors," a summary
  table of the newly created assignments (lecturer, course, class,
  semester, credit hours), and two explicit buttons: **Done** (closes the
  dialog — assignments are saved, nothing else happens, schedule manually
  later via the existing tools) and **Continue to auto-generate
  timetable** (only shown when the caller also holds
  `timetable.generate` and at least one assignment was actually created)
  — proceeding to Step 2 with exactly those newly-created assignments,
  never a broader set.
- **Step 2 — sequential auto-timetable generation**
  (`admin/auto-timetable/`, entered either from Step 1's own success
  dialog — passing exactly the just-created assignments — or, for
  assignments created in an earlier session, from the persistent
  "Generate timetable" card described in the "Persistent re-entry point"
  changelog entry below, which re-queries whatever's still unscheduled).
  **Eligibility rule**: which `Class.currentSemesterNumber` LEVELS (the
  batch's cohort level, 1..8 — a completely different number from
  `Semester.semesterNumber`, see the "Add/Edit Semester" bullet above;
  never conflate them) can be generated THIS CYCLE depends on which real
  academic-calendar Semester is currently `is_active`: active Semester 1
  -> only ODD class levels (1,3,5,7) are eligible; active Semester 2 ->
  only EVEN ones (2,4,6,8) — this mirrors how the whole institution
  actually advances together (the Open Semester wizard bumps every
  advancing class's level in lockstep with opening a real Semester), so
  it is a single institution-wide fact, resolved ONCE
  (`getActiveAcademicSemesterNumber`, `admin/workload-import/
  generator-data.ts`) and applied uniformly — never hardcoded to
  "odd-only" or re-derived per assignment. Within the eligible set,
  processing is still one level at a time in ascending order (e.g. under
  an active Semester 2: 2, then 4, then 6, then 8). Assignments for a
  level of the WRONG parity are never silently dropped — both the
  generator and the pending card report them explicitly (see
  `lib/auto-timetable.ts`'s `describeIneligibleLevels`, e.g. "These
  assignments are for odd-level classes, which are scheduled during
  Semester 1 — they'll become available for generation once Semester 1
  is active again"), left for manual scheduling until their cycle comes
  around. If there's no active Semester, or its `semesterNumber` hasn't
  been set (a nullable legacy field), eligibility genuinely can't be
  determined — every level is reported ineligible with that specific
  reason instead of guessing. Flow: opening the generator lands on the
  FIRST eligible level found → the generator reads each class's room
  directly off `Class.roomId` (room is a class-registration property —
  see the "Class Timetable" business rule's "room is a class-registration
  property" bullet below — never picked here; a class with no room set is
  reported upfront with a direct link to set one and its assignments are
  excluded from this batch's scheduling, never guessed) →
  **Generate preview** (`previewAutoTimetableBatch`, a pure read, NO
  writes) → a results screen with three clearly separated sections → an
  explicit **Confirm this semester** button → ONLY on that click does
  `confirmAutoTimetableBatch` write `TimetableSlot` rows for that level's
  classes, in one transaction → the UI then offers "Generate semester
  [next eligible level]" as a separate explicit action — it never
  auto-advances. The preview is fully re-runnable and discardable per
  level (tweak shift-override choices and regenerate as many times as
  wanted — room is fixed per class, not a per-run choice) — nothing is
  written until that level's own Confirm click,
  and a later level is never offered before the current one has been
  confirmed (enforced by the generator's own client-side state machine).
  - **Session length is derived ONLY from Shift templates that already
    exist** — `lib/auto-timetable.ts`'s `findClosestShiftCombo` NEVER
    invents a new time range. For each assignment,
    `creditHours ÷ existing shift lengths` picks the multiset of real
    Shift records (for the class's studyMode) whose combined duration
    comes closest to `creditHours` (e.g. 3 → two 1.5h shift-sessions;
    2.5 → one 2.5h shift-session), preferring an exact match and, among
    exact matches, the fewest sessions. When no combination sums exactly,
    the CLOSEST achievable total is used and the assignment is flagged
    with the precise shortfall/excess (e.g. "2.5 credit hours requested,
    3.0 scheduled using two 1.5h shifts — 0.5h over, review
    recommended") rather than silently accepted. An optional
    per-assignment shift-combination OVERRIDE lets the admin/dean pick a
    specific set of shifts instead of the auto-picked combo, for genuine
    edge cases — day placement below still runs identically either way.
  - **Spacing rule (default, strict) + fallback (last resort, always
    flagged)**: the same course+lecturer combination gets AT MOST ONE
    session per day — `generateTimetableForBatch` tries every OTHER
    valid day for that class (per its FT/PT `studyMode`) BEFORE ever
    reusing a day already used by that same assignment (pass 1: unused
    days only). Only when pass 1 places nothing (every unused valid day
    conflicts) does pass 2 allow a second session on an already-used day,
    provided a DIFFERENT time there is genuinely conflict-free — the
    exact same time on that day is impossible by construction, since it
    would self-conflict as a CLASS/LECTURER hit against the session
    already placed there. Every time the fallback fires, it's added to
    the results screen's own "Scheduled with spacing fallback — review
    recommended" section with a specific flag message (e.g. "Arabic
    Language double-booked on Saturday because no other valid day had
    room — review recommended") — this must never happen silently, and
    never happens at all unless every other valid day for that class was
    genuinely unusable.
  - **Hard conflict rules — NEVER violated, no fallback overrides these**:
    reuses the EXACT SAME pure `findTimetableConflicts` function the
    manual single-slot Add/Edit dialog and the drag-and-drop Build
    Timetable already use — no new conflict algorithm, just a new caller.
    No lecturer double-booked at the same day+time across ANY class or
    faculty (candidates are fetched via the existing
    `getConflictCandidates(semesterId)`, which — because all levels
    processed in one generation run share the SAME real `Semester` row —
    already includes every TimetableSlot from an earlier, already-
    confirmed level in this same run, with zero special-casing needed).
    No room double-booked by a different class. No class double-booked
    with itself. Only the days valid for the class's studyMode are ever
    used (`lib/timetable-days.ts`, unchanged). Anything that can't be
    placed even via the fallback, without breaking a hard rule, lands in
    the results screen's third section, "Unscheduled — needs manual
    placement," with a specific reason (e.g. "No valid day/shift remains
    without conflicting with an existing booking") — NEVER force-placed,
    NEVER silently dropped.
  - **Pre-generation feasibility validation** — BEFORE the algorithm ever
    runs for a level, `checkBatchFeasibility` (`lib/auto-timetable.ts`,
    pure/DB-free, run entirely client-side against data already loaded —
    no extra round trip) compares, per lecturer, their TOTAL available
    teaching time (the union of every distinct (day, shift) slot usable
    by at least one of their own assignments in this batch — every valid
    class day × shift if unrestricted, narrowed by their own
    LecturerAvailability rules otherwise) against their TOTAL required
    session time (the REAL scheduled duration per assignment — an
    explicit shift override's own total, or `findClosestShiftCombo`'s
    `totalHours`, never the raw requested `creditHours` figure, which can
    legitimately differ once rounded to whole shifts). A lecturer whose
    required hours exceed their available hours is infeasible by
    construction — no rearrangement of days/shifts could ever fit it,
    with or without backtracking. Surfaced as a new wizard step,
    **Feasibility check** (`feasibility-warning-step.tsx`), shown after
    "Lecturer availability" (if that ran) but before the preview: lists
    every infeasible lecturer with the exact math
    (`formatFeasibilityMessage`, e.g. "Lecturer X needs 15h of sessions
    but their availability only allows 9h (Sat: 3 shifts = 4.5h, Tue: 3
    shifts = 4.5h). Reduce their workload, add more available days/
    shifts, or reassign some courses to another lecturer before
    generating."). Advisory, not a hard block — "Continue anyway" proceeds
    to the preview regardless (generation will simply leave some of that
    lecturer's sessions Unscheduled, which is still fine); "Edit lecturer
    availability" jumps straight back to that step. Skipped entirely (falls
    straight through to Generate preview) when every lecturer in the batch
    is feasible. Per-level bypass state (`feasibilityBypassedKeys`, mirrors
    `availabilityConfirmedKeys`) is cleared automatically whenever
    availability is edited for that level again, so a just-changed number
    always gets a fresh check rather than trusting a stale "continue
    anyway."
  - **Backtracking search (Phase 2 of `generateTimetableForBatch`)** — the
    two-pass greedy placement described above (Pass 1/Pass 2) is Phase 1;
    anything it still can't place is retried in a bounded backtracking
    repair before landing in Unscheduled. For each unresolved session,
    `tryResolve` (`lib/auto-timetable.ts`) first searches for a genuinely
    free slot again (something else placed earlier in this same repair
    pass may have freed one up), then — up to `maxDisplacementDepth`
    (default 2) — tries DISPLACING exactly one already-placed session that
    is the SOLE blocker of a candidate slot, recursively finding that
    displaced session its own new home via the identical search, chaining
    up to the depth limit. Every attempted placement, original or
    displaced, still goes through the exact same
    `findTimetableConflicts`/`isShiftAllowedForLecturerOnDay`/period/day
    checks as Phase 1 — backtracking only searches harder for a VALID
    placement, it never relaxes a hard rule. Only sessions placed earlier
    in THIS batch are eligible to be displaced (`ConflictCandidateSlot.id`
    starting with `"batch:"`) — a pre-existing DB row
    (`existingCandidates`) is never moved. A displaced session can never be
    "relocated" right back into the exact slot being freed for the session
    that bumped it — every recursive call carries the growing set of
    slots already claimed by an ancestor in its chain (`reservedSlots`)
    and skips them, which is what stops a degenerate chain from silently
    double-booking a room (a real bug caught and fixed during this
    feature's own review, before it ever shipped — see
    `lib/auto-timetable.test.ts`'s dedicated regression test). Bounded by
    a wall-clock time budget (`timeBudgetMs`, default 8000ms) checked
    throughout the search — once exceeded, whatever's left simply stays
    Unscheduled with its usual specific reason, exactly as if backtracking
    had never run; a secondary, timing-independent attempt ceiling
    (`DEFAULT_MAX_ATTEMPTS = 5000`) bounds worst-case cost regardless of
    how generous the time budget is. A session actually rescued by
    backtracking (or displaced to make room for one) is always reported in
    `scheduledWithFallback` with its own `fallbackNotes` entry — never
    silently folded into `scheduledNormally` — so it stays visible for
    review the same way the Pass-2 spacing fallback already was.
    `GenerationResult` gained `backtrackingStats`
    (`attempted`/`resolved`/`timedOut`/`elapsedMs`), surfaced in the
    generator UI as a small "Backtracking search placed N of M session(s)
    that a simple pass would have left Unscheduled…" note whenever it ran.
    The preview-loading spinner's copy was updated to "Searching for the
    best schedule… this may take a few seconds" to set expectations
    (`previewAutoTimetableBatch` is one synchronous server round trip —
    there is no incremental/streaming progress to show mid-search).
  - `confirmAutoTimetableBatch` re-validates every session against FRESH
    conflict candidates immediately before writing (time may have passed
    since the preview) and writes via one `timetableSlot.createMany`
    inside a transaction — any session that raced into a genuine conflict
    since the preview is skipped (reported as
    `skippedDueToRaceConflict`) rather than force-written. Audited as one
    `AUTO_TIMETABLE_GENERATED` entry per confirmed level (semester,
    level, created/skipped counts) — matching the existing
    one-summary-entry-per-batch-operation convention (BULK_ASSIGNED,
    TIMETABLE_WEEK_BUILT). Triggers the SAME `notifyTimetableChange`
    WhatsApp hook as every other timetable mutation, once per affected
    class (never per session) — generated sessions are indistinguishable
    from manually created ones to students/lecturers.
  - The results screen also links directly into the existing Timetable
    page (filtered to the affected class/semester) so anything flagged
    can be reviewed or adjusted by hand before or after confirming — the
    drag-and-drop Build Timetable grid, the single-slot Add/Edit dialog,
    and Bulk Assign are completely unmodified by this feature.
  - **PDF/Excel export of the multi-class preview — color-coded by
    course, before Build**: "Export Excel" and "Export PDF" buttons on
    the multi-class overview (`admin/auto-timetable/multi-class-
    overview.tsx`, next to "Build all") export the CURRENT preview
    state — every class in this semesterNumber batch, including any
    manual drag/edit adjustments already made in the overview or a
    class's fullscreen review, never the raw un-edited algorithm output
    once something's been changed. Built via
    `admin/auto-timetable/preview-export.ts`, whose own doc comment is
    the authoritative "why" — the short version: this data is the
    admin/dean's in-memory preview state, which doesn't exist server-side
    at all until "Build all," so both exports run ENTIRELY client-side
    (no Server Action, no base64 round trip through `lib/download.ts`'s
    `downloadBase64` the way every other export in this app works) —
    `ExcelJS`/`jsPDF`/`jspdf-autotable` are dynamically `import()`ed only
    when a button is actually clicked, so neither library bloats the
    page's initial client bundle.
    - **Color-by-course** (`lib/course-colors.ts`, pure/DB-free,
      independently unit-tested): every SESSION of a given COURSE —
      never lecturer, never class — gets the identical color, everywhere
      that course appears across every class in the export. Colors are
      assigned once per export, from the full set of course NAMES
      present (not courseId — see the module's own doc comment for why:
      every layer of this client-side preview pipeline, from
      `ScheduledSession` on down, already only ever carries a course's
      name, never its id, so name is the only identity available without
      a much larger, purely-cosmetic pipeline change; the one known
      consequence is this app's pre-existing genuine duplicate `Course`
      rows sharing a name would also share a color here, a cosmetic
      coincidence since nothing here writes data), in a stable
      alphabetical order so the same course set always reproduces the
      same colors. The base 8 hues are the `dataviz` skill's validated
      reference categorical palette (`references/palette.md`'s
      CVD-safe, fixed-order light-surface hexes). Beyond 8 courses —
      routine for a real semester, where a course can't be generically
      folded into "Other" the way a chart's 9th legend series can — this
      is a disclosed, deliberate departure from that skill's "never
      cycle past 8" rule: colors cycle back through the SAME 8 hue
      families at a lightened, then a darkened, tint (8 × 3 = 24 distinct
      colors) rather than inventing new, unvalidated hues, and every
      colored cell ALSO carries the course name as a visible text label
      — exactly the "secondary encoding" that same rule already treats
      as the legal mitigation for going beyond a color-alone identity
      channel. `pickTextColor` (WCAG relative-luminance contrast, same
      module) chooses black or white text per generated fill so every
      cell stays readable regardless of how light or dark its color is.
    - **Excel** (`buildPreviewWorkbook`/`downloadPreviewExcel`, via
      `exceljs` — NOT the `xlsx` package every other export in this app
      already uses, whose free/community build has no cell-fill-color
      write support at all; every existing `xlsx` export is untouched,
      since none of them color cells): a "Legend" sheet first (course
      name -> color swatch, alphabetical), then one sheet per class —
      sheet names sanitized/truncated to Excel's 31-char, no-`\/?*[]:`,
      no-duplicate rules with a numbered-suffix dedupe. Each class sheet
      is laid out exactly like its on-screen mini-card/fullscreen grid:
      row 1 = day headers, one row per Shift, each session cell filled
      with its course's color and showing course name + lecturer
      (multiple sessions in one cell join on separate lines; an open
      cell gets no fill). A flagged (spacing-fallback) or
      crossPeriodOverride session gets a plain-text marker appended in
      the cell (a static document can't show the on-screen hover/badge
      treatment).
    - **PDF** (`buildPreviewPdf`/`downloadPreviewPdf`, via `jsPDF` +
      `jspdf-autotable`, landscape A4): the document's own first page is
      the color legend (swatch + course name, wrapped into columns), then
      one page per class via `autoTable` — same Shift-rows x Day-columns
      layout and same per-cell fill/text-marker rules as the Excel sheet,
      built from the identical `PreviewExportData` shape so the two
      exports can never disagree with each other or with the on-screen
      preview.
    - Both builders share the exact same `sessionsForCell` (which row a
      session's time falls into — the same heuristic
      `components/timetable/schedule-grid.tsx`'s `ScheduleGrid` already
      uses for on-screen rendering, duplicated here as a small standalone
      pure function rather than importing from that "use client"
      component file) and `cellText`/`rowLabel`/`dayHeaders` helpers, so
      the grid layout an admin sees in either export always matches what
      the other one — and the live overview — shows.
    - Not wired into the already-built/confirmed Timetable views (the
      manual drag-and-drop Builder, the "Now" view's own Excel export,
      Dean/Lecturer reports) — `assignCourseColors` is a generic, pure
      function of a course-name list with no dependency on the preview
      pipeline, so any of those COULD reuse it for the same course-color
      consistency, but doing so was explicitly scoped out as a
      nice-to-have, not required, for this feature; see the "PDF/Excel
      preview export" changelog entry below.

## Conventions

- Server Actions live in `app/**/actions.ts`, always "use server", always
  validate input with Zod, always auth-check first.
- Auth helpers in `lib/auth.ts`: getCurrentUser(), requirePermission(key),
  getUserAccess(userId), getSessionContext() (user + permissions +
  roleNames in one call, for layouts), requireAssessmentOwner(assessmentId),
  requireAssignmentOwner(assignmentId). requireRole no longer exists —
  see the Authorization model section.
- Audit logging via a single helper `lib/audit.ts` — never inline raw
  prisma.auditLog.create calls in feature code.
- Prisma client singleton in `lib/db.ts`. Never import Prisma in client
  components.
- Money/marks math: never use JS floats for mark totals — use Prisma Decimal.
- All dates stored UTC.
- Never skip an expected duplicate inside a `$transaction` with try/catch
  around a unique-constraint violation (P2002) and `continue`. Postgres
  aborts the WHOLE transaction on the first failed statement — every
  statement after it fails too ("current transaction is aborted"), even
  though the JS catch swallows the error and the loop looks like it's
  continuing normally. Instead, query for what already exists and filter
  it out BEFORE issuing any create — see `lib/enrollment.ts`'s
  auto-enroll helpers, `copyPlanFromClass`, and `openSemester` for the
  pattern. A single create/update outside a loop (nothing else follows it
  in that transaction) is fine to catch normally.
- Never call `argon2.hash` (or any other deliberately slow/CPU-bound work)
  inside a `prisma.$transaction(...)` callback, especially in a loop over
  multiple rows. argon2id is intentionally slow — hashing N rows'
  passwords one-by-one inside the transaction can push the elapsed time
  past Prisma's interactive-transaction timeout (default 5s), which
  aborts the whole batch with "Transaction already closed: A query cannot
  be executed on an expired transaction" once a handful of rows are being
  created at once. Hash every row's password BEFORE opening the
  transaction (in parallel via `Promise.all` — argon2's native binding
  runs on libuv's threadpool, so this is a genuine concurrency win, not
  just cosmetic), then have the transaction do only the fast DB writes.
  See `admin/student-accounts/actions.ts`'s `generateAccountsForClass`
  and `admin/users/bulk-import-actions.ts`'s `confirmLecturerImport` for
  the pattern — both were fixed from the original hash-inside-transaction
  bug. When doing this, keep each row's generated temp password and its
  hash as one paired value carried into the transaction — regenerating a
  second random password to hash separately from the one shown to the
  admin silently breaks that account's login (a bug caught during this
  exact fix's own review, never shipped).
  Moving hashing out is necessary but not sufficient on its own — ANY
  interactive `prisma.$transaction(async (tx) => ...)` that loops over a
  variable-sized batch (not just ones with hashing in them) risks the
  same class of failure purely from accumulated round-trip time once the
  batch is large enough, especially over Neon's pooled `DATABASE_URL`
  connection (pgbouncer-style transaction pooling is known to be less
  forgiving of long-running interactive transactions than a direct
  connection). Every such call passes an explicit second argument,
  `BULK_TRANSACTION_OPTIONS` (`lib/db.ts`: `{ timeout: 30000, maxWait:
  10000 }`), as a safety margin above Prisma's defaults (5s timeout, 2s
  maxWait) — sized for the largest realistic batch, not tuned per
  call site. Audited and applied to every batch-looping interactive
  transaction in the codebase: `admin/users/bulk-import-actions.ts`
  (`confirmLecturerImport`), `admin/student-accounts/actions.ts`
  (`generateAccountsForClass`), `admin/students/bulk-import-actions.ts`
  (`confirmStudentImport`), `admin/semesters/actions.ts`
  (`openSemester`), `admin/assignments/actions.ts`
  (`bulkCreateAssignments`). Single-row/bounded transactions (one user,
  one student, one assignment, role/permission CRUD, enrollment
  transfer) were deliberately left alone — they're already fast and
  don't need the margin. If this explicit timeout alone doesn't resolve
  a transaction failure on a real batch, the next escalation is routing
  that specific `$transaction` through a `DIRECT_URL`-backed client (or
  restructuring away from an interactive transaction toward a single
  batched `createMany`/`updateMany` plus app-level pre-checks, the same
  pattern the P2002-in-a-loop rule above already establishes) — not a
  blanket switch of `DATABASE_URL` itself.
- Growable-list pickers (anything backed by a table row that isn't a tiny
  fixed list — classes, courses, lecturers, students) use
  `components/ui/searchable-select.tsx`, not the plain shadcn `Select`.
  Same props shape everywhere (`value`, `onValueChange(value: string)`,
  `items: {value, label, keywords?}[]`, `placeholder`, `disabled`): a
  Popover + Command combobox with substring search, keyboard nav, a
  checkmark on the selected item, and an empty-state message built in.
  Student pickers show `"{studentNo} — {fullName}"` so search matches
  either. Keep truly small fixed lists (gender, semester, status filters)
  as plain `Select` — search would just add noise there. It isn't
  RHF-`FormControl`-wrapped like `SelectTrigger` is (it's a single
  self-contained component, not a composable trigger/content pair), so
  drop it straight into `FormItem` next to `FormLabel`/`FormMessage`
  without a `FormControl` wrapper.
- Admin nav is 6 grouped hub pages (each a tabbed route, tab state in the
  `tab` query param) instead of one link per sub-resource:
  `/admin/structure` (Departments | Programs | Classes),
  `/admin/calendar` (Academic Years | Semesters),
  `/admin/curriculum` (Courses | Course Plans | Assignments),
  `/admin/students` (Students | Student Accounts | Enrollments |
  Transfer Students — this hub reuses the `/admin/students` path itself,
  since "Students" is both the hub and one of its own tabs),
  `/admin/lecturers` (Lecturers | Lecturer Accounts — same
  self-referencing-tab pattern, mirroring `/admin/students`; see the
  "Lecturer registration split" roadmap entry), and `/admin/campuses`
  (Campuses | Rooms — same pattern again; see the "Campus & Room
  management moved to its own section" roadmap entry). `/admin/users`,
  `/admin/timetable`, and `/admin/daily-log` stay standalone
  single-purpose pages (the latter two
  have their OWN internal `Tabs`, e.g. Timetable's Timetable/Build/Shifts, but
  that state is local component state, not a `HubTabs`-driven URL param —
  don't confuse the two patterns). Each sub-resource
  keeps its own `page.tsx` route too, but only as a thin redirect to its
  new tab URL (preserving any of its own query params, e.g.
  `classId`/`sourceClassId`) — the real fetch-and-render logic lives in a
  sibling `panel.tsx` (a named-export async Server Component) that the hub
  page imports directly. Never delete a sub-resource's `actions.ts`,
  `schema.ts`, or `*-client.tsx` — hubs only ever change WHICH route
  renders that existing logic, never the logic itself. When adding a new
  sub-resource to an existing hub, remember to point its `revalidatePath`
  calls and any internal `router.push` navigation at the hub path (with
  `tab=`), not its own old standalone path.
- The sidebar itself is one config, not per-role hardcoded lists:
  `components/layout/nav-items.ts` exports a single `NAV_ITEMS: NavItem[]`
  (label, href, icon, optional `permissions: PermissionKey[]` — visible
  if the user holds ANY of them; omitted = every authenticated user), and
  `AppShell` filters it against the session's effective permission set
  (passed down from `getSessionContext()` in `app/(app)/layout.tsx`).
  Adding/removing a link is a one-line change there — never hardcode a
  link list in a component, and never key visibility on a role name.
  There is ONE generic "Dashboard" entry (href `/`) for everyone — `/`
  itself redirects DEAN to `/dean` and STUDENT to `/student`, so no
  per-role dashboard rows are needed. Dean is the one section that does
  NOT use the admin hub/tab
  pattern — Ownership Transfer and Reports are separate top-level
  links/routes rather than tabs inside one page, because they're peer
  administrative tools a Dean jumps between directly, not sub-views of one
  resource the way e.g. Academic Years/Semesters are both "the calendar."
  (Close Semester used to be a third such link; it's now a global Admin
  calendar action instead — see the "Close semester moves from Dean to
  Admin" roadmap entry.) The underlying `panel.tsx`/`actions.ts`/
  `*-client.tsx` per feature are unchanged from when it was a hub — only
  routing changed (each panel now renders under its own standalone
  `page.tsx` with its own `PageHeader`, and each feature's `revalidatePath`
  points at its own route instead of the old shared `/dean`).
- Every role's `/`-or-equivalent landing page is a real, read-only,
  data-backed dashboard, never a placeholder — ADMIN and LECTURER share
  the generic `app/(app)/page.tsx` (branches on role NAMES with priority
  ADMIN > DEAN > LECTURER > STUDENT — presentation only — since they
  don't redirect away from `/`); STUDENT (`/student/page.tsx`) and DEAN
  (`/dean/page.tsx`) already redirect there from `/`, so their dashboards
  live at their own root page. ADMIN: student/lecturer/active-class counts
  + active semester name, a recent-audit-log table (last 8 `AuditLog`
  rows), quick links (Add user, Register student, Open semester,
  Assignments). LECTURER: assigned-course count, a table of DRAFT
  assessments still needing to be published (title, course/class, a
  direct "Enter results" link per row) — scoped through
  `assignment: { lecturer: { userId } }`, the same ownership pattern used
  everywhere else in the lecturer module — plus, if they hold
  `dailylog.view.own`, a "My Leave Notices" read-only widget (see the
  Faculty Daily Log bullet). STUDENT: added a "Latest
  published mark" card next to the existing class/active-semester/
  courses-with-progress content — the single most recent PUBLISHED
  `AssessmentResult` across ANY semester, scoped through
  `enrollment: { studentId }` (`getStudentDashboardData` in
  `student/queries.ts`). DEAN: active semester name + Open/Closed status
  badge, open-assessment count and unpublished-draft count for the active
  semester, quick links to the three tool pages. All four are pure reads —
  no Server Actions, no mutations — matching every other "dashboard" in
  this app.
- Table conventions: any table that can grow large uses a shared toolkit
  instead of a bespoke filter bar — `lib/pagination.ts`
  (`resolvePageParams(searchParams, defaultPageSize?)` turns raw
  `page`/`pageSize` search params into `{page, pageSize, skip, take}` for
  Prisma, `buildPageMeta` computes `from`/`to`/`totalPages`), the client
  hook `lib/use-url-table-state.ts` (`useUrlTableState(defaultPageSize?)`
  reads `page`/`pageSize`/`q`/arbitrary filter keys from the URL and
  exposes `setPage`/`setPageSize`/`setSearch`/`setFilter`, all pushing to
  the URL via `router.push` so refresh/back/shareable links work), plus
  two presentational components: `components/ui/table-pagination.tsx`
  (page-size Select, "Showing X-Y of Z", prev/next) and
  `components/ui/table-search-input.tsx` (debounced 350ms search box).
  `TablePagination`/`TableSearchInput` are fully controlled (`page`,
  `pageSize`, `total`, `value`, `onChange`/`onPageChange` props) so they
  work both URL-driven (server-paginated: panel.tsx does
  `resolvePageParams` + `findMany`/`count` with `skip`/`take`, page
  fetched fresh from the DB) and locally-controlled (client-side
  pagination of an in-memory array with plain `useState`, used for
  report tables whose data arrives via an on-demand Server Action call
  rather than a page-load fetch — e.g. lecturer/dean Reports). Server-
  paginated so far: Assignments, Courses, Students, Enrollments, Users,
  Audit Logs (new `/admin/audit-logs` page, nav-scoped to ADMIN), Classes (Academic Structure > Classes tab —
  filters: free-text search on name/batchCode/section, Program
  (`SearchableSelect`), Mode (FT/PT), Period (Morning/Afternoon),
  Semester (1..8 = `currentSemesterNumber`), Status (active/inactive =
  `deletedAt`); the panel additionally fetches the FULL unfiltered class
  list as `allClasses` for the "Bulk update period" dialog's own
  client-side filtering, and resolves the `editClassId` deep-link target
  via a direct `findUnique` since it may be filtered out / off-page). `useUrlTableState.setFilter(key, "")` DELETES that
  URL param (empty string means "no filter"); base-ui's `Select`/
  `SelectItem` throws on an empty-string item `value`, so `Select`-based
  filters (Courses status, Users role/status, Audit Logs entity) use a
  non-empty `"all"` sentinel item and translate `value === "all" ? "" :
  value` at the `onValueChange` call site, while `SearchableSelect`-based
  filters (Assignments' Class/Course/Lecturer, Students'/Enrollments'
  Class/Course/Status) pass `""` straight through since that component's
  underlying `CommandItem` search-match value is built from
  `label`+`keywords`, not `item.value`. Assignments' Semester filter is
  the one 3-state exception: URL param absent -> defaults to the active
  semester; explicit `"all"` -> no semester filter; any other value ->
  filters to exactly that semester (see `ALL_SEMESTERS_VALUE` in
  `admin/assignments/panel.tsx`). Small fixed-size lists (Departments,
  Programs, Semesters, Academic Years, Course Plans, Transfer
  Students, Student Accounts, Groups) intentionally were NOT converted —
  their row counts don't warrant it.

## Testing

- Every authorization rule above gets a test (Vitest). Priority order:
  student-cannot-see-drafts, admin-cannot-touch-results,
  non-owner-cannot-edit, published-requires-correction-flow.

## Workflow for Claude Code

- Read this file and docs/spec.md before large tasks.
- Work in small phases; do not scaffold unrequested modules.
- After schema changes: prisma migrate dev, then update seed script.
- Commit and push to GitHub after every completed feature or bug fix —
  do this automatically, without waiting to be asked. "Completed" means
  it typechecks, lints, and passes the test suite. Branch off `main`
  first (never commit new work directly on `main`), write a normal
  commit message describing the change, and push that branch to its
  remote (`origin`) right after committing. **Then merge it straight
  into `main` and push `main` too — automatically, in the same turn,
  without waiting for a separate "merge and push to main" request.**
  Use a fast-forward merge (`git merge --ff-only`) when `main` hasn't
  moved since the branch was cut, which is the common case here; if
  `main` has diverged, merge normally instead of forcing a fast-forward.
  This still only applies to work that's actually done (typechecks,
  lints, passes tests) — an incomplete/WIP change stays on its branch
  until it clears that bar.

## UI & Design

- Use shadcn/ui components for ALL UI — never raw HTML buttons/inputs
- Layout: sidebar navigation (collapsible on mobile) + top bar with 
  user name, role badge, and logout
- Look: clean academic dashboard — white cards on gray-50 background, 
  rounded-lg, subtle borders, no heavy shadows
- Accent color: indigo-600 for primary actions; red only for 
  destructive actions; green for Published, amber for Draft status badges
- Typography: text-sm default, font-semibold page titles, 
  muted-foreground for secondary text
- Tables: shadcn Table with sticky header, zebra rows, right-aligned 
  numeric columns (marks)
- Forms: shadcn Form + Zod, inline validation errors, toast on success
- Every page: consistent page header (title + description + 
  primary action button on the right)
- All pages must be responsive (usable on a phone)

## Roadmap & Progress

Phase 1: Foundation (schema, migration, seed) — DONE
Phase 2: Auth (login, sessions, rate limiting, forced pw change) — DONE
Phase 3: Admin module (users, departments, programs, years, semesters, 
  courses, classes, assignments, enrollments) — DONE
Phase 4: Lecturer module (assessments CRUD, result entry grid, group 
  grading, draft/publish, corrections) — DONE
Phase 4.1: Groups redesigned as course-level/reusable across assessments 
  (standalone Groups page, migration of existing groups, deletion guard 
  for published results) — DONE
Phase 4.2: Fixed the Results tab for GROUP-mode assessments — it was
  showing the flat individual grid regardless of mode. Now branches on
  assessment.mode: GROUP renders per-group cards (same-mark/different-marks
  toggle, confirm before overwriting existing varying marks, attendance
  still per-member under "same mark") plus a flagged "ungrouped" section
  for students in no group, replacing the old separate same-mark-only
  "Groups" tab entirely — DONE
Phase 3.1: Student registration split from account creation (nullable 
  Student.user_id + full_name + gender, User.username, login by 
  username-or-email, standalone Student Registration + Student Accounts 
  pages with bulk/per-student generation and password reset) — DONE
Phase 3.2: Enrollment changed from manual to automatic (auto-enroll on 
  student registration/class transfer and on new course assignment, 
  Enrollments page redesigned as a filtered management/exceptions view) 
  — DONE
Phase 3.3: Semester Course Plan (curriculum template) + semester lifecycle 
  (ClassCoursePlan model, standalone Course Plans page with copy-from-class, 
  Semesters "Open semester" wizard that bulk-creates assignments + 
  auto-enrolls from the plan, global single-active-semester rule) — DONE
Phase 3.4: Class Promotion (move students from e.g. CMS 1 FT to CMS 2 FT 
  at semester end — checklist-based, target class same program, 
  Student.class_id only, enrollments/marks untouched) — DONE
  (superseded by Phase 3.7's batch/semester-number model; renamed to
  Transfer Students and repositioned as exceptions-only)
Phase 3.5: Admin nav reorganization — consolidated ~15 sidebar links into 
  4 tabbed hub pages (Academic Structure, Academic Calendar, Curriculum, 
  Students) plus standalone Users; tab state in the URL; old sub-resource 
  URLs redirect to their new tab (query params preserved); no logic/schema 
  changes, existing page components reused as-is inside panel.tsx files 
  — DONE
Phase 3.6: Bulk import (Excel/CSV) for Students, Courses, and Lecturers — 
  one reusable Upload -> Preview -> Confirm dialog (lib/import/ helpers + 
  bulk-import-actions.ts per entity), template download, per-row 
  validation with exact error reasons, duplicate-in-file and 
  already-exists-in-DB detection (skip, never silently update), 
  auto-enrollment on student import, temp-password list for lecturer 
  import, BULK_IMPORT audit logging — DONE
Phase 3.7: Batch/cohort class model + semester advancement — Class gains
  batchCode/section/studyMode/currentSemesterNumber (nullable, name
  auto-composed as "{batchCode}-{section}-{studyMode}" when all three are
  set); ClassCoursePlan gains semesterNumber (plan row is now class +
  level + course); Open Semester wizard rewritten as a 3-step
  Advance -> Assign -> Confirm flow that bumps currentSemesterNumber
  instead of moving students; Class Promotion renamed to Transfer
  Students and repositioned as an exceptions-only tool (repeaters,
  section changes) — DONE
Phase 3.8: One lecturer per course+class+semester — LecturerCourseAssignment
  uniqueness moved from (lecturer, course, class, semester) to just
  (course, class, semester); migration guards against pre-existing
  conflicting rows instead of silently dropping data; manual "Add
  Assignment" and the Open Semester wizard both pre-check and reject a
  second lecturer with a message naming the existing one — DONE
Phase 3.9: Bulk assign — Assignments page gains a "Bulk assign" dialog
  (lecturer-first or class-first entry, both flattening to the same row
  shape) for mid-semester/ad-hoc assignments, alongside the existing
  single Add Assignment form; the Open Semester wizard remains the main
  tool for opening a semester. One transaction per submit; rows that
  already exist, conflict with a different lecturer, or repeat within the
  batch are skipped with a per-row reason instead of failing the batch;
  auto-enrollment fires per created assignment; BULK_ASSIGNED audit log;
  result summary shown as "X created, Y skipped" with reasons — DONE
Phase 5: Student module — `/student` (own layout.tsx guard, redirect if not
  STUDENT; `/` also redirects a STUDENT session straight there). Dashboard
  (`page.tsx`): current class, active semester, and one row per active
  enrollment in that semester with a published-marks progress bar. Course
  page (`courses/[enrollmentId]/page.tsx`): every assessment for that
  course+class+semester (title/type/max marks always visible), MY mark
  shown only when published, with the Corrected badge + feedback text, plus
  the same semester-progress total. Fully read-only — no Server Actions,
  no schema changes; own-password-change was already covered by the
  existing `/change-password` route. All data access lives in
  `app/(app)/student/queries.ts`: every query is scoped through
  `student: { userId }` (or built from a `Student` row already looked up
  that way) — an enrollment id that doesn't belong to the session's own
  student simply returns null/not-found, which is what stops URL-guessing
  from reaching another student's data. Draft-invisibility is enforced by
  construction, not by hiding things in the UI: the assessments query's
  `results` relation is always filtered to `status: "PUBLISHED"`, so a
  draft mark is never fetched in the first place — a missing result and a
  still-draft result render identically ("—" / "Not published yet"),
  making drafts uninferable. `queries.test.ts` covers both the ownership
  scoping and the published-only filtering directly against the Prisma
  call shape — DONE
Phase 6: Dean module — `/dean` hub (own layout.tsx guard, redirect if not
  DEAN; `/` also redirects a DEAN session straight there), tabs Ownership
  Transfer | Close Semester | Reports. Ownership transfer reassigns an
  assignment's lecturer and creates one ownership_transfers row per
  existing assessment so the new lecturer can immediately keep
  editing/publishing/correcting (requireAssessmentOwner now resolves
  effective ownership through the latest transfer, created_by kept as
  history); blocked for closed semesters. Close semester locks the
  current active semester's assessments to CLOSED in one transaction,
  with a confirmation dialog warning about still-draft assessments losing
  the ability to ever publish; fixed a real gap where createAssessment
  had no closed-semester check at all. Reports (read-only, Excel export
  via `xlsx`) cover per-course (class performance + per-assessment
  breakdown), per-class (all-courses summary), and per-student (full
  cross-semester history) — published-results-only, matching the student
  portal's rule. New tests: `lib/auth.test.ts` (effective-owner
  resolution before/after transfer), `dean/transfers/actions.test.ts`,
  `dean/close-semester/actions.test.ts`, `dean/reports/queries.test.ts`
  — DONE

ALL PHASES DONE.

Post-completion additions:
- Staff password management on Admin -> Users: per-row Reset password
  (temp password shown once, same pattern as Student Accounts) and a
  UI-level self-action guard (can't reset/deactivate your own row) on top
  of the existing server-side CANNOT_DEACTIVATE_SELF/CANNOT_RESET_SELF
  checks. `users/actions.test.ts` added.
- Lecturer Reports (`/lecturer/reports`, its own nav entry, read-only) —
  one class-result matrix per assigned course: rows = actively enrolled
  students, columns = that course's assessments (title + Draft/Published
  badge), cell = the student's mark (or Absent/Exempt, with a "C" tag if
  corrected) — plus a Total/Possible and % column using the same
  earned/possible convention as the student portal and Dean reports
  (published-only; null/absent counts as 0 toward earned). A search box
  filters the visible rows by student_no/name; a "Group view" toggle (only
  shown when the course has StudentGroups) re-partitions the SAME matrix
  into per-group sections plus an "Ungrouped" section, instead of being a
  separate report. Export to Excel via the same `xlsx` pattern as Dean
  reports. All of it — the picker, the fetch action, and the export
  action — is scoped through `lecturerCourseAssignment.findFirst({where:
  {id, lecturer: {userId}}})` in `lecturer/reports/queries.ts`: another
  lecturer's assignment id just returns null/NOT_FOUND, never their data,
  which is also what `queries.test.ts` and `actions.test.ts` assert
  directly against the Prisma call shape.
- Dean sidebar un-hubbed + real dashboards for every role: `/dean` split
  from a single tabbed hub link into four standalone links (Dashboard,
  Ownership Transfer, Close Semester, Reports — Close Semester was later
  moved to Admin, see the "Close semester moves from Dean to Admin"
  roadmap entry below) — the `panel.tsx`/`actions.ts` per feature are
  untouched, only routing/`revalidatePath` changed; old `?tab=` URLs
  redirect. `nav-items.ts` gained the three new DEAN-scoped links and
  excluded DEAN from the generic "Dashboard" entry to avoid a
  duplicate-labeled row. All four roles now land on a real, read-only,
  data-backed dashboard instead of a placeholder — see the nav config
  bullet above for exactly what each role's dashboard shows.
- Semester gained an explicit `semesterNumber` (1 or 2) column — the
  Add/Edit Semester form is now a "Semester 1"/"Semester 2" dropdown
  instead of free text, with `(academicYearId, semesterNumber)` blocked
  from duplicating (see the "Add/Edit Semester" bullet above for the
  full mechanics and the migration's name-based backfill). Migration
  `20260709000000_semester_number`; `actions.test.ts` gained
  `createSemester`/`updateSemester` coverage (this admin sub-page had
  none before — only `openSemester` was tested).
- Fixed the manual Assignments page's course pickers (Add assignment +
  both Bulk assign directions) showing every course unfiltered, with
  duplicates. Now scoped to the selected class's `ClassCoursePlan` at its
  current level, class-before-course enforced via disabled state, and
  courses already assigned a lecturer for that class+semester excluded
  (see the "Course pickers" bullet above). Root cause of the duplicates:
  genuine duplicate `Course` rows in the data (same name, different ids),
  not a query join — the picker now dedupes defensively by name, but the
  underlying duplicate rows are still there and unmerged if a real
  data-cleanup pass is ever wanted.
- Pagination, filtering, and search added across the admin app using a
  new shared toolkit (see the "Table conventions" bullet above). Upgraded
  to server-side pagination: Assignments (Class/Course/Lecturer/Semester
  filters, search, semester defaults to active), Courses (status filter,
  search), Students (class filter, search), Enrollments (class/course/
  status filters, search), Users (role/status filters, search), and a
  brand-new Audit Logs page (`/admin/audit-logs`, entity filter, search,
  page size 25) that didn't exist before this pass — the Admin dashboard
  previously only showed a "last 8 entries" snippet. Lecturer Reports and
  Dean's per-course Reports tab got client-side pagination over their
  already-fetched result sets (no URL state — these are on-demand Server
  Action fetches, not page-load queries). Filter/page state lives in the
  URL everywhere it's server-paginated. No logic or permission changes —
  display only.

Phase 7: RBAC + granular overrides (branch `feature/permissions`) — the
  fixed 4-role enum replaced by Role/Permission/RolePermission/UserRole/
  UserPermissionOverride tables. 22-key permission catalog in
  `lib/permissions.ts` (mirrored into the DB by migration
  `20260709120000_rbac_permissions` and prisma/seed.ts); every Server
  Action converted from requireRole to requirePermission(key) with
  ownership/status checks unchanged on top; data-preserving migration
  seeded the 4 system roles with EXACTLY their pre-RBAC effective access
  and copied every user's enum role into a user_roles row before
  dropping the column. Effective permissions (union − DENY + GRANT)
  cached 60s in-memory with explicit invalidation. Sidebar/layouts now
  permission-driven; role names kept for presentation only. New
  Roles & Permissions tab under /admin/users (role CRUD with permission
  matrix; per-user multi-role + overrides dialog with live effective-
  permissions preview); lockout guards SELF_LOCKOUT/LAST_USER_MANAGER
  enforced in-transaction; ROLE_*/USER_ACCESS_UPDATED audit actions.
  Tests: `lib/permissions.test.ts` (permission math, DENY-wins,
  multi-role union, seed-grant parity pinning the 8 security rules),
  `admin/roles/actions.test.ts` (system-role immutability, lockout
  rollbacks), last-manager guard on deactivateUser — plus all 13
  existing action test files migrated to the requirePermission mock —
  DONE, merged to main (feature/permissions fast-forwarded, 2026-07-11)

Post-Phase-7 addition — Student results redesign (branch
  `feature/student-results-redesign`): restyled the student-facing results
  UI to the "Academic Clarity" visual language (progress hero + assessment
  cards on mobile, richer desktop layout, compact Semester Overview table),
  reusing the existing published-only ownership-scoped queries rather than
  changing any scoring logic. New routes `/student/results` (recently
  published marks + course list, replacing the old dashboard course table),
  `/student/results/[enrollmentId]` (moved from `/student/courses/…`, which
  now redirects), and `/student/overview` (active/completed counts using
  real `EnrollmentStatus` values, combined CA average, per-course progress
  bars). Two new ownership-scoped queries in `student/queries.ts`
  (`getRecentPublishedMarks`, `getStudentSemesterOverview`) and a new
  `exportMyResults` Server Action (`student/actions.ts`) for a student's own
  results as an xlsx download, reusing the Dean-reports xlsx pattern.
  Investigation found: the CA model is 100% CA with no fixed cap (no exam
  split, no course-level max — lecturers set their own weights), so the
  hero shows the real computed denominator rather than a hardcoded "/100";
  GPA is not implemented anywhere in the schema and was deliberately left
  out rather than fabricated; credits, grade prediction, and deadline/
  schedule UI from the design mockups were dropped as out of scope. Nav
  sidebar's old single "My Courses" entry split into "Results" and
  "Semester Overview" (`nav-items.ts`), reusing the shared AppShell rather
  than a bespoke student-only chrome. Tests extended in `queries.test.ts` +
  new `actions.test.ts`. Not yet visually verified in a browser — querying
  the shared DB for a real student account to log in as was blocked by the
  environment's PII-handling guard, so this needs a manual check (see the
  testing plan handed to the user) before merging.

Business rule change — Close semester moves from Dean to Admin (branch
  `feature/student-results-redesign`): closing the semester is now a
  global Academic Calendar action, not a Dean tool. `semester.close`'s
  default grant moved from DEAN to ADMIN in `DEFAULT_ROLE_GRANTS`
  (`lib/permissions.ts`), with a data migration
  (`20260718000000_close_semester_to_admin`) re-granting it on existing
  databases (system roles only — any custom role or per-user override an
  admin has since configured is left untouched). The feature itself moved
  from the standalone `dean/close-semester/` page into Academic Calendar >
  Semesters as an action on the active semester's row (`admin/semesters/
  actions.ts`'s `closeSemester`, `semesters-client.tsx`'s confirm dialog)
  — behavior is byte-for-byte the same as before (counts, the
  still-unpublished-drafts warning, one transaction setting
  Semester.is_closed + closing every DRAFT/PUBLISHED assessment,
  SEMESTER_CLOSED audit log), only the actor and the entry point changed.
  `dean/layout.tsx`'s section guard and `nav-items.ts` no longer reference
  `semester.close`; the legacy `/dean?tab=close-semester` redirect now
  forwards to `/admin/calendar?tab=semesters` instead of a Dean route. No
  per-faculty close-semester scoping exists in this codebase (there is no
  `Faculty` entity and `Semester.is_closed` is a single global boolean) —
  the Open Semester wizard's "previous semester not closed" warning
  already read that same global boolean, so it needed no change. Dean's
  scope is now exactly ownership transfer + reports + dashboard.

Business rule change — Faculty-scoped deans (branch
  `feature/dean-scoping`): deans are no longer university-wide — each
  dean oversees zero, one, or many Departments ("faculty" =
  `Department` in this schema, confirmed as the only such concept; there
  is no separate `Faculty` entity), via a new `dean_departments` join
  table (schema-only migration `20260720000000_dean_departments`, no
  backfill — every existing dean starts unassigned). A dean's visible/
  actionable universe = classes whose Program belongs to one of their
  departments, plus everything under those classes (students,
  enrollments, LecturerCourseAssignments, assessments, results, and the
  lecturers currently teaching them). One reusable module,
  `lib/dean-scope.ts` (`getDeanDepartmentIds` + a family of
  where-builders composed from one base predicate), is applied to every
  dean-facing query and action: ownership transfer's assignment list AND
  server-side lookup, its "new lecturer" picker AND validation (scoped to
  lecturers already visible to that dean), all three reports (course/
  class/student — student history additionally scoped per-enrollment,
  not just via current class), and the dashboard's assessment counts
  (`dean/queries.ts`). An unassigned dean sees a "No faculties assigned
  yet" empty state everywhere instead of all data — this falls out of the
  scoping mechanism itself (Prisma's `{ in: [] }` matches nothing), not a
  special case bolted on top. Every scoped lookup uses the
  "ownership-check-IS-the-query" idiom (`findFirst` with the scope in the
  `where`, never a separate check after `findUnique`), so an id from
  another faculty returns NOT_FOUND rather than leaking its existence.
  Permissions (`ownership.transfer`, `reports.view.all`) are completely
  unchanged — they still define WHAT a dean can do; `dean_departments`
  only adds WHERE. Managed from Admin -> Users: a new "Faculties
  overseen" `...`-menu item (DEAN rows only) opens a checkbox-list dialog
  (`admin/users/dean-departments-dialog.tsx`) calling
  `updateDeanDepartments` (`admin/roles/actions.ts`, gated on
  `roles.manage`, same replace-all-in-a-transaction pattern as
  `updateUserAccess`), audited as DEAN_FACULTIES_CHANGED with old/new
  department-name lists. A DEAN+LECTURER multi-role user's two scoping
  systems are fully independent (dean_departments never touches the
  lecturer-side `lecturer: { userId }` ownership queries, and vice versa)
  — see `dean/dean-lecturer-multirole.test.ts`. New/updated tests:
  `lib/dean-scope.test.ts`, `dean/transfers/actions.test.ts`,
  `dean/reports/queries.test.ts`, `dean/queries.test.ts`,
  `admin/roles/actions.test.ts`, `dean/dean-lecturer-multirole.test.ts`.

Business rule change — Auto-generated batch codes (branch
  `feature/batch-code-autogen`): `batchCode` is no longer free-typed on
  class creation — it's derived from the selected Program's `code` + the
  last 2 digits of a new "Intake year" input (the batch's starting/
  cohort year), e.g. program "CMS" + intake 2026 -> "CMS26". `Class`
  gains a nullable `intakeYear` column (migration
  `20260721000000_class_intake_year`, additive only, no backfill —
  existing classes keep their original manually-typed batchCode exactly
  as is, with intakeYear simply unset for them). `admin/classes/
  actions.ts`'s `composeClassData` computes batchCode server-side from a
  fresh Program lookup (never trusts a client-submitted batchCode) and
  only recomputes it when intake year/section/study mode are explicitly
  present/edited — otherwise falls back to the pre-existing manually-
  typed `name` escape hatch for legacy/edge-case classes, unchanged.
  Uniqueness (batchCode+section+studyMode, i.e. the composed `name`) is
  now pre-checked with a friendly conflict message instead of relying on
  the raw DB constraint. `admin/classes/classes-client.tsx`'s form
  replaced the free-text batchCode `Input` with an "Intake year" number
  input (defaults to the active AcademicYear's start year, editable) plus
  a read-only live "Batch code: CMS26" preview computed the same way as
  the server. Investigation found no OTHER manual batchCode entry point
  anywhere in the app to update: Students bulk import's `class_code`
  column already matches against `Class.name` (an existing class), never
  a typed batchCode, and Courses/Lecturers bulk import don't reference
  classes at all. New `admin/classes/actions.test.ts` (didn't exist
  before this phase) covers the derivation, the intake-year-missing
  fallback, and the duplicate-name pre-check for both create and update.

New feature — Faculty Daily Log (branch `feature/daily-log`, built on
  top of the merged `feature/dean-scoping` + `feature/batch-code-autogen`
  work, since it reuses `dean_departments`/`lib/dean-scope.ts` directly):
  a new `DailyLogEntry` model (departmentId, authorId, type
  [LEAVE_NOTICE|PROBLEM|NOTE], nullable relatedLecturerId, title,
  description, entryDate — migration `20260722000000_daily_log_entries`)
  for notes/leave notices/problems logged against a faculty. Two new
  permission keys, `dailylog.create`/`dailylog.view`, seeded to BOTH
  ADMIN and DEAN (migration `20260722010000_dailylog_permissions`) —
  deliberately shared, since permissions are WHAT and dean_departments is
  WHERE. Lives at `/admin/daily-log` AND `/dean/daily-log`, but is
  genuinely ONE implementation: both routes render the same
  `admin/daily-log/panel.tsx` (`dean/daily-log/page.tsx` imports it
  directly, no separate Dean panel file). Because the permission is
  shared, the route split can't be trusted as the scoping boundary by
  itself — `getDailyLogPanelData` and `createDailyLogEntry` both
  re-derive the real boundary from the caller's actual ROLE
  (`getUserAccess(userId).roleNames.includes("DEAN")`) on every call: a
  pure ADMIN gets/writes any faculty, a DEAN (including a DEAN+ADMIN
  multi-role user) always gets exactly their own `dean_departments`
  scope via a new `dailyLogDeanWhere` in `lib/dean-scope.ts` (direct
  `departmentId` filter — `DailyLogEntry` has no Class/Program nesting
  like the rest of that module). The leave-notice lecturer picker/
  validation was INITIALLY scoped through the existing `lecturerDeanWhere`
  too, but manual testing found a real bug: that helper means "lecturers
  currently holding an assignment in-scope", so a faculty with zero
  active assignments yet (a new/quiet department, or between semesters)
  showed no pickable lecturers at all — the picker was unusable exactly
  when it mattered. Fixed by NOT scoping the lecturer list/validation by
  faculty at all (there's no Lecturer->Department relation in the schema
  to scope by in the first place) — every active lecturer is offered to
  both ADMIN and DEAN; the entry's own `departmentId` (still fully
  dean-scoped) is the real security boundary, not which lecturer gets
  named inside it. Minimal-friction leave notices: picking `type =
  LEAVE_NOTICE` swaps the dialog's Title field
  for a lecturer `SearchableSelect`, and the server derives the title
  from the lecturer's name server-side rather than asking for one to be
  typed — one shared dialog component, not two forms, with a "Quick
  leave notice" button that's just the same dialog pre-set to that type.
  List view reuses the existing pagination/filter toolkit (search, type,
  faculty — hidden unless there's more than one to choose from, date).
  Audited as DAILYLOG_CREATED. No edit/delete — append-only, nothing in
  the spec asked for it. Tests: `lib/dean-scope.test.ts` gained
  `dailyLogDeanWhere` coverage; new `admin/daily-log/actions.test.ts` and
  `admin/daily-log/queries.test.ts` cover the ADMIN-vs-DEAN-vs-
  unassigned-DEAN-vs-multi-role role branching on both the read and
  write side.

Follow-up fix — Daily Log leave-notice picker was empty for a quiet
  faculty: it had been scoped via `lecturerDeanWhere` (lecturers
  currently holding an assignment in-scope), so a faculty with zero
  active assignments yet showed no pickable lecturers at all (found via
  manual testing — see the "lecturer picker/lookup is deliberately
  UNSCOPED by faculty" bullet above for the fix and reasoning).

Extension — LECTURER read-only "My Leave Notices": a lecturer can now
  see their own leave notices (never the full faculty log, never write)
  via a new `dailylog.view.own` permission key seeded to LECTURER only
  (migration `20260723000000_dailylog_view_own`) — same "view.own" shape
  as `results.view.own`/`reports.view.own`/`assessment.view.own`.
  `getMyLeaveNotices` (`admin/daily-log/queries.ts`) scopes via
  `relatedLecturer: { userId }` directly (the query IS the ownership
  check). Surfaced as a small read-only "My Leave Notices" table (5 most
  recent) on the shared Lecturer dashboard (`app/(app)/page.tsx`'s
  `LecturerOverview`), gated on holding the permission — matches the
  existing "Drafts not yet published" section's exact visual pattern in
  the same component. New tests in `lib/permissions.test.ts` (LECTURER
  holds `dailylog.view.own` and nothing broader) and
  `admin/daily-log/queries.test.ts` (`getMyLeaveNotices` scoping).

Extension — Daily Log NOTE/PROBLEM can optionally reference a student:
  new nullable `relatedStudentId` on `DailyLogEntry` (migration
  `20260724000000_dailylog_related_student` — a REAL migration was
  needed: the request claimed this field already existed, it did not;
  verified against schema.prisma directly before writing anything).
  NOTE/PROBLEM only, never LEAVE_NOTICE (that stays `relatedLecturerId`-
  only, unchanged); optional — most notes/problems aren't about a
  specific student. Unlike the LEAVE_NOTICE lecturer picker,
  `relatedStudentId` IS dean-scoped via the existing `studentDeanWhere`
  (both `createDailyLogEntry`'s validation and the picker's option list
  in `getDailyLogPanelData`) — a student always has a real home
  department through `class -> program`, so there's no "quiet faculty"
  empty-picker risk the way there was for lecturers. Display: the list
  table's "Lecturer" column became "Related" and shows whichever of
  lecturer/student is set, reusing the existing single-column/"—"-
  fallback rendering rather than adding a mostly-empty second column.
  **Student-facing visibility was explicitly NOT changed** — the
  request's premise that a student-facing `dailylog.view.own` already
  existed, scoped by `relatedStudentId`, was false (verified directly:
  STUDENT holds only `results.view.own`, no Daily Log permission of any
  kind). Nothing was added for STUDENT here, per the request's own
  instruction to ask first rather than silently exposing PROBLEM/NOTE
  entries to students. New tests in `admin/daily-log/actions.test.ts`
  (optional student reference, dean-scoped lookup, LEAVE_NOTICE never
  touches it) and `admin/daily-log/queries.test.ts` (student list
  scoping in the panel data).

Follow-up fix — LEAVE_NOTICE gained the same lecturer-or-student "About"
  toggle PROBLEM/NOTE already had (previously LEAVE_NOTICE was
  lecturer-only, an inconsistency reported as a bug): `createDailyLogEntry`
  no longer branches on `data.type` for who-lookup at all — it branches on
  which of `relatedLecturerId`/`relatedStudentId` was actually submitted,
  uniformly for all three types (lecturer lookup stays unscoped, student
  lookup stays `studentDeanWhere`-scoped, exactly as already decided for
  NOTE/PROBLEM). The UI's old `type === "LEAVE_NOTICE" ? lecturer-only :
  title+optional-student` branch was replaced with ONE shared
  `RelatedPersonField` component (Title field now always renders for
  PROBLEM/NOTE only, independent of the About toggle, which renders for
  all three). No schema change, no migration — `relatedStudentId` already
  existed from the prior phase; this was purely wiring it into the
  LEAVE_NOTICE path. Re-confirmed (not re-decided) the student-visibility
  answer from the prior phase: still nothing added for STUDENT — no
  `dailylog.view.own` grant exists for STUDENT, so a LEAVE_NOTICE about a
  student is exactly as invisible to that student as a PROBLEM/NOTE about
  them already was; this phase did not touch that question. New tests:
  a LEAVE_NOTICE about a student derives its title from the student's
  name and is dean-scoped the same as NOTE/PROBLEM; submitting both a
  lecturer AND a student, or neither, on a LEAVE_NOTICE is rejected by
  the Zod schema.

Bug report investigated — root cause: no student-facing Daily Log
  feature had ever been built (not a wiring bug in an existing feature).
  A "student's My Leave Notices widget shows nothing even though a real
  LEAVE_NOTICE with relatedStudentId exists" report turned out to
  describe a widget/query/permission that simply didn't exist yet —
  verified directly (grep found zero references to `relatedStudentId`/
  `getMyLeaveNotices`/"My Leave Notices" anywhere under `app/(app)/
  student/`, and `DEFAULT_ROLE_GRANTS.STUDENT` was still exactly
  `["results.view.own"]`) before writing anything, per the standing
  investigate-before-fixing/confirm-before-scope-changes instructions
  from the prior two phases. Reported this finding and asked directly:
  build the student-facing feature now, or leave STUDENT with zero Daily
  Log access as originally decided? Confirmed: build it. Implementation
  exactly mirrors the LECTURER exception documented above —
  `dailylog.view.own` extended to STUDENT (migration
  `20260727000000_dailylog_view_own_student`, additive: `dailylog.view.own`
  already existed as a permission row from the LECTURER migration, this
  only adds the STUDENT role_permissions grant), a new
  `getMyLeaveNoticesForStudent` sibling function in `admin/daily-log/
  queries.ts` scoped through `relatedStudent: { userId }`, and a "My
  Leave Notices" widget on `app/(app)/student/page.tsx` gated on the
  permission — same shape as the lecturer version, not a new pattern.
  This is a deliberate, explicitly-confirmed exception to NON-NEGOTIABLE
  SECURITY RULE 4 ("STUDENT's seed grant is exactly results.view.own,
  nothing else") — the rule's text was updated in place (not removed) to
  describe the extension as intentional and to require the same
  explicit-confirmation bar for any future addition to STUDENT's grants.
  Verified end-to-end against the real dev-DB row reported in the bug
  (a genuine LEAVE_NOTICE for student "ahmed") — the fixed query now
  returns it for that student's actual session userId. New regression
  test in `admin/daily-log/queries.test.ts` pins exactly this scenario
  (a real LEAVE_NOTICE row surfaces for the student it names); permission
  tests updated to assert STUDENT's exact two-key grant list instead of
  the old one-key list.

New feature — Class Timetable (branch `feature/timetable`, branched off
  the merged `feature/daily-log` lineage since it reuses
  `lib/dean-scope.ts` directly): scheduling of course + lecturer + day +
  time + room per class/semester, with server-side conflict detection.
  Two new models — `Room(id, name, capacity nullable, deletedAt)` and
  `TimetableSlot(id, lecturerCourseAssignmentId, dayOfWeek [MON..SAT],
  startTime, endTime, roomId)`, migration `20260727010000_timetable` — plus
  three permission keys (`timetable.manage`/`timetable.view` to ADMIN+DEAN,
  `timetable.view.own` to LECTURER+STUDENT), migration
  `20260727020000_timetable_permissions`. Conflict detection
  (`lib/timetable-conflicts.ts`) is a pure function reused by both the
  real blocking pre-check and a live inline-preview action, covering three
  rules (same room / same lecturer / same class, all requiring a genuine
  day+time overlap within the same semester) and collecting every conflict
  found rather than stopping at the first. `/admin/timetable` and
  `/dean/timetable` share one panel exactly like Faculty Daily Log (one
  implementation, two routes, scope re-derived from the caller's role
  every call via `assignmentDeanWhere`/`classDeanWhere`, reused not
  duplicated); a "Rooms" tab on the same page is simple unscoped CRUD.
  Lecturer and Student each got a dedicated read-only page (not a
  dashboard widget, since a weekly grid is too large for one) rendering a
  new shared `components/timetable/weekly-grid.tsx` with edit/delete
  handlers omitted for read-only viewers.
  `getMyTimetableForStudent` resolves the student's own ACTIVE enrollments
  first (no direct schema relation from enrollment to assignment) and
  matches slots via the resulting course+class+semester tuples. Audited as
  `TIMETABLE_SLOT_CREATED`/`_UPDATED`/`_DELETED`. New tests:
  `lib/timetable-conflicts.test.ts` (pure overlap/conflict-kind logic),
  `admin/timetable/actions.test.ts` (permission gate, dean-scoping on both
  the assignment and the existing slot, all three conflict rules blocking,
  audit calls), `admin/timetable/queries.test.ts` (panel data ADMIN/DEAN/
  unassigned-DEAN/multi-role scoping, semester-default/`"all"` filter
  behavior, lecturer/student own-schedule ownership scoping);
  `lib/permissions.test.ts`'s STUDENT/DEAN exact-grant-list pins updated
  to include the three new keys.

Extension — Bulk room creation (branch `feature/timetable`): a "Bulk add
  rooms" dialog alongside the existing single Add-room form on the
  Timetable page's Rooms tab, gated on the same `timetable.manage`
  permission (no new permission key needed). Two entry modes — "Paste
  list" (textarea, one name per line) and "Number range" (prefix + start +
  end + optional capacity, e.g. prefix "Room 1" + "01".."20" -> "Room
  101".."Room 120", zero-padding width inferred from the typed start
  number's digit count, pure client-side generation via
  `admin/timetable/rooms/range-generator.ts`, no server round-trip needed
  just to build the candidate list) — both flatten to the same `{name,
  capacity?}[]` shape feeding one shared Preview -> Confirm flow, same
  spirit as the existing Bulk Import toolkit though a bespoke
  implementation (this isn't a file upload, so `lib/import/` wasn't
  reused). `previewBulkRooms` (read-only) classifies every row OK /
  DUPLICATE_IN_BATCH / ALREADY_EXISTS, checking existing names WITHOUT a
  `deletedAt` filter since `Room.name`'s unique constraint isn't
  deletedAt-scoped (a soft-deleted room's name still collides at the DB
  level though it's invisible in the normal active list) — every row
  sharing a duplicate name is flagged, not just the 2nd+ occurrence.
  `bulkCreateRooms` creates only the client-filtered OK rows via one
  `createMany({ skipDuplicates: true })` call, re-checking existence
  immediately before writing rather than trusting the preview (a defensive
  second guard against a race, not the primary one — the pre-filter
  already excludes every known conflict), and reports "X created, Y
  skipped" without failing the whole batch on a conflict. Audited as
  `TIMETABLE_ROOMS_BULK_CREATED` with requested/created/skipped counts.
  New tests: `range-generator.test.ts` (padding-width inference, no
  double-padding when the number is naturally wider, empty-prefix/
  non-numeric/start-after-end/oversized-range rejection — including a
  regression for an early bug where `.trim()` on the prefix silently
  destroyed an intentional trailing space like `"Lab "`), `rooms/
  actions.test.ts` (permission gate, both classification statuses,
  DB-existence re-check at confirm time, in-batch de-dup, audit payload).

New feature — Campus as a top-level entity (branch `feature/timetable`):
  Rooms now belong to a required Campus. New `Campus` model (name unique,
  address nullable, soft-deleted like every other simple-CRUD entity in
  this app), migration `20260727030000_campus`. Investigated the live DB
  before writing any migration logic: found 4 pre-existing Room rows with
  no campus concept — rather than guess how to migrate them, asked the app
  owner directly whether to auto-create a default "Main Campus" and
  backfill, or require manual per-room assignment first. Confirmed:
  auto-create + backfill, so `Room.campusId` could go straight to a strict
  `NOT NULL` FK in the same migration (verified against the live DB
  afterward — all 4 rooms correctly landed under "Main Campus"). A real,
  deliberate schema consequence followed from the feature's own stated
  reasoning: Room.name's uniqueness moved from global
  (`name @unique`) to per-campus (`@@unique([campusId, name])`) — the
  entire point of labelling room pickers "Room name — Campus" is that
  identically-named rooms across campuses are an expected scenario, which
  the old global constraint would have made impossible to create at all.
  New `admin/timetable/campuses/` (schema/actions/CampusesClient) mirrors
  the Rooms CRUD pattern exactly, colocated as a third "Campuses" tab on
  the same Timetable page (not under Academic Structure — Campus only
  matters in the context of Rooms/Timetable), gated on the existing
  `timetable.manage` permission with no new key added. Room's single
  Add/Edit form gained a required Campus picker; the Bulk Add Rooms dialog
  gained a required Campus picker applied to the WHOLE batch (both paste
  and range modes, not per-row) — `previewBulkRooms`/`bulkCreateRooms`
  both took on a leading `campusId` parameter and their duplicate-scoping
  queries moved from a bare `name` filter to `{ campusId, name }`. Every
  room picker across the Timetable module (the Add/Edit Slot dialog's Room
  field, the Weekly Grid's Room filter, the Rooms tab's own list) now
  shows `"{room.name} — {campus.name}"`; the Weekly Grid gained a Campus
  filter alongside Class/Lecturer/Room/Semester, and selecting a campus
  there narrows the Room filter's own option list client-side (mirroring
  Assignments' class-narrows-course picker) — tried also auto-clearing a
  now-stale Room filter on campus change, reverted it: `useUrlTableState`
  builds each `setFilter` call off the same `searchParams` snapshot, so
  two sequential calls in one handler silently clobber each other; a
  mismatched filter combination just yields an empty grid instead, same
  as every other filter combo in this app. New/updated tests:
  `campuses/actions.test.ts`, `rooms/actions.test.ts` (re-scoped to assert
  `(campusId, name)` duplicate checks, plus a same-name-different-campus
  case proving uniqueness is per-campus not global), `queries.test.ts`
  (campus fetched unscoped like rooms, the new campusId slot filter).

Extension — FT/PT valid days + whole-week timetable builder (branch
  `feature/timetable`): three deltas on top of the already-shipped Class
  Timetable/Campus work.
  1. **FT/PT valid teaching days**: FT classes may only be scheduled
     Saturday-Wednesday, PT classes only Thursday-Friday
     (`lib/timetable-days.ts`). `DayOfWeek` gained `SUN` (migration
     `20260727040000_dayofweek_sunday` — the enum had no Sunday at all
     before this). Investigated the live DB before writing the migration:
     zero existing `TimetableSlot` rows, so there was no legacy data that
     could violate the new rule — nothing to report/migrate there.
     Enforced server-side on every slot-writing path
     (create/update/build-week) and reflected client-side in the Add/Edit
     Slot dialog's Day dropdown, which only offers the valid days for the
     selected assignment's class and clears an now-invalid picked day on
     assignment change. A class with no `studyMode` set is unrestricted
     (nullable field, matches this app's existing nullable-batch-field
     fallback pattern elsewhere).
  2. **campus.manage / room.manage split from timetable.manage**: two new
     ADMIN-only permission keys (migration
     `20260727050000_campus_room_permissions`) replace the
     `timetable.manage` check that used to gate Campus/Room CRUD — DEAN
     keeps `timetable.manage` (scoped scheduling) but loses implicit
     campus/room management, matching a direct re-reading of the
     originating request ("ADMIN manages... all campuses/rooms. DEAN
     manages only classes in their faculty"). `TimetablePanel` now also
     resolves `canManageCampuses`/`canManageRooms` from the session and
     passes them to `RoomsClient`/`CampusesClient`, which hide (not just
     disable) their Add/Bulk-add/Edit/Deactivate controls when false —
     the Rooms/Campuses tabs stay visible and browsable to a DEAN,
     read-only.
  3. **"Build timetable" whole-week builder** — the actual main ask:
     builds an entire class's week in one submit rather than one slot at
     a time (`admin/timetable/build-timetable-client.tsx`, now the
     default-selected tab). Picking a class narrows the offered days to
     its `studyMode`'s valid set before a single field is even shown; each
     valid day gets its own free-form list of add/remove sessions (course
     restricted to that class's real assignments for the picked semester,
     free start/end time, room labelled "Room — Campus"). The new
     `buildClassTimetable` action deliberately returns a structured
     `{ok, violations: {sessionKey, message}[]}` result instead of
     throwing one joined string like the single-slot actions do — a
     multi-row submission needs its problems attributed to the specific
     row that caused them. Validates day-validity, that every assignment
     genuinely belongs to the chosen class+semester, then a new
     `findWeekBuilderConflicts` (`lib/timetable-conflicts.ts`) that checks
     each session against BOTH existing DB slots for that semester AND
     every other session in the same submitted batch — the reason a whole
     -week endpoint needs its own conflict function at all, since two
     brand-new sessions can conflict with each other before either is
     persisted. Strictly all-or-nothing: any violation anywhere blocks
     every create, the UI never clears entered data on failure (only on
     genuine success) and shows each row's own violations inline beneath
     it. Success creates every session via one `createMany` and audits
     ONE `TIMETABLE_WEEK_BUILT` summary entry, matching the existing
     BULK_ASSIGNED/BULK_IMPORT one-entry-per-batch convention rather than
     one per session. The pre-existing single-slot Add/Edit/Delete flow on
     the Weekly Grid tab is unchanged and remains how mid-semester
     one-off adjustments are made after a week is already built.
  New/updated tests: `lib/timetable-days.test.ts` (FT/PT day sets, null-
  studyMode fallback), `lib/timetable-conflicts.test.ts` (new
  `findWeekBuilderConflicts` cases — in-batch conflicts, against-DB
  conflicts, different-day never conflicts), `admin/timetable/
  actions.test.ts` (day-rejection on create/update, the full
  `buildClassTimetable` suite — permission gate, dean class-scoping,
  clean-week success, day violations, out-of-scope-assignment violations,
  in-batch conflicts, against-DB conflicts, audit payload) — the existing
  `assignment` mock and its `findFirst` call-shape assertions were updated
  throughout for the new `class: { studyMode }` include this phase added
  to `resolveScopedAssignment`.

Bug fix — bulk account-generation transaction timeout (branch
  `fix/bulk-import-transaction-timeout`): a real production error report
  (`confirmLecturerImport` throwing "Transaction already closed... 5368ms
  passed" while importing 5 lecturers) traced to `argon2.hash` being
  called once per row INSIDE the `prisma.$transaction(...)` callback in
  both `admin/users/bulk-import-actions.ts`'s `confirmLecturerImport` and
  `admin/student-accounts/actions.ts`'s `generateAccountsForClass` —
  argon2id is deliberately slow, so hashing several rows' passwords
  serially inside one interactive transaction reliably blows past
  Prisma's ~5s default timeout. Fixed both by hashing every row's
  password (concurrently, via `Promise.all`) BEFORE opening the
  transaction, so the transaction itself only does fast DB writes; see
  the new Business Rules bullet on this pattern. Caught and fixed a
  second bug during this same fix's own review before it shipped: an
  early version of the `generateAccountsForClass` fix accidentally
  generated a SECOND random password to hash, separate from the one
  returned/shown to the admin — silently breaking that student's login.
  New regression tests in both actions' test files assert hashing
  happens before `$transaction` is ever called (via mock
  `invocationCallOrder`) and that each row's returned temp password is
  genuinely distinct per row.

Follow-up fix — the hash-outside-transaction change alone didn't fully
  resolve the failure in real testing (reported as "Transaction not
  found" / a stale-transaction error, a different symptom than the
  original timeout-with-elapsed-time message) — consistent with the
  second suspected cause: Neon's pooled `DATABASE_URL` connection
  (pgbouncer-style transaction pooling) being less tolerant of
  longer-lived interactive transactions than a direct connection,
  independent of hashing. Added `BULK_TRANSACTION_OPTIONS` (`lib/db.ts`:
  `{ timeout: 30000, maxWait: 10000 }`) as an explicit safety margin over
  Prisma's defaults (5s/2s), and audited every `prisma.$transaction(async
  (tx) => ...)` call site in the codebase for the same
  loops-over-a-variable-sized-batch risk profile — not just the two
  argon2 ones. Found and fixed three more genuine cases that had no
  password hashing at all but loop over rows with a per-row auto-enroll
  fan-out (each iteration issuing several more DB round trips):
  `admin/students/bulk-import-actions.ts`'s `confirmStudentImport`,
  `admin/semesters/actions.ts`'s `openSemester` (potentially the largest
  — every advancing class × every new assignment's full-class
  auto-enroll), and `admin/assignments/actions.ts`'s
  `bulkCreateAssignments`. Left every single-row/bounded transaction
  alone (single user/student/assignment creation, role/permission CRUD,
  enrollment transfer, ownership transfer) — confirmed via a full-codebase
  audit these never loop over an unbounded batch, so they don't carry
  the same risk and don't need the option. Deliberately did NOT touch
  `DATABASE_URL`/`DIRECT_URL` per the explicit instruction that came with
  this request — the explicit timeout is the primary fix, with routing
  a specific transaction-heavy path through `DIRECT_URL` (or restructuring
  it away from an interactive transaction) documented as the next
  escalation step if this still isn't enough on a real large batch. New
  regression tests (one per fixed call site, five total) assert
  `prisma.$transaction` is invoked with `BULK_TRANSACTION_OPTIONS` as its
  second argument.

New feature — Shift templates for timetable time entry (branch
  `feature/timetable`): a `Shift` model (name, studyMode [FT|PT],
  startTime, endTime, deletedAt — migration `20260727060000_shifts`) is a
  reusable time-of-day preset scoped to a studyMode, purely a data-entry
  convenience. Deliberately has NO relation to `TimetableSlot` — picking
  one just copies its start/end time into the already-editable time
  fields on whichever form is open, so conflict detection needed zero
  changes (it only ever sees the resulting plain time, same as a
  hand-typed one). A third ADMIN-only permission, `shift.manage`
  (migration `20260727070000_shift_permission`), was added alongside
  `campus.manage`/`room.manage` for the same reasoning (centrally
  administered, not a per-faculty concern) — reading/picking a shift
  needs no permission beyond the existing `timetable.manage`, only
  creating/editing/deactivating one does, mirroring the campus/room
  read-vs-manage split exactly (`canManageShifts` hides, never disables,
  the Shifts tab's Add/Edit/Deactivate controls for a DEAN). New
  `admin/timetable/shifts/` (schema/actions/`ShiftsClient`) mirrors the
  Rooms/Campuses CRUD pattern as a fourth tab on the Timetable page.
  Wired into both places a session's time gets entered: the single-slot
  Add/Edit dialog's shift picker filters to the SELECTED ASSIGNMENT's
  class's studyMode (recomputed live as the assignment changes, same
  idiom as the Day picker's narrowing); the Build Timetable week
  builder's picker filters to the ONE selected class's studyMode, shared
  by every session row since a week-builder session always belongs to
  that same class. Both pickers are stateless "apply" triggers (always
  reset to a placeholder after firing, no bound "currently selected
  shift" value) rather than a synced value, so there's no stale-selection
  UI to reconcile if the admin edits the time away from what a shift
  filled in. New tests: `shifts/actions.test.ts` (permission gate, CRUD,
  end-after-start validation), `queries.test.ts` (shifts fetched
  unscoped like campuses/rooms), `lib/permissions.test.ts` (all three
  infrastructure keys — campus/room/shift.manage — pinned ADMIN-only in
  one consolidated test).

Business rule change — One room per class in the week builder (branch
  `feature/timetable`): a class typically uses ONE room for its entire
  week, not a different room per session, so the "Build Timetable" week
  builder's Room field moved from per-session to a single class-wide
  picker at the top of the form (alongside Class/Semester), selected once
  per build. No schema or action change was needed for this — both
  `buildTimetableSessionSchema` and `buildClassTimetable` already carried
  `roomId` per session (needed for the pre-existing exception case, see
  below), so this was purely a client-side (`build-timetable-client.tsx`)
  reshaping of how that same per-session value gets populated: every
  session's effective room is `row.roomOverride ? row.roomId :
  mainRoomId`, computed at submit time, so changing the top-level room
  picker automatically re-applies to every non-overridden session with no
  extra sync code needed. Conflict detection
  (`findWeekBuilderConflicts`/`findTimetableConflicts` in
  `lib/timetable-conflicts.ts`) is completely unchanged — it already only
  ever looks at each session's resulting `roomId`, never caring whether
  that came from the class's main room or an override, so it still
  correctly flags a double-booking against ANY other class's slots in
  that room. A "Different room for this session" checkbox on each
  individual session row (default off) is the deliberately secondary
  escape hatch for real exceptions (e.g. one course needing a lab
  instead of the classroom) — checking it seeds that row's room with the
  class's main room (still freely editable from there) instead of
  leaving it blank; unchecking it clears the row back to silently
  following the main room, so there's no stale per-row room value left
  behind if the toggle is flipped back off. The single-slot Add/Edit
  dialog (`timetable-client.tsx`, for later mid-semester adjustments) got
  a smaller version of the same norm rather than a top-level picker of
  its own, since it only ever handles one session at a time: picking a
  course assignment now prefills the Room field with whichever room is
  already used by MOST of that class's other existing sessions (a
  frequency count over the already-loaded `slots` list, scoped to the
  selected assignment's `classId`) — but only while the field is still
  empty, so it never overwrites a room already chosen, including one
  already set when editing an existing slot. The field stays fully
  editable either way; this is a convenience default, never a lock,
  matching how the Shift picker already behaves for start/end time.

Business rule change — Campus & Room management moved to its own section
  (branch `feature/timetable`): Campus/Room CRUD is no longer embedded in
  the Timetable page — it now has its own standalone hub,
  `/admin/campuses` (tabs Campuses | Rooms, `admin/campuses/page.tsx`
  using the same `HubTabs` pattern as `/admin/structure`/`/admin/students`
  — `/admin/campuses` reuses its own path for the "Campuses" tab exactly
  like `/admin/students` does for "Students"). Motivation: `campus.manage`
  /`room.manage` are already independent ADMIN-only permission keys (see
  the "Campus/Room permissions split from timetable.manage" bullet above)
  — a user granted only one of them had no way to reach the controls those
  keys unlock without ALSO holding `timetable.manage`/`timetable.view`,
  since Rooms/Campuses were tabs buried inside the Timetable page. This
  was purely a relocation, not a rewrite: `admin/timetable/campuses/`
  (`actions.ts`, `schema.ts`, `campuses-client.tsx`) moved file-for-file to
  `admin/campuses/` (now also the hub's own `page.tsx` + a new
  `panel.tsx` fetching the campus list and resolving `canManage` from
  `campus.manage`), and `admin/timetable/rooms/` (`actions.ts`,
  `schema.ts`, `rooms-client.tsx`, `bulk-add-rooms-dialog.tsx`,
  `range-generator.ts` + its test) moved file-for-file to `admin/rooms/`
  (a sibling top-level dir, same "hub page + sibling sub-resource dirs"
  shape as Students/Student Accounts/Enrollments/Transfer Students;
  `admin/rooms/page.tsx` is a thin redirect to `/admin/campuses?tab=rooms`,
  same convention as every other sub-resource's standalone route).
  Zero logic changes inside the moved `actions.ts`/`schema.ts`/client
  files beyond `revalidatePath` gaining `/admin/campuses` alongside the
  pre-existing `/admin/timetable`/`/dean/timetable` (kept because those
  pages still read the same `Room`/`Campus` tables as reference data, see
  below). `TimetableClient` (`admin/timetable/timetable-client.tsx`) lost
  its "Rooms"/"Campuses" `TabsTrigger`/`TabsContent` pairs and the
  `canManageCampuses`/`canManageRooms` props it used to thread down to
  them — the Shifts tab and `canManageShifts` are untouched, since Shifts
  were never part of this move. `getTimetablePanelData`
  (`admin/timetable/queries.ts`) is completely unchanged: it still fetches
  `rooms`/`campuses` via `getRoomOptions`/`getCampusOptions` because the
  Weekly Grid's Campus/Room filters and the Add/Edit Slot dialog's Room
  picker still need them — Timetable now only READS this data, it no
  longer manages it. Old in-page links (`/admin/timetable?tab=rooms` /
  `?tab=campuses`, and the Dean read-only equivalents) are forwarded by a
  small redirect added to `admin/timetable/page.tsx` (to
  `/admin/campuses?tab=…`) and `dean/timetable/page.tsx` (back to plain
  `/dean/timetable`, since a Dean can't reach the ADMIN-only
  `/admin/campuses` at all — `AdminLayout`'s `ADMIN_SECTION_PERMISSIONS`
  already listed `campus.manage`/`room.manage` even before this move, so
  no layout change was needed there). `nav-items.ts` gained one new ADMIN
  -section link, "Campuses" (`/admin/campuses`, `Landmark` icon,
  `permissions: ["campus.manage", "room.manage"]` — any-of, so either key
  alone is enough to see the link, independent of `timetable.view`).

New feature — Timetable "Now" quick-filter view (branch `feature/timetable`,
  ADMIN + DEAN only — Lecturer/Student keep their existing simple read-only
  Weekly Grid page, unchanged): a new "Now" tab on `/admin/timetable` and
  `/dean/timetable` (added alongside Build Timetable/Weekly Grid/Shifts;
  Build Timetable stays the default-selected tab, unchanged) shows what's
  currently in progress and what's next, with a quick-select
  (Now/Morning shift/Afternoon shift/Full week) plus Class/Lecturer/Room/
  Campus/Day filters, and an Export Excel button.
  - **Pure logic in `lib/timetable-now.ts`** (DB-free, unit-tested, same
    spirit as `lib/timetable-conflicts.ts`/`lib/timetable-days.ts`):
    `getCurrentDayAndTime` reads the SERVER's own local clock (this app
    has no per-user/institution timezone setting anywhere else — same
    simplicity as everywhere `startTime`/`endTime` plain "HH:MM" strings
    are already handled). `classifyForNow(candidates, now)` splits
    today's matching slots into `inProgress` (half-open
    `start <= now < end`) and `next` (later today, soonest first); if
    today has neither, it walks FORWARD up to 7 days to the nearest day
    with any candidate at all — `TimetableSlot` has no real date, only a
    recurring day-of-week, so wrapping all the way to "next {today's own
    weekday}" (offset 7) for a class that only ever meets on that one day
    is the correct nearest occurrence, not a backward reach; a closer day
    within the week always wins over that wrap. `shiftsForPeriod(shifts,
    period)` splits Shift records into morning (`startTime < 12:00`) /
    afternoon (`>= 12:00`) purely by clock time, since Shift has no
    explicit AM/PM tag and the quick button isn't scoped to one class's
    studyMode. `matchesAnyShiftRange(startTime, ranges)` checks a
    session's start against EACH matching shift's own `[start, end)`
    range individually — deliberately NOT one collapsed min-to-max span,
    so a gap between two non-contiguous shifts (e.g. 08:00-10:00 and
    10:30-12:00) is never wrongly counted as "morning." `ALL_DAYS_ORDER`
    (the Sat-first fallback day list) moved from a local const in
    `weekly-grid.tsx` into `lib/timetable-days.ts` as a shared export,
    deduplicating the two copies.
  - **Server-side resolution, not client-side hiding — but no extra DB
    round trip either**: `admin/timetable/panel.tsx`'s `resolveNowView`
    runs the classification ENTIRELY server-side, in-memory, against the
    SAME already-fetched `slots` list `getTimetablePanelData` already
    scoped through dean_departments + the Class/Lecturer/Room/Campus/
    Semester filters — the day/quick narrowing itself never touches
    Prisma again, and the client never receives unfiltered data to hide
    client-side. This deliberately does NOT push a `dayOfWeek` filter
    into `buildTimetableWhere`/`TimetableFilters` (both untouched) — doing
    it in-memory in the Server Component instead is what keeps the new
    `quick`/`dayOfWeek` search params from silently affecting the
    pre-existing Weekly Grid tab, which reads the exact same `slots` prop
    but never looks at those two params.
  - **Reused, not duplicated, scope/semester resolution**:
    `admin/timetable/queries.ts` gained `resolveTimetableScope` (the
    isDean/departmentIds/scope/assignmentWhere/classWhere branch, extracted
    out of `getTimetablePanelData` as a behavior-preserving refactor — the
    same `queries.test.ts` assertions on Prisma call shapes all still
    pass unchanged) and `resolveEffectiveSemesterId` (the
    `ALL_SEMESTERS_VALUE`/active-semester-default logic). Both are shared
    with the new `getSlotsForExport(userId, filters)`, used by
    `exportTimetable` — this is what guarantees the export can never
    disagree with the panel about what a given Dean/filter combination
    means.
  - **Export Excel** (`exportTimetable` in `admin/timetable/actions.ts`,
    gated on `timetable.view` — a read action, same permission the page
    itself already requires): re-resolves the exact quick mode + filters
    passed from the client (mirroring `resolveNowView`'s logic
    server-side again, this time via `getSlotsForExport` +
    `classifyForNow`/`shiftsForPeriod`/`matchesAnyShiftRange`) and builds
    an xlsx (Day/Start/End/Status/Course/Class/Lecturer/Room/Campus/
    Semester columns) via the same `xlsx` + base64 +
    `lib/download.ts`'s `downloadBase64` pattern Dean/Lecturer Reports
    already use. A snapshot at generation time, not a live document — it
    doesn't auto-refresh, matching the explicit spec this feature was
    built against. **Export PDF was deliberately NOT built in this
    pass** — this project had zero PDF-rendering dependency before this
    feature (only `xlsx` existed) and adding one (jsPDF, a headless-
    browser renderer, etc.) was explicitly deferred as its own decision
    rather than rushed in alongside everything else here; the Export
    Excel button ships alone for now.
  - **UI** (`admin/timetable/now-view-client.tsx`): a quick-select pill
    row (Now/Morning shift/Afternoon shift/Full week, `primary`-accented
    when selected — not the design mockup's navy/black, kept consistent
    with this app's existing indigo `primary` token used everywhere
    else) drives a `quick` URL param via the same `useUrlTableState`
    idiom as every other filter in this app. The Day `Select` is only
    enabled when `quick === "full"` (Now/Morning/Afternoon always mean
    TODAY, resolved server-side — a visible-but-disabled Day picker
    showing "Today" makes that explicit rather than just hiding the
    control). Class/Lecturer/Room/Campus filters are the SAME URL params
    the Weekly Grid tab already uses (shared/global, not per-tab) — no
    Semester picker was added to this view specifically; it silently
    follows the Weekly Grid tab's existing Semester filter (defaulting to
    the active semester), since the spec never asked for a Now-view-
    specific semester control. Session cards reuse the WeeklyGrid
    restyle's visual language (colored left-accent bar, room shown as a
    labelled `"{room.name} — {room.campus.name}"`, lecturer with a
    `User` icon) with one deliberate addition: a green left-accent bar +
    `NOW` badge specifically for in-progress sessions (green already
    being this app's established "active/published" semantic color),
    versus the usual `primary`-indigo bar + `NEXT` badge (or no badge at
    all under Morning/Afternoon/Full week, where "next" isn't a
    meaningful distinction) for everything else. The 3-dot Edit/Delete
    menu reuses the EXACT SAME `openEdit`/`onDeleteSlot` handlers (and
    therefore the exact same Add/Edit dialog) the Weekly Grid tab already
    has — no second edit flow was built. **Fields shown are exactly the
    real schema columns** (course, class, lecturer, room, campus,
    day/time) — the design mockups this feature was built from also
    showed a session "type" (Lecture/Seminar/Lab), a room "floor," a
    class "section" code, a free-text "topic" note, and a mobile "lunch
    interval" block; NONE of these exist anywhere in `TimetableSlot`/
    `Course`/`Room`'s actual columns (verified against schema.prisma
    before writing any UI), so none of them were fabricated into the
    display — matching this app's standing "render the data as it
    actually is" instruction. The design mockups' bottom-tab-bar mobile
    app shell was similarly NOT adopted — this app's real navigation
    shell (sidebar + top bar, per the UI & Design section above) was left
    untouched; only this tab's own content is responsive.
  - New tests: `lib/timetable-now.test.ts` (day/time mapping, in-progress/
    next classification, the forward-fallback including the "wraps to next
    week, never reaches backward" case, morning/afternoon shift-window
    splitting and the non-contiguous-gap case), `admin/timetable/
    queries.test.ts` gained `getSlotsForExport` coverage (ADMIN unscoped,
    DEAN scoped identically to the panel query, unassigned DEAN empty,
    semester defaulting/`"all"`), `admin/timetable/actions.test.ts` gained
    `exportTimetable` coverage (permission gate, all four quick modes
    producing the right rows via a real `XLSX.read` round-trip on the
    returned base64 rather than mocking `xlsx` itself, empty-result and
    unassigned-Dean header-only-sheet cases).
  - **Not visually verified end-to-end in a browser** — `now-view-
    client.tsx` depends on `next/navigation`'s router hooks
    (`useUrlTableState`), which need a real authenticated Next.js request
    to render; every route in this app is gated by `proxy.ts` except
    `/login`, and (same constraint hit during the earlier student-results-
    redesign phase) there was no test account available to log in with
    from this environment. The pure `SessionCard` visual (colors/badges/
    layout, no navigation hooks) WAS checked via a static render +
    screenshot and matches the WeeklyGrid restyle's visual language. The
    interactive shell — filters, quick-select pills, the Export button,
    URL state — needs a manual check in a real logged-in session before
    this is considered done.

Extension — Timetable "Now" view's quick-select is dynamic, generated
  from Shift records (branch `feature/timetable`): the fixed "Morning
  shift"/"Afternoon shift" buttons (a noon-split heuristic over Shift
  records, `lib/timetable-now.ts`'s old `shiftsForPeriod`) are replaced by
  one button per active Shift, labelled with that Shift's own `name` and a
  small time-range subtitle (e.g. "08:00–12:00") — `shiftsForPeriod` and
  its `ShiftPeriod` type were removed outright (dead code once nothing
  called them) rather than left alongside the new behavior.
  - **URL/state model**: `quick` (the same URL param as before) is now
    either `"now"`, `"full"`, or a Shift id — there's no fixed enum to
    validate a dynamic value against, so `panel.tsx`'s `resolveNowView`
    just looks the value up against the fetched `shifts` list; anything
    that isn't `"now"` and isn't a real (currently-active) Shift id
    — including a stale id from a since-deactivated Shift — falls back to
    `"full"`, the same graceful-fallback spirit `dayOfWeek`/other filters
    already use elsewhere in this app. `NowViewData` gained `activeShift`
    (the resolved Shift record, non-null only when `quick` matched one) so
    the header line can show `"{Day} · {Shift name} ({start}–{end})"`
    instead of the plain current-time line. `exportTimetable`
    (`admin/timetable/actions.ts`) mirrors this exactly — same lookup
    against `getShiftOptions()`, same fallback-to-full behavior — so the
    export can never disagree with what's on screen; its `TimetableExportParams.quick`
    schema field changed from a fixed `z.enum([...])` to `z.string().min(1)`
    for the same reason. The exported filename uses the Shift's own
    (sanitized) `name` instead of the id (`Timetable_Morning_Shift_
    2026-07-29.xlsx`, not `Timetable_ckabc123xyz_...`).
  - **Relevance filtering is a UI-only concern** (`now-view-client.tsx`),
    not a data-security one — clicking a shift button's session-matching
    logic (today + that Shift's time window) doesn't care whether the
    Shift "belongs" to the currently-filtered class, so this needed no
    server-side change: when the Class filter is active, the buttons shown
    narrow to that class's own `studyMode`'s Shifts only (a class with no
    `studyMode` set yet — nullable, legacy data — imposes no restriction,
    same fallback this app already uses everywhere else `studyMode` gates
    something); with no Class filter, every active Shift is offered,
    visually grouped under small "FT"/"PT" labels within the same pill row
    so it's clear which is which, rather than one undifferentiated list.
  - **Empty state**: when zero active Shifts exist at all (not just zero
    matching the current studyMode), a dashed-border prompt appears below
    the quick-select row ("No shift templates have been created yet — add
    one to get quick shift-based filters here.") with a "Go to Shifts"
    link. That link jumps to the Shifts tab ON THE SAME PAGE — the
    Timetable page's internal Tabs (Build/Grid/Now/Shifts) were converted
    from an uncontrolled `defaultValue="build"` to a controlled
    `value`/`onValueChange` pair (`timetable-client.tsx`'s own
    `activeTab` state, still defaulting to `"build"` — unchanged from
    before) specifically so `NowViewClient` could be handed an
    `onGoToShifts` callback that switches tabs programmatically; this
    Tabs instance still deliberately does NOT become URL-driven (no `tab=`
    query param) — that would be a larger, unrelated change to the
    established "this page's internal Tabs are local state, unlike the
    hub pages' `HubTabs`" convention documented above.
  - Updated tests: `lib/timetable-now.test.ts` lost the `shiftsForPeriod`
    describe block (dead code); `admin/timetable/actions.test.ts`'s
    `exportTimetable` suite replaced its 'morning'/'afternoon' cases with
    a real-Shift-id case, an "other shift" case (proving it's scoped to
    exactly the ONE picked Shift, not both), and an unrecognized-quick-
    value-falls-back-to-full-week case.
  - Not re-verified end-to-end in a browser for the same
    `next/navigation`-requires-a-real-authenticated-request reason as the
    original "Now" view — the new `ShiftButton` pill's pure visual styling
    (two-line name/time-range button, selected state, FT/PT grouping
    labels, the empty-state prompt) WAS checked via a static render +
    screenshot.

Fix — Timetable is ONE unified view, not tabs (branch `feature/timetable`):
  the separate "Weekly Grid" and "Now" tabs on `/admin/timetable` and
  `/dean/timetable` are gone — there is exactly one schedule view now,
  and "Now" (today, live, in-progress/next split) is simply its DEFAULT
  filter state on first load, not a distinct screen. The Timetable page's
  internal Tabs went from four (Build Timetable | Weekly Grid | Now |
  Shifts) to three: **Timetable** (the unified view — new default, tab
  value `"now"`), **Build Timetable**, **Shifts**. `activeTab`'s default
  changed from `"build"` to `"now"` for exactly this reason — landing on
  the page shows the live schedule immediately, no tab click needed.
  `components/timetable/weekly-grid.tsx` (the time-row/day-column grid
  component) was NOT touched or deleted — it's simply no longer rendered
  by admin/dean, only by Lecturer/Student's own unchanged read-only pages
  (see the "UI" bullet in the main Class Timetable business-rules entry
  above, updated to point here instead of re-describing a UI that no
  longer exists).
  - **Day is now a first-class, always-enabled filter dimension**, not a
    control gated behind picking "Full week" first. Previously the Day
    `Select` was `disabled` unless `quick === "full"`; now it's always
    interactive, and `resolveNowView` (`admin/timetable/panel.tsx`) treats
    an explicit `dayOfWeek` as always winning over "now"'s live/today-only
    semantics — picking a day shows that ENTIRE day's sessions in time
    order, no NOW/NEXT split, exactly like "Full week + that day" already
    did before this fix (that combination already existed; what's new is
    reaching it directly without the "Full week" detour). A picked Shift
    still composes on top: it now resolves against whichever day is in
    effect (the explicit Day filter, or today if none is set) rather than
    always hard-coding "today" — the one genuinely new piece of matching
    logic, mirrored identically in `exportTimetable`
    (`admin/timetable/actions.ts`) so export can't disagree with the
    screen. `getSlotsForExport`'s own scope/semester resolution was
    untouched by any of this — only the in-memory quick/day
    classification layered on top of its result changed.
  - **Reconciling "Now" with an explicit Day pick** needed one interaction
    rule, implemented client-side (`now-view-client.tsx`) rather than
    silently letting two selections fight: clicking "Now" always clears
    any Day filter (`selectNow`); picking a Day while "Now" is active
    flips `quick` to `"full"` in the SAME navigation (`selectDay`) — both
    via a NEW `setFilters(updates: Record<string,string>)` method added to
    `lib/use-url-table-state.ts` (`applyParams` was already capable of
    atomic multi-key updates internally; only `setFilter`, the single-key
    wrapper, was previously exposed). This is NOT cosmetic — two
    sequential `setFilter` calls in the same handler both build their
    `URLSearchParams` off the same pre-navigation snapshot, so the first
    update gets silently clobbered by the second (the exact bug already
    hit once before and reverted, in the Weekly Grid's old campus-narrows
    -room-filter attempt — see the Campus roadmap entry). A Shift button
    click does NOT clear the Day filter (it's meant to compose with it);
    "Full week" doesn't touch it either (unchanged pre-existing behavior).
  - **The Semester filter moved into the unified view** — it used to live
    ONLY inside the (now-deleted) Weekly Grid tab's own filter bar; since
    that tab is gone, `now-view-client.tsx` gained its own Semester
    `SearchableSelect` (same `ALL_SEMESTERS_VALUE`/active-default pattern,
    reusing the `semesters` prop `TimetablePanelData` already provided) so
    the control isn't lost. The Weekly Grid tab's campus-narrows-room-
    options behavior was carried over too (`roomsForFilter` in
    `now-view-client.tsx`), same reasoning as before — a large university
    can have identically-named rooms at different campuses.
  - `headerLabel` (the small status line above the session list) now
    distinguishes three cases instead of two: fallback-day, an active
    Shift (day + shift name + time range), "now" specifically (day +
    current time), and — the new case — a plain day pick with no shift
    (just the day name, no time, since a full-day list isn't "live" the
    way "now" is).
  - New tests: `admin/timetable/actions.test.ts` gained two
    `exportTimetable` cases (`"now"` + an explicit `dayOfWeek` falls back
    to the day-filtered list, not the in-progress/next split; a Shift id
    + an explicit `dayOfWeek` matches THAT day's window, not today's) —
    both mirror `resolveNowView`'s own logic, which itself has no separate
    unit test file (display-composition logic in a Server Component, same
    "only the underlying pure `lib/timetable-now.ts` functions are
    directly tested" precedent as before this fix). All pre-existing
    tests were re-run and needed no changes — the underlying
    `classifyForNow`/`matchesAnyShiftRange` pure functions are unchanged
    by this fix, only how `panel.tsx`/`actions.ts` combine them is.
  - Not re-verified end-to-end in a browser for the same
    `next/navigation`-requires-a-real-authenticated-request reason noted
    on the original "Now" view and its shift-button follow-up.

Post-Phase-7 addition — WhatsApp Notifications (branch
  `feature/whatsapp-notify`): best-effort, unofficial, entirely optional —
  see the dedicated "WhatsApp Notifications" section above for the full
  design/disclaimer; this entry is the changelog. Migration
  `20260729145607_whatsapp_notify` adds `Student.phoneNumber`/
  `Lecturer.phoneNumber` (nullable), `whatsapp_notification_logs`
  (outbox + delivery log, `WhatsAppEventType`/`WhatsAppNotificationStatus`
  enums), `whatsapp_settings` (single `id = "singleton"` row, seeded
  disabled/DISCONNECTED), and seeds `whatsapp.manage` granted to ADMIN
  only.
  - `lib/whatsapp-notify.ts`: `notifyResultsPublished`/
    `notifyLeaveNotice`/`notifyTimetableChange`, each fully
    try/catch-wrapped so they never throw — hooked into
    `publishAssessment`, `createDailyLogEntry` (LEAVE_NOTICE only), and
    all four timetable-slot mutations (`createTimetableSlot`/
    `updateTimetableSlot`/`deleteTimetableSlot`/`buildClassTimetable`)
    with zero changes to those actions' own success/failure behavior.
  - `whatsapp-service/`: standalone Node.js package (own
    `package.json`/deps — Baileys, plain `pg`, pino, qrcode-terminal),
    meant to run on a VPS via pm2 or systemd (see its `README.md`).
    Persists the WhatsApp Web session to disk (`SESSION_DIR`, default
    `./auth_session`, gitignored — equivalent to a live login) so a
    restart never needs the QR code re-scanned unless the session is
    genuinely logged out. Polls `whatsapp_notification_logs` for
    `PENDING` rows every `POLL_INTERVAL_MS` (default 5s, small batches,
    a 1.5s delay between individual sends to reduce ban-risk from
    burst-like sending), sends via `sock.sendMessage`, writes back
    `SENT`/`FAILED`. Writes a heartbeat + live `connectionStatus` into
    `whatsapp_settings` every `HEARTBEAT_INTERVAL_MS` (default 30s).
    Excluded from the root ESLint run (`whatsapp-service/**` in
    `eslint.config.mjs`) — it's plain Node, not part of this Next.js/
    React app, and the React-hooks rule false-positived on
    `useMultiFileAuthState` (a Baileys function, not a React hook) before
    this was added.
  - `/admin/whatsapp` (own `panel.tsx`/`actions.ts`/`whatsapp-client.tsx`,
    standalone nav entry like Campuses, not folded into a hub): on/off
    toggle, connection-status card with client-side staleness detection,
    paginated/filterable delivery log (status/event-type filters, search
    by recipient/phone, same table toolkit as Audit Logs — 25/page
    default), per-row Retry on FAILED rows. Gated on `whatsapp.manage`
    both at the admin-layout outer gate and again inside `panel.tsx`
    itself (there's no separate "view" key, so the specific check lives
    on the page, matching every Server Action's "check your own key"
    rule even though this one has no mutating action to enforce it via).
  - Phone number capture: student registration form gained an optional
    Phone field; since there was no general student-edit form before
    this (only create), a new minimal `updateStudentPhoneNumber` action +
    a small click-to-edit dialog on the Students table cover(s) existing
    students registered before the field existed — deliberately the ONLY
    editable field post-registration, not a general edit endpoint. The
    Lecturer create/edit form under Admin -> Users gained the same
    optional Phone field, stored on the Lecturer profile.
  - Tests: `lib/whatsapp-notify.test.ts` (enqueue logic, disabled-feature
    no-op, never-throws-on-DB-failure for all three notify functions),
    `admin/whatsapp/actions.test.ts` (permission gate, toggle, retry's
    FAILED-only guard), `admin/students/actions.test.ts` (new file —
    `updateStudentPhoneNumber` permission/validation/audit),
    `lecturer/assessments/[assessmentId]/actions.test.ts` (new file —
    `publishAssessment`'s DRAFT guard + notify hook), plus
    `notifyTimetableChange` call assertions added to the existing
    `admin/timetable/actions.test.ts` and a LEAVE_NOTICE-only assertion
    added to `admin/daily-log/actions.test.ts`. `lib/permissions.test.ts`
    gained the `whatsapp.manage`-is-ADMIN-only parity test, same pattern
    as campus/room/shift.manage.

Business rule change — Build Timetable is drag-and-drop, not a form-based
  week submission (branch `feature/whatsapp-notify`, ported from a
  separate `sams-dragdrop-test` prototype): the "Build Timetable" tab's
  entire implementation was REPLACED — the old all-or-nothing whole-week
  submit flow (`buildClassTimetable`, its structured `{ok, violations}`
  result, the `TIMETABLE_WEEK_BUILT` audit entry, `buildTimetableSchema`/
  `buildTimetableSessionSchema`) is gone. In its place: pick a class,
  semester, and the class's one main room, then drag a course chip from a
  side list onto a Shift×Day grid cell to schedule it immediately; drag a
  placed session card to a different cell to move it; drop it on a trash
  zone to unschedule it. Built with `@dnd-kit/core`/`@dnd-kit/utilities`
  (new dependencies). Each drag action is ONE real, immediate write via
  the pre-existing single-slot actions — `createTimetableSlot`/
  `updateTimetableSlot`/`deleteTimetableSlot` — not a new bulk endpoint,
  so every drop still goes through the exact same conflict check
  (`findTimetableConflicts`), day-for-studyMode validation, per-slot
  audit log (`TIMETABLE_SLOT_CREATED`/`_UPDATED`/`_DELETED`), and
  best-effort WhatsApp notify hook (`notifyTimetableChange`) that already
  existed — nothing about those three actions' authorization or side
  effects changed, they only gained a return value (the created/updated
  slot) so the grid can reconcile its optimistic UI state (a temp id ->
  real id swap on create) without a second round-trip. A conflicting drop
  reverts optimistically and flashes the target cell red with a toast
  explaining why, rather than silently failing.
  - New read action `getClassScheduleSlots(classId, semesterId)`
    (`admin/timetable/actions.ts`, gated on `timetable.view`, dean-scoped
    via the same `classDeanWhere` pre-check idiom as everywhere else in
    this module) feeds the grid the class's already-placed sessions —
    decoupled from the "Now" view's own URL-driven Class/Lecturer/Room/
    Campus filters, since the builder has its own local class/semester
    picker.
  - The grid's rows are Shift templates for the selected class's
    studyMode (reusing `Shift` exactly as already designed — a pure
    client-side time-fill convenience, still no FK from `TimetableSlot`);
    a placed slot is mapped back to its row by whichever Shift window
    contains its `startTime` (or the closest one, if a manual time edit
    moved it outside every window). Columns are the studyMode's valid
    teaching days (`lib/timetable-days.ts`, unchanged). A class with no
    studyMode, no course assignments for the picked semester, or no
    Shifts for its studyMode each get their own explanary empty state
    (the last one links to the Shifts tab via the pre-existing
    `onGoToShifts` callback pattern already used by the "Now" view).
  - One room is picked ONCE for the whole class (same "a class normally
    uses one room all week" business rule as the old week builder) and
    applied to every new drop by default; clicking a placed card's room
    label opens an inline override for that one session only (shown with
    an "override" badge) — this reuses the schema's existing per-slot
    `roomId`, no new field. A placed card's time can also be edited
    inline (blur-to-save) for ad-hoc adjustments without reopening the
    old Add/Edit dialog.
  - The pre-existing single-slot Add/Edit dialog on the Timetable tab
    (for later one-off mid-semester adjustments) is completely unchanged
    — this replacement only affects the Build Timetable tab's own
    component, `build-timetable-client.tsx`.
  - Updated tests: `admin/timetable/actions.test.ts` — the whole
    `buildClassTimetable` describe block was removed and replaced with a
    `getClassScheduleSlots` suite (permission gate, ADMIN-unscoped vs.
    DEAN-scoped-via-classDeanWhere vs. out-of-scope-throws-CLASS_NOT_FOUND,
    matching the module's established scoping-test shape); the existing
    `createTimetableSlot`/`updateTimetableSlot` suites each gained one new
    case asserting the now-returned slot, alongside their pre-existing
    WhatsApp-notify assertions (both still pass — the notify hook was
    untouched by this change, only added a return value to the
    functions).
  - Not yet visually verified end-to-end in a browser for the same
    reason as the "Now" view before it — the drag grid needs a real
    authenticated session, which this environment can't obtain (no test
    account available). `tsc --noEmit`, the full Vitest suite (472
    passing), and ESLint on the timetable module were all run clean,
    and the dev server (port 3000) compiles and serves `/admin/timetable`
    without error.

New feature — Customizable WhatsApp notification templates (branch
  `feature/whatsapp-notify`): the three notify functions' hardcoded
  message strings are now editable per event type from a "Notification
  Templates" tab on `/admin/whatsapp`, instead of being fixed in code.
  - **Schema**: `WhatsAppMessageTemplate` (id, `eventType` unique —
    reuses the existing `WhatsAppEventType` enum, one row each for
    RESULTS_PUBLISHED/LEAVE_NOTICE/TIMETABLE_CHANGE, NOT a new "one per
    trigger" enum — there are only ever these three triggers today;
    `templateText`, `updatedBy` nullable FK to User with `onDelete:
    SetNull`, `updatedAt`). Migration
    `20260730010544_whatsapp_message_templates` both creates the table
    AND seeds one default row per event type with the EXACT text each
    trigger hardcoded before this existed (verified byte-for-byte against
    the pre-change `lib/whatsapp-notify.ts`), idempotent on `event_type`
    — so applying this migration changes zero outgoing message text on
    its own. Also seeds the new `notification.templates.manage`
    permission (ADMIN-only role_permissions grant), same idempotent
    guarded-INSERT pattern as every prior permission-seed migration.
  - **Permission split**: `notification.templates.manage` is deliberately
    a SEPARATE key from `whatsapp.manage` (both ADMIN-only by default) —
    the on/off switch + delivery log is a different concern from message
    wording, same "each independent concern gets its own key" reasoning
    as campus.manage/room.manage/shift.manage. Both `admin/layout.tsx`'s
    `ADMIN_SECTION_PERMISSIONS` and the `/admin/whatsapp` panel's own
    gate accept EITHER key (a future custom role could hold just one);
    `nav-items.ts`'s "WhatsApp" link likewise lists both as an any-of.
  - **Placeholders are code, not data**: `lib/whatsapp-templates.ts` (a
    pure module with NO `prisma` import, so it's safe to import from the
    client Templates UI too) exports `WHATSAPP_TEMPLATE_PLACEHOLDERS`
    (the known `{token}` set per event type — e.g. RESULTS_PUBLISHED
    gets `studentName`/`courseName`/`assessmentTitle`/`className`/
    `semesterName`/`mark`; LEAVE_NOTICE gets `recipientName`/`title`/
    `date`/`description`; TIMETABLE_CHANGE gets `studentName`/
    `className`/`changeSummary`), `DEFAULT_WHATSAPP_TEMPLATES` (the
    seeded text — deliberately doesn't use every available placeholder,
    e.g. `{mark}`/`{className}` are offered but not in the default
    wording), `findUnknownPlaceholders` (flags any `{token}` outside that
    event type's set — a real typo like `{studnetName}`, or one valid
    only for a different event type), and `fillTemplate` (plain
    substitution; a key with no entry in the vars map is left as literal
    text). LEAVE_NOTICE's original "omit the dash when there's no
    description" behavior is reproduced WITHOUT any conditional syntax in
    the template itself — the caller pre-composes `description` as either
    `""` or `" — <text>"` before filling, so `{title} ({date}){description}`
    stays a plain, unconditional substitution.
  - **`admin/whatsapp/actions.ts`**: `updateWhatsAppTemplate(eventType,
    text)` requires `notification.templates.manage`, rejects a blank
    template and any unknown placeholder (via `findUnknownPlaceholders`)
    BEFORE writing anything, upserts the row, calls
    `invalidateWhatsAppTemplateCache()` so the edit takes effect on this
    instance immediately rather than waiting out the cache TTL, and
    audits `WHATSAPP_TEMPLATE_UPDATED` with old/new `templateText`.
    `resetWhatsAppTemplate(eventType)` does the same upsert/invalidate/
    audit (`WHATSAPP_TEMPLATE_RESET`) with `DEFAULT_WHATSAPP_TEMPLATES[
    eventType]` — always valid by construction, so it skips the
    placeholder re-check.
  - **`lib/whatsapp-notify.ts`**: each notify function now calls a new
    `getEffectiveTemplate(eventType)` instead of building a literal
    string. This is BOTH the caching layer (an in-memory
    `Map<WhatsAppEventType, string>`, 60s TTL, same shape as
    `lib/permission-cache.ts` — fetched ONCE per notify call even when
    fanning out to many recipients, e.g. every student in a class, not
    once per recipient) AND the fallback-safety boundary requirement 5
    asks for: a stored template is only trusted if it's non-blank and
    passes `findUnknownPlaceholders` with zero results; anything else
    (a missing row, an empty string, a value that became invalid after
    being edited directly in the DB) falls back to
    `DEFAULT_WHATSAPP_TEMPLATES[eventType]` rather than ever sending a
    broken/literal `{typo}` string. `notifyResultsPublished` was extended
    to select `class`/`semester` off the assignment and `mark`/
    `attendanceStatus` off each result (formatted as the raw mark, or
    "Absent"/"Exempt"/"—") so `{className}`/`{semesterName}`/`{mark}` have
    real values to fill even though the default template doesn't use
    them yet; `notifyTimetableChange` gained one extra `class.findUnique`
    lookup (run in parallel via `Promise.all` alongside the student list
    and the template fetch) to support `{className}`.
  - **Admin UI** (`admin/whatsapp/templates-client.tsx`, a new
    `TemplatesClient` rendered from a second `TabsContent` added to the
    existing `whatsapp-client.tsx`, which also gained a `Tabs` wrapper —
    "Delivery Log" is now the first tab, "Notification Templates" the
    second): one card per event type (fixed display order, not derived
    from which DB rows happen to exist) showing a "Default" badge when
    unedited, a "last edited by X on Y" line once it's been touched,
    clickable placeholder chips that append `{token}` to the textarea, a
    live preview (sample data per event type, computed client-side via
    the same pure `fillTemplate`), an inline "Unknown placeholder(s): …"
    warning that disables Save, and Save/Reset buttons. Read-only for a
    user without `notification.templates.manage` (textarea disabled,
    Save/Reset hidden entirely) rather than hiding the tab outright —
    matches Campus/Room/Shift's existing hide-the-controls-not-the-view
    split. Each card is keyed on `${eventType}:${currentTemplateText}` so
    a save/reset (which triggers `router.refresh()`) remounts it with the
    fresh server value as its new local state, rather than needing a
    manual effect-based re-sync.
  - Tests: `lib/whatsapp-templates.test.ts` (new — placeholder
    validation including the cross-event-type and de-dup cases,
    `fillTemplate` substitution including the LEAVE_NOTICE conditional-
    dash reproduction, every seeded default validates clean against its
    own event type), `admin/whatsapp/actions.test.ts` gained
    `updateWhatsAppTemplate`/`resetWhatsAppTemplate` suites (permission
    gate, empty-template rejection, unknown/cross-event-type placeholder
    rejection, trim-before-save, audit payloads), `lib/whatsapp-
    notify.test.ts` extended with template-specific cases (a custom DB
    template is used verbatim, an unknown-placeholder or blank stored
    template falls back to default) and its existing mocks/fixtures
    updated for the new `class`/`semester`/`mark` fields and the
    `whatsAppMessageTemplate`/`class.findUnique` lookups (each describe
    block now calls `invalidateWhatsAppTemplateCache()` in `beforeEach`
    so the module-level cache can't leak a stale template between
    tests), `lib/permissions.test.ts` gained the
    `notification.templates.manage`-is-ADMIN-only parity test, same
    pattern as whatsapp.manage/campus/room/shift.manage.

New feature — Workload Excel import + sequential auto-timetable generation
  (branch `feature/auto-timetable`): see the dedicated "Workload Excel
  import + auto-timetable generation" section above for the full
  design/business rules; this entry is the changelog. Two new,
  independent permission keys, `workload.import` and `timetable.generate`
  (migration `20260804000100_auto_timetable_permissions`, seeded to both
  ADMIN and DEAN — same WHAT/WHERE split as `timetable.manage`, dean scope
  applied via `assignmentDeanWhere`/`classDeanWhere`, re-derived from the
  caller's role every call, same idiom as every other dean-scoped
  feature). `LecturerCourseAssignment` gains a nullable `creditHours`
  `Decimal(4,2)` (migration `20260804000000_workload_credit_hours`,
  additive, no backfill — every pre-existing assignment simply has it
  unset and is therefore ineligible for auto-generation).
  - `lib/auto-timetable.ts` (new, pure, DB-free, unit-tested in
    `lib/auto-timetable.test.ts` — 18 cases covering shift-combo picking,
    the spacing rule and its fallback, hard-conflict never-force-place
    behavior, PT/FT day+shift scoping, and the sequential odd-number
    ordering helper): `findClosestShiftCombo` (existing-Shifts-only
    session-length picking), `generateTimetableForBatch` (the two-pass
    day-placement algorithm, reusing `findTimetableConflicts` from
    `lib/timetable-conflicts.ts` as its ONLY conflict check — no new
    conflict logic was written), `sequentialOddSemesterNumbers`.
  - `admin/workload-import/` (Step 1): `schema.ts`/`actions.ts`
    (`downloadWorkloadImportTemplate`/`previewWorkloadImport`/
    `confirmWorkloadImport`, the last creating assignments +
    auto-enrolling exactly like `createAssignment`/
    `bulkCreateAssignments`, audited as `WORKLOAD_IMPORTED`),
    `generator-data.ts` (unscoped room/shift reference data for the
    generator's setup step, same "no department affiliation in the
    schema" reasoning as Campus/Room/Shift elsewhere), `panel.tsx`/
    `page.tsx`, and `workload-import-client.tsx` (wraps the existing
    generic `BulkImportDialog` — no changes needed to that shared
    component, since ERROR/ALREADY_EXISTS already covered the new
    "lecturer conflict vs. same-lecturer no-op" distinction — with a
    custom `renderConfirmResult` for the Done/Continue success dialog).
  - `admin/auto-timetable/` (Step 2, no standalone nav entry — only ever
    reached from Step 1's own success dialog): `queries.ts`
    (`getClassMainRoomId`, the majority-of-existing-sessions heuristic
    reused as-is from the drag-and-drop Build Timetable's own room
    prefill logic), `schema.ts`, `actions.ts`
    (`previewAutoTimetableBatch` — a pure read, re-verifies every
    assignment against the DB and the caller's dean scope rather than
    trusting the client's copy of creditHours/names/studyMode;
    `confirmAutoTimetableBatch` — one transactional `createMany`,
    re-validated against fresh conflict candidates immediately before
    writing, audited as one `AUTO_TIMETABLE_GENERATED` entry per
    confirmed level, triggering the existing `notifyTimetableChange` hook
    once per affected class), and
    `auto-timetable-generator-client.tsx` (the results-screen UI: three
    sections — Scheduled normally / Scheduled with spacing fallback /
    Unscheduled — a per-class room picker, an optional per-assignment
    shift-override control, and the level-by-level Confirm-then-next-odd-
    level state machine that never offers a later level before the
    current one is confirmed).
  - `/dean/workload-import` mirrors `/admin/workload-import` by importing
    the exact same `WorkloadImportPanel` (one implementation, two routes
    — same pattern as Daily Log/Timetable); `DEAN_SECTION_PERMISSIONS` and
    `ADMIN_SECTION_PERMISSIONS` both gained the two new keys, and
    `nav-items.ts` gained one "Workload Import" link per section pointing
    at each route.
  - Zero changes to the manual "Add Assignment"/"Bulk Assign" forms
    (`admin/assignments/`) or the drag-and-drop Build Timetable grid
    (`admin/timetable/build-timetable-client.tsx`) — both remain the
    unchanged fallback path for anything this workflow doesn't fully
    handle, per the explicit requirement that this feature never weakens
    or bypasses the one-lecturer-per-course+class+semester constraint,
    dean faculty-scoping, the permission engine, or existing WhatsApp
    triggers.
  - Tests: `lib/auto-timetable.test.ts` (18 cases, see above),
    `admin/workload-import/actions.test.ts` (15 cases — permission gates,
    every preview validation branch including the lecturer-conflict-vs-
    already-exists distinction, dean-scoped class resolution, confirm's
    race-safety re-check, dean-scope re-verification at confirm time,
    audit payload), `admin/auto-timetable/actions.test.ts` (14 cases —
    permission gates, dean scoping via `assignmentDeanWhere`, out-of-
    scope/wrong-level assignments reported not dropped, never trusting
    client-supplied creditHours, race-conflict skip at confirm time,
    audit payload, exactly-one-notification-per-class). `lib/
    permissions.test.ts`'s DEAN exact-grant-list pin updated to include
    the two new keys (ADMIN has no such exact-list pin, only
    `arrayContaining` checks, so it needed no change).
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log; `tsc
    --noEmit`, ESLint, and the full Vitest suite (541 passing) were all
    run clean.

Business rule change — Room assignment moves to class registration
  (branch `feature/class-room-assignment`, built on top of
  `feature/auto-timetable`): a class's default room is now set ONCE, at
  class create/edit time (Academic Structure > Classes), instead of being
  picked every time someone builds or auto-generates its timetable. See
  the "Class Timetable" business rule's "Room is a class-registration
  property" bullet above for the current-state description; this entry is
  the migration/changelog.
  - **Schema**: `Class.roomId` (nullable FK to `Room`, `ON DELETE SET
    NULL`, migration `20260805000000_class_room`) — nullable so a class
    can exist before its room is finalized, required only at
    build/generate time (validated there, never at class create/update).
    `Room` gained the inverse `defaultForClasses Class[]` relation
    (distinct from its existing `timetableSlots` — a per-slot booking —
    since a class's default room and a specific already-placed session's
    room are different concepts that happen to often coincide).
  - **Backfill**: the same migration includes a data-only `UPDATE …
    FROM (SELECT … GROUP BY … HAVING COUNT(DISTINCT room_id) = 1)` that
    sets `Class.roomId` ONLY for classes whose existing `TimetableSlot`
    rows all already use exactly one room — the same "a class normally
    keeps one room for its whole week" fact the drag-and-drop Build
    Timetable's old per-session majority-room prefill was already relying
    on, just promoted to a real stored column instead of being
    recomputed live every time. A class with NO existing sessions, or
    with sessions spanning MORE than one room (`HAVING` excludes it), is
    deliberately left `NULL` — never guessed — for manual assignment.
    This migration could not be run against the live database from the
    development environment (no network access to the Neon instance) —
    it must be applied via `prisma migrate deploy` and its actual
    backfilled-vs-needs-manual counts confirmed directly against the real
    data before this is considered fully rolled out.
  - **Class form** (`admin/classes/`): `classSchema` gained an optional
    `roomId`; `composeClassData` (`actions.ts`) carries it straight
    through with no derivation logic (unlike batchCode) — it's a plain
    user choice, not computed. `classes-client.tsx`'s Add/Edit dialog
    gained a `SearchableSelect` Room picker (`"{room.name} — {campus.name}"`,
    same pattern as every other room picker in this app) and the Classes
    table gained a Room column (shows "Not set" when null). The dialog
    also gained deep-link support: an `editClassId` search param (threaded
    through `admin/structure/page.tsx` → `ClassesPanel` → `ClassesClient`)
    auto-opens that class's edit dialog on load, then strips the param —
    this is what lets the Timetable Builder's and the auto-timetable
    generator's "this class has no room" messages link directly into the
    right class's edit form instead of just naming it.
  - **Drag-and-drop Build Timetable** (`build-timetable-client.tsx`): the
    top-of-form `mainRoomId` `SearchableSelect` picker is GONE — the
    builder now reads `selectedClass.roomId`/`selectedClass.room` directly
    (added to `getTimetablePanelData`'s classes query via a new
    `getClassOptions` helper, `admin/timetable/queries.ts`, which
    `include`s `room: { include: { campus: true } }`). A class with a
    studyMode and course assignments but no room shows a blocking amber
    message ("This class has no room assigned — set one in Academic
    Structure > Classes first") with a link to
    `/admin/structure?tab=classes&editClassId=<id>`, in place of the grid
    — the grid section simply isn't rendered until a room exists. The
    per-session room OVERRIDE on a placed card (click to pick a different
    room for one exception) is byte-for-byte unchanged, just now compares
    against `classRoomId` instead of local picker state.
  - **Auto-timetable generator** (`admin/auto-timetable/`):
    `previewBatchSchema` lost its `classRooms` input entirely — the
    server resolves each assignment's room from its own
    `class.roomId`/`class.room` (added to `loadScopedAssignments`'s
    include). Classes with no room are collected into a new
    `classesWithoutRoom: {classId, className}[]` field on
    `PreviewBatchResult` and their assignments are excluded from
    scheduling — reported, never silently dropped, never blocking the
    OTHER classes in the same level's batch. The old majority-heuristic
    `getClassMainRoomId` (`admin/auto-timetable/queries.ts`) and its
    permission-gated wrapper `getClassMainRoomForGenerator` are deleted
    outright (dead code — superseded by the real stored column, not
    reimplemented). `CreatedAssignmentSummary` (`workload-import/
    actions.ts`) gained `classRoomId`/`classRoomLabel`, sourced from the
    workload import's own class lookup (`previewWorkloadImport`'s
    `classes` query gained a `room` include), so the generator UI knows
    upfront — before even calling Generate preview — which classes need a
    room set, without an extra round trip; `auto-timetable-generator-
    client.tsx` shows the same blocking-message-with-link pattern as Build
    Timetable, and a Room column was added to the "Assignments in this
    batch" table for visibility. `admin/workload-import/generator-data.ts`
    lost its now-unused `getRoomOptionsForGenerator` (the generator no
    longer needs a room reference list — it only reads `Class.roomId`, it
    never picks from a list).
  - Tests: `admin/classes/actions.test.ts` gained a roomId-passthrough
    case and both pre-existing exact-`data`-object assertions were
    updated to include `roomId: null`. `admin/workload-import/
    actions.test.ts` gained classRoomId/classRoomLabel coverage (carried
    through for a class with a room, null for one without).
    `admin/auto-timetable/actions.test.ts` was rewritten: the room-related
    describe block for the deleted `getClassMainRoomForGenerator` is gone,
    `previewAutoTimetableBatch`'s cases now assert the room comes from the
    assignment's `class.room`/`class.roomId` relation (never a client-
    supplied `classRooms` map) and that a class with `roomId: null` is
    reported via `classesWithoutRoom` and excluded from scheduling.
  - Not yet visually verified end-to-end in a browser (same
    `next/navigation`-requires-a-real-authenticated-request constraint as
    every other UI change in this log); `tsc --noEmit`, ESLint, and the
    full Vitest suite (542 passing) were all run clean.

Business rule change — Lecturer registration split from account creation,
  lecturer login switches to phone number (branch
  `feature/lecturer-registration`): mirrors the earlier Phase 3.1 student
  registration split exactly, applied to lecturers.
  - **Schema** (migrations `20260805010000_lecturer_registration_split`,
    `20260805020000_lecturer_full_name`): `Lecturer.userId` becomes
    nullable (a Lecturer row can exist with no login account — assignable
    to teach a course either way, since `LecturerCourseAssignment` never
    required an account); `User.email` becomes nullable (lecturer accounts
    generated via Lecturer Accounts have `email = null`, `username =`
    their phone number instead); `Lecturer.phoneNumber` (already existed
    for WhatsApp) gains a uniqueness constraint, since it now doubles as
    the login identifier — same role `Student.studentNo` plays;
    `Lecturer.fullName` (new, required, backfilled from the linked User at
    migration time for the 10 pre-existing lecturer profiles) is the
    canonical name field, independent of any User — necessary because
    `Lecturer.userId` going nullable means `lecturer.user.fullName` can no
    longer be relied on ANYWHERE, so this mirrors `Student.fullName`'s
    exact original reasoning; `Lecturer.departmentId` (new, nullable FK to
    `Department`) is a plain profile field — explicitly confirmed with the
    app owner before adding, since it's NOT a scoping mechanism
    (`dean_departments`/`lib/dean-scope.ts` is completely untouched by
    this — a lecturer's own department is unrelated to which faculties a
    DEAN oversees) — captured at registration and used to filter/batch the
    Lecturer Accounts page.
  - **Existing accounts investigated before any schema decision**: the
    live DB had 11 LECTURER-role users (10 active, 1 inactive, one with no
    Lecturer profile row at all — a pre-existing data anomaly, left
    untouched, unrelated to this feature), ALL still email-based, and
    ZERO with a `phoneNumber` set — so an immediate migration to phone
    login wasn't even possible without first collecting phone numbers.
    Asked the app owner directly rather than guessing: confirmed to leave
    all 11 existing accounts on email login PERMANENTLY — phone-based
    login applies only to accounts generated going forward via Lecturer
    Accounts. Nothing about how any existing lecturer authenticates
    changed.
  - **New "Lecturer Registration" page** (`admin/lecturers/`, hub at
    `/admin/lecturers`, tabs Lecturers | Lecturer Accounts — same
    self-referencing-tab pattern as `/admin/students`): a simple repeated-
    entry form (staff_no, full_name, phone_number — REQUIRED here, unlike
    the optional WhatsApp-only `Student.phoneNumber`, since it's this
    lecturer's future login identifier — title, department) creates ONLY
    the `Lecturer` row, no account. `registerLecturer`
    (`admin/lecturers/actions.ts`) reports which unique field conflicted
    (`STAFF_NO_TAKEN` vs `PHONE_NUMBER_TAKEN`) via the P2002 error's
    `meta.target`, since a lecturer row has two independent unique keys
    unlike a student's one. Two narrow single-field edit actions for
    fixing an already-registered lecturer (`updateLecturerPhoneNumber`,
    `updateLecturerDepartment`), same click-to-edit dialog pattern as the
    Student table's phone column.
  - **New "Lecturer Accounts" page** (`admin/lecturer-accounts/`, panel
    imported into the same hub's second tab): mirrors Student Accounts —
    a department picker (plus an "Unassigned" sentinel value for
    `departmentId: null`) drives a per-department lecturer list with
    status No phone / No account / Active / Locked, a bulk "Generate
    accounts for this department" (`generateAccountsForDepartment`, same
    hash-before-transaction + `BULK_TRANSACTION_OPTIONS` pattern as
    `generateAccountsForClass` — lecturers with no phone number are
    skipped and reported via `skippedNoPhone`, never failing the rest of
    the batch), and per-lecturer Generate account / Reset password
    (`generateAccountForLecturer` blocked by `NO_PHONE_NUMBER`/
    `ALREADY_HAS_ACCOUNT`; `resetLecturerPassword` blocked by
    `NO_ACCOUNT`). Every generated account sets `username = phoneNumber`,
    `email = null`, `fullName` copied from the Lecturer row, role
    LECTURER, temp password shown once (CSV download + print, explicitly
    labelled "logs in with phone number, not email"). Audited as
    `LECTURER_ACCOUNT_GENERATED`/`LECTURER_PASSWORD_RESET`. A SEPARATE,
    explicit "Send credentials" (per lecturer, and "Send all" / "Send to
    all eligible" for a batch) — reachable BOTH from the post-generation
    results dialog AND persistently from the main Lecturer Accounts table
    — WhatsApps the temp password via the `LECTURER_LOGIN_CREDENTIALS`
    template; never automatic on generation. The table entry point
    re-sends the SAME still-valid credential from the encrypted-at-rest
    `User.pendingCredential` (no reset needed). A sent password is
    flagged (`User.passwordSentAt`) so it can't be re-sent by accident
    (soft-blocked with a "Resend anyway" override, hard-blocked once the
    lecturer has changed it). See the WhatsApp Notifications section's
    "Lecturer login credentials" bullet.
  - **Lecturer bulk import moved off Users** (`admin/lecturers/
    bulk-import-actions.ts`, replacing the old lecturer path in
    `admin/users/bulk-import-actions.ts`, which is deleted): now creates
    ONLY Lecturer rows (staff_no, full_name, phone_number, department —
    department resolved by code or name, unmatched is a real ERROR not a
    silent skip), no User/account, mirroring Students import exactly —
    accounts are generated afterward from Lecturer Accounts, never by
    this import. Its preview logic is bespoke (not
    `lib/import/preview.ts`'s generic single-key `buildPreview`) since a
    lecturer row has TWO independent unique keys (staff_no, phone_number)
    that can each collide alone, same shape the old email-based lecturer
    import already needed for staff_no+email.
  - **Login form needed zero changes** — `app/login/actions.ts` already
    resolved by `username OR email` (case-insensitive), and a phone number
    never collides with the email-shaped pattern, so phone-based lecturer
    login "just worked" once `Lecturer.phoneNumber` started being used as
    `User.username`.
  - **Users page**: `createUser` now rejects role LECTURER outright
    (`INVALID_ROLE` — same as STUDENT) — the plain "Add user" form has no
    way to also create the required Lecturer profile row, and a bare
    LECTURER User with none would be a dead-end ghost account.
    `updateUser` now rejects editing ANY existing LECTURER row
    (`LECTURER_NOT_EDITED_HERE`) — the real risk this closes: a
    phone-based lecturer account has `email = null`, but this form's
    email field is required, so submitting it would silently overwrite
    that account's username with whatever email got typed, breaking their
    login. Existing LECTURER rows still list on the Users page and remain
    manageable for everything that doesn't touch email/username — Roles &
    permissions, Reset password, Deactivate/Reactivate — since none of
    those care how the account authenticates. The "Add user" role dropdown
    excludes LECTURER (`createRoleItems`); the role FILTER dropdown still
    offers it, since existing lecturer rows must stay findable. Removed
    entirely from this form: the staffNo/title/phoneNumber fields and the
    "Bulk import lecturers" button (moved to Lecturer Registration).
  - **Nav**: new standalone "Lecturers" link (`/admin/lecturers`,
    `GraduationCap` icon) alongside "Students", gated on `user.manage` —
    the SAME permission Users itself already uses for staff account
    management (no new permission key added; `user.manage`'s catalog
    description already said "...import lecturers" before this feature,
    since lecturer account management conceptually always lived under it,
    just in the wrong UI location).
  - **Every lecturer-name display across the app updated** for
    `Lecturer.userId`/`.user` going nullable — a large, mechanical ripple
    (assignments, semesters wizard, timetable — build/grid/now-view,
    daily log, workload import, auto-timetable, dean ownership transfer +
    reports, lecturer/student read-only timetable pages, WhatsApp leave-
    notice notify) all switched from reading `lecturer.user.fullName`
    to `lecturer.fullName` directly, and several lecturer PICKERS
    (Assignments, Semester wizard, Timetable filter, Daily Log "about a
    lecturer") were deliberately loosened from `where: { user: {
    deletedAt: null } }` (which silently excluded every accountless
    lecturer) to `where: { OR: [{ userId: null }, { user: { deletedAt:
    null } }] }` — an unregistered-for-login lecturer must still be
    assignable/pickable everywhere except contexts that generally require
    an active account to actually log in and do the work
    (**deliberately kept account-required**: Dean Ownership Transfer's
    "new lecturer" picker, gated additionally by a new
    `LECTURER_NO_ACCOUNT` check in `transferOwnership` — the target must
    be able to log in and immediately continue the assessment work).
  - Tests: new `admin/lecturers/actions.test.ts`,
    `admin/lecturers/bulk-import-actions.test.ts`,
    `admin/lecturer-accounts/actions.test.ts`; `admin/users/actions.test.ts`
    gained `createUser`/`updateUser` coverage (previously untested in this
    file) asserting the STUDENT/LECTURER rejection and the
    `LECTURER_NOT_EDITED_HERE` guard; every pre-existing test file with a
    `lecturer: { user: { fullName } }`-shaped fixture (assignments,
    semesters, timetable, workload-import, daily-log) was updated to the
    new flat `lecturer: { fullName }` shape. Full suite: 574 passing.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log; `tsc
    --noEmit`, ESLint, and the full Vitest suite were all run clean.

Business rule change — Simplified per-class workload Excel import (branch
  `main`): the multi-class Workload Excel import (see the "Workload Excel
  import + auto-timetable generation" business rule above) gained a
  simpler, primary alternative — pick ONE class first, then the Excel file
  only needs `course_code`/`course_name` (pre-filled from that class's own
  Course Plan) plus `lecturer`/`credit_hours` to fill in; no
  `semester`/`program`/`class` columns at all. `admin/workload-import/`
  now shows a Tabs UI: **"By Class (Recommended)"** (new, default tab —
  `class-schema.ts`, `class-actions.ts`, `class-workload-import-client.tsx`)
  and **"Bulk Import (Advanced)"** (the pre-existing multi-class flow,
  completely unchanged — `schema.ts`, `actions.ts`,
  `workload-import-client.tsx` — kept as the fallback for admins who
  prefer one file across many classes at once, per explicit instruction
  not to remove it).
  - **Class picker scoping** (`panel.tsx`'s `getWorkloadImportClasses`):
    dean-scoped (`classDeanWhere`), and further filtered to classes with a
    current semester level set AND at least one course actually planned
    at that exact level — a two-query "candidates, then filter by real
    plan rows at the class's OWN level" approach (Prisma can't express
    "coursePlans some where semesterNumber = this row's own
    currentSemesterNumber" as one relational filter), same shape as the
    Open Semester wizard's pre-existing `classesWithPlans` query. This is
    what guarantees the picker can never land on a class whose template
    would come back empty or blocked.
  - **No semester picker** — both the real academic-calendar Semester
    (defaults to whichever `Semester.isActive` is true; throws
    `NO_ACTIVE_SEMESTER` if none — same "defaults to the active semester"
    convention already used by the Assignments/Timetable/Reports pickers
    elsewhere in this app) and the course-plan level
    (`Class.currentSemesterNumber`) are resolved automatically from the
    one picked class, confirming the request's "current/target
    semesterNumber is read from that class automatically" — there was
    never a request for a separate semester control, so none was added.
  - **Template generation** (`downloadClassWorkloadTemplate`): one row per
    course in `ClassCoursePlan` at the class's current level,
    `course_code`/`course_name` pre-filled straight from the DB via a new
    `buildDataTemplateBase64` helper (`lib/import/template.ts`, generalizes
    the pre-existing `buildTemplateBase64` beyond its fixed 2-example-row
    shape to an arbitrary number of real pre-filled rows) — only
    `lecturer`/`credit_hours` are left blank. This is a structural
    guarantee, not just a validation one: since the template is generated
    exclusively from the real Course Plan and there is no free-text
    "class" column anywhere in this variant's file, a course outside that
    plan can never even appear as a row, let alone get imported.
  - **Preview** (`previewClassWorkloadImport`) re-validates anyway,
    defending against a hand-edited file: `course_code` is matched ONLY
    against courses in THIS class's plan at its current level (a code for
    a real course elsewhere in the system is exactly as invalid as an
    unknown one), lecturer matched by staff number or full name,
    `credit_hours` must be a positive number — same OK/DUPLICATE_IN_FILE/
    ALREADY_EXISTS/ERROR shape and the same
    lecturer-conflict-is-an-ERROR-never-silently-overwritten rule as the
    bulk variant, just scoped to one class+semester instead of parsed per
    row.
  - **Confirm** (`confirmClassWorkloadImport`) re-resolves the class (dean
    scope + current level) and the active semester fresh — never trusts
    anything round-tripped from the client, same defense-in-depth as every
    other confirm action in this app — assembles the full
    `WorkloadImportRow` shape from that resolved context plus each narrow
    row, and delegates to a new exported `finalizeWorkloadImport`
    (`actions.ts`) — the conflict-recheck-immediately-before-writing +
    one-transaction-create + auto-enroll + audit + summary-building tail
    that used to live only inside `confirmWorkloadImport`, extracted as a
    behavior-preserving refactor (`confirmWorkloadImport` itself is
    otherwise untouched, and its existing test suite passes unmodified)
    so both variants share exactly one creation code path — nothing about
    how an assignment actually gets created differs between them, only
    how each variant's input rows get built.
  - Success dialog: `ConfirmResultView` (`workload-import-client.tsx`) was
    exported and reused as-is by the new flow — `WorkloadImportConfirmResult`
    is identical regardless of which variant produced it, so "X new, Y
    skipped, Z errors," the created-assignments table, and the Done /
    "Continue to auto-generate timetable" buttons are unchanged, byte-for-
    byte the same experience either way.
  - Tests: new `class-actions.test.ts` (21 cases — template generation via
    a real `XLSX.read` round-trip on the returned base64 rather than
    mocking `xlsx` itself, same convention as the Timetable export tests;
    every preview validation branch including the
    real-course-but-wrong-class-plan case; dean scoping; confirm's
    row-assembly and delegation to a mocked `finalizeWorkloadImport`).
    Existing `actions.test.ts` (16 cases) re-run unmodified and still
    passes, confirming the extraction didn't change
    `confirmWorkloadImport`'s external behavior. Full suite: 598 passing.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log; `tsc
    --noEmit`, ESLint, and the full Vitest suite were all run clean.

Business rule change — Per-semester-level workload Excel import becomes
  the primary flow (branch `main`): revises the per-class workload import
  from the previous phase (kept, demoted to a secondary "By Class" tab)
  with a new PRIMARY selection step — pick one or more
  `Class.currentSemesterNumber` levels (e.g. 1 and 3 together) instead of
  a single class; every class currently at those levels gets pulled into
  ONE combined template. `admin/workload-import/` now shows THREE Tabs:
  **"By Semester (Recommended)"** (new, default —
  `semester-schema.ts`/`semester-actions.ts`/
  `semester-workload-import-client.tsx`), **"By Class"** (the previous
  phase's flow, unchanged, now the secondary "quick single-class fix"
  option), **"Bulk Import (Advanced)"** (the original multi-class flow,
  still completely untouched). All three continue to share ONE
  `finalizeWorkloadImport` helper (`actions.ts`) for the actual
  create/audit/summary work.
  - **Selection**: a `Checkbox` row, one per semester level that actually
    has at least one class with a course plan (`panel.tsx`'s
    `getSemesterNumberOptions` — a pure aggregation over the SAME
    already-filtered class list `getWorkloadImportClasses` builds for the
    "By Class" tab, computed with zero extra queries, and guaranteeing the
    two pickers can never disagree about which levels are usable).
  - **Template generation** (`downloadSemesterWorkloadTemplate`): resolves
    every class (dean-scoped) at one of the picked levels, then — critically
    — filters `ClassCoursePlan` rows to EXACTLY each class's OWN
    `currentSemesterNumber` (`getRelevantPlanRows`), not just "any plan row
    at one of the selected levels." This distinction is real: a class could
    have plan rows filed under a level other than its current one (the
    curriculum template recurs across 1..8), and if that other level
    happens to ALSO be selected in the same request, a naive "classId IN
    (...) AND semesterNumber IN (selected)" query would incorrectly pull
    that class's rows from the WRONG level into the template. Verified with
    a dedicated regression test. One row per (class, course) pair,
    `semester_level`/`class`/`course_code`/`course_name` all pre-filled
    from the DB — only `lecturer`/`credit_hours` blank.
  - **Preview** (`previewSemesterWorkloadImport`) re-validates against a
    freshly-resolved candidate set (same dean scope + picked levels): the
    `class` cell is matched only within that set; `course_code` is matched
    only against THAT SPECIFIC row's resolved class's own plan (keyed by
    `${classId}:${courseCode}`, never a bare course-code lookup) — a code
    that's real but belongs to a DIFFERENT selected class's plan is
    exactly as invalid as an unknown one, covered by its own regression
    test. Duplicate-in-file is keyed by `(classId, courseId)`; the
    one-lecturer-per-course+class+semester conflict check is unchanged in
    spirit, just re-scoped across every candidate class instead of one. A
    lecturer appearing across multiple courses/classes/levels in the same
    file is normal — handled by the same per-row create loop Bulk Assign
    already uses, nothing special-cased.
  - **Confirm** (`confirmSemesterWorkloadImport`) re-resolves the
    candidate class set fresh (defense in depth — never trusts anything
    round-tripped from the client) and SILENTLY DROPS any row whose class
    fell out of scope since preview, keeping the rest of the batch going
    (mirrors the original Bulk variant's own confirm behavior, not the
    single-class "throw if the one target disappeared" behavior of the By
    Class variant — appropriate here since a request can legitimately span
    many classes and losing one shouldn't sink the rest). Builds the full
    `WorkloadImportRow` per row from ITS OWN class's resolved room/
    studyMode and hands the whole batch to `finalizeWorkloadImport` in one
    transaction, exactly matching requirement 3's "creates/updates
    LecturerCourseAssignments across ALL the classes/semesters included in
    this one file, in one transaction."
  - **Success dialog enhancement**: `ConfirmResultView`
    (`workload-import-client.tsx`, shared by all three variants) now shows
    "across N classes / M semester levels" whenever a result's created
    assignments span more than one class — computed from
    `createdAssignments` itself (`classId`/`classCurrentSemesterNumber`),
    not a new dedicated field, so this is a free improvement for the Bulk
    variant too whenever IT happens to span multiple classes, not just new
    behavior gated to this phase's flow. "Continue to auto-generate
    timetable" is completely unchanged — selecting levels 1 and 3 here
    lines up directly with the generator's existing sequential odd-level
    order (confirm import → generate/confirm semester 1 → generate/confirm
    semester 3), satisfying requirement 5 with zero changes to
    `admin/auto-timetable/`.
  - Tests: new `semester-actions.test.ts` (23 cases — template generation
    via a real `XLSX.read` round-trip, including the
    stray-plan-row-at-a-different-selected-level regression; every preview
    validation branch including the real-course-but-wrong-class's-plan
    case and cross-class OK rows in one file; dean scoping; confirm's
    per-class row assembly, the out-of-scope-row-silently-dropped
    behavior, and delegation to a mocked `finalizeWorkloadImport`).
    `class-actions.test.ts` (21 cases, previous phase) and `actions.test.ts`
    (16 cases, original bulk flow) both re-run unmodified and still pass.
    Full suite: 621 passing.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log; `tsc
    --noEmit`, ESLint, and the full Vitest suite were all run clean.

Extension — Delete an unused lecturer registration (branch `main`): the
  Lecturer Registration table (`admin/lecturers/`) gained a per-row Delete
  action (`deleteLecturer`, `user.manage`, trash icon + `window.confirm`,
  same destructive-confirm pattern as `deleteTimetableSlot`). `Lecturer`
  has no `deletedAt` column (unlike almost every other reference entity in
  this app) — this is a genuine hard delete, deliberately narrow: blocked
  with `HAS_ACCOUNT` if the lecturer already has a login account (deleting
  the profile would strand that `User` row as a dead-end ghost account,
  the same scenario `createUser` already refuses to create) and with
  `HAS_ASSIGNMENTS` if they have any `LecturerCourseAssignment` (which has
  no `onDelete` cascade on `lecturerId` — the DB would reject it anyway;
  checked here first for a specific error instead of a raw FK violation).
  Meant for correcting a registration mistake right after entry, not as an
  offboarding tool — an active lecturer is deactivated via Users instead.
  Audited as `LECTURER_DELETED` with staffNo/fullName. New tests in
  `admin/lecturers/actions.test.ts` (permission gate, both guards, the
  happy-path delete+audit). Full suite: 625 passing.

Bug fix — Decimal serialization crash on the Timetable page (and a
  codebase-wide audit for the same class of bug): a live error, "Only
  plain objects can be passed to Client Components from Server
  Components. Decimal objects are not supported," crashed
  `admin/timetable/panel.tsx` at `<TimetableClient {...data} />`. Root
  cause: `LecturerCourseAssignment.creditHours` (a nullable `Decimal`,
  added during the workload-import phase) is a genuine scalar column, so
  Prisma's default `include: { ... }` behavior pulls it in on EVERY
  `lecturerCourseAssignment` query regardless of which relations are
  named — several call sites fetched it this way and then passed the raw
  row straight to a Client Component prop or returned it from a Server
  Action, both of which reject a non-plain `Decimal` instance. This
  codebase already had an established, if informal, convention for this
  exact problem — every OTHER Decimal field (`Assessment.maximumMarks`,
  `AssessmentResult.mark`) is converted with a bare `Number(...)` at the
  query site before ever reaching a client boundary — `creditHours` was
  simply added later and missed it. Fix: a new small shared helper,
  `lib/serialize.ts`'s `nullableDecimalToNumber(value)` (null-safe, since
  `creditHours` is nullable unlike the other two fields), applied via
  `.map(...)` immediately after every Prisma fetch whose result crosses a
  Server-to-Client boundary carrying a raw `LecturerCourseAssignment` (or
  anything nesting one) — not a fetch-time `select`/transform in Prisma
  itself, since several of these call sites still need the rest of the
  row's fields untouched. Every corresponding manually-declared client-
  side type (`AssignmentRow`, etc.) was updated from the Prisma-generated
  `creditHours: Decimal | null` to `Omit<LecturerCourseAssignment,
  "creditHours"> & { creditHours: number | null }` — types that were
  already inferred via `Awaited<ReturnType<typeof someQuery>>` needed no
  change, since the fix at the query site propagates automatically.
  Fixed sites, found via a full-codebase audit of every
  `lecturerCourseAssignment.findMany/findFirst/findUnique` call (not just
  the one reported screen, per the explicit request): `admin/timetable/
  queries.ts` (`getTimetableSlots` — the exact crash site — and
  `getAssignmentOptions`), `admin/assignments/panel.tsx` +
  `assignments-client.tsx`'s `AssignmentRow` type, `dean/transfers/
  panel.tsx` + `transfers-client.tsx`'s `AssignmentRow` type, `dean/
  reports/panel.tsx` + `reports-client.tsx`'s `AssignmentRow` type,
  `dean/reports/queries.ts`'s `getCourseReport` (its `assignment` field
  crosses to the client via the `fetchCourseReport`/`exportCourseReport`
  Server Actions), and `lecturer/reports/queries.ts`'s
  `getClassResultReport` (same pattern, via `lecturer/reports/
  actions.ts`). Audited and confirmed SAFE, no fix needed: `lib/auth.ts`,
  `lib/enrollment.ts`, `admin/semesters/panel.tsx`, every
  `lecturerCourseAssignment` read inside `admin/workload-import/*` and
  `admin/auto-timetable/actions.ts` (creditHours is either never returned
  to the client or already explicitly `Number(...)`-converted before
  crossing), `dean/reports/queries.ts`'s `getClassReport` (already builds
  a plain object excluding creditHours), and `student/queries.ts`'s
  `getStudentCourseDetail` (the raw assignment is used only to read
  `.id` server-side, never returned). The single-slot
  `createTimetableSlot`/`updateTimetableSlot`/`deleteTimetableSlot`
  actions were checked too — they return the plain `TimetableSlot` row
  itself (no `include`, no `creditHours` column on that model), so
  needed no change. Separately re-verified the other three Decimal
  fields (`maximumMarks`, `mark`, `ResultCorrection.oldMark`/`newMark`)
  are still converted everywhere they cross a client boundary — all
  already were; `ResultCorrection` itself is write-only (created but
  never read back/displayed anywhere), so its Decimal columns were never
  at risk. New `lib/serialize.test.ts` pins the null-safety and,
  specifically, that fractional precision survives the conversion (2.5
  in, 2.5 out — not 2 or 2.50000001, the exact concern raised with this
  fix). Full suite: 629 passing.

Extension — Persistent re-entry point for auto-timetable generation
  (branch `main`): the workload-import success dialog's "Continue to
  auto-generate timetable" button only ever appears immediately after a
  fresh Excel confirm — `createdAssignments` is local client state, not
  persisted, so the button is gone after a page reload, a closed tab, or
  simply navigating away before clicking it. `admin/workload-import/
  actions.ts` gained `getPendingAutoTimetableAssignments(userId)`: every
  `LecturerCourseAssignment` with `creditHours` set (the workload-import
  eligibility marker) and zero `TimetableSlot` rows yet
  (`timetableSlots: { none: {} }`), dean-scoped via the same
  `assignmentDeanWhere` idiom as every other dean-scoped query in this
  module — built into the exact same `CreatedAssignmentSummary` shape the
  success dialog already produces, so it feeds the identical
  `AutoTimetableGeneratorClient` with no new prop shape or behavior
  differences. Surfaced as a new `PendingAutoGenerateCard`
  (`admin/workload-import/pending-auto-generate-card.tsx`), rendered by
  `WorkloadImportPanel` above the existing Tabs (so it's visible
  regardless of which import tab is active, and survives tab-switching
  since it holds its own `generating` state) whenever `timetable.generate`
  is held and at least one such assignment exists — "N assignment(s) not
  yet scheduled, across semester level(s) X, Y — Generate timetable".
  Clicking it opens the SAME sequential generator flow as the success
  dialog, byte-for-byte (the eligibility rule this counts/highlights
  against was odd-only at the time this card was built; see the "Fix —
  eligibility now follows the active academic semester's parity" entry
  below for the correction). `confirmAutoTimetableBatch`
  (`admin/auto-timetable/actions.ts`) gained a `revalidatePath("/dean/
  workload-import")` alongside its pre-existing `/admin/workload-import`
  call, so the pending count refreshes on both routes after confirming —
  it was previously only revalidating the admin path. New tests in
  `admin/workload-import/actions.test.ts` (query shape — creditHours set
  + zero slots, dean scoping, the CreatedAssignmentSummary field mapping,
  null classRoomLabel when the class has no room). Full suite: 633
  passing.

Fix — eligibility now follows the active academic semester's parity, not a
  hardcoded "odd only" (branch `main`): the auto-timetable generator's
  ordering rule was too rigid — it always started from the lowest ODD
  `Class.currentSemesterNumber` present, unconditionally, which silently
  blocked a legitimate case: when the active academic-calendar Semester is
  actually Semester 2 (even-level classes are what's mid-cycle), the
  odd-only rule offered nothing to generate at all for those classes. See
  the "Workload Excel import + auto-timetable generation" business rule's
  Step 2 bullet above for the corrected description — this entry is the
  changelog.
  - `lib/auto-timetable.ts`: `sequentialOddSemesterNumbers` (hardcoded
    odd-only) replaced by `parityForAcademicSemesterNumber(activeAcademic
    SemesterNumber)` (academic Semester 1 -> `"ODD"`, 2 -> `"EVEN"`, null
    when there's no active Semester or its `semesterNumber` hasn't been
    set) and `classifySemesterNumbersByEligibility(classSemesterNumbers,
    activeAcademicSemesterNumber)`, which returns BOTH the ascending
    `eligible` levels (what used to be the whole result) AND the ascending
    `ineligible` ones — present but the wrong parity right now, never
    silently dropped. `describeIneligibleLevels(ineligibleLevels,
    activeAcademicSemesterNumber)` builds the one shared explanation
    string both the generator and the pending card show (e.g. "These
    assignments are for odd-level classes, which are scheduled during
    Semester 1 — they'll become available for generation once Semester 1
    is active again"; a distinct message when parity can't be determined
    at all).
  - A new `getActiveAcademicSemesterNumber()` (`admin/workload-import/
    generator-data.ts`) resolves the ONE currently-`isActive` Semester's
    own `semesterNumber` field once per page load (not per
    assignment/group — this is a single institution-wide fact, since the
    Open Semester wizard always advances every class in lockstep with
    opening a real Semester) and is threaded down as a new
    `activeAcademicSemesterNumber` prop through `WorkloadImportPanel` ->
    `WorkloadImportTabsClient` -> all three import tabs' own "Continue to
    auto-generate timetable" flow AND the persistent `PendingAutoGenerate
    Card` -> `AutoTimetableGeneratorClient` — every entry point into the
    generator now agrees on the same eligibility fact, computed once.
  - `AutoTimetableGeneratorClient`'s internal `buildGroups` now calls
    `classifySemesterNumbersByEligibility` instead of the old odd-only
    function; its `SemesterGroup.evenLevelAssignments` field (always
    "even", by the old hardcoded assumption) became the generic
    `ineligibleLevels`/`ineligibleAssignments`, shown via
    `describeIneligibleLevels` both in the per-group informational banner
    (shown once, at the start of the flow) and in the "nothing eligible at
    all" fallback screen — which previously always said "No classes at an
    odd semester level were found," a misleading message in the Semester-
    2-active case since it implied nothing existed at all rather than
    "these exist, but not yet."
  - `PendingAutoGenerateCard` (the persistent re-entry point added in the
    previous phase) now splits `pendingAssignments` into eligible/
    ineligible via the same shared classifier before rendering: the
    headline "N assignment(s) not yet scheduled" count and levels list
    only ever include ELIGIBLE ones (fixing a real overcount — it
    previously showed every pending assignment's level regardless of
    whether it could actually be generated right now), and a separate
    amber note reports the ineligible ones with the identical
    `describeIneligibleLevels` explanation the generator itself shows —
    never silently absorbed into the headline count, never silently
    hidden. The "Generate timetable" button only appears when there's at
    least one eligible assignment; the informational note appears
    independently whenever any ineligible ones exist, even if the
    eligible count is zero.
  - No server-side change to `previewAutoTimetableBatch`/
    `confirmAutoTimetableBatch` (`admin/auto-timetable/actions.ts`) — same
    as before this fix, they schedule whatever `semesterNumber` they're
    asked for with no parity check of their own; eligibility was always a
    client-side WORKFLOW restriction (which levels the generator UI
    offers), not a security/academic-integrity boundary, and the
    drag-and-drop Build Timetable/manual Add Assignment remain the
    unrestricted fallback for any level regardless of the active
    semester's parity — unchanged by this fix, per the feature's original
    "never weakens or bypasses" requirement.
  - New tests: `lib/auto-timetable.test.ts` replaced its
    `sequentialOddSemesterNumbers` suite with
    `parityForAcademicSemesterNumber`/`classifySemesterNumbersByEligibility`/
    `describeIneligibleLevels` coverage (both parities, null-parity
    fallback, nulls in the input ignored either way). New
    `admin/workload-import/generator-data.test.ts` (didn't exist before
    this fix) covers `getActiveAcademicSemesterNumber`'s three cases (a
    real number, no active semester, an active semester with no number
    set — all correctly `null` except the first). Full suite: 645
    passing.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log.

Bug fix — auto-generate algorithm only tried ONE (shift, day) slot per
  session instead of the full cross-product, plus a grouped/session-
  labeled results redesign (branch `main`): a live run against real
  pending workload-import assignments showed EVERY session across EVERY
  class failing with the byte-for-byte identical reason ("No valid
  day/shift remains for Subax 3aad (11:00-12:30)").
  - **Root cause** (`lib/auto-timetable.ts`'s `generateTimetableForBatch`):
    `findClosestShiftCombo(creditHours, shiftsForMode)` picks ONE preferred
    shift (or small multiset of shifts) per session purely from the
    credit-hour target — a pure function with no awareness of scheduling
    conflicts. The OLD placement loop then only ever tried THAT preferred
    shift's own time across every valid day (`for (const shift of
    sessionShifts) { for (const day of validDays) { ...check conflicts...
    } }`) — it never tried a DIFFERENT shift template if the preferred
    one's capacity in that class's room was exhausted. Many classes
    commonly share a small pool of rooms, and many courses commonly land
    on the same "closest" shift for a common credit-hour value (e.g. every
    1-credit-hour course picks the same 1h shift) — so once that ONE
    (room, shift) pair's 5 valid FT days were used up by the first 5
    classes needing it, every subsequent class needing the identical
    shift failed identically, even though completely different shift
    templates in the very same room were sitting empty the whole time.
    Confirmed directly against the real dev DB with a throwaway read-only
    script reproducing the exact reported batch (20 pending assignments,
    5 classes × 8 sessions, all funneled onto one "Subax 3aad" shift by
    the closest-combo picker): the OLD algorithm produced 0 scheduled, 40
    unscheduled, ALL with the identical reason text — an exact match for
    the bug report.
  - **Fix**: placement now tries the FULL (shift × day) cross-product
    before giving up. A new `orderShiftsByPreference(preferred,
    shiftsForMode)` puts the credit-hour combo's preferred shift first
    (unchanged behavior when it's actually available) followed by every
    OTHER shift for the study mode; a new `findFirstOpenSlot(shiftOrder,
    validDays, usedDaysForAssignment, onlyUnusedDays, baseInput,
    candidates)` searches shift-then-day within that order. The existing
    two-pass spacing rule is preserved exactly, just widened: **Pass
    1** — every shift (preferred first) × only days NOT yet used by this
    assignment; **Pass 2** — only reached if pass 1 placed nothing
    anywhere — every shift × every valid day, including reused ones (this
    also fixes a latent secondary bug: pass 2 previously re-tried the
    SAME single shift/time on an already-used day, which is a guaranteed
    self-conflict by construction, making the old pass 2 a no-op in
    practice; trying a genuinely DIFFERENT shift on that day, as CLAUDE.md
    always said pass 2 should, now actually happens). Re-ran the same
    real-data script against the fixed algorithm: 40 scheduled normally,
    0 fallback, 0 unscheduled — every session placed, several correctly
    overflowing onto a different shift than the one originally preferred.
  - **Deliberate exception — explicit shift overrides stay strict**: an
    admin's per-assignment shift override (`shiftOverrideIds`, the
    generator's optional "shift override" control) is NOT subject to this
    fallback — it represents a deliberate, explicit choice, so silently
    substituting a different shift when the override is fully booked
    would contradict what was asked for. An overridden assignment that
    can't be placed at its exact chosen shift still lands in Unscheduled,
    with a reason naming the override specifically.
  - **No change to the hard conflict rules or the spacing rule's
    semantics** — same `findTimetableConflicts` function, same
    unused-days-first priority, same never-force-place guarantee. Only
    which (shift, day) PAIRS get attempted before giving up changed.
  - `ScheduledSession`/`UnscheduledItem` both gained `sessionNumber`/
    `sessionCount` (1-based position among an assignment's own sessions,
    and the total) — the data-side half of the UI fix below, and also
    what makes "session 2 of 2 unscheduled while session 1 of 2 scheduled"
    representable at all. `UnscheduledItem` also gained `classId` (it only
    had the display `className` string before), needed to group results
    by class reliably rather than by a possibly-non-unique name.
  - **Results UI redesign** (`admin/auto-timetable/
    auto-timetable-generator-client.tsx`): the flat, three-separate-tables
    layout (one row per session, course+lecturer repeated verbatim on
    every row with no indication two rows were the same course's two
    sessions) is replaced by a new pure grouping module,
    `lib/auto-timetable-results.ts`'s `groupGenerationResult`, and a
    genuinely restructured view:
    - A total summary bar at the very top of the whole report: "Scheduled
      normally (X) · Scheduled with spacing fallback (Y) · Unscheduled
      (Z)" across every class in the batch.
    - One collapsible `<details>` section PER CLASS (native, no new
      dependency), its `<summary>` showing the class name plus its own
      Normal/Fallback/Unscheduled count badges (zero-count badges hidden).
    - Inside each class, the SAME three sections again, scoped to that
      class: "Scheduled normally (X)", "Scheduled with spacing fallback
      (Y)", "Unscheduled (Z)" — never a flat repeated list.
    - Within "Scheduled normally"/"...fallback", sessions are grouped by
      their course+lecturer (one `LecturerCourseAssignment`); a
      multi-session assignment shows "Session 1 of 2" / "Session 2 of 2"
      labels instead of two visually-identical lines — the label is
      omitted entirely when `sessionCount === 1`, since there's nothing to
      disambiguate.
    - "Unscheduled" is grouped by REASON TEXT instead (per class, via
      `UnscheduledReasonGroup`) — the exact "deduplicated where the same
      reason applies to a clear group" fix: the explanation sentence is
      shown ONCE, followed by a compact list of every affected
      "CourseName — Lecturer (Session i of N)" underneath it, sorted
      most-affected-reason-first, instead of repeating the full sentence
      once per session.
  - New tests: `lib/auto-timetable.test.ts` — replaced the old
    single-shift hard-conflict test (which encoded the OLD buggy
    assumption that a fully-booked preferred shift meant nothing could be
    scheduled) with one proving the fix finds a DIFFERENT open shift, plus
    a new genuinely-exhaustive-conflict test (every shift blocked on every
    day) confirming Unscheduled still works when there's truly nothing
    left to try; a dedicated many-classes-one-room reproduction of the
    exact reported bug shape (6 classes sharing a room, same preferred
    shift — old behavior would strand the 6th, the fix schedules all 6);
    an explicit-override-never-falls-back test; a
    sessionNumber/sessionCount labeling test. New
    `lib/auto-timetable-results.test.ts` (11 cases — grouping by class
    then course/lecturer, session ordering, fallback note text, per-class
    and overall totals across multiple classes, reason deduplication and
    most-affected-first ordering, per-class reason scoping, an assignment
    split across both a scheduled and an unscheduled session appearing
    correctly in both places, the empty-result case). Full suite: 660
    passing.
  - Verified directly against the real dev DB with a temporary, read-only
    diagnostic script (not committed — deleted after use): reproduced the
    exact reported batch (20 pending assignments across 5 classes,
    Semester 1 active -> level 3 eligible) and confirmed OLD=0
    scheduled/40 unscheduled (identical reason, matching the bug report
    verbatim) vs. NEW=40 scheduled/0 unscheduled, with the grouped-results
    shape showing 8 sessions correctly attributed to each of the 5
    classes.

Business rule change — Period (Morning/Afternoon) dimension for FT classes
  and shifts, fixing cross-period auto-generate spillover (branch `main`):
  see the "Class Timetable" business rule's "Period (Morning/Afternoon) —
  FT-only" bullet above for the current-state description; this entry is
  the changelog.
  - **Schema**: new `Period` enum (`MORNING`/`AFTERNOON`), nullable
    `period` column added to both `Class` and `Shift` (migration
    `20260806155730_ft_period`, additive only — no backfill, per explicit
    instruction not to guess). PT rows keep `period = null` forever
    (app-enforced in `composeClassData`/the new `composeShiftData`, not a
    DB constraint) and are completely unaffected by every change below.
  - **Forms**: `admin/classes/schema.ts`/`classes-client.tsx` and
    `admin/timetable/shifts/schema.ts`/`shifts-client.tsx` each gained a
    Period picker that only renders (and is required, via a Zod `.refine`)
    when `studyMode === "FT"`; switching study mode away from FT clears
    any picked period via a `useEffect`, mirroring the existing
    Day-dropdown-narrows-on-assignment-change pattern. Both tables gained
    a Period column ("Not set" flagged in amber for an FT row still
    missing one). `Class.period` is NOT inherited at promotion — a new
    class row (the existing per-semester-level naming model) always
    starts with an explicit, un-prefilled Period pick.
  - **Algorithm fix** (`lib/auto-timetable.ts`): `generateTimetableForBatch`
    now filters `shiftsForMode` to `shift.period === assignment.period`
    whenever the assignment's `studyMode === "FT"`, computed once per
    assignment before shift-combo picking, override resolution, AND the
    day×shift placement search — so every downstream step (preferred-shift
    combo, `shiftOverrideIds` lookup, the pass-1/pass-2 spacing-fallback
    search) automatically respects the restriction with no separate check
    needed. PT assignments skip the filter entirely — `shiftsForMode` is
    used unfiltered, byte-for-byte the pre-existing behavior. This is the
    direct fix for the reported bug: generation was spilling a
    Morning-period class's overflow session onto a Galab (Afternoon)
    shift once every Subax shift/day combination for that room was
    booked out; now that session correctly lands in Unscheduled instead
    of crossing periods.
  - **Reporting, never guessing**: `previewAutoTimetableBatch`
    (`admin/auto-timetable/actions.ts`) gained a `classesWithoutPeriod`
    check (same shape and "report + exclude from scheduling" treatment as
    the pre-existing `classesWithoutRoom`) for an FT class with no period
    set yet; PT classes never appear here. `CreatedAssignmentSummary`
    (`admin/workload-import/actions.ts`) and `WorkloadImportRow`
    (`admin/workload-import/schema.ts`) both gained a `classPeriod` field,
    threaded through all three workload-import variants (bulk, by-class,
    by-semester) and `getPendingAutoTimetableAssignments`, so the
    generator client (`auto-timetable-generator-client.tsx`) can block
    generating for an unset-period FT class BEFORE even calling Generate
    preview — same UX as the room check — and, critically, so its
    shift-override picker filters to the assignment's own class period
    too (never offering a wrong-period override shift to pick in the
    first place, which would otherwise have been silently dropped from
    the schedule with no session created — an override id the algorithm's
    own period filter excludes from `shiftsForMode` simply fails to
    resolve).
  - **Migration data — reported, not guessed** (per explicit instruction):
    querying the live dev DB before this shipped found 9 existing FT
    classes (CEN26-CEN-FT, CMS26-CMS-4A/4B/4C/4D/4E-FT, CMS26-CMS-A-FT,
    CMS26-CMS-B-FT, ML26-CMS-A-FT) and 6 existing FT shifts (Subax
    1aad/2aad/3aad, Galab 1aad/2aad/3aad) all with `period = null` —
    none were auto-assigned; the app owner was asked to assign each one's
    period manually via the Classes/Shifts edit forms (the shift names
    already encode Subax=Morning/Galab=Afternoon, but this was reported
    for confirmation rather than silently inferred from the name).
  - Tests: `lib/auto-timetable.test.ts` gained a `period restriction
    (FT-only)` describe block (Morning-only-uses-Morning,
    Afternoon-only-uses-Afternoon, never-spills-to-the-other-period-even-
    when-fully-booked reproducing the reported bug, a many-classes
    -sharing-a-room case proving the BUG-1 cross-shift overflow fix still
    respects the period boundary, PT-completely-unaffected,
    no-period-set-yet-reports-the-standard-no-templates-reason); all
    pre-existing `ShiftTemplate`/`AssignmentToSchedule` fixtures updated
    with an explicit `period` field. `admin/classes/actions.test.ts` and
    `admin/timetable/shifts/actions.test.ts` gained
    required-for-FT/forced-null-for-PT coverage.
    `admin/auto-timetable/actions.test.ts` gained `classesWithoutPeriod`
    coverage (FT-with-no-period reported and excluded, PT never flagged,
    an FT assignment's shift search restricted to its class's own
    period). Full suite passing.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted on every other post-Phase-7 UI addition in this log; `tsc
    --noEmit`, ESLint, and the full Vitest suite were run clean.

Bug fix — Period filtering was missing from the MANUAL Timetable Builder
  (branch `main`): when Period was added, `lib/auto-timetable.ts`'s
  auto-generate algorithm was correctly restricted, but the manual tools
  — the drag-and-drop weekly builder (`build-timetable-client.tsx`) and
  the single-slot Add/Edit dialog (`timetable-client.tsx`) — have their
  OWN separate client-side shift-fetching/filtering logic (both derive
  `shiftsForClass` from the shared `shifts` prop themselves, never
  routing through `lib/auto-timetable.ts`) and had NOT been updated —
  both still filtered by `studyMode` alone, so an FT class's manual
  builder/picker showed every FT shift across BOTH periods. Confirmed via
  direct code inspection before fixing (not assumed): this was a real
  gap, not already-correct duplicate coverage.
  - `build-timetable-client.tsx`: `shiftsForClass` (the grid's ROWS) now
    additionally filters to `shift.period === selectedClass.period`
    whenever the class's studyMode is FT — a Morning-period class's grid
    only ever shows Subax rows, Afternoon only Galab; PT is untouched (no
    period filter applied at all, same as `lib/auto-timetable.ts`). A new
    `periodOk` gate (`studyMode !== "FT" || !!selectedClass.period`)
    blocks the course-chip list and grid from rendering at all for an FT
    class with no period set yet — same amber-block-with-a-link-to-
    Classes pattern already used for "no room assigned"/"no study mode
    set", not a variant treatment. The per-session room-override
    affordance on a placed card needed no change — it only ever offers a
    different ROOM, never a different shift/time via a picker (dropping a
    card onto a different grid row is how its shift/time changes, and
    every row is already period-filtered by construction); the free-typed
    inline time edit is unrelated to shift selection and was already
    unconstrained before Period existed.
  - `timetable-client.tsx` (single-slot dialog): the "Use a shift"
    picker's `shiftsForClass` gained the identical FT-period filter.
    Unlike the weekly builder, this dialog does NOT block opening/
    submitting for a period-less FT class — a shift pick has always been
    an optional convenience here (start/end time stays freely editable
    regardless), so the fix is scoped to the picker itself: its
    `emptyMessage` and a new inline amber note (shown only when the
    selected assignment's class is FT with no period) explain why the
    list is empty, with the same link to that class's edit page, without
    adding a new hard requirement beyond what already existed.
  - No server-side/query change was needed — `getAssignmentOptions`/
    `getClassOptions` (`admin/timetable/queries.ts`) already return the
    full `Class`/`Shift` rows (no restrictive `select`), so `period` was
    already present on both `assignments[].class.period` and
    `shifts[].period` once the Prisma client was regenerated for the
    Period migration; only the two client components' own filter
    predicates were missing the extra condition.
  - No new test file — this codebase has no client-component (`.tsx`)
    unit tests anywhere (confirmed via a repo-wide search before
    concluding this); `lib/auto-timetable.ts`'s own period-restriction
    tests (added when Period shipped) are unaffected and still cover the
    algorithm itself, which was already correct. `tsc --noEmit`, ESLint,
    and the full Vitest suite (674 passing, unchanged) were run clean —
    this fix touches no server-side logic Vitest exercises.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

New feature — Bulk update period for classes (branch `main`): see the
  "Class Timetable" business rule's "Bulk update period" bullet above for
  the current-state description; this entry is the changelog.
  - New `app/(app)/admin/classes/bulk-period-dialog.tsx` (`BulkPeriodDialog`)
    rendered from `classes-client.tsx` via a new "Bulk update period"
    button next to "Add class" — a two-step dialog (select -> confirm),
    matching the Checkbox-list-with-select-all pattern already used by
    Transfer Students, not a new UI idiom. No new query was needed to
    build the selection list: `ClassesPanel` already fetches every Class
    unfiltered for the main table, so the dialog just filters that
    existing prop client-side (`studyMode === "FT" && !deletedAt`, then
    the Program/Semester filters) — no server round trip until "Continue".
  - Two new Server Actions in `admin/classes/actions.ts`, both gated on
    `structure.manage` (no new permission key — this is plain Class
    management, same as `createClass`/`updateClass`):
    `previewBulkClassPeriodUpdate(classIds)` (read-only — resolves each
    id's current `period` AND whether it has any `TimetableSlot` yet, via
    `assignment.classId` — `TimetableSlot` has no direct `classId` column,
    only through its `LecturerCourseAssignment`) and
    `bulkUpdateClassPeriod({classIds, newPeriod})` (writes). Both
    re-verify `studyMode: "FT"` server-side independently — a non-FT id
    (the picker only ever offers FT, but this is the standard
    never-trust-the-client defense every bulk action in this app applies)
    is silently excluded, never an error, and `bulkUpdateClassPeriod`
    reports the excluded count as `skipped` rather than force-updating or
    silently miscounting. The write itself is a single `class.updateMany`
    — no `$transaction`/loop needed, since every selected row gets the
    identical new value with no per-row branching.
  - The "existing timetable" warning is informational only, exactly as
    requested — a class with `hasExistingSlots: true` is still fully
    included in the update; the dialog surfaces it, the server doesn't
    block on it. Changing `Class.period` was already decoupled from
    `TimetableSlot` before this feature (nothing in the schema links
    them), so this is a pure read-side check, not a new constraint.
  - Audited as `CLASS_PERIOD_BULK_UPDATED`: `oldValue.classes` (id/name/
    period as they were) and `newValue` (the new period + id/name per
    class) in one entry per bulk operation — matching the established
    one-summary-entry-per-batch-operation convention (BULK_ASSIGNED,
    WORKLOAD_IMPORTED, TIMETABLE_ROOMS_BULK_CREATED), not one row per
    class.
  - Tests: `admin/classes/actions.test.ts` gained both actions' coverage
    (permission gates, empty-input short-circuit, the
    current-period/hasExistingSlots preview shape, the FT-only re-check
    on both preview and confirm with the `skipped` count, the
    reject-when-nothing-eligible case, and the exact audit payload shape).
    No new client-component test — this codebase has no `.tsx` unit tests
    anywhere (same as every other client-only fix in this log). `tsc
    --noEmit`, ESLint, and the full Vitest suite (683 passing) were run
    clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

Redesign — Auto-generate preview is a multi-class overview with per-class
  fullscreen drag-and-drop review (branch `main`): the auto-timetable
  generator's results screen (previously a flat, one-level-at-a-time
  stepper ending in the "grouped, session-labeled results view" text
  list) is replaced by a genuine multi-class GRID overview, reusing the
  drag-and-drop weekly grid throughout rather than building three
  separate implementations.
  - **`components/timetable/schedule-grid.tsx`** (new) — the
    Shift-rows x Day-columns grid + drag-and-drop wiring extracted out of
    `build-timetable-client.tsx` into one shared, presentation-only
    component (`ScheduleGrid`), parameterized by `scale` ("full" |
    "compact") and `interactive` (boolean). It has no idea whether a drop
    writes to the DB or to local React state — callers supply plain
    `rows`/`sessions`/`chips` data and callbacks. `build-timetable-client.tsx`
    (the manual Timetable Builder) was refactored to render `ScheduleGrid`
    at full/interactive scale wired to the existing
    `createTimetableSlot`/`updateTimetableSlot`/`deleteTimetableSlot`/
    `getClassScheduleSlots` Server Actions — byte-for-byte the same
    behavior as before (optimistic updates, busy/error-flash states, room
    override, inline time/room edit), just reshaped through the shared
    component instead of its own bespoke DnD internals.
  - **`lib/auto-timetable-preview-state.ts`** (new, pure/DB-free, unit
    tested) — the local-editing model for the overview: `PreviewSession`/
    `PreviewChip`/`ClassPreviewState` plus `buildPreviewStateByClass`
    (reshapes a fresh `GenerationResult` into one editable state per
    class) and `scheduleChipInClass`/`moveSessionInClass`/
    `editSessionTimeInClass`/`editSessionRoomInClass`/
    `unscheduleSessionInClass` (each re-validates via the EXISTING
    `findTimetableConflicts` pure function — no new conflict algorithm —
    against both the class's own other sessions and every other class's
    currently-placed sessions in the same batch, so a manual edit can
    never silently introduce a room/lecturer/class clash). Nothing here
    writes to the DB; `flattenSessionsForCommit` is the only bridge back
    to `confirmAutoTimetableBatch`'s real `sessions` shape.
  - **`admin/auto-timetable/multi-class-overview.tsx`** (new) — shows
    EVERY class in the currently-selected semester-level batch at once,
    as a responsive card grid (1 column mobile, 2 at `md`, 3 at `xl`).
    Owns the editable `Map<classId, ClassPreviewState>` for the whole
    batch (seeded once from the server preview via
    `buildPreviewStateByClass`); a top summary bar totals
    scheduled/flagged/unscheduled across every class plus the "Build all"
    button, which flattens the CURRENT state (including any per-class
    fullscreen edits) and hands it to the caller — nothing is written
    until that click, same "confirm this semester" gate as before.
  - **`admin/auto-timetable/class-mini-card.tsx`** (new) — one card per
    class: name, a compact scheduled/flagged/unscheduled badge summary,
    and a MINI `ScheduleGrid` (`scale="compact"`, `interactive={false}`)
    — the exact same component the fullscreen modal uses, just smaller
    and read-only, so a spacing-fallback session renders with the
    identical amber-flag treatment at both scales. An expand icon in the
    card's top-right corner is the only way to edit that class.
  - **`admin/auto-timetable/class-fullscreen-modal.tsx`** (new) — a
    full-viewport (`fixed inset-0`) overlay rendering `ScheduleGrid` at
    full interactive scale, seeded with that ONE class's local preview
    state: drag a course chip from the unscheduled tray onto an open
    cell to schedule it, drag a placed session to move it, drop it on the
    trash zone to unschedule it, click a placed session's time/room to
    edit it inline — all backed by the pure preview-state functions above
    (never a Server Action). A rejected drop flashes the target cell red
    with a toast naming the conflict, mirroring the manual builder's own
    optimistic-with-revert convention, just synchronous/local instead of
    server-round-tripped. Closing the modal hands the final
    `ClassPreviewState` back to the overview, which folds it into the
    batch-wide map — this is what makes "closing fullscreen preserves the
    adjustments back in the overview" true with no extra plumbing.
  - **`admin/auto-timetable/auto-timetable-generator-client.tsx`**
    (rewritten) — the old forced one-level-at-a-time stepper
    (`groupIdx`/`levelIdx`, "next level only offered after this one is
    confirmed") is replaced by a free "Semester filter" `Select` at the
    top, flattened across every real Semester group into one list of
    (semester, level) options — picking one immediately fetches a preview
    for THAT level (an effect keyed on the selection, no separate
    "Generate preview" click needed) and renders `MultiClassOverview`.
    Room/period-missing-class banners, the ineligible-levels banner, and
    the "Assignments in this batch" table (with its per-assignment shift-
    override +/- control and manual "Regenerate preview" button for after
    tweaking one) are all unchanged in behavior, just re-scoped to
    whichever level the filter currently points at instead of a fixed
    step. A level already confirmed this session shows a simple "already
    confirmed" card instead of a stale/re-runnable grid — re-previewing a
    confirmed level would try to reschedule assignments that already have
    real `TimetableSlot` rows (their own just-written slots would show up
    as self-conflicts), so this is a deliberate guard, not a missing
    feature. `MultiClassOverview` is remounted (via a
    `${levelKey}:${previewVersion}` key) only on a genuinely fresh preview
    (initial load or "Regenerate preview"), never on confirm, so a build
    doesn't discard the just-committed view.
  - **Room reference data reintroduced for the generator**: the
    generator now also needs a room LIST (not just `Class.roomId`) for
    the fullscreen modal's per-session room-override control, mirroring
    the manual builder's own "different room for this session" escape
    hatch. `admin/timetable/queries.ts`'s `getRoomOptions` was exported
    (previously module-private) and reused — not duplicated — by a new
    `getRoomOptionsForGenerator` in `admin/workload-import/
    generator-data.ts`, fetched in `panel.tsx` alongside the existing
    shift list and threaded through the same prop chain
    (`WorkloadImportTabsClient` -> the three import-tab clients ->
    `PendingAutoGenerateCard` -> `AutoTimetableGeneratorClient`).
  - **`CreatedAssignmentSummary` gained `lecturerId`** (alongside the
    pre-existing `lecturerName`) — needed so the overview's local
    conflict checks can actually detect a lecturer double-booking client-
    side; both construction sites (`getPendingAutoTimetableAssignments`
    and `finalizeWorkloadImport`) already had the value on hand (the raw
    Prisma row's `lecturerId` scalar, and `WorkloadImportRow.lecturerId`
    respectively), so this was a pure additive field, no new query.
  - **`lib/auto-timetable-results.ts` removed** (with its test file) —
    the old flat/collapsible "grouped, session-labeled results view" it
    powered is gone now that the overview itself IS the per-class,
    per-course breakdown; nothing else in the codebase referenced it, so
    it was deleted rather than left as dead code.
  - Tests: `lib/auto-timetable-preview-state.test.ts` (new, 16 cases —
    building state from a GenerationResult across multiple classes,
    scheduling a chip successfully/rejected (own-class and
    cross-class/external conflicts), moving a session (including flagged
    clearing on a successful move), time/room edits (no-op short-circuit,
    valid edit, rejected clash), unscheduling back to a chip, counts,
    flattening for commit, and the other-classes-vs-own-class candidate
    split). `admin/workload-import/generator-data.test.ts` gained
    `getRoomOptionsForGenerator` coverage. `admin/workload-import/
    actions.test.ts` updated for the new `lecturerId` field on
    `CreatedAssignmentSummary` (both the `getPendingAutoTimetableAssignments`
    exact-shape `toEqual` and the `confirmWorkloadImport` created-row
    assertion). No new `.tsx` unit tests — this codebase still has none
    (same as every other client-only UI change in this log). `tsc
    --noEmit`, ESLint, and the full Vitest suite (689 passing) were all
    run clean.
  - Verified the affected routes still compile and serve under the
    existing dev server (`/admin/workload-import`, `/admin/timetable`,
    `/admin/auto-timetable` all returned a clean 307 auth redirect, no
    500/compile error in the server log) — full drag-and-drop interaction
    was NOT visually verified end-to-end in a browser, same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; see the chat response for the manual
    testing plan handed to the user.

New feature — "Clear timetable" at the class and semester-level batch
  (branch `main`): a previously generated or manually built timetable can
  now be wiped before re-importing/re-generating, without touching the
  underlying workload data. Two independent actions, both delete-only —
  neither ever touches `LecturerCourseAssignment`/`creditHours` (the
  workload-import data), which is exactly what lets
  `getPendingAutoTimetableAssignments` (its `timetableSlots: { none: {} }`
  filter) pick the now-unscheduled assignments straight back up as "not
  yet scheduled," with zero re-import needed.
  - **Per-class** — `clearClassTimetable(classId, semesterId)`
    (`admin/timetable/actions.ts`, `timetable.manage`, same permission
    every other single-slot CRUD action in that file already uses):
    deletes every `TimetableSlot` for one class in one semester, scoped
    exactly like the existing `getClassScheduleSlots` (class lookup
    through `classDeanWhere` when the caller is a Dean). A new "Clear
    timetable" button on the Timetable Builder
    (`build-timetable-client.tsx`), next to the class/semester pickers,
    appears once a class with at least one placed session is selected —
    no extra query needed for the confirmation dialog's count, since
    `placedSlots.length` (the builder's own already-loaded state) is
    exactly the count that will be deleted. The dialog reads "This will
    delete N scheduled session(s) for {class}. This cannot be undone,"
    plus a note that assignments/credit hours stay intact.
  - **Per-semester-level batch** —
    `previewClearSemesterTimetable(semesterNumber)` (read-only) +
    `clearSemesterLevelTimetable(semesterNumber)`
    (`admin/auto-timetable/actions.ts`, `timetable.generate` — the same
    key that gates auto-generation itself, since "semesterNumber level"
    is this module's own batching concept, not something Academic
    Calendar's real-Semester lifecycle manages). Both always resolve
    against whichever real Semester is currently `isActive` (never a
    client-supplied semesterId), same "defaults to the active semester"
    convention as every workload-import variant on this page. Deletes
    every `TimetableSlot` for every class whose `currentSemesterNumber`
    matches the picked level, dean-scoped via `classDeanWhere` merged
    into the same `class` where-clause as `currentSemesterNumber` (built
    as one nested object, not two colliding top-level `class` keys — see
    the code comment for why that distinction matters). A new
    `ClearSemesterTimetableCard` on the Workload Import & Auto-Timetable
    page (`admin/auto-timetable/clear-semester-timetable-card.tsx`,
    rendered from `WorkloadImportPanel` alongside the existing
    `PendingAutoGenerateCard`, gated the same way): pick a semester level
    (reusing the same `semesterNumberOptions` the By-Semester import tab
    already computes — no new level-listing query), click "Clear
    timetable" to open a confirm dialog that fetches
    `previewClearSemesterTimetable` on open and shows the real total
    count plus a per-class breakdown list before anything is deleted; the
    confirm button is disabled while loading or when the count is zero.
  - Both actions are pure "collect the slot ids, one `deleteMany`, one
    summary audit entry" — no per-slot audit noise, matching the
    established one-entry-per-batch-operation convention
    (`TIMETABLE_CLEARED` for the per-class action, entityId = classId;
    `TIMETABLE_SEMESTER_CLEARED` for the batch action, entityId =
    semesterId) — and both are a genuine no-op (no delete call, no audit
    row) when there's nothing to clear, rather than writing an empty
    audit entry. Both trigger the existing best-effort `notifyTimetableChange`
    WhatsApp hook once per affected class (never per session, same
    convention as `buildClassTimetable`/`confirmAutoTimetableBatch`), and
    both `revalidatePath` every timetable route AND
    `/admin/workload-import` + `/dean/workload-import` — the latter is
    what makes the persistent "N assignment(s) not yet scheduled" card
    refresh correctly right after a clear, with no reload needed.
  - Tests: `admin/timetable/actions.test.ts` gained a `clearClassTimetable`
    suite (permission gate, ADMIN-unscoped vs. DEAN-scoped-via-
    classDeanWhere vs. out-of-scope-throws-CLASS_NOT_FOUND, the
    delete+audit+return-count happy path, the zero-slots no-op, the
    WhatsApp notify call, and that LecturerCourseAssignment is never
    touched). `admin/auto-timetable/actions.test.ts` gained
    `previewClearSemesterTimetable`/`clearSemesterLevelTimetable` suites
    (permission gates, NO_ACTIVE_SEMESTER, dean-scoping with the merged
    `class` where-clause asserted explicitly, per-class aggregation and
    sorting, the delete+audit+counts happy path, the zero-slots no-op,
    one-notification-per-affected-class, and the workload-import
    revalidate paths). No new `.tsx` unit tests — this codebase still has
    none. `tsc --noEmit`, ESLint, and the full Vitest suite (712 passing)
    were all run clean.
  - Verified `/admin/workload-import`, `/admin/timetable`, and
    `/admin/auto-timetable` still compile and serve under the existing
    dev server (clean 307 auth redirects, no new errors in the server
    log) — the confirmation dialogs and the actual delete flow were NOT
    visually verified end-to-end in a browser, same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; see the chat response for the manual
    testing plan handed to the user.

New feature — "Full width" toggle for the multi-class overview (branch
  `main`): a toggle button next to the auto-generate screen's semester
  filter (`admin/auto-timetable/auto-timetable-generator-client.tsx`)
  expands `MultiClassOverview`'s own card grid to the full available page
  width in place — no navigation, no fullscreen modal. State
  (`overviewFullWidth`) lives in the generator client, not inside
  `MultiClassOverview` itself, specifically so it survives that component
  being remounted (regenerating a preview, switching the semester filter)
  as well as opening/closing an individual class's fullscreen review —
  satisfying the "remember during the session" requirement for free,
  beyond just the closing/reopening-the-modal case explicitly asked for.
  Deliberately session-only (component state, no persistence) — not
  asked for, and this app has no per-user UI-preference storage to hang
  it on.
  - **Breakout mechanics**: this app's `AppShell` (`components/layout/
    app-shell.tsx`) has no separate max-width wrapper to fight — its
    `<main>` is just `p-4 sm:p-6`, and the sidebar is a fixed 256px column
    with no toggle of its own reachable from a nested page. So "full
    width" here means: `MultiClassOverview`'s root container gets
    `-mx-4 sm:-mx-6` (exactly canceling `<main>`'s own padding) when the
    prop is on, reaching the true available width — flush to the sidebar
    on the left, flush to the viewport edge on the right. The summary bar
    (class count + Scheduled/Flagged/Unscheduled badges + "Build all") is
    re-inset with a matching `mx-4 sm:mx-6` so it stays visually aligned
    with every other section on the page (the semester filter, banners,
    and "Assignments in this batch" table above it are NOT part of this
    breakout and stay at normal width, per the "only affects the OVERVIEW
    grid" requirement) — but the card GRID itself is deliberately left
    un-repadded, since re-adding the same padding there would cancel the
    extra width out entirely and defeat the point. `ClassFullscreenModal`
    needs no change at all: it's already `fixed inset-0` (viewport-
    relative), so it was already unaffected by anything about its
    ancestors' width, full-width toggle included.
  - **Grid density**: the card grid's own responsive breakpoints switch
    from the normal `grid-cols-1 md:grid-cols-2 xl:grid-cols-3` to
    `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4
    2xl:grid-cols-5` when full width — this, not the modest ~24-48px of
    reclaimed page padding, is what actually delivers "3-4+ columns
    instead of 2" on a normal monitor; the two changes are independent
    but always applied together via the one `fullWidth` prop.
  - **UI**: the toggle is a plain icon `Button` (`Maximize`/`Minimize`
    from lucide-react — deliberately different icons from `Maximize2`,
    which `ClassMiniCard`'s own per-class expand button already uses, so
    the two controls never read as the same action), `variant="default"`
    when on / `"outline"` when off (a pressed-button look, plus
    `aria-pressed`), with a `title`/`sr-only` label that flips between
    "Full width" and "Exit full width."
  - No new permission, no schema change, no new Server Action — this is
    pure client-side layout state. No new test file — this codebase has
    no `.tsx` unit tests anywhere (same as every other client-only UI
    change in this log); `tsc --noEmit`, ESLint, and the full Vitest
    suite (712 passing, unchanged — this touches no code any existing
    test exercises) were all run clean. `/admin/workload-import` and
    `/admin/auto-timetable` were confirmed to still compile/serve (clean
    307 auth redirects) under the existing dev server. The actual visual
    reflow was NOT verified end-to-end in a browser, same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

Change — the multi-class overview's mini cards are now FULLY drag-and-drop
  interactive, not read-only (branch `main`): a class's card in the
  auto-generate overview grid used to require opening the per-class
  fullscreen modal to make any edit; now the mini grid itself supports the
  same interactions — drag a session to a different cell, drag an
  unscheduled chip from the card's own tray onto an open cell, or tap a
  placed session's delete icon to unschedule it — with the exact same
  conflict checking (room/lecturer/class hard rules) as everywhere else,
  live, at card scale. The per-class expand-to-fullscreen button stays
  (bigger view for touch devices or a crowded card) but is no longer
  required for any edit.
  - **Architecture**: this is mostly the "remove the read-only
    restriction" the request anticipated, plus one real refactor it
    required. `components/timetable/schedule-grid.tsx`'s compact scale
    was previously ALWAYS non-interactive (`CompactSessionChip`, a static
    `<div>`) — it now has a genuine compact-INTERACTIVE rendering:
    `PlacedCard` gained a `compact` prop producing a small draggable pill
    (course name + a tap-to-delete icon, no inline time/room editing —
    there isn't room for it at this scale and it wasn't asked for), and
    `DraggableChip` gained the same `compact` pill treatment for the
    unscheduled-chips tray. `CompactSessionChip` itself is unchanged and
    still used for a genuinely read-only compact grid
    (`scale="compact"` + `interactive={false}`) — no current caller uses
    that combination anymore, but the capability is kept since
    `ScheduleGrid` is a generic shared component.
  - **Drag-target sizing was addressed proactively, not left for
    "flag if difficult"**: both new compact draggables attach `useDraggable`'s
    listeners to the WHOLE pill, not a small handle icon within it (unlike
    the full-scale `PlacedCard`/`DraggableChip`, which use a dedicated
    `GripVertical` handle) — a ~10px icon alone would have been a
    genuinely hard target to grab accurately at card scale, especially on
    touch. Delete is a small tap icon on the pill itself rather than
    drag-to-trash (no `TrashDropZone` is rendered at compact scale at
    all) — dragging accurately onto a small dedicated trash target would
    be an even less forgiving gesture this small, and a tap target
    doesn't have that precision requirement. The compact chips tray is a
    wrapped row of pills ABOVE the grid (not a side-by-side 256px sidebar
    — there isn't that much spare width in a 3-5-column card grid).
    **Verdict on the request's own question**: with these two changes
    (whole-pill dragging, tap-not-drag delete), the compact scale is
    comfortable to use down to roughly a ~200px-wide card (the practical
    floor of the existing responsive grid's `md:grid-cols-2`+ breakpoints
    at common viewport widths) — no minimum card width was added to the
    grid CSS, since the existing breakpoints already stay comfortably
    above that floor in practice; this should still be spot-checked on an
    actual touch device per the testing plan below.
  - **State/handler unification**: `ClassFullscreenModal` used to own a
    local COPY of one class's state (seeded from a snapshot, merged back
    into the parent's `stateByClass` only on close) — that design existed
    specifically because mini cards were read-only and nothing else could
    change a class's state while the modal was open. Now that mini cards
    are live too, the modal was rewritten into a thin, stateless,
    presentational wrapper: `MultiClassOverview` owns `stateByClass` (the
    whole batch's editable preview state, unchanged) AND every mutating
    handler (`handleScheduleChip`/`handleMoveSession`/
    `handleUnscheduleSession`/`handleEditSessionTime`/
    `handleEditSessionRoom`, each taking a `classId` first argument and
    going through the exact same pure `lib/auto-timetable-preview-state.ts`
    functions as before), passed down IDENTICALLY to both a `ClassMiniCard`
    (schedule/move/unschedule only — no time/room editing at that scale)
    and, for whichever class is currently expanded, `ClassFullscreenModal`
    (all five). There is no more "merge back on close" step at all — a
    mini-card edit and a fullscreen edit are the same underlying state by
    construction, which is also what makes "Build all commits the final
    state of every card exactly as before, whether edits were made in
    mini view, fullscreen view, or both" true with zero special-casing.
    Per-class error-flash state (`errorCellByClass`, keyed by classId) is
    similarly lifted to `MultiClassOverview` so a rejected drop in one
    card's grid never flashes a cell in another card's.
  - **Conflict checking is unchanged in substance** — every handler still
    calls `otherClassesAsConflictCandidates(stateByClass, classId)` fresh
    at the moment of the operation (reading the current `stateByClass`
    render-scope value, same non-functional-updater pattern the old
    fullscreen modal already used) before delegating to the same
    `scheduleChipInClass`/`moveSessionInClass`/etc. pure functions from
    the prior phase — this is what makes a room/lecturer/class conflict
    against ANOTHER class's session (edited via ITS OWN mini card, live)
    caught correctly even though nothing here is a snapshot anymore.
  - No new permission, no schema change, no new Server Action — this is
    entirely a client-side interaction change on top of already-shipped,
    already-tested pure logic (`lib/auto-timetable-preview-state.test.ts`,
    unchanged — no new pure functions were added, only new callers of the
    existing ones). No new test file — this codebase has no `.tsx` unit
    tests anywhere. `tsc --noEmit`, ESLint, and the full Vitest suite (712
    passing, unchanged — this touches no code any existing test
    exercises) were all run clean. `/admin/workload-import` and
    `/admin/auto-timetable` were confirmed to still compile/serve (clean
    307 auth redirects) under the existing dev server. The actual
    drag-and-drop interaction at compact scale was NOT verified
    end-to-end in a browser (including the touch-usability verdict
    above, which is a reasoned judgment call, not a measured one), same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log — see the chat response for the manual
    testing plan handed to the user.

New feature — Cross-period override, manual/per-session/opt-in only
  (branch `main`): see CLAUDE.md's "Period" business rule's new
  "Cross-period override" bullet above for the full current-state
  description — this entry is the changelog. Added
  `TimetableSlot.crossPeriodOverride` (migration
  `20260807123111_timetable_slot_cross_period_override`, additive,
  `@default(false)`) and threaded it through every session-editing
  surface via the shared `ScheduleGrid` component (a new optional
  `crossPeriodRows`/`onSetCrossPeriodOverride` prop pair, a `crossPeriod`
  marker on `ScheduleGridRow`, and a checkbox + inline shift-picker block
  on `PlacedCard`), the standalone single-slot Add/Edit dialog
  (`admin/timetable/timetable-client.tsx`), the live drag-and-drop
  builder (`admin/timetable/build-timetable-client.tsx`), and the
  auto-generate multi-class overview
  (`admin/auto-timetable/multi-class-overview.tsx` + its mini-card/
  fullscreen-modal children). Two new pure functions in
  `lib/auto-timetable-preview-state.ts`
  (`setCrossPeriodOverrideInClass`, plus a new optional 5th param on
  `editSessionTimeInClass`); `scheduleChipInClass`/`moveSessionInClass`
  derive the flag from the target row's own `crossPeriod` marker rather
  than a separate argument. The auto-generate algorithm itself
  (`lib/auto-timetable.ts`) needed ZERO changes — `ScheduledSession` has
  no such field, so it's structurally incapable of setting the override;
  an assignment it can't place in its own period still lands in
  Unscheduled exactly as before, left for manual placement with this
  override if the admin/dean chooses to. Visually flagged with a distinct
  violet badge/border (vs. the amber spacing-fallback `flagged`
  treatment) at every scale. Hard conflict rules (room/lecturer/class)
  are completely unaffected, since `findTimetableConflicts` has no period
  awareness at all.
  - Made `crossPeriodOverride` a plain required `z.boolean()` (not
    `.optional().default(false)`) in both `admin/timetable/schema.ts` and
    `admin/auto-timetable/schema.ts` — an optional-with-default field's
    diverging Zod input/output types broke react-hook-form's
    `zodResolver` generics in `timetable-client.tsx`; every real caller
    already supplies the field explicitly, so requiring it was free.
  - Tests: `lib/auto-timetable-preview-state.test.ts` gained 12 new cases
    (deriving the flag from `row.crossPeriod` on schedule/move including
    clearing it when moved back to a normal row, `editSessionTimeInClass`'s
    preserve-vs-explicit-set behavior, a full `setCrossPeriodOverrideInClass`
    suite, and `buildPreviewStateByClass` always seeding it false).
    `admin/timetable/actions.test.ts` and `admin/auto-timetable/
    actions.test.ts` each gained a persistence test confirming
    `crossPeriodOverride: true` reaches the real
    `prisma.timetableSlot.create`/`update`/`createMany` call. `tsc
    --noEmit`, ESLint, and the full Vitest suite (727 passing) were all
    run clean. `/admin/timetable`, `/admin/workload-import`, and
    `/admin/auto-timetable` were confirmed to still compile/serve (clean
    307 auth redirects) under the existing dev server — the actual
    checkbox/picker interaction and the violet visual flag were NOT
    verified end-to-end in a browser, same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; see the chat response for the manual
    testing plan handed to the user.

New feature — PDF/Excel export of the multi-class preview, color-coded by
  course (branch `main`): see CLAUDE.md's "Workload Excel import +
  auto-timetable generation" business rule's new "PDF/Excel export of the
  multi-class preview" bullet above for the full current-state description
  — this entry is the changelog. Two new packages: `exceljs` (cell-fill-
  color write support the app's existing `xlsx` dependency's free build
  doesn't have) and `jspdf` + `jspdf-autotable` (this app's first PDF-
  rendering dependency — CLAUDE.md previously documented adding one as
  explicitly deferred; this request is what triggered actually adding it).
  - `lib/course-colors.ts` (new, pure): `assignCourseColors(courseNames)`
    — deterministic, alphabetical-order color assignment keyed by course
    name, cycling the `dataviz` skill's validated 8-hue categorical
    palette through 3 lightness tiers (24 colors) for semesters with more
    than 8 courses, a disclosed departure from that skill's "never cycle
    past 8" chart rule justified by every colored cell here also carrying
    a visible course-name label (the rule's own "secondary encoding"
    mitigation). `pickTextColor` picks readable black/white text per
    generated fill via WCAG contrast.
  - `admin/auto-timetable/preview-export.ts` (new): `buildCourseColorMap`/
    `sessionsForCell`/`cellText`/`rowLabel`/`dayHeaders` (pure, shared by
    both builders) plus `buildPreviewWorkbook`/`downloadPreviewExcel`
    (`exceljs`: a "Legend" sheet then one sanitized-and-deduped sheet name
    per class, color-filled session cells) and `buildPreviewPdf`/
    `downloadPreviewPdf` (`jsPDF`+`jspdf-autotable`, landscape A4: a
    legend page then one page per class via `autoTable` with per-cell
    `fillColor`/`textColor`). Both run entirely client-side (dynamic
    `import()`, no Server Action) since the exported data is the admin/
    dean's in-memory preview state, which has no server-side existence
    until "Build all."
  - `lib/download.ts` gained `downloadBlob` (the same object-URL-and-click
    download mechanics `downloadBase64` already had, factored out and
    reused by both, since this export starts from a Blob directly rather
    than a server-returned base64 string).
  - `multi-class-overview.tsx` gained "Export Excel"/"Export PDF" buttons
    next to "Build all", each building a `PreviewExportData` from the
    CURRENT `stateByClass` (including any manual adjustments already made
    in mini-card or fullscreen editing — never the raw un-edited algorithm
    output once something's changed) via the same `rowsAndDaysForClass`
    helper the on-screen cards already use, so the export can never
    disagree with what's currently shown. Gained two new props
    (`semesterLabel`, `level`) purely to label the export, threaded down
    from `auto-timetable-generator-client.tsx`'s existing `group`/`level`
    state.
  - Tests: `lib/course-colors.test.ts` (9 cases — alphabetical-order base-
    hue assignment, same-course-same-color across repeats, order-
    independence/determinism, the 9th-course lightened-tier cycling,
    every generated color getting a readable text color, the empty-input
    case, and `pickTextColor`/`rgbToHex` directly). `admin/auto-timetable/
    preview-export.test.ts` (18 cases — the row-resolution heuristic
    including its closest-row fallback and day-exclusivity,
    buildCourseColorMap's per-export/cross-class color consistency,
    legend sorting, cellText's flagged/cross-period markers, row/day
    label formatting, file-name sanitization, and — against the real
    `exceljs` `Workbook`/`Worksheet` API, which runs fine under Node/
    Vitest — the Legend-sheet-first ordering, actual cell fill/value
    assertions, sheet-name dedup/truncation, and the no-fill-on-an-open-
    cell case; exceljs's first dynamic import needed a raised 20s
    `describe` timeout purely for its one-time module-load cost under
    Vitest, not a real hang). The `jsPDF`/`jspdf-autotable` PDF builder's
    internals were NOT unit tested (consistent with this codebase's
    established "no browser-only `.tsx`/UI-library-internals unit tests"
    precedent) — covered by `tsc --noEmit` (clean) and the manual testing
    plan handed to the user instead. `tsc --noEmit`, ESLint, and the full
    Vitest suite (754 passing) were all run clean. `/admin/workload-
    import`, `/admin/auto-timetable`, and `/admin/timetable` were
    confirmed to still compile/serve (clean 307 auth redirects) under the
    existing dev server. The actual exported PDF/Excel files' visual
    correctness (cell colors rendering as expected in a real spreadsheet/
    PDF viewer, page layout/pagination, legend readability) was NOT
    verified end-to-end in a browser, same `next/navigation`-requires-a-
    real-authenticated-request constraint noted throughout this log; see
    the chat response for the manual testing plan handed to the user.
  - Confirmed (not implemented, per the request's own "nice-to-have, not
    required" scoping): `assignCourseColors` is generic and has zero
    dependency on the preview-state pipeline, so the manual drag-and-drop
    Timetable Builder, the "Now" view's existing Excel export, and the
    Dean/Lecturer reports could all reuse it for the same course-color
    consistency later — none of them were touched by this change.

Fix — PDF export layout cutoff: each class's grid now scales to fit ONE
  page (branch `main`): the multi-class preview's "Export PDF"
  (`admin/auto-timetable/preview-export.ts`'s `buildPreviewPdf`, see the
  "PDF/Excel export of the multi-class preview" entry above for the
  feature this fixes) was spilling a class's grid across multiple pages
  mid-table instead of fitting it on one.
  - **Root cause, confirmed before writing any fix**: `autoTable` was
    called with a FIXED `fontSize: 8`/`cellPadding: 4` for every class's
    table regardless of that class's actual Shift-row count or how much
    text each cell wraps to (course + lecturer, sometimes several
    sessions stacked in one cell). `jspdf-autotable`'s own default
    behavior when a table's height exceeds what's left on the page is to
    silently keep drawing onto fresh pages — there's no built-in
    shrink-to-fit. **Width was investigated and ruled out**: the export
    already always renders in landscape, and this app's own day-count
    ceiling (`lib/timetable-days.ts`: FT = 5 days, PT = 2) fits
    comfortably within landscape A4 width regardless of study mode — a
    wide class just gets more (fully visible) columns, it never runs off
    the page edge. **Height was the real overflowing axis**: a class with
    more Shift rows, or with cells stacking multiple sessions, needs more
    vertical space, and nothing scaled to account for that — an FT class
    (up to 5 days × however many Shift rows exist) is inherently denser
    than a PT class (2 days), which is exactly the asymmetry the bug
    report described.
  - **Fix**: for EACH class independently, `pickFontSizeForClass` (a new
    exported, pure, directly-unit-tested function) measures how tall that
    class's table would ACTUALLY render at each candidate font size (10,
    9, 8, 7, `MIN_READABLE_FONT_SIZE` = 6pt) — using jsPDF's own
    `splitTextToSize()` against that class's real computed day-column
    width (`estimateTableHeight`, so the measurement reflects genuine
    wrapped line counts, not a guess) — and picks the LARGEST candidate
    whose estimated height (with an 8% safety margin,
    `HEIGHT_SAFETY_MARGIN`, since autoTable's own internal rounding isn't
    identical to the estimate) fits within the page's remaining height.
    An FT class with many rows/dense cells and a PT class with few
    rows/light cells are therefore sized completely independently of each
    other — never a single fixed size applied to both. `autoTable` also
    gained `margin: { left, right, bottom: TABLE_BOTTOM_MARGIN }` and
    `rowPageBreak: "avoid"` so, in the rare case a class still doesn't fit
    (see below), a single row is never split mid-row across a page
    boundary.
  - **Never silently shrunk into illegibility, and never silently left
    cut off** — `MIN_READABLE_FONT_SIZE` (6pt) is a hard floor:
    `pickFontSizeForClass` never returns anything smaller. A class dense
    enough that even the floor doesn't fit is left to spill onto a
    further page (`jspdf-autotable`'s own default pagination, unchanged)
    rather than shrunk further, and its name is collected into
    `buildPreviewPdf`'s new `overflowClassNames` return value —
    `buildPreviewPdf` now returns `{ doc, overflowClassNames }` instead of
    a bare `jsPDF` document. `downloadPreviewPdf` threads this through as
    `Promise<{ overflowClassNames: string[] }>`, and
    `multi-class-overview.tsx`'s `handleExportPdf` shows a
    `toast.warning` naming every such class after the download completes
    — satisfying the explicit "tell me instead of silently producing... a
    still-cut-off PDF" requirement. In ordinary use this list is expected
    to be empty; it only ever fires for a genuinely pathological class
    (see the test below).
  - Color-coding and the legend page are byte-for-byte unchanged — this
    was a layout/sizing fix only, confirmed by the pre-existing
    `buildPreviewWorkbook` (Excel) tests and the color-related
    `buildPreviewPdf` code paths (`hexToRgbTuple`, `columnStyles`,
    `headStyles`) all being untouched by this change.
  - Tests (`preview-export.test.ts`, appended, not rewritten — all 18
    pre-existing tests in this file still pass unmodified): a new
    `describe("pickFontSizeForClass", ...)` proves a light PT-shaped class
    (2 days, 2 rows) picks the largest candidate (10pt) and fits; a dense
    FT-shaped class (5 days, 8 rows, 2 stacked sessions per cell with
    long course/lecturer names) picks a strictly SMALLER font than the PT
    class while still fitting one page (`fits: true`) and never dropping
    below `MIN_READABLE_FONT_SIZE`; an artificially tiny `availableHeight`
    exercises the genuine-overflow branch deterministically
    (`fits: false`, floor size returned). A new
    `describe("buildPreviewPdf", ...)` proves, end-to-end, that a PT class
    and a dense FT class together produce EXACTLY `1 (legend) + 2 (one per
    class)` pages with an empty `overflowClassNames` — the direct proof of
    "both fit cleanly on one page each" the fix was built to satisfy — and
    a separate, deliberately pathological 60-row class (far denser than
    the "dense FT" fixture) correctly produces MORE pages than
    `1 + classCount`, with `overflowClassNames` naming exactly that one
    class and no others. Full suite: 759 passing. `tsc --noEmit` and
    ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; the fix WAS verified numerically (real
    `jsPDF`/`jspdf-autotable` page counts via `doc.getNumberOfPages()`,
    not a mock) for both an FT-shaped and a PT-shaped class, per the
    request's explicit testing requirement.

New feature — Optional lecturer availableDays, a hard scheduling
  constraint when set (branch `main`): see CLAUDE.md's "Class Timetable"
  business rule's new "Lecturer availableDays" bullet above for the full
  current-state description — this entry is the changelog. `Lecturer`
  gains `availableDays DayOfWeek[] @default([])` (migration
  `20260807151719_lecturer_available_days`, additive — every pre-existing
  lecturer keeps this empty, meaning unrestricted, with zero behavior
  change).
  - **Lecturer Registration/Edit** (`admin/lecturers/`): a new
    `DaysCheckboxList` component (checkbox-per-day, `ALL_DAYS_ORDER`
    order) is used both in the registration form (a new `availableDays`
    Zod field, plain required `z.array(...)` not
    `.optional().default([])` — the by-now-established
    diverging-input/output-types reason this app always uses for
    react-hook-form fields) and a new click-to-edit "Available days"
    table column/dialog (mirroring the existing Phone/Department
    columns exactly), backed by a new `updateLecturerAvailableDays`
    action (`lecturerAvailableDaysSchema`, audited as
    `LECTURER_AVAILABLE_DAYS_UPDATED` with old/new values).
  - **`lib/timetable-days.ts`** gained three small pure helpers, all
    unit-tested: `formatDayList` (Saturday-first "Sat/Wed" formatting,
    used in every generated message below), `restrictDaysToLecturerAvailability`
    (intersects a day list with a lecturer's `availableDays`, no-op when
    empty), and `lecturerAvailabilityConflictReason` (the workload-import
    "can never possibly be satisfied" check).
  - **`lib/auto-timetable.ts`**: `AssignmentToSchedule` gained a required
    `lecturerAvailableDays` field, threaded through to
    `ScheduledSession`/`UnscheduledItem` too (so it survives into the
    client-side preview-state model below). Inside
    `generateTimetableForBatch`, `validDays` is now
    `restrictDaysToLecturerAvailability(classValidDays, a.lecturerAvailableDays)`
    — computed ONCE per assignment and reused by both placement passes,
    so the spacing-fallback pass can still reuse the lecturer's one
    allowed day (at a different shift/time) but can never spill onto a
    day outside the restriction. An upfront check reports (and skips) an
    assignment whose restriction has ZERO overlap with the class's own
    valid days at all, before any shift-combo work; the per-session
    "still couldn't place it" reason distinguishes that zero-overlap case
    from "every allowed day is fully booked," both naming the exact
    restricted days via `formatDayList`.
  - **`components/timetable/schedule-grid.tsx`**: `ScheduleGridSession`/
    `ScheduleGridChip` gained an optional `lecturerAvailableDays`.
    `ScheduleGrid` now tracks, from `activeDrag`, the currently-dragged
    item's `lecturerAvailableDays` (null when unrestricted or nothing is
    being dragged) and passes a per-cell `restrictedDayBlocked` flag down
    to `GridCell`, which both disables that cell as a dnd-kit drop target
    (`useDroppable({ disabled })` — a genuinely blocked drop, not just a
    visual) and greys it out (`bg-muted/60 opacity-50`, a distinct
    treatment from the existing error/hover/cross-period cell states).
    This is per-DRAG, not per-row — a class's grid can contain sessions
    from several lecturers with different restrictions, so the greying
    only ever applies while dragging THAT lecturer's own chip/session.
    `lib/auto-timetable-preview-state.ts`'s `PreviewSession`/`PreviewChip`/
    `PreviewAssignmentMeta` all gained the same field, populated in
    `buildPreviewStateByClass` and copied onto a newly-scheduled session
    in `scheduleChipInClass` (a chip carries no `lecturerId` of its own
    to look it up from, hence `meta`) — every OTHER preview-state
    function (`moveSessionInClass`, `editSessionTimeInClass`, etc.)
    needed no change, since they all already spread `{...session, ...}`.
  - **Every caller building `ScheduleGridSession`/`ScheduleGridChip`
    objects updated to pass the field through**: the manual Timetable
    Builder (`admin/timetable/build-timetable-client.tsx`, reading
    `slot.assignment.lecturer.availableDays`/`a.lecturer.availableDays`
    — already present on both queries' results since they already
    `include: { lecturer: true }`, no query change needed), and the
    auto-generate multi-class overview's `toGridSessions`/`toGridChips`
    plus its `assignmentMetaById` construction
    (`admin/auto-timetable/multi-class-overview.tsx`/
    `auto-timetable-generator-client.tsx`). The single-slot fullscreen
    modal and mini-cards need no changes of their own — they only ever
    receive already-converted props from the overview.
  - **Single-slot Add/Edit dialog** (`admin/timetable/
    timetable-client.tsx`): `validDays` now also passes through
    `restrictDaysToLecturerAvailability` using the selected assignment's
    `lecturer.availableDays` (present the same "already included" way).
    A small note under the Day field explains a partial narrowing; a
    dedicated amber banner (matching the existing `classPeriodMissing`
    banner's styling, linking to Lecturer Registration instead of Class
    edit) appears when the restriction leaves literally no day pickable
    for the current class.
  - **Workload Excel import** (`admin/workload-import/actions.ts`
    Bulk, `class-actions.ts` By Class, `semester-actions.ts` By
    Semester): each variant's lecturer-resolution step now also calls
    `lecturerAvailabilityConflictReason(class.studyMode,
    resolvedLecturer.availableDays)` and adds the result as a row issue
    when non-null — a row whose matched lecturer can NEVER teach this
    class on any valid day, flagged as a real ERROR at import time
    rather than silently creating an assignment that can then never be
    auto-generated. `WorkloadImportRow` (the full, round-tripped-through-
    confirm schema) gained a required `lecturerAvailableDays` field,
    threaded into `CreatedAssignmentSummary` (and therefore into
    `getPendingAutoTimetableAssignments`'s persistent re-entry point and
    the generator's `assignmentMetaById`) — resolved directly at Bulk's
    own preview time, and via a small fresh `prisma.lecturer.findMany`
    lookup at CONFIRM time for the By Class/By Semester variants (whose
    own narrower client-round-tripped row shapes don't carry the field,
    consistent with those actions already re-deriving
    lecturerId/lecturerName's *validity* — though not re-fetching those
    two — from the client at confirm time).
  - Tests: `lib/timetable-days.test.ts` gained coverage for all three new
    helpers; `lib/auto-timetable.test.ts` gained a dedicated
    "lecturer availableDays (OPTIONAL hard constraint)" describe block
    (unrestricted-behaves-as-before, restricted-only-within-intersection,
    never-bypassed-even-when-another-day-is-open, fallback-reuses-the-
    one-allowed-day-not-a-different-one, both specific Unscheduled
    reasons, and no-cross-lecturer-bleed-in-the-same-batch);
    `lib/auto-timetable-preview-state.test.ts` gained propagation
    coverage through `buildPreviewStateByClass`/`scheduleChipInClass`;
    `admin/lecturers/actions.test.ts` gained `updateLecturerAvailableDays`
    coverage plus registration-with-availableDays-set;
    `admin/auto-timetable/actions.test.ts` gained an end-to-end
    DB-row-to-algorithm coverage pair (restricted lecturer scheduled only
    within their days; zero-overlap reported with the specific reason);
    `admin/workload-import/actions.test.ts`,
    `class-actions.test.ts`, and `semester-actions.test.ts` each gained
    an availableDays-conflict-is-an-ERROR case (plus, for By Class, a
    fresh-lookup-not-round-tripped confirm-time case) — all three files'
    pre-existing `lecturer` fixtures were also fixed to include
    `availableDays: []`, since the field is now unconditionally read.
    Full suite: 790 passing. `tsc --noEmit` and ESLint are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; the Prisma migration WAS applied to and
    verified against the real dev DB (a genuine, not simulated,
    `prisma migrate dev` run).

Business rule change — Lecturer availableDays moves from a permanent
  Lecturer Registration field to a per-generation-run wizard step (branch
  `main`): see CLAUDE.md's "Lecturer availableDays" business rule above
  for the full current-state description — this entry is the changelog.
  The previous phase (see the "New feature — Optional lecturer
  availableDays" entry above) put a permanent checkbox-per-day field on
  Lecturer Registration/Edit; this phase reverts that specific UI and
  moves the SAME underlying `Lecturer.availableDays` column to being set
  fresh every time the auto-generate wizard runs, since a lecturer's real
  availability changes semester to semester rather than being a fixed
  fact about them. No schema change — `Lecturer.availableDays` itself is
  untouched, still the one column every consumer reads.
  - **Reverted** (`admin/lecturers/`): `lecturerRegistrationSchema` lost
    its `availableDays` field; `registerLecturer` no longer writes it at
    create time; `updateLecturerAvailableDays`/`lecturerAvailableDaysSchema`
    /`LecturerAvailableDaysInput` were deleted outright (dead code, not
    deprecated-in-place); `lecturers-client.tsx` lost `DaysCheckboxList`,
    the registration form's "Available days" field, the table's
    "Available days" column, and the click-to-edit dialog — byte-for-byte
    back to how the page looked before that phase. Lecturer Registration
    no longer asks about availability at all.
  - **New: the "Lecturer availability" wizard step**
    (`admin/auto-timetable/lecturer-availability-step.tsx`) — a new
    `LecturerAvailabilityStep` component, and a new
    `saveLecturerAvailableDaysForGeneration` Server Action
    (`admin/auto-timetable/actions.ts`, gated on `timetable.generate`,
    dean-scoped via `lecturerDeanWhere`, one transaction of per-lecturer
    `tx.lecturer.update` calls with `BULK_TRANSACTION_OPTIONS` since each
    lecturer gets a genuinely different value, audited as
    `LECTURER_AVAILABLE_DAYS_SET_FOR_GENERATION`) plus its schema
    (`lecturerAvailabilityUpdateSchema`/`lecturerAvailabilityUpdatesSchema`
    in `admin/auto-timetable/schema.ts`). Wired into
    `auto-timetable-generator-client.tsx`: a new `needsAvailabilityStep`
    gate (per-level, via a new `availabilityConfirmedKeys` Set) makes the
    existing auto-preview effect bail out and render
    `LecturerAvailabilityStep` instead, populated from the batch's
    already-loaded `CreatedAssignmentSummary[]` deduped by lecturerId (no
    new query); confirming the step saves, marks that level's key
    confirmed, and calls the same `handlePreview()` the effect would have
    called, so exactly one preview fetch still happens, just after the
    step instead of racing it. Re-selecting a level not yet visited this
    session (or one whose assignments involve different lecturers) always
    shows the step again with THAT batch's own lecturers, satisfying "set
    different days for the same lecturer across different runs" — since
    `Lecturer.availableDays` is one shared column, a later run's save
    simply overwrites whatever an earlier run in the same or a past
    session left there. A new "Edit lecturer availability for this
    level" link lets the admin/dean deliberately reopen the step for the
    CURRENTLY selected level too, without switching away and back. A new
    `savedAvailabilityByLecturer` local map layers on top of the
    (never-refetched-mid-session) `createdAssignments` prop for both the
    step's own pre-fill and `assignmentMetaById`'s `lecturerAvailableDays`
    (used when manually dragging a previously-unscheduled chip in the
    overview after the step already ran once this session) — so neither
    goes stale relative to what was actually just saved.
  - **Everything else is unchanged, by design** — the algorithm's hard
    constraint (`lib/auto-timetable.ts`), the manual Builder's/single-
    slot dialog's drag/day restrictions, and the workload Excel import's
    `lecturerAvailabilityConflictReason` validation all still just read
    `Lecturer.availableDays` exactly as before; none of them care where
    or when it was last set. The single-slot dialog's "no day can be
    picked" banner (`admin/timetable/timetable-client.tsx`) had its
    guidance text updated — it used to link to Lecturer Registration
    (which no longer has an availableDays editor); it now points at the
    "Lecturer availability" step in Generate Timetable instead, with no
    broken/misleading link.
  - Tests: `admin/lecturers/actions.test.ts` reverted back to its
    pre-availableDays shape (15 tests, the `updateLecturerAvailableDays`
    describe block and the availableDays-specific registration
    cases/fixtures removed). `admin/auto-timetable/actions.test.ts`
    gained a `saveLecturerAvailableDaysForGeneration` describe block (7
    cases — permission gate, empty-input no-op, the per-row-update-in-
    one-transaction happy path, dean scoping with silent skip of an
    out-of-scope lecturer, the audit payload, and an explicit
    overwrites-a-previous-run's-value case proving the "re-entered fresh
    every cycle" behavior). Full suite: 791 passing. `tsc --noEmit` and
    ESLint are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

Business rule change — Lecturer availability upgraded from day-only to
  day+shift granularity (branch `main`): see CLAUDE.md's "Lecturer
  availableDays" business rule above for the full current-state
  description — this entry is the changelog. A lecturer can now be
  restricted to specific SHIFTS within specific days (e.g. Tue: Subax
  1st+2nd only, Sat: Subax 2nd+3rd only), not just whole days; a plain
  day-level restriction (no shifts specified) still means "any shift
  that day," so nothing about the simpler case's behavior changed.
  - **Schema**: `Lecturer.availableDays DayOfWeek[]` is GONE, replaced by
    a `LecturerAvailability` join table (`lecturerId, dayOfWeek,
    shiftId` nullable — migration
    `20260807160000_lecturer_availability_day_shift`, applied via
    `prisma migrate deploy` after being hand-written since the
    environment's non-interactive shell blocks `migrate dev`'s
    destructive-column-drop confirmation prompt; the 53 existing
    non-null `available_days` values dropped by this migration are
    stale prior-run values by design — availability is re-entered fresh
    every generation cycle, so nothing meaningful was lost). `shiftId
    NULL` = day-level-only; one-or-more rows with `shiftId` SET for the
    same day = day+shift-level, never mixed within one day (an app-layer
    guarantee via delete-then-recreate, not a DB constraint — see the
    model's own schema comment for why a clean partial-unique-index
    shape isn't available here).
  - **`lib/timetable-days.ts`** gained the day+shift pure-logic layer,
    replacing the old flat-`DayOfWeek[]` functions outright (not kept
    alongside): `LecturerAvailabilityShiftRef`/`LecturerAvailabilityDayRule`
    types, `restrictedDaysForLecturer` (day-level intersection, was
    `restrictDaysToLecturerAvailability`), `isShiftAllowedForLecturerOnDay`
    (new — the per-cell check), `formatAvailabilityRules` (new, replaces
    `formatDayList` for restriction messages — `formatDayList` itself is
    kept, still used elsewhere for plain day lists), `groupLecturerAvailabilityRows`
    (new — raw DB rows -> the day-rule shape, the one place this
    grouping logic lives), and `lecturerAvailabilityConflictReason`
    (signature grew a `period` parameter and a second, shift-aware
    unsatisfiability check — see below).
  - **`lib/auto-timetable.ts`**: `AssignmentToSchedule`/`ScheduledSession`/
    `UnscheduledItem` all renamed `lecturerAvailableDays: DayOfWeek[]` to
    `lecturerAvailability: LecturerAvailabilityDayRule[]`.
    `findFirstOpenSlot` gained a `lecturerAvailability` parameter and now
    checks `isShiftAllowedForLecturerOnDay` for every (day, shift) pair
    it tries, in BOTH placement passes AND for an explicit shift
    override (deliberately never exempt from this hard constraint, even
    though an override IS exempt from the day-reuse spacing fallback) —
    the day-level upfront check and reason messages were updated to use
    `formatAvailabilityRules`/the new "no open slot within those" wording
    instead of the old day-only phrasing.
  - **`components/timetable/schedule-grid.tsx`**: `ScheduleGridSession`/
    `ScheduleGridChip.lecturerAvailableDays?: DayOfWeek[]` became
    `lecturerAvailability?: LecturerAvailabilityDayRule[]`.
    `GridCell`'s `restrictedDayBlocked` (whole-day-column greying) became
    `restrictedCellBlocked`, computed per (row, day) via
    `isShiftAllowedForLecturerOnDay(day, row.id, activeLecturerAvailability)`
    — a grid row's `id` IS the real Shift id it represents (every row
    ultimately comes from a real `Shift` template), which is what makes
    per-shift-row greying possible with no new row metadata needed.
  - **Wizard step rewritten** (`admin/auto-timetable/
    lecturer-availability-step.tsx`): from a flat day-checkbox list to a
    collapsible per-lecturer day list where each checked day reveals an
    optional shift multi-select scoped to that lecturer's own FT/PT
    shift catalog for the batch (`LecturerAvailabilityRow` gained
    `shiftOptions`, computed in `auto-timetable-generator-client.tsx`
    from the union of studyModes among that lecturer's own assignments
    in the batch). Local state changed from `Map<lecturerId,
    DayOfWeek[]>` to `Map<lecturerId, Map<DayOfWeek, Set<shiftId>>>` (a
    day PRESENT in the inner map = checked; its shift-id set, if
    non-empty, is the day's shift restriction).
  - **`admin/auto-timetable/schema.ts`/`actions.ts`**:
    `lecturerAvailabilityUpdateSchema` changed from `{lecturerId,
    availableDays: DayOfWeek[]}` to `{lecturerId, availability:
    {dayOfWeek, shiftIds: string[]}[]}`. `saveLecturerAvailableDaysForGeneration`
    rewritten from a per-lecturer `tx.lecturer.update` loop to a
    delete-all-then-recreate against `LecturerAvailability`
    (`tx.lecturerAvailability.deleteMany` + one batched `createMany`,
    still inside `BULK_TRANSACTION_OPTIONS`) — necessarily so, since a
    single lecturer can now need multiple rows (one per allowed shift on
    a shift-restricted day). Gained a `prisma.shift.findMany` existence
    check before writing, silently dropping any submitted shift id that
    doesn't resolve to a real, non-deleted Shift.
  - **`admin/timetable/queries.ts`**: every `lecturer: true` include that
    feeds the manual Builder/single-slot dialog became `lecturer:
    lecturerWithAvailability` (a new shared `{include: {availability:
    {include: {shift: true}}}}` constant) — a plain `lecturer: true`
    only returns the Lecturer's own scalars, never its relations, so
    `lecturer.availability` would otherwise always be `undefined`.
  - **Workload import** (`admin/workload-import/actions.ts`/
    `class-actions.ts`/`semester-actions.ts`): every `prisma.lecturer.findMany()`
    call gained `include: { availability: { include: { shift: true } } }`;
    every `lecturerAvailabilityConflictReason` call site now also passes
    the resolved class's `period`, alongside `groupLecturerAvailabilityRows`
    to build the `rules` argument from the raw fetched rows.
    `WorkloadImportRow`'s `lecturerAvailableDays: DayOfWeek[]` field
    became `lecturerAvailability: LecturerAvailabilityDayRule[]` (with a
    matching Zod shape carrying each shift's id/name/studyMode/period,
    so a round-tripped OK row never needs a second lookup to redisplay
    or reuse it). `CreatedAssignmentSummary` (`admin/workload-import/
    actions.ts`) mirrors the same rename.
  - Tests: `lib/timetable-days.test.ts` rewritten for the new function
    set (36 tests — day-level intersection, the per-cell shift check
    including the "two different days' restrictions stay fully
    independent" case, `formatAvailabilityRules`'s day-vs-shift-
    restricted formatting, `groupLecturerAvailabilityRows`'s raw-row
    grouping, and both branches of the upgraded conflict-reason check).
    `lib/auto-timetable.test.ts`'s lecturer-availability describe block
    gained day+shift cases on top of the existing day-level ones (49
    tests total) — exact-(day,shift)-combination-only placement, a
    disallowed shift on an otherwise-open allowed day being rejected,
    two days' restrictions staying independent within the SAME
    assignment, the specific day+shift reason message, and an explicit
    shift override still being rejected when it's outside the
    restriction (never exempt). `lib/auto-timetable-preview-state.test.ts`
    and `admin/auto-timetable/actions.test.ts` updated their fixtures/
    assertions to the new shape (the latter's
    `saveLecturerAvailableDaysForGeneration` suite rewritten around
    delete-then-recreate semantics, including a shift-id-doesn't-exist
    case). All three workload-import test files
    (`actions.test.ts`/`class-actions.test.ts`/`semester-actions.test.ts`)
    updated their `lecturer`/`pendingRow` fixtures from `.availableDays`
    to `.availability` (raw-row shape) and gained a day+shift-aware
    zero-day-overlap case; `class-actions.test.ts` additionally gained a
    same-day-overlap-but-wrong-period-shifts case. Full suite: 819
    passing. `tsc --noEmit` and ESLint are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

Improvement — Auto-generate algorithm gains backtracking + pre-generation
  feasibility validation (branch `main`): see CLAUDE.md's "Workload Excel
  import + auto-timetable generation" business rule's new
  "Pre-generation feasibility validation" and "Backtracking search (Phase
  2...)" bullets above for the full current-state description — this
  entry is the changelog.
  - **Backtracking** (`lib/auto-timetable.ts`): `generateTimetableForBatch`
    gained an optional 4th `options` param
    (`timeBudgetMs`/`maxDisplacementDepth`/`now`, all defaulted — every
    existing caller is unaffected). Phase 1 (the pre-existing two-pass
    greedy placement) is unchanged in behavior; anything it leaves
    unresolved is now retried by a new bounded Phase 2 (`tryResolve`/
    `runBacktrackingRepair`) that can displace and relocate one already-
    placed BATCH session (never a pre-existing DB row) per candidate slot,
    recursively up to `maxDisplacementDepth` (default 2), before finally
    giving up. Caught and fixed a real bug during this feature's own
    review, before it shipped: a displaced session's own relocation search
    didn't exclude the exact slot being freed up for it, so it could
    "relocate" right back into that same slot the instant its old
    placement was tentatively removed — silently double-booking the room.
    Fixed by threading `reservedSlots` (every (day,shift) an ancestor in
    the current displacement chain has already claimed) through the whole
    recursion and `findFirstOpenSlot`'s new `avoidSlots` param; a
    dedicated regression test (`lib/auto-timetable.test.ts`) reproduces
    the exact scenario and asserts no two scheduled sessions in the same
    room ever share a (day, shift) pair. `GenerationResult` gained
    `backtrackingStats` (`attempted`/`resolved`/`timedOut`/`elapsedMs`).
  - **Pre-generation feasibility validation**: new pure
    `checkBatchFeasibility`/`formatFeasibilityMessage`/
    `buildShiftsByStudyMode` exports in `lib/auto-timetable.ts`. A new
    `FeasibilityWarningStep` component
    (`admin/auto-timetable/feasibility-warning-step.tsx`) is wired into
    `auto-timetable-generator-client.tsx` as a step shown between
    "Lecturer availability" (if that ran) and the preview, whenever
    `checkBatchFeasibility` finds at least one lecturer whose required
    session time exceeds their available time — computed entirely
    client-side from data already loaded (the same `AssignmentToSchedule[]`
    shape the real preview request builds, plus `shifts` grouped via the
    new `buildShiftsByStudyMode`), no extra round trip. "Continue anyway"
    proceeds to the preview (tracked per-level in a new
    `feasibilityBypassedKeys` state, mirroring `availabilityConfirmedKeys`);
    "Edit lecturer availability" jumps back to that step. Editing
    availability for a level (from either that step's own link or the
    pre-existing "Edit lecturer availability for this level" link) clears
    any stale bypass for that level, so a just-changed number always gets
    a fresh check. The preview-loading message was updated to "Searching
    for the best schedule… this may take a few seconds," and a new
    result-level note surfaces `backtrackingStats` ("Backtracking search
    placed N of M session(s) that a simple pass would have left
    Unscheduled…") whenever it ran.
  - Tests: `lib/auto-timetable.test.ts` gained 15 new cases (single-
    displacement rescue, a 2-level displacement chain, the double-booking
    regression above, the pigeonhole-limit-still-holds case, hard-rule
    adherence during a rescue, the time-budget cutoff via an injectable
    clock, `maxDisplacementDepth` actually bounding the search, and a
    `checkBatchFeasibility`/`formatFeasibilityMessage` suite covering the
    exact "15h needed, 9h available" shape asked for, an unrestricted
    lecturer's full-capacity calculation, the zero-availability message,
    multi-lecturer grouping/sorting, and explicit shift-override hours).
    Full suite: 834 passing. `tsc --noEmit` and ESLint are clean.
  - **Verified against the real dev DB** with a temporary, read-only
    diagnostic script (not committed — deleted after use), run against
    whatever pending workload-import assignments genuinely existed at the
    time: 35 pending assignments, semester level 3, 1 real semester.
    BEFORE (backtracking disabled via `maxDisplacementDepth: 0`, i.e. the
    prior single-pass behavior): 64 scheduled normally, 0 fallback, 6
    Unscheduled (70.0ms). AFTER (backtracking enabled, defaults): 62
    normal, 4 fallback, 4 Unscheduled (34.4ms total; the backtracking
    search itself took 15ms and rescued 2 of the 6 originally-unresolved
    sessions). The remaining 4 Unscheduled sessions all belonged to the
    SAME lecturer (Client/Server Database (SQL), two classes, two sessions
    each) — and the SAME script's feasibility check, run independently
    over all pending assignments with zero synthetic/fabricated data,
    flagged that exact lecturer as infeasible (needs 15h, only 9.5h
    available) — a genuine real-world confirmation of both halves of this
    feature working together, not just the unit tests.
  - Not yet visually verified end-to-end in a browser for the UI half
    (the new Feasibility check step, the backtracking-stats note, the
    updated loading copy) — same `next/navigation`-requires-a-real-
    authenticated-request constraint noted throughout this log; the
    algorithm half (backtracking + feasibility math) WAS verified directly
    against real data, per the request's own explicit testing requirement,
    as described above.

Security hardening — Session expiry: browser-session cookie + 30-minute
  idle timeout (branch `main`): see CLAUDE.md's "Stack" section's new
  "Session policy" bullet above for the full current-state description —
  this entry is the changelog. Applies uniformly to every role (admin/
  dean/lecturer/student — verified no role-specific session handling
  existed anywhere before this change). Confirmed before making any
  change that no "remember me"/"stay logged in" feature exists anywhere
  in the app (grepped the login page/form and every session-cookie call
  site) — nothing to reconcile this against.
  - **Cookie**: `app/login/actions.ts`'s `cookieStore.set(...)` for
    `SESSION_COOKIE_NAME` dropped its `expires: expiresAt` option
    entirely — it's now a plain browser-SESSION cookie (no `maxAge`, no
    `expires`), so the browser discards it on close and a closed-then-
    reopened browser always needs a fresh login, independent of whether
    the underlying DB `Session` row is still otherwise valid. The DB
    row's own `expiresAt` (7-day absolute ceiling) is completely
    unchanged — it's still written and still enforced, just no longer
    mirrored into the cookie's own lifetime.
  - **Idle timeout**: new `Session.lastActivityAt` column (`DateTime
    @default(now())`, migration
    `20260826143441_session_last_activity_idle_timeout` — additive, no
    backfill needed since `@default(now())` seeds every pre-existing row
    at migration time, which simply gives already-logged-in sessions a
    fresh 30-minute window post-deploy rather than instantly expiring
    them). `lib/auth.ts` gained `IDLE_TIMEOUT_MS` (30 minutes) and
    `isSessionIdleExpired(lastActivityAt)`; `getCurrentUser()` now checks
    it alongside the pre-existing `expiresAt` check — `getCurrentUser()`
    already independently re-checked `expiresAt` on top of `proxy.ts`'s
    own check, so this is the same defense-in-depth duplication now
    applied to the idle check too. `proxy.ts` — the one gate every request passes through,
    including Server Actions, since they POST to the same route — is
    the enforcement point: on a request with a still-valid (non-idle,
    non-expired) session it bumps `lastActivityAt` to now via one
    `prisma.session.update`; on an idle-expired one it treats the
    request as unauthenticated, clears the cookie, and redirects to
    `/login?reason=idle_timeout` (landing directly on `/login` with a
    stale idle cookie just clears it silently, no redirect loop). The
    login page (`app/login/page.tsx`) reads that `reason` param via a
    new `SessionExpiryNotice` component (wrapped in its own `Suspense`
    boundary, since `useSearchParams` requires one) and shows "Your
    session expired due to inactivity — please log in again." as both an
    inline banner and a toast.
  - **Deliberately NOT done**: no deletion of the idle-expired `Session`
    row (matches the pre-existing convention of just treating an
    absolute-`expiresAt`-expired row as invalid without deleting it —
    the row simply keeps failing the idle check forever since nothing
    is bumping `lastActivityAt` for it anymore); no change to the 7-day
    absolute `expiresAt` ceiling itself; no per-request throttling of the
    `lastActivityAt` write (updates on literally every authenticated
    request, per the explicit requirement) — a candidate future
    optimization if write volume ever becomes a concern, not done here.
  - Tests: `proxy.test.ts` gained `lastActivityAt` to every existing
    session mock plus three new cases (bumps `lastActivityAt` on a valid
    request, redirects with `?reason=idle_timeout` past 30 minutes idle,
    does not idle-timeout a session active within 30 minutes) and one
    covering the stale-cookie-cleared-on-/login case; `lib/auth.test.ts`
    and `lib/permissions.test.ts` both gained `lastActivityAt` on their
    session mocks (both would otherwise throw once `getCurrentUser`
    reads it); `app/login/actions.test.ts` gained a regression test
    asserting the cookie carries no `expires`/`maxAge`. Full suite: 839
    passing. `tsc --noEmit` and ESLint are clean. The migration WAS
    applied to and verified against the real dev DB (a genuine
    `prisma migrate dev` run, not simulated); `/login` and `/` were
    confirmed to still compile/serve correctly (200 and a 307 redirect to
    `/login`, `/login?reason=idle_timeout` renders 200) under the
    existing dev server.
  - Not yet visually verified end-to-end in a real browser (closing and
    reopening the browser to confirm re-login is required, and the
    idle-timeout banner's exact appearance) — same
    `next/navigation`-requires-a-real-authenticated-request-shaped
    constraint noted throughout this log for anything needing a real
    logged-in session; see the chat response for the manual testing plan
    handed to the user.

New feature — Custom notification event types + manual/ad-hoc send
  (branch `feature/notification-templates-v2`): see CLAUDE.md's WhatsApp
  Notifications section's new "Custom notification event types + manual
  send" subsection above for the full current-state design — this entry
  is the changelog.
  - **Schema** (migration `20260826150000_notification_templates_v2`):
    `WhatsAppMessageTemplate.eventType` (the fixed `WhatsAppEventType`
    enum) became `eventKey` (a free, unique string) plus new `name`
    (required), `description` (optional), `triggerKind`
    (`WhatsAppTriggerKind`: `AUTOMATIC` | `MANUAL`, default `AUTOMATIC`),
    `isSystem` (`Boolean`, default `false`), and `deletedAt` (soft-delete,
    MANUAL only in practice). `WhatsAppNotificationLog.eventType` became
    `eventKey` (string, no FK — a template can later be deactivated but
    its past deliveries keep their key). The `WhatsAppEventType` enum is
    dropped entirely (nothing references it anymore). Backfilled
    in-place: the 3 pre-existing rows became `eventKey`/`name` = their own
    enum value/label, `isSystem = true`, `triggerKind = AUTOMATIC` — byte-
    identical to before, verified directly against the dev DB after
    applying (including one row that had already been admin-edited before
    this migration, confirming its edited text survived the conversion).
    Also seeds `notification.send.manual` (ADMIN, DEAN, LECTURER — never
    STUDENT), same idempotent guarded-INSERT pattern as every prior
    permission-seed migration.
  - **`lib/whatsapp-templates.ts` rewritten** around the registry:
    `AUTOMATIC_EVENTS` (replacing `WHATSAPP_TEMPLATE_PLACEHOLDERS`/
    `DEFAULT_WHATSAPP_TEMPLATES`/`WHATSAPP_EVENT_TYPE_LABELS`, now keyed
    by string and holding label/description/placeholders/default text
    together per hook), `AUTOMATIC_EVENT_KEYS`, `MANUAL_TEMPLATE_
    PLACEHOLDERS`, `placeholdersFor(triggerKind, eventKey)`,
    `slugifyEventKey(name)`, and `findUnknownPlaceholders`/`fillTemplate`
    updated to the new `(triggerKind, eventKey, text)` signature. Still a
    pure, no-`prisma`-import module — safe for both server code and the
    client Templates/Send-Notification UI.
  - **`lib/whatsapp-notify.ts`**: `getEffectiveTemplate` ->
    `getEffectiveAutomaticTemplate` (AUTOMATIC-only now, by name), cache
    keyed by string `eventKey` and also storing `triggerKind` per entry.
    New exported `sendManualNotification` (the manual-send counterpart to
    the 3 AUTOMATIC notify functions) — reuses the SAME private `enqueue`
    helper and therefore the SAME phone-number/enabled-toggle rules,
    loops recipients without throwing per-row, and returns an
    enqueued/skipped count to its caller (unlike the AUTOMATIC functions,
    which are pure fire-and-forget hooks with no caller waiting on a
    result — this one's caller, the Send Notification action, IS waiting
    and is allowed to report back).
  - **`admin/whatsapp/actions.ts`**: `updateWhatsAppTemplate`/
    `resetWhatsAppTemplate` now key off `eventKey` and validate against
    the row's OWN `triggerKind` (fetched first — the row must already
    exist); `resetWhatsAppTemplate` throws `NO_DEFAULT_TEXT` for a MANUAL
    row. New `createWhatsAppTemplate` (AUTOMATIC: rejects an unregistered
    or already-templated key; MANUAL: slugifies + uniqueness-checks the
    name, rejects a name colliding with a built-in key or an empty slug)
    and `deactivateWhatsAppTemplate`/`reactivateWhatsAppTemplate`
    (MANUAL-only, `SYSTEM_TEMPLATE` guard even though `isSystem` is only
    ever true for AUTOMATIC rows today — defense in depth, not an
    assumption). All four new/changed actions invalidate the template
    cache and audit (`WHATSAPP_TEMPLATE_CREATED`/`_DEACTIVATED`/
    `_REACTIVATED`, alongside the existing `_UPDATED`/`_RESET`).
  - **Templates tab redesigned** (`templates-client.tsx`): two sections
    (Automatic / Manual) instead of a fixed 3-card list; a "Create new
    event type" dialog (trigger-kind picker, an AUTOMATIC hook dropdown
    scoped to unregistered keys only, name/description/template-text
    fields, live placeholder-aware preview); each MANUAL card gains a
    Deactivate/Reactivate button (hidden for AUTOMATIC/system rows); the
    delivery log's event-type filter and column now label by whichever
    template's own `name` matches a log row's `eventKey` (falls back to
    the raw key for a since-hard-deleted row, which can't actually happen
    given soft-delete-only, but kept as a safe fallback) instead of a
    hardcoded 3-item list.
  - **Send Notification** (`admin/notifications/send/` — `recipients.ts`,
    `queries.ts`, `schema.ts`, `actions.ts`, `panel.tsx`,
    `send-notification-client.tsx`, plus thin `page.tsx` routes at
    `/admin`, `/dean`, `/lecturer`): see the CLAUDE.md subsection above
    for the full design. `nav-items.ts` gained a `lecturerHref` field
    (mirroring the existing `deanHref`, since this is the first feature
    shared across all three of ADMIN/DEAN/LECTURER at once) and one new
    "Send Notification" nav entry using both; `app-shell.tsx`'s href
    resolution gained the matching DEAN > LECTURER > default precedence.
    `admin/layout.tsx`/`dean/layout.tsx`/`lecturer/layout.tsx` each gained
    `notification.send.manual` in their section-permission list.
  - Tests: `lib/whatsapp-templates.test.ts` rewritten for the new
    registry-based API (34 cases — AUTOMATIC/MANUAL placeholder
    validation, `slugifyEventKey`, `placeholdersFor`).
    `lib/whatsapp-notify.test.ts` updated for the `eventKey` rename and
    gained a `sendManualNotification` suite (per-recipient fill,
    no-phone/disabled-feature skip-not-fail, className/facultyName
    filling). `admin/whatsapp/actions.test.ts` rewritten/extended (32
    cases — the `eventKey`-keyed update/reset behavior including the
    MANUAL-vs-AUTOMATIC placeholder-set distinction, the full
    `createWhatsAppTemplate` suite for both trigger kinds and every
    rejection reason, deactivate/reactivate including the system-template
    guard). New `admin/notifications/send/actions.test.ts` (18 cases —
    permission gates; ADMIN unscoped for individual/class/faculty sends
    across both recipient kinds; DEAN scoped via the real
    `classDeanWhere`/`studentDeanWhere` where-shapes (partial-mocked
    `lib/dean-scope.ts` keeping the real pure where-builders, only
    `getDeanDepartmentIds` mocked) including the out-of-scope-class and
    out-of-scope-faculty rejections; LECTURER scoped to own assignments
    for both "my course" and individual-student picks, the
    zero-assignments-means-NOT_FOUND-never-everyone case, and the
    never-LECTURER-recipient/never-FACULTY-scope guards; the
    recipient-preview action's count/sample/skip shape). `lib/
    permissions.test.ts` gained `notification.send.manual` coverage and
    the DEAN exact-grant-list pin was updated. Full suite: 891 passing
    (one unrelated pre-existing ExcelJS-cold-start timeout flake in
    `admin/auto-timetable/preview-export.test.ts` when run under full-
    suite parallel load — passes cleanly in isolation, same "one-time
    module-load cost under Vitest" note already on that file from an
    earlier phase). `tsc --noEmit` and a full-repo ESLint pass are clean
    (only the 5 pre-existing, unrelated `react-hooks/incompatible-library`
    warnings on other files' `form.watch()` usage).
  - Verified: the migration was applied to and confirmed against the real
    dev DB (not simulated) — the 3 built-in rows' `eventKey`/`name`/
    `isSystem`/`templateText` (including the one already-edited row)
    inspected directly post-migration, and the new permission's grants to
    ADMIN/DEAN/LECTURER confirmed directly via a Prisma read. `OR: []`'s
    "matches zero rows" semantics (the load-bearing safety property behind
    every LECTURER-tier zero-assignment guard) was verified against the
    real DB with a throwaway count query before relying on it, not assumed
    from memory. `/admin/notifications/send`, `/dean/notifications/send`,
    `/lecturer/notifications/send`, and `/admin/whatsapp` were all
    confirmed to compile and correctly redirect unauthenticated requests
    under a real dev server.
  - Not yet visually verified end-to-end in a real logged-in browser
    session (the compose form's pill-row scope switching, the live
    recipient-count preview, the confirm-and-send dialog, the Templates
    tab's new Create/Deactivate/Reactivate controls) — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log for anything needing a real session; see
    the chat response for the manual testing plan handed to the user.

New feature — Student Active/Inactive status (branch
  `feature/student-active-status`): see CLAUDE.md's Business rules
  section's new `Student.isActive` bullet above for the full
  current-state design — this entry is the changelog.
  - **Schema**: `Student.isActive Boolean @default(true)` (migration
    `20260827090000_student_is_active`, additive, no backfill needed —
    every existing student defaults to active, unaffected).
  - **`lib/enrollment.ts`**: `autoEnrollStudentIntoClassCourses` now
    fetches the student first and returns `[]` immediately for an
    inactive one, before even looking at course assignments — the one
    choke point every caller (registration, class transfer via
    `admin/enrollments/actions.ts`, student bulk import) goes through.
    `autoEnrollClassIntoAssignment`'s own `tx.student.findMany` gained
    `isActive: true` in its `where` — covers every one of its callers
    (manual Add Assignment, Bulk Assign, Open Semester wizard, Workload
    Import's `finalizeWorkloadImport`) with one change.
  - **`admin/students/actions.ts`**: new `deactivateStudent`/
    `reactivateStudent` (`students.manage`, audited as
    `STUDENT_DEACTIVATED`/`STUDENT_REACTIVATED`) — a plain `isActive`
    flip, nothing else touched (no cascade to `User.isActive`, no
    enrollment changes).
  - **`admin/students/panel.tsx`**: `StudentsSearchParams` gained
    `status` (`"active"` | `"inactive"` | unset-for-all), same
    `useUrlTableState`-driven filter convention as every other status
    filter in this app (Courses, Users, WhatsApp delivery log).
  - **`admin/students/students-client.tsx`**: a Status `Select` filter
    next to the existing Class filter; the table gained a Status column
    (Active/Inactive `Badge`) and a per-row `DropdownMenu` (Deactivate/
    Reactivate) — same `DropdownMenuTrigger render={<Button
    variant="ghost" size="icon-sm" />}` idiom as Rooms/Campuses/Shifts.
  - Tests: `lib/enrollment.test.ts` gained a dedicated
    "never enrolls an inactive student" case for
    `autoEnrollStudentIntoClassCourses` and updated `fakeTx()`'s default
    mock (active by default, so every pre-existing test in that file
    needed no change) plus the `isActive: true` where-clause assertion
    for `autoEnrollClassIntoAssignment`. `admin/students/actions.test.ts`
    gained a `deactivateStudent`/`reactivateStudent` suite (permission
    gate + audit payload for both). Full suite: 903 passing. `tsc
    --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; the migration WAS applied to and verified
    against the real dev DB (a genuine `prisma migrate deploy` run).

Bug fix — new-student registration failing with a generic error right
  after Student Active/Inactive status shipped (branch `main`): a live
  report — registering a brand-new student (a real, previously-unused
  student ID, on a class that genuinely exists) failed every time with
  a plain "Something went wrong. Please try again." toast, no specific
  reason shown.
  - **Investigated and ruled out, with direct evidence, before touching
    any code**: (1) production migration not applied — checked the
    GitHub Actions run for the exact deployed commit via the public
    `api.github.com/repos/.../actions/runs` endpoint (this repo is
    public); the deploy job (which runs `prisma migrate deploy` against
    `.env.production` under `set -euo pipefail`, before restarting
    containers) completed with `conclusion: "success"`, ruling out a
    missing-column mismatch on production. (2) a permission/session
    error — `requirePermission` only ever throws `UNAUTHENTICATED`/
    `FORBIDDEN`, both of which `lib/action-error.ts` translates to a
    SPECIFIC toast, not the generic fallback — so neither fired. (3) a
    form/validation bug — the exact reported input (gender, phone,
    class) was replicated against a real Prisma-connected DB inside a
    deliberately-rolled-back transaction (mirroring `registerStudent`'s
    real body byte for byte) and completed with zero errors.
  - **Root cause**: `registerStudent`'s `prisma.$transaction(...)` call
    had no explicit timeout margin (Prisma's tight defaults: 5s timeout,
    2s `maxWait`). The Student Active/Inactive feature added a genuinely
    NEW round-trip inside it — `autoEnrollStudentIntoClassCourses` now
    does a `tx.student.findUnique` (the isActive guard) before its
    existing queries — tipping a previously-fast-enough transaction into
    the exact "Transaction already closed"/timeout failure class this
    codebase has hit and fixed TWICE before on Neon's pooled
    `DATABASE_URL` connection (see the transaction-timeout convention
    above) — an unrecognized raw Prisma error, re-thrown as-is since
    `registerStudent`'s catch only special-cases `P2002`, landing on the
    client as the generic fallback. A second call site was found with
    the identical new exposure: `transferEnrollment`
    (`admin/enrollments/actions.ts`, class transfer) also calls
    `autoEnrollStudentIntoClassCourses` inside an equally un-margined
    `$transaction`. Both had ZERO existing test coverage before this fix
    — a real gap that let this ship unnoticed.
  - **Fix**: both transactions now pass the existing
    `BULK_TRANSACTION_OPTIONS` (`lib/db.ts`) as their second argument,
    the same established, already-proven pattern used by every other
    interactive transaction in this codebase that carries this risk —
    no new constant, no bespoke per-site tuning, per the existing
    convention. Both call sites are single-row (not a batch loop), which
    is why they were correctly excluded from the original transaction-
    timeout audit — the margin is applied here specifically because the
    isActive feature changed their risk profile by adding the extra
    round-trip, documented inline at both call sites.
  - New tests (neither function had any before): `admin/students/
    actions.test.ts` gained a `registerStudent` suite (permission gate,
    create + auto-enroll + both audits, P2002 -> `STUDENT_NO_TAKEN`, and
    the `BULK_TRANSACTION_OPTIONS` assertion) with the file's `@/lib/db`
    mock extended to a real `$transaction`/`tx.student.create` shape and
    a new `@/lib/enrollment` mock. `admin/enrollments/actions.test.ts`
    gained a `transferEnrollment` suite (NOT_ACTIVE guard, the full
    demote-old/create-new/move-student/auto-enroll sequence, permission
    gate, and the same `BULK_TRANSACTION_OPTIONS` assertion), same mock
    extension pattern. Full suite: 912 passing (9 new). `tsc --noEmit`
    and ESLint on the touched files are clean.
  - Diagnosis was performed with a temporary, read-only-in-intent
    reproduction script (a real `$transaction` running `registerStudent`'s
    exact body against a live DB, forced to roll back at the end via a
    deliberate thrown error, with a post-rollback existence check
    confirming nothing was persisted) — deleted immediately after use,
    never committed.

New feature — "Move semester" bulk action on Course Plans (branch
  `main`): see the "ClassCoursePlan is a reusable curriculum template"
  business rule above for the full current-state description — this entry
  is the changelog. Re-points EVERY `ClassCoursePlan` row for one class at
  a source `semesterNumber` (1..8 batch level, NOT the academic-calendar
  Semester's 1/2) to a target `semesterNumber` in one action — the
  "bulk-fix a data-entry mistake" case (entered the whole plan under the
  wrong level).
  - **`app/(app)/admin/course-plans/actions.ts`**: two new Server
    Actions, both gated on `curriculum.manage` (same key as every other
    action in this file — no new permission), input validated with a
    shared `moveSemesterPlanSchema` Zod object (`classId`, `sourceSemesterNumber`
    /`targetSemesterNumber` each `int().min(1).max(8)`).
    `previewMoveSemesterPlan` (read-only) returns
    `MoveSemesterPlanPreview` — the source course list, the target
    level's current course count, the exact source courses already
    present at the target (`duplicateCourseNames`, skipped on move),
    `movingCount`, and the downstream-impact counts: `assignmentCount`
    (existing `LecturerCourseAssignment` rows for THIS class referencing
    any moved course) + `timetableSlotCount` (`TimetableSlot`s hanging
    off those). `moveSemesterPlan` re-fetches source/target fresh
    (never trusts the preview), throws `SAME_SEMESTER` /
    `NO_COURSES_AT_SOURCE` as guards, then in ONE
    `prisma.$transaction([...])` does a `deleteMany` of the duplicate
    source rows (a source course already at the target can't have its
    `semesterNumber` updated — collides with the existing target row on
    `@@unique([classId, semesterNumber, courseId])`) + an `updateMany`
    of the rest to the target level. Two bounded statements regardless of
    plan size (no per-row loop), so `BULK_TRANSACTION_OPTIONS` is
    deliberately NOT used — same reasoning as every other bounded
    transaction in this app. Audited via `lib/audit.ts` as
    `COURSE_PLAN_SEMESTER_MOVED` (entity `Class`, `oldValue` =
    source level + course count, `newValue` = target level +
    moved/skipped counts + moved course names, `userId` = the admin).
    Assignments/timetable slots are NEVER modified — they key on the
    academic-calendar `semesterId`, not `semesterNumber` — which is
    exactly why the preview surfaces a warning count for the admin to
    reconcile those separately rather than the action silently leaving
    them stale.
  - **`app/(app)/admin/course-plans/move-semester-dialog.tsx`** (new
    client component, mirrors `admin/classes/bulk-period-dialog.tsx`'s
    "separate dialog file importing `type` from `./actions`" pattern): a
    "Move semester" button on the Course Plans page (next to "Copy plan
    from another class") opens it. From-semester picker (defaults to the
    page's currently-selected level), to-semester picker (source level
    excluded from its options; changing the source resets the target). A
    `useEffect` re-fetches `previewMoveSemesterPlan` whenever both are
    chosen and differ, with a `cancelled` guard against a stale
    response; stale preview is cleared in the picker `onValueChange`
    handlers (events, not the effect) so nothing is set synchronously in
    the effect body except the single documented `loadPreview` call
    (same `eslint-disable react-hooks/set-state-in-effect` pattern as
    `auto-timetable-generator-client.tsx`). The dialog shows the source
    course list, an empty-source "nothing to move" state, the
    merge/duplicate-skip breakdown against the target level, and the
    amber downstream-assignment warning. On confirm it toasts
    "Moved N courses to Semester Y — K duplicates … skipped", navigates
    the page to the target level, and `router.refresh()`es.
  - Tests: `app/(app)/admin/course-plans/actions.test.ts` gained a
    `previewMoveSemesterPlan` suite (SAME_SEMESTER guard, the full
    preview shape incl. the `{ in: [...] }` where-clauses on both
    downstream `count` calls, and the "source level empty -> skip the
    count queries entirely" case) and a `moveSemesterPlan` suite
    (permission-key check, SAME_SEMESTER/NO_COURSES_AT_SOURCE guards,
    the delete-duplicates + update-the-rest happy path with exact
    `deleteMany`/`updateMany` args, the target-empty no-delete case, the
    all-duplicates no-update case, and the exact
    `COURSE_PLAN_SEMESTER_MOVED` audit payload). The `@/lib/db` mock
    gained `classCoursePlan.deleteMany`/`updateMany`,
    `lecturerCourseAssignment.count`, `timetableSlot.count`, and a new
    `@/lib/audit` mock. Full suite: 922 passing (10 new). `tsc --noEmit`
    and ESLint on the touched files are clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; the pure action logic + the audit/
    transaction shape are covered by the new tests.

Display change — Classes table gets server-side filtering + pagination
  (branch `main`): the Academic Structure > Classes tab table was
  converted from a render-everything list to the shared server-paginated
  table toolkit (`lib/pagination.ts` + `lib/use-url-table-state.ts` +
  `TablePagination`/`TableSearchInput`), same pattern as Students/
  Enrollments/Users/Audit Logs — see the "Table conventions" bullet above
  (Classes moved from the "NOT converted" list to "Server-paginated so
  far"). Filters (all URL-synced, all ANDed, page resets to 1 on any
  filter/search change): free-text search on `name`/`batchCode`/`section`,
  Program (`SearchableSelect`, `programId`), Mode (`studyMode` FT/PT),
  Period (`period` MORNING/AFTERNOON), Semester (`currentSemesterNumber`
  1..8), Status (active = `deletedAt: null` / inactive = `{ not: null }`;
  default unset = both, unchanged from before). The `Select`-based
  filters use the `"all"` sentinel + `value === "all" ? "" : value`
  translation the convention documents; Program passes `""` straight
  through.
  - `admin/classes/panel.tsx` now takes `searchParams` (widened
    `ClassesSearchParams` interface), builds a `Prisma.ClassWhereInput`,
    and `findMany({ where, skip, take })` + `count({ where })`. It ALSO
    fetches `allClasses` (every class, `include: { program: true }`,
    unfiltered) — the "Bulk update period" dialog does its own
    client-side FT/active filtering over the whole set and can't work off
    just the visible page — and resolves the `editClassId` deep-link
    target via a direct `findUnique` (with the `program`/`room.campus`
    includes the edit form needs), since that class may be filtered out
    or on another page. `admin/structure/page.tsx` widened its
    `searchParams` type and passes the whole param object through to
    `ClassesPanel`.
  - `admin/classes/classes-client.tsx`: `editClassId?: string` prop
    replaced by `editClass: ClassWithProgram | null` (server-resolved
    row, not an id looked up in the page's own rows); new `allClasses`,
    `total`, `page`, `pageSize` props; `useUrlTableState` wired to a
    filter row above the table and a `TablePagination` inside the table
    border. `BulkPeriodDialog` now receives `allClasses`. Empty state
    distinguishes "No classes yet" (`allClasses.length === 0`) from "No
    classes match these filters".
  - No schema change, no new permission, no action change — `createClass`
    /`updateClass`/`deactivate`/`reactivate` and their tests are
    untouched. No new test file (this is a display-only change and the
    codebase has no `.tsx`/panel unit tests); `tsc --noEmit`, ESLint
    (only the pre-existing `react-hooks/incompatible-library`
    `form.watch()` warning on this file, not introduced here), and the
    full Vitest suite (922 passing, unchanged) are clean.
    `/admin/structure?tab=classes` (plain and with
    `mode`/`status`/`page`/`pageSize` params) compiles and serves a clean
    auth redirect under a real dev server.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.

New feature — Daily Log leave notices link real timetable sessions;
  leave hours are computed from scheduled session durations, snapshotted
  (branch `main`): see the Faculty Daily Log business rule's new "Leave
  hours are computed from linked timetable sessions at logging time"
  bullet above for the full current-state description — this entry is the
  changelog. Before starting: verified against the code that NO
  "total-hours summary" existed on the "My Leave Notices" widget yet (the
  request's "added in the last change" premise was false — the widget was
  a plain Date/Faculty/Note/Logged-by table), so the summary is built
  fresh here, not "updated".
  - **Schema** (migration `20260830230016_daily_log_leave_sessions`,
    applied to the dev DB via a real `prisma migrate dev`):
    `DailyLogEntry.leaveHours Decimal?(5,2)` — the snapshot total, null
    for note-only / NOTE / PROBLEM entries. New `DailyLogEntrySession`
    join table: `dailyLogEntryId` (Cascade), nullable `timetableSlotId`
    (`SetNull` on slot delete — never Cascade, so historical leave detail
    survives a timetable edit), plus per-session SNAPSHOT columns
    `courseName`/`className`/`startTime`/`endTime`/`hours Decimal(5,2)`.
    `TimetableSlot` gained the inverse `dailyLogEntrySessions` relation.
  - **`lib/leave-hours.ts`** (new, pure, unit-tested in
    `lib/leave-hours.test.ts`): `sessionDurationHours(start, end)`
    (span in hours, never negative — reuses `timeToMinutes` from
    `lib/timetable-conflicts.ts`, the one HH:MM parser), `sumSessionHours`
    (sum + 2dp round so `1.5+1.5 = 3`), `formatLeaveHours`
    ("12.5 hours"/"1 hour"), `dayOfWeekFromISODate` (a "YYYY-MM-DD"
    string -> the schema `DayOfWeek` enum via `getUTCDay`, tz-independent).
    Duration comes from the slot's OWN `startTime`/`endTime` (not a
    `Shift` lookup — `TimetableSlot` has no FK to `Shift`, and the slot's
    stored times are its real length regardless of where they came from).
  - **`admin/daily-log/queries.ts`**: `fetchLeaveSessionSlots({lecturerId
    |studentId, entryDate})` — the ONE resolver of "which sessions could
    this leave cover" (lecturer: every session they teach that day;
    student: their class's sessions that day, via `Student.classId`; both
    scoped to the active `Semester`), shared by the form preview AND the
    create re-validation so they can't diverge. `toLeaveNoticeSessionOptions`
    maps slots to `{course, class, time, hours}`. `getDailyLogEntries` /
    `getMyLeaveNotices` / `getMyLeaveNoticesForStudent` now `include`
    `sessions` and serialize `leaveHours` + each `session.hours` from
    Decimal to number (`serializeDailyLogEntry`/`serializeSessions`, per
    `lib/serialize.ts`'s established Decimal-across-the-boundary rule).
    New `getMyLeaveHoursSummary(userId, {forStudent})` —
    `prisma.aggregate({_sum: {leaveHours}})` over ALL the person's leave
    notices in the active semester's date range (falls back to all-time
    when there's no active semester), for the widget's "N hours of leave
    this semester" line (the widget lists 5, totals every one).
  - **`admin/daily-log/actions.ts`**: new `getLeaveNoticeSessions`
    action (same `dailylog.create` gate) for the form's live lookup.
    `createDailyLogEntry` gained a `sessionIds` input
    (`z.array(z.string()).optional()` — never `.optional().default([])`,
    which breaks zodResolver generics); for a LEAVE_NOTICE it re-resolves
    those ids through `fetchLeaveSessionSlots` (drops anything not a real
    session for that person/day), computes `leaveHours` as the summed
    span, and writes the entry + `DailyLogEntrySession` rows in one
    `$transaction` — ONLY when there are session rows; the common
    note/problem path stays a plain single `create` (which is why every
    pre-existing NOTE test in `actions.test.ts` passed unchanged).
    `DAILYLOG_CREATED` audit `newValue` gained `leaveHours` +
    `sessionCount`.
  - **`admin/daily-log/daily-log-client.tsx`**: below the Date field, for
    a LEAVE_NOTICE with a person + date, a `useEffect` calls
    `getLeaveNoticeSessions` (cancel-guarded against a stale response,
    `eslint-disable react-hooks/exhaustive-deps` for the stable `form`
    ref) and renders a "Select all" + per-session checkbox list with a
    live `formatLeaveHours` total; a day with no sessions shows the
    "will be logged as a note-only leave entry (no hours)" fallback text.
    The list table's Title cell gained a "{hours} — {course} {time} · …"
    line for LEAVE_NOTICE entries with `leaveHours != null`.
  - **`app/(app)/page.tsx`** (Lecturer dashboard) + **`app/(app)/student/
    page.tsx`**: the "My Leave Notices" widget gained a header
    "{N} hours of leave this semester" line (from `getMyLeaveHoursSummary`,
    only shown when > 0) and Sessions/Note + Hours columns replacing the
    bare Note column.
  - Tests: `lib/leave-hours.test.ts` (new — every pure helper incl. the
    negative-range and float-drift cases, the tz-independent
    date->DayOfWeek mapping). `admin/daily-log/queries.test.ts` extended
    (Decimal->number serialization of a linked session's hours + the
    entry's `leaveHours`; `fetchLeaveSessionSlots` lecturer/student
    day+active-semester where-shapes and the missing-date / unresolved-
    student short-circuits; `toLeaveNoticeSessionOptions` duration math;
    `getMyLeaveHoursSummary` active-semester-scoped vs all-time fallback).
    `admin/daily-log/actions.test.ts` extended (server-side slot
    re-resolution + snapshot + summed `leaveHours`; a bogus submitted
    slot id dropped; the no-sessions plain-create fallback with
    `leaveHours: null`; `sessionIds` ignored for a NOTE). Full suite:
    943 passing (was 922). `tsc --noEmit` and ESLint clean (only the
    pre-existing `react-hooks/incompatible-library` `form.watch()`
    warning). `/admin/daily-log`, `/dean/daily-log`, `/`, `/student` all
    compile and serve a clean auth redirect under a real dev server.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log.
  - Follow-up fix: the Add-entry dialog got tall enough (Type + About +
    Date + the new "Sessions covered" list + Note) to overflow the
    viewport with no way to scroll to Save. Scoped fix on the daily-log
    `DialogContent` only (`max-h-[90dvh] overflow-y-auto`) — NOT the
    shared `components/ui/dialog.tsx`, whose absolutely-positioned close
    button would scroll away from ~20 other dialogs — plus a
    `max-h-52 overflow-y-auto` cap on the session list itself so a
    lecturer with many sessions scrolls that list internally rather than
    ballooning the dialog.

New feature — "Send credentials" over WhatsApp for lecturer accounts,
  with sent-password flagging (branch `main`): see the WhatsApp
  Notifications section's new "Lecturer login credentials" bullet above
  for the full current-state design — this entry is the changelog.
  - **Schema** (migration `20260831120000_lecturer_credentials_send`,
    additive, applied to the dev DB via `prisma migrate deploy`):
    `User.passwordSentAt DateTime?` (mark-as-used flag for the current
    temp password, cleared on every reset) and
    `WhatsAppSettings.domainName String?` (the configurable `{domainName}`
    shown in the message). The migration also seeds one new
    `whatsapp_message_templates` row, `LECTURER_LOGIN_CREDENTIALS`
    (`trigger_kind = AUTOMATIC`, `is_system = true`), with the exact
    Somali message text via a `$creds$…$creds$` dollar-quoted literal —
    verified byte-identical (529 chars) to
    `LECTURER_LOGIN_CREDENTIALS_DEFAULT` in `lib/whatsapp-templates.ts`
    and clean against its own 6-placeholder set.
  - **`lib/whatsapp-templates.ts`**: new `LECTURER_LOGIN_CREDENTIALS`
    entry in `AUTOMATIC_EVENTS` (placeholders `academicYear`,
    `semesterName`, `domainName`, `username`, `tempPassword`,
    `facultyName`). Registered as AUTOMATIC — not MANUAL — specifically
    because MANUAL templates are locked to the one shared
    `MANUAL_TEMPLATE_PLACEHOLDERS` set and are sent only via the generic
    Send Notification compose form; this event needs its own
    credential-specific placeholder set, a coded default to reset to, and
    a dedicated trigger point. It IS sent by an explicit admin click,
    not a passive hook, but the CLAUDE.md rule ("a new automatic type
    starts with a real code change: a new notify function + an
    `AUTOMATIC_EVENTS` entry, THEN a template row") is satisfied exactly.
  - **`lib/whatsapp-notify.ts`**: new `sendLecturerCredentials(params)`
    — like `sendManualNotification`, it's called from a Server Action
    the admin waits on, so it returns `{ enqueued }` and never throws;
    resolves the template through the same
    `getEffectiveAutomaticTemplate` cache + fallback and enqueues via the
    same `enqueue` helper (phone-number / `enabled` toggle fully
    respected).
  - **`admin/whatsapp/actions.ts`**: new `setWhatsAppDomain(domain)`
    (`whatsapp.manage`, audited `WHATSAPP_DOMAIN_UPDATED`, trims / clears
    to null). `whatsapp-client.tsx` gained a "Login domain" card
    (input + Save) above the Tabs.
  - **`admin/lecturer-accounts/actions.ts`**: `sendLecturerCredentials`
    (single) and `sendLecturerCredentialsBatch` ("Send all"), both
    `user.manage`. Resolve `{facultyName}` from `Lecturer.departmentId`
    first, else any assigned class's `program.department`, else blank;
    `{academicYear}`/`{semesterName}` from the active `Semester` +
    `academicYear`; `{domainName}` from settings (throws
    `DOMAIN_NOT_CONFIGURED` if unset). The temp password is passed from
    the client (the admin's still-open results dialog) — never persisted
    in plaintext, consistent with the existing print/CSV flow.
    `passwordSentAt` is stamped only when the row is actually enqueued;
    `LECTURER_CREDENTIALS_SENT` audited per lecturer. Guard:
    `mustChangePw === false` -> hard `PASSWORD_CHANGED` (force does not
    override); `passwordSentAt` set + not `force` -> soft `ALREADY_SENT`
    (force overrides). `resetLecturerPassword` now also sets
    `passwordSentAt: null`.
  - **`admin/lecturer-accounts/lecturer-accounts-client.tsx`**: a
    per-row "Send credentials" cell (idle -> "Send credentials"; after
    send -> "Sent ✓ · Resend"; `ALREADY_SENT` -> amber "Already sent —
    Resend anyway" behind a `window.confirm`; `PASSWORD_CHANGED` -> amber
    "use Reset Password", no resend) in both the batch and single results
    dialogs, plus a "Send all credentials" button. Disabled with a hint
    when WhatsApp is off or the domain is unset (`panel.tsx` now also
    fetches `WhatsAppSettings`). The main lecturer list shows a subtle
    "· credentials sent" note next to an account's status when
    `passwordSentAt` is set.
  - Tests: `lib/whatsapp-templates.test.ts` (registry now has 4 keys;
    `LECTURER_LOGIN_CREDENTIALS` placeholder set); `lib/whatsapp-notify.test.ts`
    (`sendLecturerCredentials` fills the seeded template, no leftover
    tokens, `enqueued:false` on no-phone / disabled);
    `admin/whatsapp/actions.test.ts` (`setWhatsAppDomain` permission /
    trim / clear / audit); `admin/lecturer-accounts/actions.test.ts`
    (permission gate, `DOMAIN_NOT_CONFIGURED`, happy path fills + stamps
    + audits, `ALREADY_SENT` soft-block then force, `PASSWORD_CHANGED`
    hard-block, no-flag-when-not-enqueued, faculty fallback to a class's
    program department, batch per-lecturer status collection,
    reset clears `passwordSentAt`). Full suite green (963 passing; the
    one unrelated ExcelJS cold-start flake in
    `admin/auto-timetable/preview-export.test.ts` passes in isolation, as
    already noted in this log). `tsc --noEmit` and ESLint clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-requires-a-real-authenticated-request constraint
    noted throughout this log; the migration WAS applied to and verified
    against the real dev DB (seeded row inspected directly, byte-match
    confirmed).

Follow-up — persistent "Send credentials" entry point on the Lecturer
  Accounts table (branch `main`): the "Send credentials" action was only
  reachable inside the transient post-generation results popup; once
  closed, the only way to (re)send was `resetLecturerPassword`, which
  needlessly invalidates a still-unused temp password. Added an
  always-reachable entry point on the main table — same underlying
  send/block/resend logic, just triggerable anytime (same spirit as the
  workload-import pending-auto-generate card fix).
  - **Schema** (migration `20260831140000_lecturer_pending_credential`,
    additive): `User.pendingCredential TEXT` — AES-256-GCM ciphertext of
    the account's current admin-issued temp password. New
    `lib/credential-crypto.ts` (`encryptCredential`/`decryptCredential`/
    `credentialStoreConfigured`, key from `CREDENTIAL_ENCRYPTION_KEY`,
    64-hex or base64, no-op returning null when unset). This is the ONE
    documented exception to "temp passwords never persisted" — never
    plaintext, decrypted server-side only, wiped on the lecturer's
    `changePassword` and on `resetUserPassword`/`resetLecturerPassword`.
  - **`admin/lecturer-accounts/actions.ts`**: generate + reset now also
    write `pendingCredential: encryptCredential(tempPassword)`.
    `sendLecturerCredentials`' `tempPassword` is now optional — omitted
    from the table, where the server resolves it from the decrypted
    stored credential (`resolveTempPassword`); `NO_STORED_CREDENTIAL`
    when neither is available. `sendLecturerCredentialsBatch` items'
    `tempPassword` likewise optional (new `no_stored_credential` status).
    Block rules unchanged: `mustChangePw === false` -> hard
    `password_changed` (force can't override); `passwordSentAt` + !force
    -> soft `already_sent`.
  - **`admin/lecturer-accounts/panel.tsx`**: passes a ciphertext-free row
    shape (`hasStoredCredential: boolean`, never the blob) +
    `credentialStoreReady` (from `credentialStoreConfigured()`).
  - **`lecturer-accounts-client.tsx`**: per-row "Send credentials" in the
    main table's action cell (base state derived from the row's
    `mustChangePw`/`passwordSentAt`; "Reset password to send" when no
    stored credential; "Send unavailable" when the key isn't configured),
    plus a "Send credentials to all eligible (N)" bulk button above the
    table (targets `mustChangePw && !passwordSentAt && hasStoredCredential`;
    sends lecturerId-only items, server decrypts each). `router.refresh()`
    after a table send so `passwordSentAt` / the "· credentials sent"
    note update. Resend-confirm copy softened (the SAME still-valid
    credential can now legitimately be re-sent).
  - **`change-password/actions.ts`** and **`admin/users/actions.ts`
    `resetUserPassword`**: also set `pendingCredential: null`.
  - **`.env.production.template`**: documented `CREDENTIAL_ENCRYPTION_KEY`
    (optional — feature degrades gracefully without it).
  - Tests: new `lib/credential-crypto.test.ts` (round-trip, random IV,
    tamper/junk/wrong-key -> null, no-key no-op, key-format validation).
    `admin/lecturer-accounts/actions.test.ts` gained: generate/reset
    write an encrypted `pendingCredential`; `sendLecturerCredentials`
    uses the decrypted stored credential when the caller supplies none;
    `NO_STORED_CREDENTIAL` when neither is available; batch resolves each
    row's stored credential for lecturerId-only items.
    `change-password`/`admin/users` reset tests updated for the
    `pendingCredential: null` clear. Full suite 974 passing; `tsc` +
    ESLint clean. Migration applied to the dev DB.
  - Not visually verified end-to-end in a browser (same
    `next/navigation`-needs-a-real-session constraint noted throughout).

Change — Timetable "super filter" report view is now a GRID, not a flat
  card list (branch `main`): the admin/dean Timetable view's Now/Day/Shift/
  Full-week filtered result set now renders as Shift-rows x Day-columns
  grids — the SAME `components/timetable/schedule-grid.tsx` (`ScheduleGrid`)
  the Build Timetable drag-and-drop tool uses, in read-only mode
  (`interactive={false}`: no drag targets, no draggable chips), instead of
  a second grid implementation. Every existing filter (Class/Lecturer/
  Room/Campus/Day + the Now/shift/Full-week quick-select) is unchanged —
  it just determines WHICH grid(s) render and which cells populate.
  - **Multi-class handling (decided): one grid per (studyMode, period)
    "structure group".** The grid's day COLUMNS come from
    `VALID_DAYS_BY_STUDY_MODE[studyMode]` and its shift ROWS from the
    shifts for that studyMode (+ period for FT), so two classes can only
    share a grid's axes when they share that structure. Classes that DO
    share it are combined into ONE grid (each card shows its class label)
    — the more useful "everything on in this shift right now, across the
    faculty" view, and it avoids a wall of near-identical single-row
    grids. Different structure -> its own grid, stacked (like the
    auto-generate multi-class overview). A single matching class is
    trivially one grid; legacy classes with no studyMode fall into an
    "Unspecified" group over `ALL_DAYS_ORDER`.
  - **New pure module `admin/timetable/now-grid.ts`** (`buildNowGrids` +
    `rowIdForSession`, DB-free, unit-tested) does the grouping/row/day
    layout — shared by the client (renders each group with
    `<ScheduleGrid>`) and the server (`exportTimetable` emits one sheet
    per group in the same shape), so the on-screen grid and its Excel
    export can never disagree. When a structure group has no matching
    Shift template, rows are synthesized from the sessions' own distinct
    time ranges so the grid still renders.
  - **`ScheduleGrid` additions**: `ScheduleGridSession.status?` ("NOW" |
    "NEXT") -> a badge + green/`primary` accent WITHIN the session's cell
    (replacing the old flat-list top badges); `.className?` -> a muted
    class-label line, shown only when a grid combines >1 class; optional
    `onEditSession`/`onDeleteSession` -> a small ⋯ Edit/Delete menu on
    each full-scale card even when `interactive={false}` (reopens the
    pre-existing single-slot Add/Edit dialog / delete flow — this view
    is read-only in the drag-and-drop sense, but per-slot edit/delete is
    preserved, not silently dropped). Compact/`CompactSessionChip` also
    pick up the NOW accent. No behavior change for the interactive
    builder / auto-generate preview (they never set `status`/`className`
    /`onEditSession`).
  - **Excel export** (`exportTimetable`, `admin/timetable/actions.ts`):
    rewritten from a flat 10-column table to one grid-shaped sheet per
    structure group — row 1 = `["Shift", ...dayHeaders]`, one row per
    shift, each cell = the joined `"HH:MM–HH:MM  Course — Lecturer
    (Room — Campus) [NOW|NEXT]"` for sessions in that (shift, day). Same
    three-branch Now/Shift/Full-week + Day resolution and same
    `getSlotsForExport` scope query as before. No matching sessions ->
    one header-only `"Shift"` sheet, still never throws. (Still Excel
    only — no PDF export was ever built for this view.)
  - **`now-view-client.tsx`**: the flat `SessionCard` list is gone;
    renders `gridGroups.map(...)` with a `<ScheduleGrid interactive={false}>`
    per group (a group heading shown only when there's >1 group). The
    quick-select bar, filter row, header/count line, "no shift templates"
    banner and empty state are unchanged.
  - Tests: new `admin/timetable/now-grid.test.ts` (grouping/ordering,
    combined-grid class labels, real-vs-synthesized rows, day resolution
    per studyMode, `rowIdForSession`); `admin/timetable/actions.test.ts`'s
    `exportTimetable` suite rewritten for the grid-sheet shape (per-group
    sheets, NOW/NEXT markers, Day-wins-over-now, shift windows, the
    FT/PT split into separate sheets, header-only empty/unassigned-dean).
    Full suite green (983 passing + the one pre-existing unrelated
    ExcelJS cold-start flake that passes in isolation); `tsc` + ESLint
    clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the grid layout, NOW/NEXT highlighting, and
    export shape were verified via unit tests against real `XLSX.read`
    round-trips.

Change — Timetable WhatsApp notifications are MANUAL, per-batch, and
  rate-limited to one message per 5 seconds (branch `main`): the automatic
  "every timetable slot edit fans out a WhatsApp to the class" behavior is
  gone — see the WhatsApp Notifications section's "Trigger points" bullet
  above for the full current-state design; this entry is the changelog.
  - **Removed the automatic trigger**: `createTimetableSlot`/
    `updateTimetableSlot`/`deleteTimetableSlot`/`clearClassTimetable`
    (`admin/timetable/actions.ts`) and `confirmAutoTimetableBatch`/
    `clearSemesterLevelTimetable` (`admin/auto-timetable/actions.ts`) no
    longer call any notify hook at all. `lib/whatsapp-notify.ts`'s
    `notifyTimetableChange` (student-only, per-class, fire-and-forget) was
    deleted and replaced by `sendTimetableNotifications({recipients,
    changeSummary})` — recipient list resolved by the CALLER (like
    `sendManualNotification`), covers students AND lecturers, returns
    `{enqueuedStudents, enqueuedLecturers, skipped}`, still never throws
    per recipient.
  - **Added "Send timetable notifications"** in two places (both funnel
    into `sendTimetableNotifications`; recipient resolution is the one
    shared `resolveTimetableNotificationRecipients` in
    `admin/timetable/queries.ts`):
    1. **Per semester-number batch** — `SendTimetableNotificationsCard`
       on the Workload Import & Auto-Timetable panel
       (`admin/auto-timetable/send-timetable-notifications-card.tsx`),
       sibling to `ClearSemesterTimetableCard`, gated on
       `timetable.generate`. Chosen as the primary home: it's exactly the
       per-batch scope the request names, it's persistent (survives
       reload, always reachable), and it mirrors the existing "Clear
       timetable for a semester level" card precisely — the two are the
       natural bookends of preparing a batch's timetable.
       `previewSendTimetableBatchNotifications` / `sendTimetableBatchNotifications`
       in `admin/auto-timetable/actions.ts`.
    2. **Per class** — `SendClassTimetableNotificationsButton` next to
       "Clear timetable" on the drag-and-drop Timetable Builder
       (`admin/timetable/build-timetable-client.tsx`), gated on
       `timetable.manage`, scoped to the currently-picked class +
       semester. `previewClassTimetableNotifications` /
       `sendClassTimetableNotifications` in `admin/timetable/actions.ts`.
    Recipients = every `Student` with `isActive: true` in the affected
    class(es) + every lecturer with a `TimetableSlot` in that
    class+semester (deduped, `{className}` = comma-joined list for a
    multi-class lecturer). Dean-scoped via `classDeanWhere` on the class
    lookup. Audited as `TIMETABLE_NOTIFICATIONS_SENT` (one entry per
    click).
  - **Rate limiting**: `whatsapp-service/src/index.ts`'s
    `INTER_MESSAGE_DELAY_MS` raised 1500 -> 5000 (env-overridable) — the
    worker already `sleep()`s that long between each individual send, so
    the queue now drains at one message / 5s regardless of how many rows
    one click enqueued (100 recipients ≈ 8 min). Also added a
    `batchInFlight` guard around `pollAndSend` so overlapping `setInterval`
    ticks can't run batches in parallel (which, at 5s spacing, would
    otherwise re-fetch the same PENDING rows and both double-send and
    defeat the pacing). `.env.example` documents the new var.
  - **Progress/expectation**: the confirm dialog shows student/lecturer/
    with-phone counts, a per-class breakdown, and an estimated wall-clock
    time (`~ceil(withPhoneCount * 5 / 60)` min); the success toast reads
    "Notifications queued for X students and Y lecturers — sending
    gradually (about one every 5 seconds, ~M min). Check the Delivery
    Log." A disabled-feature / zero-phone send toasts a clear no-op
    message instead of a false success.
  - **Duplicate-send guard**: `getRecentTimetableSend(classIds)`
    (`lib/whatsapp-notify.ts`) finds the latest `TIMETABLE_CHANGE` log
    row for those classes in 24h + the still-`PENDING` count. The preview
    surfaces an amber "already queued at [time] ([N] still sending) —
    resend anyway?" banner and the button becomes "Resend anyway"
    (passes `force: true`); the send action independently re-checks and
    throws `RECENTLY_SENT` within `TIMETABLE_RESEND_GUARD_MS` (10 min)
    unless forced (`lib/action-error.ts` maps it to a clear message; the
    client re-fetches the preview so the warning shows).
  - **Other WhatsApp triggers unchanged**: `RESULTS_PUBLISHED`,
    `LEAVE_NOTICE`, `LECTURER_LOGIN_CREDENTIALS`, and the generic manual
    Send Notification flow are all untouched. The `TIMETABLE_CHANGE`
    template row itself is reused (its allowed placeholder set just
    gained `{recipientName}` alongside `{studentName}`, both filled with
    the recipient's own name — a backward-compatible code-only change, no
    migration, no schema change anywhere in this whole change).
  - Tests: `lib/whatsapp-notify.test.ts` — `notifyTimetableChange` suite
    replaced with `sendTimetableNotifications` (per-recipient fan-out,
    both name tokens filled, disabled-feature no-op) + a
    `getRecentTimetableSend` suite (latest-row/pending-count query shape,
    empty-list short-circuit, never-throws). `admin/timetable/actions.test.ts`
    and `admin/auto-timetable/actions.test.ts` — the `notifyTimetableChange`
    assertions became "does NOT send automatically" assertions; new
    describe blocks for `previewClassTimetableNotifications`/
    `sendClassTimetableNotifications` and
    `previewSendTimetableBatchNotifications`/`sendTimetableBatchNotifications`
    (permission gate, dean-scoping, count shape, fan-out to
    `sendTimetableNotifications`, `TIMETABLE_NOTIFICATIONS_SENT` audit,
    the `RECENTLY_SENT` guard + `force` override, no-op when no class has
    a built timetable). Full affected suites green (128 tests across the
    three files); `tsc --noEmit`, ESLint on the changed files, and the
    worker's own `tsc --noEmit` all clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

New feature — "Timetable Ready" WhatsApp notification (branch `main`): a
  LECTURER-ONLY, manual, per-lecturer (or bulk-with-pacing) WhatsApp
  telling a lecturer their timetable for a semester is ready to view —
  fully independent of "Lecturer Login Credentials". See the WhatsApp
  Notifications section's new "Timetable Ready" bullet for the current-
  state design; this is the changelog.
  - **Template**: new `AUTOMATIC_EVENTS.TIMETABLE_READY` in
    `lib/whatsapp-templates.ts` (placeholders `{semesterName}`,
    `{academicYear}`, `{domainName}`, `{facultyName}` — deliberately NO
    `{username}`/`{tempPassword}`), coded default `TIMETABLE_READY_DEFAULT`
    (the exact Somali text from the request). `lib/whatsapp-notify.ts`
    gained `sendTimetableReady(params)` — same "called from a Server
    Action, returns `{enqueued}`, never throws, respects the phone/enabled
    rules via the shared `enqueue`" contract as `sendLecturerCredentials`.
  - **Schema** (migration `20260902120000_timetable_ready`): new
    `LecturerTimetableNotification` model — `(lecturerId, semesterId,
    notifiedAt, notifiedById)`, `@@unique([lecturerId, semesterId])`,
    Cascade on both FKs, `notifiedById` a plain snapshot column (no FK,
    same convention as `WhatsAppNotificationLog`'s polymorphic recipient
    — the audit log is authoritative for "who sent"). This is the
    per-(lecturer, semester) sent-state the UI reads; **`User.passwordSentAt`
    / `User.pendingCredential` (the credentials tracking) are never
    touched by this feature, and vice versa**. The migration also seeds
    the `TIMETABLE_READY` `whatsapp_message_templates` row idempotently,
    `$ttr$…$ttr$` byte-identical to the code default. Migration could NOT
    be applied from the dev environment (no DB connectivity — same
    constraint noted on other recent migrations); `prisma generate` was
    run against the updated schema so the client/types are current. Must
    be applied via `prisma migrate deploy` before rollout.
  - **Actions** (`admin/auto-timetable/actions.ts`, all gated on
    `timetable.generate` — no new permission key):
    `previewSendTimetableReady(semesterNumber)` (read-only — lists every
    lecturer with a built timetable at that `Class.currentSemesterNumber`
    level in the active semester, dean-scoped via a new
    `resolveAffectedBatchLecturers` built on the existing
    `resolveAffectedBatchClasses`; per-lecturer `hasPhone` + `notifiedAt`
    + an `eligibleCount`); `sendTimetableReadyToLecturer(lecturerId,
    semesterNumber)` (single — the lecturer must be in the resolved batch
    list, which IS the scope check → `LECTURER_NOT_IN_BATCH` otherwise);
    `sendTimetableReadyBatch(semesterNumber)` (bulk — re-derives ELIGIBLE
    = has-phone AND no sent-state row for this semester, never trusts a
    client list; loops `deliverTimetableReady` per lecturer). All refuse
    with `DOMAIN_NOT_CONFIGURED` until `WhatsAppSettings.domainName` is
    set (same gate/setting as credentials). `deliverTimetableReady`
    enqueues, then on success upserts the `LecturerTimetableNotification`
    row (a **resend just bumps `notifiedAt`** — always allowed) and
    audits `LECTURER_TIMETABLE_READY_SENT` per lecturer (`semesterId` +
    `resent` flag, never one batch entry).
  - **Rate limiting**: no new mechanism — bulk send enqueues one
    `WhatsAppNotificationLog` row per lecturer immediately; the existing
    `whatsapp-service/` worker drains the queue at one message / 5 s
    (`INTER_MESSAGE_DELAY_MS` + `batchInFlight` guard), exactly like the
    credentials bulk-send and the "Send timetable notifications" batch.
  - **UI**: `admin/auto-timetable/send-timetable-ready-card.tsx` —
    `SendTimetableReadyCard`, rendered by `admin/workload-import/panel.tsx`
    between `SendTimetableNotificationsCard` and
    `ClearSemesterTimetableCard` (all three `canGenerate`-gated). Semester-
    level `Select` → an inline lecturer table with per-row "Send timetable
    ready" / "Sent {date} · Resend", a "Send to all eligible (N)" button,
    and amber banners when WhatsApp is off / the domain isn't set. Chosen
    over the Timetable Builder / auto-generate results screen / Lecturer
    Accounts because it's the one spot with a first-class "semester batch"
    concept and it's where build/generate happens; Lecturer Accounts has
    no semester context (it's department-scoped account lifecycle).
  - Tests: `lib/whatsapp-templates.test.ts` (registry now 5 keys;
    `TIMETABLE_READY` carries no username/password placeholders);
    `lib/whatsapp-notify.test.ts` (`sendTimetableReady` fills the seeded
    template, `entity: "Semester"`, no leftover tokens, `enqueued:false`
    on no-phone / disabled); `admin/auto-timetable/actions.test.ts` (new
    describe — permission gate, preview shape + `eligibleCount` math, dean
    `classDeanWhere` scoping, `LECTURER_NOT_IN_BATCH`,
    `DOMAIN_NOT_CONFIGURED`, the enqueue→upsert→audit happy path, the
    resent-flag path, no-op when nothing was enqueued, bulk targets only
    eligible + one audit each, and an explicit "never touches the
    credentials flow" assertion). Full suite: 1013 passing; `tsc
    --noEmit` and ESLint on the changed files clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Change — Lecturer Credentials & Timetable Ready move from the Baileys
  worker to `wa.me` manual share links (branch `main`): the automated
  send for these TWO message types is REPLACED by a "Share via WhatsApp"
  button that opens `https://wa.me/<number>?text=<filled message>` — the
  admin opens WhatsApp and hits Send themselves; this app transmits
  nothing on its own for them. See the WhatsApp Notifications section's
  updated "Lecturer login credentials" and "Timetable Ready" bullets for
  the current-state design; this is the changelog. **Leave notices,
  results-published, and timetable-change are UNCHANGED — still the
  Baileys worker with all its scoping/pacing/tracking.**
  - **`lib/whatsapp-notify.ts`**: `sendLecturerCredentials` /
    `sendTimetableReady` (which enqueued a `WhatsAppNotificationLog` row)
    are replaced by `buildLecturerCredentialsShareUrl` /
    `buildTimetableReadyShareUrl` — they fill the SAME admin-editable
    AUTOMATIC template (via the unchanged `getEffectiveAutomaticTemplate`
    cache + fallback) and return `{ url: string | null }` (null iff no
    phone number), enqueuing NOTHING. New pure `buildWaMeUrl(phone, msg)`
    (digits-only number, `encodeURIComponent` on the text). The
    `enabled` on/off toggle no longer gates either — a manual link
    doesn't touch the worker. `enqueue` and every other trigger are
    untouched.
  - **Schema** (migration `20260902130000_wa_me_share_tracking`, pure
    column RENAMEs — data preserved): `User.password_sent_at` →
    `credentials_link_opened_at`; `lecturer_timetable_notifications.
    notified_at` → `link_opened_at`, `notified_by_id` → `opened_by_id`.
    "...link opened..." not "...sent..." because a manual link has no
    server-side delivery confirmation — the app only knows the link was
    opened. Not applied from the dev env (no DB connectivity); `prisma
    generate` was run. Apply via `prisma migrate deploy`.
  - **`admin/lecturer-accounts/actions.ts`**: `sendLecturerCredentials` →
    `shareLecturerCredentials` (returns `{ status, url? }`);
    `sendLecturerCredentialsBatch` **deleted** (no bulk action — the
    per-lecturer button list IS the bulk case). Statuses renamed:
    `sent`→`opened`, `already_sent`→`already_opened`,
    `no_phone_or_disabled`→`no_phone`. Audit
    `LECTURER_CREDENTIALS_SENT`→`LECTURER_CREDENTIALS_LINK_OPENED`
    (`reopened` flag). The `PASSWORD_CHANGED` hard-block and
    `NO_STORED_CREDENTIAL` are unchanged; `ALREADY_OPENED` soft-block
    keeps the `force` "Share again" override.
  - **`admin/auto-timetable/actions.ts`**: `sendTimetableReadyToLecturer`
    → `shareTimetableReady(lecturerId, level, force?)` (returns
    `{ status, url?, linkOpenedAt }`); `sendTimetableReadyBatch`
    **deleted**. `previewSendTimetableReady`'s per-lecturer `notifiedAt`
    → `linkOpenedAt`, `eligibleCount` → `pendingCount`, dropped
    `whatsappEnabled` from the result. Audit
    `LECTURER_TIMETABLE_READY_SENT`→`LECTURER_TIMETABLE_READY_LINK_OPENED`.
    `LECTURER_NOT_IN_BATCH` / `DOMAIN_NOT_CONFIGURED` unchanged;
    `ALREADY_OPENED` soft-block + `force` added (re-sharing always
    allowed, just bumps `linkOpenedAt`).
  - **Clients**: `lecturer-accounts-client.tsx` — the "Send credentials
    to all eligible" bulk button, `sendAll`/`sendAllEligible`, and the
    batch import are gone; `sendCredentialsCell`→`shareCredentialsCell`
    ("Share via WhatsApp" / "Link opened · Share again"), the
    post-generation dialog shows an "N of M share links opened" progress
    line, and every share opens a blank tab synchronously on click then
    redirects it to the wa.me URL (popup-blocker-safe).
    `send-timetable-ready-card.tsx` — same treatment; the "Send to all
    eligible (N)" button is gone, replaced by the per-row list + an
    "N of M links opened" header. Both drop the `whatsappEnabled` gate,
    keeping only the domain-configured check.
  - **Historical `WhatsAppNotificationLog` rows** for these two event
    types (from before this change) stay as-is — the delivery-log filter
    still lists the (still-present, still-editable) template rows, so
    they remain visible/filterable. No new rows are created for them
    going forward.
  - Tests: `lib/whatsapp-notify.test.ts` — `sendLecturerCredentials`/
    `sendTimetableReady` suites replaced with
    `buildWaMeUrl`/`buildLecturerCredentialsShareUrl`/
    `buildTimetableReadyShareUrl` (URL shape, filled message, `url:null`
    on no phone, NO `whatsAppNotificationLog.create`, not gated by
    `enabled`). `admin/lecturer-accounts/actions.test.ts` — the
    `sendLecturerCredentials`/`...Batch` describes replaced with a
    `shareLecturerCredentials` describe (returns a url, stamps
    `credentialsLinkOpenedAt`, audits `..._LINK_OPENED`, `ALREADY_OPENED`
    +force, `PASSWORD_CHANGED` hard-block, `NO_STORED_CREDENTIAL`,
    `no_phone`). `admin/auto-timetable/actions.test.ts` — the Timetable
    Ready describe rewritten for `shareTimetableReady` (link-opened
    state, `..._LINK_OPENED` audit, scope check, domain gate,
    `ALREADY_OPENED`+force, `no_phone`, "never touches the credentials
    flow"). `tsc --noEmit` / ESLint / full Vitest run to be confirmed.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Fix + feature — Timetable "Now" strictness, campus-timezone resolution,
  60s live auto-refresh, and Today's-Schedule dashboard widgets (branch
  `main`): three connected pieces.
  - **PART 1 — root-cause fix for "Nearest upcoming — Saturday — 33
    upcoming" showing when it isn't Saturday.** TWO bugs:
    1. **Timezone.** `getCurrentDayAndTime` (`lib/timetable-now.ts`) read
       the raw SERVER clock. The app runs UTC (Vercel/Neon) but the
       institution is EAT (UTC+3), so on a Saturday-morning campus time
       before ~03:00, `new Date().getDay()` still said Friday and
       `getHours()` was 3h behind — everything "today" looked ended,
       nothing upcoming, so it fell forward to Saturday. Fixed: "now" is
       now resolved in the CAMPUS timezone via `Intl.DateTimeFormat` with
       an explicit `timeZone` — `CAMPUS_TIME_ZONE`, default
       `"Africa/Mogadishu"` (no DST), overridable per deployment via the
       `CAMPUS_TIMEZONE` env var. `getCurrentDayAndTime` /
       `classifyForNow` / `buildTodaySchedule` all take an optional
       `timeZone` param (defaults to `CAMPUS_TIME_ZONE`; tests pass
       `"UTC"` so a `Date` isn't reinterpreted by the runner's own zone).
    2. **Cross-day jump.** `classifyForNow` used to walk FORWARD up to 7
       days when today had no in-progress/upcoming session, returning
       `{ isFallbackDay: true, day: <future day> }`. That whole
       lookahead (`MAX_LOOKAHEAD_DAYS`, `isFallbackDay`) is DELETED.
       "Now" is strictly today: `inProgress` = `start <= now < end`
       (half-open — a session starting in 1 minute is NOT in progress,
       one that ended a minute ago is NOT in progress/upcoming),
       `next` = later TODAY only, and if both are empty the client shows
       **"Nothing else scheduled today."** — never a different day framed
       as "upcoming". `classifyForNow` now also returns an `ended` bucket
       (today's finished sessions) + the campus `time` string.
       `NowViewData.isFallbackDay` and `resolveNowView`'s fallback branch
       are removed; `now-view-client.tsx`'s "Nearest upcoming — {day}"
       header path is gone.
  - **PART 2 — 60s live auto-refresh, no reload, visibility-gated.** New
    `lib/use-visible-interval.ts` (`useVisibleInterval(cb, ms)`): runs
    `cb` every `ms` ONLY while `document.hidden` is false (Page
    Visibility API) — hidden tab clears the interval entirely; on
    becoming visible it fires `cb` once immediately and restarts. New
    lightweight server action `getNowSnapshot(filters)`
    (`admin/timetable/actions.ts`, `timetable.view`) — reuses the exact
    `getSlotsForExport` scope/semester resolution + `classifyForNow`,
    returns just `{ day, time, inProgress, next }` (no option lists, no
    grid layout — the client rebuilds `buildNowGrids`).
    `now-view-client.tsx` polls it every 60s ONLY in live mode
    (`quick === "now"` and no explicit Day) and swaps the two slot
    arrays via local `live` state (seeded from the SSR `nowView` prop;
    an effect clears it whenever the server re-renders with new
    filters). A "· updates every 60s" hint sits in the header line.
  - **PART 3 — "Today's Schedule" widget on the Lecturer & Student
    dashboards.** New `components/timetable/today-schedule-widget.tsx`
    (`"use client"`, uses `useVisibleInterval` for the same 60s refresh).
    New server actions `getMyTodayScheduleAsLecturer` /
    `getMyTodayScheduleAsStudent` (`app/(app)/today-schedule-actions.ts`,
    `timetable.view.own`) reuse the existing `getMyTimetableForLecturer`
    / `getMyTimetableForStudent` queries + a new pure
    `buildTodaySchedule` (`lib/timetable-now.ts`) that tags every one of
    today's sessions `ended | in_progress | upcoming` and sorts them by
    start time (which IS correct shift order — `startTime` is a
    zero-padded 24h string, so Morning Session 1 < Session 2 < …
    < Afternoon Session 1). **Ended sessions stay in the list**, faded
    (`opacity-55`) with an "Ended" `Badge`; the in-progress one gets a
    green row tint + "Now" `Badge` (`variant="published"`); upcoming
    render plainly. Each row shows time, course, class, room. Rendered on
    `app/(app)/page.tsx`'s `LecturerOverview` (gated
    `timetable.view.own`) and `app/(app)/student/page.tsx` (same gate).
  - Tests: `lib/timetable-now.test.ts` rewritten — the forward-fallback
    suite replaced with "NEVER jumps to a future day", `ended` bucket
    coverage, "starts in 1 minute → not in progress", "just ended → only
    `ended`", a dedicated campus-timezone regression (`Fri 23:30 UTC` →
    `SAT 02:30` in `Africa/Mogadishu`), and a `buildTodaySchedule` suite
    (tag/order/ended-retained/today-only). `admin/timetable/actions.test.ts`
    — new `getNowSnapshot` describe (permission gate, in-progress/next
    split, no cross-day jump); the `exportTimetable` fixture's fake "now"
    changed from a local `Date` to an absolute UTC instant that maps to
    Monday 10:00 campus time so it's runner-zone-independent. `tsc
    --noEmit`, ESLint, and the full Vitest suite (1008 passing) are
    clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the pure Now/today logic + the `getNowSnapshot`
    action shape are covered by the new tests.

New feature — "Share timetable to WhatsApp Group" for students (branch
  `main`): a per-class **"Share to WhatsApp Group"** button on the
  Timetable Builder (next to "Send notifications" / "Clear timetable") —
  see the WhatsApp Notifications section's new "Class Timetable — Group
  Share" bullet for the current-state design; this is the changelog.
  Placed on the Builder because that's where a class's finalized week is
  reviewed/adjusted, and it slots naturally beside the other two
  per-class timetable actions.
  - **Template**: new `AUTOMATIC_EVENTS.CLASS_TIMETABLE_GROUP_SHARE` in
    `lib/whatsapp-templates.ts` (placeholders `{className}`,
    `{semesterName}`, `{academicYear}`, `{domainName}` — NO phone/
    username/faculty), coded default `CLASS_TIMETABLE_GROUP_SHARE_DEFAULT`
    (the exact Somali text from the request).
  - **`lib/whatsapp-notify.ts`**: new pure `buildWaMeShareUrl(message)` —
    `https://wa.me/?text=<encoded>` with **NO phone number**, so WhatsApp
    opens its own chat/GROUP picker. New
    `buildClassTimetableGroupShareUrl(params)` fills the template + wraps
    it. Grouped under the same "wa.me manual-share, never the worker"
    section as the credentials / timetable-ready builders.
  - **Schema** (migration `20260903120000_class_timetable_share`, applied
    to the dev DB via `prisma migrate deploy`): new `ClassTimetableShare`
    model — `(classId, semesterId, sharedAt, sharedById)`,
    `@@unique([classId, semesterId])`, Cascade FKs, `sharedById` a plain
    snapshot column (no FK). Records ONLY that a share happened — never
    which group (the app can't know). Also seeds the
    `CLASS_TIMETABLE_GROUP_SHARE` `whatsapp_message_templates` row
    idempotently, `$ctgs$…$ctgs$` byte-identical to the code default.
  - **`admin/timetable/actions.ts`**: `previewClassTimetableGroupShare`
    (read-only — label, semester, `domainConfigured`, `lastSharedAt`) and
    `shareClassTimetableToGroup(classId, semesterId, force?)` (builds the
    URL, upserts `ClassTimetableShare`, audits
    `CLASS_TIMETABLE_GROUP_SHARED` with a `reshared` flag, returns the
    URL). Gated on `timetable.manage`, dean-scoped via `classDeanWhere`.
    `DOMAIN_NOT_CONFIGURED` until a login domain is set; `ALREADY_SHARED`
    soft-block within `TIMETABLE_RESEND_GUARD_MS` (10 min) unless `force`.
    Does NOT enqueue anything / touch the worker / touch the on/off
    toggle.
  - **`share-class-timetable-group-button.tsx`**: same popup-blocker-safe
    pattern as the other wa.me shares (blank tab opened synchronously on
    click, redirected once the action resolves). Confirm dialog shows the
    class label + semester, an amber "already shared at [time]" banner
    with a "Share again" button, and a "no phone number is used — WhatsApp
    picks the group, this app sends nothing" note.
  - **Independence**: separate template, separate table, `{className}` not
    `{facultyName}`, no phone — fully distinct from the per-lecturer
    `TIMETABLE_READY` share (there is no in-app bell — deferred).
    **Students still get ZERO automated WhatsApp.**
  - Tests: `lib/whatsapp-templates.test.ts` (registry now 6 keys;
    `CLASS_TIMETABLE_GROUP_SHARE` placeholder set, no phone/username/
    faculty). `lib/whatsapp-notify.test.ts` (`buildWaMeShareUrl` has no
    number segment; `buildClassTimetableGroupShareUrl` fills the message,
    no leftover tokens, no worker row). `admin/timetable/actions.test.ts`
    (new describe — permission gate, dean scope, preview shape,
    `DOMAIN_NOT_CONFIGURED`, the build→upsert→audit happy path, the
    `ALREADY_SHARED` guard + `force`, and an old-prior-share-outside-the-
    window is allowed without force). Full suite: 1019 passing; `tsc
    --noEmit` and ESLint on the touched files clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration WAS applied to and verified
    against the real dev DB (table + seeded template row inspected
    directly).

Bug fixes — Timetable room propagation + manual room-conflict recovery
  (branch `main`): two related fixes — see the "Class Timetable" business
  rule's new "Changing `Class.roomId` bulk-propagates…" and "Manual room
  conflict → immediate 'open rooms for this shift' picker" bullets above
  for the current-state design; this is the changelog. No schema change.
  - **BUG 1 — a class room change didn't touch existing sessions.**
    `updateClass` (`admin/classes/actions.ts`) just wrote `Class.roomId`;
    already-scheduled `TimetableSlot`s kept their old room. Fixed: when
    `roomId` changes to a concrete room, `checkNewRoomForClassSlots`
    fetches every slot for the class, groups by `semesterId`, and runs
    `findTimetableConflicts` for the new room against each slot's own
    day+time — a ROOM conflict against a DIFFERENT class blocks the whole
    update (no writes) with a message listing the clashes. Otherwise a
    `$transaction([class.update, timetableSlot.updateMany(roomId)])`
    moves all of them, audited `CLASS_ROOM_BULK_UPDATED`. `updateClass`
    now returns `{ roomChange }`; `classes-client.tsx` toasts "N sessions
    moved to <room>". Reuses `getConflictCandidates` from
    `../timetable/queries` (new cross-module import,
    `admin/classes` → `admin/timetable`).
  - **BUG 2 — a manual room conflict was a dead end.** New
    `getOpenRoomsForSlot` action + `ROOM_CONFLICT_PREFIX` /
    `isRoomOnlyConflictError` in `lib/timetable-conflicts.ts`.
    `conflictErrorMessage` prefixes the thrown string when every conflict
    is ROOM-kind. **Single-slot dialog** (`timetable-client.tsx`): the
    debounced conflict `useEffect`, on a room-only result, also fetches
    open rooms (scoped to the current room's campus) and renders a
    one-click picker under the conflict box. **Drag grid**
    (`build-timetable-client.tsx`): `scheduleAssignment`/`moveSlot`/
    `updateSlot` gained an optional `roomIdOverride`; on a room-only
    rejection they open a `roomPicker` dialog listing the free rooms and
    retry the same placement with the picked one. Both show "No rooms
    available for this shift" vs "No rooms exist" distinctly.
    `lib/action-error.ts` strips the prefix for any non-manual surface.
    Auto-generate (`lib/auto-timetable.ts`) untouched.
  - Tests: `admin/classes/actions.test.ts` — new "room change
    bulk-propagation" describe (moves every session + count, audit shape,
    blocks on a different-class clash with no writes, same-class session
    isn't a blocker, no-sessions → plain update, clear-to-null → no slot
    touch). `admin/timetable/actions.test.ts` — `ROOM_CONFLICT::` prefix
    only when room-only / not when mixed; new `getOpenRoomsForSlot`
    describe (permission, free-rooms filter, campus scoping, the
    none-available vs none-exist distinction). Full suite: 1031 passing;
    `tsc --noEmit` and ESLint on the touched files clean (only the
    pre-existing `react-hooks/incompatible-library` `form.watch()`
    warnings).
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the pure logic + action shapes are covered by
    the new tests.

New feature — Email as a notification channel for students (branch
  `main`): students gain an optional real email address; when set it is
  used for automatic credential delivery and a mark-free results-published
  notice, both via the existing customizable-template system; when absent
  every pre-existing fallback is untouched. See the Business rules
  section's updated "Student registration is separate from account
  creation" bullet for the current-state behavior; this is the changelog.
  - **Provider**: Resend (`resend` npm, `lib/email.ts`) — first email
    provider in this project. Config: `RESEND_API_KEY` (from resend.com)
    + `EMAIL_FROM` (a Resend-verified sender, defaults to Resend's shared
    `onboarding@resend.dev` test sender). BOTH OPTIONAL — an unset key
    makes every send a no-op recorded as `SKIPPED`; the `resend` client
    is lazily constructed only when the key is present. Same
    graceful-degrade philosophy as `CREDENTIAL_ENCRYPTION_KEY`.
    `.env.production.template` documents both.
  - **Schema** (migration `20260904120000_student_email`, additive):
    `Student.email String?` (nullable real address — distinct from the
    synthetic `studentNo@students.sams.local` LOGIN email on `User`;
    format-validated when given, never required). New `EmailStatus` enum
    (`SENT`/`FAILED`/`SKIPPED`) + `email_logs` table (one row per send
    attempt — `recipientType`/`recipientId`/`recipientEmail` snapshot,
    `eventKey`, `subject`, `status`, `error`, polymorphic
    `entity`/`entityId`, no FK, mirrors `WhatsAppNotificationLog`'s
    shape) — a delivery RECORD only: Resend is synchronous so there's no
    queue/worker, and there's no admin UI page or retry for it (it's
    fire-and-forget). `WhatsAppMessageTemplate.subject String?` — the
    EMAIL-channel events store an editable subject line alongside the
    body (WhatsApp events leave it null). The migration also idempotently
    seeds the two new template rows (`$scemail$…$scemail$` /
    `$rpemail$…$rpemail$` dollar-quoted Somali bodies + subjects,
    byte-identical to the `lib/whatsapp-templates.ts` consts so "Reset to
    default" agrees).
  - **`lib/whatsapp-templates.ts`**: `AutomaticEventDefinition` gained
    `channel?: "WHATSAPP" | "EMAIL"` (defaulted via a new
    `channelFor(eventKey)` helper) + `defaultSubject?`. Two new
    `AUTOMATIC_EVENTS` entries, `channel: "EMAIL"`:
    `STUDENT_LOGIN_CREDENTIALS_EMAIL` (placeholders `studentName`,
    `studentNo`, `username`, `tempPassword`, `domainName`) and
    `RESULTS_PUBLISHED_EMAIL` (`studentName`, `courseName`,
    `assessmentTitle`, `className`, `semesterName`, `domainName` —
    deliberately NO `{mark}`, pinned by a test). Registry is now 8 keys
    (6 WhatsApp + 2 email). Both are `isSystem` — editable wording +
    subject, not deletable, same as every other AUTOMATIC row.
  - **`lib/whatsapp-notify.ts`**: the 60s `templateCache` now stores
    `{ templateText, subject, triggerKind }` per row; new
    `getEffectiveAutomaticEmail(eventKey)` returns `{ subject, body }`,
    trusting a stored value only when non-blank with no unknown
    placeholders, else the coded defaults (same fallback-safety rule as
    `getEffectiveAutomaticTemplate`).
  - **`lib/email-notify.ts`** (the student-email counterpart to the
    WhatsApp notify functions — all fire-and-forget, never throw):
    `emailStudentCredentials({studentId, studentNo, fullName, email,
    username, tempPassword})` — no-op when `email` is null; fills the
    `STUDENT_LOGIN_CREDENTIALS_EMAIL` template + subject
    (`{domainName}` from `WhatsAppSettings.domainName`, same setting the
    lecturer wa.me flow uses) and `sendEmail`s. `emailResultsPublished(
    assessmentId)` — fetches the assessment's course/class/semester
    names + every PUBLISHED result's student `{id, fullName, email}`,
    filters to those with an email, fills `RESULTS_PUBLISHED_EMAIL` once
    per student (NO mark), one `sendEmail` each.
  - **Trigger points** (plain `await` after the core action + its audit,
    exactly like `notifyResultsPublished`): `generateAccountsForClass` /
    `generateAccountForStudent` (`admin/student-accounts/actions.ts`) →
    `emailStudentCredentials` per generated account (class variant fans
    out via `Promise.all`); `publishAssessment` (`lecturer/assessments/
    [assessmentId]/actions.ts`) → `emailResultsPublished` right after the
    existing `notifyResultsPublished` hook (the WhatsApp-queue one — not a
    bell; no in-app bell exists). A missing student email,
    an unset key, or a provider failure changes nothing about whether the
    account is created / the results are published.
  - **Forms/import**: Student Registration form gained an optional Email
    field (`emailField` Zod: trimmed, `.email()`, `.optional().or(literal
    ""))`); `registerStudent` writes `email: data.email || null`. Students
    bulk import gained an optional `email` column (added to the
    downloadable template, `EMAIL_PATTERN`-validated per row with the
    same "invalid → row ERROR, blank → skip" treatment as `phone_number`);
    `confirmStudentImport` writes it.
  - **Admin Templates UI** (`admin/whatsapp/templates-client.tsx` +
    `actions.ts`): an EMAIL-channel card shows an "Email" badge, an
    editable Subject `Input` (with its own unknown-placeholder warning +
    live `Subject:` preview line), and Save is disabled on a blank/
    invalid subject too. `updateWhatsAppTemplate` gained an optional 3rd
    `subject` arg (validated + placeholder-checked for EMAIL rows,
    preserved for WhatsApp rows); `resetWhatsAppTemplate` restores
    `def.defaultSubject` for EMAIL rows (null otherwise). Both audit the
    subject old→new alongside the body.
  - Tests: new `lib/email.test.ts` (5 — SKIPPED on null `to` / unset key,
    SENT happy path asserting the `{from,to,subject,text}` call + log,
    FAILED on a Resend error, swallows a thrown error), new
    `lib/email-notify.test.ts` (6 — no-email no-op, credentials fill +
    log context + no leftover `{tokens}`, never-throws-on-DB-failure,
    results email to only the email-having students with NO mark in the
    message, nothing when nobody has an email, never throws).
    `lib/whatsapp-templates.test.ts` (8-key list + the two email events
    are `channel:"EMAIL"` with a `defaultSubject` + the no-`{mark}` pin),
    `admin/students/actions.test.ts` / `bulk-import-actions.test.ts`
    (`email: null` threaded into the create-call assertions),
    `admin/whatsapp/actions.test.ts` (EMAIL subject reset). Full suite:
    1045 passing. `tsc --noEmit` and ESLint on the touched files clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration WAS applied to and verified
    against the real dev DB (the two seeded template rows + `students.
    email` + `email_logs` + `whatsapp_message_templates.subject`
    inspected directly).

Regression fix — cross-period shift override stopped working for
  lecturers with day+shift availability rules (branch `main`): the
  manual, per-session "Allow cross-period shift for this session" override
  (an FT Morning-period class occasionally using a Galab/Afternoon shift,
  or vice versa — see CLAUDE.md's "Period" business rule's "cross-period
  override" bullet) was being silently filtered back out on both manual
  surfaces whenever the session's lecturer had ANY `LecturerAvailability`
  day+shift rule for the picked day.
  - **Cause**: commit `9df7fcb` ("Upgrade lecturer availability from
    day-only to day+shift granularity", built on `cde47ad`) added an
    `isShiftAllowedForLecturerOnDay(pickedDay, shift.id, rules)` narrowing
    to (a) the single-slot Add/Edit dialog's `shiftsForClass`
    (`admin/timetable/timetable-client.tsx`) and (b) `ScheduleGrid`'s
    per-cell `restrictedCellBlocked` (`components/timetable/
    schedule-grid.tsx`, used by the drag-and-drop Builder and the
    auto-generate multi-class overview). Both apply that check
    UNCONDITIONALLY, including to cross-period shifts/rows — and a
    cross-period shift, by construction, is never in the lecturer's
    own-period-derived availability shift list, so the check always
    returned false for it and the override could never take effect. For
    an UNRESTRICTED lecturer (`rules.length === 0`, the common case)
    `isShiftAllowedForLecturerOnDay` returns true, so cross-period kept
    working — which is why this only surfaced once someone set a lecturer
    day+shift restriction via the auto-generate "Lecturer availability"
    wizard and then tried a manual cross-period exception for that
    lecturer. Server-side `createTimetableSlot`/`updateTimetableSlot`/
    `confirmAutoTimetableBatch` were checked and are clean — they have no
    period/availability validation at all (`findTimetableConflicts` is
    period-agnostic by design), so this was a client-picker/drop-target
    regression only, no server change needed.
  - **Watch for**: any future change that layers a new per-(day, shift)
    or per-period filter onto a manual timetable shift picker / grid cell
    must exempt the cross-period case (`s.period !== classPeriod` with the
    override on, or `row.crossPeriod`), exactly as it must already exempt
    it from the strict own-period match.
  - **Fix**: new pure `isShiftOfferableForClassDay(...)` in
    `lib/timetable-days.ts` folds the three gates (studyMode match →
    period gate, own-period always / other-period only with the override
    → lecturer day+shift availability) into one tested predicate, with the
    key rule that a **cross-period shift is EXEMPT from the availability
    shift-level narrowing** (the day-level "is this lecturer available
    this day at all" check still applies upstream via
    `restrictedDaysForLecturer`, which drives the Day dropdown's options).
    `timetable-client.tsx`'s `shiftsForClass` now calls it;
    `schedule-grid.tsx`'s `restrictedCellBlocked` gained a leading
    `!row.crossPeriod &&` guard so a cross-period row is never disabled as
    a drop target by the availability check. Strict own-period filtering
    and the full (day, shift) availability block on OWN-period shifts/rows
    are byte-for-byte unchanged (override off → nothing changes;
    unrestricted lecturer → nothing changes). Verified in both the manual
    Builder (drag onto a "Show cross-period shifts" row) and the
    single-slot Add/Edit dialog (check the toggle → the other period's
    shifts appear in the picker, labelled "— cross-period").
  - Tests: `lib/timetable-days.test.ts` gained a
    `describe("isShiftOfferableForClassDay")` block (10 cases) — the
    regression itself (Afternoon class + Morning shift + override ON +
    a restricted lecturer → offered), override OFF still hides it
    (restricted AND unrestricted), an OWN-period shift is still narrowed
    by the lecturer's day+shift rule (fix doesn't loosen that), a
    period-less FT class can never cross-period, PT unaffected, studyMode
    mismatch never offered, no-day-picked-yet. Full suite: 1055 passing;
    `tsc --noEmit` and ESLint on the touched files clean (only the
    pre-existing `react-hooks/incompatible-library` `form.watch()`
    warning). Not re-verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Investigation + fix — "Could not schedule this session" on a cross-period
  drop in the Timetable Builder (branch `main`): reported as the
  cross-period override still being rejected for drag-and-drop even after
  the previous regression fix.
  - **Finding: nothing rejects the cross-period override.** Traced every
    Builder scheduling path — `scheduleAssignment` (drag a course chip
    onto a cell), `moveSlot` (drag a placed session), `updateSlot` (the
    per-card "Cross-period override" checkbox + inline shift picker). All
    three derive `crossPeriodOverride` from the target row's
    `row.crossPeriod` / the patch and pass it through. The server actions
    `createTimetableSlot`/`updateTimetableSlot` have (and are meant to
    keep) NO period/shift validation of their own — only `assertValidDay`
    (day-of-week vs studyMode) and `findTimetableConflicts`
    (room/lecturer/class, which is period-agnostic by design). Confirmed
    against the real dev DB: a conflict-free cross-period `createTimetableSlot`
    (Morning class, Afternoon/Galab time, `crossPeriodOverride: true`)
    succeeds and persists the flag. `getConflictCandidates`/schema/
    `resolveScopedAssignment` were all checked — no period gate anywhere.
  - **Actual cause: a misleading generic error.** `scheduleAssignment`'s
    catch (and `moveSlot`/`updateSlot`) passed the failure through
    `getActionErrorMessage(error, "Could not schedule this session.")`,
    which returns the bare fallback for ANY message it doesn't explicitly
    recognize — including the genuine, user-facing conflict SENTENCES the
    timetable actions throw (`"Room A101 is already booked for … on MON
    09:00-10:00."`, `"Dr. Ahmed already teaches …"`, `"Thursday is not a
    valid teaching day …"`). A cross-period placement almost always lands
    on a time some other class already owns — a class's default room is
    typically a shared room booked solid by the OTHER period's classes at
    that hour — so the drop hits a real room (often room+lecturer)
    conflict, and the generic message made it look identical to the
    cross-period override being rejected. (A room-ONLY clash already
    opened the "open rooms for this shift" picker via
    `isRoomOnlyConflictError`; a room+lecturer or lecturer/class clash
    fell through to the useless generic toast.)
  - **Fix**: new `getSchedulingErrorMessage(error, fallback)` in
    `lib/action-error.ts` — reuses `getActionErrorMessage` for recognized
    codes, strips `ROOM_CONFLICT_PREFIX`, and otherwise shows the thrown
    message verbatim when it's prose (has whitespace, isn't a bare
    `SCREAMING_SNAKE_CASE` code), else the generic fallback. Wired into
    `build-timetable-client.tsx`'s `scheduleAssignment` / `moveSlot` /
    `updateSlot` catch branches (the room-only → open-rooms-picker branch
    is unchanged). A conflict-free cross-period drop already succeeded and
    still does; a clashing one now says exactly which room/lecturer/class
    is in the way.
  - Tests: new `lib/action-error.test.ts` (`getSchedulingErrorMessage`:
    conflict/invalid-day sentences surface verbatim, `ROOM_CONFLICT::`
    stripped, recognized codes keep their friendly text, opaque
    `SCREAMING_SNAKE` codes / non-Error / empty message keep the generic
    fallback; plus baseline `getActionErrorMessage` coverage).
    `admin/timetable/actions.test.ts` gained two `createTimetableSlot`
    cases — a cross-period placement onto an other-period time with no
    conflict schedules and persists `crossPeriodOverride: true` (guards
    against any future server-side period gate), and a cross-period
    placement onto an already-booked room still throws the readable room-
    clash sentence (hard conflicts are never bypassed). Full suite: 1067
    passing; `tsc --noEmit` and ESLint on the touched files clean.
  - Not re-verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the server path was verified directly against
    the real dev DB.

Improvement — scheduling conflict messages spell out WHICH kind clashed
  and WHY (branch `main`): the timetable conflict sentences said what/when
  ("Room A101 is already booked for DB Systems (CMS-A) on MON
  09:00-10:00") but didn't make the CAUSE unambiguous — a lecturer clash
  read almost the same as a room clash. Reworded in `lib/timetable-conflicts.ts`:
  - `describeConflict(kind, slot)` (new, exported) — the full standalone
    sentence per conflict kind, now stating the mechanism:
    - ROOM: `Room A101 is already booked for DB Systems (CMS-A) at MON
      09:00-10:00 by a different class.`
    - LECTURER: `This lecturer already has a session (DB Systems, CMS-A)
      at MON 09:00-10:00 — a lecturer can't teach two classes at the same
      time.`
    - CLASS: `CMS-A already has a session (DB Systems) at MON 09:00-10:00
      — a class can't have two sessions at once.`
    `findTimetableConflicts` now sets each `TimetableConflict.message`
    from this, so the single-slot dialog's live inline-preview list (one
    line per conflict) gets the improved text for free.
  - `describeConflicts(conflicts, placement?)` (new, exported) — the
    message for a whole blocked placement: ONE conflict → its full
    sentence; SEVERAL → a combined `This isn't schedulable at <when>: X,
    AND Y.` that lists EVERY one (comma list + `, AND ` before the last)
    rather than surfacing the first and hiding the rest, e.g. `This isn't
    schedulable at MON 09:30-10:30: Room A101 is already booked (DB
    Systems, CMS-A), AND this lecturer already has a session at that time
    (Physics, CMS-B).` `admin/timetable/actions.ts`'s `conflictErrorMessage`
    now delegates to it (passing the placement day/time being scheduled
    for the combined header); the auto-generate multi-class overview's
    `conflictMessage` uses it too (was showing only `conflicts[0].message`).
  - **Unchanged behavior**: `ROOM_CONFLICT_PREFIX` is still added only
    when EVERY conflict is a ROOM conflict, so a room-only clash still
    opens the "open rooms for this shift" picker in the manual clients;
    a room+lecturer / room+class / lecturer / class clash gets the plain
    detailed message with no picker (swapping rooms wouldn't fix those).
    `lib/action-error.ts`'s `getSchedulingErrorMessage` already surfaces
    these sentences verbatim in the drag-and-drop Builder.
  - Tests: `lib/timetable-conflicts.test.ts` gained a
    `describeConflict / describeConflicts` block (each kind's exact
    sentence, single vs. combined, the 2- and 3-conflict join, empty
    list) plus a `.message`-content assertion on `findTimetableConflicts`.
    `admin/timetable/actions.test.ts`'s three conflict cases now assert
    the exact new sentences, plus a new combined room+lecturer case
    asserting BOTH are listed. Full suite: 1076 passing; `tsc --noEmit`
    and ESLint on the touched files clean.
  - Not re-verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the message composition is pure and fully
    covered by the new tests.

Update — Timetable Report gains a "Semester Level" filter + class name in
  every grid cell (branch `main`): two additions to the admin/dean
  Timetable "super filter" report view (`/admin/timetable`,
  `/dean/timetable` — the unified grid view, tab value `"now"`).
  1. **"Semester Level" filter** — a new plain `Select` (1..8 =
     `Class.currentSemesterNumber`, the batch's own cycle level, plus
     "All levels"), sitting in the same filter row as Class/Lecturer/
     Room/Campus/Semester/Day, `useUrlTableState`-driven via a new
     `semesterLevel` URL param. A completely separate dimension from the
     existing `semesterId` (academic-calendar Semester) filter — both
     compose. Wired server-side the same way every other filter is:
     `TimetableFilters.semesterLevel?: number` +
     `buildTimetableWhere` adds `{ assignment: { class: {
     currentSemesterNumber: N } } }` to its AND list, so it narrows the
     DB query (never client-side hiding) and ANDs on top of dean-scope
     and every other filter exactly as they already do. New
     `parseSemesterLevel(value)` helper (`admin/timetable/queries.ts`,
     1..8 whole-number guard) parses the raw string param in
     `getTimetablePanelData`; `getSlotsForExport` takes an
     already-parsed `semesterLevel?: number`. `timetableExportParamsSchema`
     / `nowSnapshotParamsSchema` gained
     `semesterLevel: z.coerce.number().int().min(1).max(8).optional()`,
     threaded through `exportTimetable` and `getNowSnapshot` (the 60s
     live-refresh call) into `getSlotsForExport` — so the filter narrows
     the Excel export and the live poll identically to the on-screen
     grid. Added to the "Reset Filters" key list.
  2. **Class name in every session cell** — the report grid
     (`now-view-client.tsx`'s `toGridSessions` feeding the read-only
     `<ScheduleGrid scale="full">`) now ALWAYS passes each session's
     `className` (course name → class name → lecturer, all three
     permanently visible in the cell — `PlacedCard` already rendered
     `session.className` on its own line, it was just being withheld
     unless the grid combined multiple classes). The Excel export's
     `sessionCellText` (`admin/timetable/actions.ts`) likewise now
     reads `${courseName} — ${className} — ${lecturerName} (${roomLabel})`.
     The class label is `formatClassLabel(class)` — e.g.
     "CMS26-A-FT (Semester 5)".
  - **Lecturer/Student "My Schedule" grids** (`components/timetable/
     weekly-grid.tsx`, used by `/lecturer/timetable` and
     `/student/timetable`) — verified they ALREADY show the class name
     (`WeeklyGridSlot.className` has been rendered on its own muted line
     under the course name all along), so no change was needed there.
     Only the admin/dean report grid was withholding it.
  - No schema change, no new permission, no migration — `semesterLevel`
     is a pure query filter over an existing column. Tests:
     `admin/timetable/queries.test.ts` (`buildTimetableWhere` with
     `semesterLevel`, a dedicated `parseSemesterLevel` suite,
     `getSlotsForExport` composing the level filter with others),
     `admin/timetable/actions.test.ts` (`exportTimetable` and
     `getNowSnapshot` apply `semesterLevel` to the scoped query; the
     three exact-cell-text export assertions updated to include the
     class label). Full suite: 1088 passing; `tsc --noEmit` and ESLint
     on the touched files clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

  Follow-up — with a Semester Level filter active, the report grid groups
  by CLASS: one clearly-headed section per class, stacked vertically on
  the same page (branch `main`).
  - `now-grid.ts`'s `buildNowGrids` gained a 4th `groupBy: "structure" |
    "class"` param (`NowGridGrouping`, default `"structure"` — every other
    caller/behavior unchanged). `"class"` routes to a new `buildClassGrids`
    helper: one `NowGridGroup` per class (`key: "class:<id>"`,
    `label: formatClassLabel(class)`), rows/days still derived from THAT
    class's own `groupMetaFor(studyMode, period)` so FT/PT +
    Morning/Afternoon rules hold per class. Sections are ordered by
    structure-group order (FT-Morning → FT-Afternoon → FT → PT →
    Unspecified) then class label. `NowGridInputSlot.assignment.class`
    gained `id` (already present on every real caller's `SlotRow` via the
    `class: true` include).
  - **A class with zero matching sessions after the other filters yields
    NO section** (it produces no slots → no group) — sections with no
    matches are hidden, not shown empty. Lecturer/Room/Day/Campus filters
    narrow the slot set server-side BEFORE grouping, so each class section
    automatically shows only that lecturer's/room's/etc. sessions.
  - `now-view-client.tsx`: `groupByClass = !!semesterLevelFilter` picks
    the mode; each group renders as a `<section>` with a bordered `<h3>`
    heading (shown whenever grouping by class OR >1 structure group). The
    per-cell class name (course → class → lecturer) is kept in BOTH modes,
    as requested — the heading is just the primary class distinguisher
    when Semester Level grouping is on.
  - `exportTimetable` (`admin/timetable/actions.ts`) passes
    `params.semesterLevel ? "class" : "structure"` to `buildNowGrids`, so
    the workbook becomes one sheet per class (named by the class label),
    matching the on-screen sectioning. Still Excel-only — no PDF export
    exists for this view.
  - Tests: `now-grid.test.ts` gained a `buildNowGrids — group by class`
    block (per-class sections, per-class session scoping, per-class
    row/day rules, section ordering, structure mode still combines);
    `actions.test.ts` gained an `exportTimetable` case (semesterLevel set
    → one sheet per class). Full suite: 1094 passing; `tsc --noEmit` and
    ESLint on the touched files clean.
  - Not visually verified end-to-end in a browser — same constraint as
    above.

  Follow-up — "Print" button on the Timetable Report, native
  `window.print()` + a dedicated print stylesheet (branch `main`).
  - A "Print" button (`Printer` icon) sits next to "Export Excel" in the
    report's top bar; `handlePrint = () => window.print()` — no server
    round-trip, no PDF generation. Whatever's on screen (Semester Level
    per-class sections, Lecturer/Room/Day/Campus filters, the current
    quick mode) is exactly what prints, same "follows the current filter
    state" principle as the Excel export — print just captures the
    already-rendered DOM.
  - `PRINT_CSS` (a module const rendered as `<style>` inside
    `now-view-client.tsx`, so it's scoped to when this view is mounted
    and never affects printing any other page): `@page { size: A4
    landscape; margin: 12mm }`; the "hide `body *`, re-reveal only
    `.timetable-print-root` + descendants" `visibility` trick to drop the
    app shell (sidebar / top bar / page header) WITHOUT touching the
    shared `AppShell` layout; `.print-hide { display: none }` on the
    quick-select bar, the Print/Excel buttons, the filters bar, the
    "no shift templates" banner, and the live green dot + "updates every
    60s" suffix; `-webkit-print-color-adjust: exact` +
    `print-color-adjust: exact` on the whole print subtree so the grid's
    `bg-primary/5` / accent borders / green-NOW / violet-cross-period
    tints actually print; `.overflow-x-auto { overflow: visible }` so the
    grid prints whole instead of clipped to its on-screen scroll box;
    `section { break-inside: avoid }` + `h3 { break-after: avoid }` to
    keep each class section's heading with its grid.
  - **NOW / NEXT badges are KEPT on the printout** (not hidden) — they're
    rendered by the shared `ScheduleGrid`/`PlacedCard` (hiding them would
    mean changing that shared component) and a printed snapshot of the
    "Now" view showing what's live / up next is genuinely informative.
  - No new dependency, no server action, no schema/permission change, no
    test change (purely presentational — a button, a CSS string, and
    `print-hide`/`timetable-print-root` class names). `tsc --noEmit`,
    ESLint on the touched file, and the full Vitest suite (1094 passing)
    all clean. Not visually verified in a real browser print preview —
    same `next/navigation`-needs-a-real-authenticated-request constraint
    noted throughout this log.

  Follow-up — per-COURSE color coding on the Timetable Report grid, print
  view, and Excel export, reusing the existing `lib/course-colors.ts`
  scheme (branch `main`).
  - **No shift-color system exists or was ever built** — the prior "Print
    button" work used no colors at all; nothing to revert. This wires the
    ALREADY-BUILT `assignCourseColors` (deterministic, alphabetical,
    24-color palette keyed by course NAME — see `lib/course-colors.ts`,
    originally for the auto-generate multi-class preview export
    `admin/auto-timetable/preview-export.ts`, which is UNTOUCHED here and
    still passes its tests) into the Timetable Report.
  - **On-screen grid**: `now-view-client.tsx` computes
    `assignCourseColors(allSlots.map(s => s.assignment.course.name))` from
    every course currently in view and threads `courseColor` +
    `courseTextColor` (contrast-picked black/white) onto each
    `ScheduleGridSession`. `components/timetable/schedule-grid.tsx`'s
    full-scale `PlacedCard` gained an optional `courseColor`/
    `courseTextColor`: when set, the whole cell is filled with the
    course color, text switches to the contrast color, and the
    left-accent border matches; the secondary lines (class name /
    lecturer / time / room) drop `text-muted-foreground` for a plain
    `opacity-80` so they inherit the readable fill-text color. The
    interactive builder and the auto-generate preview never pass these,
    so their status/flag/cross-period accent treatment is byte-for-byte
    unchanged. Applied in EVERY report mode (flat structure view and the
    Semester-Level per-class sections alike), not gated on any filter.
  - **Legend on screen + print**: a "Courses" legend (swatch + course
    name, alphabetical) renders above the grid, inside
    `.timetable-print-root` and NOT `.print-hide`, so the existing
    `print-color-adjust: exact` rule carries both the legend swatches and
    the colored cells into the printout.
  - **Excel export** (`exportTimetable`, `admin/timetable/actions.ts`):
    switched from the `xlsx` package (its free build can't write cell
    fill colors) to **exceljs** — same reason `preview-export.ts` already
    uses it. Now writes a "Legend" sheet first (course -> color swatch),
    then the timetable sheet(s) with each session cell filled by its
    course color + contrast text color. Structure-vs-per-class sheet
    split and all cell text (incl. `[NOW]`/`[NEXT]`/`[cross-period]`
    markers) are unchanged. `import * as XLSX` dropped from that file.
  - **Same course = same color everywhere** — the on-screen grid, the
    print output, this Excel export, and the auto-generate preview export
    all call the one `assignCourseColors` with the same name-keyed,
    alphabetical assignment, so a given course reproduces the same color
    across classes and across surfaces.
  - Tests: `actions.test.ts`'s `exportTimetable` block — `describe`
    gained `{ timeout: 20000 }` (exceljs cold-start under Vitest, same as
    `preview-export.test.ts`) and `vi.useFakeTimers({ toFake: ["Date"] })`
    (faking only `Date`, so exceljs's zip/stream write isn't blocked);
    sheet-lookup helpers now skip the "Legend" sheet; two new cases (a
    Legend sheet listing every course; every session cell carries a
    `FFxxxxxx` fill, verified via an exceljs read-back). Full suite: 1096
    passing; `tsc --noEmit` and ESLint on the touched files clean. Not
    visually verified in a real browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

  Follow-up — Phone column on the Lecturer Course Assignments views
  (branch `main`).
  - **Assignments table** (`admin/assignments/assignments-client.tsx`,
    Curriculum > Assignments): a new "Phone" `<TableHead>`/`<TableCell>`
    between Lecturer and Course, showing `a.lecturer.phoneNumber` (the
    `include: { lecturer: true }` in `panel.tsx` already returns it — no
    query change). No phone on file → a muted "No phone" placeholder,
    never blank. Empty-state `colSpan` 5 → 6. Uses the existing
    server-paginated table infrastructure unchanged — the column is
    display-only, sorting/filtering are still by course/class/lecturer as
    before.
  - **Bulk-assign results list** (same file): each result row's
    `course · class · lecturer` line gained a muted `(phone)` / `(no
    phone)` suffix, via a new `lecturerPhone(id)` lookup over the
    `lecturers` prop already on hand.
  - **Workload-import confirmation summary** (`ConfirmResultView` in
    `admin/workload-import/workload-import-client.tsx`): a "Phone" column
    between Lecturer and Course, same "No phone" placeholder.
    `CreatedAssignmentSummary` (`admin/workload-import/actions.ts`) gained
    `lecturerPhone: string | null`, populated at its two builders:
    `getPendingAutoTimetableAssignments` (added `phoneNumber` to the
    `lecturer` select) and `finalizeWorkloadImport` (added
    `include: { lecturer: { select: { phoneNumber: true } } }` to the
    per-row `create` — deliberately NOT threaded through
    `WorkloadImportRow`/`schema.ts`, so the 3 import variants' row
    schemas and their tests are untouched). The auto-timetable
    generator/pending-card consume `CreatedAssignmentSummary` by type
    only — the extra field is inert there.
  - Tests: `admin/workload-import/actions.test.ts` — the
    `confirmWorkloadImport` `$transaction` create-mock now returns a
    `lecturer: { phoneNumber }`, and `getPendingAutoTimetableAssignments`'s
    `pendingRow`/`toEqual` fixture gained `phoneNumber`/`lecturerPhone`.
    No client-component test (codebase has no `.tsx` unit tests). Full
    suite: 1096 passing; `tsc --noEmit` clean; ESLint clean (only the
    pre-existing `react-hooks/incompatible-library` `form.watch()`
    warning on `assignments-client.tsx`). Not visually verified in a
    browser — same `next/navigation`-needs-a-real-authenticated-request
    constraint noted throughout this log.

Bug fix — Timetable UI now respects the timetable.view vs timetable.manage
  split (branch `main`): a `timetable.view`-only user was shown
  manage-only content on the Timetable page. Server-side enforcement was
  already complete and correct — every mutating action
  (`createTimetableSlot`/`updateTimetableSlot`/`deleteTimetableSlot`/
  `getOpenRoomsForSlot`/`checkTimetableConflicts`/`clearClassTimetable`/
  the per-class notification + group-share actions) does
  `requirePermission("timetable.manage")`, and every read action
  (`getClassScheduleSlots`/`getNowSnapshot`/`exportTimetable`) does
  `requirePermission("timetable.view")` — so a view-only user's request
  was always rejected. This was purely the UI failing to hide what they
  can't do.
  - **What was actually exposed**: `admin/timetable/panel.tsx` only ever
    computed `canManageShifts` (`shift.manage`), never `timetable.manage`,
    so `TimetableClient` unconditionally rendered the **"Add slot"**
    button, the **"Build Timetable"** tab (the whole drag-and-drop
    builder, with its Clear-timetable / Send-notifications /
    Share-to-WhatsApp-group controls), the **"Shifts"** tab, and passed
    `onEdit`/`onDelete` into `NowViewClient` so the read-only report
    grid still showed a per-session **Edit/Delete** ⋯ menu — all to
    anyone who could reach the page with just `timetable.view`.
  - **Fix** (`panel.tsx` + `timetable-client.tsx`): panel now resolves
    `canManage = ctx.permissions.has("timetable.manage")` and threads it
    in. `TimetableClient` gained a `canManage` prop and: shows "Add slot"
    only when `canManage`; renders the "Build Timetable" `TabsTrigger` +
    `TabsContent` only when `canManage`; renders the "Shifts" tab only
    when `canManage || canManageShifts` (a pure view-only user has no use
    for shift reference data; the `|| canManageShifts` keeps the
    ADMIN-only `shift.manage` edge working); passes `onEdit`/`onDelete`/
    `onGoToShifts` into `NowViewClient` as `undefined` for a view-only
    user (`NowViewClient` already treated those as optional — omitting
    them hides the per-cell menu entirely); and no longer renders the
    Add/Edit slot `<Dialog>` at all for a view-only user (it was only
    ever opened by the now-hidden manage triggers). `activeTab` still
    defaults to `"now"`, so a view-only user lands on the read-only
    Timetable Report with **Print** and **Export Excel** (both
    `timetable.view` reads) still available — exactly the read-only
    experience intended.
  - **Workload Import & Auto-Generate** (`admin/workload-import/panel.tsx`):
    the nav link was already correctly gated
    (`["workload.import", "timetable.generate"]`), but `AdminLayout` /
    `DeanLayout` admit any `timetable.*` holder into the `/admin` /
    `/dean` section, and `WorkloadImportPanel` had NO self-gate — so a
    `timetable.view`-only user could reach `/admin/workload-import` (or
    `/dean/workload-import`) by URL and see the full import/generate UI
    (every action still rejected server-side, but the UI was exposed).
    Added a `redirect("/")` gate mirroring `/admin/whatsapp`'s pattern:
    the panel now bounces anyone holding neither `workload.import` nor
    `timetable.generate`.
  - **Change Room / Swap Rooms**: confirmed these need NO change — they
    live on the Classes page (`/admin/structure?tab=classes`), gated by
    `structure.manage` (the whole Academic Structure section), an
    entirely separate permission from `timetable.*`. A `timetable.view`-
    only user without `structure.manage` can't reach that page at all,
    and there is no Change-Room / Swap-Rooms control anywhere on the
    Timetable page itself.
  - No schema/permission/action change — purely conditional rendering +
    one page self-gate. No new `.tsx` test (codebase has none); `tsc
    --noEmit`, ESLint on the touched files, and the timetable +
    workload-import suites (`queries.test.ts`, `actions.test.ts` — 83,
    workload-import — 102) all pass. Not visually verified in a browser —
    same `next/navigation`-needs-a-real-authenticated-request constraint
    noted throughout this log; see the chat response for the manual
    testing plan (a `timetable.view`-only custom role vs. a
    manage-capable role).

Change — Lecturer portal loses its standalone "My Timetable" nav
  entry/page (branch `main`) — **PARTIALLY WALKED BACK, see "Lecturer 'My
  Schedule' — removed then restored" below**: the nav entry + page were
  brought back (renamed "My Schedule", still read-only). What stuck: the
  rename, the read-only intent (no edit/build for lecturers), and the
  permission-leak fixes in the Follow-up below. This entry is kept for
  history.
  timetable building/management is Admin/Dean
  only, so lecturers no longer get a separate Timetable navigation link.
  A lecturer's own daily view was already covered by the **"Today's
  Schedule" dashboard widget** (`getMyTodayScheduleAsLecturer` in
  `app/(app)/today-schedule-actions.ts`, gated on `timetable.view.own`,
  reusing `getMyTimetableForLecturer`) — that widget is COMPLETELY
  UNCHANGED and is now the only lecturer-facing timetable surface.
  - `components/layout/nav-items.ts`: removed the `{ label: "My
    Timetable", href: "/lecturer/timetable" }` entry. The Student "My
    Schedule" entry (`/student/timetable`, same `timetable.view.own` key)
    is untouched, and the Admin/Dean "Timetable" entry (`/admin/timetable`
    / `/dean/timetable`, `timetable.view`) is untouched — this is
    lecturer-role-specific.
  - `app/(app)/lecturer/timetable/page.tsx`: replaced the `WeeklyGrid`
    render with `redirect("/")` (same pattern as the workload-import
    self-gate) so a stale bookmark doesn't 404. The `WeeklyGrid`
    component and `getMyTimetableForLecturer` query are still used
    elsewhere (Student's `/student/timetable`, and the widget
    respectively), so neither was removed.
  - `LECTURER_SECTION_PERMISSIONS` in `lecturer/layout.tsx` still lists
    `timetable.view.own` — harmless (the one route it guarded now just
    redirects), left as-is to avoid unrelated churn. The three
    `revalidatePath("/lecturer/timetable")` calls in `admin/timetable/
    actions.ts` / `admin/auto-timetable/actions.ts` were likewise left —
    a no-op against a redirect route, and keeping them means the wiring
    is intact if the page is ever restored.
  - No schema/permission/action change; `timetable.view.own` still
    granted to LECTURER (the widget needs it). `tsc --noEmit`, ESLint on
    the touched files, and the permissions + lecturer + timetable-queries
    suites all pass. Not visually verified in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.
  - Follow-up fix — removing the lecturer entry exposed a PRE-EXISTING
    latent leak: the STUDENT "My Schedule" nav entry (`/student/timetable`)
    was gated on `["timetable.view.own"]`, a key LECTURER also holds, so
    it had always shown in a lecturer's sidebar too (previously masked by
    the lecturer's own "My Timetable" entry sitting right next to it).
    Worse, `student/layout.tsx`'s `STUDENT_SECTION_PERMISSIONS` listed
    `timetable.view.own`, and `student/timetable/page.tsx` had NO
    self-gate — so a lecturer could open `/student/timetable` by URL and
    get the (empty, "No classes scheduled") student weekly grid. Fixed
    three places, all keyed on `results.view.own` — the student-portal
    signature key a default STUDENT always holds and LECTURER never does
    (same key "Results"/"Semester Overview" already use):
    `nav-items.ts` "My Schedule" -> `["results.view.own"]`;
    `STUDENT_SECTION_PERMISSIONS` drops `timetable.view.own` (keeps
    `results.view.own` + `dailylog.view.own` — every real student still
    gets in); `student/timetable/page.tsx` gained a
    `getSessionContext()` + `redirect("/")` self-gate on
    `results.view.own` (same pattern as `WorkloadImportPanel`/
    `WhatsAppPanel`). Students are unaffected (they hold both keys); a
    lecturer no longer sees "My Schedule" and is bounced from
    `/student/timetable`.

Correction — Lecturer "My Schedule": removed then restored as a
  read-only weekly view (branch `main`): the full removal above was
  walked back — a lecturer still needs a WEEKLY view of their own
  teaching sessions across all their classes, which the dashboard
  "Today's Schedule" widget (today only) doesn't provide.
  - `components/layout/nav-items.ts`: re-added the lecturer entry,
    **renamed "My Timetable" -> "My Schedule"**, `href: "/lecturer/
    timetable"`, `icon: CalendarDays`. Gated on **`assessment.view.own`**
    — the LECTURER-signature key (same as sibling "My Courses"/"My
    Reports"), NOT `timetable.view.own`, which STUDENT also holds and
    would cross-surface this lecturer route into a student's sidebar
    (exact mirror of the Follow-up fix above, which re-keyed the student
    "My Schedule" to `results.view.own` for the same reason). So the
    config now has two "My Schedule" rows — one per role, mutually
    exclusive gates; a rare LECTURER+STUDENT multi-role user would see
    both (both valid for them).
  - `app/(app)/lecturer/timetable/page.tsx`: undid the `redirect("/")`
    stub — back to the original `getMyTimetableForLecturer` +
    `WeeklyGrid` render (same `WeeklyGridSlot` mapping as before:
    id/day/start/end/courseName/className via `formatClassLabel`/
    lecturerName/roomName/studyMode), no edit/delete handlers passed =
    read-only, no per-slot menu. `PageHeader` title updated "My
    Timetable" -> "My Schedule" to match the nav label. Added a
    `getSessionContext()` + `redirect("/")` **self-gate on
    `assessment.view.own`** (defense in depth, same pattern as the
    student page's own self-gate).
  - `app/(app)/lecturer/layout.tsx`: dropped `timetable.view.own` from
    `LECTURER_SECTION_PERMISSIONS` (kept `assessment.view.own` +
    `reports.view.own` + `notification.send.manual`) — mirror of the
    `student/layout.tsx` change, closes the reverse URL vector (a
    STUDENT, who holds `timetable.view.own`, could otherwise reach
    `/lecturer/*` by URL). Every real LECTURER holds `assessment.view.own`,
    so no lecturer is locked out.
  - The dashboard "Today's Schedule" widget
    (`getMyTodayScheduleAsLecturer`, `timetable.view.own`, reuses
    `getMyTimetableForLecturer`) is UNCHANGED and coexists — quick daily
    glance on the dashboard vs. full weekly view at the nav page. The
    three `revalidatePath("/lecturer/timetable")` calls in
    `admin/timetable` / `admin/auto-timetable` actions are now
    meaningful again (the route renders real data).
  - No schema/permission-grant/action change (`timetable.view.own` still
    granted to LECTURER + STUDENT; only which key GATES the nav/route
    changed). `tsc --noEmit`, ESLint on the touched files, and the
    permissions + lecturer + student suites all pass. Not visually
    verified in a browser — same `next/navigation`-needs-a-real-
    authenticated-request constraint noted throughout this log.

Display change — Lecturer "My Schedule" splits into separate FT and PT
  grids (branch `main`): `/lecturer/timetable` now renders TWO stacked
  `WeeklyGrid` sections instead of one mixed grid — **"Fulltime
  Schedule"** (FT sessions only, Sat–Wed columns) on top, **"Parttime
  Schedule"** (PT sessions only, Thu–Fri columns) below. FT and PT have
  different valid days, so a single grid jammed both day sets together.
  - Purely `app/(app)/lecturer/timetable/page.tsx` — `gridSlots` is
    filtered by `s.studyMode` into `ftSlots` / `ptSlots` before
    rendering; each list is passed to its own `WeeklyGrid`, which already
    narrows its day columns to a single mode's valid days when every slot
    shares that mode (`getValidDaysForStudyMode`), so no `WeeklyGrid`
    change was needed.
  - Both sections ALWAYS render (with a heading each) — an empty one
    shows a "No fulltime sessions" / "No parttime sessions" empty-state
    card (small inline `EmptySection`) rather than disappearing, so the
    page reads the same for a lecturer who teaches both modes and one who
    teaches only one.
  - A third **"Other sessions"** section renders ONLY when the lecturer
    has session(s) whose class has no `studyMode` set yet
    (legacy/incomplete batch data — belongs to neither FT nor PT); uses
    `WeeklyGrid`'s default all-7-days layout so such a session is never
    silently dropped from the page. Hidden entirely in the common case.
  - No data/query change (`getMyTimetableForLecturer` untouched), no
    change to the dashboard "Today's Schedule" widget. `tsc --noEmit` and
    ESLint clean; lecturer + timetable-days suites pass. No new test
    (display-only server component; codebase has no `.tsx` tests). Not
    visually verified in a browser — same constraint noted throughout.

New feature — bulk "Room Reassignment" (multi-class room shuffles /
  chains / cycles, atomic) (branch `main`): the pairwise "Swap rooms"
  and single-class "Change room" (both on the Classes page,
  `structure.manage`, ADMIN-only) are kept UNCHANGED for the simple
  cases; this new tool handles a chain/cycle of N classes
  (e.g. B→13[was A's], A→16[was C's], C→12[was B's], D→4) in ONE
  validated, atomic operation, and is Dean-accessible.
  - **Where it lives**: a new standalone page rendered identically at
    `/admin/room-reassignment` and `/dean/room-reassignment` (same "one
    implementation, two routes, scope re-derived from role" pattern as
    Timetable / Workload Import), NOT a Classes-page tab — because it
    needs to be reachable by a DEAN, and `structure.manage` is ADMIN-only.
    Gated on **`timetable.manage`** (ADMIN + DEAN both hold it — the tool
    is fundamentally a timetable-slot bulk-propagation). `nav-items.ts`
    gained a "Room Reassignment" entry (`Shuffle` icon, `href` +
    `deanHref`, `permissions: ["timetable.manage"]`);
    `ADMIN_SECTION_PERMISSIONS` / `DEAN_SECTION_PERMISSIONS` gained
    `timetable.manage`; the panel self-gates (`redirect("/")`) on it too.
  - **Shared logic extracted, not duplicated** (requirement 6):
    `checkNewRoomForClassSlots` + `resolveRoomPropagation` MOVED from
    `admin/classes/actions.ts` into a new plain (non-"use server")
    module `app/(app)/admin/classes/room-propagation.ts`, so both the
    pairwise tools and the batch tool share them. The conflict primitive
    itself (`findRoomClashesForClassSlots`) is the ONE place the
    fetch-slots / per-semester `getConflictCandidates` /
    `findTimetableConflicts` / ROOM-only-filter loop lives — the pairwise
    `checkNewRoomForClassSlots` is now just a throw-on-clash wrapper
    around it, and the batch `buildReassignmentPlan` calls it per
    participant with a `finalRoomByClass` map. `admin/classes/actions.ts`
    (updateClass/updateClassRoom/swapClassRooms) imports
    `resolveRoomPropagation` from there now — behavior byte-identical,
    its 41 tests pass unchanged.
  - **Final-state-only validation** (requirement 3): `buildReassignmentPlan`
    (`room-propagation.ts`) computes every changing class's FINAL room,
    then for each participant runs `findRoomClashesForClassSlots(id,
    newRoom, [], finalRoomByClass)` — the `finalRoomByClass` map rewrites
    every conflict-candidate slot's `roomId` to its class's FINAL room
    BEFORE `findTimetableConflicts` runs. Consequence: a participant
    VACATING a room no longer matches another participant TAKING it
    (transient mid-shuffle overlap is never flagged), while (a) a clash
    with a class NOT in the batch — its candidate room isn't rewritten,
    so it still collides — AND (b) two participants ending in the SAME
    room at overlapping times — both rewritten to that room — ARE
    flagged and block the whole batch. No blanket `ignoredClassIds` for
    the batch; the map does it correctly by construction.
  - **Atomic apply** (requirement 4): `applyRoomReassignment` re-resolves
    the dean-scoped class set + re-runs `buildReassignmentPlan` from
    scratch (never trusts the client's plan), throws a message listing
    every conflict if any, else one `prisma.$transaction([...])` of
    `class.update` + `timetableSlot.updateMany` per changing class (the
    exact pair `swapClassRooms` uses) — all-or-nothing. Audited as ONE
    `CLASS_ROOMS_REASSIGNED` entry (every class, old→new room, moved
    session count, `totalMovedSessions`, by whom) — same
    one-entry-per-batch convention as `CLASS_ROOMS_SWAPPED` /
    `CLASS_PERIOD_BULK_UPDATED`.
  - **Dean scoping** (requirement 8): `resolveScopedClasses` fetches only
    the submitted class ids `WHERE ... ...(isDean ? classDeanWhere(ids)
    : {})` — the query IS the scope check; if fewer rows come back than
    ids submitted, the whole batch aborts ("not available for
    reassignment — outside your faculty, deactivated, or has no room").
    Re-derived from `getUserAccess(userId).roleNames` every call, in both
    actions and the panel. Rooms stay unscoped (no faculty affiliation).
  - **UI** (`room-reassignment-client.tsx`): a filterable table
    (Program / Semester Level / Campus, client-side over the
    already-loaded scoped list — same as `BulkPeriodDialog`), columns
    Class | Current Room | New Room (a `SearchableSelect` per row,
    defaulting to the current room). Edits are held in a `classId ->
    newRoomId` map so a change survives the row being filtered out of
    view (the chain case) — the "N classes with a new room" count and
    the submit cover every filter, not just visible rows. "Review
    Reassignment" → `previewRoomReassignment` → a confirm dialog listing
    every "Class: Old Room → New Room (N sessions)" (requirement 5); if
    the plan has conflicts they're shown in a red box and "Apply
    Reassignment" is hidden; otherwise Apply → `applyRoomReassignment`.
    Only classes that already HAVE a room are listed (a roomless class is
    a "Change room" case).
  - Tests: `admin/room-reassignment/actions.test.ts` (7 — permission
    gate on both actions; dean-scope rejection of an out-of-faculty
    class; the 4-class cycle succeeds with 0 conflicts, one
    `$transaction`, one audit, correct per-class `updateMany`; transient
    mid-chain overlap NOT flagged; genuine third-party booking blocks
    preview + apply with a "Room 16 is already booked …" message and no
    writes; two participants → same room at overlapping times flagged;
    all-no-op rows → "No room changes were submitted"). `findTimetableConflicts`
    is exercised REAL (only `getConflictCandidates` is mocked).
    `admin/classes/actions.test.ts` unchanged and green after the helper
    move. `tsc --noEmit`, ESLint, and the classes + timetable +
    permissions suites all pass. Not visually verified in a browser —
    same `next/navigation`-needs-a-real-authenticated-request constraint
    noted throughout this log.
  - Follow-up fix — "An unexpected response was received from the server"
    on Review with 4+ changed classes: `buildReassignmentPlan` originally
    called the per-class helper `findRoomClashesForClassSlots` in a loop,
    which re-ran `getConflictCandidates(sid)` (a full scan of every
    `TimetableSlot` in the semester with a 4-table `include`) ONCE PER
    participant — N heavy identical queries in one Server Action, which
    timed the function out on a real populated timetable (the framework
    then returns a non-RSC 504/HTML → that generic client error, not a
    caught message). Rewritten to fetch every participant's slots in ONE
    `timetableSlot.findMany({ where: { assignment: { classId: { in } } }
    })` and `getConflictCandidates` ONCE per DISTINCT semester across the
    whole batch, then do the final-state ROOM check entirely in memory —
    same conflict result, ~N× fewer DB round trips. The pairwise helper
    keeps its per-call fetch (fine — it runs once); its unused
    `finalRoomByClass` param was dropped. Test mock for
    `timetableSlot.findMany` updated to handle the `{ in: [...] }` shape
    and inject `assignment.classId`. All 7 + 41 (classes) + 110
    (timetable) tests pass.

Bug fix + change — cross-period session row placement, and 12-hour time
  display everywhere (branch `main`):
  - **BUG — cross-period session rendered in the wrong shift row**
    (Timetable Report grid + its Excel export): `buildNowGrids`
    (`admin/timetable/now-grid.ts`) groups sessions by the CLASS's
    `(studyMode, period)` and builds that group's rows from ONLY that
    period's Shift templates. A cross-period-override session's real time
    belongs to the OTHER period, so it matched no row in its own group —
    `ScheduleGrid`'s `rowForSession` then fell back to the numerically
    "closest" row (e.g. an 11:00 session shown under a 13:00 Afternoon
    shift row, per the screenshot). Fix: `rowsForGroup` now, for any
    CROSS-PERIOD-OVERRIDE session whose start time falls outside every
    own-period row, ADDS a row at that session's actual time — named from
    whichever same-study-mode Shift window contains it (from either
    period), else the raw `HH:MM–HH:MM` range — and marks it
    `crossPeriod: true` so `ScheduleGrid` tints it violet with a
    "cross-period" sublabel (the card keeps its own violet
    badge/border). `NowGridRow` gained an optional `crossPeriod`. A
    NON-cross-period session that drifts outside every window keeps the
    pre-existing closest-row fallback (a rare hand-retimed edge, not what
    this bug was about). Fixes both the on-screen grid and
    `exportTimetable` (which reuses `buildNowGrids` + `rowIdForSession`).
    The interactive Build Timetable / auto-generate grids are unchanged —
    their cross-period rows are the documented opt-in "Show cross-period
    shifts" toggle (`crossPeriodRows`), the deliberate drag-intent
    signal. `weekly-grid.tsx` (Lecturer/Student "My Schedule") never had
    the bug — its rows come from the sessions' own distinct times.
    Regression tests in `admin/timetable/now-grid.test.ts`.
  - **CHANGE — 12-hour time display**: new shared `lib/time-format.ts`
    (`formatTime12h("13:00") -> "1:00 PM"`, `formatTimeRange12h`) — pure,
    no imports, used everywhere a stored 24h "HH:MM" is RENDERED. Stored
    values are untouched; native `<input type="time">` editors keep their
    own 24h value. Applied in: `components/timetable/schedule-grid.tsx`
    (row sublabels, `PlacedCard` time line + edit-button + title,
    `CompactSessionChip` title, cross-period shift `<option>`s),
    `weekly-grid.tsx` (row labels), `today-schedule-widget.tsx` (session
    times), `now-view-client.tsx` (shift quick-buttons, header line,
    current-time), `now-grid.ts` (synthesized row names),
    `admin/timetable/actions.ts` `exportTimetable` (Excel "Shift" column
    + session cell text), `shifts/shifts-client.tsx` (list),
    `timetable-client.tsx` (Add/Edit shift picker), `build-timetable-client.tsx`
    (room-conflict dialog), `admin/auto-timetable/preview-export.ts`
    (`rowLabel` — PDF/Excel preview export). New `lib/time-format.test.ts`;
    `exportTimetable` / `preview-export` test assertions updated to the
    12h strings. Full suite: 1119 passing. `tsc --noEmit` + ESLint clean.
    Not visually verified in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

New feature — "Study Mode" filter on the Timetable Report (branch
  `main`): a Study Mode dropdown (Fulltime / Parttime) alongside the
  existing Class/Lecturer/Room/Campus/Semester/Semester Level/Day
  filters on `/admin/timetable` and `/dean/timetable`'s unified grid
  view. (Note: there was never a "Program" filter on this page — the
  request that asked for this named one alongside the others, but no
  such filter exists here; Program filtering lives elsewhere, e.g. the
  Classes table and the Bulk Update Period dialog.)
  - **Server-side narrowing, not client-side hiding** — same pattern as
    every other filter on this page. `TimetableFilters`/
    `TimetableExportFilters` (`admin/timetable/queries.ts`) gained
    `studyMode?: StudyMode`; `buildTimetableWhere` ANDs in
    `{ assignment: { class: { studyMode } } }` when set, composing with
    every other condition exactly like `semesterLevel` does. New
    `parseStudyMode(value)` (mirrors `parseSemesterLevel`) validates the
    raw URL string to `"FT" | "PT" | undefined`. `TimetablePanelSearchParams`
    gained `studyMode?: string`; `getTimetablePanelData` parses it into
    the where-builder. `getSlotsForExport` (used by both `exportTimetable`
    and the 60s `getNowSnapshot` live poll) takes the same already-parsed
    `studyMode` filter, so the on-screen grid, the live refresh, and the
    export can never disagree about what's in view.
  - **Composes with Semester Level's per-class grouping** — since the
    filter narrows at the `TimetableSlot` query itself (before
    `buildNowGrids` ever groups the results), picking a Study Mode while
    Semester Level is also active simply means each per-class section
    only ever contains classes of that mode; no change was needed in
    `now-grid.ts`.
  - **Schema/actions**: `timetableExportParamsSchema` and
    `nowSnapshotParamsSchema` (`admin/timetable/schema.ts`) both gained
    `studyMode: z.enum(["FT", "PT"]).optional()`; `exportTimetable` and
    `getNowSnapshot` (`admin/timetable/actions.ts`) both pass it straight
    through to `getSlotsForExport`.
  - **UI** (`now-view-client.tsx`): a plain `Select` ("All study modes" /
    "Fulltime" / "Parttime", `"all"`-sentinel-free since it uses the same
    empty-string-means-no-filter convention as Semester Level) sits
    between Semester Level and Day, URL-synced via `useUrlTableState`,
    included in "Reset Filters". Two secondary UX conveniences reuse the
    filter, mirroring how a picked Class already narrows the shift
    quick-select: (1) the Shift quick-select buttons narrow to the
    picked study mode when no specific Class is picked (a picked Class
    still wins, same as before); (2) the Class filter's own option list
    narrows to classes of the picked study mode — same progressive-
    narrowing convention as Campus narrowing Room's options — without
    auto-clearing a since-mismatched Class selection (same
    established "don't fight the URL state" precedent as the Campus/Room
    pair). **Print** captures whatever's currently on screen already
    (no change needed) — filtering by Study Mode narrows the printed
    grid exactly like every other filter.
  - **Excel export**: unaffected beyond the new filter parameter —
    `exportTimetable` already builds its workbook from whatever
    `getSlotsForExport` returns, so a Study Mode filter simply means
    fewer/narrower groups end up as sheets, same as any other filter.
  - Tests: `queries.test.ts` gained `buildTimetableWhere`/`parseStudyMode`
    coverage (composition with every other filter, an unrecognized value
    being dropped rather than passed through raw) and a
    `getSlotsForExport`/`getTimetablePanelData` studyMode-composes-with-
    other-filters case each. `actions.test.ts` gained matching
    `exportTimetable`/`getNowSnapshot` composition cases. Full suite:
    1127 passing. `tsc --noEmit` and ESLint on the touched files clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Change — Class filter dependency on Semester Level + Study Mode, with
  stale-selection clearing (branch `main`, `admin/timetable/
  now-view-client.tsx` only): the Class dropdown's own options on the
  Timetable Report now narrow to whichever classes match the CURRENTLY
  selected Semester Level and/or Study Mode — either, both, or neither
  (with neither set, every class is offered exactly as before). This
  supersedes the previous phase's "without auto-clearing a since-
  mismatched Class selection" note above for Study Mode specifically —
  that decision is now revisited for both dimensions together, per this
  request's explicit instruction.
  - **One shared predicate**: `classMatchesNarrowing(cls, semesterLevel,
    studyMode)` (a plain module-level function in `now-view-client.tsx`,
    both params raw filter strings, `""` meaning "not narrowing by that
    dimension") is the single source of truth for both what the Class
    dropdown OFFERS (`classesForFilter = classes.filter(c =>
    classMatchesNarrowing(c, semesterLevelFilter, studyModeFilter))`,
    replacing the prior Study-Mode-only version) and whether an
    ALREADY-SELECTED class is now stale after a change.
    `currentSemesterNumber` is compared as `String(cls.currentSemesterNumber)
    !== semesterLevel` — a class with no level set (`null`) never
    matches a specific picked level, same exact-match behavior as the
    server-side `buildTimetableWhere`.
  - **Stale-selection clearing, done atomically**: two new handlers,
    `selectSemesterLevel`/`selectStudyMode`, replace the two Selects'
    previous inline `table.setFilter(...)` calls. Each computes the new
    filter value, checks whether the CURRENTLY selected class (if any)
    still matches the narrowed set under the new value (holding the
    OTHER dimension's current value fixed), and if not, clears `classId`
    in the SAME `table.setFilters({...})` call that sets the changed
    filter — never two sequential `setFilter` calls, which would
    silently clobber each other (`use-url-table-state.ts`'s own comment
    on this, and the Weekly Grid's earlier campus-narrows-room attempt
    that had to be reverted for exactly that reason — see the "Campus"
    roadmap entry above). Matches the exact interaction rule this app
    already established for "Now" vs. an explicit Day pick.
  - No schema/permission/action change — purely a client-side dropdown-
    narrowing + selection-consistency fix, same as the Study Mode filter
    phase before it. No new test file (this codebase has no `.tsx` unit
    tests anywhere, including for the structurally identical
    `roomsForFilter`/`plansForClass`-style helpers elsewhere). `tsc
    --noEmit`, ESLint on the touched file, and the full Vitest suite
    (1127 passing, unchanged — this touches no code any existing test
    exercises) were all run clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Display change — Timetable Report filter row reordered to match the
  Class-narrowing dependency (branch `main`, `admin/timetable/
  now-view-client.tsx` only): purely visual — the filter dropdowns' DOM/
  visual order is now Semester Level, Study Mode, Class, Lecturer, Room,
  Campus, Semester, Day (was Class, Lecturer, Room, Campus, Semester,
  Semester Level, Study Mode, Day) — Class now sits visually right after
  the two filters that narrow its own options (`classMatchesNarrowing`,
  from the prior phase), instead of appearing before them. Every other
  filter's relative order (Lecturer, Room, Campus, Semester, Day) is
  unchanged. (Note: there is still no "Program" filter on this page —
  same as the two phases before this one — so it isn't part of the
  reordered row.) No logic/behavior change at all: every filter's value,
  `onValueChange` handler, and options list are untouched — only their
  JSX order moved. `tsc --noEmit`, ESLint on the touched file, and the
  full Vitest suite (1127 passing, unchanged) were all run clean.
  Not visually verified end-to-end in a browser — same
  `next/navigation`-needs-a-real-authenticated-request constraint noted
  throughout this log.

New feature — Special Exam / Missed Exam Registration + EXAM_OFFICE role
  (branch `feature/missed-exam-registration`): see the new business-rule
  entry above (right before the WhatsApp Notifications section) for the
  full current-state design — this entry is the changelog.
  - **Schema** (migration `20260913000000_missed_exam_registration`,
    hand-written — this environment has no live DB connectivity, same
    constraint noted throughout this log; apply via `prisma migrate
    deploy` and confirm the seeded role/permissions directly against the
    real DB before rollout): new `MissedExamType`/`MissedExamReasonType`
    enums, `missed_exam_records` table with FKs to `students`, `courses`,
    `lecturer_course_assignments`, `semesters`, and `users` (recordedBy).
    Idempotently seeds the new `EXAM_OFFICE` system role and the two new
    permission keys (`exam.records.manage` granted to ADMIN+DEAN,
    `exam.records.view` granted to EXAM_OFFICE only), same guarded
    `INSERT ... WHERE NOT EXISTS` pattern as every prior role/permission-
    seeding migration (`20260722010000_dailylog_permissions`).
    `lib/permissions.ts` gained the matching entries in `PERMISSIONS`,
    `SYSTEM_ROLES`, `DEFAULT_ROLE_GRANTS`, and `SYSTEM_ROLE_DESCRIPTIONS`
    — `prisma/seed.ts` needed NO change, since it already loops
    `SYSTEM_ROLES` generically.
  - **`lib/dean-scope.ts`** gained `missedExamRecordDeanWhere` (nests
    through `assignment` -> `assignmentDeanWhere`, reused not duplicated)
    for the Admin/Dean registration list's own faculty scope — the
    Exam Office report deliberately never imports it.
  - **Admin/Dean write side** (`app/(app)/admin/missed-exams/` — schema,
    queries, actions, panel, client, page; `app/(app)/dean/missed-exams/
    page.tsx` imports the same panel, one-implementation-two-routes
    exactly like Daily Log/Timetable/Workload Import): a
    `resolveMissedExamScope(userId)` helper re-derives ADMIN-vs-DEAN
    scope from the caller's role every call (`getUserAccess(...)
    .roleNames`), returning both the record-list scope and the student-
    picker scope; `getStudentExamOptions`/`getStudentExamOptionsAction`
    resolve a picked student's course options from their real ACTIVE
    enrollments matched to a `LecturerCourseAssignment` by the
    course+class+semester tuple, dean-scoped per-enrollment (not just via
    the student's current class). `recordMissedExam` re-verifies student,
    assignment, AND the matching active enrollment server-side before
    writing (never trusts the client's picker round-trip), and audits
    `MISSED_EXAM_RECORDED`. Nav: a "Missed Exams" entry
    (`href`/`deanHref`, `exam.records.manage`); both `admin/layout.tsx`
    and `dean/layout.tsx` section-permission lists gained the key.
  - **Exam Office report** (`app/(app)/exam-office/` — its own standalone
    section: `layout.tsx` gates on `exam.records.view`, `page.tsx`
    re-checks the same permission again before querying, matching this
    app's "the server-side check is the real boundary" rule everywhere
    else): `queries.ts`'s `buildExamOfficeWhere`/`getExamOfficePanelData`
    apply NO dean/department scoping at all — university-wide by
    construction, with Faculty as one plain filter among Semester/
    Course/Exam Type/Reason Type/free-text search. `actions.ts`'s
    `exportMissedExamReport` mirrors the same filters into an xlsx
    export (`xlsx` + base64, same pattern as Dean/Lecturer Reports). Nav:
    a separate "Missed Exam Records" entry gated on `exam.records.view`
    alone (never `exam.records.manage` — the two permissions are
    completely independent, matching the feature's WHAT-split design).
  - `app/(app)/page.tsx` gained an EXAM_OFFICE landing redirect to
    `/exam-office`, placed after STUDENT in the existing ADMIN > DEAN >
    LECTURER > STUDENT priority chain (role names are presentation only,
    unchanged convention).
  - Tests: `lib/permissions.test.ts` gained EXAM_OFFICE/exam.records.*
    coverage (the DEAN exact-grant-list pin updated, a new exact-list pin
    for EXAM_OFFICE's single key, ADMIN/DEAN-hold-manage-not-view
    assertions); `lib/dean-scope.test.ts` gained
    `missedExamRecordDeanWhere` coverage (including the empty-array
    case); new `admin/missed-exams/actions.test.ts` (permission gate,
    ADMIN-unscoped vs. DEAN-scoped-via-dean_departments on both the
    student and assignment lookups, STUDENT_NOT_FOUND/
    ASSIGNMENT_NOT_FOUND/NOT_ENROLLED guards, the create+audit payload,
    and `getStudentExamOptionsAction`'s scoping/resolution behavior) and
    `admin/missed-exams/queries.test.ts` (`buildMissedExamWhere`,
    `resolveMissedExamScope`'s ADMIN-vs-DEAN shape, the unassigned-DEAN
    empty state); new `exam-office/queries.test.ts` (proves
    `buildExamOfficeWhere`/`getExamOfficePanelData` never add a hidden
    department scope) and `exam-office/actions.test.ts`
    (`exportMissedExamReport`'s permission gate and a real
    `XLSX.read`-round-trip assertion on the exported rows). Full suite:
    1156 passing (one unrelated pre-existing ExcelJS-cold-start timeout
    flake in `admin/timetable/actions.test.ts` under full-suite parallel
    load, already documented earlier in this log — passes cleanly in
    isolation). `tsc --noEmit` and ESLint on the touched files are clean
    (only the pre-existing `react-hooks/incompatible-library` warning on
    a `form.watch()` call, same as every other form in this app).
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration also could not be applied to a
    real DB from this environment (no network access) and needs
    `prisma migrate deploy` plus a direct check that the seeded
    EXAM_OFFICE role/permissions landed correctly before this is
    considered fully rolled out.

Business rule change — Missed Exam Registration restructured into two
  steps: an admin-defined Special Exam Period, then a bulk student-
  registration grid against it (branch `feature/special-exam-periods`):
  see the "Special Exam / Missed Exam Registration" business rule above
  (fully rewritten) for the current-state design — this entry is the
  changelog. Supersedes the previous phase's single-record dialog form
  (pick one student -> one course -> Save) entirely.
  - **Schema**: new `SpecialExamPeriod` model (migration
    `20260913010000_special_exam_periods`, hand-written — same no-DB-
    connectivity constraint noted throughout this log). `MissedExamRecord`
    lost its bare `semesterId` column in favor of `specialExamPeriodId`.
    The migration is defensive about the prior phase's migration possibly
    already being live with real rows (it almost certainly isn't — this
    whole feature was only merged in the immediately preceding phase and
    has never been `prisma migrate deploy`ed anywhere): it backfills one
    `SpecialExamPeriod` per distinct `semester_id` any pre-existing
    `missed_exam_records` row referenced (attributed to whichever user
    recorded the earliest such row for that semester — a real, traceable
    choice, never a fabricated system user) before dropping the old
    column and making the new one `NOT NULL`. Also seeds the new
    `exam.periods.manage` permission (ADMIN only). Verified via `prisma
    migrate diff --from-empty` that the two migrations together produce
    byte-identical DDL to the current `schema.prisma`.
  - **`lib/permissions.ts`**: new `exam.periods.manage` key (ADMIN-only
    default grant) alongside the existing `exam.records.manage`/
    `exam.records.view`; `admin/layout.tsx`'s section-permission list
    gained it (DEAN's layout deliberately did not, since DEAN never holds
    it).
  - **FORM 1 — `admin/exam-periods/`** (new module: schema/actions/
    queries/panel/page/client): "Create period" picks an Academic Year
    then one of its Semesters (client-side excludes semesters that
    already have a period, computed from the already-loaded list) ->
    `createSpecialExamPeriod` re-verifies the semester belongs to that
    year and pre-checks the `(academicYearId, semesterId)` duplicate with
    a friendly, specific thrown message before ever relying on the raw
    unique constraint — same pattern as `createSemester`'s own duplicate
    guard. A list of periods with a Deactivate/Reactivate toggle
    (`setSpecialExamPeriodActive`, a plain never-hard-delete convention
    consistent with Room/Campus/Shift). New nav entry "Special Exam
    Periods" (`exam.periods.manage`, ADMIN-only, standalone — not shared
    with Dean, unlike every other dean-scoped module in this app).
  - **FORM 2 — `admin/missed-exams/` rewritten as a bulk grid**: the old
    single-student/single-course dialog and its `recordMissedExam`/
    `getStudentExamOptionsAction` are GONE, replaced by Period -> Semester
    Level -> Class -> a bulk grid (one row per active enrollment in that
    class for the period's semester, resolved to its real
    `LecturerCourseAssignment` by courseId — classId+semesterId are fixed
    for the whole grid, so this is a single class-wide lookup, not the
    old per-student tuple match) with Midterm/Final/All checkboxes (All
    is a derived checkbox, `checked = midterm && final`, no separate
    stored state) plus per-row Reason Type/Note and a client-side search
    filter. New `recordMissedExamsBulk` re-derives the exact same valid
    (student, assignment) pairs the grid was built from before writing —
    an invalid/tampered row is silently skipped, never force-created —
    and creates every valid row via ONE `createMany` (no interactive
    transaction needed, since every check is a plain read done before the
    single write). Audited as ONE `MISSED_EXAM_BULK_RECORDED` summary
    entry per submission (matching the established
    one-entry-per-batch-operation convention — BULK_ASSIGNED,
    TIMETABLE_WEEK_BUILT — never one row per record, unlike the prior
    phase's single-entry-per-record `MISSED_EXAM_RECORDED`, which no
    longer fires). The zero-periods-yet case shows a blocking "No Special
    Exam Period set up yet" message with a direct link to Form 1, rather
    than silently blocking or letting the grid render with nothing
    selected — a period that exists but doesn't match the active academic
    semester gets a non-blocking inline note instead (retroactive
    registration against an older period is a legitimate, intentional
    choice, not an error).
  - **Exam Office report** (`exam-office/`): its `semesterId`/`semesters`
    filter and prop were replaced by `specialExamPeriodId`/`periods` —
    filtering by period inherently filters by academic year + semester
    together, so the separate raw semester dropdown is gone. Every
    period (active or not) is offered, unlike Form 2's active-only
    picker, since the report is a historical view. The Excel export's
    "Semester" column became "Special Exam Period".
  - Tests: old `admin/missed-exams/actions.test.ts`/`queries.test.ts`
    (single-record flow) deleted and replaced with bulk-grid-shaped
    suites (`getClassesForLevelAction`/`getMissedExamGridRowsAction`/
    `recordMissedExamsBulk`, and `buildMissedExamWhere`/
    `resolveMissedExamScope`/`getClassLevelsForScope`/`getClassesForLevel`/
    `getMissedExamGridRows`/`getMissedExamPanelData` — permission gates,
    dean-scoping on the class lookup, the courseId-based assignment
    match including the skip-unmatched case, the silent-skip-on-tamper
    guard, the single-createMany + single-audit-entry behavior). New
    `admin/exam-periods/actions.test.ts` (permission gate,
    SEMESTER_NOT_FOUND guard, the friendly duplicate message, name
    auto-composition, deactivate/reactivate + audit). `exam-office/
    queries.test.ts`/`actions.test.ts` updated for the
    `specialExamPeriodId` filter and column rename. `lib/permissions.test.ts`
    gained an `exam.periods.manage`-is-ADMIN-only test. Full suite: 1171
    passing. `tsc --noEmit` and ESLint on the touched files are clean
    (the two `react-hooks/set-state-in-effect` errors from clearing
    stale grid/class-list state on an empty pick were fixed with the same
    documented `eslint-disable` pattern `send-notification-client.tsx`
    already uses for the identical shape, not suppressed blindly).
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration also could not be applied to a
    real DB from this environment (no network access) and needs `prisma
    migrate deploy` plus a direct check that the seeded
    `exam.periods.manage` grant and the (near-certainly-empty) backfill
    landed correctly before this is considered fully rolled out.

New feature — Missed Exam Registration gains per-record Edit/Delete, plus
  a separate exam.records.delete permission and Reason Type
  SearchableSelect polish (branch `feature/missed-exam-edit-delete`): see
  the updated "Special Exam / Missed Exam Registration" business rule
  above for the full current-state design — this entry is the changelog.
  - **New permission**: `exam.records.delete` (migration
    `20260914000000_exam_records_delete_permission`, idempotent seed
    granting it to ADMIN + DEAN — the same default holder set as
    `exam.records.manage`, since the split is about independent
    grantability via the existing per-role/per-user system, not a
    different default population). `exam.records.manage`'s own
    description was updated to say "register AND EDIT" (it always
    implicitly covered edit; this makes that explicit now that delete is
    carved out separately). `lib/permissions.test.ts` gained a dedicated
    test plus updated the DEAN exact-grant-list pin.
  - **`admin/missed-exams/actions.ts`** gained `updateMissedExamRecord`
    (`exam.records.manage`) and `deleteMissedExamRecord`
    (`exam.records.delete`), both built on a shared `findScopedRecord`
    helper that applies the caller's `MissedExamScope` (from
    `resolveMissedExamScope`) directly in the `findFirst` lookup — same
    "ownership-check-IS-the-query" idiom as everywhere else in this app,
    so an out-of-scope record resolves as `NOT_FOUND`, never a leak.
    Update only ever touches `examType`/`reasonType`/`reasonNote`
    (audited old->new as `MISSED_EXAM_UPDATED`); delete is a genuine hard
    delete (no `deletedAt` column on this model, same precedent as
    `deleteLecturer`) audited as `MISSED_EXAM_DELETED` with a snapshot of
    what was removed.
  - **`admin/missed-exams/panel.tsx`** switched from `getCurrentUser` to
    `getSessionContext` so it can compute `canDelete =
    ctx.permissions.has("exam.records.delete")` and pass it down —
    purely a client-side UI gate (hides the Delete button for a
    manage-but-not-delete user); the real boundary is
    `deleteMissedExamRecord`'s own `requirePermission` call.
  - **`missed-exams-client.tsx`**: the records list gained an Edit
    (pencil icon, always shown — reaching this page already requires
    `exam.records.manage`) and Delete (trash icon, shown only when
    `canDelete`) action per row. Edit opens a new `EditRecordDialog`
    (Exam Type plain `Select` — Midterm/Final/Both — plus Reason Type
    `SearchableSelect` and a Reason Note input, pre-filled from the
    record); Delete confirms via `window.confirm` (same lightweight
    pattern as `deleteLecturer`/`deleteTimetableSlot` — no bespoke
    `AlertDialog` component exists in this app) before calling
    `deleteMissedExamRecord`. Reason Type's plain `Select` was replaced
    by `SearchableSelect` in THREE places for consistency — the filter
    bar, the bulk grid's per-row picker, and the new Edit dialog — sharing
    one `REASON_TYPE_OPTIONS` constant (plus a `REASON_TYPE_FILTER_ITEMS`
    variant prefixing an "All reasons" `""`-value entry, matching this
    app's established `SearchableSelect`-filter convention of passing `""`
    straight through rather than an `"all"` sentinel). No change to the
    four Reason Type options themselves.
  - Tests: `admin/missed-exams/actions.test.ts` gained
    `updateMissedExamRecord`/`deleteMissedExamRecord` suites (permission
    gates — including asserting `deleteMissedExamRecord` checks
    `exam.records.delete` specifically, not `exam.records.manage` — dean
    scoping via the shared `findScopedRecord` lookup, the old->new audit
    payload for update, the what-was-deleted audit payload for delete,
    and the reasonNote-cleared-to-null case). Full suite: 1180 passing.
    `tsc --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration also could not be applied to a
    real DB from this environment (no network access) and needs `prisma
    migrate deploy` plus a direct check that `exam.records.delete` landed
    on the intended roles before this is considered fully rolled out.

Business rule change — Form 2 looks a student up by ID and shows their
  FULL enrollment history (grouped by semester level), instead of a
  Class/Semester-Level picker (branch `feature/missed-exam-enrollment-lookup`):
  see the updated "Special Exam / Missed Exam Registration" business rule
  above for the full current-state design — this entry is the changelog.
  - **Schema**: `MissedExamRecord.courseId`/`assignmentId` are GONE,
    replaced by a single `enrollmentId` FK to `StudentCourseEnrollment`
    (migration `20260915000000_missed_exam_record_enrollment_ref`,
    hand-written — no DB connectivity in this environment, same
    constraint noted throughout this log). This is what makes a repeated
    course (two enrollments for the same course, e.g. a retake)
    correctly attributable to the exact attempt a missed exam happened
    in — the old design tied a record to a `LecturerCourseAssignment`
    (course+class+semester), which can't distinguish between two
    enrollments in the same course/class/semester the way a specific
    enrollment id can. `Course`/`LecturerCourseAssignment` lost their
    `missedExamRecords` back-relations; `StudentCourseEnrollment` gained
    one. The migration backfills defensively (resolving each pre-existing
    row's enrollment via its old course_id + the old assignment's
    class_id/semester_id, preferring an ACTIVE match) and deletes any
    genuinely orphaned row before tightening the new column to `NOT
    NULL` — expected to affect zero rows in practice, since nothing has
    ever been `prisma migrate deploy`ed against a real database from this
    environment. Verified via `prisma migrate diff --from-empty` that the
    resulting DDL matches `schema.prisma` exactly.
  - **`lib/dean-scope.ts`**: `missedExamRecordDeanWhere` now nests through
    `enrollment` (reusing the existing `enrollmentDeanWhere`, not
    duplicated) instead of `assignment` — simpler than before, since an
    enrollment already carries its own `classId` directly.
  - **`admin/missed-exams/queries.ts`** rewritten: `getClassLevelsForScope`/
    `getClassesForLevel`/`getMissedExamGridRows` (the old Semester-Level
    -> Class -> class-roster resolution) are GONE, replaced by
    `findStudentByNo` (case-insensitive, dean-scoped via
    `studentDeanWhere`) and `getStudentEnrollmentRows` (every real
    `StudentCourseEnrollment` for that student, ANY status — a missed
    exam can legitimately need registering against an older, no-longer-
    ACTIVE attempt, so nothing is excluded by status — dean-scoped
    PER-ENROLLMENT via each enrollment's own class, same "a past
    enrollment under an out-of-scope class stays invisible" rule Dean
    Reports' per-student history already established). Each row's
    semester LEVEL (1..8) is resolved via
    `ClassCoursePlan(classId, courseId).semesterNumber` — deliberately
    NOT `Class.currentSemesterNumber`, which only reflects that class
    row's level TODAY: since a batch's class row is permanent while only
    `currentSemesterNumber` advances (see the batch/class model business
    rule), using it directly would mislabel ALL of a student's older
    enrollments as today's level. An enrollment with no matching
    `ClassCoursePlan` row resolves to `level: null`, grouped under
    "Unspecified level" client-side rather than dropped.
  - **`admin/missed-exams/actions.ts`**: `getClassesForLevelAction`/
    `getMissedExamGridRowsAction` are GONE, replaced by ONE
    `lookupStudentForMissedExam(studentNo)` (permission-gated,
    dean-scoped, returns `{student, rows} | null`). `recordMissedExamsBulk`'s
    input schema dropped `classId` in favor of a top-level `studentId`;
    each row is now keyed by `enrollmentId` alone (no more
    `studentId`/`assignmentId` per row, since the student is already
    fixed for the whole submission and there's no assignment to resolve
    anymore). Re-validation re-derives the student's exact same valid
    enrollment set via `getStudentEnrollmentRows` before writing — a
    submitted `enrollmentId` not in that set is silently skipped, never
    force-created. The `MISSED_EXAM_BULK_RECORDED` audit entry's entity
    changed from `SpecialExamPeriod` to `Student` (entityId = the
    student) — now that a submission is fundamentally "this student's
    checked enrollments," not "this class's roster." `updateMissedExamRecord`/
    `deleteMissedExamRecord`'s shared `findScopedRecord` helper now
    includes `enrollment: { course: {...} } }` instead of a direct
    `course` relation.
  - **`missed-exams-client.tsx`** rewritten: the Semester Level -> Class
    cascading pickers are gone, replaced by a Student ID `Input` +
    "Look up" button (Enter key also triggers it). A successful lookup
    shows the student's name/ID plus their enrollment count, then the
    grid — grouped into per-level `<details open>` sections (native, no
    new dependency, same convention as the auto-generate multi-class
    overview's own per-class sections), each listing that level's
    enrollments as Course | Class | Status | Midterm | Final | All |
    Reason Type | Reason Note rows (Status uses the exact same
    `STATUS_VARIANT` badge-color convention as
    `admin/enrollments/enrollments-client.tsx`, reused not reinvented).
    The client-side search box now filters by course/class name (there's
    no more student column to search within a single student's own
    grid). The records list below is otherwise unchanged (Edit/Delete,
    filters, pagination) beyond reading `r.enrollment.course`/
    `r.enrollment.class` instead of `r.course`/`r.assignment.class`.
  - **`exam-office/`** (queries, actions, client) updated in lockstep:
    every `course`/`assignment` reference became `enrollment.course`/
    `enrollment.class`, including the `courseId`/`departmentId` filter
    where-clauses and the Excel export's column values. No visible
    behavior change to the report itself — purely a data-access-path
    update following the schema change.
  - Tests: `lib/dean-scope.test.ts`'s `missedExamRecordDeanWhere` case
    updated for the new `enrollment`-nested shape.
    `admin/missed-exams/queries.test.ts` and `actions.test.ts` were
    substantially rewritten for the new design (student lookup,
    per-enrollment level resolution including the no-matching-plan-row
    case, the repeated-course-surfaces-as-two-rows case, per-enrollment
    dean scoping, the `enrollmentId`-keyed bulk-create re-validation and
    its `Student`-entity audit payload). `exam-office/queries.test.ts`
    and `actions.test.ts` updated their where-clause/fixture shapes for
    the `enrollment`-nested relations. Full suite: 1180 passing (same
    count as before — this was a design correction, not new coverage
    added net). `tsc --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration also could not be applied to a
    real database from this environment (no network access) and needs
    `prisma migrate deploy` before this is considered fully rolled out.

Business rule change — Special Exam Period gains Open/Closed status
  (reopenable), and Form 2 filters a student's enrollment history by the
  selected period's semester-level parity (branch
  `feature/missed-exam-enrollment-lookup`): two related additions to
  Special Exam / Missed Exam Registration.
  - **PART 1 — parity filtering (Form 2)**: `lookupStudentForMissedExam`
    now takes the selected `periodId` (previously just `studentNo`) and
    filters the student's enrollment history down to ONLY the semester
    levels matching THAT PERIOD's own Academic Calendar Semester parity
    — Semester 1 -> odd levels (1,3,5,7), Semester 2 -> even (2,4,6,8) —
    reusing `parityForAcademicSemesterNumber` from `lib/auto-timetable.ts`
    (the exact same odd/even rule the auto-timetable generator's
    sequential-level eligibility already established, not reinvented).
    This is the SELECTED period's semester, never necessarily today's
    globally active one, so office staff can still register against a
    past period using its own correct parity. New pure helpers in
    `admin/missed-exams/queries.ts`: `resolveSpecialExamPeriodParity`
    (thin wrapper) and `filterRowsByParity` (excludes a row whose level
    is `null` too, since an unresolved level can't be verified to match
    either parity — "ONLY the semester levels matching parity" is taken
    literally; when the period's semester has no `semesterNumber` set at
    all, a nullable legacy field, filtering is skipped entirely rather
    than guessed, same "don't guess on a nullable legacy field" fallback
    this app uses elsewhere). `StudentLookupData` gained `periodName`,
    `parity`, and `totalEnrollments` (the pre-filter count) so the client
    can report how many other-level enrollments were hidden, rather than
    having them silently vanish with no explanation. Zero matching
    enrollments shows "No courses found for {student} in {period}'s
    semester levels" — reused for both "genuinely zero enrollments" and
    "zero after filtering," since the wording is accurate either way.
    Picking a different period clears any in-progress lookup client-side
    (`selectPeriod`) — a grid built under the old period's parity would
    otherwise misleadingly stick around under the new one.
    `recordMissedExamsBulk`'s own re-validation applies the IDENTICAL
    `filterRowsByParity` before building its valid-enrollment-id set, so
    a submitted row for a non-matching-parity level is silently skipped
    (never force-created) exactly like every other invalid-row case.
  - **PART 2 — Open/Closed period status**: converts what was already a
    plain `isActive` boolean (see the "Special Exam Period" schema bullet
    above — it always meant "open for new registrations vs. closed," just
    mislabeled and only ever checked client-side) into a proper
    `SpecialExamPeriodStatus` enum (`OPEN`/`CLOSED`, default `OPEN`,
    migration `20260916000000_special_exam_period_status` — renames the
    column and backfills `is_active = false` rows to `CLOSED`; kept as
    ONE field rather than adding a second, overlapping one, since it was
    already exactly this concept). `setSpecialExamPeriodActive` ->
    `setSpecialExamPeriodStatus(id, "OPEN" | "CLOSED")`
    (`admin/exam-periods/actions.ts`, still `exam.periods.manage` —
    ADMIN-only, DEAN never touches period status, same as it never
    creates one), audited as `SPECIAL_EXAM_PERIOD_CLOSED`/`_REOPENED`
    (old/new status, who/when via the standard `audit()` helper). **Close
    is REOPENABLE, not one-way** — chosen over a one-way close because
    every other status toggle in this app (Room/Campus/Shift deactivate/
    reactivate, Student `isActive`) is reversible, and an office mistake
    (closing the wrong period) shouldn't need a support ticket to fix;
    reopening never touches any already-recorded `MissedExamRecord`
    either way. The Close action requires a `window.confirm` with the
    exact text asked for ("This will prevent any further missed-exam
    registrations for this period. This can be reopened later if
    needed.") — Reopen needs no confirmation, matching this app's existing
    reactivate-needs-no-confirm convention. **Enforcement is real and
    server-side, not just a UI convenience**: `getActiveExamPeriodOptions`
    only ever offers `status: "OPEN"` periods to Form 2's picker (a
    CLOSED one simply isn't selectable — satisfies the "not even
    selectable" option directly, no separate greyed-out-item UI was
    built since exclusion already fully covers it), AND
    `recordMissedExamsBulk` independently re-checks `period.status ===
    "OPEN"` before writing anything, throwing `PERIOD_CLOSED` otherwise —
    a stale page left open since before a period was closed cannot still
    save. `lib/action-error.ts` maps `PERIOD_CLOSED` to "This special exam
    period is closed — no new registrations can be made." **Existing
    records under a closed period are completely unaffected** —
    `updateMissedExamRecord`/`deleteMissedExamRecord` never check period
    status at all, so Edit/Delete keep working exactly as governed by
    `exam.records.manage`/`.delete`, regardless of the period's status;
    closing only blocks NEW registrations, confirmed as the intended
    behavior.
  - Tests: `admin/exam-periods/actions.test.ts`'s
    `setSpecialExamPeriodActive` suite renamed/rewritten for
    `setSpecialExamPeriodStatus` (close/reopen, old->new audit payload).
    `admin/missed-exams/actions.test.ts` gained parity-filtering coverage
    on `lookupStudentForMissedExam` (matches, excludes a mismatched
    level, no filtering when the period's semester has no number) and on
    `recordMissedExamsBulk` (`PERIOD_CLOSED` thrown and never writes; a
    mismatched-parity row silently skipped). `admin/missed-exams/
    queries.test.ts` gained a `getActiveExamPeriodOptions` where-clause
    assertion (`status: "OPEN"`) and dedicated suites for
    `resolveSpecialExamPeriodParity`/`filterRowsByParity`. Full suite:
    1191 passing. `tsc --noEmit` and ESLint on the touched files are
    clean; `npx prisma generate` was run against the updated schema
    (confirmed the new `SpecialExamPeriodStatus` enum compiles end to
    end) — the migration itself could not be applied to a real database
    from this environment (no network access, same constraint noted
    throughout this log) and needs `prisma migrate deploy` before this is
    considered fully rolled out.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

New feature — Historical Enrollments Import (branch `main`): see the new
  "Historical Enrollments Import" business rule above for the full
  current-state design — this entry is the changelog. A bulk Excel/CSV
  import for backfilling `StudentCourseEnrollment` records that were
  never entered when the system launched.
  - **No schema/migration change** — this reuses the existing
    `StudentCourseEnrollment` model and `EnrollmentStatus` enum as-is;
    the only thing new is a fourth Server-Action trio
    (`admin/enrollments/historical-import-actions.ts`:
    `downloadHistoricalEnrollmentImportTemplate`/
    `previewHistoricalEnrollmentImport`/`confirmHistoricalEnrollmentImport`)
    plugged into the same generic `components/admin/bulk-import-dialog.tsx`
    every other bulk import in this app already uses, and the same
    generic `lib/import/{parse,template,preview}.ts` helpers (`buildPreview`'s
    dedup-by-key + `ALREADY_EXISTS`/`DUPLICATE_IN_FILE` machinery is
    reused verbatim, not reimplemented). No new permission key —
    gated on the existing `enrollments.manage` (ADMIN-only by default;
    DEAN doesn't hold it, matching the request's "Admin" scoping with
    zero extra work).
  - **UI**: a "Bulk import historical" button next to the existing "Add
    manually" button on Admin -> Students -> Enrollments
    (`admin/enrollments/enrollments-client.tsx`) opens the standard
    Upload -> Preview -> Confirm dialog. Placed on the Enrollments tab
    specifically (not a new standalone hub tab) since that's already this
    app's home for `StudentCourseEnrollment` management/exceptions, and
    "bulk-backfill missing history" is thematically another exception
    tool alongside the page's existing drop/restore/transfer actions.
  - **Validation** (`previewHistoricalEnrollmentImport`): every row is
    checked independently — unknown `student_no`/`course_code`/`year` are
    real ERRORs (not silently skipped), `semester_level` must be a whole
    number 1-8. Once a level and a real `AcademicYear` both resolve, the
    required real `Semester` (1 for odd levels, 2 for even — reusing the
    same parity rule as auto-timetable eligibility and Missed Exam
    Registration's Form 2 filter, not reinvented) is looked up; **no
    matching Semester record is a flagged ERROR, never guessed or
    silently created** — confirmed via a dedicated test that a real year
    with only a Semester 1 row correctly rejects an even-level row
    needing Semester 2. Soft-deleted `Course` rows are deliberately NOT
    excluded from the course lookup here (unlike every other bulk import
    in this app, which only ever creates new forward-looking rows) —
    a historical enrollment against a course that has since been
    deactivated is still legitimate record-keeping; the course genuinely
    existed and was taken back then.
  - **Duplicate/idempotency**: the dedup key is the exact `(studentId,
    courseId, semesterId)` triple (matching "this exact
    student+course+semester_level+year enrollment"), checked against
    every existing `StudentCourseEnrollment` regardless of status. A row
    already present is `ALREADY_EXISTS` at preview time and re-checked
    again immediately before the `createMany` at confirm time (never
    relying on a unique-constraint failure to abort the batch) — so
    re-uploading the identical file a second time finds zero OK rows and
    creates nothing, verified directly with a dedicated idempotency test
    that runs the same confirm call twice.
  - **No side effects, by design**: unlike every other path that creates
    a `StudentCourseEnrollment` (registration, class transfer, a new
    assignment, Open Semester, Workload Import — all funneling through
    `lib/enrollment.ts`'s `autoEnrollStudentIntoClassCourses`/
    `autoEnrollClassIntoAssignment`), this import calls NEITHER — a
    single, direct `prisma.studentCourseEnrollment.createMany` is the
    only write, so no WhatsApp/email notify hook fires and no
    `AUTO_ENROLLED` audit row is written; only the one `BULK_IMPORT`
    summary entry is logged, matching every other import in this app.
  - **`classId`**: resolved from the student's CURRENT `Student.classId`
    (the input has no class column) — `Student.classId`'s own schema
    comment already says this field is "the CURRENT class; history is
    held by enrollments," which is exactly the design this relies on: a
    batch's class row is permanent across a student's 8 semester levels
    (see the batch/class model business rule), so their current class is
    also correctly their historical one in the normal case. The one
    edge case this can't get right from the given columns alone — a
    student transferred to a different class row partway through their
    history — is documented inline and left for a manual fix via the
    Enrollments page afterward, rather than adding an unrequested class
    column to the import.
  - **Status/date**: every created row is `status: "COMPLETED"` (not the
    default `ACTIVE`) and `enrolledAt` backdated to the resolved
    semester's own `startDate` — a deliberate, disclosed decision beyond
    the literal request: leaving `enrolledAt` at its default `now()`
    would make an entire backfilled academic history look like it was
    just enrolled today in the two places that already sort/display by
    it (`admin/enrollments/panel.tsx`'s newest-first listing, Missed
    Exam Registration's oldest-first per-student history), which this
    backdating actually makes MORE correct, not less.
  - Tests: new `admin/enrollments/historical-import-actions.test.ts` (23
    cases — permission gate on both actions, odd/even level -> Semester
    1/2 resolution, unknown student/course/year each flagged with the
    exact reason, invalid `semester_level` for 0/9/non-numeric/fractional
    input, the no-matching-Semester-record ERROR, ALREADY_EXISTS and
    DUPLICATE_IN_FILE via the shared preview helper, the
    createMany/status/enrolledAt shape, the confirm-time re-check, the
    two-runs-produce-zero-the-second-time idempotency case, and the
    audit payload). Full suite: 1210 passing (one unrelated pre-existing
    ExcelJS-cold-start timeout flake in `admin/timetable/actions.test.ts`
    under full-suite parallel load, already documented earlier in this
    log — passes cleanly in isolation, confirmed again here). `tsc
    --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Business rule change — Form 2 shows ALL system courses, replacing the
  enrollment/parity-derived design entirely (branch `main`): see the
  rewritten FORM 2 bullet in the "Special Exam / Missed Exam
  Registration" business rule above for the full current-state design —
  this entry is the changelog. Simplifies the previous phase's
  enrollment-lookup + semester-parity-filtering flow down to: look up a
  student, then manually check off whichever of ALL the system's courses
  actually apply — office staff know from paperwork/context which
  courses a student took, and deriving that list from the student's own
  (sometimes incomplete or wrong) enrollment history was the wrong
  foundation for a feature that exists specifically to handle exactly
  that kind of gap.
  - **Schema**: `MissedExamRecord.enrollmentId` (FK to
    `StudentCourseEnrollment`) is GONE, replaced by `courseId` (a direct
    FK to `Course`) — migration `20260917000000_missed_exam_record_courseid`,
    a straight reversal of the prior `20260915000000_missed_exam_record_
    enrollment_ref` migration, with the same defensive backfill pattern
    (resolves each existing row's `courseId` from its enrollment's own
    `courseId` before dropping the column; deletes any row that somehow
    can't resolve rather than block the migration — expected to affect
    zero rows, since nothing has ever been `prisma migrate deploy`ed
    against a real database from this environment, same constraint noted
    throughout this log). `Course` regained its `missedExamRecords`
    back-relation (dropped when the enrollment-based design shipped);
    `StudentCourseEnrollment` lost its `missedExamRecords` relation —
    `MissedExamRecord` no longer references it in any way.
  - **`lib/dean-scope.ts`**: `missedExamRecordDeanWhere` now nests
    through `student` directly (`{ student: studentDeanWhere(ids) }`)
    instead of through `enrollment` — `MissedExamRecord` has no
    enrollment/class of its own left to nest through. This is the
    mechanism behind "a Dean can only register for students in their own
    faculty even though the course list itself isn't faculty-filtered" —
    the scope check is entirely on the STUDENT lookup
    (`findStudentByNo`)/the record's own `studentId`, never on which
    courses are offered (`getAllCourseOptions` is deliberately unscoped,
    university-wide, for every caller).
  - **`admin/missed-exams/queries.ts`** rewritten: `getStudentEnrollmentRows`/
    `resolveSpecialExamPeriodParity`/`filterRowsByParity`/
    `MissedExamGridRow` are ALL GONE (no enrollment/parity logic remains
    anywhere in this feature), replaced by ONE new `getAllCourseOptions()`
    — every active (non-deleted) `Course`, unscoped, ordered by name.
    `buildMissedExamWhere`'s course-name search and
    `missedExamRecordInclude` both go through `course` directly now
    instead of `enrollment.course`; the include's "Class" field for the
    records list moved to `student.class` (the student's CURRENT class —
    there's no per-record class anymore since the record carries no
    enrollment).
  - **`admin/missed-exams/actions.ts`**: `lookupStudentForMissedExam`
    dropped its `periodId` parameter entirely — the returned course list
    never depended on the period (no parity to resolve), so passing one
    in would have been pointless indirection; `StudentLookupData` is now
    just `{ student, courses }`. `recordMissedExamsBulk` re-verifies
    every submitted `courseId` against `prisma.course.findMany({ where:
    { id: { in: courseIds }, deletedAt: null } })` (never trusting the
    client's own picker snapshot) instead of re-deriving a parity-filtered
    enrollment set; an unresolvable courseId is silently skipped, same
    "invalid row -> skip, never force-create" convention as before.
    `findScopedRecord` (shared by update/delete) now includes `course`
    directly instead of `enrollment.course`.
  - **`missed-exams-client.tsx`** rewritten: the whole `groupByLevel`/
    `LevelGroup`/per-level `<details>` sections and every parity-related
    banner/message are GONE — the grid is now one flat, searchable table
    of all courses, `RowState` keyed by `courseId` instead of
    `enrollmentId`. Checking Midterm/Final for a row is what
    enables its Reason Type (`SearchableSelect`) and Reason Note
    (`Input`) fields (`disabled={!checked}`) — previously they were
    always interactive regardless of whether the row was checked.
    Picking a different Special Exam Period after a lookup no longer
    resets the grid (`selectPeriod`'s old reset behavior existed
    specifically because of parity-dependence, which no longer exists).
    The records list's "Class" column now reads `formatClassLabel(r.
    student.class)` instead of `formatClassLabel(r.enrollment.class)`.
  - **`exam-office/`** (queries, actions, client) updated in lockstep:
    every `enrollment.course`/`enrollment.class` reference became
    `course`/`student.class` respectively, including the `courseId`
    filter (now a direct field match, not nested) and the Faculty filter
    (now `student.class.program.departmentId`). No visible behavior
    change to the report itself — purely a data-access-path update
    following the schema change, same as the previous phase's own
    lockstep update.
  - Tests: `lib/dean-scope.test.ts`'s `missedExamRecordDeanWhere` case
    updated for the `{ student: ... }` shape. `admin/missed-exams/
    actions.test.ts` and `queries.test.ts` were substantially rewritten —
    every enrollment/parity-specific test (level resolution, repeated-
    course-as-two-rows, parity filtering, ClassCoursePlan lookups) is
    gone, replaced with coverage for the new design: `lookupStudentForMissedExam`
    returns ALL active courses regardless of the student's own enrollment
    state; `recordMissedExamsBulk` re-verifies courseIds against real
    Course rows and silently skips an invalid one; the Dean-scope check
    nests through `student` directly. `exam-office/queries.test.ts` and
    `actions.test.ts` updated their where-clause/fixture shapes for the
    `course`/`student.class` relations. Full suite: 1198 passing (12
    fewer than before this phase — a net reduction in test count that
    matches the net reduction in logic removed, not a coverage gap).
    `tsc --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; the migration also could not be applied to a
    real database from this environment (no network access) and needs
    `prisma migrate deploy` before this is considered fully rolled out.

Display change — UI polish on the Special Exam Registration Form 2 grid
  (branch `main`, `admin/missed-exams/missed-exams-client.tsx` only, no
  schema/action/logic change): a targeted readability fix, not a
  redesign. The whole registration panel (period picker, student lookup,
  and the course grid together — one bordered block) now explicitly sets
  `bg-card` on top of its pre-existing `rounded-lg border border-border`,
  matching this app's "white cards on gray-50 background" design
  language (`--card` is pure white, `--background` a light gray —
  distinct tokens, so a bordered block needs its own `bg-card` to
  actually render white rather than inherit the page's slightly-off
  background) — theme-aware by construction, so this stays correct in
  dark mode too, unlike a raw `bg-white` would. The Midterm/Final/All
  checkboxes gained a new `LARGE_CHECKBOX_CLASS` (`size-6 [&_svg]:size-4
  mx-auto`) — a per-instance className override, NOT a change to the
  shared `components/ui/checkbox.tsx` — so every other checkbox in the
  app (dozens of forms/tables) keeps its normal `size-4` default; only
  this specific grid's three checkbox columns are affected. Fixed a real,
  previously-unnoticed alignment gap in the same pass: `text-center` on
  a `TableCell` only centers INLINE content, but `Checkbox`'s root
  renders as a block-level flex box (`flex size-4 …`, not `inline-flex`)
  — so the existing `text-center` on these three columns was never
  actually centering the checkbox itself, only working by coincidence at
  the small default size. `mx-auto` (valid here specifically because the
  box has an explicit `size-*` width) is what actually centers it;
  bumping the size without also adding this would have made the
  misalignment more visible, not less. No test file — this codebase has
  no `.tsx` component/visual unit tests anywhere (consistent with every
  other display-only change in this log); `tsc --noEmit`, ESLint, and the
  full Vitest suite (1198 passing, unchanged) were all run clean.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Business rule change — Student temp passwords are derived from phone
  number, not random (branch `main`): `app/(app)/admin/student-
  accounts/actions.ts` no longer generates a random temp password for
  students — the temp password is now the last 4 digits of that
  student's `Student.phoneNumber` on file (e.g. `"+252634001234"` ->
  `"1234"`, via a new `passwordFromPhoneNumber` helper that strips
  non-digit characters before slicing). This is student-specific only —
  `Student.phoneNumber` was already optional/WhatsApp-only before this
  change (see the WhatsApp Notifications business rule); it is now also
  the required source for every student's login password, in all three
  student password-setting flows:
  - **`generateAccountsForClass`** (bulk "Generate accounts for this
    class"): now filters to students WITH a phone number before
    building the batch; a student with none is never silently skipped
    without explanation or given a fallback random password — it's
    reported in a new `skipped: {studentNo, fullName, reason}[]` return
    field (`reason: "Skipped: no phone number"`), shown as a distinct
    per-student table in the "Accounts generated" dialog alongside the
    created-accounts table, so the whole batch never fails just because
    some students have no number on file. (This return shape —
    per-student reasons, not just a count — is deliberately richer than
    the sibling `generateAccountsForDepartment`'s `skippedNoPhone: number`
    for lecturers; lecturers were left untouched, see below.)
  - **`generateAccountForStudent`** (single "Generate account"): throws
    `NO_PHONE_NUMBER` up front when the student has no phone number,
    before any hashing/transaction — mapped client-side to "This student
    has no phone number — add one before generating an account." The
    Student Accounts table also gained a THIRD status, "No phone"
    (distinct from "No account"), for a student with neither an account
    nor a phone number — same visual/UX treatment ("Set a phone number
    first" text in place of a button) as the pre-existing "No phone"
    status on Lecturer Accounts, not a new pattern.
  - **`resetStudentPassword`**: also throws `NO_PHONE_NUMBER` when the
    student currently has none — necessary since phone-derived is now
    the ONLY password source, so a reset needs a number just as much as
    first generation. Always reads whatever `Student.phoneNumber` is on
    file AT RESET TIME, never a value cached from account creation — if
    the number changed since, reset uses the NEW number's last 4 digits.
    The "Reset password" button is disabled (with the same message as a
    tooltip) for the rare edge case of an existing account whose phone
    number was later cleared.
  - **Deliberately unaffected**: lecturer accounts
    (`admin/lecturer-accounts/actions.ts`) and staff/admin/dean accounts
    (`admin/users/actions.ts`) keep their own separate
    `generateTempPassword()` (`randomBytes(9).toString("base64url")`) —
    confirmed via a full-repo grep for every `generateTempPassword`/
    `randomBytes` call site before concluding nothing else needed
    changing. The one-time-reveal UI pattern (temp-password dialog, CSV
    download, print view) is unchanged for students — only how the value
    itself is generated changed.
  - Tests: `admin/student-accounts/actions.test.ts` rewritten — every
    `generateAccountsForClass` fixture now carries a `phoneNumber`, with
    new cases for the last-4-digits derivation (including a `+`-prefixed
    number), the per-student skip-with-reason behavior, the
    all-skipped/no-transaction-opened case, and `generateAccountForStudent`
    /`resetStudentPassword` each gaining a `NO_PHONE_NUMBER` case plus an
    exact-tempPassword-value assertion (was a `toBeTruthy()` check before
    this change, no longer meaningful once the value is deterministic).
    Full suite: 1207 passing. `tsc --noEmit` clean.

Change — Password minimum length lowered from 8 to 4 characters (branch
  `main`): `app/change-password/schema.ts`'s `changePasswordSchema` is the
  ONLY place in the codebase that validates a minimum password length —
  it's the single path a user ever sets their own password through
  (forced first-login via `must_change_password`, and any later
  voluntary change), gating the same `changePassword` Server Action
  regardless of role. Admin/dean "resets" (Users page, Student Accounts,
  Lecturer Accounts) never let anyone type a password at all — they only
  ever generate a random temp password server-side and force
  `mustChangePw = true`, so there was no second validation rule to
  reconcile; confirmed via a full-repo grep for every `z.string()` near
  "password" before concluding this. `newPassword: z.string().min(8, ...)`
  -> `min(4, ...)`, with the error text updated from "Password must be at
  least 8 characters" to "...4 characters" (the message IS the
  user-facing validation text, surfaced verbatim via `FormMessage` on the
  Set-a-new-password page — no separate hint copy existed to update).
  `app/change-password/actions.test.ts`'s `min(8)`-boundary test was
  updated to its new 3-characters-still-rejected boundary, and a new test
  was added pinning a 4-character password as accepted. Full suite green;
  `tsc --noEmit` clean.

Bug fix — Reason Note not appearing in the Missed Exams records list
  (branch `main`, `admin/missed-exams/missed-exams-client.tsx` only): a
  DISPLAY bug, not a save bug — `reasonNote` was captured by the form,
  validated by the Zod schema, correctly written to the DB
  (`recordMissedExamsBulk`'s `createMany` already included it — see the
  pre-existing "stores a null reasonNote when omitted" test), and
  returned by the query (`missedExamRecordInclude` uses Prisma `include`,
  which returns every scalar column on the base model by default, so
  `reasonNote` was never actually excluded from what
  `getMissedExamRecords` returns) — but the "Recorded missed exams"
  table's Reason cell only ever rendered the reason-TYPE badge
  (Illness/Cheating/Emergency/Other); the note text itself had no JSX
  anywhere in that table. Fixed by adding the same `{r.reasonNote && (…)}`
  paragraph the Exam Office report's own table already used for this
  exact field — one line, matching an existing pattern in a sibling
  module rather than inventing a new one.
  - **Investigated before assuming**, per the explicit instruction: tried
    to query the live dev DB directly first (`prisma.missedExamRecord.
    findMany`, a temporary throwaway script, deleted after use) —
    discovered real DB connectivity actually works from this environment
    (network access exists now, contrary to what every earlier phase in
    this log recorded), but `prisma migrate status` showed all 6 Special
    Exam Registration migrations still UNAPPLIED to this database — the
    `missed_exam_records` table doesn't exist here at all yet, so there
    was no live row to inspect directly. Fell back to tracing the save
    path end-to-end in code instead (schema validation ->
    `recordMissedExamsBulk`'s `createMany` call -> `missedExamRecordInclude`'s
    use of `include` over `select`), which conclusively showed the save
    and query layers were both already correct — isolating the bug to
    the client's JSX with no ambiguity, before touching anything.
  - Tests: this codebase has no component-rendering test infrastructure
    at all (`vitest.config.ts` runs in plain Node, no jsdom/React Testing
    Library, zero `*.test.tsx` files anywhere — confirmed by search
    before deciding how to test this, not assumed) — a full rendering
    harness felt disproportionate to add for one line of JSX, so
    regression coverage instead pins each layer that was actually
    checked during the investigation: a new `getMissedExamRecords`
    describe block in `queries.test.ts` proves `reasonNote` (both a real
    value and `null`) passes through the query unchanged; a new dedicated
    test in `actions.test.ts` (alongside the pre-existing, already-passing
    persistence coverage) names this exact bug report in its title; and a
    new `reason-note-display.test.ts` is a lightweight source-presence
    guard — it reads the compiled client file's text and asserts the
    "Recorded missed exams" table body specifically references
    `r.reasonNote`, isolated from the file's other (already-working)
    `reasonNote` references via string-slicing between two exact JSX
    markers. Verified this new test is a REAL guard, not a tautology: ran
    it against the pre-fix source via a temporary `git stash` of just the
    client file — it failed exactly as expected, then passed again once
    the stash was restored. Full suite: 1202 passing (4 new). `tsc
    --noEmit` and ESLint on the touched files are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log; separately, the underlying migrations still need
    `prisma migrate deploy` before this feature (bug fix included) is
    live anywhere outside this fix's own static analysis.

New feature — Marks Entry Grid polish + late-add a result to an
  already-published assessment (branch `main`): two changes to the
  Lecturer result-entry experience — see the new "Late-add a result to an
  already-PUBLISHED assessment" business rule above for the full
  current-state design of the second one; this entry is the changelog.
  - **Marks Entry Grid UI polish**
    (`app/(app)/lecturer/assessments/[assessmentId]/result-grid.tsx`):
    the grid's outer card gained `bg-card` (white, matching every other
    "white card on gray-50 background" surface in this app — same
    `rounded-lg border border-border bg-card` pattern already used
    elsewhere, e.g. `admin/missed-exams/missed-exams-client.tsx`). A
    search bar above the table (`TableSearchInput`, the same debounced
    search-input component every server-paginated admin table already
    uses) filters the visible rows by student name OR student_no,
    case-insensitively, entirely client-side (no URL state — this grid is
    a single class roster loaded once, not a large paginated table). The
    filter narrows only what's DISPLAYED; row indices used for Tab/Enter
    keyboard navigation and the save/correct/publish handlers still refer
    to the underlying unfiltered `rows` array, so nothing about saving,
    optimistic-locking, or the existing keyboard-navigation behavior
    changed. A distinct "No students match your search." empty state sits
    alongside the pre-existing "No students are actively enrolled…" one.
  - **Late-add a result** — see the business rule above. Two new Server
    Actions in the same module's `actions.ts`: `addLateResult` (creates a
    new `DRAFT` `AssessmentResult`, `results.enter` + owner + PUBLISHED-
    only + re-verified enrollment + `ALREADY_HAS_RESULT` guard, audited
    `LATE_RESULT_ADDED`) and `publishLateResult` (publishes exactly that
    one row, `assessment.publish` + owner + PUBLISHED-only + `DRAFT`-only
    guard, audited `LATE_RESULT_PUBLISHED`). `saveResult`'s own guard was
    relaxed from a flat "only while the assessment is DRAFT" check to:
    blocked outright once `CLOSED`; while `PUBLISHED`, only an EXISTING
    result that's still `DRAFT` may still be edited (a late-added-but-not-
    -yet-published row) — no result at all, or an already-`PUBLISHED` one,
    both still rejected with `NOT_EDITABLE` exactly as before, directing
    the lecturer to `addLateResult`/`correctResult` respectively. `GridRow`
    gained `resultStatus: "DRAFT" | "PUBLISHED" | null` (from
    `page.tsx`'s existing `result?.status` lookup — `AssessmentResult`
    already had this per-row status column, distinct from the
    Assessment-level DRAFT/PUBLISHED/CLOSED status, it just wasn't
    threaded into the grid before); a new `canLateAdd` prop
    (`status === "PUBLISHED"`, computed once in
    `assessment-detail-client.tsx` and threaded through
    `GroupResultGrid` into every `ResultGrid` instance it renders — group
    cards and the ungrouped section alike, so GROUP-mode assessments get
    this for free with no separate implementation) drives per-row
    editability: a row is editable when the assessment is still `DRAFT`
    (unchanged prior behavior) OR when `canLateAdd && resultStatus ===
    "DRAFT"` (a late-added row, shown with a small amber "Draft" badge
    next to its mark). The action cell shows "Add result" only for a row
    with `resultId === null` while `canLateAdd`, "Publish" only for that
    same late-draft state, and "Correct" only for an already-`PUBLISHED`
    row — a student who already has a result can never see "Add result"
    at all, not just be blocked server-side if they tried. Both new codes
    (`ALREADY_HAS_RESULT`, `ENROLLMENT_NOT_FOUND`, `ALREADY_PUBLISHED`,
    plus the pre-existing-but-previously-unmapped `NOT_PUBLISHED`) were
    added to `lib/action-error.ts` for the new dialog's toasts.
    Deliberately does NOT fire the results-published WhatsApp/email
    hooks — see the business rule above for why (they're scoped to "every
    published result on this assessment" and would re-notify already-
    published students).
  - Tests: `actions.test.ts` gained a `saveResult — status guards` suite
    (CLOSED blocks everything, PUBLISHED blocks a no-result row and an
    already-published row, PUBLISHED still allows editing a late DRAFT
    row) plus full `addLateResult`/`publishLateResult` suites (permission
    gates, the PUBLISHED-only guard on both, mark-range validation, the
    enrollment-ownership re-check including a wrong-course and a
    no-longer-ACTIVE case, the `ALREADY_HAS_RESULT` guard, the create/
    audit payload and the null-mark-on-non-PRESENT case, and — for
    publish — the cross-assessment `NOT_FOUND` guard, the
    `ALREADY_PUBLISHED` guard, and the update/audit payload). No new
    `.tsx` test — this codebase has no client-component unit tests
    anywhere (same as every other UI-only change in this log). Full
    suite: 1224 passing (2 unrelated pre-existing ExcelJS-cold-start
    timeout flakes under full-suite parallel load, already documented
    earlier in this log — both pass cleanly in isolation, reconfirmed
    here). `tsc --noEmit` and ESLint on every touched file are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

New feature — Live result-count summary on the lecturer Results tab
  (branch `main`): see the new "Result coverage summary" business rule
  above for the full current-state design — this entry is the changelog.
  A "X of Y students have a result — N missing" line now sits between the
  page header and the Marks Entry Grid on
  `AssessmentDetailClient` (`app/(app)/lecturer/assessments/
  [assessmentId]/assessment-detail-client.tsx`), for every assessment
  status (DRAFT/PUBLISHED/CLOSED — the component is the same regardless).
  - `hasResultByEnrollment` (a `Record<enrollmentId, boolean>`) is seeded
    once from the server-fetched `gridRows` prop and updated purely via a
    new `onResultRecorded?: (enrollmentId: string) => void` prop threaded
    through both grids: `ResultGrid` calls it after a successful
    `saveResult` (every save, not just a student's first — the parent's
    update is a no-op once already true) and after a successful
    `addLateResult`; `GroupResultGrid` calls it once per member after a
    successful `applySameMarkToGroup` "same mark" save (every member gets
    a real result row from that action, including a null-mark row for
    anyone marked ABSENT/EXEMPT, so every member counts). No change to any
    Server Action, permission, or schema — this is entirely new client
    state plus two new optional component props.
  - Deliberately NOT derived by re-reading `gridRows` after the existing
    `router.refresh()` calls in `submitCorrection`/`submitAddLate`/
    `onSaveSameMark` — a client component's own `useState` initializer
    only runs once at mount, so a later prop change from a parent
    Server Component re-render does not resync it on its own (ordinary
    React behavior, unrelated to Next's Router Cache semantics). Driving
    the count through direct callbacks at the exact point a result row is
    created sidesteps that gap entirely, and is what makes the summary
    update instantly with no reload for the common case (typing a mark and
    tabbing away), not just for the flows that happen to call
    `router.refresh()` too.
  - No new tests — this is pure client-side derived state with no new
    Server Action/pure-logic module to unit test, consistent with this
    codebase's established "no `.tsx` component tests anywhere" precedent
    (see every other client-only change in this log). Full suite:
    1224 passing (unchanged — nothing server-side was touched). `tsc
    --noEmit` and ESLint on every touched file are clean.
  - Not yet visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

New feature — single-student "Transfer Student" with carry-over of prior
  marks (branch `feature/student-class-transfer`, NOT merged to main per
  the request): see the "Transfer Student (single student, mid-semester,
  with carry-over)" business rule above for the full design — this entry
  is the changelog.
  - **Existing tool checked first**: the bulk "Transfer Students" tab
    (`admin/transfer-students/`) only ever updates `Student.classId` for a
    checklist of students and deliberately creates/changes NO enrollments
    (between-semester exceptions; new-class enrollments come from Open
    Semester). The only enrollment-aware transfer that existed was the
    per-ENROLLMENT "Transfer" on Admin -> Enrollments
    (`transferEnrollment`, one course at a time). Neither could be
    extended into this without changing its documented semantics, so the
    bulk tool was kept as-is (its description now points at the new
    tool), and the single-student flow is its own page reusing the shared
    pieces (`lib/enrollment.ts`'s auto-enroll helper, the dean
    where-builders, the TRANSFERRED + `transferredToId` convention
    `transferEnrollment` already established).
  - New permission `students.transfer` (ADMIN + DEAN), migration
    `20260928000000_students_transfer_permission` (idempotent seed —
    applied to the dev DB via `prisma migrate deploy`; verified the grant
    landed on exactly ADMIN + DEAN). Admin/Dean section layouts and nav ("Transfer
    Student", `href`/`deanHref`) gained it.
  - New: `admin/student-transfer/{schema,plan,actions,panel,page,
    student-transfer-client}.ts(x)`, `dean/student-transfer/page.tsx`,
    `lib/carry-over.ts` (chain walk), `lib/carry-over-format.ts` (pure
    types/totals/formatting). Changed: lecturer assessment page + ResultGrid
    (`carriedOver` on `GridRow`), lecturer reports query/client/export,
    student `getStudentCourseDetail` (+`carriedOver`), new
    `getTransferredEnrollments`, student Results + course pages, Students
    list row action (shown only with `students.transfer`, via a new
    `canTransfer` prop).
  - Tests: `admin/student-transfer/actions.test.ts` (16 — runs against an
    in-memory TRANSACTIONAL fake so rollback is real: permission gate,
    preview shape, full happy path incl. results never moved + group ref
    kept, closed-semester data untouched, closed-active-semester =
    classId only, complete rollback on a mid-transaction failure, inactive
    blocked, same-class blocked, no-courses ack, second-transfer-same-
    course blocked, dean in-scope / target out-of-scope / student
    out-of-scope / unassigned, and carry-over visible after a real
    transfer with drafts excluded and no edit handles), `lib/carry-over-
    format.test.ts` (5), a `saveResult` case proving the new lecturer is
    rejected by `requireAssessmentOwner` on the old assessment, and two
    `getStudentCourseDetail` carry-over scoping cases. `permissions.test.ts`
    DEAN pin updated + a `students.transfer` test. Full suite 1249
    passing; `tsc --noEmit` clean; ESLint 0 errors.
  - Not visually verified end-to-end in a browser — same
    `next/navigation`-needs-a-real-authenticated-request constraint noted
    throughout this log.

Follow-up — Transfer Student decisions (branch
  `feature/student-class-transfer`, still NOT merged): (1) carried-over
  marks are ALWAYS shown separately; the conditional combined-total
  behavior (`combineCarryOverTotals`/`CarryOverTotals`) was removed
  entirely and replaced by a plain `carryOverSubtotal` — lecturer grid,
  Reports (+ Excel "Carried total" column), and the student course page
  never show a combined figure. Tests: `lib/carry-over-format.test.ts`
  rewritten for the subtotal; `lecturer/reports/queries.test.ts` gained a
  case pinning that carried marks never change the class's own
  earned/possible/percentage and no combined field exists. (2) No in-app
  bell was built; the transfer never had a notification step, so there
  was no dead code to remove — it is silent. Stale "existing in-app bell"
  wording elsewhere in this file was corrected. (3) Deploy check: the
  `students.transfer` grant ships in migration
  `20260928000000_students_transfer_permission` (applied by
  `.github/workflows/deploy.yml`'s `prisma migrate deploy` step) AND in
  `DEFAULT_ROLE_GRANTS` (used by `prisma/seed.ts` for fresh databases) —
  not only the hand-applied dev DB.

New feature — Student Results Lookup for lecturers (branch
  `feature/student-results-lookup`): see the "Student Results Lookup"
  business rule above. New `app/(app)/lecturer/student-lookup/`
  (`row-action.ts` pure routing, `queries.ts` ownership-scoped lookup,
  `actions.ts` `lookupStudentResults` gated on `results.enter`, `page.tsx`
  self-gated on the same key, `student-lookup-client.tsx`) + a nav entry.
  No schema, permission, or Server-Action change — writes reuse
  saveResult/addLateResult/publishLateResult/correctResult unchanged.
  Known pre-existing gap (NOT changed here): `saveResult` writes no audit
  row at all — there is no `MARKS_ENTERED` action anywhere in the
  codebase, despite security rule 7; late-add/publish-late/correction do
  audit (`LATE_RESULT_ADDED`/`LATE_RESULT_PUBLISHED`/`RESULT_CORRECTED`).
  Tests: `row-action.test.ts`, `queries.test.ts`, `actions.test.ts` (16).
  Full suite 1268 passing. Not visually verified in a browser.

- **In-app notification bell: NOT STARTED, deferred by decision.** Until
  it exists, students have no notification channel for published results
  or transfers except optional email.
  - Note (accuracy): publishing results ALSO queues the optional WhatsApp
    `RESULTS_PUBLISHED` message (`notifyResultsPublished`) to students
    with a phone number, when the WhatsApp feature is enabled — so
    "email only" holds for transfers, but results have that WhatsApp path
    too.

New feature — Events + Content Calendar + public landing pages (branch
  `feature/events`): a standalone, NON-academic module. Migration
  `20261206000000_events` adds `Event` (name, unique `slug`, tagline,
  description, venue, `startsAt`/`endsAt` stored UTC — the form's
  datetime-local is read as CAMPUS_TIME_ZONE wall-clock via
  `lib/events.ts`'s `zonedLocalToUtc`, `primaryColor`/`accentColor` hex,
  `logo` as an inline data: URL capped at 600KB (no file storage exists;
  `next.config.ts` raises `serverActions.bodySizeLimit` to 2mb for it),
  `isPublished`, soft delete), `EventMember` (event+user unique, `title`,
  `phoneNumber` snapshot) and `EventContentItem` (`date` @db.Date, title,
  contentType, platform, assignee -> EventMember, `EventContentStatus`
  PLANNED/AWAITING_ASSETS/AWAITING_CONFIRMATION/DONE shown as Qorshe/
  Sugaya agab/Sugaya xaqiijin/La dhammeeyay, notes, `script`,
  `posterText`, and the completion record `workType`/`workNote`/
  `completedAt`/`completedById`). Seeds a new `EVENT_MEMBER` system role
  and two keys (category "Events"): `event.manage` (ADMIN) and
  `event.content.own` (EVENT_MEMBER only — no academic access at all).
  - **Admin** (`/admin/events`, `/admin/events/[eventId]` tabs Details &
    branding | Team | Content calendar): create/edit/soft-delete events
    with color pickers + presets, logo upload and a live preview. Team:
    name + phone + title -> `addEventMember` creates a login with
    username = phone, password **"123"** (`EVENT_MEMBER_TEMP_PASSWORD`,
    hashed before the transaction), `mustChangePw: true`, EVENT_MEMBER
    role; if that phone is already a username the existing account is
    LINKED instead (password untouched). Removing the last membership
    drops the role; `resetEventMemberPassword` (back to "123") refuses any
    account holding a role other than EVENT_MEMBER (NOT_EVENT_ONLY_ACCOUNT)
    so event admins can never reset staff/lecturer/student passwords.
    Calendar: per-day CRUD (assignee must be in the same event) and an
    Excel import (`content-import-actions.ts`, shared BulkImportDialog;
    columns date/title/content_type/platform/assignee_phone/status/notes/
    script/poster_text; dates as ISO, Excel m/d/yy, or "7 Dis"; dedup on
    date+title). Audited EVENT_* actions + BULK_IMPORT.
  - **Members** (`/my-events`, `/my-events/[eventId]`, landing `/`
    redirects event-only users here): branded workspace, "Kayga/Dhammaan"
    toggle, today highlighted ("Maanta"); tick a day -> pick what was made
    (Video/Poster/Reel/…) + note; status picker; Script / Poster text
    editor. Every action's lookup requires `event.members.some({userId})`
    (non-member item = NOT_FOUND).
  - **Public landing page** `/e/[slug]` (outside the app shell; `proxy.ts`
    `isAlwaysPublic` exempts the `/e/` prefix only): hero in the event's
    colors + logo, live countdown, date/time/venue, about, team (names +
    titles only), and the content timeline ("Out now"/"Coming soon") —
    never phone numbers, scripts, poster drafts or notes. Only published,
    non-deleted events render.
  - Tests: `lib/events.test.ts`, `admin/events/actions.test.ts`,
    `my-events/actions.test.ts`, new proxy + permission pins. Full suite
    1322 passing. Verified end-to-end in a real browser (create event with
    logo, add 2 members, import a 6-row sheet, member first login + forced
    change, tick + script, landing page desktop + mobile).

Follow-up — Content calendar matches the team's real sheet (branch
  `feature/events-calendar-columns`): `EventContentItem` gains `purpose`
  (Ujeeddada post-ka), `caption`, `cta`, `hashtags`, `assetsNeeded`
  (Agabka / Xogta loo baahan yahay) — migration
  `20261206010000_event_content_columns`; `script` is labelled
  "Fikradda muuqaalka / Storyboard" and `posterText` "Qoraalka shaashadda
  / Codka". `lib/events.ts`'s `CALENDAR_SHEET_COLUMNS` is the one column
  list shared by the template, import and the new `exportContentCalendar`
  (same layout back out, "7 Dis 2026 · Isniin" dates, Somali statuses).
  The import matches headers by keyword (the sheet uploads as-is), strips
  the "· weekday" suffix from dates, derives the content-type chip from
  "Platform / Format" (`contentTypeFromFormat`), and puts a year-less
  December date before a January event into the previous year. Members
  can edit Storyboard / screen text / Caption / CTA / Hashtags; a shared
  collapsible `components/events/content-details.tsx` (with Copy on
  Caption/Hashtags) shows the long columns on admin and member cards.
  Fixed the shared `BulkImportDialog` being stuck at `sm:max-w-sm` (its
  `max-w-4xl` never applied) and growing past the viewport with long
  cells — now `sm:max-w-4xl`, a `minmax(0,1fr)` grid column, and
  vertical scroll. Note for local dev: after `prisma generate` the
  running `next dev` must be restarted or it keeps the old client.

Follow-up — Deliverables: several pieces per day, each with its own owner
  (branch `feature/event-deliverables`): a calendar day is no longer "one
  poster" — new `EventDeliverable` (item, `type` EventWorkType (+ new
  `CAROUSEL`), `quantity`, `platforms` String[] from `EVENT_PLATFORMS`,
  `assigneeId` -> EventMember, `note`, `sortOrder`, `doneAt`/`doneById`/
  `doneNote`), migration `20261206020000_event_deliverables`. Admin edits
  them in the day dialog (`components/events/deliverables.tsx`'s
  `DeliverablesEditor`: quantity + type + owner + platform chips + note);
  every owner is checked to be on the event's team in one query
  (`assertAssigneesInEvent`). `updateContentItem` replaces the list —
  rows whose id really belongs to the day are updated in place (keeping
  their tick), others are created, missing ones deleted — in one
  `$transaction([...])`. Members tick pieces individually
  (`toggleDeliverable`, membership-scoped lookup, any member may tick any
  piece, who is recorded); the day becomes DONE when the last piece is
  ticked and reopens (PLANNED) if a piece of a DONE day is un-ticked.
  "Kayga" now = day lead OR owner of any piece. Excel import creates one
  piece per day from "Platform / Format" (`workTypeFromLabel` +
  `platformsFromText`, via `createManyAndReturn`). The landing page shows
  "2× Video · 1× Poster · TikTok, Instagram". Also: base-ui `Select`
  showed raw values (member ids, "DONE") — fixed by passing `items` to
  every Events Select; event delete is now reachable from a ⋮ menu on
  each event card and the event header (it was only at the bottom of the
  Details tab).

Data migration — production seed for The FECT Commerce Expo 2027
  (`20261206030000_seed_fect_expo_2027`): inserts the event (7 Jan 2027
  09:00 EAT = 06:00Z, navy/cyan, published) plus its 19-day content
  calendar transcribed from the team's sheet and one deliverable per day
  (same derivation as the Excel import). Idempotent and guarded: the event
  only if no event with slug `the-fect-commerce-expo-2027` exists;
  days/pieces use fixed ids and only attach to this migration's own event
  id; `created_by` = earliest active ADMIN, and nothing is inserted if
  there is none. No team members are seeded. Verified on a scratch
  database (no-admin = no-op, with admin = 1/19/19, re-run = no duplicates).

Follow-up — Events: auto-assign by title + coordinator team report
  (branch `feature/event-auto-assign`): `EventMember.isCoordinator`
  (migration `20261207000000_event_member_coordinator`, backfilled from
  titles matching coordinator/cordinator; new members default from their
  title; admin toggles it from the Team tab ⋯ menu). Calendar tab
  "Auto-assign" (`previewAutoAssign`/`autoAssignEventContent`,
  `event.manage`, audited `EVENT_CONTENT_AUTO_ASSIGNED`) runs the pure
  `planAutoAssign` in `lib/events.ts`: every not-DONE day gets a Video and a
  Poster if missing (`REQUIRED_DAILY_WORK`), each open unowned piece goes
  to the least-busy member whose title fits (`skillsFromTitle`: Video →
  video editors (+TikTok creatives for TikTok videos), Poster/Carousel/
  Photo/Post → designers, Reel/Story/Live → TikTok then video), scarcest
  skill first; unled days go to the least-busy coordinator; coordinators
  never get production pieces. "Re-assign everything still open" re-plans
  open pieces; ticked pieces / DONE days are never touched. Team report
  (`buildEventReport` + `components/events/team-report.tsx`): per-member
  done/total, due today, overdue, days led; today's and late days. Shown as
  the admin "Report" tab and as the default "Warbixin" view for
  coordinators on `/my-events/[eventId]`.

UI change — one central, animated toast system (branch
  `feature/pro-toasts`): every app message now goes through
  `lib/toast.tsx` — always `import { toast } from "@/lib/toast"`, never
  from `sonner` directly (only `components/ui/sonner.tsx` and
  `lib/toast.tsx` import sonner). It wraps sonner with the same API
  (`success`/`error`/`warning`/`info`/`loading`/`promise`/`dismiss`) plus
  `deleted`, adds a bold heading (Saved / Created / Deleted / Check your
  input / Not allowed / Session expired / …) with the message as the
  description, and gives delete/remove/deactivate success messages a red
  trash-can look automatically. Per-type durations (errors stay longer).
  `components/ui/sonner.tsx` renders unstyled sonner toasts with
  `sams-toast*` classes; the styling + icon animations (pop, check-mark
  draw, error/delete shake, warning pulse, info spin, time-left bar that
  pauses on hover, dark mode, reduced-motion off-switch) live in
  `app/globals.css`. 66 client files were switched to the new import;
  `lib/toast.test.ts` covers the heading/description/deleted logic.
  Note: Turbopack's dev cache served stale CSS after editing
  `globals.css`; `rm -rf .next` and restarting fixed it.

UI change — infinite-scroll tables (20 at a time), advanced search box,
  restyled tables and form fields (branch `feature/pro-tables`):
  - **Loading**: `TablePagination` no longer pages; it shows "Showing X of
    Y" + a progress bar and loads the next `LOAD_STEP` (20) rows when its
    bottom sentinel scrolls into view (IntersectionObserver, 240px early),
    with a "Load N more" button fallback and "All N loaded" / back-to-top.
    Props are unchanged, so every caller works as before: loading more
    calls `onPageSizeChange(loaded + 20)`. For URL tables the URL's
    `pageSize` now simply means "rows loaded so far" (20, 40, 60…, any
    whole number 1..`MAX_PAGE_SIZE` = 1000, via `normalizePageSize`), and
    `useUrlTableState.setPageSize` uses `router.replace(..., {scroll:false})`
    so the page doesn't jump or pile up history entries. Default page size
    is 20 everywhere (the old 25-row defaults on Audit Logs / WhatsApp /
    Exam Office and the `pageSizeOptions` prop are gone). Client-side report
    tables (dean/lecturer Reports) start at `LOAD_STEP` the same way.
  - **Search** (`TableSearchInput`): rounded box with a primary focus glow,
    spinner while the debounce is pending, clear (X) button, Esc clears,
    Enter searches immediately, and "/" anywhere on the page focuses the
    first search box (ignored while typing elsewhere or in a dialog).
  - **Tables** (`components/ui/table.tsx` + `globals.css`): tinted header
    row with smaller semibold muted labels, roomier cells, primary-tint
    hover, zebra rows and a fade-in for newly loaded rows — the zebra/fade
    rules use `:where()` (zero specificity) so rows that set their own
    background still win.
  - **Form fields** (Input, Textarea, Select, SearchableSelect): h-9, white
    `bg-card`, subtle shadow, hover border, and a primary border + soft
    4px ring on focus (and while a select popup is open).

UI change — lecturer "My Courses" (`/lecturer`) is an icon-based card
  dashboard (branch `feature/lecturer-courses-cards`): a navy hero with a
  greeting and 5 stat tiles (courses, classes, students, sessions/week,
  drafts to publish), a toolbar (instant search over course/code/class,
  All/Fulltime/Parttime pills with counts, a semester picker when the
  lecturer has more than one semester — defaults to the active one — and a
  card/list toggle). Each card is colored by course (`assignCourseColors`),
  shows class + FT/PT badge, students / assessments / sessions-per-week,
  a results-published bar with a draft count, and Assessments / Groups /
  Reports actions; closed semesters get a "Closed" badge. Data comes from
  `lecturer/my-courses-queries.ts`'s `getMyCoursesOverview` — scoped by
  `lecturer: { userId }`, one `assessment.groupBy` for status counts and
  one `studentCourseEnrollment.groupBy` (ACTIVE, by the assignment
  course+class+semester tuples) for student counts; pure reads, no new
  permission.

New feature — public per-course results links + lecturer UI polish
  (branch `feature/course-result-links`):
  - **My Courses groups by course**: one large card per course+semester
    (`groupCourses` in `lecturer/my-courses-client.tsx`) listing every
    class that lecturer teaches it to. Cards are COMPACT (icon + name,
    stat chips, a thin results-published bar, one action row); the class
    list is a collapsible "N classes" dropdown (closed by default; a
    single-class course gets an "Open class" button instead). Grid is
    1/2/3 columns (md/2xl). The header is now a white card
    with a thin brand line instead of the full navy banner.
  - **Public results link** (`CourseResultLink`, migration
    `20261207100000_course_result_links`): ONE link per lecturer + course
    + semester, covering all that lecturer's classes for the course.
    Created on first open of the card's "Results link" dialog
    (`lecturer/result-links-actions.ts` — `getOrCreateResultLink`,
    `regenerateResultLink` (new token, old URL dies), `setResultLinkEnabled`
    (sets/clears `revokedAt`); all gated on `results.enter` AND an
    assignment lookup through `lecturer: { userId }`; audited
    `COURSE_RESULT_LINK_CREATED/_REGENERATED/_ENABLED/_DISABLED`). The
    dialog copies the URL, shares it via a phone-less `wa.me/?text=` link,
    opens it, regenerates or turns it off.
  - **Public page `/r/[token]`** (outside the app shell; `proxy.ts`
    `isAlwaysPublic` now also exempts the `/r/` prefix, noindex): mobile-
    first, app-style (navy hero, floating cards, sticky "Check another
    student" bar); the student enters their **student ID** and gets an
    encouragement banner picked from their published % (English title +
    Somali line; "marks on the way" when nothing is published yet), a
    total ring, Assessments/Published/Best-score tiles, and one card per
    assessment (max marks, their mark, colored % bar; "Pending" card for
    unpublished ones).
    **ID-only is the DEFAULT, by the app owner's explicit choice** (asked
    twice, after being told student IDs are sequential so anyone with the
    link can look up a classmate). Each link has a `requirePhone` switch
    (`CourseResultLink.requirePhone`, migration
    `20261207110000_result_link_require_phone`, `setResultLinkRequirePhone`,
    audited `COURSE_RESULT_LINK_PHONE_CHECK_CHANGED`) that additionally
    requires the last 4 digits of the phone on the Student record.
    `lib/result-links.ts`'s `lookupResultsByLink` returns one generic
    `NO_MATCH` for unknown ID / wrong digits / no phone / not enrolled,
    scopes the enrollment to this link's course+semester and the
    lecturer's classes (status ACTIVE/COMPLETED), and reads ONLY
    `status: "PUBLISHED"` results (a draft mark is never fetched; it shows
    "Not published yet"). The public Server Action
    `app/r/[token]/actions.ts` (`lookupMyResults`) is a documented
    no-session exception like login: Zod-validated and throttled with the
    in-memory `lib/attempt-limiter.ts` — 5 wrong tries per link+student,
    40 wrong tries per IP, and 60 lookups of any kind per IP, per 15 min.
  - **Link entry points**: the "Public results page" strip at the top of
    My Courses (pick a course → Generate/Open link) and a "Link" button on
    every course card; both open the same dialog (copy, WhatsApp share,
    open, new link, turn off, require-phone switch). Course cards' class
    dropdown is OPEN by default.
  - **Assessments page** (`lecturer/assignments/[assignmentId]`): header
    card with course/class/mode/semester + Students/Assessments/Published/
    Drafts tiles; assessments grouped by Midterm/Final as rows with a
    type icon, max-marks chip, "Marked x/y" progress (results count vs
    ACTIVE enrollments), status pill, and icon actions (enter marks /
    edit / delete — the last two only for DRAFT). The add/edit dialog uses
    option cards for Mode and Part.
  - **Marks grid** (`result-grid.tsx`): avatar + name + ID and a big
    mark box with "/ max" and a focus glow — the Attendance column was
    REMOVED by request (marks only; a legacy ABSENT/EXEMPT row shows a
    small badge next to the mark whose ✕ sets it back to PRESENT). **Autosave
    while typing** (900ms after a valid mark; Enter/Tab/blur still save at
    once). Every saved mark keeps a PERMANENT green ✓ next to its box (it
    pops in with `.sams-saved-tick` from `globals.css` on a fresh save);
    an unentered mark shows an empty dashed circle. Rows read the latest state through refs so timer-fired
    saves never use a stale `updatedAt`, and an unchanged row is no longer
    re-saved on blur (so tabbing past a blank row doesn't create an empty
    result). A summary strip shows marked count, average and top mark.

Business rule change — lecturers can edit/delete PUBLISHED assessments;
  score-coloured ticks in the marks grid (branch `main`):
  - **Edit/delete is no longer draft-only** (app owner's explicit
    decision): `updateAssessment`/`deleteAssessment`
    (`lecturer/assignments/[assignmentId]/actions.ts`) now allow DRAFT and
    PUBLISHED; only CLOSED (semester closed) stays immutable
    (`NOT_EDITABLE`). Guards on a PUBLISHED one: `mode` can't change
    (`MODE_LOCKED`) and `maximumMarks` can never drop below the highest
    mark already recorded on it (`MAX_BELOW_EXISTING_MARK`). Delete stays a
    SOFT delete (`deletedAt`, result rows kept) and the client warns how
    many student marks will disappear from students' results. Both are now
    audited (`ASSESSMENT_UPDATED` old->new, `ASSESSMENT_DELETED` with
    `resultCount`) — they weren't audited at all before. Individual MARKS
    on a published assessment are still only changed via the correction
    flow (security rule 5 is about marks, and is unchanged).
  - **Marks grid tick colour follows the score**: full marks = green,
    at least half = yellow, under half = red (absent/exempt = grey), and a
    matching emoji (🤩 / 😊 / 😟) floats up from the tick on each save
    (`scoreTone` in `result-grid.tsx`, `.sams-emoji-float` in
    `globals.css`).

UI change — late-add a result is typed INLINE, no popup (branch `main`):
  on a PUBLISHED assessment, a student with no result row now has a normal,
  editable mark box (same as every other row) instead of an "Add result"
  button + dialog. `result-grid.tsx`'s save path calls `addLateResult` for
  that row's FIRST save (creates the late DRAFT result, row flips to
  `resultStatus: "DRAFT"` with the Draft badge), then `saveResult` for later
  edits, and the row's own "Publish" button still calls `publishLateResult`.
  The server actions, permissions, audit actions (`LATE_RESULT_ADDED`/
  `LATE_RESULT_PUBLISHED`) and the "no notification re-send" rule in the
  "Late-add a result" business rule above are unchanged — only the entry
  UI moved from a dialog to the grid. The dialog and its state were
  removed.

New feature — CODING assessments with an in-browser VS Code-style editor
  (branch `feature/coding-assessments`): the Add-assessment dialog first
  asks the **kind** — Normal (unchanged) or Coding. A Coding one also takes
  an instruction title, what to build, an optional picture (inline data:
  URL, same 600KB cap/validator as event logos), a language
  (`CodingLanguage`: HTML_CSS_JS / JAVASCRIPT / PYTHON / CPP / C / JAVA), a
  deadline (datetime-local read as campus time) and an optional
  "also ask last 4 phone digits" switch. Coding is always INDIVIDUAL; kind
  can't change after creation (`KIND_LOCKED`), language can't change once a
  student has a workspace (`LANGUAGE_LOCKED`), a new deadline must be in the
  future (`DEADLINE_IN_PAST`). Audited `CODING_ASSESSMENT_CREATED` (and the
  existing `ASSESSMENT_UPDATED`, both without the image bytes).
  - **Schema** (migration `20261210000000_coding_assessments`, additive):
    `Assessment.kind` (`AssessmentKind`, default NORMAL), `CodingTask`
    (1:1 with Assessment — instructions, image, language, deadline, unique
    public `token`, `requirePhone`), `CodingSubmission` (task+enrollment
    unique; `files` JSON `[{name, content}]`, `status` IN_PROGRESS/SUBMITTED,
    `pasteAttempts`, started/lastSaved/submitted times).
  - **Student page `/code/[token]`** (public, `proxy.ts` exempts `/code/`):
    the student enters their ID (+ last 4 phone digits when required) and
    gets a full-screen VS Code-like workspace — activity bar, Task panel
    (instructions + picture), Explorer (create/delete files, extensions
    limited per language, max 20 files / 100k chars each), tabs, **Monaco**
    (`@monaco-editor/react`, loaded from its CDN), status bar, deadline
    countdown, and for web languages a **live browser** (sandboxed iframe,
    no same-origin; local CSS/JS inlined; reloads 600ms after typing; page
    picker + links between pages) with a console panel; JAVASCRIPT runs
    with console output; PYTHON/C/C++/Java are editor-only (no in-browser
    compiler — stated on screen). **Copy, cut, paste, right-click and
    drag-drop are blocked** (Monaco keybindings + capture-phase DOM
    listeners, `components/coding/code-editor.tsx`); every blocked try is
    counted into `pasteAttempts` (never decreases) and shown to the lecturer.
    **Autosave** 1.5s after typing (+ Ctrl+S, + just before the deadline),
    Submit locks the work.
  - **Public actions** (`app/code/[token]/actions.ts`, documented no-session
    exception like `/r/[token]`): every open/save/submit re-resolves the
    student (`lib/coding-server.ts`'s `resolveCodingStudent` — ACTIVE
    enrollment in this assessment's course+class+semester, one generic
    NO_MATCH) and re-checks the deadline and SUBMITTED lock SERVER-side;
    files re-validated by `lib/coding.ts`'s `sanitizeFiles`. Throttled with
    `lib/attempt-limiter.ts` (same limits as results lookup for opens; a
    large per-IP budget for saves). ID-only is the default — student IDs are
    guessable, so with the phone switch off a classmate who knows an ID can
    open (and edit) that student's work; the switch is the mitigation.
  - **Lecturer**: the assessments list shows a Coding badge + due date; the
    marks page shows a card with the student link (Copy / WhatsApp share /
    Open), language, deadline and Submitted / Working / Not started counts;
    each row gets a status pill and a **Review** button next to the mark box
    → full-screen read-only review (files in Monaco + live preview, times,
    paste attempts) with "Allow changes" to reopen a submitted work
    (`reopenCodingSubmission`, audited `CODING_SUBMISSION_REOPENED`). Review
    is gated like mark entry: `results.enter` + `requireAssessmentOwner` +
    the enrollment must be in the assessment's course/class/semester. Marks
    are still entered in the normal grid.
  - Tests: `lib/coding.test.ts`, `app/code/[token]/actions.test.ts`,
    `coding-review-actions.test.ts`, coding cases in the assignment
    actions test, proxy pin. Not verified in a browser (local DB was down).
  - Follow-up: entry page redesigned (white, SIU wordmark + FECT logo in
    the header and both logos on the sign-in card, brand navy/green,
    countdown tiles, laptop layout). Monaco is now SELF-HOSTED:
    `scripts/copy-monaco.mjs` copies `node_modules/monaco-editor/min/vs`
    (pinned 0.55.1, the version `@monaco-editor/react` targets) to
    `public/monaco/vs` before `next dev`/`next build` (git-ignored; the
    proxy matcher skips `/monaco/` so it loads without login), and it's
    preloaded while the student types their ID. The editor is UNCONTROLLED
    (Monaco models keyed by path; the workspace keeps files in a ref and
    snapshots them 250ms after typing pauses for the explorer/preview), the
    countdown and Ln/Col are their own tiny components, so typing never
    re-renders the workspace. Divider fix: a full-screen overlay covers the
    preview iframe while dragging (the iframe used to swallow the pointer,
    so the browser could grow but not shrink); range 15–80%.
    Verified in a real browser (temporary preview route, sample files).
  - Follow-up 2: HTML tags auto-close as you type (`lib/coding.ts`'s
    `closingTagFor`, wired in `code-editor.tsx` — skips void/self-closing
    tags, open quotes, and an already-present closing tag); a **Save**
    button next to Submit (saves now, never submits; autosave still runs);
    the live preview acts like a browser for links (`resolvePreviewLink`:
    a project page opens in the preview, an outside site like `google.com`
    opens in a new tab with https:// added); new language **HTML_CSS**
    ("HTML & CSS", only .html/.css files) — migration
    `20261210010000_coding_language_html_css` (enum ADD VALUE).
  - Follow-up 3 — **device lock** (migration
    `20261210020000_coding_device_lock`): per coding task, ONE student ID
    works on ONE computer and ONE computer opens ONE student ID.
    Each computer gets a random device key kept in an httpOnly cookie
    (`sams_code_device`, path `/code`) AND localStorage (either one restores
    the other); only its sha256 is stored as `CodingSubmission.deviceHash`,
    with `@@unique([codingTaskId, deviceHash])` as the hard guarantee.
    `bindCodingDevice` (`lib/coding-server.ts`) on open: another student's
    workspace already on this key -> `DEVICE_IN_USE`; this student's
    workspace on a different key -> `OPEN_ELSEWHERE` (counted in
    `otherDeviceAttempts`); unbound -> claimed. Saves/submit re-check the key
    (`OTHER_DEVICE`, nothing written). Lecturer: Review shows the try count
    and an **Unlock computer** button (`resetCodingDevice`,
    `results.enter` + owner, audited `CODING_DEVICE_UNLOCKED`) — the next
    computer to open/save claims it. Limits (stated, not hidden): a
    private/incognito window or clearing BOTH cookie and storage looks like a
    new computer — the student's own ID then shows OPEN_ELSEWHERE, so they
    can't silently switch, but a fresh browser could still open a student ID
    that hasn't been opened anywhere yet.
  - Follow-up 4 — **student monitor + several computers per student**
    (migration `20261210030000_coding_multi_device`, which moves existing
    locks into the new table and drops `coding_submissions.device_hash`):
    computers are now rows in `CodingSubmissionDevice` (deviceHash,
    userAgent, first/last seen; `@@unique([codingTaskId, deviceHash])` keeps
    "one computer -> one student") and `CodingSubmission.maxDevices`
    (default 1, `MAX_DEVICES_LIMIT` 5) says how many a student may use.
    `bindCodingDevice` lets a new computer in while under the limit, else
    OPEN_ELSEWHERE (counted); saves go through it too and bump last-seen,
    and the open editor pings once a minute (`pingMyWorkspace`, visible tab
    only). **Monitor page** `/lecturer/assessments/[id]/students` ("Students
    in editor" on the coding card; same owner gate as the marks page,
    CODING only; refreshes every 30s): All / In editor now (seen < 2.5 min) /
    Working / Submitted / Not started / Warnings, search, and per student:
    status, files, paste + other-computer tries, computers (browser label,
    last seen) with remove-one, a −/+ "allowed computers" stepper and
    **Reset** (all computers), mark, Review. Actions in
    `coding-review-actions.ts` (`resetCodingDevice`, `removeCodingDevice`,
    `setCodingMaxDevices`), all `results.enter` + owner, audited
    `CODING_DEVICE_UNLOCKED` / `CODING_DEVICE_REMOVED` /
    `CODING_MAX_DEVICES_CHANGED`.
  - Follow-up 5 — **live Review** (migration
    `20261210040000_coding_live_presence`: `active_file`, `cursor_line` on
    `coding_submissions`): the student's editor sends its open file + cursor
    line with every autosave, and as a debounced ping (~1.2s) after
    switching files or moving the cursor (skipped while an autosave is
    pending). The Review dialog polls `getCodingReview` every 2s while the
    work is IN_PROGRESS (visible tab only), shows LIVE when a computer was
    seen < 2.5 min ago, flags files that just changed, and — "Follow
    student" on by default — jumps to the student's file and highlights
    their line. `CodeEditor` gained `live` (syncs `value` into the model,
    keeping the scroll position) and `highlightLine`.
  - Follow-up 6 — **paste lock** (migration
    `20261210050000_coding_paste_lock`: `locked_at` on
    `coding_submissions`): pasting is blocked in every file type
    (`beforeinput` insertFromPaste/Drop, Monaco `onDidPaste` undo, F1
    palette off, on top of the earlier key/DOM blocks). The paste count is
    now SERVER-authoritative — `reportPasteAttempt` increments it (saves no
    longer write it), and the `PASTE_LOCK_LIMIT`-th (4) try sets `lockedAt`;
    nothing counts after submit or the deadline. Each try shows a popup
    ("try X of 4"), the 4th replaces the editor with a "Your editor is
    locked" screen; a locked student's save/submit/ping returns
    `LOCKED_OUT`. Lecturer: "Locked (paste) · Unlock" in the monitor and
    "Locked — unlock editor" in Review → `unlockPasteLock` (`results.enter`
    + owner; clears the lock and resets the count to 0; audited
    `CODING_PASTE_LOCK_CLEARED`). Work is never touched.
  - Follow-up 7 — **open submitted work again**: the monitor page gets an
    "Open again" button on every SUBMITTED row (Review's "Allow changes" is
    renamed the same), both → the existing `reopenCodingSubmission`. Refused
    after the deadline (`REOPEN_DEADLINE_PASSED`, also checked client-side):
    the student couldn't edit anyway and the work would lose its submitted
    state — the lecturer extends the deadline first. Code is never touched.
  - Follow-up 8 — **"Student can't get in?"** card on the monitor page
    (`coding-access-actions.ts`, `students/student-access-card.tsx`): the
    lecturer types the ID a student used and sees why it fails (typo with
    similar IDs from the class, not enrolled, dropped, other class, inactive,
    no phone on file). `checkStudentAccess` = `results.enter` + owner; a
    student with no tie to this class reads as "not found" unless the user
    holds `enrollments.manage`. "Add to this class"
    (`addStudentToCodingClass`) creates/restores the enrollment and needs
    `enrollments.manage` + owner — NOT granted to LECTURER by default; an
    admin can grant it per user. Audited ENROLLMENT_CREATED/_RESTORED.
  - Follow-up 9 — **Emmet + example output**: the student editor gets
    Emmet like VS Code (`emmet-monaco-es`, registered once per page in
    `components/coding/code-editor.tsx` for html + css): `div*3.box`,
    `ul>li*5`, `lorem`, `lorem12` + Tab/Enter. Lecturers can add **example
    code** under the picture ("Open code editor" →
    `components/coding/sample-output-editor.tsx`, paste allowed, live
    preview) — stored as `CodingTask.sampleFiles` (migration
    `20261212000000_coding_sample_output`; only for languages that run in
    the browser, re-validated with `sanitizeFiles`, `INVALID_SAMPLE`
    otherwise; blank files dropped; audit records `hasSample` only).
    Students see an "Expected output" box above the picture in the Task
    panel and can open it in its own tab at `/code/[token]/output` (public
    route handler, 404 when there's no example / the task is unavailable;
    served with `Content-Security-Policy: sandbox allow-scripts` so the
    example runs in an opaque origin; `buildStandaloneOutput` in
    `lib/coding.ts` inlines CSS/JS and prints console output on the page
    for JavaScript tasks). Students can view the example's source in that
    tab — it's a reference output, not hidden.
  - Follow-up 10 — **folders + images (VS Code-like Explorer)**: files are
    now PATHS (`css/main.css`, up to `MAX_FOLDER_DEPTH` 3 folders; an empty
    folder is stored as its own `"name/"` entry with "" content) and web
    languages also accept images (png/jpg/gif/webp/svg as data: URLs,
    ≤ 500KB each, ≤ 2.5MB per workspace; `MAX_FILES` is now 40). New
    `components/coding/file-explorer.tsx` (tree, collapse, new file / new
    folder / upload image per folder, delete folder) and
    `components/coding/image-viewer.tsx` (opened image in the editor area,
    also in the lecturer Review). Previews inline image references
    (`src="assets/x.png"`, `url(../assets/x.png)`) via `inlineImageRefs`.
    **Lecturer images**: "Images for students" in the coding form →
    `CodingTask.assetFiles` (migration `20261212010000_coding_task_assets`,
    `sanitizeAssets`: images under `assets/` only, ≤ 15, `INVALID_ASSETS`)
    — every student gets them read-only (lock icon, undeletable) in an
    `assets/` folder; they're merged in on open/review (`withAssets` +
    `taskAssetsFor`) and NEVER stored in the student's submission.
    **Autosave stays small**: the browser sends an image's data only on the
    save right after upload, then `""`; the server re-fills it from the
    stored submission (`mergeSavedFiles`), dropping unknown empty images
    and lecturer assets. `serverActions.bodySizeLimit` raised to 5mb.
  - Follow-up 11 — **welcome celebration**: entering the editor shows a
    CENTRE-SCREEN "Congratulations! {first name} 🎉" card
    (`components/coding/welcome-toast.tsx` — confetti + emoji bursting out
    of the centre across the screen, rotating light rays, shockwave rings,
    bouncing trophy; closes itself after 5.5s, or on click / "Let's code";
    `sams-celebrate*` / `sams-burst` CSS in `globals.css`, reduced-motion
    safe; confetti positions are deterministic, not random, so SSR and the
    browser agree) with how many OTHER coding assignments the student has already
    submitted (`CodingWorkspace.submittedBefore` — a count of SUBMITTED
    `CodingSubmission`s through `enrollment.studentId`, any course) and a
    "keep going" line; first-timers get a "your first coding assignment"
    message. `ResolveOutcome` gained `studentId`.
  - Follow-up 12 — **images inside the example-code editor**: the
    lecturer's example editor (`sample-output-editor.tsx`) has an Explorer
    sidebar (lg+) with the code files and an `assets/` folder: upload images
    there (they're the SAME `assetFiles` as "Images for students", via
    `onAssetsChange` → form `setValue`, so students get them too), open one
    in the image viewer, copy its path / an `<img>` tag / a CSS `url()`,
    remove it. Shared browser helpers in `lib/read-images.ts`
    (`readImageFiles`, `addToAssets` — renames duplicates, caps at
    `MAX_TASK_ASSETS`).
  - Follow-up 13 — **same computer across assignments + no phones**:
    a student's FIRST open of a new coding assignment must come from a
    computer they used on their most recent other coding assignment
    (`lastAssignmentDevices` in `lib/coding-server.ts` — the last-saved
    other `CodingSubmission` with devices, via `enrollment.studentId`);
    otherwise `bindCodingDevice` returns `NOT_USUAL_DEVICE` (nothing is
    created) and the student is told which computer ("Chrome · Windows").
    Students with no earlier coding assignment can start anywhere; once a
    workspace exists the per-task rules apply as before. Lecturer override:
    the "Student can't get in?" card shows the required computer for a
    not-started student and an **Allow a new computer** button
    (`allowNewComputer`, `results.enter` + owner, CAN_OPEN only, before the
    deadline — creates the empty workspace with NO computer so the next one
    claims it; audited `CODING_NEW_COMPUTER_ALLOWED`; after a student has
    started, Reset on the monitor is the tool). (Phones/tablets were
    refused here at first — removed in Follow-up 15; this whole device rule
    was removed in Follow-up 16.)

  - Follow-up 14 — **grade inside Review**: the lecturer's full-screen
    Review (`coding-review-dialog.tsx`) gets a **Full browser** toggle
    (hides files + editor so the live preview fills the screen; Esc leaves
    it first, then closes) and, when opened from the marks grid, a bottom
    bar with the student's **mark box** (same state, autosave and
    save path as the grid row — `saveResult` / late-add, published rows
    read-only "use Correct") plus **Prev / Next** through the coding
    students ("3 of 25"; Enter = save & next; leaving a student saves their
    box). The full-browser choice stays on while moving between students.
    The bar is now ALWAYS there, also from the "Students in editor"
    monitor: without a grid, Review uses its own `review-mark-box.tsx`
    (same `saveResult` / `addLateResult` rules, autosave, Enter = save &
    next; `getCodingReview` now returns `assessmentStatus`, `maximumMarks`
    and the student's `result`), and the monitor's Prev/Next walks the
    students currently shown. "Full browser" is a blue button in the
    Review header on both pages.

  - Follow-up 15 — **phones allowed, code on top / output below**: the
    "Laptop required" block is gone (server `PHONE` reason in
    `openMyWorkspace`, `isPhoneUserAgent`, and the browser
    `useIsPhone`/`PhoneBlocked` check all removed), so a student can open,
    save and submit from a phone. Below `md` the workspace has two tabs —
    "Task & files" and "Code & output" — and the second STACKS the editor
    on top with the live output (42% height, "Output" label) underneath,
    instead of switching between separate Code / Browser tabs; laptops keep
    the side-by-side layout.

  - Follow-up 16 — **device lock REMOVED (any device, any student)**:
    by the app owner's decision, a student ID opens on ANY device, any
    number of devices, and one device may open several students' IDs.
    `bindCodingDevice` (`lib/coding-server.ts`) never refuses anymore — it
    only creates the workspace on first open and RECORDS the device
    (shown as "N devices" on the monitor; its last-seen time still drives
    the LIVE badge). A device already recorded for another student is not
    re-recorded (the `(codingTaskId, deviceHash)` unique stays). Gone:
    `OPEN_ELSEWHERE` / `DEVICE_IN_USE` / `NOT_USUAL_DEVICE`, the "same
    computer as your last assignment" rule (`lastAssignmentDevices`),
    `allowNewComputer`, `resetCodingDevice`, `removeCodingDevice`,
    `setCodingMaxDevices`, `MAX_DEVICES_LIMIT`, the monitor's allowed-
    computers stepper / Reset / remove buttons, Review's "Reset computers"
    and "tries from another computer". `OTHER_DEVICE` now only means the
    browser sent no device key at all ("please reload"). The
    `maxDevices` / `otherDeviceAttempts` columns and old
    `CODING_DEVICE_*` audit rows stay in the DB, unused (no migration).
    Limit (stated, not hidden): with ID-only entry anyone with the link
    who knows a classmate's ID can open and edit that classmate's work —
    the per-task "also ask last 4 phone digits" switch is the only guard
    left. Paste blocking / paste lock are unchanged.

  - Follow-up 17 — **Open live server + shared computers**: header button
    "Open live server" opens the student's output in its own tab,
    `/code/[token]/live` (static page, no data). It reads the files from
    the editor tab via `window.opener.__samsLiveServer`
    (`components/coding/live-server.ts`, polled every 400ms), so it updates
    while typing with no server round trip; project links use the URL hash
    (Back works); same sandboxed iframe as the in-editor preview. Needs the
    opener, so never add `noopener` to that `window.open`.
    **Switch student / Next student** button: saves, then a FULL reload
    back to the ID screen (Monaco models are keyed by file path, so an
    in-page switch would show the previous student's code).
    `CodingSubmissionDevice` is now unique per (submission, device) instead
    of (task, device) — migration `20261217000000_coding_shared_devices` —
    so the 2nd student on a computer is recorded and shows LIVE too.
    Per-IP budgets raised for labs sharing one IP: opens 60 → 400, saves
    2000 → 10000 per 15 min (wrong-ID limits unchanged).

  - Follow-up 18 — **small welcome card** replaces the full-screen
    celebration of Follow-up 11 (`welcome-toast.tsx`; its confetti CSS is
    gone): bottom corner, non-blocking, 9s (pauses on hover), lists the
    student's earlier coding assignments in THIS course (same enrollment)
    with the mark each got — PUBLISHED marks only, else "No mark yet"
    (`CodingWorkspace.previousWork`, replaces `submittedBefore`). Marks are
    hidden (`marksHidden`) when the course's public results link requires
    phone digits but this task opens with the ID alone. "Live server" is
    now a small button on the output's own browser bar (the header one
    shows only while the output is hidden).

  - Follow-up 19 — **refresh keeps the student in the editor**: the
    student's ID (+ phone digits, device key) is kept in `sessionStorage`
    per tab and task (`sams_code_student:<token>`); on load the page calls
    `openMyWorkspace` again (all server checks re-run) and skips the welcome
    card. Closing the tab, "Switch/Next student" and "Another student" on
    the paste-lock screen clear it, so a shared computer stays safe.

  - Follow-up 20 — **copy/paste inside the student's own editor** (replaces
    the "copy, cut, paste all blocked" rule above): copy, cut and paste work
    between the student's own files; code from anywhere else (website, other
    tab, other program, drag-drop) is still blocked and still counts toward
    the 4-try paste lock. `lib/coding-clipboard.ts` keeps the copied code in
    page memory only and writes a MARKER sentence to the computer's
    clipboard, so (a) outside text is told apart even when it was copied
    after something inside, (b) the code never leaves the editor. A marker
    from another tab or from before a refresh is "stale": nothing is pasted,
    a hint is shown, no try is counted. `CodeEditor`'s prop is now
    `ownClipboardOnly`. Right-click menu and middle-click paste stay off.

Redesign — lecturer "My Reports" (`/lecturer/reports`, branch
  `feature/lecturer-reports-pro`): one report per COURSE + semester
  (`?course=<courseId>|<semesterId>`, default = first active-semester
  course) covering all that lecturer's classes for it, instead of one
  class at a time. `page.tsx` self-gates on `reports.view.own` and loads
  every class through the unchanged-in-scope `getClassResultReport`; all
  filtering is client-side in the pure, tested `report-logic.ts`
  (`actions.ts` is gone).
  - **Who submitted**: `StudentResultRow.work` says whether a result row /
    coding submission exists. An unpublished mark is shown only as "Draft"
    — its VALUE is never sent, so "published marks only" still holds.
    Submitted = coding work SUBMITTED, or any mark entered. Not submitted =
    no mark, coding only started, or ABSENT. EXEMPT counts in neither. A
    normal assessment nobody in the class has been marked on is "Not
    marked yet", never "missing". "Count a 0 as not submitted" is an
    opt-in filter. NORMAL assessments have no real hand-in record, so for
    them "submitted" means "has a mark".
  - The same assignment in several classes is one column (same part, title,
    maximum and kind). Assignment cards show submitted / not; clicking one
    opens the "Who submitted" view (two lists, Copy list). Filters: class,
    assignment, submission, part, score, group, search; sortable headers.
  - Export (`report-export.ts`, browser-side exceljs / jsPDF): branded
    with the SIU logo, always exactly what the filters show. Excel =
    Results + Not submitted + Submitted sheets; PDF follows the open view.

Follow-up — lecturer reports simplified (branch
  `feature/reports-simple`, by request: "too complex"): the blue header,
  the totals and assignment cards, the separate "Who submitted" view, and
  the Part / Score / "count a 0 as not submitted" filters of the redesign
  above are GONE. The page is now: title + course picker + Copy names /
  Excel / PDF; one filter row (search, class, assignment, group if any,
  All / Submitted / Not submitted with live counts, reset); and one table
  that fills the rest of the screen (sticky header and names). Who
  submitted = pick the assignment + Submitted / Not submitted. Picking an
  assignment leaves out classes that were never given it. A typed 0 always
  counts as submitted. PDF is always the table; Excel keeps its Results /
  Not submitted / Submitted sheets.

Coding follow-up 21 — **code that wasn't typed: blocked + warnings**
  (branch `feature/coding-integrity`, migration
  `20261218000000_coding_integrity`: `fast_chars`, `away_count`,
  `away_seconds` on `coding_submissions`). Found in production: code from a
  phone keyboard's clipboard (or an auto-typing tool) reaches Monaco as
  plain "typing", so no paste event fired and nothing was blocked; Monaco
  re-indents every line of it, which leaves a tell-tale staircase.
  - `lib/coding-integrity.ts` (pure, tested) holds every rule and threshold.
    `code-editor.tsx` (student mode) now judges inserted text by pace: more
    than `BURST_LIMIT` characters at once, or an 80-key run faster than any
    human, is taken out again with `setValue` (clears undo, so Ctrl+Z can't
    restore it) and counts as a paste try (same 4-try lock). Allowed:
    suggestions, Emmet, undo, own copied code, formatting, repeating
    existing lines, single suggested words.
  - Server: `saveMyWork`/`submitMyWork` compare the two versions and the
    time between them (`tooFastCode` -> `fastChars`); `assisted` characters
    reported by the editor are subtracted. Time in another tab/window/app
    (>= 3 sec) is added up; the student's own live-server tab and the image
    picker don't count, and the student is told the lecturer sees it.
  - Lecturer: `workWarnings` is computed on read (so it also covers OLD
    work: staircase, finishing speed, paste tries) and shown as chips in the
    monitor and a list in Review; the "Warnings" filter = any high/medium
    one. Shared device is information only. Keep the wording "signs, not
    proof". What a student opened elsewhere can't be seen, and slow
    auto-typers or retyping from a second screen only show up as signs.
  - "0 devices" = work done before 18 Dec 2026 on a device already recorded
    for another student (the old per-task unique index).

Follow-up — lecturer reports: "Missing at least N" + by-class missing list
  (branch `feature/reports-missing-list`): `ReportFilters.minMissing`
  (default 1) — "Missing at least 1+/2+/3+…" buttons (up to the number of
  assignments in view, max 10) pick "Not submitted" and keep only students
  missing that many (`matchesStatus(row, "missing", n)`); All/Submitted reset
  it. The table gains a sortable "Missing" count column (solid red at 3+);
  Excel's Results sheet gains a "Not submitted" count. New "Missing list"
  button -> `buildMissingPdf` (portrait, one page per class, branded): #, ID,
  name, "N of M" and the titles of the assignments not handed in
  (`missingTitles`), most missing first; respects class/assignment/group/
  search and the picked N (1 when not on "Not submitted").

Change — late marks on a PUBLISHED assessment publish immediately (branch
  `feature/late-marks-auto-publish`, app owner chose it over a "publish all
  new marks" button): see the updated "Late-add" business rule. Rule 4
  (students see only PUBLISHED) and rule 5 (published marks change only via
  correction) are unchanged — the mark simply goes straight to PUBLISHED.
  No WhatsApp/email is sent for these, same as before.

Follow-up — clear old "Pending" marks in one click (branch
  `feature/publish-draft-marks`): marks entered as late DRAFT rows before the
  change above still showed students "Pending". New `publishDraftResults`
  (`assessment.publish` + owner + PUBLISHED assessment) publishes every DRAFT
  result of that assessment in one `updateMany`, audited once as
  `LATE_RESULTS_PUBLISHED` (count + ids). The assessment page shows an amber
  "N marks are still Draft — Publish all N" bar; the assessments list shows
  an "N not published" chip so they're easy to find. A still-DRAFT
  ASSESSMENT is unchanged (its own Publish button).

Ops — second domain fect.siu.edu.so (branch `feature/fect-domain`): DNS
  (HostGator) already points it at the VPS. `deploy/nginx/fect.siu.edu.so.conf`
  (host nginx -> 127.0.0.1:3010) + `deploy/setup-domains.sh`, run at the end
  of every deploy: installs the site only if missing, then `certbot --nginx
  --redirect` only if there's no certificate yet; never fails the deploy.
  Add a domain = add a conf file + its name in DOMAINS. Nothing in the app is
  tied to a domain (cookies are host-only, so each domain has its own login);
  the WhatsApp "login domain" setting is separate (Admin -> WhatsApp).

New feature — public FECT website (branch `feature/fect-landing`):
  `app/(site)/` — Home (`/home`), Virtual Labs (`/labs`), Events (`/events`,
  sections #sports / #expo / #culture), Research Repositories (`/research`)
  and Tools (`/tools`, #apps / #ai). Light, brand navy/green, lucide icons,
  sticky nav with Events/Tools dropdowns + mobile menu, scroll-reveal
  (`reveal.tsx`, CSS `site-*` classes in globals.css, reduced-motion safe).
  Menu data lives in `site-nav.ts` (a plain module — the server footer can't
  import it from the "use client" header). STATIC SAMPLE CONTENT: lab list,
  events, research entries, stats and AI tools are placeholders until the
  faculty sends real ones; Labs/Research filters are client-side over those
  arrays. Links into the real system: Sign in -> `/login`, Expo -> `/e/the-
  fect-commerce-expo-2027` and `/flashback-2026`.
  - `proxy.ts`: the five paths are public (`SITE_PATHS`, no DB lookup). On a
    landing host (`isLandingHost`, env `LANDING_HOSTS`, default
    `fect.siu.edu.so`; reads x-forwarded-host/host) a visitor WITHOUT a valid
    session gets "/" rewritten to `/home` (stale cookie cleared); a signed-in
    user still gets their dashboard; every other host still sends "/" to
    /login. Private pages stay private on every host. `/events` is now a
    public page (the old look-alike test uses `/event`, `/events/x`).
  - Tests: proxy.test.ts "public FECT website" block.
  - Follow-up: navy top bar (faculty name, "New: Commerce Expo" link, quick
    links; collapses on scroll), full-width MEGA MENU on desktop (each section
    = title/blurb + item grid + navy feature card, data in `site-nav.ts`'s
    `blurb`/`children`/`feature`), Virtual Labs submenu: Networking /
    Programming / Cybersecurity / AI Lab (`/labs#networking` etc. — the grid
    reads the hash and opens that area). Home hero is centered text, no photo:
    animated canvas network (`tech-background.tsx`: drifting nodes, links,
    data pulses, pulls toward the mouse, pauses when hidden, still frame with
    reduced motion), moving grid, light beams, orbit rings, rotating headline
    word (`rotating-word.tsx`), floating chips (xl only).
  - Follow-up 2 (owner: "looks AI-made"): header shows ONLY the FECT logo
    (no SIU mark) with "FECT / Faculty of Engineering & Computer
    Technology" aligned beside it; display font Bricolage Grotesque
    (`--font-display`, set in `(site)/layout.tsx`). Hero redone as a
    printed circuit board (`circuit-hero.tsx`): FECT chip in the middle,
    copper traces to four module links (Labs/Events/Research/Tools), traces
    draw in once, then green signals travel along them (SVG animateMotion,
    off with reduced motion); left-aligned headline on graph paper
    (`.site-paper`). Removed: canvas network, rotating word, gradient text,
    floating chips, glass stat cards (rotating-word.tsx / tech-background.tsx
    deleted).
  - Follow-up 3: brand blue is the SIU wordmark's blue `#294898` (sampled
    from `public/siu_wordmark.png`, the logo on the login page); deep
    `#1d3578`, footer `#1a2f6b`, tint `#e9eef9`, green accents unchanged.
    Top bar is `#294898`. Hero is ONE centered column: headline, copy,
    buttons, then a wide circuit board (viewBox 1000x400, modules left and
    right of the chip; phones get a 2x2 list of the same links instead).
  - Follow-up 4: home now has, right after the hero, the Dean's message
    (`home/dean-message.tsx`, photo `public/images/dean-fect-portrait.jpg` supplied by
    the owner, "Read the full message" expander) and "About the faculty"
    (`home/about-faculty.tsx`: mission, vision, 7 core values, 7 goals,
    Bachelor of Civil Engineering facts, how to apply). ALL of that text, the
    dean's name (Eng. Abdullahi Mohamud Amir) and the contact
    (fect@siu.edu.so, +252 61 3999945 — also in the footer now) are copied
    from siu.edu.so/faculty/FACULTY-OF-ENGINEERING; update both together.
  - Follow-up 5: the Dean (Eng. Abdullahi Mohamud Amir) is the dean of the
    WHOLE Faculty of Engineering & Computer Technology (titles say so). The
    Head of Department, Civil Engineering (Osman Abdi Kulane, photo
    `public/images/hod-civil.jpg`) sits UNDER the dean in the same section
    (`home/dean-message.tsx`) as one simple strip: photo, name, title and a
    message slot (`HOD_MESSAGE`, null -> "will appear here soon" until the
    faculty sends it). No separate departments cards section.
  - Follow-up 6: that section is now "Faculty leadership" — TWO matching,
    equal-height cards side by side (Dean, then HOD Civil): small portrait
    (per-person `photoClass` zoom so both show head and shoulders), role
    chip, name, title, message box (dean: first paragraph + "Read the full
    message"), dean card also has email/phone. Data = `LEADERS` in
    `home/dean-message.tsx`; HOD text goes in `HOD_MESSAGE`.
  - Follow-up 7: each leader card's portrait is a 3D stage (`tilt.tsx`:
    leans toward the mouse with perspective + a light that follows it;
    mouse only, off with reduced motion). Layers sit at different depths
    (translateZ: portrait 30px, name 60px, role chip 70px) — the back layer
    is clipped on its own because overflow-hidden on the 3D parent would
    flatten it. Message box sits under the stage. `.site-tilt*` and
    `.site-circuit-lines` styles are in globals.css.
  - Follow-up 8: portraits are now CUT-OUTS (`public/images/dean-cutout.webp`,
    `hod-civil-cutout.webp` — grey studio background removed with a
    PIL/numpy flood-fill from the image edges; to replace a photo, redo the
    cut-out the same way or supply a transparent PNG). The 3D look is visible
    without hovering: two stacked, rotated plates behind the frame, a big
    faint word (DEAN / CIVIL), and the portrait clipped ONLY at the bottom
    (`clip-path: inset(-40% 0 0 0 ...)`) so the head rises above the frame.
    Per-person `cutout.style` (height/bottom) keeps both heads the same size.
    HOD card shows `about` (a role description) until his message arrives,
    plus civil@siu.edu.so and the faculty phone; dean card uses
    fect@siu.edu.so.
  - Follow-up 9 (owner's reference: two slanted message cards stacked): the
    leadership section is dark blue (radial gradient + circuit lines +
    sparkles) with two COMPACT slanted glass cards (cut-out portrait rising
    above the edge, role chip, name + verified badge, 3-line message,
    "Read the full message" -> popup dialog, email/phone). On md+ the
    section is 200vh with a sticky full-screen stage: `--p` (0..1, from a
    rAF scroll handler in `DeanMessage`, finishing at 75% of the travel)
    drives `.site-fan-a/-b` in globals.css — at 0 the cards are stacked and
    tipped back in 3D (rotateX, translateZ), at 1 spread apart and upright;
    everything stays on one screen. Hover pushes a card forward. Phones:
    plain slanted cards overlapping a little, no sticky. Reduced motion:
    --p = 1. `tilt.tsx` was removed.
  - Follow-up 10 (owner: "no ring — the normal cursor, bigger and blue"):
    app-wide CSS cursor only, no JS. `public/cursors/arrow.svg` (default)
    and `hand.svg` (links/buttons/menu items/selects/`.cursor-pointer`),
    36px, SIU blue #294898 with a white outline so they show on dark
    backgrounds. Rules at the top of the cursor block in globals.css
    (`html { cursor: url(...) 5 3, auto }`); text fields keep the native
    text cursor. The earlier ring cursor (components/brand-cursor.tsx,
    data-cursor-dark) was removed.

Follow-up — "About Faculty" page (branch `feature/about-faculty-page`):
  the faculty content moved off Home into `/about` (`app/(site)/about/`:
  `page.tsx`, `leadership.tsx` = the Dean/HOD stacked cards, export
  `Leadership`, id `leadership`; `about-faculty.tsx` = mission/vision,
  values, goals, programmes + how to apply, anchors `#mission`/`#values`/
  `#goals`/`#programmes`). In `site-nav.ts` "About Faculty" (mega menu with
  those four anchors + a Dean's-message feature card) took Home's place;
  the logo and a new footer "Home" link still go to `/home`. `/about` is in
  `proxy.ts`'s SITE_PATHS (public). The leadership section on /about is
  now on a plain WHITE background (no dark gradient, circuit lines or
  sparkles) — only the two blue Dean/HOD cards, as a normal section: the sticky
  scroll/3D effect was removed by request (cards sit one under the other,
  slightly slanted, lift on hover).

Follow-up — Home: the hero's sample stats (12 labs / 40+ events / …) are
  gone; under the circuit board is `DeanWelcome` (`home/page.tsx`): a white
  card — left a navy panel with the Dean's cut-out rising above it and a
  name plate, right his one-line message, what FECT Hub gives students
  (Labs / Events / Research / SAMS chips) and "Read the full message" ->
  /about#leadership. (A tilted 3D version was tried first and dropped.)

Follow-up — Home hero: the circuit board (`circuit-hero.tsx`, deleted) is
  replaced by `app/(site)/lab-emulator.tsx` — a "live" virtual-lab window
  about Virtual Labs only: tabs Networking / Programming / Cybersecurity /
  AI Lab auto-cycle (pause on hover, a green time-left bar on the active
  tab); each shows a picture (topology with moving packets, code editor,
  scan sweep, training chart) and a terminal whose lines appear one by one,
  plus "Open the … lab" -> /labs#<lab>. Light theme (white window, light
  picture panel, navy/green text). Decoration only — nothing runs.
  CSS: `.site-term-line`, `.site-lab-progress`, `.site-radar` in globals.css
  (all off with reduced motion).

Follow-up — Home hero search (`app/(site)/site-search.tsx`, above the
  hero buttons): searches the site's own pages/sections as you type —
  index = SITE_NAV items + children + a few extras (Sign in, Check my
  results, Commerce Expo, How to apply, Contact). Forgives small typos
  (bounded Levenshtein), knows synonyms incl. some Somali words
  (`SYNONYMS`: natiijo -> results, shaybaar -> labs, codsi -> apply …),
  ranks titles above descriptions, highlights matches, "Try" chips when
  empty, Ctrl/⌘+K to focus, ↑/↓/Enter/Esc. Browser-only, sends nothing.
  Add a page to search = add it to SITE_NAV or `EXTRA`.

Follow-up — Home: the moving disciplines strip (marquee) is removed; "Four
  doors into FECT" is now a 2x2 grid of rich cards (`Door` in
  home/page.tsx): Virtual Labs featured in navy, the others white with a
  coloured top line; each lists what's inside it straight from SITE_NAV's
  children (so the cards and the menu never drift apart). `SectionHeading`
  (site-ui.tsx) now uses the display font in navy, sentence-case eyebrow.

New feature — Live quizzes, Kahoot-style (branch `feature/live-quiz`):
  a lecturer makes a quiz for one COURSE + semester (from the course
  card's ⚡ button on My Courses, or the "Live Quizzes" nav entry,
  `/lecturer/quizzes`) — every class they teach that course to (A, B, C…)
  can join the same game. Gated on `results.enter` + ownership through
  `lecturer: { userId }` (no new permission key; never ADMIN).
  - **Schema** (migration `20261228000000_live_quiz`): `Quiz` (title,
    `totalMarks` Decimal, soft delete), `QuizQuestion` (type
    MULTIPLE_CHOICE / TRUE_FALSE / SHORT_ANSWER ("Direct question") /
    FILL_BLANK / MATCHING, `options`/`answer` JSON, `timeLimitSec` from
    `TIME_LIMITS` 5 s–5 min, `order`), `QuizSession` (6-digit `pin`,
    status LOBBY/QUESTION/REVEAL/FINISHED, `currentIndex`,
    `questionStartedAt`), `QuizPlayer` (student snapshot + emoji +
    sha256 of a per-browser key), `QuizAnswer` (`fraction` 0..1, `marks`,
    `points`, `timeMs`, `overridden`).
  - **Marks**: `totalMarks` is split equally over the questions
    (`marksFor` in `lib/quiz.ts`); MATCHING gives a share per right pair.
    The leaderboard uses a separate speed score (`pointsFor`: up to 1000,
    half for answering at the buzzer). The marks go into students' Results
    only when the lecturer presses "Add to students' results" on the game's
    results page (see the follow-up below). Typed answers are auto-marked
    (case, spaces and end punctuation ignored, any listed wording
    accepted); the lecturer can flip any answer on the results page
    (`overrideQuizAnswer`, audited `QUIZ_ANSWER_OVERRIDDEN`).
  - **Play**: `startQuizSession` opens a lobby with a PIN (reuses an
    open one); the host screen (`.../play/[sessionId]`, polls
    `getHostState` every 1.2 s, full-screen button) shows PIN + join
    link, players with emojis, then each question with a timer.
    `advanceQuiz`: lobby → question → reveal (also automatic when time is
    up or everyone answered, `effectivePhase`) → next → FINISHED podium
    (2nd/1st/3rd with emojis). Questions can't be edited while a game is
    open (`QUIZ_RUNNING`).
  - **Students** use the public `/quiz` page (in `proxy.ts`'s public
    paths; documented no-session exception like `/r` and `/code`): PIN →
    student ID (must be ACTIVE-enrolled in the course in one of the
    lecturer's classes, `resolveQuizStudent`) → name shown → pick an
    emoji → play. One join per student ID per game (`ALREADY_JOINED`;
    the lecturer can remove a player so they rejoin). The answer is never
    sent to the phone before the reveal (`toPlayerQuestion`; the matching
    right side is shuffled deterministically). Answers are graded on the
    server and refused after the time limit + 2 s (`TOO_LATE`). Throttled
    per IP with generous limits (labs share an IP).
  - `lib/quiz-server.ts` caches questions / counts / scoreboard in memory
    (0.7–15 s) because every phone polls every 1.2 s; writes invalidate.
  - Audited: QUIZ_CREATED / _UPDATED / _DELETED / _QUESTIONS_CHANGED /
    _SESSION_STARTED / _SESSION_ENDED / _PLAYER_REMOVED /
    _ANSWER_OVERRIDDEN. Results page has a CSV download.
  - Tests: `lib/quiz.test.ts`, `app/quiz/actions.test.ts`,
    `lecturer/quizzes/actions.test.ts`, proxy pin. Played end-to-end in a
    real browser (lecturer + 3 phones, all five question types) against
    a throwaway local Postgres with the migration applied.

Follow-up — quiz marks go into students' Results (branch
  `feature/quiz-to-results`, migration `20261228010000_quiz_results_link`:
  `Assessment.quizSessionId`, unique per (assignment, game), SetNull):
  a finished game's results page has a "Students' results" card — pick
  Midterm/Final, optionally "Publish now", press "Add to students'
  results". `saveQuizToResults` (`lecturer/quizzes/actions.ts`;
  `results.enter` + `assessment.create`, + `assessment.publish` when
  publishing; own game only, FINISHED only, not in a closed semester)
  creates ONE normal Assessment per class the lecturer teaches the course
  to (type "Quiz", max = quiz total, INDIVIDUAL, DRAFT) with a result for
  every ACTIVE enrollment: players get the sum of their answer marks
  (capped at the total), students who didn't play are ABSENT (null mark).
  Saving again updates classes still in DRAFT (rows updated, never
  deleted); a PUBLISHED one is left alone and changed only with the
  correction flow (rule 5). Publishing calls the existing
  `publishAssessment` per assessment, so its permission/owner check,
  RESULTS_PUBLISHED audit and WhatsApp/email notices are the normal ones.
  Audited `QUIZ_MARKS_SAVED_TO_RESULTS`. Quiz total marks max is now 999
  (Decimal(5,2) on Assessment). Tests: `lecturer/quizzes/save-to-results.test.ts`.
  Verified in a real browser on a throwaway local Postgres.

New feature — groups with capacity, leader and a student sign-up link
  (branch `feature/group-signup`, migration `20261228020000_group_signup`:
  `StudentGroup.capacity` (null = no limit) + `leaderStudentId` (SetNull),
  new `GroupSignupLink` — one per course assignment, unique `token`,
  `isOpen`). Every class row on My Courses has a **Groups** button ->
  `/lecturer/assignments/[id]/groups` (rebuilt): "Create group" asks name,
  most students, and a leader picked from the class (the leader is added
  as a member). The "Let students choose their group" card makes the link
  (copy / WhatsApp / open / close / new link). Public page `/g/[token]`
  (`proxy.ts` exempts `/g/`; no-session exception like `/r` and `/quiz`):
  the student enters their ID — only an ACTIVE enrollment in that exact
  class/course/semester is accepted, one generic NO_MATCH otherwise — sees
  each group (leader, members, x / capacity) and joins one. The join
  (`lib/group-signup.ts`) locks the group row (`SELECT … FOR UPDATE`) so
  the last place can't be taken twice; one group per student is still the
  `group_members (assignment_id, student_id)` unique; a student can't
  switch themselves — the lecturer moves them. Throttled per IP (60 wrong
  IDs, 1500 calls / 15 min). Lecturer actions now also check that a group
  / member id belongs to THAT assignment and that an added student is
  enrolled in the class (before, a raw id from another class was
  accepted); removing the leader clears the leader. Audited GROUP_CREATED/
  _UPDATED/_DELETED, GROUP_SIGNUP_LINK_CREATED/_OPENED/_CLOSED/
  _REGENERATED, GROUP_SELF_JOINED. Tests: `lib/group-signup.test.ts`,
  `lecturer/assignments/[assignmentId]/groups/actions.test.ts`, proxy pin.
  Verified in a real browser.

New feature — Coding Challenges, class vs class (branch
  `feature/coding-challenge`, migration `20261230000000_coding_challenges`):
  a COMPETITION, not an assessment — scores never reach Results, so it is
  an ADMIN tool on its own key `challenge.manage` (ADMIN only, pinned in
  `lib/permissions.test.ts`; nav "Coding Challenges" under Events).
  - **Models**: `CodingChallenge` (title, optional subject = Course,
    language, instructions, picture, `startsAt`/`endsAt`, public `token`,
    `maxScore`, `resultsPublished`, soft delete), `CodingChallengeTeam`
    (one per class, `maxContestants`), `CodingChallengeContestant` (one per
    student per challenge: files, IN_PROGRESS/SUBMITTED, `sessionHash` of
    the browser it started on, `violations`/`lastViolation`/`lockedAt`,
    `score`/`judgeNote`/`scoredById`).
  - **Admin** (`/admin/challenges`, `/admin/challenges/[id]`, actions in
    `admin/challenges/actions.ts`, all `requirePermission("challenge.manage")`
    + audited `CODING_CHALLENGE_*`): create (start time + minutes, read as
    campus time), add classes and how many each sends, add contestants by
    searching student IDs of THAT class (active only, one challenge seat per
    student), copy/WhatsApp the link, "Live & scoring" (polls every 4s:
    coding/submitted/locked, warnings with the reason, browser; Unlock =
    clears lock + warnings + computer; "New computer" = clears the computer
    only; Watch/Score opens the code + live output full screen with a score
    box, Save & next), Leaderboard (class total = sum of its contestants'
    scores, unscored = 0; "Show on the contestants' page"). Language and
    start time are locked once anyone started; more time can always be given.
  - **Contestants** (`/challenge/[token]`, public — `proxy.ts` exempts
    `/challenge/`; documented no-session exception like `/code`, `/quiz`):
    student ID (must be a registered contestant) → waiting room with a
    countdown → rules → "Enter full screen and start" (Chrome/Edge also lock
    Esc so a quick Esc doesn't leave) → editor (`arena.tsx`: task, files,
    Monaco, live output, timer, autosave, Submit). The task is only sent once
    the challenge is live. Leaving full screen, the tab or the window,
    pasting from outside the editor, or reopening/reloading the page is a
    violation: the 1st shows a warning and the editor waits behind "Back to
    full screen"; the 2nd locks the seat (work saved first) until an admin
    unlocks it. Events within 4s count once (`lib/challenge.ts`). Another
    computer can't open a started seat until the admin allows it. Every
    rule is re-checked in `app/challenge/[token]/actions.ts`.
  - Tests: `lib/challenge.test.ts`, `app/challenge/[token]/actions.test.ts`,
    `admin/challenges/actions.test.ts`, proxy + permission pins. Verified in
    a real browser (create → contestants → full screen → warning → lock →
    unlock → submit → score → leaderboard) on a throwaway local Postgres.

Follow-up — Coding Challenges: one TEAM LEADER per class, one computer per
  class (branch `feature/challenge-team-leader`, migration
  `20261231000000_challenge_team_leader`: `CodingChallengeContestant.isLeader`,
  backfilled to the started-or-first-added contestant of each team). Replaces
  "each contestant codes individually": a class now codes TOGETHER, and only
  the leader's student ID opens the editor (`/challenge/[token]` refuses any
  other team member with `NOT_LEADER` + the leader's name, on enter AND every
  save/submit/heartbeat/violation). The team's files, warnings, lock and SCORE
  live on the leader's row; the other contestants are listed team members.
  Admin: the first student added leads (`addChallengeContestant`); "Make
  leader" (`setChallengeTeamLeader`, audited `CODING_CHALLENGE_LEADER_CHANGED`)
  is refused once the current leader started (`LEADER_STARTED`); removing the
  leader promotes the next one. Live & scoring and the Leaderboard show one row
  per class (leader + "With …" members); class score = the leader row's score;
  the public standings show classes only. The editor's top bar shows the CLASS
  NAME and a large timer (red + pulsing under 5 min); the seat screen shows
  "Team leader" and the members. Tests: leader cases in both challenge action
  test files. Verified in a browser.

Follow-up — Coding Challenges: example code ("Expected design") and images
  (branch `feature/challenge-sample-assets`, migration
  `20261231010000_challenge_sample_assets`: `CodingChallenge.sampleFiles` /
  `assetFiles`). The challenge form gets the same two tools as coding
  assignments: "Images for the contestants" (`assets/`, web languages only,
  `sanitizeAssets`, `INVALID_ASSETS`) and "Expected design — example code"
  (the shared `SampleOutputEditor`, paste allowed, `sanitizeFiles`, not for
  languages that can't run, `INVALID_SAMPLE`). Both reach the team only when
  the challenge is live (they ride on `startChallenge`'s workspace). In the
  editor the images appear read-only under `assets/` (lock icon, never
  stored with the team's work — stripped on save/submit/lock and added back
  on open; the judge's view adds them back too), and an "Expected design" tab
  next to the file tab shows the example's live result full width. The
  countdowns are marked `suppressHydrationWarning` (server and browser clocks
  differ by a second). Tests in both challenge action test files.

Ops — admin access recovery through the deploy (branch
  `feature/admin-access-recovery`): `scripts/admin-access.cjs` creates — or
  unlocks and resets — `admin@sams.local` (ADMIN role, `mustChangePw: true`,
  sessions ended, lockout cleared) with the password in the GitHub Actions
  secret `ADMIN_RESET_PASSWORD`; it runs in `deploy.yml` (app image, after
  `docker compose up`) ONLY when that secret is set, and never fails the
  deploy. The password is never in the (public) repo: the secret is sent over
  SSH stdin, never as an argument. Each secret value is applied ONCE — a
  sha256 fingerprint is kept in an `ADMIN_ACCESS_RESET` audit row — so later
  deploys don't undo the password the admin then chooses. Minimum 8
  characters. To use: set the secret, re-run the Deploy workflow (or push),
  log in, choose a new password, then delete the secret.

Follow-up — Coding Challenges: picking classes (branch
  `feature/challenge-subject-classes`): the "Add classes" dialog is a ticked
  list (several at once, same number of seats each) with each class's
  semester shown ("Semester 7") and a search that matches the class name or
  "semester N". Classes that study the challenge's subject — a course
  assignment for that course in the active semester (else any semester),
  `getClassOptions(courseId)` — are listed first under "Study <subject>";
  the rest under "Other classes". Team cards show "CMS23-A-FT (Semester 7)"
  (`formatClassLabel`). No schema change.

Follow-up — Coding Challenges: live screen for the hall + editor that
  survives bad internet (branch `feature/challenge-live-screen`, migration
  `20261231020000_challenge_paste_attempts`:
  `CodingChallengeContestant.pasteAttempts`).
  - **Live screen** `/admin/challenges/[id]/screen` (button "Live screen" on
    the challenge page; `challenge.manage`, page self-gates): dark full-screen
    projector view — title, big time-left clock (server-clock corrected, red
    under 5 min) with a progress bar, a "Full screen" button, and one tile per
    class (`formatClassLabel`): status, leader + members, live dot, paste
    attempts and warnings, and the team's page rendered live (1280×800
    sandboxed iframe scaled to the tile; code snippet for non-web languages).
    Click a tile to show it full size (←/→ next class, Esc closes). Polls
    `getChallengeScreen` every 4s while the tab is visible; the admin's images
    come once from `getChallengeScreenAssets`. The Live & scoring rows also
    show "N paste attempts".
  - **Paste attempts** are counted on every blocked paste
    (`reportChallengeViolation` kind PASTE, `pasteAttempts: {increment: 1}`),
    even when it isn't a new warning; the client no longer debounces PASTE
    reports, and only sends the files when that report might lock the seat.
  - **Bad internet** (`app/challenge/[token]/arena.tsx`): a failed save is
    retried with backoff (3s × failures, max 30s) and never runs twice at
    once; offline shows "Offline — work kept on this computer". Every edit is
    also kept in localStorage (`sams_challenge_backup:<token>:<studentNo>`,
    team files only) and, after a reload, restored when newer than the server
    copy; cleared after Submit. The server still checks the deadline, lock and
    computer on every save.

Follow-up — Coding Challenges: automatic scoring against the expected
  design (branch `feature/challenge-auto-score`, migration
  `20261231030000_challenge_auto_score`: `auto_score`, `auto_score_detail` on
  `coding_challenge_contestants`). `lib/challenge-score.ts` (pure, tested)
  compares a team's files with the challenge's example code: structure (HTML
  elements + their order, 35%), content (visible words, 25%), style (CSS
  `property:value` from files, `<style>` and inline, 30%) and details
  (classes, ids, image names, links, 10%) → a percent → a score out of
  `maxScore`. It reads the code, it doesn't render it (same look written
  differently scores lower). On Submit (`submitChallengeWork`) the score is
  computed and written as `autoScore`, and as `score` unless a judge already
  scored by hand (`scoredById`). "Score all automatically" on the Work &
  scoring tab (`autoScoreChallengeTeams`, `challenge.manage`, audited
  `CODING_CHALLENGE_AUTO_SCORED`) scores every started team, also ones that
  never submitted; `NO_SAMPLE` when there's no example. Rows show "Automatic"
  or "Judge · auto N" (hover = the four parts); the score bar in Review shows
  the automatic score and parts. A judge's score always wins; clearing it
  goes back to the automatic one.

Bug fix — a student could not be transferred a second time in the same
  semester (branch `fix/repeat-student-transfer`, migration
  `20261231040000_enrollment_active_unique_partial`): the unique index on
  (student, course, semester, STATUS) covered every status, so a second
  TRANSFERRED row for the same course was refused and Transfer Student
  blocked it with "already transferred out of …". The index is now partial —
  only one ACTIVE enrollment per student+course+semester — and the block in
  `admin/student-transfer/plan.ts` is gone. Transferred rows stay as history,
  linked by `transferredToId`, and carry-over follows the whole chain. The
  schema keeps a plain `@@index([studentId, courseId, semesterId])`; the
  partial unique index lives only in the migration SQL (Prisma can't express
  it; `prisma migrate diff` shows no drift). It also lets a course be dropped
  more than once in a semester.

Follow-up — Coding Challenges: resizable output + in-page live server, and
  automatic scoring that looks at the RENDERED page (branch
  `feature/challenge-editor-preview`, no migration).
  - **Editor** (`app/challenge/[token]/arena.tsx`): a divider between the code
    and the output can be dragged (15–80%, double-click resets to 42%; an
    overlay covers the iframe while dragging). "Live server" (tab bar and the
    output's browser bar) shows the output over the whole screen INSIDE the
    page, "Back to editor"/Esc closes it — not a new tab, because leaving the
    tab would count as a violation.
  - **Page look score**: `components/coding/measure-look.ts` renders the
    example and each team's page in a hidden 1280 px iframe in the ADMIN's
    browser, sandboxed WITHOUT allow-scripts (team JavaScript never runs — it
    could act as the admin; only HTML/CSS are judged), and reads every visible
    box (position, size, own text, colours, font). `lib/challenge-look.ts`
    (pure, tested) compares them: boxes matched both ways (layout, text,
    colours), a coarse 40 px colour picture of the page (squares the example
    paints count 3×) and page size → a look percent.
    `LOOK_WEIGHT` = 0.75 in `lib/challenge-score.ts`: automatic score = 75%
    look + 25% code. The look is stored in `autoScoreDetail.look` with a
    `workHash` of the files measured; it's only reused while the files are
    unchanged (`lookStillValid`), so on submit the code part is computed at
    once and the look follows. Actions `getLookJob` / `saveLookScores`
    (`challenge.manage`, audited `CODING_CHALLENGE_LOOK_SCORED`; a result for
    files that changed since is skipped). The Work & scoring tab measures by
    itself any team that submitted/was locked (or every team once the
    challenge ended) whose look is missing or out of date; "Score all
    automatically" re-measures all. Rows/Review show "look N% · code N%".
    Only for languages that draw a page (HTML/CSS/JS); a judge's score is
    never replaced. Test page: identical 100, same look but other code 84.7,
    no CSS at all 63.3.

Change — Coding Challenges: the JUDGES give every score; nothing is
  scored automatically any more (branch `feature/challenge-manual-scores`,
  migration `20261231050000_challenge_judges_score_only`).
  SUPERSEDES the two automatic-scoring entries above ("score each team
  automatically against the expected design" and the page-look score): by the
  app owner's decision the system's own results were wrong, so all of it was
  removed — `lib/challenge-score.ts`, `lib/challenge-look.ts`,
  `components/coding/measure-look.ts`, `autoScoreChallengeTeams`,
  `getLookJob`, `saveLookScores`, the auto fields on `MonitorRow`, and the
  scoring on submit (`submitChallengeWork` no longer writes a score). The
  migration clears every score with no judge on it (`scored_by_id IS NULL`)
  and the old `auto_score`/`auto_score_detail` data; those two columns stay in
  the schema, unused. Scoring now: on Work & scoring each team has a points
  box (out of `maxScore`) that saves on Enter / leaving the box
  (`scoreChallengeContestant`, `challenge.manage`, unchanged audit
  `CODING_CHALLENGE_SCORED`) and shows the percentage next to it; an empty box
  = not scored (clearing no longer falls back to anything). Review shows the
  percentage beside its score box. The admin Leaderboard and the public
  results show each class as a percentage with "points / max" under it
  (`PublicStandings` gained `maxScore` and per-class `percent`). The resizable
  output and in-page Live server in the contestants' editor are kept.

Follow-up — Coding Challenges: full preview + expected design while scoring
  (branch `feature/challenge-review-preview`, no migration). The Review
  dialog (`work-dialog.tsx`) has view buttons: Code + output (as before),
  **Full preview** (the team's page over the whole width), **Expected design**
  (the challenge's example, with its images) and **Compare** (team's page and
  the example side by side). The chosen view is kept by the parent
  (`reviewView`) so it stays while using Previous / Next / Save & next; Esc
  first goes back to Code + output, then closes. Only for languages that run
  in the browser; Expected design / Compare only when the challenge has
  example code. The Work & scoring tab also has an **Expected design** button
  that opens the example full screen (Esc closes).

Follow-up — Coding Challenges: results open by themselves with a podium
  (branch `feature/challenge-results-reveal`, no migration). When the admin
  ticks "Show on the contestants' page" (Leaderboard tab) after the challenge
  ends, the contestants' page (`/challenge/[token]`) finds the results within
  10s (`getChallengeResults`, public, same per-IP throttle as the other
  challenge actions, returns data only when `resultsPublished` and the phase is
  ENDED) and opens `components/challenge/results-reveal.tsx` full screen: the
  top class first, a 2-1-3 podium with medals, confetti, "Congratulations,
  <winner>!", the contestant's own class highlighted and every class with its
  percentage. It opens once per tab (sessionStorage
  `sams_challenge_revealed:<token>`); "See the results" reopens it. The hall
  Live screen shows the same reveal automatically once results are shown
  ("Show the work" / "Show results" switch back and forth). `rankClasses` ranks
  by total, ties share a place. Animations (`sams-confetti`, `sams-podium-in`,
  `sams-medal-bounce`) are off with reduced motion.

Follow-up — delete a quiz from the Live Quizzes list (branch
  `feature/quiz-delete-button`): each quiz card has a red trash button
  (confirm first) calling the existing `deleteQuiz` (owner only, soft delete,
  ends any open game, audited `QUIZ_DELETED`); marks already saved to Results
  are kept. The Start button now reads "Start · get PIN" — starting a game is
  what creates the 6-digit PIN students type at `/quiz`.

Follow-up — Kahoot-style answer colours (branch
  `feature/quiz-kahoot-colors`): every choice has its own colour AND shape
  (`CHOICE_TONES` in `components/quiz/quiz-ui.tsx`: red triangle, blue
  diamond, yellow circle, green square, purple star, teal hexagon; True = blue
  diamond, False = red triangle via `toneFor`). Shown on the students' answer
  buttons (`/quiz`), the host screen and the question editor, so students can
  pick by colour/shape. Display only — answers are still sent as the choice
  index.

Follow-up — live-quiz lobby redesign (branch `feature/quiz-lobby-redesign`):
  the host screen's waiting room (`host-client.tsx` `Lobby`) is a dark navy
  stage with slowly drifting Kahoot shapes (`LobbyBackdrop`), the join link,
  the PIN as six big digit tiles, a **QR code** (new dependency `qrcode`,
  rendered in the browser) that opens `/quiz?pin=<PIN>` — `app/quiz/page.tsx`
  pre-fills a valid 6-digit `pin` param — a live "N students joined" count
  with a per-class breakdown when more than one class plays, and players as
  coloured emoji tiles (hover to remove). Header/footer go dark in the lobby;
  "Start the first question" is a big green button. Animations
  (`quiz-pin-digit`, `quiz-float`, `quiz-wiggle`) are off with reduced motion.

Follow-up — live quiz: joining, answering and winners (branch
  `feature/quiz-joins-answers-winners`): lobby players are white name
  chips (emoji + full name, class when several classes play) that drop in
  with a trampoline bounce (`quiz-trampoline`) as each student joins. On a
  question, `getHostState` now also sends `question.answeredBy` (player ids
  in answer order, QUESTION phase only); the host screen makes each new
  answer's emoji + first name rise up the screen (`AnswerBursts`,
  `quiz-answer-rise`; students who had answered before the screen opened
  don't burst) and keeps a row of who has answered. Winners screen is the
  dark stage: 3rd, then 2nd, then 1st land on a podium (emoji, name and
  points above each block, gold block glows), then everyone else appears
  below with rank, marks and points (no 15-row cap). The student's waiting
  screen shows their emoji and name large. Fixed: the lobby had reused the
  `quiz-float` keyframe name, which broke the rising emoji on the winners
  screens — the lobby one is now `quiz-drift`.

Update this section whenever a phase is completed.
