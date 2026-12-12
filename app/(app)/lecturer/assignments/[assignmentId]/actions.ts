"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { isValidLogoDataUrl } from "@/lib/events";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { zonedLocalToUtc } from "@/lib/events";
import { newCodingToken } from "@/lib/coding-server";
import { LANGUAGE_META, sanitizeAssets, sanitizeFiles, type CodingFile } from "@/lib/coding";
import { Prisma } from "@prisma/client";
import { assessmentSchema, type AssessmentInput } from "./schema";

// The coding-task part of the input, validated server-side: image must be
// a small inline data: URL (same 600KB cap as event logos), the deadline is
// read as campus wall-clock time.
function codingFields(data: AssessmentInput) {
  if (data.imageDataUrl && !isValidLogoDataUrl(data.imageDataUrl)) {
    throw new Error("INVALID_IMAGE");
  }
  const deadline = zonedLocalToUtc(data.deadline, CAMPUS_TIME_ZONE);
  if (!deadline) throw new Error("INVALID_DEADLINE");
  const sample = data.sampleFiles.filter((f) => f.content.trim() !== "");
  let sampleFiles: CodingFile[] | typeof Prisma.DbNull = Prisma.DbNull;
  if (sample.length > 0) {
    if (LANGUAGE_META[data.language].run === "none") throw new Error("INVALID_SAMPLE");
    const clean = sanitizeFiles(sample, data.language);
    if (!clean) throw new Error("INVALID_SAMPLE");
    sampleFiles = clean;
  }
  let assetFiles: CodingFile[] | typeof Prisma.DbNull = Prisma.DbNull;
  if (data.assetFiles.length > 0) {
    if (LANGUAGE_META[data.language].run !== "web") throw new Error("INVALID_ASSETS");
    const clean = sanitizeAssets(data.assetFiles);
    if (!clean) throw new Error("INVALID_ASSETS");
    assetFiles = clean;
  }
  return {
    instructionTitle: data.instructionTitle,
    instructions: data.instructions,
    imageDataUrl: data.imageDataUrl || null,
    sampleFiles,
    assetFiles,
    language: data.language,
    deadline,
    requirePhone: data.requirePhone,
  };
}

// What goes in the audit log — never the (large) image itself.
function auditView(data: AssessmentInput) {
  const base = {
    title: data.title,
    assessmentTypeId: data.assessmentTypeId,
    maximumMarks: data.maximumMarks,
    mode: data.mode,
    examPhase: data.examPhase,
    kind: data.kind,
  };
  if (data.kind !== "CODING") return base;
  return {
    ...base,
    instructionTitle: data.instructionTitle,
    language: data.language,
    deadline: data.deadline,
    requirePhone: data.requirePhone,
    hasImage: !!data.imageDataUrl,
    hasSample: data.sampleFiles.some((f) => f.content.trim() !== ""),
    assetCount: data.assetFiles.length,
  };
}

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

  const coding = data.kind === "CODING" ? codingFields(data) : null;
  if (coding && coding.deadline.getTime() <= Date.now()) {
    throw new Error("DEADLINE_IN_PAST");
  }

  const created = await prisma.assessment.create({
    data: {
      assignmentId,
      assessmentTypeId: data.assessmentTypeId,
      title: data.title,
      maximumMarks: data.maximumMarks,
      mode: data.kind === "CODING" ? "INDIVIDUAL" : data.mode,
      examPhase: data.examPhase,
      kind: data.kind,
      createdBy: user.id,
      ...(coding ? { codingTask: { create: { ...coding, token: newCodingToken() } } } : {}),
    },
  });

  if (coding) {
    await audit({
      userId: user.id,
      action: "CODING_ASSESSMENT_CREATED",
      entity: "Assessment",
      entityId: created.id,
      newValue: auditView(data),
    });
  }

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
  if (data.kind !== assessment.kind) throw new Error("KIND_LOCKED");

  const existingTask =
    data.kind === "CODING"
      ? await prisma.codingTask.findUnique({
          where: { assessmentId },
          include: { _count: { select: { submissions: true } } },
        })
      : null;
  const coding = data.kind === "CODING" ? codingFields(data) : null;
  if (existingTask && coding && existingTask.language !== coding.language && existingTask._count.submissions > 0) {
    throw new Error("LANGUAGE_LOCKED");
  }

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
      mode: data.kind === "CODING" ? "INDIVIDUAL" : data.mode,
      examPhase: data.examPhase,
      ...(coding
        ? {
            codingTask: {
              upsert: {
                create: { ...coding, token: newCodingToken() },
                update: coding,
              },
            },
          }
        : {}),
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
      kind: assessment.kind,
      status: assessment.status,
    },
    newValue: auditView(data),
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
