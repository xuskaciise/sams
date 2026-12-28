import { z } from "zod";

// Pure (no Prisma) rules for live quizzes: question shapes, what the player
// is allowed to see, grading, marks split and the speed score. Shared by the
// lecturer editor, the host screen, the public /quiz page and the server.

export const QUESTION_TYPES = [
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "SHORT_ANSWER",
  "FILL_BLANK",
  "MATCHING",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  MULTIPLE_CHOICE: "Multiple choice",
  TRUE_FALSE: "True / False",
  SHORT_ANSWER: "Direct question",
  FILL_BLANK: "Fill in the blank",
  MATCHING: "Matching",
};

// Seconds. Shown as "20 sec" / "2 min" in the editor.
export const TIME_LIMITS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300] as const;
export const DEFAULT_TIME_LIMIT = 20;

export function formatTimeLimit(sec: number): string {
  if (sec < 60) return `${sec} sec`;
  const m = sec / 60;
  return Number.isInteger(m) ? `${m} min` : `${Math.floor(m)} min ${sec % 60} sec`;
}

export const QUIZ_EMOJIS = [
  "🦁", "🐯", "🦊", "🐼", "🐨", "🐸", "🐵", "🦄",
  "🐙", "🦈", "🐬", "🦅", "🦉", "🐝", "🦋", "🐢",
  "🚀", "⚡", "🔥", "🌟", "🎯", "🧠", "💡", "🤖",
] as const;

export const BLANK = "___";
export const MAX_QUESTIONS = 100;
export const MAX_CHOICES = 6;
export const MAX_PAIRS = 8;

const text = (max: number) => z.string().trim().min(1, "Required").max(max);

const base = {
  prompt: text(1000),
  timeLimitSec: z
    .number()
    .int()
    .refine((n) => (TIME_LIMITS as readonly number[]).includes(n), "Pick a time"),
};

export const questionInputSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("MULTIPLE_CHOICE"),
      ...base,
      choices: z.array(text(300)).min(2, "Add at least 2 choices").max(MAX_CHOICES),
      correct: z.number().int().min(0),
    })
    .refine((q) => q.correct < q.choices.length, { message: "Pick the correct choice", path: ["correct"] }),
  z.object({ type: z.literal("TRUE_FALSE"), ...base, correct: z.boolean() }),
  z.object({
    type: z.literal("SHORT_ANSWER"),
    ...base,
    accepted: z.array(text(200)).min(1, "Add the correct answer").max(10),
  }),
  z
    .object({
      type: z.literal("FILL_BLANK"),
      ...base,
      accepted: z.array(text(200)).min(1, "Add the correct answer").max(10),
    })
    .refine((q) => q.prompt.split(BLANK).length === 2, {
      message: `Put exactly one blank (${BLANK}) in the sentence`,
      path: ["prompt"],
    }),
  z.object({
    type: z.literal("MATCHING"),
    ...base,
    pairs: z
      .array(z.object({ left: text(200), right: text(200) }))
      .min(2, "Add at least 2 pairs")
      .max(MAX_PAIRS),
  }),
]);
export type QuestionInput = z.infer<typeof questionInputSchema>;

/** What is stored on QuizQuestion (options + answer JSON columns). */
export interface StoredQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: unknown;
  answer: unknown;
  timeLimitSec: number;
}

export function toStorage(q: QuestionInput): { options: unknown; answer: unknown } {
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return { options: q.choices, answer: { correct: q.correct } };
    case "TRUE_FALSE":
      return { options: [], answer: { correct: q.correct } };
    case "SHORT_ANSWER":
    case "FILL_BLANK":
      return { options: [], answer: { accepted: q.accepted } };
    case "MATCHING":
      return {
        options: { left: q.pairs.map((p) => p.left), right: q.pairs.map((p) => p.right) },
        answer: {},
      };
  }
}

function asStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function matchingSides(options: unknown): { left: string[]; right: string[] } {
  const o = (options ?? {}) as { left?: unknown; right?: unknown };
  return { left: asStrings(o.left), right: asStrings(o.right) };
}

