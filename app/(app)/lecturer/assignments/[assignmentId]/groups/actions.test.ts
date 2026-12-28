import { describe, it, expect, vi, beforeEach } from "vitest";

const mockUser = { id: "lecturer-user-1" };
const mockAssignment = { id: "assignment-1", courseId: "c1", classId: "cl1", semesterId: "s1" };

vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(),
  requireAssignmentOwner: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

const { MockPrismaClientKnownRequestError } = vi.hoisted(() => {
  class MockPrismaClientKnownRequestError extends Error {
    code: string;
    meta?: { target?: unknown };
    constructor(message: string, code: string, meta?: { target?: unknown }) {
      super(message);
      this.code = code;
      this.meta = meta;
    }
  }
  return { MockPrismaClientKnownRequestError };
});

vi.mock("@prisma/client", () => ({
  Prisma: { PrismaClientKnownRequestError: MockPrismaClientKnownRequestError },
}));

const tx = vi.hoisted(() => ({
  studentGroup: { create: vi.fn(), update: vi.fn() },
  groupMember: { create: vi.fn(), findUnique: vi.fn() },
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    studentGroup: { create: vi.fn(), update: vi.fn(), delete: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    groupMember: { create: vi.fn(), delete: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    assessmentResult: { findFirst: vi.fn() },
    groupSignupLink: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(async (arg: unknown) => (typeof arg === "function" ? arg(tx) : arg)),
  },
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { requireAssignmentOwner, requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  createGroup,
  updateGroup,
  deleteGroup,
  addGroupMember,
  removeGroupMember,
  getOrCreateSignupLink,
  setSignupLinkOpen,
} from "./actions";

describe("groups actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireAssignmentOwner).mockResolvedValue({ user: mockUser, assignment: mockAssignment } as never);
    vi.mocked(prisma.studentGroup.findFirst).mockResolvedValue({
      id: "group-1",
      name: "Group A",
      capacity: null,
      leaderStudentId: null,
    } as never);
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue({ id: "enr-1" } as never);
    tx.studentGroup.create.mockResolvedValue({ id: "group-9", name: "Group C", capacity: null });
  });

  describe("deleteGroup", () => {
    it("blocks deletion when the group has a published result — snapshot model integrity", async () => {
      vi.mocked(prisma.assessmentResult.findFirst).mockResolvedValue({ id: "result-1" } as never);
      await expect(deleteGroup("assignment-1", "group-1")).rejects.toThrow("HAS_PUBLISHED_RESULTS");
      expect(prisma.assessmentResult.findFirst).toHaveBeenCalledWith({
        where: { groupId: "group-1", status: "PUBLISHED" },
      });
      expect(prisma.studentGroup.delete).not.toHaveBeenCalled();
    });

    it("deletes the group when no published result references it", async () => {
      vi.mocked(prisma.assessmentResult.findFirst).mockResolvedValue(null);
      await deleteGroup("assignment-1", "group-1");
      expect(prisma.studentGroup.delete).toHaveBeenCalledWith({ where: { id: "group-1" } });
      expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "GROUP_DELETED" }));
    });

    it("enforces assignment ownership before touching the group", async () => {
      vi.mocked(requireAssignmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
      await expect(deleteGroup("assignment-1", "group-1")).rejects.toThrow("FORBIDDEN");
      expect(prisma.studentGroup.delete).not.toHaveBeenCalled();
    });

    it("refuses a group from another class", async () => {
      vi.mocked(prisma.studentGroup.findFirst).mockResolvedValue(null);
      await expect(deleteGroup("assignment-1", "other-group")).rejects.toThrow("NOT_FOUND");
      expect(prisma.studentGroup.findFirst).toHaveBeenCalledWith({
        where: { id: "other-group", assignmentId: "assignment-1" },
      });
      expect(prisma.studentGroup.delete).not.toHaveBeenCalled();
    });
  });

  describe("removeGroupMember", () => {
    it("removes the member (and their leader role) without touching saved marks", async () => {
      vi.mocked(prisma.groupMember.findFirst).mockResolvedValue({
        id: "member-1",
        groupId: "group-1",
        studentId: "st1",
      } as never);
      await removeGroupMember("assignment-1", "member-1");
      expect(prisma.assessmentResult.findFirst).not.toHaveBeenCalled();
      expect(prisma.groupMember.delete).toHaveBeenCalledWith({ where: { id: "member-1" } });
      expect(prisma.studentGroup.updateMany).toHaveBeenCalledWith({
        where: { id: "group-1", leaderStudentId: "st1" },
        data: { leaderStudentId: null },
      });
    });

    it("refuses a member of another class", async () => {
      vi.mocked(prisma.groupMember.findFirst).mockResolvedValue(null);
      await expect(removeGroupMember("assignment-1", "member-x")).rejects.toThrow("NOT_FOUND");
      expect(prisma.groupMember.delete).not.toHaveBeenCalled();
    });
  });

  describe("addGroupMember", () => {
    it("only adds a student enrolled in this class", async () => {
      vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue(null);
      await expect(addGroupMember("assignment-1", "group-1", "stranger")).rejects.toThrow("ENROLLMENT_NOT_FOUND");
      expect(prisma.groupMember.create).not.toHaveBeenCalled();
    });

    it("translates a unique-constraint violation into ALREADY_IN_GROUP", async () => {
      vi.mocked(prisma.groupMember.create).mockRejectedValue(new MockPrismaClientKnownRequestError("duplicate", "P2002"));
      await expect(addGroupMember("assignment-1", "group-1", "student-1")).rejects.toThrow("ALREADY_IN_GROUP");
    });

    it("re-throws unrelated errors", async () => {
      vi.mocked(prisma.groupMember.create).mockRejectedValue(new Error("connection lost"));
      await expect(addGroupMember("assignment-1", "group-1", "student-1")).rejects.toThrow("connection lost");
    });
  });

  describe("createGroup / updateGroup", () => {
    it("rejects a blank group name", async () => {
      await expect(createGroup("assignment-1", { name: "   " })).rejects.toThrow();
      expect(tx.studentGroup.create).not.toHaveBeenCalled();
    });

    it("saves name and capacity, and makes the leader a member", async () => {
      await createGroup("assignment-1", { name: "  Group C  ", capacity: 5, leaderStudentId: "st1" });
      expect(tx.studentGroup.create).toHaveBeenCalledWith({
        data: { assignmentId: "assignment-1", name: "Group C", capacity: 5, leaderStudentId: "st1" },
      });
      expect(tx.groupMember.create).toHaveBeenCalledWith({
        data: { assignmentId: "assignment-1", groupId: "group-9", studentId: "st1" },
      });
      expect(requirePermission).toHaveBeenCalledWith("groups.manage");
      expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "GROUP_CREATED" }));
    });

    it("refuses a leader who is not in this class or is already in a group", async () => {
      vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValueOnce(null);
      await expect(createGroup("assignment-1", { name: "G", leaderStudentId: "x" })).rejects.toThrow(
        "ENROLLMENT_NOT_FOUND"
      );
      vi.mocked(prisma.groupMember.findUnique).mockResolvedValueOnce({ id: "m", groupId: "other" } as never);
      await expect(createGroup("assignment-1", { name: "G", leaderStudentId: "st1" })).rejects.toThrow(
        "ALREADY_IN_GROUP"
      );
      expect(tx.studentGroup.create).not.toHaveBeenCalled();
    });

    it("reports a duplicate group name", async () => {
      tx.studentGroup.create.mockRejectedValueOnce(
        new MockPrismaClientKnownRequestError("dup", "P2002", { target: ["assignment_id", "name"] })
      );
      await expect(createGroup("assignment-1", { name: "Group A" })).rejects.toThrow("GROUP_NAME_TAKEN");
    });

    it("updates name, capacity and leader of a group in this class", async () => {
      tx.groupMember.findUnique.mockResolvedValue({ id: "m1" });
      await updateGroup("assignment-1", "group-1", { name: "New Name", capacity: null, leaderStudentId: null });
      expect(tx.studentGroup.update).toHaveBeenCalledWith({
        where: { id: "group-1" },
        data: { name: "New Name", capacity: null, leaderStudentId: null },
      });
    });
  });

  describe("sign-up link", () => {
    it("reuses an existing link and creates one only when missing", async () => {
      vi.mocked(prisma.groupSignupLink.findUnique).mockResolvedValueOnce({ token: "tok", isOpen: true } as never);
      expect(await getOrCreateSignupLink("assignment-1")).toEqual({ token: "tok", isOpen: true });
      expect(prisma.groupSignupLink.create).not.toHaveBeenCalled();

      vi.mocked(prisma.groupSignupLink.findUnique).mockResolvedValueOnce(null);
      vi.mocked(prisma.groupSignupLink.create).mockResolvedValue({ token: "new", isOpen: true } as never);
      await getOrCreateSignupLink("assignment-1");
      expect(vi.mocked(prisma.groupSignupLink.create).mock.calls[0][0].data).toMatchObject({
        assignmentId: "assignment-1",
        createdById: "lecturer-user-1",
      });
    });

    it("needs the owner to close the link", async () => {
      vi.mocked(requireAssignmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
      await expect(setSignupLinkOpen("assignment-1", false)).rejects.toThrow("FORBIDDEN");
      expect(prisma.groupSignupLink.update).not.toHaveBeenCalled();
    });
  });
});
