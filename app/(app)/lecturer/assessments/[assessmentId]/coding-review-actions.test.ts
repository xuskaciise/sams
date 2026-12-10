import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn(), requireAssessmentOwner: vi.fn() }));

import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { getCodingReview, reopenCodingSubmission, resetCodingDevice } from "./coding-review-actions";

describe("coding review", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ id: "lec-user" } as never);
    vi.mocked(requireAssessmentOwner).mockResolvedValue({ user: { id: "lec-user" }, assessment: { id: "a1" } } as never);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue({
      id: "task-1",
      language: "CPP",
      instructionTitle: "Calculator",
      assessment: { assignment: { courseId: "c1", classId: "cl1", semesterId: "s1" } },
    } as never);
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue({
      id: "enr-1",
      student: { fullName: "Amina", studentNo: "CMS001" },
    } as never);
  });

  it("needs results.enter and assessment ownership", async () => {
    vi.mocked(requireAssessmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(getCodingReview("a1", "enr-1")).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("results.enter");
  });

  it("only reviews enrollments in this assessment's course/class/semester", async () => {
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue(null);
    await expect(getCodingReview("a1", "enr-other")).rejects.toThrow("NOT_FOUND");
    expect(prisma.studentCourseEnrollment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "enr-other", courseId: "c1", classId: "cl1", semesterId: "s1" } })
    );
  });

  it("returns the student's files and status", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      status: "SUBMITTED",
      files: [{ name: "main.cpp", content: "int main(){}" }],
      pasteAttempts: 3,
      startedAt: new Date("2026-12-01T08:00:00Z"),
      lastSavedAt: new Date("2026-12-01T09:00:00Z"),
      submittedAt: new Date("2026-12-01T09:00:00Z"),
    } as never);
    const r = await getCodingReview("a1", "enr-1");
    expect(r).toMatchObject({ status: "SUBMITTED", pasteAttempts: 3, language: "CPP", studentNo: "CMS001" });
    expect(r.files).toHaveLength(1);
  });

  it("reports NOT_STARTED when the student never opened it", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
    const r = await getCodingReview("a1", "enr-1");
    expect(r.status).toBe("NOT_STARTED");
    expect(r.files).toEqual([]);
  });

  it("reopen sets a submitted work back to IN_PROGRESS and audits it", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      id: "sub-1",
      status: "SUBMITTED",
      submittedAt: new Date(),
    } as never);
    await reopenCodingSubmission("a1", "enr-1");
    expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { status: "IN_PROGRESS", submittedAt: null },
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_SUBMISSION_REOPENED" }));
  });

  it("reopen refuses work that isn't submitted", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", status: "IN_PROGRESS" } as never);
    await expect(reopenCodingSubmission("a1", "enr-1")).rejects.toThrow("NOT_SUBMITTED");
  });

  it("unlock frees the work from its computer and audits it", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      id: "sub-1",
      deviceHash: "abc",
      otherDeviceAttempts: 2,
    } as never);
    await resetCodingDevice("a1", "enr-1");
    expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { deviceHash: null, otherDeviceAttempts: 0 },
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_DEVICE_UNLOCKED" }));
  });

  it("unlock refuses work that isn't locked, and needs ownership", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", deviceHash: null } as never);
    await expect(resetCodingDevice("a1", "enr-1")).rejects.toThrow("NOT_LOCKED");
    vi.mocked(requireAssessmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(resetCodingDevice("a1", "enr-1")).rejects.toThrow("FORBIDDEN");
  });
});
