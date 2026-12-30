import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import { buildLeaderboard, challengePhase, type ChallengePhase } from "@/lib/challenge";
import type { CodingLanguageValue } from "@/lib/coding";

// Server-only helpers for the public contestant page (/challenge/[token]).

export function sessionHash(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

export interface ChallengePublicInfo {
  title: string;
  subject: string | null;
  language: CodingLanguageValue;
  startsAt: string;
  endsAt: string;
  classes: string[];
}

// What anyone with the link may see before signing in. The task itself
// (instructions, picture) is shown only to a contestant once it has started.
export async function getChallengePublicInfo(token: string): Promise<ChallengePublicInfo | null> {
  const c = await prisma.codingChallenge.findFirst({
    where: { token, deletedAt: null },
    include: { course: { select: { name: true } }, teams: { include: { class: { select: { name: true } } } } },
  });
  if (!c) return null;
  return {
    title: c.title,
    subject: c.course?.name ?? null,
    language: c.language,
    startsAt: c.startsAt.toISOString(),
    endsAt: c.endsAt.toISOString(),
    classes: c.teams.map((t) => t.class.name).sort(),
  };
}

export interface PublicStandings {
  classes: { className: string; total: number; rank: number }[];
  top: { rank: number; fullName: string; className: string; score: number | null }[];
}

// Shown on the public page after the end, once the admin publishes results.
export async function getPublicStandings(token: string): Promise<PublicStandings | null> {
  const c = await prisma.codingChallenge.findFirst({
    where: { token, deletedAt: null, resultsPublished: true },
    include: {
      teams: { include: { class: { select: { name: true } } } },
      contestants: { include: { student: { select: { studentNo: true, fullName: true } } } },
    },
  });
  if (!c || challengePhase(c.startsAt, c.endsAt) !== "ENDED") return null;
  const board = buildLeaderboard(
    c.teams.map((t) => ({ id: t.id, className: t.class.name })),
    c.contestants.map((x) => ({
      id: x.id,
      teamId: x.teamId,
      studentNo: x.student.studentNo,
      fullName: x.student.fullName,
      score: x.score === null ? null : Number(x.score),
      submittedAt: x.submittedAt,
    }))
  );
  return {
    classes: board.classes.map((r) => ({ className: r.className, total: r.total, rank: r.rank })),
    // Names only — never student IDs — on a public page.
    top: board.individuals.slice(0, 10).map((r) => ({
      rank: r.rank,
      fullName: r.fullName,
      className: r.className,
      score: r.score,
    })),
  };
}

export type { ChallengePhase };
