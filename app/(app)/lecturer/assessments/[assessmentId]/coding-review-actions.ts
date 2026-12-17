"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { isFolderEntry, isPastDeadline, readFiles, withAssets, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { workWarnings, type WorkWarning } from "@/lib/coding-integrity";
import { taskAssetsFor } from "@/lib/coding-server";

export interface CodingReview {
  studentName: string;
  studentNo: string;
  language: CodingLanguageValue;
  instructionTitle: string;
  deadline: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED";
  files: CodingFile[];
  pasteAttempts: number;
  // Signs the student may not have written this themselves.
  warnings: WorkWarning[];
  // Locked after PASTE_LOCK_LIMIT paste tries, until the lecturer unlocks.
  lockedOut: boolean;
  // Live view: the student's open file + cursor line, and when one of their
  // computers last saved/pinged.
  activeFile: string | null;
  cursorLine: number | null;
  lastSeenAt: string | null;
  startedAt: string | null;
  lastSavedAt: string | null;
  submittedAt: string | null;
  // For the mark box inside Review.
  assessmentStatus: "DRAFT" | "PUBLISHED" | "CLOSED";
  maximumMarks: number;
  result: {
    resultId: string;
    status: "DRAFT" | "PUBLISHED";
    mark: number | null;
    attendanceStatus: "PRESENT" | "ABSENT" | "EXEMPT";
    updatedAt: string;
  } | null;
}

// Same gate as entering marks: results.enter + effective owner of the
// assessment. The enrollment must belong to this assessment's own
// course+class+semester (the lookup IS the scope check).
async function scopedTask(assessmentId: string, enrollmentId: string) {
  await requirePermission("results.enter");
  const { user, assessment } = await requireAssessmentOwner(assessmentId);
  const task = await prisma.codingTask.findUnique({
    where: { assessmentId },
    include: { assessment: { include: { assignment: true } } },
  });
  if (!task) throw new Error("NOT_FOUND");
  const a = task.assessment.assignment;
  const enrollment = await prisma.studentCourseEnrollment.findFirst({
    where: { id: enrollmentId, courseId: a.courseId, classId: a.classId, semesterId: a.semesterId },
    include: { student: true },
  });
  if (!enrollment) throw new Error("NOT_FOUND");
  return { user, assessment, task, enrollment };
}

export async function getCodingReview(assessmentId: string, enrollmentId: string): Promise<CodingReview> {
  const { task, enrollment } = await scopedTask(assessmentId, enrollmentId);
  const [submission, result] = await Promise.all([
    prisma.codingSubmission.findUnique({
      where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
      include: {
        devices: { select: { lastSeenAt: true, deviceHash: true }, orderBy: { lastSeenAt: "desc" } },
      },
    }),
    prisma.assessmentResult.findUnique({
      where: { assessmentId_enrollmentId: { assessmentId, enrollmentId } },
    }),
  ]);
  const sharing = submission?.devices.length
    ? await prisma.codingSubmissionDevice.findMany({
        where: {
          codingTaskId: task.id,
          submissionId: { not: submission.id },
          deviceHash: { in: submission.devices.map((d) => d.deviceHash) },
        },
        select: { submission: { select: { enrollment: { select: { student: { select: { fullName: true } } } } } } },
      })
    : [];
  return {
    warnings: submission
      ? workWarnings({
          files: readFiles(submission.files),
          language: task.language,
          startedAt: submission.startedAt,
          endedAt: submission.submittedAt ?? submission.lastSavedAt,
          pasteAttempts: submission.pasteAttempts,
          lockedOut: !!submission.lockedAt,
          fastChars: submission.fastChars,
          awayCount: submission.awayCount,
          awaySeconds: submission.awaySeconds,
          deviceCount: submission.devices.length,
          sharedWith: [...new Set(sharing.map((d) => d.submission.enrollment.student.fullName))],
        })
      : [],
    studentName: enrollment.student.fullName,
    studentNo: enrollment.student.studentNo,
    language: task.language,
    instructionTitle: task.instructionTitle,
    deadline: task.deadline.toISOString(),
    status: submission?.status ?? "NOT_STARTED",
    files: submission ? withAssets(readFiles(submission.files), taskAssetsFor(task)).filter((f) => !isFolderEntry(f.name)) : [],
    pasteAttempts: submission?.pasteAttempts ?? 0,
    lockedOut: !!submission?.lockedAt,
    activeFile: submission?.activeFile ?? null,
    cursorLine: submission?.cursorLine ?? null,
    lastSeenAt: submission?.devices?.[0]?.lastSeenAt.toISOString() ?? null,
    startedAt: submission?.startedAt.toISOString() ?? null,
    lastSavedAt: submission?.lastSavedAt.toISOString() ?? null,
    submittedAt: submission?.submittedAt?.toISOString() ?? null,
    assessmentStatus: task.assessment.status,
    maximumMarks: Number(task.assessment.maximumMarks),
    result: result
      ? {
          resultId: result.id,
          status: result.status,
          mark: result.mark === null ? null : Number(result.mark),
          attendanceStatus: result.attendanceStatus,
          updatedAt: result.updatedAt.toISOString(),
        }
      : null,
  };
}

