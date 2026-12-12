import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    lecturerCourseAssignment: { findUniqueOrThrow: vi.fn() },
    assessment: { create: vi.fn(), update: vi.fn() },
    codingTask: { findUnique: vi.fn() },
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
  kind: "NORMAL" as const,
  instructionTitle: "",
  instructions: "",
  imageDataUrl: "",
  sampleFiles: [],
  assetFiles: [],
  language: "HTML_CSS_JS" as const,
  deadline: "",
  requirePhone: false,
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
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "DRAFT" },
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
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "PUBLISHED", mode: "INDIVIDUAL", maximumMarks: 50 },
    } as never);
    vi.mocked(prisma.assessmentResult.aggregate).mockResolvedValue({ _max: { mark: 40 } } as never);
    await updateAssessment("a1", input);
    expect(prisma.assessment.update).toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "ASSESSMENT_UPDATED" }));
  });

  it("refuses to drop max marks below an existing mark on a PUBLISHED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "PUBLISHED", mode: "INDIVIDUAL" },
    } as never);
    vi.mocked(prisma.assessmentResult.aggregate).mockResolvedValue({ _max: { mark: 45 } } as never);
    await expect(updateAssessment("a1", { ...input, maximumMarks: 40 })).rejects.toThrow("MAX_BELOW_EXISTING_MARK");
    expect(prisma.assessment.update).not.toHaveBeenCalled();
  });

  it("refuses to change mode on a PUBLISHED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "PUBLISHED", mode: "GROUP" },
    } as never);
    await expect(updateAssessment("a1", input)).rejects.toThrow("MODE_LOCKED");
  });

  it("still refuses to edit or delete a CLOSED assessment", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "CLOSED" },
    } as never);
    await expect(updateAssessment("a1", input)).rejects.toThrow("NOT_EDITABLE");
    await expect(deleteAssessment("a1")).rejects.toThrow("NOT_EDITABLE");
    expect(prisma.assessment.update).not.toHaveBeenCalled();
  });

  it("soft-deletes a PUBLISHED assessment and audits how many results it hid", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "PUBLISHED", title: "Quiz" },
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

describe("coding assessments", () => {
  const coding = {
    ...input,
    kind: "CODING" as const,
    instructionTitle: "Portfolio page",
    instructions: "Build a page with a header",
    language: "HTML_CSS_JS" as const,
    deadline: "2099-01-01T23:59",
    requirePhone: true,
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ id: "user-1" } as never);
    vi.mocked(prisma.lecturerCourseAssignment.findUniqueOrThrow).mockResolvedValue({
      lecturer: { userId: "user-1" },
      semester: { isClosed: false },
    } as never);
    vi.mocked(prisma.assessment.create).mockResolvedValue({ id: "a-new" } as never);
  });

  it("creates the coding task with a link token, forced INDIVIDUAL, and audits without the image", async () => {
    await createAssessment("assign-1", { ...coding, mode: "INDIVIDUAL" });
    const data = vi.mocked(prisma.assessment.create).mock.calls[0][0].data as Record<string, unknown> & {
      codingTask: { create: Record<string, unknown> };
    };
    expect(data.kind).toBe("CODING");
    expect(data.mode).toBe("INDIVIDUAL");
    expect(data.codingTask.create).toMatchObject({
      instructionTitle: "Portfolio page",
      language: "HTML_CSS_JS",
      requirePhone: true,
      imageDataUrl: null,
    });
    expect(typeof data.codingTask.create.token).toBe("string");
    expect(data.codingTask.create.deadline).toBeInstanceOf(Date);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CODING_ASSESSMENT_CREATED", newValue: expect.objectContaining({ hasImage: false }) })
    );
  });

  it("stores the lecturer's example code (blank files dropped) and audits only that one exists", async () => {
    await createAssessment("assign-1", {
      ...coding,
      sampleFiles: [
        { name: "index.html", content: "<h1>Done</h1>" },
        { name: "style.css", content: "   " },
      ],
    });
    const data = vi.mocked(prisma.assessment.create).mock.calls[0][0].data as { codingTask: { create: Record<string, unknown> } };
    expect(data.codingTask.create.sampleFiles).toEqual([{ name: "index.html", content: "<h1>Done</h1>" }]);
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ newValue: expect.objectContaining({ hasSample: true }) })
    );
  });

  it("rejects example code with a bad file type, or for a language that can't run", async () => {
    await expect(
      createAssessment("assign-1", { ...coding, sampleFiles: [{ name: "main.py", content: "print(1)" }] })
    ).rejects.toThrow("INVALID_SAMPLE");
    await expect(
      createAssessment("assign-1", { ...coding, language: "PYTHON", sampleFiles: [{ name: "main.py", content: "print(1)" }] })
    ).rejects.toThrow("INVALID_SAMPLE");
  });

  it("requires instructions and rejects GROUP mode for coding", async () => {
    await expect(createAssessment("assign-1", { ...coding, instructions: "" })).rejects.toThrow();
    await expect(createAssessment("assign-1", { ...coding, mode: "GROUP" })).rejects.toThrow();
  });

  it("rejects a deadline in the past and a non-image upload", async () => {
    await expect(createAssessment("assign-1", { ...coding, deadline: "2001-01-01T10:00" })).rejects.toThrow("DEADLINE_IN_PAST");
    await expect(
      createAssessment("assign-1", { ...coding, imageDataUrl: "data:text/html;base64,PHNjcmlwdD4=" })
    ).rejects.toThrow("INVALID_IMAGE");
  });

  it("can't switch kind on edit, and locks the language once students started", async () => {
    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "NORMAL", assignmentId: "assign-1", status: "DRAFT" },
    } as never);
    await expect(updateAssessment("a1", coding)).rejects.toThrow("KIND_LOCKED");

    vi.mocked(requireAssessmentOwner).mockResolvedValue({
      assessment: { id: "a1", kind: "CODING", assignmentId: "assign-1", status: "DRAFT" },
    } as never);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue({
      language: "CPP",
      _count: { submissions: 2 },
    } as never);
    await expect(updateAssessment("a1", coding)).rejects.toThrow("LANGUAGE_LOCKED");
  });
});
