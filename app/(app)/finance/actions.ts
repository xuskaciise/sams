"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { toCents, remainingAmount } from "@/lib/finance";
import {
  financeGroupCreateSchema,
  type FinanceGroupCreateInput,
  financeGroupUpdateSchema,
  type FinanceGroupUpdateInput,
  financeCollectionSchema,
  type FinanceCollectionInput,
  financePaymentSchema,
  type FinancePaymentInput,
} from "./schema";
import { requireFinanceAccess, groupAccessWhere, type FinanceAccess } from "./queries";

function revalidateFinance(groupId?: string) {
  revalidatePath("/finance");
  if (groupId) revalidatePath(`/finance/${groupId}`);
}

// A lecturer may only create groups in a class they actually teach.
async function requireTaughtClass(access: FinanceAccess, classId: string) {
  if (!access.canManage) throw new Error("FORBIDDEN");
  const assignment = await prisma.lecturerCourseAssignment.findFirst({
    where: {
      classId,
      lecturer: { userId: access.userId },
      class: { deletedAt: null },
    },
    select: { classId: true },
  });
  if (!assignment) throw new Error("CLASS_NOT_TAUGHT");
}

// Group the caller may operate on (creator lecturer OR leader student).
async function requireGroup(access: FinanceAccess, groupId: string) {
  const group = await prisma.financeGroup.findFirst({
    where: { id: groupId, isActive: true, ...groupAccessWhere(access.userId) },
  });
  if (!group) throw new Error("GROUP_NOT_FOUND");
  return group;
}

// Only the lecturer who created the group may rename it / change its leader.
async function requireGroupCreator(access: FinanceAccess, groupId: string) {
  const group = await requireGroup(access, groupId);
  if (!access.canManage || group.createdById !== access.userId) {
    throw new Error("FORBIDDEN");
  }
  return group;
}

// ---- Lecturer: groups -------------------------------------------------

export async function getLeaderCandidates(classId: string) {
  const access = await requireFinanceAccess();
  await requireTaughtClass(access, classId);
  return prisma.student.findMany({
    where: { classId, isActive: true },
    orderBy: { fullName: "asc" },
    select: { id: true, studentNo: true, fullName: true },
  });
}

export async function createFinanceGroup(input: FinanceGroupCreateInput) {
  const access = await requireFinanceAccess();
  const data = financeGroupCreateSchema.parse(input);
  await requireTaughtClass(access, data.classId);

  const leader = await prisma.student.findFirst({
    where: { id: data.leaderStudentId, classId: data.classId, isActive: true },
    select: { id: true, userId: true },
  });
  if (!leader) throw new Error("LEADER_NOT_IN_CLASS");

  const dup = await prisma.financeGroup.findUnique({
    where: { classId_name: { classId: data.classId, name: data.name } },
    select: { id: true },
  });
  if (dup) throw new Error("GROUP_NAME_TAKEN");

  // The leader is a member too (they contribute like everyone else).
  const group = await prisma.financeGroup.create({
    data: {
      name: data.name,
      classId: data.classId,
      createdById: access.userId,
      leaderStudentId: leader.id,
      members: { create: { studentId: leader.id } },
    },
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_GROUP_CREATED",
    entity: "FinanceGroup",
    entityId: group.id,
    newValue: {
      name: group.name,
      classId: group.classId,
      leaderStudentId: group.leaderStudentId,
    },
  });
  revalidateFinance();
  return { id: group.id, leaderHasAccount: !!leader.userId };
}

