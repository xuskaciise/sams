import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSessionContext } from "@/lib/auth";
import { memberStanding, remainingAmount, toCents } from "@/lib/finance";
import type { FinanceStanding } from "@/lib/finance";

export interface FinanceAccess {
  userId: string;
  // finance.groups.manage — a class lecturer: create groups, pick leaders.
  canManage: boolean;
  // finance.leader — a student leading at least potentially a group.
  isLeaderRole: boolean;
}

// Both finance permissions are OWN-scoped: holding a key only lets you
// reach the entry point; which groups you can touch is decided by
// groupAccessWhere below (creator or leader), never by the key alone.
export async function getFinanceAccess(): Promise<FinanceAccess | null> {
  const ctx = await getSessionContext();
  if (!ctx) return null;
  const canManage = ctx.permissions.has("finance.groups.manage");
  const isLeaderRole = ctx.permissions.has("finance.leader");
  if (!canManage && !isLeaderRole) return null;
  return { userId: ctx.user.id, canManage, isLeaderRole };
}

export async function requireFinanceAccess(): Promise<FinanceAccess> {
  const ctx = await getSessionContext();
  if (!ctx) throw new Error("UNAUTHENTICATED");
  const access = await getFinanceAccess();
  if (!access) throw new Error("FORBIDDEN");
  return access;
}

// "My groups": ones I created as a lecturer, or ones where I'm the leader
// (my student profile is the group's leader).
export function groupAccessWhere(userId: string): Prisma.FinanceGroupWhereInput {
  return {
    OR: [{ createdById: userId }, { leader: { userId } }],
  };
}

const num = (d: { toString(): string } | null | undefined): number =>
  d == null ? 0 : Number(d.toString());

export interface GroupSummary {
  id: string;
  name: string;
  className: string;
  leaderName: string;
  leaderStudentNo: string;
  memberCount: number;
  collectionCount: number;
  expected: number;
  collected: number;
  outstanding: number;
  isCreator: boolean;
}

export interface ClassOption {
  id: string;
  name: string;
}

export interface FinanceListData {
  groups: GroupSummary[];
  // Lecturers: the classes they teach (to create groups in). Empty for
  // student leaders.
  classes: ClassOption[];
  canManage: boolean;
}

// Total expected for a group = sum over its collections of
// (collection.amount x current member count); collected = sum of payments.
function summarize(g: {
  members: { studentId: string }[];
  collections: { amount: Prisma.Decimal; payments: { amount: Prisma.Decimal }[] }[];
}) {
  let expectedC = 0;
  let collectedC = 0;
  for (const c of g.collections) {
    expectedC += toCents(num(c.amount)) * g.members.length;
    for (const p of c.payments) collectedC += toCents(num(p.amount));
  }
  return {
    expected: expectedC / 100,
    collected: collectedC / 100,
    outstanding: Math.max(0, expectedC - collectedC) / 100,
  };
}

export async function getFinanceListData(
  access: FinanceAccess
): Promise<FinanceListData> {
  const [groups, assigned] = await Promise.all([
    prisma.financeGroup.findMany({
      where: { isActive: true, ...groupAccessWhere(access.userId) },
      orderBy: { createdAt: "desc" },
      include: {
        class: { select: { name: true } },
        leader: { select: { fullName: true, studentNo: true } },
        members: { select: { studentId: true } },
        collections: {
          select: { amount: true, payments: { select: { amount: true } } },
        },
      },
    }),
    access.canManage
      ? prisma.lecturerCourseAssignment.findMany({
          where: { lecturer: { userId: access.userId }, class: { deletedAt: null } },
          select: { class: { select: { id: true, name: true } } },
        })
      : Promise.resolve([]),
  ]);

  const classMap = new Map<string, ClassOption>();
  for (const a of assigned) classMap.set(a.class.id, a.class);

  return {
    canManage: access.canManage,
    classes: [...classMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      className: g.class.name,
      leaderName: g.leader.fullName,
      leaderStudentNo: g.leader.studentNo,
      memberCount: g.members.length,
      collectionCount: g.collections.length,
      ...summarize(g),
      isCreator: g.createdById === access.userId,
    })),
  };
}

export interface MemberRow {
  studentId: string;
  studentNo: string;
  fullName: string;
  isLeader: boolean;
}

export interface PaymentRow {
  id: string;
  studentId: string;
  studentNo: string;
  studentName: string;
  amount: number;
  method: string;
  reference: string | null;
  note: string | null;
  paidAt: string; // ISO
}

export interface CollectionMemberStatus {
  studentId: string;
  studentNo: string;
  fullName: string;
  paid: number;
  remaining: number;
  standing: FinanceStanding;
  lastPaidAt: string | null;
}

