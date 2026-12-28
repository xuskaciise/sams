import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  groupMember: { findUnique: vi.fn(), count: vi.fn(), create: vi.fn() },
}));
const db = vi.hoisted(() => ({
  groupSignupLink: { findUnique: vi.fn() },
  studentCourseEnrollment: { findFirst: vi.fn() },
  studentGroup: { findMany: vi.fn() },
  groupMember: { findUnique: vi.fn() },
  $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
}));
vi.mock("@/lib/db", () => ({ prisma: db }));

import { joinSignupGroup, viewSignup } from "./group-signup";

const link = {
  assignmentId: "asg1",
  isOpen: true,
  assignment: { courseId: "c1", classId: "cl1", semesterId: "s1", course: { name: "Networks" }, class: { name: "CMS26-A-FT" } },
};

describe("group sign-up", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.groupSignupLink.findUnique.mockResolvedValue(link);
    db.studentCourseEnrollment.findFirst.mockResolvedValue({ student: { id: "st1", fullName: "Asha Ali", studentNo: "CMS2601" } });
    db.studentGroup.findMany.mockResolvedValue([]);
    db.groupMember.findUnique.mockResolvedValue(null);
    tx.groupMember.findUnique.mockResolvedValue(null);
    tx.$queryRaw.mockResolvedValue([{ capacity: 2 }]);
    tx.groupMember.count.mockResolvedValue(1);
  });

  it("only accepts a student ACTIVE-enrolled in this exact class", async () => {
    await viewSignup("tok", " cms2601 ");
    expect(db.studentCourseEnrollment.findFirst.mock.calls[0][0].where).toEqual({
      courseId: "c1",
      classId: "cl1",
      semesterId: "s1",
      status: "ACTIVE",
      student: { studentNo: { equals: "cms2601", mode: "insensitive" }, isActive: true },
    });
    db.studentCourseEnrollment.findFirst.mockResolvedValueOnce(null);
    expect(await viewSignup("tok", "OTHER1")).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("refuses a closed or unknown link", async () => {
    db.groupSignupLink.findUnique.mockResolvedValueOnce({ ...link, isOpen: false });
    expect(await viewSignup("tok", "CMS2601")).toEqual({ ok: false, reason: "CLOSED" });
    db.groupSignupLink.findUnique.mockResolvedValueOnce(null);
    expect(await joinSignupGroup("tok", "CMS2601", "g1")).toEqual({ ok: false, reason: "CLOSED" });
  });

  it("joins a group with space", async () => {
    const out = await joinSignupGroup("tok", "CMS2601", "g1");
    expect(tx.groupMember.create).toHaveBeenCalledWith({ data: { groupId: "g1", studentId: "st1", assignmentId: "asg1" } });
    expect(out.ok).toBe(true);
  });

  it("refuses a full group, a group of another class, and a second group", async () => {
    tx.groupMember.count.mockResolvedValueOnce(2);
    expect(await joinSignupGroup("tok", "CMS2601", "g1")).toEqual({ ok: false, reason: "FULL" });

    tx.$queryRaw.mockResolvedValueOnce([]);
    expect(await joinSignupGroup("tok", "CMS2601", "elsewhere")).toEqual({ ok: false, reason: "GROUP_GONE" });

    tx.groupMember.findUnique.mockResolvedValueOnce({ id: "m1" });
    expect(await joinSignupGroup("tok", "CMS2601", "g1")).toEqual({ ok: false, reason: "ALREADY_IN_GROUP" });

    expect(tx.groupMember.create).not.toHaveBeenCalled();
  });

  it("does not count a group with no limit", async () => {
    tx.$queryRaw.mockResolvedValueOnce([{ capacity: null }]);
    await joinSignupGroup("tok", "CMS2601", "g1");
    expect(tx.groupMember.count).not.toHaveBeenCalled();
    expect(tx.groupMember.create).toHaveBeenCalled();
  });
});
