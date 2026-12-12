"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getUserAccess, requireAssessmentOwner, requirePermission } from "@/lib/auth";
import { formatClassLabel } from "@/lib/class-label";
import { LANGUAGE_META, isPastDeadline, similarIds } from "@/lib/coding";
import { lastAssignmentDevices } from "@/lib/coding-server";
import { phoneLast4 } from "@/lib/result-links";
import { getActiveEnrollments } from "./queries";

// Why a student ID can (or can't) open this coding assignment.
export type AccessStatus =
  | "CAN_OPEN"
  | "NO_PHONE" // phone check is on, but the student has no phone on file
  | "INACTIVE"
  | "NOT_ENROLLED" // not on this course here — addable
  | "DROPPED" // was dropped from this course here — restorable
  | "OTHER_CLASS" // actively takes this course in another class
  | "NOT_FOUND"; // unknown ID (or someone this lecturer may not look up)

export interface AccessCheck {
  studentNo: string;
  status: AccessStatus;
  studentName: string | null;
  studentClass: string | null;
  // The class where they take the course (OTHER_CLASS only).
  otherClass: string | null;
  requirePhone: boolean;
  // May THIS user add/restore the enrollment (enrollments.manage)?
  canFix: boolean;
  // Students of this class with an almost identical ID — likely typos.
  similar: { studentNo: string; studentName: string }[];
  // CAN_OPEN but not started yet: the computer they must start on (the one
  // from their last coding assignment), or null when any computer works.
  usualDevice: { label: string; lastSeenAt: string; assessmentTitle: string } | null;
  // Already has a workspace for this assignment (opened at least once).
  started: boolean;
}

async function loadContext(assessmentId: string, rawStudentNo: string) {
  const studentNo = String(rawStudentNo ?? "").trim().slice(0, 40);
  if (!studentNo) throw new Error("NOT_FOUND");
  const task = await prisma.codingTask.findUnique({
    where: { assessmentId },
    include: { assessment: { include: { assignment: { include: { semester: true } } } } },
  });
  if (!task) throw new Error("NOT_FOUND");
  const assignment = task.assessment.assignment;
  const student = await prisma.student.findFirst({
    where: { studentNo: { equals: studentNo, mode: "insensitive" } },
    include: { class: true },
  });
  // Every enrollment of theirs on this course this semester, in any class.
  const enrollments = student
    ? await prisma.studentCourseEnrollment.findMany({
        where: { studentId: student.id, courseId: assignment.courseId, semesterId: assignment.semesterId },
        include: { class: true },
      })
    : [];
  return { studentNo, task, assignment, student, enrollments };
}

type Ctx = Awaited<ReturnType<typeof loadContext>>;

function statusOf({ task, assignment, student, enrollments }: Ctx): AccessStatus {
  if (!student) return "NOT_FOUND";
  const active = enrollments.find((e) => e.status === "ACTIVE");
  if (active?.classId === assignment.classId) {
    return task.requirePhone && !phoneLast4(student.phoneNumber) ? "NO_PHONE" : "CAN_OPEN";
  }
  if (active) return "OTHER_CLASS";
  if (!student.isActive) return "INACTIVE";
  if (enrollments.some((e) => e.status === "DROPPED" && e.classId === assignment.classId)) return "DROPPED";
  return "NOT_ENROLLED";
}

// "Student can't get in?" — explains the generic message the student sees.
// Same gate as marks. Someone with no tie to this class is reported as
// NOT_FOUND unless the user manages enrollments, so a lecturer can't use
// this to look up students outside their class.
export async function checkStudentAccess(assessmentId: string, studentNo: string): Promise<AccessCheck> {
  const user = await requirePermission("results.enter");
  await requireAssessmentOwner(assessmentId);
  const ctx = await loadContext(assessmentId, studentNo);
  const { assignment, student, enrollments } = ctx;

  const canManage = (await getUserAccess(user.id)).permissions.has("enrollments.manage");
  const tied =
    !!student &&
    (student.classId === assignment.classId || enrollments.some((e) => e.classId === assignment.classId));
  const visible = !!student && (tied || canManage);
  const status = visible ? statusOf(ctx) : "NOT_FOUND";

  let similar: AccessCheck["similar"] = [];
  if (status === "NOT_FOUND") {
    const roster = (await getActiveEnrollments(assignment)).map((e) => e.student);
    const byNo = new Map(roster.map((s) => [s.studentNo, s.fullName]));
    similar = similarIds(ctx.studentNo, [...byNo.keys()]).map((no) => ({ studentNo: no, studentName: byNo.get(no)! }));
  }
  const other = enrollments.find((e) => e.status === "ACTIVE");
  let usualDevice: AccessCheck["usualDevice"] = null;
  let started = false;
  if (status === "CAN_OPEN" && student) {
    const mine = enrollments.find((e) => e.status === "ACTIVE" && e.classId === assignment.classId)!;
    started = !!(await prisma.codingSubmission.findUnique({
      where: { codingTaskId_enrollmentId: { codingTaskId: ctx.task.id, enrollmentId: mine.id } },
      select: { id: true },
    }));
    if (!started) {
      const usual = await lastAssignmentDevices(student.id, ctx.task.id);
      if (usual) usualDevice = { label: usual.label, lastSeenAt: usual.lastSeenAt.toISOString(), assessmentTitle: usual.assessmentTitle };
    }
  }
  return {
    usualDevice,
    started,
    studentNo: visible ? student.studentNo : ctx.studentNo,
    status,
    studentName: visible ? student.fullName : null,
    studentClass: visible ? formatClassLabel(student.class) : null,
    otherClass: status === "OTHER_CLASS" && other ? formatClassLabel(other.class) : null,
    requirePhone: ctx.task.requirePhone,
    canFix: canManage && !assignment.semester.isClosed && (status === "NOT_ENROLLED" || status === "DROPPED"),
    similar,
  };
}

