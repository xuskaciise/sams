"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { LANGUAGE_META, readFiles, sanitizeFiles, withAssets, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import {
  SESSION_KEY_PATTERN,
  VIOLATION_REASONS,
  applyViolation,
  canStillSave,
  challengePhase,
  type ChallengePhase,
} from "@/lib/challenge";
import { getPublicStandings, sessionHash, type PublicStandings } from "@/lib/challenge-server";

// PUBLIC Server Actions (no session) — a documented exception to "every
// action starts with requirePermission", like /code/[token] and /quiz.
// Every call re-resolves the contestant from (token, student ID, browser
// session key) and re-checks the time window, the lock and the submitted
// state on the server; the page's own state is cosmetic. Only students the
// admin registered as contestants can get in.
const WINDOW = 15 * 60 * 1000;
const perIpWrong = createAttemptLimiter(60, WINDOW);
const perIpCalls = createAttemptLimiter(20_000, WINDOW);

const identity = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
  sessionKey: z.string().regex(SESSION_KEY_PATTERN),
});
type Identity = z.input<typeof identity>;

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

type Fail = {
  ok: false;
  reason: "INVALID" | "LOCKED_OUT" | "NO_MATCH" | "NOT_LEADER";
  retryInMinutes?: number;
  // NOT_LEADER: who leads this student's team (they sign in instead).
  leaderName?: string;
};

async function resolve(input: Identity): Promise<
  | Fail
  | {
      ok: true;
      ip: string;
      hash: string;
      c: NonNullable<Awaited<ReturnType<typeof findContestant>>>;
    }
> {
  const parsed = identity.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const ip = await clientIp();
  const lockedMs = Math.max(perIpWrong.isLocked(ip), perIpCalls.isLocked(ip));
  if (lockedMs > 0) return { ok: false, reason: "LOCKED_OUT", retryInMinutes: Math.ceil(lockedMs / 60000) };
  perIpCalls.fail(ip);
  const c = await findContestant(parsed.data.token, parsed.data.studentNo);
  if (!c) {
    perIpWrong.fail(ip);
    return { ok: false, reason: "NO_MATCH" };
  }
  // Only the team leader's ID opens the editor — one computer per class.
  if (!c.isLeader) {
    const leader = c.team.contestants.find((m) => m.isLeader);
    return { ok: false, reason: "NOT_LEADER", leaderName: leader?.student.fullName };
  }
  return { ok: true, ip, hash: sessionHash(parsed.data.sessionKey), c };
}

