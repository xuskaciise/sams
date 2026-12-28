import { describe, expect, it } from "vitest";
import {
  BLANK,
  correctAnswerText,
  effectivePhase,
  fromStorage,
  gradeResponse,
  marksFor,
  marksPerQuestion,
  matchingOrder,
  normalizeAnswer,
  pointsFor,
  questionInputSchema,
  rankPlayers,
  responseText,
  toPlayerQuestion,
  toStorage,
  type QuestionInput,
  type StoredQuestion,
} from "./quiz";

function stored(id: string, q: QuestionInput): StoredQuestion {
  const { options, answer } = toStorage(q);
  return { id, type: q.type, prompt: q.prompt, timeLimitSec: q.timeLimitSec, options, answer };
}

const mc: QuestionInput = { type: "MULTIPLE_CHOICE", prompt: "2+2?", timeLimitSec: 20, choices: ["3", "4", "5"], correct: 1 };
const tf: QuestionInput = { type: "TRUE_FALSE", prompt: "Sky is blue", timeLimitSec: 10, correct: true };
const sa: QuestionInput = { type: "SHORT_ANSWER", prompt: "Layer 3?", timeLimitSec: 30, accepted: ["Network", "network layer"] };
const fb: QuestionInput = { type: "FILL_BLANK", prompt: `HTML stands for ${BLANK} Markup Language`, timeLimitSec: 30, accepted: ["HyperText"] };
const mt: QuestionInput = {
  type: "MATCHING",
  prompt: "Match the ports",
  timeLimitSec: 60,
  pairs: [
    { left: "HTTP", right: "80" },
    { left: "HTTPS", right: "443" },
    { left: "SSH", right: "22" },
    { left: "DNS", right: "53" },
  ],
};

describe("question validation", () => {
  it("accepts each valid question type", () => {
    for (const q of [mc, tf, sa, fb, mt]) expect(questionInputSchema.safeParse(q).success).toBe(true);
  });

  it("rejects a correct choice that doesn't exist, too few choices, and a time not in the list", () => {
    expect(questionInputSchema.safeParse({ ...mc, correct: 5 }).success).toBe(false);
    expect(questionInputSchema.safeParse({ ...mc, choices: ["only"], correct: 0 }).success).toBe(false);
    expect(questionInputSchema.safeParse({ ...mc, timeLimitSec: 7 }).success).toBe(false);
  });

  it("needs exactly one blank in a fill-in-the-blank sentence", () => {
    expect(questionInputSchema.safeParse({ ...fb, prompt: "No blank here" }).success).toBe(false);
    expect(questionInputSchema.safeParse({ ...fb, prompt: `${BLANK} and ${BLANK}` }).success).toBe(false);
  });

  it("round-trips through storage", () => {
    for (const q of [mc, tf, sa, fb, mt]) expect(fromStorage(stored("q", q))).toEqual(q);
  });
});