export async function updateFinanceGroup(input: FinanceGroupUpdateInput) {
  const access = await requireFinanceAccess();
  const data = financeGroupUpdateSchema.parse(input);
  const group = await requireGroupCreator(access, data.id);

  const leader = await prisma.student.findFirst({
    where: { id: data.leaderStudentId, classId: group.classId, isActive: true },
    select: { id: true },
  });
  if (!leader) throw new Error("LEADER_NOT_IN_CLASS");

  if (data.name !== group.name) {
    const dup = await prisma.financeGroup.findUnique({
      where: { classId_name: { classId: group.classId, name: data.name } },
      select: { id: true },
    });
    if (dup) throw new Error("GROUP_NAME_TAKEN");
  }

  await prisma.$transaction(async (tx) => {
    await tx.financeGroup.update({
      where: { id: group.id },
      data: { name: data.name, leaderStudentId: leader.id },
    });
    // The new leader must be a member of their own group.
    await tx.financeGroupMember.upsert({
      where: { groupId_studentId: { groupId: group.id, studentId: leader.id } },
      create: { groupId: group.id, studentId: leader.id },
      update: {},
    });
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_GROUP_UPDATED",
    entity: "FinanceGroup",
    entityId: group.id,
    oldValue: { name: group.name, leaderStudentId: group.leaderStudentId },
    newValue: { name: data.name, leaderStudentId: leader.id },
  });
  revalidateFinance(group.id);
}

// Deactivate (soft) — only while no money has been recorded, so a group
// with real payment history can never vanish.
export async function deleteFinanceGroup(groupId: string) {
  const access = await requireFinanceAccess();
  const group = await requireGroupCreator(access, groupId);
  const payments = await prisma.financePayment.count({
    where: { collection: { groupId: group.id } },
  });
  if (payments > 0) throw new Error("GROUP_HAS_PAYMENTS");
  await prisma.financeGroup.update({
    where: { id: group.id },
    data: { isActive: false, name: `${group.name} (deleted ${group.id.slice(0, 6)})` },
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_GROUP_DELETED",
    entity: "FinanceGroup",
    entityId: group.id,
    oldValue: { name: group.name },
  });
  revalidateFinance();
}

// ---- Members (lecturer creator or leader) ----------------------------

