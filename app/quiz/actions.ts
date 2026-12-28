"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import {
  ANSWER_GRACE_MS,
  QUIZ_EMOJIS,
  gradeResponse,
  marksFor,
  pointsFor,
  responseFits,
  responseSchema,
  type QuizResponse,
} from "@/lib/quiz";
import {
  hashPlayerKey,
  invalidateQuizSession,
  newPlayerKey,
  openSessionByPin,
  playerState,
  quizQuestions,
  resolveQuizStudent,
  type PlayerState,
} from "@/lib/quiz-server";

// PUBLIC Server Actions (no session) for the live quiz page /quiz — a
// documented exception to "every action starts with requirePermission",
// like the results link (/r) and coding (/code) pages. Joining is limited
// to students ACTIVE-enrolled in the quiz's course in one of the
// lecturer's classes; after joining, every call carries the player's own
// random key (only its hash is stored). Throttled per IP with generous
// limits, since a whole lab often shares one IP.
const WINDOW = 15 * 60 * 1000;
const wrongPin = createAttemptLimiter(60, WINDOW);
const wrongId = createAttemptLimiter(80, WINDOW);
const lookups = createAttemptLimiter(1500, WINDOW);

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

const pinSchema = z.string().trim().regex(/^\d{6}$/);
const studentNoSchema = z.string().trim().min(1).max(40);

function lockedMinutes(ms: number) {
  return Math.max(1, Math.ceil(ms / 60000));
}

export type PinCheck =
  | { ok: true; quizTitle: string; courseName: string }
  | { ok: false; reason: "NOT_FOUND" | "LOCKED"; retryInMinutes?: number };

export async function checkQuizPin(pinInput: string): Promise<PinCheck> {
  const ip = await clientIp();
  const locked = wrongPin.isLocked(ip);
  if (locked) return { ok: false, reason: "LOCKED", retryInMinutes: lockedMinutes(locked) };
  const pin = pinSchema.safeParse(pinInput);
  const session = pin.success ? await openSessionByPin(pin.data) : null;
  if (!session || session.quiz.deletedAt) {
    wrongPin.fail(ip);
    return { ok: false, reason: "NOT_FOUND" };
  }
  return { ok: true, quizTitle: session.quiz.title, courseName: session.quiz.course.name };
}

export type FindMe =
  | { ok: true; name: string; classLabel: string; takenEmojis: string[] }
  | { ok: false; reason: "NOT_FOUND" | "NO_MATCH" | "ALREADY_JOINED" | "LOCKED"; retryInMinutes?: number };

export async function findMeForQuiz(input: { pin: string; studentNo: string }): Promise<FindMe> {
  const ip = await clientIp();
  const locked = Math.max(wrongId.isLocked(ip), lookups.isLocked(ip));
  if (locked) return { ok: false, reason: "LOCKED", retryInMinutes: lockedMinutes(locked) };
  lookups.fail(ip);

  const pin = pinSchema.safeParse(input.pin);
  const studentNo = studentNoSchema.safeParse(input.studentNo);
  if (!pin.success || !studentNo.success) return { ok: false, reason: "NO_MATCH" };
  const session = await openSessionByPin(pin.data);
  if (!session || session.quiz.deletedAt) return { ok: false, reason: "NOT_FOUND" };

  const found = await resolveQuizStudent(session.quiz, studentNo.data);
  if (!found) {
    wrongId.fail(ip);
    return { ok: false, reason: "NO_MATCH" };
  }
  const existing = await prisma.quizPlayer.findUnique({
    where: { sessionId_studentId: { sessionId: session.id, studentId: found.student.id } },
    select: { id: true },
  });
  if (existing) return { ok: false, reason: "ALREADY_JOINED" };

  const taken = await prisma.quizPlayer.findMany({ where: { sessionId: session.id }, select: { emoji: true } });
  return {
    ok: true,
    name: found.student.fullName,
    classLabel: found.classLabel,
    takenEmojis: [...new Set(taken.map((t) => t.emoji))],
  };
}

export type JoinResult =
  | { ok: true; playerId: string; key: string }
  | { ok: false; reason: "NOT_FOUND" | "NO_MATCH" | "ALREADY_JOINED" | "LOCKED" | "INVALID"; retryInMinutes?: number };

