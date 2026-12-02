"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { findStudentByNo, type StudentLookupResult } from "../missed-exams/queries";
import {
  recourseCreateSchema,
  type RecourseCreateInput,
  recourseUpdateSchema,
  type RecourseUpdateInput,
} from "./schema";
import {
  resolveRecourseScope,
  getClassPlannedCourses,
  type PlannedCourseOption,
} from "./queries";

function revalidateAll() {
  revalidatePath("/admin/recourse");
  revalidatePath("/dean/recourse");
}

// Step 1: look a student up by student_no (dean-scoped — a student
// outside the caller's faculty resolves as null, never leaking
// existence).
export async function lookupStudentForRecourse(
  studentNo: string
): Promise<StudentLookupResult | null> {
  const user = await requirePermission("recourse.manage");
  const scope = await resolveRecourseScope(user.id);
  const trimmed = studentNo.trim();
  if (!trimmed) return null;
  return findStudentByNo(trimmed, scope.isDean, scope.departmentIds);
}

// Step 2: once a class is picked, load its planned courses (minus the
// ones this student already has a re-course for in this academic year).
// The class must be inside the caller's scope.
export async function getRecourseCourseOptions(input: {
  classId: string;
  studentId: string;
  academicYearId: string;
  excludeRegistrationId?: string;
}): Promise<PlannedCourseOption[]> {
  const user = await requirePermission("recourse.manage");
  const scope = await resolveRecourseScope(user.id);
  const cls = await prisma.class.findFirst({
    where: { id: input.classId, deletedAt: null, ...scope.classScope },
    select: { id: true },
  });
  if (!cls) return [];
  const [planned, taken] = await Promise.all([
    getClassPlannedCourses(cls.id),
    prisma.recourseRegistration.findMany({
      where: {
        studentId: input.studentId,
        academicYearId: input.academicYearId,
        ...(input.excludeRegistrationId
          ? { id: { not: input.excludeRegistrationId } }
          : {}),
      },
      select: { courseId: true },
    }),
  ]);
  const takenIds = new Set(taken.map((t) => t.courseId));
  return planned.filter((c) => !takenIds.has(c.id));
}

// Validates student/class scope and that the course is really one of the
// class's planned courses — never trusts the client's list.
async function resolveAndValidate(
  userId: string,
  data: { studentId: string; classId: string; courseId: string }
) {
  const scope = await resolveRecourseScope(userId);
  const student = await prisma.student.findFirst({
    where: { id: data.studentId, ...scope.studentScope },
    select: { id: true, studentNo: true },
  });
  if (!student) throw new Error("STUDENT_NOT_FOUND");
  const cls = await prisma.class.findFirst({
    where: { id: data.classId, deletedAt: null, ...scope.classScope },
    select: { id: true },
  });
  if (!cls) throw new Error("CLASS_NOT_FOUND");
  const plan = await prisma.classCoursePlan.findFirst({
    where: { classId: cls.id, courseId: data.courseId, course: { deletedAt: null } },
    select: { id: true },
  });
  if (!plan) throw new Error("COURSE_NOT_IN_CLASS_PLAN");
  return student;
}

export async function createRecourse(input: RecourseCreateInput) {
  const user = await requirePermission("recourse.manage");
  const data = recourseCreateSchema.parse(input);
  await resolveAndValidate(user.id, data);

  const year = await prisma.academicYear.findUnique({
    where: { id: data.academicYearId },
    select: { id: true },
  });
  if (!year) throw new Error("ACADEMIC_YEAR_NOT_FOUND");

  const dup = await prisma.recourseRegistration.findUnique({
    where: {
      studentId_academicYearId_courseId: {
        studentId: data.studentId,
        academicYearId: data.academicYearId,
        courseId: data.courseId,
      },
    },
    select: { id: true },
  });
  if (dup) throw new Error("RECOURSE_ALREADY_REGISTERED");

  const created = await prisma.recourseRegistration.create({
    data: { ...data, recordedById: user.id },
  });
  await audit({
    userId: user.id,
    action: "RECOURSE_CREATED",
    entity: "RecourseRegistration",
    entityId: created.id,
    newValue: {
      studentId: created.studentId,
      academicYearId: created.academicYearId,
      classId: created.classId,
      courseId: created.courseId,
      description: created.description,
    },
  });
  revalidateAll();
}

export async function updateRecourse(input: RecourseUpdateInput) {
  const user = await requirePermission("recourse.manage");
  const data = recourseUpdateSchema.parse(input);
  const scope = await resolveRecourseScope(user.id);

  const existing = await prisma.recourseRegistration.findFirst({
    where: { id: data.id, student: scope.studentScope },
  });
  if (!existing) throw new Error("RECOURSE_NOT_FOUND");
  await resolveAndValidate(user.id, {
    studentId: existing.studentId,
    classId: data.classId,
    courseId: data.courseId,
  });

  if (data.courseId !== existing.courseId) {
    const dup = await prisma.recourseRegistration.findUnique({
      where: {
        studentId_academicYearId_courseId: {
          studentId: existing.studentId,
          academicYearId: existing.academicYearId,
          courseId: data.courseId,
        },
      },
      select: { id: true },
    });
    if (dup) throw new Error("RECOURSE_ALREADY_REGISTERED");
  }

  const updated = await prisma.recourseRegistration.update({
    where: { id: existing.id },
    data: {
      classId: data.classId,
      courseId: data.courseId,
      description: data.description,
    },
  });
  await audit({
    userId: user.id,
    action: "RECOURSE_UPDATED",
    entity: "RecourseRegistration",
    entityId: updated.id,
    oldValue: {
      classId: existing.classId,
      courseId: existing.courseId,
      description: existing.description,
    },
    newValue: {
      classId: updated.classId,
      courseId: updated.courseId,
      description: updated.description,
    },
  });
  revalidateAll();
}

export async function deleteRecourse(id: string) {
  const user = await requirePermission("recourse.manage");
  const scope = await resolveRecourseScope(user.id);
  const existing = await prisma.recourseRegistration.findFirst({
    where: { id, student: scope.studentScope },
  });
  if (!existing) throw new Error("RECOURSE_NOT_FOUND");
  await prisma.recourseRegistration.delete({ where: { id: existing.id } });
  await audit({
    userId: user.id,
    action: "RECOURSE_DELETED",
    entity: "RecourseRegistration",
    entityId: existing.id,
    oldValue: {
      studentId: existing.studentId,
      academicYearId: existing.academicYearId,
      classId: existing.classId,
      courseId: existing.courseId,
      description: existing.description,
    },
  });
  revalidateAll();
}
