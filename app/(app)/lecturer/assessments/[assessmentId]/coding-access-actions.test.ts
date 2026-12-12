import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    student: { findFirst: vi.fn() },
    studentCourseEnrollment: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn(), requireAssessmentOwner: vi.fn(), getUserAccess: vi.fn() }));

import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getUserAccess, requireAssessmentOwner, requirePermission } from "@/lib/auth";
import { addStudentToCodingClass, allowNewComputer, checkStudentAccess } from "./coding-access-actions";

const cls = (id: string) => ({ id, name: id.toUpperCase(), currentSemesterNumber: null });

function setup({
  student = {},
  enrollments = [],
  manage = false,
  isClosed = false,
  requirePhone = false,
}: {
  student?: Record<string, unknown> | null;
  enrollments?: { status: string; classId: string }[];
  manage?: boolean;
  isClosed?: boolean;
  requirePhone?: boolean;
}) {
  vi.mocked(prisma.codingTask.findUnique).mockResolvedValue({
    id: "t1",
    language: "HTML_CSS",
    deadline: new Date(Date.now() + 3600_000),
    requirePhone,
    assessment: { assignment: { courseId: "c1", classId: "cl1", semesterId: "s1", semester: { isClosed } } },
  } as never);
  vi.mocked(prisma.student.findFirst).mockResolvedValue(
    student === null
      ? null
      : ({ id: "st1", studentNo: "138281", fullName: "Amina", isActive: true, phoneNumber: null, classId: "cl1", class: cls("cl1"), ...student } as never)
  );
  vi.mocked(prisma.studentCourseEnrollment.findMany).mockImplementation(((args: { where: { studentId?: string } }) =>
    Promise.resolve(
      args.where.studentId
        ? enrollments.map((e, i) => ({ id: `e${i}`, class: cls(e.classId), ...e }))
        : [{ student: { studentNo: "138218", fullName: "Hodan" } }, { student: { studentNo: "999999", fullName: "Ali" } }]
    )) as never);
  vi.mocked(getUserAccess).mockResolvedValue({ permissions: new Set(manage ? ["enrollments.manage"] : []), roleNames: [] });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requirePermission).mockResolvedValue({ id: "u1" } as never);
  vi.mocked(requireAssessmentOwner).mockResolvedValue({} as never);
  vi.mocked(prisma.studentCourseEnrollment.create).mockResolvedValue({ id: "new" } as never);
  vi.mocked(prisma.studentCourseEnrollment.update).mockResolvedValue({ id: "e0" } as never);
});

