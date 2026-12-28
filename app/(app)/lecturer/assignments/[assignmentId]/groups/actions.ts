"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission, requireAssignmentOwner } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { newSignupToken } from "@/lib/group-signup";
import { groupSchema, type GroupInput } from "./schema";

const path = (assignmentId: string) => `/lecturer/assignments/${assignmentId}/groups`;

/** The group must belong to this assignment — never trust a bare group id. */
async function ownGroup(assignmentId: string, groupId: string) {
  const group = await prisma.studentGroup.findFirst({ where: { id: groupId, assignmentId } });
  if (!group) throw new Error("NOT_FOUND");
  return group;
}

/** A student may join only if ACTIVE-enrolled in this class/course/semester. */
async function assertEnrolled(
  assignment: { courseId: string; classId: string; semesterId: string },
  studentId: string
) {
  const e = await prisma.studentCourseEnrollment.findFirst({
    where: {
      studentId,
      courseId: assignment.courseId,
      classId: assignment.classId,
      semesterId: assignment.semesterId,
      status: "ACTIVE",
    },
    select: { id: true },
  });
  if (!e) throw new Error("ENROLLMENT_NOT_FOUND");
}

function duplicateName(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function createGroup(assignmentId: string, input: GroupInput) {
  await requirePermission("groups.manage");
  const { user, assignment } = await requireAssignmentOwner(assignmentId);
  const data = groupSchema.parse(input);
  const leaderId = data.leaderStudentId || null;
  if (leaderId) {
    await assertEnrolled(assignment, leaderId);
    const taken = await prisma.groupMember.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: leaderId } },
    });
    if (taken) throw new Error("ALREADY_IN_GROUP");
  }

  let group;
  try {
    group = await prisma.$transaction(async (tx) => {
      const g = await tx.studentGroup.create({
        data: { assignmentId, name: data.name, capacity: data.capacity ?? null, leaderStudentId: leaderId },
      });
      if (leaderId) {
        // The leader is a member too (and can't already be in another group).
        await tx.groupMember.create({ data: { assignmentId, groupId: g.id, studentId: leaderId } });
      }
      return g;
    });
  } catch (error) {
    if (duplicateName(error)) {
      const target = (error as Prisma.PrismaClientKnownRequestError).meta?.target;
      throw new Error(String(target).includes("student") ? "ALREADY_IN_GROUP" : "GROUP_NAME_TAKEN");
    }
    throw error;
  }

  await audit({
    userId: user.id,
    action: "GROUP_CREATED",
    entity: "StudentGroup",
    entityId: group.id,
    newValue: { assignmentId, name: group.name, capacity: group.capacity, leaderStudentId: leaderId },
  });
  revalidatePath(path(assignmentId));
  return { id: group.id };
}

export async function updateGroup(assignmentId: string, groupId: string, input: GroupInput) {
  await requirePermission("groups.manage");
  const { user, assignment } = await requireAssignmentOwner(assignmentId);
  const data = groupSchema.parse(input);
  const before = await ownGroup(assignmentId, groupId);
  const leaderId = data.leaderStudentId || null;

  if (leaderId && leaderId !== before.leaderStudentId) {
    await assertEnrolled(assignment, leaderId);
    const membership = await prisma.groupMember.findUnique({
      where: { assignmentId_studentId: { assignmentId, studentId: leaderId } },
    });
    if (membership && membership.groupId !== groupId) throw new Error("ALREADY_IN_GROUP");
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.studentGroup.update({
        where: { id: groupId },
        data: { name: data.name, capacity: data.capacity ?? null, leaderStudentId: leaderId },
      });
      if (leaderId) {
        const has = await tx.groupMember.findUnique({
          where: { assignmentId_studentId: { assignmentId, studentId: leaderId } },
        });
        if (!has) await tx.groupMember.create({ data: { assignmentId, groupId, studentId: leaderId } });
      }
    });
  } catch (error) {
    if (duplicateName(error)) throw new Error("GROUP_NAME_TAKEN");
    throw error;
  }

  await audit({
    userId: user.id,
    action: "GROUP_UPDATED",
    entity: "StudentGroup",
    entityId: groupId,
    oldValue: { name: before.name, capacity: before.capacity, leaderStudentId: before.leaderStudentId },
    newValue: { name: data.name, capacity: data.capacity ?? null, leaderStudentId: leaderId },
  });
  revalidatePath(path(assignmentId));
}