/** Back to the editor shape. */
export function fromStorage(q: StoredQuestion): QuestionInput {
  const a = (q.answer ?? {}) as { correct?: unknown; accepted?: unknown };
  const common = { prompt: q.prompt, timeLimitSec: q.timeLimitSec };
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return { type: q.type, ...common, choices: asStrings(q.options), correct: Number(a.correct ?? 0) };
    case "TRUE_FALSE":
      return { type: q.type, ...common, correct: a.correct === true };
    case "SHORT_ANSWER":
    case "FILL_BLANK":
      return { type: q.type, ...common, accepted: asStrings(a.accepted) };
    case "MATCHING": {
      const { left, right } = matchingSides(q.options);
      return { type: q.type, ...common, pairs: left.map((l, i) => ({ left: l, right: right[i] ?? "" })) };
    }
  }
}

// ---------- deterministic shuffle (matching right side) ----------

function seedFrom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Order in which the right-hand items are shown: order[k] = original index. */
export function matchingOrder(questionId: string, n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  let x = seedFrom(questionId) || 1;
  for (let i = n - 1; i > 0; i--) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const j = (x >>> 0) % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Never show the answer key as-is (identity order) when it can be avoided.
  if (n > 1 && order.every((v, i) => v === i)) order.push(order.shift()!);
  return order;
}

// ---------- what the player sees (never the answer) ----------

export type PlayerQuestion =
  | { type: "MULTIPLE_CHOICE"; prompt: string; choices: string[] }
  | { type: "TRUE_FALSE"; prompt: string }
  | { type: "SHORT_ANSWER"; prompt: string }
  | { type: "FILL_BLANK"; before: string; after: string }
  | { type: "MATCHING"; prompt: string; left: string[]; right: string[] };

export function toPlayerQuestion(q: StoredQuestion): PlayerQuestion {
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return { type: q.type, prompt: q.prompt, choices: asStrings(q.options) };
    case "TRUE_FALSE":
    case "SHORT_ANSWER":
      return { type: q.type, prompt: q.prompt };
    case "FILL_BLANK": {
      const [before, after = ""] = q.prompt.split(BLANK);
      return { type: q.type, before, after };
    }
    case "MATCHING": {
      const { left, right } = matchingSides(q.options);
      const order = matchingOrder(q.id, right.length);
      return { type: q.type, prompt: q.prompt, left, right: order.map((i) => right[i]) };
    }
  }
}

/** The correct answer as text, for the reveal screen and results. */
export function correctAnswerText(q: StoredQuestion): string {
  const a = (q.answer ?? {}) as { correct?: unknown; accepted?: unknown };
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return asStrings(q.options)[Number(a.correct ?? 0)] ?? "";
    case "TRUE_FALSE":
      return a.correct === true ? "True" : "False";
    case "SHORT_ANSWER":
    case "FILL_BLANK":
      return asStrings(a.accepted).join(" / ");
    case "MATCHING": {
      const { left, right } = matchingSides(q.options);
      return left.map((l, i) => `${l} → ${right[i]}`).join(", ");
    }
  }
}

// ---------- responses and grading ----------

export const responseSchema = z.union([
  z.object({ choice: z.number().int().min(0).max(MAX_CHOICES) }),
  z.object({ value: z.boolean() }),
  z.object({ text: z.string().max(300) }),
  // matches[i] = position (in the SHOWN right list) picked for left[i]; -1 = none.
  z.object({ matches: z.array(z.number().int().min(-1).max(MAX_PAIRS)).max(MAX_PAIRS) }),
]);
export type QuizResponse = z.infer<typeof responseSchema>;

