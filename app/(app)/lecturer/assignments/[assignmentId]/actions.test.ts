import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    lecturerCourseAssignment: { findUniqueOrThrow: vi.fn() },
    assessment: { create: vi.fn(), update: vi.fn() },
    assessmentResult: { aggregate: vi.fn(), count: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(),
  requireAssessmentOwner: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { requirePermission, requireAssessmentOwner } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createAssessment, deleteAssessment, updateAssessment } from "./actions";

const input = {
  title: "Final Exam",
  assessmentTypeId: "type-1",
  maximumMarks: 50,
  mode: "INDIVIDUAL" as const,
  examPhase: "FINAL" as const,
};

describe("assessment examPhase", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ id: "user-1" } as never);
  });

  it("persists examPhase on create", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findUniqueOrThrow).mockResolvedValue({
      lecturer: { userId: "user-1" },
      semester: { isClosed: false },
    } as never);
    await createAssessment("assign-1", input);
    expect(prisma.assessment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ examPhase: "FINAL" }),
    });
  });

  it("rejects an invalid examPhase", async () => {
    await expect(
      createAssessment("assign-1", { ...input, examPhase: "QUIZ" as never })
    ).rejects.toThrow();
    expect(prisma.assessment.create).not.toHaveBeenCalled();
  });

  it("persists examPhase on update of a DRAFT assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "DRAFT" },
    } as never);
    await updateAssessment("a1", input);
    expect(prisma.assessment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ examPhase: "FINAL" }),
      })
    );
  });

  it("lets the owner edit a PUBLISHED assessment and audits it", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "PUBLISHED", mode: "INDIVIDUAL", maximumMarks: 50 },
    } as never);
    vi.mocked(prisma.assessmentResult.aggregate).mockResolvedValue({ _max: { mark: 40 } } as never);
    await updateAssessment("a1", input);
    expect(prisma.assessment.update).toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ASSESSMENT_UPDATED" }));
  });

  it("refuses to drop max marks below an existing mark on a PUBLISHED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "PUBLISHED", mode: "INDIVIDUAL" },
    } as never);
    vi.mocked(prisma.assessmentResult.aggregate).mockResolvedValue({ _max: { mark: 45 } } as never);
    await expect(updateAssessment("a1", { ...input, maximumMarks: 40 })).rejects.toThrow("MAX_BELOW_EXISTING_MARK");
    expect(prisma.assessment.update).not.toHaveBeenCalled();
  });

  it("refuses to change mode on a PUBLISHED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "PUBLISHED", mode: "GROUP" },
    } as never);
    await expect(updateAssessment("a1", input)).rejects.toThrow("MODE_LOCKED");
  });

  it("still refuses to edit or delete a CLOSED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "CLOSED" },
    } as never);
    await expect(updateAssessment("a1", input)).rejects.toThrow("NOT_EDITABLE");
    await expect(deleteAssessment("a1")).rejects.toThrow("NOT_EDITABLE");
    expect(prisma.assessment.update).not.toHaveBeenCalled();
  });

  it("soft-deletes a PUBLISHED assessment and audits how many results it hid", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", assignmentId: "assign-1", status: "PUBLISHED", title: "Quiz" },
    } as never);
    vi.mocked(prisma.assessmentResult.count).mockResolvedValue(7 as never);
    await deleteAssessment("a1");
    expect(prisma.assessment.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { deletedAt: expect.any(Date) },
    });
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ASSESSMENT_DELETED", oldValue: expect.objectContaining({ resultCount: 7 }) })
    );
  });
});
