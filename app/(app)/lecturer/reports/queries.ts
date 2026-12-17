import { prisma } from "@/lib/db";
import { nullableDecimalToNumber } from "@/lib/serialize";
import {
  getCarriedOverMarks,
  carryOverSubtotal,
  type CarriedOverSource,
  type CarryOverSubtotal,
} from "@/lib/carry-over";

// Whether a student handed in / was marked on one assessment. Never carries a
// DRAFT mark's value — only that one exists (and whether it is a 0), so the
// "published marks only" rule for this report still holds.
export interface StudentWork {
  recorded: "PUBLISHED" | "DRAFT" | null;
  attendanceStatus: string;
  hasMark: boolean;
  isZero: boolean;
  coding: "IN_PROGRESS" | "SUBMITTED" | null;
  submittedAt: string | null;
}

export interface StudentResultRow {
  enrollmentId: string;
  studentId: string;
  studentNo: string;
  studentName: string;
  groupId: string | null;
  groupName: string | null;
  marks: Record<
    string,
    { mark: number | null; attendanceStatus: string; isCorrected: boolean } | null
  >;
  work: Record<string, StudentWork>;
  earned: number;
  possible: number;
  // Per-part subtotals; same earned/possible math as the overall total.
  phaseTotals: Record<"MIDTERM" | "FINAL", { earned: number; possible: number }>;
  percentage: number | null;
  // Marks earned for this course in a previous class before a mid-semester
  // transfer (read-only, another lecturer's assessments). NEVER folded
  // into earned/possible/percentage above and never combined with them —
  // always reported as its own subtotal (lib/carry-over-format.ts).
  carriedOver: CarriedOverSource[];
  carriedSubtotal: CarryOverSubtotal | null;
}

