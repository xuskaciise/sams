import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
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

// ── Device lock ────────────────────────────────────────────────────────
// Each computer carries a random device key (httpOnly cookie + browser
// localStorage). Only its sha256 is stored, on the student's submission.

export const DEVICE_KEY_PATTERN = /^[A-Za-z0-9_-]{20,80}$/;

export function newDeviceKey(): string {
  return randomBytes(24).toString("base64url");
}

export function deviceHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export type BindOutcome = "OK" | "OPEN_ELSEWHERE" | "DEVICE_IN_USE";

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// Claims this student's workspace for this computer (creating it, with
// starter files, before the deadline):
//  - OPEN_ELSEWHERE: the student's ID is already bound to another computer
//    (the try is counted for the lecturer);
//  - DEVICE_IN_USE: this computer already opened a DIFFERENT student's ID
//    for this task.
export async function bindCodingDevice(
  resolved: Extract<ResolveOutcome, { ok: true }>,
  hash: string
): Promise<BindOutcome> {
  const { task, enrollmentId } = resolved;
  const other = await prisma.codingSubmission.findFirst({
    where: { codingTaskId: task.id, deviceHash: hash, NOT: { enrollmentId } },
    select: { id: true },
  });
  if (other) return "DEVICE_IN_USE";

  const own = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
  });
  if (own?.deviceHash && own.deviceHash !== hash) {
    await prisma.codingSubmission.update({
      where: { id: own.id },
      data: { otherDeviceAttempts: { increment: 1 } },
    });
    return "OPEN_ELSEWHERE";
  }
  try {
    if (own && !own.deviceHash) {
      await prisma.codingSubmission.update({ where: { id: own.id }, data: { deviceHash: hash } });
    } else if (!own && !isPastDeadline(task.deadline)) {
      await prisma.codingSubmission.create({
        data: {
          codingTaskId: task.id,
          enrollmentId,
          deviceHash: hash,
          files: LANGUAGE_META[task.language].starter.map((f) => ({ ...f })),
        },
      });
    }
  } catch (e) {
    // Lost a race: another student's workspace claimed this computer, or
    // this student's was created a moment ago on another one.
    if (isUniqueViolation(e)) {
      const target = JSON.stringify((e as Prisma.PrismaClientKnownRequestError).meta?.target ?? "");
      return target.includes("device") ? "DEVICE_IN_USE" : "OPEN_ELSEWHERE";
    }
    throw e;
  }
  return "OK";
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

// Reads the student's workspace (bindCodingDevice has already created it,
// with the language's starter files, on a first visit before the deadline).
export async function openCodingWorkspace(
  resolved: Extract<ResolveOutcome, { ok: true }>
): Promise<CodingWorkspace> {
  const { task } = resolved;
  const submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId: resolved.enrollmentId } },
  });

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