export async function searchGroupCandidates(groupId: string, query: string) {
  const access = await requireFinanceAccess();
  const group = await requireGroup(access, groupId);
  const q = query.trim();
  return prisma.student.findMany({
    where: {
      classId: group.classId,
      isActive: true,
      financeMemberships: { none: { groupId: group.id } },
      ...(q
        ? {
            OR: [
              { studentNo: { contains: q, mode: "insensitive" } },
              { fullName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { fullName: "asc" },
    take: 30,
    select: { id: true, studentNo: true, fullName: true },
  });
}

export async function addGroupMembers(groupId: string, studentIds: string[]) {
  const access = await requireFinanceAccess();
  const group = await requireGroup(access, groupId);
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return;
  // Only students of the group's own class — never trust the client's ids.
  const valid = await prisma.student.findMany({
    where: { id: { in: ids }, classId: group.classId, isActive: true },
    select: { id: true },
  });
  await prisma.financeGroupMember.createMany({
    data: valid.map((s) => ({ groupId: group.id, studentId: s.id })),
    skipDuplicates: true,
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_MEMBERS_ADDED",
    entity: "FinanceGroup",
    entityId: group.id,
    newValue: { studentIds: valid.map((s) => s.id) },
  });
  revalidateFinance(group.id);
}

export async function removeGroupMember(groupId: string, studentId: string) {
  const access = await requireFinanceAccess();
  const group = await requireGroup(access, groupId);
  if (studentId === group.leaderStudentId) throw new Error("CANNOT_REMOVE_LEADER");
  const payments = await prisma.financePayment.count({
    where: { studentId, collection: { groupId: group.id } },
  });
  if (payments > 0) throw new Error("MEMBER_HAS_PAYMENTS");
  await prisma.financeGroupMember.deleteMany({
    where: { groupId: group.id, studentId },
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_MEMBER_REMOVED",
    entity: "FinanceGroup",
    entityId: group.id,
    oldValue: { studentId },
  });
  revalidateFinance(group.id);
}

// ---- Collections ------------------------------------------------------

export async function createCollection(input: FinanceCollectionInput) {
  const access = await requireFinanceAccess();
  const data = financeCollectionSchema.parse(input);
  const group = await requireGroup(access, data.groupId);
  const created = await prisma.financeCollection.create({
    data: {
      groupId: group.id,
      title: data.title,
      purpose: data.purpose || null,
      amount: data.amount,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      createdById: access.userId,
    },
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_COLLECTION_CREATED",
    entity: "FinanceCollection",
    entityId: created.id,
    newValue: { groupId: group.id, title: data.title, amount: data.amount },
  });
  revalidateFinance(group.id);
  return { id: created.id };
}

export async function setCollectionStatus(
  collectionId: string,
  status: "OPEN" | "CLOSED"
) {
  const access = await requireFinanceAccess();
  const collection = await prisma.financeCollection.findFirst({
    where: { id: collectionId, group: groupAccessWhere(access.userId) },
  });
  if (!collection) throw new Error("COLLECTION_NOT_FOUND");
  await prisma.financeCollection.update({
    where: { id: collection.id },
    data: { status },
  });
  await audit({
    userId: access.userId,
    action: status === "CLOSED" ? "FINANCE_COLLECTION_CLOSED" : "FINANCE_COLLECTION_REOPENED",
    entity: "FinanceCollection",
    entityId: collection.id,
  });
  revalidateFinance(collection.groupId);
}

// ---- Payments ---------------------------------------------------------

export async function recordPayment(input: FinancePaymentInput) {
  const access = await requireFinanceAccess();
  const data = financePaymentSchema.parse(input);

  const collection = await prisma.financeCollection.findFirst({
    where: { id: data.collectionId, group: groupAccessWhere(access.userId) },
    include: { group: { select: { id: true } } },
  });
  if (!collection) throw new Error("COLLECTION_NOT_FOUND");
  if (collection.status !== "OPEN") throw new Error("COLLECTION_CLOSED");

  // The payer must currently be a member of the group.
  const member = await prisma.financeGroupMember.findUnique({
    where: {
      groupId_studentId: { groupId: collection.groupId, studentId: data.studentId },
    },
    select: { id: true },
  });
  if (!member) throw new Error("NOT_A_MEMBER");

  // Re-derive what's still owed server-side; reject overpayment.
  const agg = await prisma.financePayment.aggregate({
    where: { collectionId: collection.id, studentId: data.studentId },
    _sum: { amount: true },
  });
  const paid = Number(agg._sum.amount?.toString() ?? 0);
  const due = Number(collection.amount.toString());
  const remaining = remainingAmount(due, paid);
  if (toCents(data.amount) > toCents(remaining)) throw new Error("OVERPAYMENT");

  const payment = await prisma.financePayment.create({
    data: {
      collectionId: collection.id,
      studentId: data.studentId,
      amount: data.amount,
      method: data.method,
      reference: data.reference || null,
      note: data.note || null,
      paidAt: data.paidAt ? new Date(data.paidAt) : new Date(),
      recordedById: access.userId,
    },
  });
  await audit({
    userId: access.userId,
    action: "FINANCE_PAYMENT_RECORDED",
    entity: "FinancePayment",
    entityId: payment.id,
    newValue: {
      collectionId: collection.id,
      studentId: data.studentId,
      amount: data.amount,
      method: data.method,
    },
  });
  revalidateFinance(collection.groupId);
}

export async function deletePayment(paymentId: string) {
  const access = await requireFinanceAccess();
  const payment = await prisma.financePayment.findFirst({
    where: { id: paymentId, collection: { group: groupAccessWhere(access.userId) } },
    include: { collection: { select: { groupId: true, status: true } } },
  });
  if (!payment) throw new Error("PAYMENT_NOT_FOUND");
  if (payment.collection.status !== "OPEN") throw new Error("COLLECTION_CLOSED");
  await prisma.financePayment.delete({ where: { id: payment.id } });
  await audit({
    userId: access.userId,
    action: "FINANCE_PAYMENT_DELETED",
    entity: "FinancePayment",
    entityId: payment.id,
    oldValue: {
      collectionId: payment.collectionId,
      studentId: payment.studentId,
      amount: Number(payment.amount.toString()),
      method: payment.method,
    },
  });
  revalidateFinance(payment.collection.groupId);
}