// The ownership check IS the query: an assignment only ever comes back if
// it belongs to THIS lecturer's session — never trust the assignmentId
// from a URL/action param alone. Same pattern as the student portal's
// enrollment scoping.
export async function getClassResultReport(userId: string, assignmentId: string) {
  const assignmentRow = await prisma.lecturerCourseAssignment.findFirst({
    where: { id: assignmentId, lecturer: { userId } },
    include: {
      course: true,
      class: true,
      semester: { include: { academicYear: true } },
    },
  });
  if (!assignmentRow) return null;
  // creditHours is a nullable Decimal — this report crosses to the client
  // via a Server Action, so it must be converted before being returned.
  // See lib/serialize.ts.
  const assignment = {
    ...assignmentRow,
    creditHours: nullableDecimalToNumber(assignmentRow.creditHours),
  };

  const enrollments = await prisma.studentCourseEnrollment.findMany({
    where: {
      courseId: assignment.courseId,
      classId: assignment.classId,
      semesterId: assignment.semesterId,
      status: "ACTIVE",
    },
    include: { student: true },
    orderBy: { student: { fullName: "asc" } },
  });

  const carriedOverByEnrollment = await getCarriedOverMarks(enrollments.map((e) => e.id));

  const assessments = await prisma.assessment.findMany({
    where: { assignmentId, deletedAt: null },
    include: {
      assessmentType: true,
      // PUBLISHED only — a draft mark must never reach this report, and
      // a still-draft assessment simply has no result rows here at all,
      // so every student's cell for it renders the same "—" regardless
      // of whether grading has actually started.
      results: { where: { status: "PUBLISHED" } },
      codingTask: { select: { deadline: true } },
    },
    orderBy: [{ examPhase: "asc" }, { createdAt: "asc" }],
  });

  // Who handed in what: unpublished marks (existence only) and coding work.
  const [draftResults, codingWork] = await Promise.all([
    prisma.assessmentResult.findMany({
      where: { status: "DRAFT", assessment: { assignmentId, deletedAt: null } },
      select: { assessmentId: true, enrollmentId: true, attendanceStatus: true, mark: true },
    }),
    prisma.codingSubmission.findMany({
      where: { codingTask: { assessment: { assignmentId, deletedAt: null } } },
      select: {
        enrollmentId: true,
        status: true,
        submittedAt: true,
        codingTask: { select: { assessmentId: true } },
      },
    }),
  ]);
  const workKey = (assessmentId: string, enrollmentId: string) => `${assessmentId}|${enrollmentId}`;
  const draftByKey = new Map(draftResults.map((d) => [workKey(d.assessmentId, d.enrollmentId), d]));
  const codingByKey = new Map(codingWork.map((c) => [workKey(c.codingTask.assessmentId, c.enrollmentId), c]));

  const groups = await prisma.studentGroup.findMany({
    where: { assignmentId },
    include: { members: true },
    orderBy: { name: "asc" },
  });
  const groupByStudentId = new Map<string, { id: string; name: string }>();
  for (const group of groups) {
    for (const member of group.members) {
      groupByStudentId.set(member.studentId, { id: group.id, name: group.name });
    }
  }

  const resultByEnrollmentAndAssessment = new Map<string, Map<string, (typeof assessments)[number]["results"][number]>>();
  for (const assessment of assessments) {
    for (const result of assessment.results) {
      if (!resultByEnrollmentAndAssessment.has(result.enrollmentId)) {
        resultByEnrollmentAndAssessment.set(result.enrollmentId, new Map());
      }
      resultByEnrollmentAndAssessment.get(result.enrollmentId)!.set(assessment.id, result);
    }
  }

  const students: StudentResultRow[] = enrollments.map((enrollment) => {
    const group = groupByStudentId.get(enrollment.studentId) ?? null;
    const marks: StudentResultRow["marks"] = {};
    const work: StudentResultRow["work"] = {};
    let earned = 0;
    let possible = 0;
    const phaseTotals: StudentResultRow["phaseTotals"] = {
      MIDTERM: { earned: 0, possible: 0 },
      FINAL: { earned: 0, possible: 0 },
    };

    for (const assessment of assessments) {
      const result = resultByEnrollmentAndAssessment.get(enrollment.id)?.get(assessment.id);
      const recorded = result ?? draftByKey.get(workKey(assessment.id, enrollment.id));
      const coding = codingByKey.get(workKey(assessment.id, enrollment.id));
      work[assessment.id] = {
        recorded: result ? "PUBLISHED" : recorded ? "DRAFT" : null,
        attendanceStatus: recorded?.attendanceStatus ?? "PRESENT",
        hasMark: recorded != null && recorded.mark !== null,
        isZero: recorded != null && recorded.mark !== null && Number(recorded.mark) === 0,
        coding: coding?.status ?? null,
        submittedAt: coding?.submittedAt?.toISOString() ?? null,
      };
      if (result) {
        const value = result.mark !== null ? Number(result.mark) : 0;
        earned += value;
        possible += Number(assessment.maximumMarks);
        phaseTotals[assessment.examPhase].earned += value;
        phaseTotals[assessment.examPhase].possible += Number(assessment.maximumMarks);
        marks[assessment.id] = {
          mark: result.mark !== null ? Number(result.mark) : null,
          attendanceStatus: result.attendanceStatus,
          isCorrected: result.isCorrected,
        };
      } else {
        marks[assessment.id] = null;
      }
    }

    return {
      enrollmentId: enrollment.id,
      studentId: enrollment.studentId,
      studentNo: enrollment.student.studentNo,
      studentName: enrollment.student.fullName,
      groupId: group?.id ?? null,
      groupName: group?.name ?? null,
      marks,
      work,
      earned,
      possible,
      phaseTotals,
      percentage: possible > 0 ? (earned / possible) * 100 : null,
      carriedOver: carriedOverByEnrollment[enrollment.id] ?? [],
      carriedSubtotal: carriedOverByEnrollment[enrollment.id]
        ? carryOverSubtotal(carriedOverByEnrollment[enrollment.id])
        : null,
    };
  });

  return {
    assignment,
    assessments: assessments.map((a) => ({
      id: a.id,
      title: a.title,
      typeName: a.assessmentType.name,
      maximumMarks: Number(a.maximumMarks),
      status: a.status,
      examPhase: a.examPhase,
      kind: a.kind,
      deadline: a.codingTask?.deadline.toISOString() ?? null,
    })),
    groups: groups.map((g) => ({ id: g.id, name: g.name })),
    students,
  };
}
