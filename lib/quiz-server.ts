import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import {
  correctAnswerText,
  effectivePhase,
  newPin,
  rankPlayers,
  remainingMs,
  toPlayerQuestion,
  type PlayerQuestion,
  type StoredQuestion,
} from "@/lib/quiz";

// Server side of live quizzes. Players poll every ~1.5s, so the hot reads
// (questions, counts, scores) go through a tiny in-memory cache — one app
// container, so process memory is enough (same reasoning as the
// attempt limiter). Writes call invalidateQuizSession().

export const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function hashPlayerKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export function newPlayerKey(): string {
  return randomBytes(24).toString("base64url");
}

// ---------- tiny TTL cache ----------

const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  if (cache.size > 2000) cache.clear();
  cache.set(key, { at: now, value });
  return value;
}

export function invalidateQuizSession(sessionId: string) {
  for (const k of cache.keys()) if (k.includes(sessionId)) cache.delete(k);
}

export function invalidateQuizQuestions(quizId: string) {
  cache.delete(`q:${quizId}`);
}

// ---------- lookups ----------

export async function quizQuestions(quizId: string): Promise<StoredQuestion[]> {
  return cached(`q:${quizId}`, 15_000, () =>
    prisma.quizQuestion.findMany({
      where: { quizId },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      select: { id: true, type: true, prompt: true, options: true, answer: true, timeLimitSec: true },
    })
  );
}

export async function openSessionByPin(pin: string) {
  return prisma.quizSession.findFirst({
    where: {
      pin,
      status: { not: "FINISHED" },
      createdAt: { gte: new Date(Date.now() - SESSION_MAX_AGE_MS) },
    },
    include: { quiz: { include: { course: true } } },
    orderBy: { createdAt: "desc" },
  });
}

/** A 6-digit PIN no other running session is using. */
export async function drawPin(): Promise<string> {
  for (let i = 0; i < 25; i++) {
    const pin = newPin();
    if (!(await openSessionByPin(pin))) return pin;
  }
  throw new Error("NO_PIN_AVAILABLE");
}

/**
 * The student, if they are ACTIVE-enrolled in this quiz's course + semester
 * in one of the classes this lecturer teaches it to. Null otherwise (one
 * answer for "unknown ID" and "not in this course", so IDs can't be probed).
 */
export async function resolveQuizStudent(
  quiz: { lecturerId: string; courseId: string; semesterId: string },
  studentNo: string
) {
  const student = await prisma.student.findFirst({
    where: { studentNo: { equals: studentNo.trim(), mode: "insensitive" }, isActive: true },
  });
  if (!student) return null;
  const assignments = await prisma.lecturerCourseAssignment.findMany({
    where: { lecturerId: quiz.lecturerId, courseId: quiz.courseId, semesterId: quiz.semesterId },
    include: { class: true },
  });
  if (assignments.length === 0) return null;
  const enrollment = await prisma.studentCourseEnrollment.findFirst({
    where: {
      studentId: student.id,
      courseId: quiz.courseId,
      semesterId: quiz.semesterId,
      classId: { in: assignments.map((a) => a.classId) },
      status: "ACTIVE",
    },
  });
  if (!enrollment) return null;
  const cls = assignments.find((a) => a.classId === enrollment.classId)!.class;
  return { student, classLabel: formatClassLabel(cls) };
}

interface Counts {
  players: number;
  answered: number;
}

async function sessionCounts(sessionId: string, questionId: string | null): Promise<Counts> {
  return cached(`c:${sessionId}:${questionId ?? "-"}`, 700, async () => {
    const [players, answered] = await Promise.all([
      prisma.quizPlayer.count({ where: { sessionId } }),
      questionId ? prisma.quizAnswer.count({ where: { sessionId, questionId } }) : Promise.resolve(0),
    ]);
    return { players, answered };
  });
}

export interface ScoreRow {
  id: string;
  name: string;
  emoji: string;
  classLabel: string;
  studentNo: string;
  points: number;
  marks: number;
  rank: number;
}

export async function scoreboard(sessionId: string): Promise<ScoreRow[]> {
  return cached(`s:${sessionId}`, 1000, async () => {
    const [players, sums] = await Promise.all([
      prisma.quizPlayer.findMany({ where: { sessionId } }),
      prisma.quizAnswer.groupBy({
        by: ["playerId"],
        where: { sessionId },
        _sum: { points: true, marks: true },
      }),
    ]);
    const byPlayer = new Map(sums.map((s) => [s.playerId, s._sum]));
    return rankPlayers(
      players.map((p) => ({
        id: p.id,
        name: p.name,
        emoji: p.emoji,
        classLabel: p.classLabel,
        studentNo: p.studentNo,
        points: byPlayer.get(p.id)?.points ?? 0,
        marks: Math.round(Number(byPlayer.get(p.id)?.marks ?? 0) * 100) / 100,
      }))
    );
  });
}

