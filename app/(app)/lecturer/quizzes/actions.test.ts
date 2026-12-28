import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  lecturerCourseAssignment: { findFirst: vi.fn() },
  quiz: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  quizQuestion: { count: vi.fn(), create: vi.fn(), update: vi.fn(), findFirst: vi.fn(), aggregate: vi.fn(), findMany: vi.fn() },
  quizSession: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  quizPlayer: { count: vi.fn(), findMany: vi.fn() },
  quizAnswer: { count: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const requirePermission = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({ requirePermission: (k: string) => requirePermission(k) }));
const audit = vi.hoisted(() => vi.fn());
vi.mock("@/lib/audit", () => ({ audit: (a: unknown) => audit(a) }));

import { invalidateQuizQuestions, invalidateQuizSession } from "@/lib/quiz-server";
import { advanceQuiz, createQuiz, getHostState, overrideQuizAnswer, saveQuizQuestion, startQuizSession } from "./actions";

const mcq = { type: "MULTIPLE_CHOICE" as const, prompt: "2+2?", timeLimitSec: 20, choices: ["3", "4"], correct: 1 };

describe("lecturer quiz actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermission.mockResolvedValue({ id: "u1" });
    db.quiz.findFirst.mockResolvedValue({ id: "quiz1", title: "Q", totalMarks: 10 });
    db.quizSession.findFirst.mockResolvedValue(null);
  });

  it("creates a quiz only for a course the lecturer teaches that semester", async () => {
    db.lecturerCourseAssignment.findFirst.mockResolvedValueOnce(null);
    await expect(createQuiz({ courseId: "c1", semesterId: "s1", title: "Week 5", totalMarks: 10 })).rejects.toThrow("NOT_FOUND");
    expect(requirePermission).toHaveBeenCalledWith("results.enter");
    expect(db.lecturerCourseAssignment.findFirst.mock.calls[0][0].where).toEqual({
      courseId: "c1",
      semesterId: "s1",
      lecturer: { userId: "u1" },
    });

    db.lecturerCourseAssignment.findFirst.mockResolvedValueOnce({ lecturerId: "lec1" });
    db.quiz.create.mockResolvedValue({ id: "quiz9" });
    expect(await createQuiz({ courseId: "c1", semesterId: "s1", title: "Week 5", totalMarks: 10 })).toEqual({ id: "quiz9" });
    expect(db.quiz.create.mock.calls[0][0].data).toMatchObject({ lecturerId: "lec1", totalMarks: 10, createdById: "u1" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "QUIZ_CREATED" }));
  });

  it("only touches the lecturer's own quiz", async () => {
    db.quiz.findFirst.mockResolvedValue(null);
    await expect(saveQuizQuestion({ quizId: "other", question: mcq })).rejects.toThrow("NOT_FOUND");
    expect(db.quiz.findFirst.mock.calls[0][0].where).toEqual({ id: "other", deletedAt: null, lecturer: { userId: "u1" } });
  });

  it("does not change questions while the quiz is being played", async () => {
    db.quizSession.findFirst.mockResolvedValue({ id: "s1" });
    await expect(saveQuizQuestion({ quizId: "quiz1", question: mcq })).rejects.toThrow("QUIZ_RUNNING");
    expect(db.quizQuestion.create).not.toHaveBeenCalled();
  });

  it("adds a valid question at the end and refuses an invalid one", async () => {
    db.quizQuestion.count.mockResolvedValue(2);
    db.quizQuestion.aggregate.mockResolvedValue({ _max: { order: 4 } });
    await saveQuizQuestion({ quizId: "quiz1", question: mcq });
    expect(db.quizQuestion.create.mock.calls[0][0].data).toMatchObject({
      quizId: "quiz1",
      order: 5,
      options: ["3", "4"],
      answer: { correct: 1 },
    });
    await expect(saveQuizQuestion({ quizId: "quiz1", question: { ...mcq, correct: 9 } })).rejects.toThrow();
  });

  it("needs at least one question to start, and reuses a game already open", async () => {
    db.quizQuestion.count.mockResolvedValue(0);
    await expect(startQuizSession("quiz1")).rejects.toThrow("NO_QUESTIONS");

    db.quizSession.findFirst.mockResolvedValue({ id: "open1" });
    expect(await startQuizSession("quiz1")).toEqual({ sessionId: "open1" });
    expect(db.quizSession.create).not.toHaveBeenCalled();
  });

  it("refuses another lecturer's game", async () => {
    db.quizSession.findFirst.mockResolvedValue(null);
    await expect(getHostState("s-other")).rejects.toThrow("NOT_FOUND");
    expect(db.quizSession.findFirst.mock.calls[0][0].where).toEqual({
      id: "s-other",
      quiz: { deletedAt: null, lecturer: { userId: "u1" } },
    });
  });

  it("moves lobby → first question → reveal → finished", async () => {
    invalidateQuizQuestions("quiz1");
    invalidateQuizSession("s1");
    db.quizQuestion.findMany.mockResolvedValue([{ id: "q1", type: "TRUE_FALSE", prompt: "x", options: [], answer: { correct: true }, timeLimitSec: 20 }]);
    db.quizPlayer.count.mockResolvedValue(3);
    db.quizAnswer.count.mockResolvedValue(0);
    const session = { id: "s1", quizId: "quiz1", status: "LOBBY", currentIndex: -1, questionStartedAt: null, createdAt: new Date() };

    db.quizSession.findFirst.mockResolvedValue(session);
    await advanceQuiz("s1");
    expect(db.quizSession.update.mock.calls[0][0].data).toMatchObject({ status: "QUESTION", currentIndex: 0 });

    invalidateQuizSession("s1");
    db.quizSession.findFirst.mockResolvedValue({ ...session, status: "QUESTION", currentIndex: 0, questionStartedAt: new Date() });
    await advanceQuiz("s1");
    expect(db.quizSession.update.mock.calls[1][0].data).toEqual({ status: "REVEAL" });

    invalidateQuizSession("s1");
    db.quizSession.findFirst.mockResolvedValue({ ...session, status: "REVEAL", currentIndex: 0, questionStartedAt: new Date() });
    await advanceQuiz("s1");
    expect(db.quizSession.update.mock.calls[2][0].data).toMatchObject({ status: "FINISHED" });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "QUIZ_SESSION_ENDED" }));
  });

  it("lets the lecturer mark a typed answer right, recomputing marks, and audits it", async () => {
    db.quizAnswer.findFirst.mockResolvedValue({
      id: "a1",
      fraction: 0,
      timeMs: 5000,
      sessionId: "s1",
      question: { timeLimitSec: 20 },
      session: { quizId: "quiz1", quiz: { totalMarks: 10 } },
    });
    db.quizQuestion.count.mockResolvedValue(4);
    await overrideQuizAnswer({ answerId: "a1", correct: true });
    expect(db.quizAnswer.findFirst.mock.calls[0][0].where).toEqual({
      id: "a1",
      session: { quiz: { deletedAt: null, lecturer: { userId: "u1" } } },
    });
    expect(db.quizAnswer.update.mock.calls[0][0].data).toMatchObject({ fraction: 1, marks: 2.5, overridden: true });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "QUIZ_ANSWER_OVERRIDDEN" }));
  });
});
