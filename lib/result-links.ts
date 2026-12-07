import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";

// Public "check your marks" links (CourseResultLink) — one per lecturer +
// course + semester, covering every class that lecturer teaches the course
// to. The public page asks for a student ID AND the last 4 digits of the
// phone number on that student's record: a bare student ID is guessable,
// and marks are private (CLAUDE.md security rule 4), so the ID alone is
// never enough. Only PUBLISHED results are ever read, same rule as the
// student portal — a draft mark is not fetched at all.

export function newResultLinkToken(): string {
  return randomBytes(12).toString("base64url");
}

export function phoneLast4(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export interface ResultLinkInfo {
  courseName: string;
  courseCode: string;
  semesterLabel: string;
  lecturerName: string;
  classLabels: string[];
  disabled: boolean;
}

async function loadLink(token: string) {
  return prisma.courseResultLink.findUnique({
    where: { token },
    include: {
      course: true,
      lecturer: true,
      semester: { include: { academicYear: true } },
    },
  });
}

async function linkAssignments(link: { lecturerId: string; courseId: string; semesterId: string }) {
  return prisma.lecturerCourseAssignment.findMany({
    where: {
      lecturerId: link.lecturerId,
      courseId: link.courseId,
      semesterId: link.semesterId,
    },
    include: { class: true },
  });
}

export async function getResultLinkInfo(token: string): Promise<ResultLinkInfo | null> {
  const link = await loadLink(token);
  if (!link) return null;
  const assignments = await linkAssignments(link);
  return {
    courseName: link.course.name,
    courseCode: link.course.code,
    semesterLabel: `${link.semester.name} (${link.semester.academicYear.name})`,
    lecturerName: link.lecturer.fullName,
    classLabels: assignments.map((a) => formatClassLabel(a.class)).sort(),
    disabled: link.revokedAt !== null,
  };
}

export interface PublicAssessmentLine {
  title: string;
  type: string;
  phase: "MIDTERM" | "FINAL";
  maximumMarks: number;
  published: boolean;
  mark: number | null;
  attendance: "PRESENT" | "ABSENT" | "EXEMPT" | null;
  isCorrected: boolean;
}

export interface PublicStudentResults {
  studentName: string;
  studentNo: string;
  classLabel: string;
  assessments: PublicAssessmentLine[];
  earned: number;
  possible: number;
}

export type LookupOutcome =
  | { ok: true; data: PublicStudentResults }
  | { ok: false; reason: "LINK_NOT_FOUND" | "LINK_DISABLED" | "NO_MATCH" };

// NO_MATCH deliberately covers unknown ID, wrong digits, no phone on file,
// and "not in this course" alike, so the form can't be used to probe which
// student IDs exist or who is enrolled.
export async function lookupResultsByLink(
  token: string,
  studentNo: string,
  last4: string
): Promise<LookupOutcome> {
  const link = await loadLink(token);
  if (!link) return { ok: false, reason: "LINK_NOT_FOUND" };
  if (link.revokedAt) return { ok: false, reason: "LINK_DISABLED" };

  const student = await prisma.student.findFirst({
    where: { studentNo: { equals: studentNo.trim(), mode: "insensitive" } },
  });
  const expected = phoneLast4(student?.phoneNumber);
  if (!student || !expected || expected !== last4) return { ok: false, reason: "NO_MATCH" };

  const assignments = await linkAssignments(link);
  if (assignments.length === 0) return { ok: false, reason: "NO_MATCH" };

  const enrollment = await prisma.studentCourseEnrollment.findFirst({
    where: {
      studentId: student.id,
      courseId: link.courseId,
      semesterId: link.semesterId,
      classId: { in: assignments.map((a) => a.classId) },
      status: { in: ["ACTIVE", "COMPLETED"] },
    },
    orderBy: { enrolledAt: "desc" },
  });
  if (!enrollment) return { ok: false, reason: "NO_MATCH" };
  const assignment = assignments.find((a) => a.classId === enrollment.classId)!;

  const assessments = await prisma.assessment.findMany({
    where: { assignmentId: assignment.id, deletedAt: null },
    include: {
      assessmentType: true,
      results: {
        where: { enrollmentId: enrollment.id, status: "PUBLISHED" },
        take: 1,
      },
    },
    orderBy: [{ examPhase: "asc" }, { createdAt: "asc" }],
  });

  let earned = 0;
  let possible = 0;
  const lines: PublicAssessmentLine[] = assessments.map((a) => {
    const r = a.results[0];
    const max = Number(a.maximumMarks);
    if (r) {
      possible += max;
      earned += r.mark === null ? 0 : Number(r.mark);
    }
    return {
      title: a.title,
      type: a.assessmentType.name,
      phase: a.examPhase,
      maximumMarks: max,
      published: !!r,
      mark: r && r.mark !== null ? Number(r.mark) : null,
      attendance: r ? r.attendanceStatus : null,
      isCorrected: r ? r.isCorrected : false,
    };
  });

  return {
    ok: true,
    data: {
      studentName: student.fullName,
      studentNo: student.studentNo,
      classLabel: formatClassLabel(assignment.class),
      assessments: lines,
      earned: Math.round(earned * 100) / 100,
      possible: Math.round(possible * 100) / 100,
    },
  };
}