// Snapshot model: results reference a group by id but store the mark
// independently, so deleting a group never touches saved marks. The only
// risk is losing the ability to see which group a published result came
// from — so once any published result points at this group, block deletion.
export async function deleteGroup(assignmentId: string, groupId: string) {
  await requirePermission("groups.manage");
  const { user } = await requireAssignmentOwner(assignmentId);
  const group = await ownGroup(assignmentId, groupId);

  const publishedResult = await prisma.assessmentResult.findFirst({
    where: { groupId, status: "PUBLISHED" },
  });
  if (publishedResult) {
    throw new Error("HAS_PUBLISHED_RESULTS");
  }

  await prisma.studentGroup.delete({ where: { id: groupId } });
  await audit({
    userId: user.id,
    action: "GROUP_DELETED",
    entity: "StudentGroup",
    entityId: groupId,
    oldValue: { assignmentId, name: group.name },
  });
  revalidatePath(path(assignmentId));
}

export async function addGroupMember(assignmentId: string, groupId: string, studentId: string) {
  await requirePermission("groups.manage");
  const { assignment } = await requireAssignmentOwner(assignmentId);
  await ownGroup(assignmentId, groupId);
  await assertEnrolled(assignment, studentId);

  try {
    await prisma.groupMember.create({
      data: { assignmentId, groupId, studentId },
    });
  } catch (error) {
    if (duplicateName(error)) {
      throw new Error("ALREADY_IN_GROUP");
    }
    throw error;
  }

  revalidatePath(path(assignmentId));
}

// Removing a member never touches already-saved results (snapshot model) —
// no guard needed here, unlike deleting the group itself. A removed leader
// stops being the leader.
export async function removeGroupMember(assignmentId: string, memberId: string) {
  await requirePermission("groups.manage");
  await requireAssignmentOwner(assignmentId);
  const member = await prisma.groupMember.findFirst({ where: { id: memberId, assignmentId } });
  if (!member) throw new Error("NOT_FOUND");

  await prisma.$transaction([
    prisma.groupMember.delete({ where: { id: memberId } }),
    prisma.studentGroup.updateMany({
      where: { id: member.groupId, leaderStudentId: member.studentId },
      data: { leaderStudentId: null },
    }),
  ]);

  revalidatePath(path(assignmentId));
}

// ---------- sign-up link ----------

export async function getOrCreateSignupLink(assignmentId: string) {
  await requirePermission("groups.manage");
  const { user } = await requireAssignmentOwner(assignmentId);
  const existing = await prisma.groupSignupLink.findUnique({ where: { assignmentId } });
  if (existing) return { token: existing.token, isOpen: existing.isOpen };

  const link = await prisma.groupSignupLink.create({
    data: { assignmentId, token: newSignupToken(), createdById: user.id },
  });
  await audit({
    userId: user.id,
    action: "GROUP_SIGNUP_LINK_CREATED",
    entity: "LecturerCourseAssignment",
    entityId: assignmentId,
  });
  revalidatePath(path(assignmentId));
  return { token: link.token, isOpen: link.isOpen };
}

export async function setSignupLinkOpen(assignmentId: string, isOpen: boolean) {
  await requirePermission("groups.manage");
  const { user } = await requireAssignmentOwner(assignmentId);
  const link = await prisma.groupSignupLink.update({ where: { assignmentId }, data: { isOpen: Boolean(isOpen) } });
  await audit({
    userId: user.id,
    action: isOpen ? "GROUP_SIGNUP_LINK_OPENED" : "GROUP_SIGNUP_LINK_CLOSED",
    entity: "LecturerCourseAssignment",
    entityId: assignmentId,
  });
  revalidatePath(path(assignmentId));
  return { token: link.token, isOpen: link.isOpen };
}

export async function regenerateSignupLink(assignmentId: string) {
  await requirePermission("groups.manage");
  const { user } = await requireAssignmentOwner(assignmentId);
  const link = await prisma.groupSignupLink.update({
    where: { assignmentId },
    data: { token: newSignupToken(), isOpen: true },
  });
  await audit({
    userId: user.id,
    action: "GROUP_SIGNUP_LINK_REGENERATED",
    entity: "LecturerCourseAssignment",
    entityId: assignmentId,
  });
  revalidatePath(path(assignmentId));
  return { token: link.token, isOpen: link.isOpen };
}
