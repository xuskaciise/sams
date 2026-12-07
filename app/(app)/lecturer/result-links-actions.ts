"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { newResultLinkToken } from "@/lib/result-links";

// Lecturer-managed public "check your marks" links (see lib/result-links.ts).
// Gated on results.enter (the lecturer's own results key) AND on actually
// teaching that course in that semester — the assignment lookup through
// `lecturer: { userId }` IS the ownership check.

const scopeSchema = z.object({ courseId: z.string().min(1), semesterId: z.string().min(1) });

export interface ResultLinkState {
  token: string;
  disabled: boolean;
  requirePhone: boolean;
}

function toState(l: { token: string; revokedAt: Date | null; requirePhone: boolean }): ResultLinkState {
  return { token: l.token, disabled: l.revokedAt !== null, requirePhone: l.requirePhone };
}

async function resolveLecturer(userId: string, courseId: string, semesterId: string) {
  const assignment = await prisma.lecturerCourseAssignment.findFirst({
    where: { courseId, semesterId, lecturer: { userId } },
    select: { lecturerId: true },
  });
  if (!assignment) throw new Error("NOT_FOUND");
  return assignment.lecturerId;
}

export async function getOrCreateResultLink(input: {
  courseId: string;
  semesterId: string;
}): Promise<ResultLinkState> {
  const user = await requirePermission("results.enter");
  const { courseId, semesterId } = scopeSchema.parse(input);
  const lecturerId = await resolveLecturer(user.id, courseId, semesterId);

  const existing = await prisma.courseResultLink.findUnique({
    where: { lecturerId_courseId_semesterId: { lecturerId, courseId, semesterId } },
  });
  if (existing) return toState(existing);

  const created = await prisma.courseResultLink.create({
    data: { token: newResultLinkToken(), lecturerId, courseId, semesterId, createdById: user.id },
  });
  await audit({
    userId: user.id,
    action: "COURSE_RESULT_LINK_CREATED",
    entity: "CourseResultLink",
    entityId: created.id,
    newValue: { courseId, semesterId },
  });
  revalidatePath("/lecturer");
  return toState(created);
}

export async function regenerateResultLink(input: {
  courseId: string;
  semesterId: string;
}): Promise<ResultLinkState> {
  const user = await requirePermission("results.enter");
  const { courseId, semesterId } = scopeSchema.parse(input);
  const lecturerId = await resolveLecturer(user.id, courseId, semesterId);

  const link = await prisma.courseResultLink.update({
    where: { lecturerId_courseId_semesterId: { lecturerId, courseId, semesterId } },
    data: { token: newResultLinkToken(), revokedAt: null },
  });
  await audit({
    userId: user.id,
    action: "COURSE_RESULT_LINK_REGENERATED",
    entity: "CourseResultLink",
    entityId: link.id,
    newValue: { courseId, semesterId },
  });
  revalidatePath("/lecturer");
  return toState(link);
}

export async function setResultLinkEnabled(input: {
  courseId: string;
  semesterId: string;
  enabled: boolean;
}): Promise<ResultLinkState> {
  const user = await requirePermission("results.enter");
  const { courseId, semesterId } = scopeSchema.parse(input);
  const enabled = z.boolean().parse(input.enabled);
  const lecturerId = await resolveLecturer(user.id, courseId, semesterId);

  const link = await prisma.courseResultLink.update({
    where: { lecturerId_courseId_semesterId: { lecturerId, courseId, semesterId } },
    data: { revokedAt: enabled ? null : new Date() },
  });
  await audit({
    userId: user.id,
    action: enabled ? "COURSE_RESULT_LINK_ENABLED" : "COURSE_RESULT_LINK_DISABLED",
    entity: "CourseResultLink",
    entityId: link.id,
    newValue: { courseId, semesterId },
  });
  revalidatePath("/lecturer");
  return toState(link);
}

export async function setResultLinkRequirePhone(input: {
  courseId: string;
  semesterId: string;
  requirePhone: boolean;
}): Promise<ResultLinkState> {
  const user = await requirePermission("results.enter");
  const { courseId, semesterId } = scopeSchema.parse(input);
  const requirePhone = z.boolean().parse(input.requirePhone);
  const lecturerId = await resolveLecturer(user.id, courseId, semesterId);

  const link = await prisma.courseResultLink.update({
    where: { lecturerId_courseId_semesterId: { lecturerId, courseId, semesterId } },
    data: { requirePhone },
  });
  await audit({
    userId: user.id,
    action: "COURSE_RESULT_LINK_PHONE_CHECK_CHANGED",
    entity: "CourseResultLink",
    entityId: link.id,
    newValue: { courseId, semesterId, requirePhone },
  });
  revalidatePath("/lecturer");
  return toState(link);
}
