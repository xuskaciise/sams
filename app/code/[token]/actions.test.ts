import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Map([["x-forwarded-for", "10.0.0.1"]])),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingTask: { findUnique: vi.fn() },
    student: { findFirst: vi.fn() },
    studentCourseEnrollment: { findFirst: vi.fn() },
    codingSubmission: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));

import { prisma } from "@/lib/db";
import { openMyWorkspace, saveMyWork, submitMyWork } from "./actions";

const FUTURE = new Date(Date.now() + 3600_000);
const PAST = new Date(Date.now() - 60_000);

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    token: "tok12345",
    instructionTitle: "Portfolio",
    instructions: "Build it",
    imageDataUrl: null,
    language: "HTML_CSS_JS",
    deadline: FUTURE,
    requirePhone: false,
    assessment: {
      title: "Lab 1",
      kind: "CODING",
      status: "DRAFT",
      deletedAt: null,
      assignment: {
        courseId: "c1",
        classId: "cl1",
        semesterId: "s1",
        course: { name: "Web" },
        class: { name: "CMS-A" },
        lecturer: { fullName: "Dr X" },
        semester: { name: "S1", academicYear: { name: "2026" } },
      },
    },
    ...overrides,
  };
}

const files = [{ name: "index.html", content: "<h1>hi</h1>" }];
let ipCounter = 0;

describe("public coding actions", () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    // A fresh IP per test so the in-memory limiters don't carry over.
    const { headers } = await import("next/headers");
    vi.mocked(headers).mockResolvedValue(new Map([["x-forwarded-for", `10.0.0.${++ipCounter}`]]) as never);
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task() as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue({
      id: "stu-1",
      studentNo: "CMS001",
      fullName: "Amina Ali",
      phoneNumber: "+252611234567",
    } as never);
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue({ id: "enr-1" } as never);
  });

  it("opens a new workspace with the language's starter files", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.codingSubmission.upsert).mockResolvedValue({
      status: "IN_PROGRESS",
      files: [{ name: "index.html", content: "x" }],
      lastSavedAt: new Date(),
      submittedAt: null,
    } as never);
    const res = await openMyWorkspace({ token: "tok12345", studentNo: "cms001" });
    expect(res.ok).toBe(true);
    const created = vi.mocked(prisma.codingSubmission.upsert).mock.calls[0][0].create as unknown as { files: { name: string }[] };
    expect(created.files.map((f) => f.name)).toEqual(["index.html", "style.css", "script.js"]);
    // only ACTIVE enrollments in this assessment's own course/class/semester
    expect(prisma.studentCourseEnrollment.findFirst).toHaveBeenCalledWith({
      where: { studentId: "stu-1", courseId: "c1", classId: "cl1", semesterId: "s1", status: "ACTIVE" },
    });
  });

  it("returns one generic NO_MATCH for a student not in the class", async () => {
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue(null);
    const res = await openMyWorkspace({ token: "tok12345", studentNo: "OTHER" });
    expect(res).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("requires the right last 4 phone digits when the task asks for them", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ requirePhone: true }) as never);
    expect(await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", last4: "9999" })).toEqual({
      ok: false,
      reason: "NO_MATCH",
    });
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({
      status: "IN_PROGRESS",
      files,
      lastSavedAt: new Date(),
      submittedAt: null,
    } as never);
    const ok = await openMyWorkspace({ token: "tok12345", studentNo: "CMS001", last4: "4567" });
    expect(ok.ok).toBe(true);
  });

  it("refuses a CLOSED or deleted assessment", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(
      task({ assessment: { ...task().assessment, status: "CLOSED" } }) as never
    );
    expect(await openMyWorkspace({ token: "tok12345", studentNo: "CMS001" })).toEqual({ ok: false, reason: "UNAVAILABLE" });
  });

  it("saves while before the deadline, and paste attempts never go down", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ status: "IN_PROGRESS", pasteAttempts: 7 } as never);
    const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 2 });
    expect(res.ok).toBe(true);
    const arg = vi.mocked(prisma.codingSubmission.upsert).mock.calls[0][0];
    expect(arg.update).toMatchObject({ files, pasteAttempts: 7 });
  });

  it("rejects saving after the deadline — server-side, whatever the browser thinks", async () => {
    vi.mocked(prisma.codingTask.findUnique).mockResolvedValue(task({ deadline: PAST }) as never);
    const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
    expect(res).toEqual({ ok: false, reason: "DEADLINE" });
    expect(prisma.codingSubmission.upsert).not.toHaveBeenCalled();
  });

  it("rejects saving once submitted", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ status: "SUBMITTED", pasteAttempts: 0 } as never);
    const res = await saveMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
    expect(res).toEqual({ ok: false, reason: "SUBMITTED" });
    expect(prisma.codingSubmission.upsert).not.toHaveBeenCalled();
  });

  it("rejects files with a disallowed extension for the language", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue(null);
    const res = await saveMyWork({
      token: "tok12345",
      studentNo: "CMS001",
      files: [{ name: "hack.py", content: "" }],
      pasteAttempts: 0,
    });
    expect(res).toEqual({ ok: false, reason: "INVALID" });
  });

  it("denies a save for someone not in the class", async () => {
    vi.mocked(prisma.studentCourseEnrollment.findFirst).mockResolvedValue(null);
    const res = await saveMyWork({ token: "tok12345", studentNo: "X", files, pasteAttempts: 0 });
    expect(res).toEqual({ ok: false, reason: "DENIED" });
  });

  it("submit marks the work SUBMITTED with a timestamp", async () => {
    vi.mocked(prisma.codingSubmission.findUnique).mockResolvedValue({ status: "IN_PROGRESS", pasteAttempts: 0 } as never);
    const res = await submitMyWork({ token: "tok12345", studentNo: "CMS001", files, pasteAttempts: 0 });
    expect(res.ok).toBe(true);
    const arg = vi.mocked(prisma.codingSubmission.upsert).mock.calls[0][0];
    expect(arg.update).toMatchObject({ status: "SUBMITTED" });
    expect((arg.update as { submittedAt: Date }).submittedAt).toBeInstanceOf(Date);
  });
});
