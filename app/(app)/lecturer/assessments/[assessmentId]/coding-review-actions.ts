"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { readFiles, type CodingFile, type CodingLanguageValue } from "@/lib/coding";

export interface CodingReview {
  studentName: string;
  studentNo: string;
  language: CodingLanguageValue;
  instructionTitle: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED";
  files: CodingFile[];
  pasteAttempts: number;
  // Locked to one computer? And how often another computer tried this ID.
  deviceBound: boolean;
  otherDeviceAttempts: number;
  startedAt: string | null;
  lastSavedAt: string | null;
  submittedAt: string | null;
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
  const submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
  });
  return {
    studentName: enrollment.student.fullName,
    studentNo: enrollment.student.studentNo,
    language: task.language,
    instructionTitle: task.instructionTitle,
    status: submission?.status ?? "NOT_STARTED",
    files: submission ? readFiles(submission.files) : [],
    pasteAttempts: submission?.pasteAttempts ?? 0,
    deviceBound: !!submission?.deviceHash,
    otherDeviceAttempts: submission?.otherDeviceAttempts ?? 0,
    startedAt: submission?.startedAt.toISOString() ?? null,
    lastSavedAt: submission?.lastSavedAt.toISOString() ?? null,
    submittedAt: submission?.submittedAt?.toISOString() ?? null,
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
}

// Frees the student's work from the computer it's locked to (e.g. their
// laptop broke) — the next computer that opens this ID claims it. Audited.
export async function resetCodingDevice(assessmentId: string, enrollmentId: string) {
  const { user, task, enrollment } = await scopedTask(assessmentId, enrollmentId);
  const submission = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: task.id, enrollmentId } },
  });
  if (!submission?.deviceHash) throw new Error("NOT_LOCKED");
  await prisma.codingSubmission.update({
    where: { id: submission.id },
    data: { deviceHash: null, otherDeviceAttempts: 0 },
  });
  await audit({
    userId: user.id,
    action: "CODING_DEVICE_UNLOCKED",
    entity: "CodingSubmission",
    entityId: submission.id,
    oldValue: { otherDeviceAttempts: submission.otherDeviceAttempts },
    newValue: { studentNo: enrollment.student.studentNo },
  });
  revalidatePath(`/lecturer/assessments/${assessmentId}`);
}