const joinSchema = z.object({
  pin: pinSchema,
  studentNo: studentNoSchema,
  emoji: z.string().refine((e) => (QUIZ_EMOJIS as readonly string[]).includes(e)),
});

export async function joinQuiz(input: { pin: string; studentNo: string; emoji: string }): Promise<JoinResult> {
  const ip = await clientIp();
  const locked = Math.max(wrongId.isLocked(ip), lookups.isLocked(ip));
  if (locked) return { ok: false, reason: "LOCKED", retryInMinutes: lockedMinutes(locked) };
  lookups.fail(ip);

  const parsed = joinSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const session = await openSessionByPin(parsed.data.pin);
  if (!session || session.quiz.deletedAt) return { ok: false, reason: "NOT_FOUND" };
  const found = await resolveQuizStudent(session.quiz, parsed.data.studentNo);
  if (!found) {
    wrongId.fail(ip);
    return { ok: false, reason: "NO_MATCH" };
  }

  const key = newPlayerKey();
  try {
    const player = await prisma.quizPlayer.create({
      data: {
        sessionId: session.id,
        studentId: found.student.id,
        name: found.student.fullName,
        studentNo: found.student.studentNo,
        classLabel: found.classLabel,
        emoji: parsed.data.emoji,
        tokenHash: hashPlayerKey(key),
      },
    });
    invalidateQuizSession(session.id);
    return { ok: true, playerId: player.id, key };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, reason: "ALREADY_JOINED" };
    }
    throw e;
  }
}

const playerSchema = z.object({ playerId: z.string().min(1).max(64), key: z.string().min(16).max(128) });

/** null = this browser is no longer a player here (removed, or session gone). */
export async function getMyQuizState(input: { playerId: string; key: string }): Promise<PlayerState | null> {
  const parsed = playerSchema.safeParse(input);
  if (!parsed.success) return null;
  return playerState(parsed.data.playerId, hashPlayerKey(parsed.data.key));
}

export type SubmitResult =
  | { ok: true }
  | { ok: false; reason: "GONE" | "CLOSED" | "TOO_LATE" | "ALREADY_ANSWERED" | "INVALID" };

export async function submitQuizAnswer(input: {
  playerId: string;
  key: string;
  index: number;
  response: QuizResponse;
}): Promise<SubmitResult> {
  const now = Date.now();
  const who = playerSchema.safeParse(input);
  const index = z.number().int().min(0).safeParse(input.index);
  const response = responseSchema.safeParse(input.response);
  if (!who.success || !index.success || !response.success) return { ok: false, reason: "INVALID" };

  const player = await prisma.quizPlayer.findFirst({
    where: { id: who.data.playerId, tokenHash: hashPlayerKey(who.data.key) },
    include: { session: { include: { quiz: true } } },
  });
  if (!player) return { ok: false, reason: "GONE" };
  const session = player.session;
  if (session.status !== "QUESTION" || session.currentIndex !== index.data || !session.questionStartedAt) {
    return { ok: false, reason: "CLOSED" };
  }
  const questions = await quizQuestions(session.quizId);
  const question = questions[index.data];
  if (!question || !responseFits(question.type, response.data)) return { ok: false, reason: "INVALID" };

  const limitMs = question.timeLimitSec * 1000;
  const elapsed = now - session.questionStartedAt.getTime();
  if (elapsed > limitMs + ANSWER_GRACE_MS) return { ok: false, reason: "TOO_LATE" };
  const timeMs = Math.max(0, Math.min(limitMs, elapsed));

  const fraction = gradeResponse(question, response.data);
  try {
    await prisma.quizAnswer.create({
      data: {
        sessionId: session.id,
        playerId: player.id,
        questionId: question.id,
        response: response.data,
        fraction,
        marks: marksFor(fraction, Number(session.quiz.totalMarks), questions.length),
        points: pointsFor(fraction, timeMs, limitMs),
        timeMs,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, reason: "ALREADY_ANSWERED" };
    }
    throw e;
  }
  invalidateQuizSession(session.id);
  return { ok: true };
}
