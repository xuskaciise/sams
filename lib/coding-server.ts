import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { phoneLast4 } from "@/lib/result-links";
import { LANGUAGE_META, isPastDeadline, readFiles, type CodingFile, type CodingLanguageValue } from "@/lib/coding";

// Server-side half of CODING assessments: the public /code/[token] page and
// its sessionless Server Actions. Every call re-resolves the student from
// (token, student ID[, last 4 phone digits]) — there is no session to trust.

export function newCodingToken(): string {
  return randomBytes(12).toString("base64url");
}

async function loadTask(token: string) {
  return prisma.codingTask.findUnique({
    where: { token },
    include: {
      assessment: {
        include: {
          assignment: {
            include: {
              course: true,
              class: true,
              lecturer: true,
              semester: { include: { academicYear: true } },
            },
          },
        },
      },
    },
  });
}

type LoadedTask = NonNullable<Awaited<ReturnType<typeof loadTask>>>;

// The task is usable only while its assessment exists and isn't CLOSED.
function taskUnavailable(task: LoadedTask): boolean {
  return task.assessment.deletedAt !== null || task.assessment.status === "CLOSED" || task.assessment.kind !== "CODING";
}

export interface CodingTaskPublicInfo {
  assessmentTitle: string;
  instructionTitle: string;
  courseName: string;
  classLabel: string;
  lecturerName: string;
  language: CodingLanguageValue;
  languageLabel: string;
  deadline: string;
  requirePhone: boolean;
  unavailable: boolean;
}

export async function getCodingTaskInfo(token: string): Promise<CodingTaskPublicInfo | null> {
  const task = await loadTask(token);
  if (!task) return null;
  const a = task.assessment.assignment;
  return {
    assessmentTitle: task.assessment.title,
    instructionTitle: task.instructionTitle,
    courseName: a.course.name,
    classLabel: formatClassLabel(a.class),
    lecturerName: a.lecturer.fullName,
    language: task.language,
    languageLabel: LANGUAGE_META[task.language].label,
    deadline: task.deadline.toISOString(),
    requirePhone: task.requirePhone,
    unavailable: taskUnavailable(task),
  };
}

export interface CodingWorkspace {
  studentName: string;
  studentNo: string;
  instructionTitle: string;
  instructions: string;
  imageDataUrl: string | null;
  language: CodingLanguageValue;
  deadline: string;
  files: CodingFile[];
  status: "IN_PROGRESS" | "SUBMITTED";
  locked: boolean; // submitted or past the deadline
  lastSavedAt: string | null;
  submittedAt: string | null;
}

export type ResolveOutcome =
  | { ok: true; task: LoadedTask; enrollmentId: string; studentName: string; studentNo: string }
  | { ok: false; reason: "NOT_FOUND" | "UNAVAILABLE" | "NO_MATCH" };

// (token, student ID, last4) -> the student's ACTIVE enrollment in this
// assessment's course+class+semester. One generic NO_MATCH for an unknown
// ID, wrong digits, missing phone, or not being in the class — never says
// which, so the page can't be used to probe the roster.
export async function resolveCodingStudent(
  token: string,
  studentNo: string,
  last4: string | null
): Promise<ResolveOutcome> {
  const task = await loadTask(token);
  if (!task) return { ok: false, reason: "NOT_FOUND" };
  if (taskUnavailable(task)) return { ok: false, reason: "UNAVAILABLE" };

  const student = await prisma.student.findFirst({
    where: { studentNo: { equals: studentNo.trim(), mode: "insensitive" } },
  });
  if (!student) return { ok: false, reason: "NO_MATCH" };
  if (task.requirePhone) {
    const expected = phoneLast4(student.phoneNumber);
    if (!expected || !last4 || expected !== last4) return { ok: false, reason: "NO_MATCH" };
  }

  const a = task.assessment.assignment;
  const enrollment = await prisma.studentCourseEnrollment.findFirst({
    where: {
      studentId: student.id,
      courseId: a.courseId,
      classId: a.classId,
      semesterId: a.semesterId,
      status: "ACTIVE",
    },
  });
  if (!enrollment) return { ok: false, reason: "NO_MATCH" };

  return { ok: true, task, enrollmentId: enrollment.id, studentName: student.fullName, studentNo: student.studentNo };
}

// Opens (creating on first visit, with the language's starter files) the
// student's workspace.
export async function openCodingWorkspace(
  resolved: Extract<ResolveOutcome, { ok: true }>
): Promise<CodingWorkspace> {
  const { task } = resolved;
  let submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId: resolved.enrollmentId } },
  });
  if (!submission && !isPastDeadline(task.deadline)) {
    submission = await prisma.codingSubmission.upsert({
      where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId: resolved.enrollmentId } },
      create: {
        codingTaskId: task.id,
        enrollmentId: resolved.enrollmentId,
        files: LANGUAGE_META[task.language].starter.map((f) => ({ ...f })),
      },
      update: {},
    });
  }

  const status = submission?.status ?? "IN_PROGRESS";
  return {
    studentName: resolved.studentName,
    studentNo: resolved.studentNo,
    instructionTitle: task.instructionTitle,
    instructions: task.instructions,
    imageDataUrl: task.imageDataUrl,
    language: task.language,
    deadline: task.deadline.toISOString(),
    files: submission ? readFiles(submission.files) : [],
    status,
    locked: status === "SUBMITTED" || isPastDeadline(task.deadline),
    lastSavedAt: submission ? submission.lastSavedAt.toISOString() : null,
    submittedAt: submission?.submittedAt?.toISOString() ?? null,
  };
}
