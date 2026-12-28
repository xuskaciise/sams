import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  assessment: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  assessmentResult: { createMany: vi.fn(), update: vi.fn() },
}));
const db = vi.hoisted(() => ({
  quizSession: { findFirst: vi.fn() },
  lecturerCourseAssignment: { findMany: vi.fn() },
  assessmentType: { findFirst: vi.fn() },
  quizPlayer: { findMany: vi.fn() },
  studentCourseEnrollment: { findMany: vi.fn() },
  assessment: { findMany: vi.fn() },
  $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
}));
vi.mock("@/lib/db", () => ({ prisma: db, BULK_TRANSACTION_OPTIONS: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const requirePermission = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ requirePermission: (k: string) => requirePermission(k) }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audit", () => ({ audit: (a: unknown) => audit(a) }));
const publishAssessment = vi.hoisted(() => vi.fn());
vi.mock("../assessments/[assessmentId]/actions", () => ({ publishAssessment: (id: string) => publishAssessment(id) }));

import { saveQuizToResults } from "./actions";

const quiz = { id: "quiz1", title: "Week 5 quiz", totalMarks: 10, courseId: "c1", semesterId: "s1" };
const finished = { id: "g1", status: "FINISHED", quiz };

describe("saveQuizToResults", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermission.mockResolvedValue({ id: "u1" });
    db.quizSession.findFirst.mockResolvedValue(finished);
    db.lecturerCourseAssignment.findMany.mockResolvedValue([
      { id: "asgA", classId: "clsA", semester: { isClosed: false } },
      { id: "asgB", classId: "clsB", semester: { isClosed: false } },
    ]);
    db.assessmentType.findFirst.mockResolvedValue({ id: "typeQuiz" });
    db.quizPlayer.findMany.mockResolvedValue([
      { studentId: "st1", answers: [{ marks: 4 }, { marks: 4 }] },
      { studentId: "st3", answers: [{ marks: 2 }] },
    ]);
    db.studentCourseEnrollment.findMany.mockResolvedValue([
      { id: "e1", studentId: "st1", classId: "clsA" },
      { id: "e2", studentId: "st2", classId: "clsA" },
      { id: "e3", studentId: "st3", classId: "clsB" },
    ]);
    db.assessment.findMany.mockResolvedValue([]);
    tx.assessment.create.mockImplementation(async ({ data }: { data: { assignmentId: string } }) => ({
      id: `as-${data.assignmentId}`,
    }));
  });

  it("needs the permissions to enter results and create assessments, and only works on the lecturer's own finished game", async () => {
    await saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: false });
    expect(requirePermission).toHaveBeenCalledWith("results.enter");
    expect(requirePermission).toHaveBeenCalledWith("assessment.create");
    expect(requirePermission).not.toHaveBeenCalledWith("assessment.publish");
    expect(db.quizSession.findFirst.mock.calls[0][0].where.quiz).toEqual({ deletedAt: null, lecturer: { userId: "u1" } });
    expect(db.lecturerCourseAssignment.findMany.mock.calls[0][0].where).toEqual({
      courseId: "c1",
      semesterId: "s1",
      lecturer: { userId: "u1" },
    });

    db.quizSession.findFirst.mockResolvedValueOnce({ ...finished, status: "REVEAL" });
    await expect(saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: false })).rejects.toThrow(
      "QUIZ_NOT_FINISHED"
    );
  });

  it("creates one draft Quiz assessment per class: players get their marks, the rest are absent", async () => {
    const out = await saveQuizToResults({ sessionId: "g1", examPhase: "FINAL", publish: false });

    expect(tx.assessment.create).toHaveBeenCalledTimes(2);
    expect(tx.assessment.create.mock.calls[0][0].data).toMatchObject({
      assignmentId: "asgA",
      assessmentTypeId: "typeQuiz",
      title: "Week 5 quiz",
      maximumMarks: 10,
      mode: "INDIVIDUAL",
      examPhase: "FINAL",
      createdBy: "u1",
      quizSessionId: "g1",
    });
    expect(tx.assessment.create.mock.calls[0][0].data.status).toBeUndefined(); // defaults to DRAFT
    expect(tx.assessmentResult.createMany.mock.calls[0][0].data).toEqual([
      { enrollmentId: "e1", mark: 8, attendanceStatus: "PRESENT", assessmentId: "as-asgA", enteredBy: "u1" },
      { enrollmentId: "e2", mark: null, attendanceStatus: "ABSENT", assessmentId: "as-asgA", enteredBy: "u1" },
    ]);
    expect(tx.assessmentResult.createMany.mock.calls[1][0].data).toEqual([
      { enrollmentId: "e3", mark: 2, attendanceStatus: "PRESENT", assessmentId: "as-asgB", enteredBy: "u1" },
    ]);
    expect(out.classes.map((c) => [c.marked, c.absent, c.published])).toEqual([
      [1, 1, false],
      [1, 0, false],
    ]);
    expect(publishAssessment).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "QUIZ_MARKS_SAVED_TO_RESULTS", entityId: "g1" }));
  });

  it("publishes through the normal publish flow when asked", async () => {
    const out = await saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: true });
    expect(requirePermission).toHaveBeenCalledWith("assessment.publish");
    expect(publishAssessment).toHaveBeenCalledWith("as-asgA");
    expect(publishAssessment).toHaveBeenCalledWith("as-asgB");
    expect(out.classes.every((c) => c.published)).toBe(true);
  });

  it("updates a draft saved earlier, but never touches a published one", async () => {
    db.assessment.findMany.mockResolvedValue([
      { id: "oldA", assignmentId: "asgA", status: "DRAFT", results: [{ id: "r1", enrollmentId: "e1" }] },
      { id: "oldB", assignmentId: "asgB", status: "PUBLISHED", results: [{ id: "r3", enrollmentId: "e3" }] },
    ]);
    const out = await saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: false });

    expect(tx.assessment.create).not.toHaveBeenCalled();
    expect(tx.assessmentResult.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: { mark: 8, attendanceStatus: "PRESENT", enteredBy: "u1" },
    });
    expect(tx.assessmentResult.createMany).toHaveBeenCalledTimes(1);
    expect(tx.assessmentResult.createMany.mock.calls[0][0].data).toEqual([
      { enrollmentId: "e2", mark: null, attendanceStatus: "ABSENT", assessmentId: "oldA", enteredBy: "u1" },
    ]);
    expect(tx.assessmentResult.update).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "r3" } }));
    expect(out.skippedPublished).toBe(1);
    expect(out.classes.map((c) => c.assessmentId)).toEqual(["oldA"]);
  });

  it("caps a mark at the quiz total and refuses a closed semester", async () => {
    db.quizPlayer.findMany.mockResolvedValue([{ studentId: "st1", answers: [{ marks: 7 }, { marks: 7 }] }]);
    await saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: false });
    expect(tx.assessmentResult.createMany.mock.calls[0][0].data[0].mark).toBe(10);

    db.lecturerCourseAssignment.findMany.mockResolvedValue([{ id: "asgA", classId: "clsA", semester: { isClosed: true } }]);
    await expect(saveQuizToResults({ sessionId: "g1", examPhase: "MIDTERM", publish: false })).rejects.toThrow(
      "CLOSED_SEMESTER"
    );
  });
});