describe("checkStudentAccess", () => {
  it("needs results.enter and ownership", async () => {
    vi.mocked(requireAssessmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(checkStudentAccess("a1", "138281")).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("results.enter");
  });

  it("suggests a near-identical ID from this class for a typo", async () => {
    setup({ student: null });
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({
      status: "NOT_FOUND",
      similar: [{ studentNo: "138218", studentName: "Hodan" }],
    });
  });

  it("doesn't reveal a student from outside the class to a plain lecturer", async () => {
    setup({ student: { classId: "cl9", class: cls("cl9") }, enrollments: [{ status: "ACTIVE", classId: "cl9" }] });
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({
      status: "NOT_FOUND",
      studentName: null,
      studentClass: null,
      otherClass: null,
    });
  });

  it("offers the fix only to someone who manages enrollments", async () => {
    setup({});
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({ status: "NOT_ENROLLED", canFix: false });
    setup({ manage: true });
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({ status: "NOT_ENROLLED", canFix: true });
    setup({ manage: true, isClosed: true });
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({ canFix: false });
  });

  it("reports working, missing-phone, inactive and other-class students", async () => {
    const active = [{ status: "ACTIVE", classId: "cl1" }];
    setup({ enrollments: active });
    expect((await checkStudentAccess("a1", "138281")).status).toBe("CAN_OPEN");
    setup({ enrollments: active, requirePhone: true });
    expect((await checkStudentAccess("a1", "138281")).status).toBe("NO_PHONE");
    setup({ student: { isActive: false } });
    expect((await checkStudentAccess("a1", "138281")).status).toBe("INACTIVE");
    setup({ enrollments: [{ status: "ACTIVE", classId: "cl2" }], manage: true });
    expect(await checkStudentAccess("a1", "138281")).toMatchObject({ status: "OTHER_CLASS", otherClass: "CL2", canFix: false });
  });
});

describe("addStudentToCodingClass", () => {
  it("needs enrollments.manage — owning the assessment isn't enough", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(addStudentToCodingClass("a1", "138281")).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("enrollments.manage");
    expect(prisma.studentCourseEnrollment.create).not.toHaveBeenCalled();
  });

  it("enrolls into this assignment's course, class and semester, and audits", async () => {
    setup({ manage: true });
    expect(await addStudentToCodingClass("a1", "138281")).toEqual({ ok: true, studentName: "Amina" });
    expect(prisma.studentCourseEnrollment.create).toHaveBeenCalledWith({
      data: { studentId: "st1", courseId: "c1", classId: "cl1", semesterId: "s1" },
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ENROLLMENT_CREATED" }));
  });

  it("restores a dropped enrollment instead of creating a second one", async () => {
    setup({ manage: true, enrollments: [{ status: "DROPPED", classId: "cl1" }] });
    await addStudentToCodingClass("a1", "138281");
    expect(prisma.studentCourseEnrollment.update).toHaveBeenCalledWith({ where: { id: "e0" }, data: { status: "ACTIVE" } });
    expect(prisma.studentCourseEnrollment.create).not.toHaveBeenCalled();
  });

  it("refuses a closed semester and a student active in another class", async () => {
    setup({ manage: true, isClosed: true });
    expect(await addStudentToCodingClass("a1", "138281")).toEqual({ ok: false, reason: "SEMESTER_CLOSED" });
    setup({ manage: true, enrollments: [{ status: "ACTIVE", classId: "cl2" }] });
    expect(await addStudentToCodingClass("a1", "138281")).toEqual({ ok: false, reason: "NOT_FIXABLE" });
    expect(prisma.studentCourseEnrollment.create).not.toHaveBeenCalled();
  });
});

describe("same computer as the last coding assignment", () => {
  const lastAssignment = {
    devices: [{ deviceHash: "h1", userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120", lastSeenAt: new Date("2026-12-01T10:00:00Z") }],
    codingTask: { assessment: { title: "Lab 2" } },
  };

  it("tells the lecturer which computer a not-yet-started student must use", async () => {
    setup({ enrollments: [{ status: "ACTIVE", classId: "cl1" }] });
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.codingSubmission.findFirst).mockResolvedValue(lastAssignment as never);
    const r = await checkStudentAccess("a1", "138281");
    expect(r.started).toBe(false);
    expect(r.usualDevice).toMatchObject({ label: "Chrome · Windows", assessmentTitle: "Lab 2" });
    expect(prisma.codingSubmission.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { codingTaskId: { not: "t1" }, enrollment: { studentId: "st1" }, devices: { some: {} } },
      })
    );
  });

  it("allowNewComputer creates the empty workspace with no computer, and audits", async () => {
    setup({ enrollments: [{ status: "ACTIVE", classId: "cl1" }] });
    const r = await allowNewComputer("a1", "138281");
    expect(r).toEqual({ ok: true, studentName: "Amina" });
    const data = vi.mocked(prisma.codingSubmission.create).mock.calls[0][0].data as Record<string, unknown>;
    expect(data).toMatchObject({ codingTaskId: "t1", enrollmentId: "e0" });
    expect(data).not.toHaveProperty("devices");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_NEW_COMPUTER_ALLOWED" }));
  });

  it("allowNewComputer refuses someone who can't open it", async () => {
    setup({ enrollments: [] });
    expect(await allowNewComputer("a1", "138281")).toEqual({ ok: false, reason: "NOT_FIXABLE" });
    expect(prisma.codingSubmission.create).not.toHaveBeenCalled();
  });
});
