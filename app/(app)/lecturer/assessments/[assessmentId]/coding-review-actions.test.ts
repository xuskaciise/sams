import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), update: vi.fn() },
    assessmentResult: { findUnique: vi.fn() },
    codingSubmissionDevice: { deleteMany: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn(), requireAssessmentOwner: vi.fn() }));

import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import {
  getCodingReview,
  removeCodingDevice,
  reopenCodingSubmission,
  resetCodingDevice,
  setCodingMaxDevices,
  unlockPasteLock,
} from "./coding-review-actions";

describe("coding review", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ id: "lec-user" } as never);
    vi.mocked(requireAssessmentOwner).mockResolvedValue({ user: { id: "lec-user" }, assessment: { id: "a1" } } as never);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue({
      id: "task-1",
      language: "CPP",
      deadline: new Date(Date.now() + 3_600_000),
      instructionTitle: "Calculator",
      assessment: { status: "DRAFT", maximumMarks: 20, assignment: { courseId: "c1", classId: "cl1", semesterId: "s1" } },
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
      maxDevices: 1,
      otherDeviceAttempts: 0,
      _count: { devices: 1 },
      devices: [{ lastSeenAt: new Date("2026-12-01T09:00:30Z") }],
      activeFile: "main.cpp",
      cursorLine: 7,
      startedAt: new Date("2026-12-01T08:00:00Z"),
      lastSavedAt: new Date("2026-12-01T09:00:00Z"),
      submittedAt: new Date("2026-12-01T09:00:00Z"),
    } as never);
    vi.mocked(prisma.assessmentResult.findUnique).mockResolvedValue({
      id: "res-1",
      status: "DRAFT",
      mark: 15,
      attendanceStatus: "PRESENT",
      updatedAt: new Date("2026-12-01T10:00:00Z"),
    } as never);
    const r = await getCodingReview("a1", "enr-1");
    expect(r.maximumMarks).toBe(20);
    expect(r.assessmentStatus).toBe("DRAFT");
    expect(r.result).toEqual({
      resultId: "res-1",
      status: "DRAFT",
      mark: 15,
      attendanceStatus: "PRESENT",
      updatedAt: "2026-12-01T10:00:00.000Z",
    });
    expect(r).toMatchObject({
      status: "SUBMITTED",
      pasteAttempts: 3,
      language: "CPP",
      studentNo: "CMS001",
      activeFile: "main.cpp",
      cursorLine: 7,
      lastSeenAt: "2026-12-01T09:00:30.000Z",
    });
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

  it("reopen refuses after the deadline and leaves the work submitted", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue({
      id: "task-1",
      deadline: new Date(Date.now() - 1000),
      assessment: { assignment: { courseId: "c1", classId: "cl1", semesterId: "s1" } },
    } as never);
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", status: "SUBMITTED" } as never);
    await expect(reopenCodingSubmission("a1", "enr-1")).rejects.toThrow("REOPEN_DEADLINE_PASSED");
    expect(prisma.codingSubmission.update).not.toHaveBeenCalled();
  });

  it("reopen refuses work that isn't submitted", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", status: "IN_PROGRESS" } as never);
    await expect(reopenCodingSubmission("a1", "enr-1")).rejects.toThrow("NOT_SUBMITTED");
  });

  it("reset removes every computer, keeps the work, and audits it", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      id: "sub-1",
      otherDeviceAttempts: 2,
      devices: [{ id: "d1" }, { id: "d2" }],
    } as never);
    await resetCodingDevice("a1", "enr-1");
    expect(prisma.codingSubmissionDevice.deleteMany).toHaveBeenCalledWith({ where: { submissionId: "sub-1" } });
    expect(prisma.codingSubmission.update).toHaveBeenCalledWith({ where: { id: "sub-1" }, data: { otherDeviceAttempts: 0 } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_DEVICE_UNLOCKED" }));
  });

  it("unlocks a paste-locked editor and resets the paste count", async () => {
    const lockedAt = new Date();
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      id: "sub-1",
      lockedAt,
      pasteAttempts: 4,
      devices: [],
    } as never);
    await unlockPasteLock("a1", "enr-1");
    expect(prisma.codingSubmission.update).toHaveBeenCalledWith({
      where: { id: "sub-1" },
      data: { lockedAt: null, pasteAttempts: 0 },
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_PASTE_LOCK_CLEARED" }));
  });

  it("unlock refuses an editor that isn't locked, and needs ownership", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", lockedAt: null, devices: [] } as never);
    await expect(unlockPasteLock("a1", "enr-1")).rejects.toThrow("NOT_LOCKED");
    vi.mocked(requireAssessmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(unlockPasteLock("a1", "enr-1")).rejects.toThrow("FORBIDDEN");
  });

  it("reset refuses work with no computers, and needs ownership", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", devices: [] } as never);
    await expect(resetCodingDevice("a1", "enr-1")).rejects.toThrow("NOT_LOCKED");
    vi.mocked(requireAssessmentOwner).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(resetCodingDevice("a1", "enr-1")).rejects.toThrow("FORBIDDEN");
  });

  it("removes one computer — only one that belongs to this student", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      id: "sub-1",
      devices: [{ id: "d1", userAgent: "Chrome" }],
    } as never);
    await expect(removeCodingDevice("a1", "enr-1", "d-other")).rejects.toThrow("NOT_FOUND");
    await removeCodingDevice("a1", "enr-1", "d1");
    expect(prisma.codingSubmissionDevice.delete).toHaveBeenCalledWith({ where: { id: "d1" } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_DEVICE_REMOVED" }));
  });

  it("sets how many computers a student may use (1..5), audited", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ id: "sub-1", maxDevices: 1, devices: [] } as never);
    await setCodingMaxDevices("a1", "enr-1", 2);
    expect(prisma.codingSubmission.update).toHaveBeenCalledWith({ where: { id: "sub-1" }, data: { maxDevices: 2 } });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CODING_MAX_DEVICES_CHANGED", oldValue: { maxDevices: 1 } })
    );
    await expect(setCodingMaxDevices("a1", "enr-1", 0)).rejects.toThrow("INVALID_MAX_DEVICES");
    await expect(setCodingMaxDevices("a1", "enr-1", 6)).rejects.toThrow("INVALID_MAX_DEVICES");
  });

  it("can't set computers for a student who never opened it", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
    await expect(setCodingMaxDevices("a1", "enr-1", 2)).rejects.toThrow("NOT_STARTED");
  });
});