export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[\s]+/g, " ")
    .replace(/^[\s"'“”‘’.,;:!?]+|[\s"'“”‘’.,;:!?]+$/g, "")
    .trim();
}

/** 0..1 share of the question answered correctly. */
export function gradeResponse(q: StoredQuestion, r: QuizResponse): number {
  const a = (q.answer ?? {}) as { correct?: unknown; accepted?: unknown };
  switch (q.type) {
    case "MULTIPLE_CHOICE":
      return "choice" in r && r.choice === Number(a.correct) ? 1 : 0;
    case "TRUE_FALSE":
      return "value" in r && r.value === (a.correct === true) ? 1 : 0;
    case "SHORT_ANSWER":
    case "FILL_BLANK": {
      if (!("text" in r)) return 0;
      const given = normalizeAnswer(r.text);
      if (!given) return 0;
      return asStrings(a.accepted).some((acc) => normalizeAnswer(acc) === given) ? 1 : 0;
    }
    case "MATCHING": {
      if (!("matches" in r)) return 0;
      const { left } = matchingSides(q.options);
      if (left.length === 0) return 0;
      const order = matchingOrder(q.id, left.length);
      let right = 0;
      left.forEach((_, i) => {
        const shown = r.matches[i];
        if (shown !== undefined && shown >= 0 && order[shown] === i) right += 1;
      });
      return right / left.length;
    }
  }
}

/** True when the response has the shape this question type expects. */
export function responseFits(type: QuestionType, r: QuizResponse): boolean {
  switch (type) {
    case "MULTIPLE_CHOICE":
      return "choice" in r;
    case "TRUE_FALSE":
      return "value" in r;
    case "SHORT_ANSWER":
    case "FILL_BLANK":
      return "text" in r;
    case "MATCHING":
      return "matches" in r;
  }
}

export function responseText(q: StoredQuestion, r: unknown): string {
  const x = (r ?? {}) as Record<string, unknown>;
  if (typeof x.text === "string") return x.text;
  if (typeof x.value === "boolean") return x.value ? "True" : "False";
  if (typeof x.choice === "number") return asStrings(q.options)[x.choice] ?? "";
  if (Array.isArray(x.matches)) {
    const { left, right } = matchingSides(q.options);
    const order = matchingOrder(q.id, right.length);
    return left
      .map((l, i) => {
        const shown = (x.matches as number[])[i];
        return `${l} → ${shown !== undefined && shown >= 0 ? right[order[shown]] ?? "?" : "—"}`;
      })
      .join(", ");
  }
  return "";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Each question is worth an equal share of the quiz's total marks. */
export function marksPerQuestion(totalMarks: number, questionCount: number): number {
  return questionCount > 0 ? totalMarks / questionCount : 0;
}

export function marksFor(fraction: number, totalMarks: number, questionCount: number): number {
  return round2(fraction * marksPerQuestion(totalMarks, questionCount));
}

/** Leaderboard score: up to 1000, faster answers get more (half for answering at the buzzer). */
export function pointsFor(fraction: number, timeMs: number, limitMs: number): number {
  if (fraction <= 0 || limitMs <= 0) return 0;
  const used = Math.min(1, Math.max(0, timeMs / limitMs));
  return Math.round(fraction * (1000 - 500 * used));
}

export function newPin(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export const ANSWER_GRACE_MS = 2000;

/**
 * What the screen should show. A question flips to "reveal" on its own when
 * time is up or everyone has answered; the lecturer can also end it early.
 */
export function effectivePhase(input: {
  status: "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED";
  questionStartedAt: Date | null;
  timeLimitSec: number | null;
  now: number;
  players: number;
  answered: number;
}): "LOBBY" | "QUESTION" | "REVEAL" | "FINISHED" {
  if (input.status !== "QUESTION") return input.status;
  if (!input.questionStartedAt || input.timeLimitSec === null) return "QUESTION";
  const end = input.questionStartedAt.getTime() + input.timeLimitSec * 1000;
  if (input.now >= end) return "REVEAL";
  if (input.players > 0 && input.answered >= input.players) return "REVEAL";
  return "QUESTION";
}

export function remainingMs(startedAt: Date | null, limitSec: number, now: number): number {
  if (!startedAt) return limitSec * 1000;
  return Math.max(0, startedAt.getTime() + limitSec * 1000 - now);
}

export interface RankedPlayer {
  id: string;
  name: string;
  emoji: string;
  points: number;
  marks: number;
}

/** Highest points first; ties broken by marks, then name. Rank is 1-based, shared on ties. */
export function rankPlayers<T extends RankedPlayer>(players: T[]): (T & { rank: number })[] {
  const sorted = [...players].sort(
    (a, b) => b.points - a.points || b.marks - a.marks || a.name.localeCompare(b.name)
  );
  let rank = 0;
  let prev: T | null = null;
  return sorted.map((p, i) => {
    if (!prev || prev.points !== p.points || prev.marks !== p.marks) rank = i + 1;
    prev = p;
    return { ...p, rank };
  });
}
