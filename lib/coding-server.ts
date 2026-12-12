import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { phoneLast4 } from "@/lib/result-links";
import { LANGUAGE_META, browserLabel, buildStandaloneOutput, isPastDeadline, readFiles, withAssets, type CodingFile, type CodingLanguageValue } from "@/lib/coding";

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

export type BindOutcome = "OK" | "OPEN_ELSEWHERE" | "DEVICE_IN_USE" | "NOT_USUAL_DEVICE";

// The computer(s) the student used on their most recent OTHER coding
// assignment (the one they saved last). A new assignment must be started on
// one of these — the lecturer can allow a new computer from the monitor's
// "Student can't get in?" card (allowNewComputer).
export async function lastAssignmentDevices(studentId: string, excludeTaskId: string) {
  const prev = await prisma.codingSubmission.findFirst({
    where: { codingTaskId: { not: excludeTaskId }, enrollment: { studentId }, devices: { some: {} } },
    orderBy: { lastSavedAt: "desc" },
    include: {
      devices: { select: { deviceHash: true, userAgent: true, lastSeenAt: true }, orderBy: { lastSeenAt: "desc" } },
      codingTask: { select: { assessment: { select: { title: true } } } },
    },
  });
  if (!prev || prev.devices.length === 0) return null;
  return {
    hashes: prev.devices.map((d) => d.deviceHash),
    label: browserLabel(prev.devices[0].userAgent),
    lastSeenAt: prev.devices[0].lastSeenAt,
    assessmentTitle: prev.codingTask.assessment.title,
  };
}

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// Claims this student's workspace for this computer (creating it, with
// starter files, before the deadline), and bumps the computer's last-seen
// time:
//  - DEVICE_IN_USE: this computer already belongs to a DIFFERENT student
//    for this task;
//  - OPEN_ELSEWHERE: the student already uses as many computers as allowed
//    (maxDevices, 1 by default) and this is another one — the try is
//    counted for the lecturer;
//  - NOT_USUAL_DEVICE: first open of this task, but not on the computer the
//    student used for their last coding assignment.
export async function bindCodingDevice(
  resolved: Extract<ResolveOutcome, { ok: true }>,
  hash: string,
  userAgent: string | null = null
): Promise<BindOutcome> {
  const { task, enrollmentId } = resolved;
  const now = new Date();
  const ua = userAgent?.slice(0, 300) ?? null;

  const known = await prisma.codingSubmissionDevice.findUnique({
    where: { codingTaskId_deviceHash: { codingTaskId: task.id, deviceHash: hash } },
    include: { submission: { select: { enrollmentId: true } } },
  });
  if (known && known.submission.enrollmentId !== enrollmentId) return "DEVICE_IN_USE";
  if (known) {
    await prisma.codingSubmissionDevice.update({ where: { id: known.id }, data: { lastSeenAt: now } });
    return "OK";
  }

  const own = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
    include: { _count: { select: { devices: true } } },
  });
  try {
    if (!own) {
      if (isPastDeadline(task.deadline)) return "OK"; // nothing to open/claim
      const usual = await lastAssignmentDevices(resolved.studentId, task.id);
      if (usual && !usual.hashes.includes(hash)) return "NOT_USUAL_DEVICE";
      await prisma.codingSubmission.create({
        data: {
          codingTaskId: task.id,
          enrollmentId,
          files: LANGUAGE_META[task.language].starter.map((f) => ({ ...f })),
          devices: { create: { codingTaskId: task.id, deviceHash: hash, userAgent: ua } },
        },
      });
      return "OK";
    }
    if (own._count.devices >= own.maxDevices) {
      await prisma.codingSubmission.update({
        where: { id: own.id },
        data: { otherDeviceAttempts: { increment: 1 } },
      });
      return "OPEN_ELSEWHERE";
    }
    await prisma.codingSubmissionDevice.create({
      data: { submissionId: own.id, codingTaskId: task.id, deviceHash: hash, userAgent: ua },
    });
    return "OK";
  } catch (e) {
    // Lost a race: this computer was just claimed for another student, or
    // this student's workspace was created a moment ago on another computer.
    if (isUniqueViolation(e)) {
      const target = JSON.stringify((e as Prisma.PrismaClientKnownRequestError).meta?.target ?? "");
      return target.includes("device") ? "DEVICE_IN_USE" : "OPEN_ELSEWHERE";
    }
    throw e;
  }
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

// The lecturer's example files, only for languages that can run in the
// browser (anything else is ignored even if stored).
function sampleFilesFor(task: { sampleFiles: unknown; language: CodingLanguageValue }): CodingFile[] {
  if (LANGUAGE_META[task.language].run === "none") return [];
  return readFiles(task.sampleFiles);
}

// The lecturer's images for students (the "assets" folder) — web
// languages only.
export function taskAssetsFor(task: { assetFiles: unknown; language: CodingLanguageValue }): CodingFile[] {
  if (LANGUAGE_META[task.language].run !== "web") return [];
  return readFiles(task.assetFiles);
}

// The example-output page for /code/[token]/output — null when the link is
// unknown, the task is unavailable, or there is no example.
export async function getSampleOutputHtml(token: string): Promise<string | null> {
  const task = await loadTask(token);
  if (!task || taskUnavailable(task)) return null;
  const files = sampleFilesFor(task);
  if (files.length === 0) return null;
  return buildStandaloneOutput(withAssets(files, taskAssetsFor(task)), task.language);
}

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
  // The lecturer added example code — its output is at /code/[token]/output.
  hasSampleOutput: boolean;
  language: CodingLanguageValue;
  deadline: string;
  files: CodingFile[];
  // Other coding assignments this student has already submitted.
  submittedBefore: number;
  // The lecturer's images (read-only, can't be deleted by the student).
  assetNames: string[];
  status: "IN_PROGRESS" | "SUBMITTED";
  locked: boolean; // submitted or past the deadline
  // Locked out for too many paste tries (until the lecturer unlocks).
  lockedOut: boolean;
  pasteAttempts: number;
  lastSavedAt: string | null;
  submittedAt: string | null;
}

export type ResolveOutcome =
  | { ok: true; task: LoadedTask; enrollmentId: string; studentId: string; studentName: string; studentNo: string }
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

  return {
    ok: true,
    task,
    enrollmentId: enrollment.id,
    studentId: student.id,
    studentName: student.fullName,
    studentNo: student.studentNo,
  };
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
  // Coding assignments this student already handed in (any course) — for
  // the welcome "Congratulations" toast.
  const submittedBefore = await prisma.codingSubmission.count({
    where: { status: "SUBMITTED", codingTaskId: { not: task.id }, enrollment: { studentId: resolved.studentId } },
  });
  return {
    submittedBefore,
    studentName: resolved.studentName,
    studentNo: resolved.studentNo,
    instructionTitle: task.instructionTitle,
    instructions: task.instructions,
    imageDataUrl: task.imageDataUrl,
    hasSampleOutput: sampleFilesFor(task).length > 0,
    language: task.language,
    deadline: task.deadline.toISOString(),
    files: submission ? withAssets(readFiles(submission.files), taskAssetsFor(task)) : [],
    assetNames: taskAssetsFor(task).map((f) => f.name),
    status,
    locked: status === "SUBMITTED" || isPastDeadline(task.deadline),
    lockedOut: !!submission?.lockedAt,
    pasteAttempts: submission?.pasteAttempts ?? 0,
    lastSavedAt: submission ? submission.lastSavedAt.toISOString() : null,
    submittedAt: submission?.submittedAt?.toISOString() ?? null,
  };
}
