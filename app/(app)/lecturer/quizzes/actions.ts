"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import {
  MAX_QUESTIONS,
  correctAnswerText,
  marksFor,
  pointsFor,
  questionInputSchema,
  toPlayerQuestion,
  toStorage,
  type PlayerQuestion,
  type QuestionInput,
  type QuestionType,
} from "@/lib/quiz";
import {
  SESSION_MAX_AGE_MS,
  drawPin,
  invalidateQuizQuestions,
  invalidateQuizSession,
  scoreboard,
  sessionView,
  type ScoreRow,
} from "@/lib/quiz-server";

// Lecturer side of live quizzes. Gated on results.enter (the lecturer's
// own key — never ADMIN, security rule 1) AND on owning the quiz: every
// lookup goes through `lecturer: { userId }` (the query IS the check).
// A quiz belongs to one course + semester and covers every class the
// lecturer teaches it to.

const PATH = "/lecturer/quizzes";

const titleSchema = z.string().trim().min(1, "Give the quiz a title").max(150);
const marksSchema = z.coerce.number().min(0.5, "At least 0.5").max(1000);

async function ownQuiz(userId: string, quizId: string) {
  const quiz = await prisma.quiz.findFirst({
    where: { id: z.string().min(1).parse(quizId), deletedAt: null, lecturer: { userId } },
  });
  if (!quiz) throw new Error("NOT_FOUND");
  return quiz;
}

async function ownSession(userId: string, sessionId: string) {
  const session = await prisma.quizSession.findFirst({
    where: { id: z.string().min(1).parse(sessionId), quiz: { deletedAt: null, lecturer: { userId } } },
    include: { quiz: { include: { course: true } } },
  });
  if (!session) throw new Error("NOT_FOUND");
  return session;
}