describe("what the player sees", () => {
  it("never includes the answer", () => {
    for (const q of [mc, tf, sa, fb, mt]) {
      const json = JSON.stringify(toPlayerQuestion(stored("q1", q)));
      expect(json).not.toContain('"correct"');
      expect(json).not.toContain('"accepted"');
    }
    expect(JSON.stringify(toPlayerQuestion(stored("q1", sa)))).not.toContain("Network");
  });

  it("splits a fill-in-the-blank sentence around the blank", () => {
    expect(toPlayerQuestion(stored("q", fb))).toEqual({ type: "FILL_BLANK", before: "HTML stands for ", after: " Markup Language" });
  });

  it("shuffles the matching right side, the same way every time, never in answer order", () => {
    const a = toPlayerQuestion(stored("abc", mt));
    const b = toPlayerQuestion(stored("abc", mt));
    expect(a).toEqual(b);
    if (a.type !== "MATCHING") throw new Error("type");
    expect([...a.right].sort()).toEqual(["22", "443", "53", "80"]);
    expect(a.right).not.toEqual(["80", "443", "22", "53"]);
    expect([...matchingOrder("abc", 4)].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe("grading", () => {
  it("multiple choice and true/false", () => {
    expect(gradeResponse(stored("q", mc), { choice: 1 })).toBe(1);
    expect(gradeResponse(stored("q", mc), { choice: 0 })).toBe(0);
    expect(gradeResponse(stored("q", tf), { value: true })).toBe(1);
    expect(gradeResponse(stored("q", tf), { value: false })).toBe(0);
    expect(gradeResponse(stored("q", tf), { choice: 0 })).toBe(0);
  });

  it("typed answers ignore case, spaces and end punctuation, and accept any listed wording", () => {
    const q = stored("q", sa);
    expect(gradeResponse(q, { text: "  NETWORK. " })).toBe(1);
    expect(gradeResponse(q, { text: "Network   Layer" })).toBe(1);
    expect(gradeResponse(q, { text: "transport" })).toBe(0);
    expect(gradeResponse(q, { text: "   " })).toBe(0);
    expect(gradeResponse(stored("f", fb), { text: "hypertext" })).toBe(1);
    expect(normalizeAnswer('"Hello,  World!"')).toBe("hello, world");
  });

  it("matching gives a share for each right pair", () => {
    const q = stored("m1", mt);
    const shown = toPlayerQuestion(q);
    if (shown.type !== "MATCHING") throw new Error("type");
    const correct = ["80", "443", "22", "53"].map((v) => shown.right.indexOf(v));
    expect(gradeResponse(q, { matches: correct })).toBe(1);
    expect(gradeResponse(q, { matches: [correct[0], correct[1], -1, -1] })).toBe(0.5);
    expect(gradeResponse(q, { matches: [] })).toBe(0);
    expect(responseText(q, { matches: correct })).toBe("HTTP → 80, HTTPS → 443, SSH → 22, DNS → 53");
  });

  it("shows the correct answer as text", () => {
    expect(correctAnswerText(stored("q", mc))).toBe("4");
    expect(correctAnswerText(stored("q", tf))).toBe("True");
    expect(correctAnswerText(stored("q", sa))).toBe("Network / network layer");
  });
});

describe("marks and points", () => {
  it("splits the total marks equally over the questions", () => {
    expect(marksPerQuestion(10, 4)).toBe(2.5);
    expect(marksPerQuestion(10, 0)).toBe(0);
    expect(marksFor(1, 10, 3)).toBe(3.33);
    expect(marksFor(0.5, 10, 4)).toBe(1.25);
    expect(marksFor(0, 10, 4)).toBe(0);
  });

  it("gives up to 1000 points, more for faster answers, none for wrong ones", () => {
    expect(pointsFor(1, 0, 20000)).toBe(1000);
    expect(pointsFor(1, 20000, 20000)).toBe(500);
    expect(pointsFor(1, 10000, 20000)).toBe(750);
    expect(pointsFor(0.5, 0, 20000)).toBe(500);
    expect(pointsFor(0, 0, 20000)).toBe(0);
    expect(pointsFor(1, 99999, 20000)).toBe(500);
  });

  it("ranks by points, then marks, sharing a rank on a tie", () => {
    const ranked = rankPlayers([
      { id: "a", name: "Asha", emoji: "🦁", points: 900, marks: 4 },
      { id: "b", name: "Bile", emoji: "🐯", points: 1500, marks: 6 },
      { id: "c", name: "Cali", emoji: "🦊", points: 900, marks: 4 },
      { id: "d", name: "Dahir", emoji: "🐼", points: 900, marks: 5 },
    ]);
    expect(ranked.map((p) => [p.id, p.rank])).toEqual([
      ["b", 1],
      ["d", 2],
      ["a", 3],
      ["c", 3],
    ]);
  });
});

describe("effectivePhase", () => {
  const base = { status: "QUESTION" as const, questionStartedAt: new Date(0), timeLimitSec: 20, players: 3, answered: 1 };
  it("stays on the question while time is left and not everyone has answered", () => {
    expect(effectivePhase({ ...base, now: 5000 })).toBe("QUESTION");
  });
  it("reveals when the time is up", () => {
    expect(effectivePhase({ ...base, now: 20000 })).toBe("REVEAL");
  });
  it("reveals early when everyone has answered", () => {
    expect(effectivePhase({ ...base, answered: 3, now: 5000 })).toBe("REVEAL");
  });
  it("passes other states through", () => {
    expect(effectivePhase({ ...base, status: "LOBBY", now: 0 })).toBe("LOBBY");
    expect(effectivePhase({ ...base, status: "FINISHED", now: 0 })).toBe("FINISHED");
  });
});