// Lets a student who already pressed Submit keep editing again (still
// bounded by the deadline). Audited.
export async function reopenCodingSubmission(assessmentId: string, enrollmentId: string) {
  const { user, task, enrollment } = await scopedTask(assessmentId, enrollmentId);
  const submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
  });
  if (!submission || submission.status !== "SUBMITTED") throw new Error("NOT_SUBMITTED");
  // Past the deadline the student still couldn't edit, and the work would
  // just lose its "submitted" state — the lecturer must extend it first.
  if (isPastDeadline(task.deadline)) throw new Error("REOPEN_DEADLINE_PASSED");
  await prisma.codingSubmission.update({
    where: { id: submission.id },
    data: { status: "IN_PROGRESS", submittedAt: null },
  });
  await audit({
    userId: user.id,
    action: "CODING_SUBMISSION_REOPENED",
    entity: "CodingSubmission",
    entityId: submission.id,
    oldValue: { status: "SUBMITTED", submittedAt: submission.submittedAt },
    newValue: { status: "IN_PROGRESS", studentNo: enrollment.student.studentNo },
  });
  revalidatePath(`/lecturer/assessments/${assessmentId}`);
  revalidatePath(`/lecturer/assessments/${assessmentId}/students`);
}

function revalidateCoding(assessmentId: string) {
  revalidatePath(`/lecturer/assessments/${assessmentId}`);
  revalidatePath(`/lecturer/assessments/${assessmentId}/students`);
}

async function scopedSubmission(assessmentId: string, enrollmentId: string) {
  const ctx = await scopedTask(assessmentId, enrollmentId);
  const submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: ctx.task.id, enrollmentId } },
    include: { devices: true },
  });
  return { ...ctx, submission };
}

// Unlocks a student whose editor was locked for trying to paste
// PASTE_LOCK_LIMIT times: clears the lock and resets the paste count, so they
// get a fresh set of warnings. Their work is untouched. Audited.
export async function unlockPasteLock(assessmentId: string, enrollmentId: string) {
  const { user, enrollment, submission } = await scopedSubmission(assessmentId, enrollmentId);
  if (!submission || !submission.lockedAt) throw new Error("NOT_LOCKED");
  await prisma.codingSubmission.update({
    where: { id: submission.id },
    data: { lockedAt: null, pasteAttempts: 0 },
  });
  await audit({
    userId: user.id,
    action: "CODING_PASTE_LOCK_CLEARED",
    entity: "CodingSubmission",
    entityId: submission.id,
    oldValue: { lockedAt: submission.lockedAt, pasteAttempts: submission.pasteAttempts },
    newValue: { lockedAt: null, pasteAttempts: 0, studentNo: enrollment.student.studentNo },
  });
  revalidateCoding(assessmentId);
}