async function runningSession(quizId: string) {
  return prisma.quizSession.findFirst({
    where: {
      quizId,
      status: { not: "FINISHED" },
      createdAt: { gte: new Date(Date.now() - SESSION_MAX_AGE_MS) },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function assertNotRunning(quizId: string) {
  if (await runningSession(quizId)) throw new Error("QUIZ_RUNNING");
}

// ---------- quizzes ----------

export async function createQuiz(input: {
  courseId: string;
  semesterId: string;
  title: string;
  totalMarks: number;
}): Promise<{ id: string }> {
  const user = await requirePermission("results.enter");
  const data = z
    .object({ courseId: z.string().min(1), semesterId: z.string().min(1), title: titleSchema, totalMarks: marksSchema })
    .parse(input);
  const assignment = await prisma.lecturerCourseAssignment.findFirst({
    where: { courseId: data.courseId, semesterId: data.semesterId, lecturer: { userId: user.id } },
    select: { lecturerId: true },
  });
  if (!assignment) throw new Error("NOT_FOUND");

  const quiz = await prisma.quiz.create({
    data: {
      lecturerId: assignment.lecturerId,
      courseId: data.courseId,
      semesterId: data.semesterId,
      title: data.title,
      totalMarks: data.totalMarks,
      createdById: user.id,
    },
  });
  await audit({
    userId: user.id,
    action: "QUIZ_CREATED",
    entity: "Quiz",
    entityId: quiz.id,
    newValue: { title: data.title, totalMarks: data.totalMarks, courseId: data.courseId, semesterId: data.semesterId },
  });
  revalidatePath(PATH);
  return { id: quiz.id };
}

export async function updateQuiz(input: { quizId: string; title: string; totalMarks: number }) {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, input.quizId);
  const data = z.object({ title: titleSchema, totalMarks: marksSchema }).parse(input);
  await assertNotRunning(quiz.id);
  await prisma.quiz.update({ where: { id: quiz.id }, data });
  await audit({
    userId: user.id,
    action: "QUIZ_UPDATED",
    entity: "Quiz",
    entityId: quiz.id,
    oldValue: { title: quiz.title, totalMarks: Number(quiz.totalMarks) },
    newValue: data,
  });
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${quiz.id}`);
}

export async function deleteQuiz(quizId: string) {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, quizId);
  await prisma.$transaction([
    prisma.quizSession.updateMany({
      where: { quizId: quiz.id, status: { not: "FINISHED" } },
      data: { status: "FINISHED", endedAt: new Date() },
    }),
    prisma.quiz.update({ where: { id: quiz.id }, data: { deletedAt: new Date() } }),
  ]);
  await audit({ userId: user.id, action: "QUIZ_DELETED", entity: "Quiz", entityId: quiz.id, oldValue: { title: quiz.title } });
  revalidatePath(PATH);
}

// ---------- questions ----------

export async function saveQuizQuestion(input: {
  quizId: string;
  questionId?: string | null;
  question: QuestionInput;
}) {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, input.quizId);
  const q = questionInputSchema.parse(input.question);
  await assertNotRunning(quiz.id);
  const stored = toStorage(q);
  const data = {
    type: q.type,
    prompt: q.prompt,
    timeLimitSec: q.timeLimitSec,
    options: stored.options as object,
    answer: stored.answer as object,
  };

  if (input.questionId) {
    const existing = await prisma.quizQuestion.findFirst({ where: { id: input.questionId, quizId: quiz.id } });
    if (!existing) throw new Error("NOT_FOUND");
    await prisma.quizQuestion.update({ where: { id: existing.id }, data });
  } else {
    const count = await prisma.quizQuestion.count({ where: { quizId: quiz.id } });
    if (count >= MAX_QUESTIONS) throw new Error("TOO_MANY_QUESTIONS");
    const last = await prisma.quizQuestion.aggregate({ where: { quizId: quiz.id }, _max: { order: true } });
    await prisma.quizQuestion.create({ data: { ...data, quizId: quiz.id, order: (last._max.order ?? -1) + 1 } });
  }
  await audit({
    userId: user.id,
    action: "QUIZ_QUESTIONS_CHANGED",
    entity: "Quiz",
    entityId: quiz.id,
    newValue: { change: input.questionId ? "edited" : "added", type: q.type },
  });
  invalidateQuizQuestions(quiz.id);
  revalidatePath(`${PATH}/${quiz.id}`);
}

export async function deleteQuizQuestion(input: { quizId: string; questionId: string }) {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, input.quizId);
  await assertNotRunning(quiz.id);
  const { count } = await prisma.quizQuestion.deleteMany({ where: { id: input.questionId, quizId: quiz.id } });
  if (count === 0) throw new Error("NOT_FOUND");
  await audit({
    userId: user.id,
    action: "QUIZ_QUESTIONS_CHANGED",
    entity: "Quiz",
    entityId: quiz.id,
    newValue: { change: "deleted" },
  });
  invalidateQuizQuestions(quiz.id);
  revalidatePath(`${PATH}/${quiz.id}`);
}

export async function moveQuizQuestion(input: { quizId: string; questionId: string; direction: "up" | "down" }) {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, input.quizId);
  await assertNotRunning(quiz.id);
  const list = await prisma.quizQuestion.findMany({
    where: { quizId: quiz.id },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const i = list.findIndex((q) => q.id === input.questionId);
  const j = input.direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await prisma.$transaction(list.map((q, order) => prisma.quizQuestion.update({ where: { id: q.id }, data: { order } })));
  invalidateQuizQuestions(quiz.id);
  revalidatePath(`${PATH}/${quiz.id}`);
}

// ---------- live sessions ----------

/** Opens the lobby (or returns the one already open) and gives its PIN. */
export async function startQuizSession(quizId: string): Promise<{ sessionId: string }> {
  const user = await requirePermission("results.enter");
  const quiz = await ownQuiz(user.id, quizId);
  const open = await runningSession(quiz.id);
  if (open) return { sessionId: open.id };
  const count = await prisma.quizQuestion.count({ where: { quizId: quiz.id } });
  if (count === 0) throw new Error("NO_QUESTIONS");

  const session = await prisma.quizSession.create({
    data: { quizId: quiz.id, pin: await drawPin(), startedById: user.id },
  });
  invalidateQuizQuestions(quiz.id);
  await audit({
    userId: user.id,
    action: "QUIZ_SESSION_STARTED",
    entity: "QuizSession",
    entityId: session.id,
    newValue: { quizId: quiz.id, questions: count },
  });
  revalidatePath(`${PATH}/${quiz.id}`);
  return { sessionId: session.id };
}

export interface HostState {
  sessionId: string;
  quizId: string;
  phase: "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED";
  pin: string;
  quizTitle: string;
  courseName: string;
  totalMarks: number;
  totalQuestions: number;
  currentIndex: number;
  players: { id: string; name: string; emoji: string; classLabel: string }[];
  question?: {
    index: number;
    type: QuestionType;
    prompt: string;
    data: PlayerQuestion;
    timeLimitSec: number;
    remainingMs: number;
    answered: number;
    correctAnswer?: string;
    correctCount?: number;
    // MULTIPLE_CHOICE / TRUE_FALSE only, at reveal.
    distribution?: { label: string; count: number; correct: boolean }[];
  };
  leaderboard: ScoreRow[];
}

export async function getHostState(sessionId: string): Promise<HostState> {
  const user = await requirePermission("results.enter");
  const session = await ownSession(user.id, sessionId);
  const view = await sessionView(session);
  const players = await prisma.quizPlayer.findMany({
    where: { sessionId: session.id },
    orderBy: { joinedAt: "asc" },
    select: { id: true, name: true, emoji: true, classLabel: true },
  });

  const state: HostState = {
    sessionId: session.id,
    quizId: session.quizId,
    phase: view.phase,
    pin: session.pin,
    quizTitle: session.quiz.title,
    courseName: session.quiz.course.name,
    totalMarks: Number(session.quiz.totalMarks),
    totalQuestions: view.questions.length,
    currentIndex: session.currentIndex,
    players,
    leaderboard: view.phase === "REVEAL" || view.phase === "FINISHED" ? await scoreboard(session.id) : [],
  };

  const q = view.question;
  if (q && (view.phase === "QUESTION" || view.phase === "REVEAL")) {
    state.question = {
      index: session.currentIndex,
      type: q.type,
      prompt: q.prompt,
      data: toPlayerQuestion(q),
      timeLimitSec: q.timeLimitSec,
      remainingMs: view.remainingMs,
      answered: view.counts.answered,
    };
    if (view.phase === "REVEAL") {
      const answers = await prisma.quizAnswer.findMany({
        where: { sessionId: session.id, questionId: q.id },
        select: { response: true, fraction: true },
      });
      state.question.correctAnswer = correctAnswerText(q);
      state.question.correctCount = answers.filter((a) => a.fraction >= 1).length;
      const a = (q.answer ?? {}) as { correct?: unknown };
      if (q.type === "MULTIPLE_CHOICE" && state.question.data.type === "MULTIPLE_CHOICE") {
        state.question.distribution = state.question.data.choices.map((label, i) => ({
          label,
          count: answers.filter((x) => (x.response as { choice?: number }).choice === i).length,
          correct: Number(a.correct) === i,
        }));
      } else if (q.type === "TRUE_FALSE") {
        state.question.distribution = [true, false].map((v) => ({
          label: v ? "True" : "False",
          count: answers.filter((x) => (x.response as { value?: boolean }).value === v).length,
          correct: (a.correct === true) === v,
        }));
      }
    }
  }
  return state;
}

/** Lobby → first question; question → answer reveal; reveal → next question, or the podium after the last one. */
export async function advanceQuiz(sessionId: string) {
  const user = await requirePermission("results.enter");
  const session = await ownSession(user.id, sessionId);
  const view = await sessionView(session);
  const now = new Date();

  if (view.phase === "QUESTION") {
    await prisma.quizSession.update({ where: { id: session.id }, data: { status: "REVEAL" } });
  } else if (view.phase === "LOBBY" || view.phase === "REVEAL") {
    const next = session.currentIndex + 1;
    if (next >= view.questions.length) {
      await prisma.quizSession.update({ where: { id: session.id }, data: { status: "FINISHED", endedAt: now } });
      await audit({ userId: user.id, action: "QUIZ_SESSION_ENDED", entity: "QuizSession", entityId: session.id });
    } else {
      await prisma.quizSession.update({
        where: { id: session.id },
        data: { status: "QUESTION", currentIndex: next, questionStartedAt: now },
      });
    }
  }
  invalidateQuizSession(session.id);
}

export async function endQuizSession(sessionId: string) {
  const user = await requirePermission("results.enter");
  const session = await ownSession(user.id, sessionId);
  if (session.status === "FINISHED") return;
  await prisma.quizSession.update({ where: { id: session.id }, data: { status: "FINISHED", endedAt: new Date() } });
  await audit({
    userId: user.id,
    action: "QUIZ_SESSION_ENDED",
    entity: "QuizSession",
    entityId: session.id,
    newValue: { early: true },
  });
  invalidateQuizSession(session.id);
  revalidatePath(`${PATH}/${session.quizId}`);
}

export async function removeQuizPlayer(input: { sessionId: string; playerId: string }) {
  const user = await requirePermission("results.enter");
  const session = await ownSession(user.id, input.sessionId);
  const player = await prisma.quizPlayer.findFirst({ where: { id: input.playerId, sessionId: session.id } });
  if (!player) throw new Error("NOT_FOUND");
  await prisma.quizPlayer.delete({ where: { id: player.id } });
  await audit({
    userId: user.id,
    action: "QUIZ_PLAYER_REMOVED",
    entity: "QuizSession",
    entityId: session.id,
    oldValue: { studentNo: player.studentNo, name: player.name },
  });
  invalidateQuizSession(session.id);
}

/** Mark one answer right or wrong by hand (e.g. a direct answer worded differently). */
export async function overrideQuizAnswer(input: { answerId: string; correct: boolean }) {
  const user = await requirePermission("results.enter");
  const data = z.object({ answerId: z.string().min(1), correct: z.boolean() }).parse(input);
  const answer = await prisma.quizAnswer.findFirst({
    where: { id: data.answerId, session: { quiz: { deletedAt: null, lecturer: { userId: user.id } } } },
    include: { question: true, session: { include: { quiz: true } } },
  });
  if (!answer) throw new Error("NOT_FOUND");
  const count = await prisma.quizQuestion.count({ where: { quizId: answer.session.quizId } });
  const fraction = data.correct ? 1 : 0;
  await prisma.quizAnswer.update({
    where: { id: answer.id },
    data: {
      fraction,
      marks: marksFor(fraction, Number(answer.session.quiz.totalMarks), count),
      points: pointsFor(fraction, answer.timeMs, answer.question.timeLimitSec * 1000),
      overridden: true,
    },
  });
  await audit({
    userId: user.id,
    action: "QUIZ_ANSWER_OVERRIDDEN",
    entity: "QuizAnswer",
    entityId: answer.id,
    oldValue: { fraction: answer.fraction },
    newValue: { fraction },
  });
  invalidateQuizSession(answer.sessionId);
  revalidatePath(`${PATH}/${answer.session.quizId}/results/${answer.sessionId}`);
}