export type AddStudentResult =
  | { ok: true; studentName: string }
  | { ok: false; reason: "SEMESTER_CLOSED" | "NOT_FIXABLE" };

// Puts the student on this course in this class (or restores a dropped
// enrollment) so their ID opens the assignment. Enrolling stays an
// enrollments.manage action — owning the assessment is not enough.
export async function addStudentToCodingClass(assessmentId: string, studentNo: string): Promise<AddStudentResult> {
  const user = await requirePermission("enrollments.manage");
  await requireAssessmentOwner(assessmentId);
  const ctx = await loadContext(assessmentId, studentNo);
  const { assignment, student, enrollments } = ctx;
  if (assignment.semester.isClosed) return { ok: false, reason: "SEMESTER_CLOSED" };
  const status = statusOf(ctx);
  if (!student || (status !== "NOT_ENROLLED" && status !== "DROPPED")) return { ok: false, reason: "NOT_FIXABLE" };

  const target = {
    studentId: student.id,
    courseId: assignment.courseId,
    classId: assignment.classId,
    semesterId: assignment.semesterId,
  };
  const dropped = enrollments.find((e) => e.status === "DROPPED" && e.classId === assignment.classId);
  let enrollmentId: string;
  try {
    enrollmentId = dropped
      ? (await prisma.studentCourseEnrollment.update({ where: { id: dropped.id }, data: { status: "ACTIVE" } })).id
      : (await prisma.studentCourseEnrollment.create({ data: target })).id;
  } catch (e) {
    // Enrolled by someone else a moment ago.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, reason: "NOT_FIXABLE" };
    throw e;
  }
  await audit({
    userId: user.id,
    action: dropped ? "ENROLLMENT_RESTORED" : "ENROLLMENT_CREATED",
    entity: "StudentCourseEnrollment",
    entityId: enrollmentId,
    newValue: { ...target, studentNo: student.studentNo, via: "coding-access", assessmentId },
  });
  revalidatePath(`/lecturer/assessments/${assessmentId}`);
  revalidatePath(`/lecturer/assessments/${assessmentId}/students`);
  revalidatePath("/admin/students");
  return { ok: true, studentName: student.fullName };
}

export type AllowComputerResult =
  | { ok: true; studentName: string }
  | { ok: false; reason: "NOT_FIXABLE" | "ALREADY_STARTED" | "DEADLINE" };

// Lets a student start this assignment on a NEW computer (normally they
// must use the one from their last coding assignment): creates their empty
// workspace with no computer yet, so the next computer that opens it
// claims it. Once started, use Reset on the monitor instead.
export async function allowNewComputer(assessmentId: string, studentNo: string): Promise<AllowComputerResult> {
  const user = await requirePermission("results.enter");
  await requireAssessmentOwner(assessmentId);
  const ctx = await loadContext(assessmentId, studentNo);
  const { task, assignment, student, enrollments } = ctx;
  if (!student || statusOf(ctx) !== "CAN_OPEN") return { ok: false, reason: "NOT_FIXABLE" };
  if (isPastDeadline(task.deadline)) return { ok: false, reason: "DEADLINE" };
  const mine = enrollments.find((e) => e.status === "ACTIVE" && e.classId === assignment.classId)!;
  try {
    await prisma.codingSubmission.create({
      data: {
        codingTaskId: task.id,
        enrollmentId: mine.id,
        files: LANGUAGE_META[task.language].starter.map((f) => ({ ...f })),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, reason: "ALREADY_STARTED" };
    throw e;
  }
  await audit({
    userId: user.id,
    action: "CODING_NEW_COMPUTER_ALLOWED",
    entity: "CodingTask",
    entityId: task.id,
    newValue: { studentNo: student.studentNo, enrollmentId: mine.id, assessmentId },
  });
  revalidatePath(`/lecturer/assessments/${assessmentId}/students`);
  return { ok: true, studentName: student.fullName };
}
