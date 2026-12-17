import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { phoneLast4 } from "@/lib/result-links";
import { LANGUAGE_META, buildStandaloneOutput, isPastDeadline, readFiles, withAssets, type CodingFile, type CodingLanguageValue } from "@/lib/coding";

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

function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// Records which computers/phones a student has used for this task (shown
// in the lecturer's monitor, and "last seen" drives the LIVE badge) and
// creates the student's workspace with starter files on first open (before
// the deadline). It NEVER blocks: any device may open any student's work,
// and one student may use any number of devices. A device already recorded
// for another student is simply not recorded again (a device row is unique
// per task).
export async function bindCodingDevice(
  resolved: Extract<ResolveOutcome, { ok: true }>,
  hash: string,
  userAgent: string | null = null
): Promise<void> {
  const { task, enrollmentId } = resolved;
  const ua = userAgent?.slice(0, 300) ?? null;
  const subKey = { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } };

  let own = await prisma.codingSubmission.findUnique({ where: subKey, select: { id: true } });
  if (!own) {
    if (isPastDeadline(task.deadline)) return; // nothing to open
    try {
      own = await prisma.codingSubmission.create({
        data: {
          codingTaskId: task.id,
          enrollmentId,
          files: LANGUAGE_META[task.language].starter.map((f) => ({ ...f })),
        },
        select: { id: true },
      });
    } catch (e) {
      // Created a moment ago from another device.
      if (!isUniqueViolation(e)) throw e;
      own = await prisma.codingSubmission.findUnique({ where: subKey, select: { id: true } });
      if (!own) return;
    }
  }

  const known = await prisma.codingSubmissionDevice.findUnique({
    where: { submissionId_deviceHash: { submissionId: own.id, deviceHash: hash } },
    select: { id: true },
  });
  if (known) {
    await prisma.codingSubmissionDevice.update({ where: { id: known.id }, data: { lastSeenAt: new Date() } });
    return;
  }
  try {
    await prisma.codingSubmissionDevice.create({
      data: { submissionId: own.id, codingTaskId: task.id, deviceHash: hash, userAgent: ua },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e; // recorded a moment ago — fine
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
  // Earlier coding assignments in this same course, with PUBLISHED marks
  // only (a draft mark is never fetched).
  previousWork: { title: string; mark: number | null; maximum: number }[];
  // The lecturer asks for phone digits before showing marks on the public
  // results page, but this task opens with the ID alone — so no marks here.
  marksHidden: boolean;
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
  // Earlier coding work in this course (handed in, or already marked) — for
  // the small welcome card.
  const published = { enrollmentId: resolved.enrollmentId, status: "PUBLISHED" as const };
  const a = task.assessment.assignment;
  const [earlier, phoneLink] = await Promise.all([
    prisma.codingSubmission.findMany({
      where: {
        enrollmentId: resolved.enrollmentId,
        codingTaskId: { not: task.id },
        codingTask: { assessment: { deletedAt: null } },
        OR: [{ status: "SUBMITTED" }, { codingTask: { assessment: { results: { some: published } } } }],
      },
      orderBy: { startedAt: "desc" },
      select: {
        codingTask: {
          select: {
            assessment: {
              select: { title: true, maximumMarks: true, results: { where: published, select: { mark: true } } },
            },
          },
        },
      },
    }),
    task.requirePhone
      ? null
      : prisma.courseResultLink.findFirst({
          where: { lecturerId: a.lecturerId, courseId: a.courseId, semesterId: a.semesterId, requirePhone: true },
          select: { id: true },
        }),
  ]);
  const marksHidden = !!phoneLink;
  return {
    marksHidden,
    previousWork: earlier.map(({ codingTask: { assessment } }) => {
      const mark = marksHidden ? null : (assessment.results[0]?.mark ?? null);
      return {
        title: assessment.title,
        mark: mark === null ? null : Number(mark),
        maximum: Number(assessment.maximumMarks),
      };
    }),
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
