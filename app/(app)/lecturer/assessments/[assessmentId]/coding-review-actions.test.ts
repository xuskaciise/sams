import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), update: vi.fn() },
    assessmentResult: { findUnique: vi.fn() },
    codingSubmissionDevice: { findMany: vi.fn() },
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
  reopenCodingSubmission,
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
      fastChars: 0,
      awayCount: 4,
      awaySeconds: 200,
      devices: [{ lastSeenAt: new Date("2026-12-01T09:00:30Z"), deviceHash: "h1" }],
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
    vi.mocked(prisma.codingSubmissionDevice.findMany).mockResolvedValue([
      { submission: { enrollment: { student: { fullName: "Bilan" } } } },
    ] as never);
    const r = await getCodingReview("a1", "enr-1");
    expect(r.warnings.map((w) => w.title)).toEqual(["3 outside paste tries", "Left the editor 4×", "Shared device"]);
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

});