function findContestant(token: string, studentNo: string) {
  return prisma.codingChallengeContestant.findFirst({
    where: {
      challenge: { token, deletedAt: null },
      student: { studentNo: { equals: studentNo.trim(), mode: "insensitive" } },
    },
    include: {
      challenge: true,
      student: { select: { fullName: true, studentNo: true } },
      team: {
        include: {
          class: { select: { name: true } },
          contestants: {
            select: { isLeader: true, student: { select: { fullName: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
}

export type SeatState = "NOT_STARTED" | "CODING" | "SUBMITTED" | "LOCKED" | "OTHER_COMPUTER";

function seatState(c: { status: string; lockedAt: Date | null; startedAt: Date | null; sessionHash: string | null }, hash: string): SeatState {
  if (c.status === "SUBMITTED") return "SUBMITTED";
  if (c.lockedAt) return "LOCKED";
  if (!c.startedAt) return "NOT_STARTED";
  if (c.sessionHash && c.sessionHash !== hash) return "OTHER_COMPUTER";
  return "CODING";
}

export interface SeatInfo {
  fullName: string;
  className: string;
  // The other students on the team (they code together on this computer).
  members: string[];
  phase: ChallengePhase;
  startsAt: string;
  endsAt: string;
  state: SeatState;
  violations: number;
}

function seatInfo(c: NonNullable<Awaited<ReturnType<typeof findContestant>>>, hash: string): SeatInfo {
  return {
    fullName: c.student.fullName,
    className: c.team.class.name,
    members: c.team.contestants.filter((m) => !m.isLeader).map((m) => m.student.fullName),
    phase: challengePhase(c.challenge.startsAt, c.challenge.endsAt),
    startsAt: c.challenge.startsAt.toISOString(),
    endsAt: c.challenge.endsAt.toISOString(),
    state: seatState(c, hash),
    violations: c.violations,
  };
}

// Step 1: the student types their ID — are they a contestant, and where are they?
export async function enterChallenge(input: Identity): Promise<Fail | { ok: true; seat: SeatInfo }> {
  const r = await resolve(input);
  if (!r.ok) return r;
  return { ok: true, seat: seatInfo(r.c, r.hash) };
}

export interface ChallengeWorkspace {
  title: string;
  instructions: string;
  imageDataUrl: string | null;
  language: CodingLanguageValue;
  className: string;
  files: CodingFile[];
  // The admin's images (read-only, under assets/) and example code whose
  // result is the "Expected design" tab.
  assetNames: string[];
  sample: CodingFile[] | null;
  // When the server last stored this team's work (the browser keeps its own
  // copy too and restores it if it is newer — e.g. after the internet dropped).
  lastSavedAt: string | null;
  endsAt: string;
  violations: number;
  locked: boolean;
  warnedForReload: boolean;
}

export type StartResult =
  | Fail
  | { ok: false; reason: "NOT_LIVE" | "SUBMITTED" | "LOCKED" | "OTHER_COMPUTER"; seat: SeatInfo }
  | { ok: true; workspace: ChallengeWorkspace; seat: SeatInfo };

// Step 2 (only while the challenge is live, from full screen): opens the
// editor. The first open starts the clock for this seat; opening it AGAIN on
// the same computer means the page was left or reloaded — that counts as a
// violation. Another computer is refused until an admin resets the seat.
export async function startChallenge(input: Identity): Promise<StartResult> {
  const r = await resolve(input);
  if (!r.ok) return r;
  const { c, hash } = r;
  const seat = seatInfo(c, hash);
  if (seat.phase !== "LIVE") return { ok: false, reason: "NOT_LIVE", seat };
  if (seat.state === "SUBMITTED" || seat.state === "LOCKED" || seat.state === "OTHER_COMPUTER") {
    return { ok: false, reason: seat.state, seat };
  }

  const now = new Date();
  const ua = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  let violations = c.violations;
  let locked = false;
  let warnedForReload = false;

  if (!c.startedAt) {
    await prisma.codingChallengeContestant.update({
      where: { id: c.id },
      data: {
        startedAt: now,
        sessionHash: hash,
        userAgent: ua,
        lastSeenAt: now,
        files: c.files ?? LANGUAGE_META[c.challenge.language].starter,
      },
    });
    await audit({
      action: "CODING_CHALLENGE_STARTED",
      entity: "CodingChallenge",
      entityId: c.challengeId,
      newValue: { studentNo: c.student.studentNo },
      ipAddress: r.ip,
    });
  } else if (!c.sessionHash) {
    // An admin reset the seat (new computer) or unlocked it: no penalty.
    await prisma.codingChallengeContestant.update({
      where: { id: c.id },
      data: { sessionHash: hash, userAgent: ua, lastSeenAt: now },
    });
  } else {
    const v = applyViolation({ violations: c.violations, lastViolationAt: c.lastViolationAt, lockedAt: c.lockedAt }, now);
    violations = v.violations;
    locked = v.lock;
    warnedForReload = v.counted;
    await prisma.codingChallengeContestant.update({
      where: { id: c.id },
      data: {
        lastSeenAt: now,
        ...(v.counted
          ? {
              violations: v.violations,
              lastViolation: VIOLATION_REASONS.RELOAD,
              lastViolationAt: now,
              lockedAt: v.lock ? now : null,
            }
          : {}),
      },
    });
    if (v.lock) await auditLock(c.challengeId, c.student.studentNo, VIOLATION_REASONS.RELOAD, r.ip);
  }

  const fresh = c.files ?? LANGUAGE_META[c.challenge.language].starter;
  return {
    ok: true,
    seat: { ...seat, violations, state: locked ? "LOCKED" : "CODING" },
    workspace: {
      title: c.challenge.title,
      instructions: c.challenge.instructions,
      imageDataUrl: c.challenge.imageDataUrl,
      language: c.challenge.language,
      className: c.team.class.name,
      files: withAssets(readFiles(fresh), readFiles(c.challenge.assetFiles)),
      assetNames: readFiles(c.challenge.assetFiles).map((f) => f.name),
      sample: readFiles(c.challenge.sampleFiles).length ? readFiles(c.challenge.sampleFiles) : null,
      lastSavedAt: c.lastSavedAt?.toISOString() ?? null,
      endsAt: c.challenge.endsAt.toISOString(),
      violations,
      locked,
      warnedForReload,
    },
  };
}

async function auditLock(challengeId: string, studentNo: string, reason: string, ip: string) {
  await audit({
    action: "CODING_CHALLENGE_CONTESTANT_LOCKED",
    entity: "CodingChallenge",
    entityId: challengeId,
    newValue: { studentNo, reason },
    ipAddress: ip,
  });
}

// The team's own files: the admin's images are never stored with their work
// (they're added back on every open).
function ownFiles(input: unknown, assets: unknown, language: CodingLanguageValue) {
  const assetNames = new Set(readFiles(assets).map((f) => f.name.toLowerCase()));
  return sanitizeFiles(
    readFiles(input).filter((f) => !assetNames.has(f.name.toLowerCase())),
    language
  );
}

type WorkFail = Fail | { ok: false; reason: "NOT_CODING" | "TIME_UP" | "BAD_FILES"; state?: SeatState };

// The seat must be open (started, not locked/submitted) on THIS computer.
async function resolveCoding(input: Identity) {
  const r = await resolve(input);
  if (!r.ok) return r;
  const state = seatState(r.c, r.hash);
  if (state !== "CODING") return { ok: false as const, reason: "NOT_CODING" as const, state };
  return r;
}

export async function saveChallengeWork(
  input: Identity & { files: unknown }
): Promise<WorkFail | { ok: true; savedAt: string; endsAt: string }> {
  const r = await resolveCoding(input);
  if (!r.ok) return r;
  if (!canStillSave(r.c.challenge.endsAt)) return { ok: false, reason: "TIME_UP" };
  const files = ownFiles(input.files, r.c.challenge.assetFiles, r.c.challenge.language);
  if (!files) return { ok: false, reason: "BAD_FILES" };
  const now = new Date();
  await prisma.codingChallengeContestant.update({
    where: { id: r.c.id },
    data: { files, lastSavedAt: now, lastSeenAt: now },
  });
  return { ok: true, savedAt: now.toISOString(), endsAt: r.c.challenge.endsAt.toISOString() };
}

// Still here? (last seen for the admin, and picks up a changed end time).
export async function challengeHeartbeat(input: Identity): Promise<WorkFail | { ok: true; endsAt: string; violations: number }> {
  const r = await resolveCoding(input);
  if (!r.ok) return r;
  await prisma.codingChallengeContestant.update({ where: { id: r.c.id }, data: { lastSeenAt: new Date() } });
  return { ok: true, endsAt: r.c.challenge.endsAt.toISOString(), violations: r.c.violations };
}

const violationKind = z.enum(["FULLSCREEN", "TAB", "WINDOW", "PASTE", "DEVTOOLS"]);

// The page saw the contestant leave full screen / the tab / the window, or
// paste code from outside. First time: a warning. Second time: locked (the
// work sent along is saved first).
export async function reportChallengeViolation(
  input: Identity & { kind: string; files?: unknown }
): Promise<WorkFail | { ok: true; counted: boolean; violations: number; locked: boolean }> {
  const kind = violationKind.safeParse(input.kind);
  if (!kind.success) return { ok: false, reason: "INVALID" };
  const r = await resolveCoding(input);
  if (!r.ok) return r;
  if (challengePhase(r.c.challenge.startsAt, r.c.challenge.endsAt) !== "LIVE") {
    return { ok: true, counted: false, violations: r.c.violations, locked: false };
  }
  const now = new Date();
  const paste = kind.data === "PASTE" ? { pasteAttempts: { increment: 1 } } : {};
  const v = applyViolation({ violations: r.c.violations, lastViolationAt: r.c.lastViolationAt, lockedAt: r.c.lockedAt }, now);
  if (!v.counted) {
    // A paste right after another warning: not a new warning, but still counted.
    if (kind.data === "PASTE") await prisma.codingChallengeContestant.update({ where: { id: r.c.id }, data: paste });
    return { ok: true, counted: false, violations: r.c.violations, locked: false };
  }
  const files =
    v.lock && input.files !== undefined ? ownFiles(input.files, r.c.challenge.assetFiles, r.c.challenge.language) : null;
  const reason = VIOLATION_REASONS[kind.data];
  await prisma.codingChallengeContestant.update({
    where: { id: r.c.id },
    data: {
      violations: v.violations,
      lastViolation: reason,
      lastViolationAt: now,
      lastSeenAt: now,
      ...paste,
      ...(v.lock ? { lockedAt: now } : {}),
      ...(files ? { files, lastSavedAt: now } : {}),
    },
  });
  if (v.lock) await auditLock(r.c.challengeId, r.c.student.studentNo, reason, r.ip);
  return { ok: true, counted: true, violations: v.violations, locked: v.lock };
}

export async function submitChallengeWork(
  input: Identity & { files: unknown }
): Promise<WorkFail | { ok: true; submittedAt: string }> {
  const r = await resolveCoding(input);
  if (!r.ok) return r;
  if (!canStillSave(r.c.challenge.endsAt)) return { ok: false, reason: "TIME_UP" };
  const files = ownFiles(input.files, r.c.challenge.assetFiles, r.c.challenge.language);
  if (!files) return { ok: false, reason: "BAD_FILES" };
  const now = new Date();
  await prisma.codingChallengeContestant.update({
    where: { id: r.c.id },
    data: {
      files,
      lastSavedAt: now,
      lastSeenAt: now,
      status: "SUBMITTED",
      submittedAt: now,
    },
  });
  await audit({
    action: "CODING_CHALLENGE_SUBMITTED",
    entity: "CodingChallenge",
    entityId: r.c.challengeId,
    newValue: { studentNo: r.c.student.studentNo },
    ipAddress: r.ip,
  });
  return { ok: true, submittedAt: now.toISOString() };
}

// The published results, polled by the contestants' page after the end so
// the results open by themselves the moment the organiser shows them. Only
// what the page already shows once published (class, points, percent, rank).
export async function getChallengeResults(token: string): Promise<PublicStandings | null> {
  const t = z.string().min(8).max(64).safeParse(token);
  if (!t.success) return null;
  const ip = await clientIp();
  if (perIpCalls.isLocked(ip) > 0) return null;
  perIpCalls.fail(ip);
  return getPublicStandings(t.data);
}