export interface CollectionDetail {
  id: string;
  title: string;
  purpose: string | null;
  amount: number;
  dueDate: string | null; // yyyy-mm-dd
  status: "OPEN" | "CLOSED";
  expected: number;
  collected: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  overdueCount: number;
  members: CollectionMemberStatus[];
  payments: PaymentRow[];
}

export interface GroupDetailData {
  id: string;
  name: string;
  classId: string;
  className: string;
  leaderStudentId: string;
  leaderName: string;
  isCreator: boolean;
  members: MemberRow[];
  collections: CollectionDetail[];
  // Class students that could be the leader (lecturer editing the group).
  classStudents: { id: string; studentNo: string; fullName: string }[];
}

// Null when the group doesn't exist OR isn't the caller's — never leaks
// the existence of someone else's group.
export async function getGroupDetail(
  access: FinanceAccess,
  groupId: string
): Promise<GroupDetailData | null> {
  const g = await prisma.financeGroup.findFirst({
    where: { id: groupId, isActive: true, ...groupAccessWhere(access.userId) },
    include: {
      class: { select: { name: true } },
      leader: { select: { fullName: true } },
      members: {
        include: { student: { select: { studentNo: true, fullName: true } } },
        orderBy: { student: { fullName: "asc" } },
      },
      collections: {
        orderBy: { createdAt: "desc" },
        include: {
          payments: {
            orderBy: { paidAt: "desc" },
            include: { student: { select: { studentNo: true, fullName: true } } },
          },
        },
      },
    },
  });
  if (!g) return null;

  const isCreator = g.createdById === access.userId;
  const now = new Date();

  const members: MemberRow[] = g.members.map((m) => ({
    studentId: m.studentId,
    studentNo: m.student.studentNo,
    fullName: m.student.fullName,
    isLeader: m.studentId === g.leaderStudentId,
  }));

  const collections: CollectionDetail[] = g.collections.map((c) => {
    const amount = num(c.amount);
    const paidBy = new Map<string, { cents: number; last: Date | null }>();
    for (const p of c.payments) {
      const cur = paidBy.get(p.studentId) ?? { cents: 0, last: null };
      cur.cents += toCents(num(p.amount));
      if (!cur.last || p.paidAt > cur.last) cur.last = p.paidAt;
      paidBy.set(p.studentId, cur);
    }
    const counts = { PAID: 0, PARTIAL: 0, UNPAID: 0, OVERDUE: 0 };
    let collectedC = 0;
    const memberStatuses: CollectionMemberStatus[] = g.members.map((m) => {
      const paid = (paidBy.get(m.studentId)?.cents ?? 0) / 100;
      const standing = memberStanding({ due: amount, paid, dueDate: c.dueDate, now });
      counts[standing]++;
      collectedC += toCents(paid);
      return {
        studentId: m.studentId,
        studentNo: m.student.studentNo,
        fullName: m.student.fullName,
        paid,
        remaining: remainingAmount(amount, paid),
        standing,
        lastPaidAt: paidBy.get(m.studentId)?.last?.toISOString() ?? null,
      };
    });
    // Anyone who still owes comes first (overdue, then unpaid, partial).
    const order: Record<FinanceStanding, number> = {
      OVERDUE: 0,
      UNPAID: 1,
      PARTIAL: 2,
      PAID: 3,
    };
    memberStatuses.sort(
      (a, b) =>
        order[a.standing] - order[b.standing] || a.fullName.localeCompare(b.fullName)
    );
    return {
      id: c.id,
      title: c.title,
      purpose: c.purpose,
      amount,
      dueDate: c.dueDate ? c.dueDate.toISOString().slice(0, 10) : null,
      status: c.status,
      expected: (toCents(amount) * g.members.length) / 100,
      collected: collectedC / 100,
      paidCount: counts.PAID,
      partialCount: counts.PARTIAL,
      unpaidCount: counts.UNPAID,
      overdueCount: counts.OVERDUE,
      members: memberStatuses,
      payments: c.payments.map((p) => ({
        id: p.id,
        studentId: p.studentId,
        studentNo: p.student.studentNo,
        studentName: p.student.fullName,
        amount: num(p.amount),
        method: p.method,
        reference: p.reference,
        note: p.note,
        paidAt: p.paidAt.toISOString(),
      })),
    };
  });

  const classStudents =
    isCreator && access.canManage
      ? await prisma.student.findMany({
          where: { classId: g.classId, isActive: true },
          orderBy: { fullName: "asc" },
          select: { id: true, studentNo: true, fullName: true },
        })
      : [];

  return {
    id: g.id,
    name: g.name,
    classId: g.classId,
    className: g.class.name,
    leaderStudentId: g.leaderStudentId,
    leaderName: g.leader.fullName,
    isCreator,
    members,
    collections,
    classStudents,
  };
}
