import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  quizPlayer: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), count: vi.fn() },
  quizAnswer: { create: vi.fn(), count: vi.fn(), findUnique: vi.fn(), groupBy: vi.fn() },
  quizQuestion: { findMany: vi.fn() },
  quizSession: { findFirst: vi.fn() },
  student: { findFirst: vi.fn() },
  lecturerCourseAssignment: { findMany: vi.fn() },
  studentCourseEnrollment: { findFirst: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("next/headers", () => ({ headers: async () => new Map([["x-forwarded-for", "1.2.3.4"]]) }));

import { hashPlayerKey, invalidateQuizQuestions } from "@/lib/quiz-server";
import { findMeForQuiz, joinQuiz, submitQuizAnswer } from "./actions";

const KEY = "k".repeat(32);
const question = {
  id: "q1",
  type: "MULTIPLE_CHOICE",
  prompt: "2+2?",
  options: ["3", "4"],
  answer: { correct: 1 },
  timeLimitSec: 20,
};

function playerAt(startedMsAgo: number, extra: Record<string, unknown> = {}) {
  return {
    id: "p1",
    session: {
      id: "s1",
      quizId: "quiz1",
      status: "QUESTION",
      currentIndex: 0,
      questionStartedAt: new Date(Date.now() - startedMsAgo),
      quiz: { totalMarks: 10 },
      ...extra,
    },
  };
}

describe("submitQuizAnswer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateQuizQuestions("quiz1");
    db.quizQuestion.findMany.mockResolvedValue([question, { ...question, id: "q2" }]);
  });

  it("finds the player by the hash of their key, grades on the server and stores marks + points", async () => {
    db.quizPlayer.findFirst.mockResolvedValue(playerAt(2000));
    const res = await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { choice: 1 } });
    expect(res).toEqual({ ok: true });
    expect(db.quizPlayer.findFirst.mock.calls[0][0].where).toEqual({ id: "p1", tokenHash: hashPlayerKey(KEY) });
    const data = db.quizAnswer.create.mock.calls[0][0].data;
    expect(data.fraction).toBe(1);
    expect(data.marks).toBe(5); // 10 marks over 2 questions
    expect(data.points).toBeGreaterThan(900);
  });

  it("gives no marks for a wrong choice", async () => {
    db.quizPlayer.findFirst.mockResolvedValue(playerAt(1000));
    await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { choice: 0 } });
    const data = db.quizAnswer.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ fraction: 0, marks: 0, points: 0 });
  });

  it("refuses answers after the time (plus a short grace), for another question, or from an unknown key", async () => {
    db.quizPlayer.findFirst.mockResolvedValue(playerAt(23_000));
    expect(await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { choice: 1 } })).toEqual({ ok: false, reason: "TOO_LATE" });

    db.quizPlayer.findFirst.mockResolvedValue(playerAt(1000));
    expect(await submitQuizAnswer({ playerId: "p1", key: KEY, index: 1, response: { choice: 1 } })).toEqual({ ok: false, reason: "CLOSED" });

    db.quizPlayer.findFirst.mockResolvedValue(playerAt(1000, { status: "REVEAL" }));
    expect(await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { choice: 1 } })).toEqual({ ok: false, reason: "CLOSED" });

    db.quizPlayer.findFirst.mockResolvedValue(null);
    expect(await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { choice: 1 } })).toEqual({ ok: false, reason: "GONE" });
    expect(db.quizAnswer.create).not.toHaveBeenCalled();
  });

  it("refuses an answer of the wrong kind for the question", async () => {
    db.quizPlayer.findFirst.mockResolvedValue(playerAt(1000));
    expect(await submitQuizAnswer({ playerId: "p1", key: KEY, index: 0, response: { text: "4" } })).toEqual({ ok: false, reason: "INVALID" });
  });
});

describe("joining", () => {
  const session = {
    id: "s1",
    quiz: { lecturerId: "lec1", courseId: "c1", semesterId: "sem1", deletedAt: null, title: "Q", course: { name: "Net" } },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    db.quizSession.findFirst.mockResolvedValue(session);
    db.student.findFirst.mockResolvedValue({ id: "st1", fullName: "Asha Ali", studentNo: "CMS1" });
    db.lecturerCourseAssignment.findMany.mockResolvedValue([{ classId: "cl1", class: { name: "CMS26-A-FT" } }]);
    db.studentCourseEnrollment.findFirst.mockResolvedValue({ classId: "cl1" });
    db.quizPlayer.findUnique.mockResolvedValue(null);
    db.quizPlayer.findMany.mockResolvedValue([{ emoji: "🦁" }]);
  });

  it("only lets in a student ACTIVE in this course, in one of the lecturer's classes", async () => {
    const res = await findMeForQuiz({ pin: "123456", studentNo: "cms1" });
    expect(res).toEqual({ ok: true, name: "Asha Ali", classLabel: expect.stringContaining("CMS26-A-FT"), takenEmojis: ["🦁"] });
    expect(db.lecturerCourseAssignment.findMany.mock.calls[0][0].where).toEqual({ lecturerId: "lec1", courseId: "c1", semesterId: "sem1" });
    expect(db.studentCourseEnrollment.findFirst.mock.calls[0][0].where).toMatchObject({
      studentId: "st1",
      courseId: "c1",
      semesterId: "sem1",
      classId: { in: ["cl1"] },
      status: "ACTIVE",
    });

    db.studentCourseEnrollment.findFirst.mockResolvedValue(null);
    expect(await findMeForQuiz({ pin: "123456", studentNo: "cms1" })).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("says when a student ID has already joined", async () => {
    db.quizPlayer.findUnique.mockResolvedValue({ id: "p1" });
    expect(await findMeForQuiz({ pin: "123456", studentNo: "cms1" })).toEqual({ ok: false, reason: "ALREADY_JOINED" });
  });

  it("stores only the hash of the player's key and refuses an emoji not on the list", async () => {
    db.quizPlayer.create.mockImplementation(({ data }) => ({ id: "p9", ...data }));
    const res = await joinQuiz({ pin: "123456", studentNo: "cms1", emoji: "🦁" });
    if (!res.ok) throw new Error("expected ok");
    const data = db.quizPlayer.create.mock.calls[0][0].data;
    expect(data.tokenHash).toBe(hashPlayerKey(res.key));
    expect(JSON.stringify(data)).not.toContain(res.key);

    expect(await joinQuiz({ pin: "123456", studentNo: "cms1", emoji: "💩" })).toEqual({ ok: false, reason: "INVALID" });
  });

  it("rejects a PIN that is not six digits without a lookup", async () => {
    expect(await findMeForQuiz({ pin: "12ab", studentNo: "x" })).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(db.quizSession.findFirst).not.toHaveBeenCalled();
  });
});
