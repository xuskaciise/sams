"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { assessmentSchema, type AssessmentInput } from "./schema";

export async function createAssessment(
  assignmentId: string,
  input: AssessmentInput
) {
  const user = await requirePermission("assessment.create");
  const data = assessmentSchema.parse(input);

  const assignment = await prisma.lecturerCourseAssignment.findUniqueOrThrow({
    where: { id: assignmentId },
    include: { lecturer: true, semester: true },
  });
  if (assignment.lecturer.userId !== user.id) {
    throw new Error("FORBIDDEN");
  }
  if (assignment.semester.isClosed) {
    throw new Error("CLOSED_SEMESTER");
  }

  await prisma.assessment.create({
    data: {
      assignmentId,
      assessmentTypeId: data.assessmentTypeId,
      title: data.title,
      maximumMarks: data.maximumMarks,
      mode: data.mode,
      examPhase: data.examPhase,
      createdBy: user.id,
    },
  });

  revalidatePath(`/lecturer/assignments/${assignmentId}`);
}

// Editing/deleting is open to the owner for DRAFT *and* PUBLISHED
// assessments (app owner's decision — lecturers fix typos, wrong max
// marks, or a mistakenly created assessment after publishing). CLOSED
// (semester closed) stays immutable. Guards for a PUBLISHED one: mode can't
// change (results were entered under it), and maximumMarks can never drop
// below a mark already given. Delete is a SOFT delete (deletedAt) — result
// rows are kept and the action is audited with how many results it hid.
export async function updateAssessment(
  assessmentId: string,
  input: AssessmentInput
) {
  const user = await requirePermission("assessment.edit");
  const { assessment } = await requireAssessmentOwner(assessmentId);
  if (assessment.status === "CLOSED") {
    throw new Error("NOT_EDITABLE");
  }
  const data = assessmentSchema.parse(input);

  if (assessment.status === "PUBLISHED") {
    if (data.mode !== assessment.mode) throw new Error("MODE_LOCKED");
    const top = await prisma.assessmentResult.aggregate({
      where: { assessmentId, mark: { not: null } },
      _max: { mark: true },
    });
    const highest = top._max.mark === null ? null : Number(top._max.mark);
    if (highest !== null && data.maximumMarks < highest) {
      throw new Error("MAX_BELOW_EXISTING_MARK");
    }
  }

  await prisma.assessment.update({
    where: { id: assessmentId },
    data: {
      assessmentTypeId: data.assessmentTypeId,
      title: data.title,
      maximumMarks: data.maximumMarks,
      mode: data.mode,
      examPhase: data.examPhase,
    },
  });

  await audit({
    userId: user.id,
    action: "ASSESSMENT_UPDATED",
    entity: "Assessment",
    entityId: assessmentId,
    oldValue: {
      title: assessment.title,
      assessmentTypeId: assessment.assessmentTypeId,
      maximumMarks: Number(assessment.maximumMarks),
      mode: assessment.mode,
      examPhase: assessment.examPhase,
      status: assessment.status,
    },
    newValue: data,
  });

  revalidatePath(`/lecturer/assignments/${assessment.assignmentId}`);
}

export async function deleteAssessment(assessmentId: string) {
  const user = await requirePermission("assessment.edit");
  const { assessment } = await requireAssessmentOwner(assessmentId);
  if (assessment.status === "CLOSED") {
    throw new Error("NOT_EDITABLE");
  }

  const resultCount = await prisma.assessmentResult.count({ where: { assessmentId } });

  await prisma.assessment.update({
    where: { id: assessmentId },
    data: { deletedAt: new Date() },
  });

  await audit({
    userId: user.id,
    action: "ASSESSMENT_DELETED",
    entity: "Assessment",
    entityId: assessmentId,
    oldValue: { title: assessment.title, status: assessment.status, resultCount },
  });

  revalidatePath(`/lecturer/assignments/${assessment.assignmentId}`);
}