type SessionRow = {
  id: string;
  pin: string;
  status: "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED";
  currentIndex: number;
  questionStartedAt: Date | null;
  createdAt: Date;
};

export interface SessionView {
  phase: "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED";
  questions: StoredQuestion[];
  question: StoredQuestion | null;
  counts: Counts;
  remainingMs: number;
}

export async function sessionView(session: SessionRow & { quizId: string }, now = Date.now()): Promise<SessionView> {
  const questions = await quizQuestions(session.quizId);
  const question =
    session.currentIndex >= 0 && session.currentIndex < questions.length ? questions[session.currentIndex] : null;
  const counts = await sessionCounts(session.id, question?.id ?? null);
  const phase = effectivePhase({
    status: session.status,
    questionStartedAt: session.questionStartedAt,
    timeLimitSec: question?.timeLimitSec ?? null,
    now,
    players: counts.players,
    answered: counts.answered,
  });
  return {
    phase,
    questions,
    question,
    counts,
    remainingMs: question ? remainingMs(session.questionStartedAt, question.timeLimitSec, now) : 0,
  };
}

// ---------- player state ----------

export interface PlayerState {
  phase: "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED";
  quizTitle: string;
  courseName: string;
  me: { name: string; emoji: string; classLabel: string };
  players: number;
  totalQuestions: number;
  question?: {
    index: number;
    timeLimitSec: number;
    remainingMs: number;
    data: PlayerQuestion;
    answered: boolean;
    answeredCount: number;
  };
  reveal?: {
    index: number;
    answered: boolean;
    fraction: number;
    points: number;
    marks: number;
    correctAnswer: string;
    score: number;
    rank: number;
  };
  final?: {
    rank: number;
    score: number;
    marks: number;
    totalMarks: number;
    podium: { name: string; emoji: string; points: number; rank: number }[];
  };
}

export async function playerState(playerId: string, keyHash: string): Promise<PlayerState | null> {
  const player = await prisma.quizPlayer.findFirst({
    where: { id: playerId, tokenHash: keyHash },
    include: { session: { include: { quiz: { include: { course: true } } } } },
  });
  if (!player) return null;
  const session = player.session;
  const view = await sessionView(session);

  const state: PlayerState = {
    phase: view.phase,
    quizTitle: session.quiz.title,
    courseName: session.quiz.course.name,
    me: { name: player.name, emoji: player.emoji, classLabel: player.classLabel },
    players: view.counts.players,
    totalQuestions: view.questions.length,
  };

  if (view.phase === "QUESTION" && view.question) {
    const mine = await prisma.quizAnswer.findUnique({
      where: { playerId_questionId: { playerId: player.id, questionId: view.question.id } },
      select: { id: true },
    });
    state.question = {
      index: session.currentIndex,
      timeLimitSec: view.question.timeLimitSec,
      remainingMs: view.remainingMs,
      data: toPlayerQuestion(view.question),
      answered: !!mine,
      answeredCount: view.counts.answered,
    };
  } else if (view.phase === "REVEAL" && view.question) {
    const [mine, board] = await Promise.all([
      prisma.quizAnswer.findUnique({
        where: { playerId_questionId: { playerId: player.id, questionId: view.question.id } },
      }),
      scoreboard(session.id),
    ]);
    const me = board.find((r) => r.id === player.id);
    state.reveal = {
      index: session.currentIndex,
      answered: !!mine,
      fraction: mine?.fraction ?? 0,
      points: mine?.points ?? 0,
      marks: mine ? Number(mine.marks) : 0,
      correctAnswer: correctAnswerText(view.question),
      score: me?.points ?? 0,
      rank: me?.rank ?? board.length,
    };
  } else if (view.phase === "FINISHED") {
    const board = await scoreboard(session.id);
    const me = board.find((r) => r.id === player.id);
    state.final = {
      rank: me?.rank ?? board.length,
      score: me?.points ?? 0,
      marks: me?.marks ?? 0,
      totalMarks: Number(session.quiz.totalMarks),
      podium: board.slice(0, 3).map((r) => ({ name: r.name, emoji: r.emoji, points: r.points, rank: r.rank })),
    };
  }
  return state;
}
