import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";

// Group sign-up link (/g/[token]): students of ONE class (one course
// assignment) enter their student ID and pick a group the lecturer made.
// No session — the link + an ACTIVE enrollment in that class is the gate.

export function newSignupToken(): string {
  return randomBytes(18).toString("base64url");
}

export interface SignupGroup {
  id: string;
  name: string;
  capacity: number | null;
  count: number;
  leaderName: string | null;
  members: string[];
}

export interface SignupView {
  courseName: string;
  classLabel: string;
  student: { id: string; name: string; studentNo: string };
  myGroupId: string | null;
  groups: SignupGroup[];
}

export type SignupOutcome =
  | ({ ok: true } & SignupView)
  | { ok: false; reason: "CLOSED" | "NO_MATCH" };

async function linkByToken(token: string) {
  return prisma.groupSignupLink.findUnique({
    where: { token },
    include: { assignment: { include: { course: true, class: true } } },
  });
}

/** The student must be active and ACTIVE-enrolled in this exact class/course/semester. */
async function resolveStudent(
  assignment: { courseId: string; classId: string; semesterId: string },
  studentNo: string
) {
  const enrollment = await prisma.studentCourseEnrollment.findFirst({
    where: {
      courseId: assignment.courseId,
      classId: assignment.classId,
      semesterId: assignment.semesterId,
      status: "ACTIVE",
      student: { studentNo: { equals: studentNo.trim(), mode: "insensitive" }, isActive: true },
    },
    include: { student: true },
  });
  return enrollment?.student ?? null;
}

async function loadGroups(assignmentId: string): Promise<SignupGroup[]> {
  const groups = await prisma.studentGroup.findMany({
    where: { assignmentId },
    include: {
      leader: { select: { fullName: true } },
      members: { include: { student: { select: { fullName: true } } } },
    },
    orderBy: { name: "asc" },
  });
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    capacity: g.capacity,
    count: g.members.length,
    leaderName: g.leader?.fullName ?? null,
    members: g.members.map((m) => m.student.fullName).sort((a, b) => a.localeCompare(b)),
  }));
}

export async function viewSignup(token: string, studentNo: string): Promise<SignupOutcome> {
  const link = await linkByToken(token);
  if (!link || !link.isOpen) return { ok: false, reason: "CLOSED" };
  const student = await resolveStudent(link.assignment, studentNo);
  if (!student) return { ok: false, reason: "NO_MATCH" };

  const [groups, mine] = await Promise.all([
    loadGroups(link.assignmentId),
    prisma.groupMember.findUnique({
      where: { assignmentId_studentId: { assignmentId: link.assignmentId, studentId: student.id } },
      select: { groupId: true },
    }),
  ]);
  return {
    ok: true,
    courseName: link.assignment.course.name,
    classLabel: link.assignment.class.name,
    student: { id: student.id, name: student.fullName, studentNo: student.studentNo },
    myGroupId: mine?.groupId ?? null,
    groups,
  };
}

export type JoinOutcome =
  | SignupOutcome
  | { ok: false; reason: "FULL" | "ALREADY_IN_GROUP" | "GROUP_GONE" };

/**
 * Puts the student into the chosen group. Locks the group row first so two
 * students racing for the last place can't both get it.
 */
export async function joinSignupGroup(token: string, studentNo: string, groupId: string): Promise<JoinOutcome> {
  const link = await linkByToken(token);
  if (!link || !link.isOpen) return { ok: false, reason: "CLOSED" };
  const student = await resolveStudent(link.assignment, studentNo);
  if (!student) return { ok: false, reason: "NO_MATCH" };

  const result = await prisma
    .$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ capacity: number | null }[]>`
        SELECT capacity FROM student_groups
        WHERE id = ${groupId} AND assignment_id = ${link.assignmentId}
        FOR UPDATE`;
      if (locked.length === 0) return "GROUP_GONE" as const;
      const already = await tx.groupMember.findUnique({
        where: { assignmentId_studentId: { assignmentId: link.assignmentId, studentId: student.id } },
      });
      if (already) return "ALREADY_IN_GROUP" as const;
      const cap = locked[0].capacity;
      if (cap != null) {
        const count = await tx.groupMember.count({ where: { groupId } });
        if (count >= cap) return "FULL" as const;
      }
      await tx.groupMember.create({ data: { groupId, studentId: student.id, assignmentId: link.assignmentId } });
      return "OK" as const;
    })
    .catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return "ALREADY_IN_GROUP" as const;
      throw e;
    });

  if (result !== "OK") return { ok: false, reason: result };
  return viewSignup(token, studentNo);
}
