"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  autoScoreUpdate,
  lookStillValid,
  readAutoDetail,
  workHash,
  type AutoScoreParts,
  type LookScore,
} from "@/lib/challenge-score";
import { formatClassLabel } from "@/lib/class-label";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isValidLogoDataUrl, zonedLocalToUtc } from "@/lib/events";
import { CAMPUS_TIME_ZONE } from "@/lib/timetable-now";
import { newCodingToken } from "@/lib/coding-server";
import { LANGUAGE_META, readFiles, sanitizeAssets, sanitizeFiles, withAssets, type CodingFile, type CodingLanguageValue } from "@/lib/coding";
import { challengePhase } from "@/lib/challenge";
import { challengeSchema, scoreSchema, teamSchema, type ChallengeInput } from "./schema";

// Coding challenges are a competition between classes, not an assessment:
// scores never reach Results, so this is an ADMIN tool on its own key
// (challenge.manage). Every action checks it first.
const KEY = "challenge.manage" as const;

function paths(id?: string) {
  revalidatePath("/admin/challenges");
  if (id) revalidatePath(`/admin/challenges/${id}`);
}

async function ownChallenge(id: string) {
  const c = await prisma.codingChallenge.findFirst({ where: { id, deletedAt: null } });
  if (!c) throw new Error("NOT_FOUND");
  return c;
}

function readInput(input: ChallengeInput) {
  const data = challengeSchema.parse(input);
  const startsAt = zonedLocalToUtc(data.startsLocal, CAMPUS_TIME_ZONE);
  if (!startsAt) throw new Error("INVALID_INPUT");
  if (data.imageDataUrl && !isValidLogoDataUrl(data.imageDataUrl)) throw new Error("INVALID_IMAGE");
  const endsAt = new Date(startsAt.getTime() + data.durationMinutes * 60_000);
  return { data, startsAt, endsAt, extras: sampleAndAssets(data) };
}

// Same rules as coding assignments: the example must be valid files for the
// language (and runnable in the browser); images only for web languages.
function sampleAndAssets(data: ReturnType<typeof challengeSchema.parse>) {
  const sample = data.sampleFiles.filter((f) => f.content.trim() !== "");
  let sampleFiles: CodingFile[] | typeof Prisma.DbNull = Prisma.DbNull;
  if (sample.length > 0) {
    if (LANGUAGE_META[data.language].run === "none") throw new Error("INVALID_SAMPLE");
    const clean = sanitizeFiles(sample, data.language);
    if (!clean) throw new Error("INVALID_SAMPLE");
    sampleFiles = clean;
  }
  let assetFiles: CodingFile[] | typeof Prisma.DbNull = Prisma.DbNull;
  if (data.assetFiles.length > 0) {
    if (LANGUAGE_META[data.language].run !== "web") throw new Error("INVALID_ASSETS");
    const clean = sanitizeAssets(data.assetFiles);
    if (!clean) throw new Error("INVALID_ASSETS");
    assetFiles = clean;
  }
  return { sampleFiles, assetFiles };
}

async function assertCourse(courseId: string | null) {
  if (!courseId) return;
  const c = await prisma.course.findFirst({ where: { id: courseId, deletedAt: null }, select: { id: true } });
  if (!c) throw new Error("COURSE_NOT_FOUND");
}

export async function createChallenge(input: ChallengeInput): Promise<{ id: string }> {
  const user = await requirePermission(KEY);
  const { data, startsAt, endsAt, extras } = readInput(input);
  if (endsAt.getTime() <= Date.now()) throw new Error("ENDS_IN_PAST");
  await assertCourse(data.courseId);
  const c = await prisma.codingChallenge.create({
    data: {
      title: data.title,
      courseId: data.courseId,
      language: data.language,
      instructions: data.instructions,
      imageDataUrl: data.imageDataUrl || null,
      ...extras,
      startsAt,
      endsAt,
      maxScore: data.maxScore,
      token: newCodingToken(),
      createdById: user.id,
    },
  });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CREATED",
    entity: "CodingChallenge",
    entityId: c.id,
    newValue: { title: c.title, language: c.language, startsAt, endsAt, courseId: c.courseId },
  });
  paths(c.id);
  return { id: c.id };
}

export async function updateChallenge(id: string, input: ChallengeInput) {
  const user = await requirePermission(KEY);
  const old = await ownChallenge(id);
  const { data, startsAt, endsAt, extras } = readInput(input);
  await assertCourse(data.courseId);
  const started = await prisma.codingChallengeContestant.count({ where: { challengeId: id, startedAt: { not: null } } });
  if (started > 0) {
    // Once someone is coding, only the end time, wording and scoring may change.
    if (data.language !== old.language) throw new Error("LANGUAGE_LOCKED");
    if (startsAt.getTime() !== old.startsAt.getTime()) throw new Error("START_LOCKED");
  }
  if (endsAt.getTime() < old.endsAt.getTime() && endsAt.getTime() <= Date.now()) throw new Error("ENDS_IN_PAST");
  const updated = await prisma.codingChallenge.update({
    where: { id },
    data: {
      title: data.title,
      courseId: data.courseId,
      language: data.language,
      instructions: data.instructions,
      imageDataUrl: data.imageDataUrl || null,
      ...extras,
      startsAt,
      endsAt,
      maxScore: data.maxScore,
    },
  });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_UPDATED",
    entity: "CodingChallenge",
    entityId: id,
    oldValue: { title: old.title, language: old.language, startsAt: old.startsAt, endsAt: old.endsAt, maxScore: old.maxScore },
    newValue: {
      title: updated.title,
      language: updated.language,
      startsAt: updated.startsAt,
      endsAt: updated.endsAt,
      maxScore: updated.maxScore,
    },
  });
  paths(id);
}

export async function deleteChallenge(id: string) {
  const user = await requirePermission(KEY);
  const c = await ownChallenge(id);
  await prisma.codingChallenge.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit({ userId: user.id, action: "CODING_CHALLENGE_DELETED", entity: "CodingChallenge", entityId: id, oldValue: { title: c.title } });
  paths(id);
}

export async function setChallengeResultsPublished(id: string, published: boolean) {
  const user = await requirePermission(KEY);
  await ownChallenge(id);
  await prisma.codingChallenge.update({ where: { id }, data: { resultsPublished: published } });
  await audit({
    userId: user.id,
    action: published ? "CODING_CHALLENGE_RESULTS_PUBLISHED" : "CODING_CHALLENGE_RESULTS_HIDDEN",
    entity: "CodingChallenge",
    entityId: id,
  });
  paths(id);
}

// ── Classes taking part ───────────────────────────────────────────────

export async function addChallengeTeam(input: { challengeId: string; classId: string; maxContestants: number }) {
  const user = await requirePermission(KEY);
  const data = teamSchema.parse(input);
  await ownChallenge(data.challengeId);
  const cls = await prisma.class.findFirst({ where: { id: data.classId, deletedAt: null }, select: { id: true, name: true } });
  if (!cls) throw new Error("CLASS_NOT_FOUND");
  const exists = await prisma.codingChallengeTeam.findFirst({
    where: { challengeId: data.challengeId, classId: data.classId },
    select: { id: true },
  });
  if (exists) throw new Error("CLASS_ALREADY_IN");
  const team = await prisma.codingChallengeTeam.create({ data });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CLASS_ADDED",
    entity: "CodingChallenge",
    entityId: data.challengeId,
    newValue: { classId: cls.id, className: cls.name, maxContestants: data.maxContestants },
  });
  paths(data.challengeId);
  return { id: team.id };
}

async function ownTeam(teamId: string) {
  const team = await prisma.codingChallengeTeam.findFirst({
    where: { id: teamId, challenge: { deletedAt: null } },
    include: { _count: { select: { contestants: true } } },
  });
  if (!team) throw new Error("NOT_FOUND");
  return team;
}

export async function updateChallengeTeam(teamId: string, maxContestants: number) {
  const user = await requirePermission(KEY);
  const team = await ownTeam(teamId);
  const max = teamSchema.shape.maxContestants.parse(maxContestants);
  if (max < team._count.contestants) throw new Error("BELOW_CONTESTANTS");
  await prisma.codingChallengeTeam.update({ where: { id: teamId }, data: { maxContestants: max } });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CLASS_UPDATED",
    entity: "CodingChallenge",
    entityId: team.challengeId,
    oldValue: { maxContestants: team.maxContestants },
    newValue: { maxContestants: max },
  });
  paths(team.challengeId);
}

export async function removeChallengeTeam(teamId: string) {
  const user = await requirePermission(KEY);
  const team = await ownTeam(teamId);
  const started = await prisma.codingChallengeContestant.count({ where: { teamId, startedAt: { not: null } } });
  if (started > 0) throw new Error("CONTESTANT_STARTED");
  await prisma.codingChallengeTeam.delete({ where: { id: teamId } });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CLASS_REMOVED",
    entity: "CodingChallenge",
    entityId: team.challengeId,
    oldValue: { classId: team.classId },
  });
  paths(team.challengeId);
}

// ── Contestants ───────────────────────────────────────────────────────

export async function addChallengeContestant(teamId: string, studentId: string) {
  const user = await requirePermission(KEY);
  const team = await ownTeam(teamId);
  if (team._count.contestants >= team.maxContestants) throw new Error("TEAM_FULL");
  // The student must currently be in this class and active.
  const student = await prisma.student.findFirst({
    where: { id: studentId, classId: team.classId, isActive: true },
    select: { id: true, studentNo: true, fullName: true },
  });
  if (!student) throw new Error("STUDENT_NOT_IN_CLASS");
  const taken = await prisma.codingChallengeContestant.findFirst({
    where: { challengeId: team.challengeId, studentId },
    select: { id: true },
  });
  if (taken) throw new Error("ALREADY_CONTESTANT");
  // The first student added leads the team (the admin can change it).
  const hasLeader = await prisma.codingChallengeContestant.count({ where: { teamId, isLeader: true } });
  const c = await prisma.codingChallengeContestant.create({
    data: { challengeId: team.challengeId, teamId, studentId, isLeader: hasLeader === 0 },
  });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CONTESTANT_ADDED",
    entity: "CodingChallenge",
    entityId: team.challengeId,
    newValue: { studentNo: student.studentNo, fullName: student.fullName, teamId },
  });
  paths(team.challengeId);
  return { id: c.id };
}

async function ownContestant(id: string) {
  const c = await prisma.codingChallengeContestant.findFirst({
    where: { id, challenge: { deletedAt: null } },
    include: { student: { select: { studentNo: true, fullName: true } }, challenge: true },
  });
  if (!c) throw new Error("NOT_FOUND");
  return c;
}

export async function removeChallengeContestant(id: string) {
  const user = await requirePermission(KEY);
  const c = await ownContestant(id);
  if (c.startedAt) throw new Error("CONTESTANT_STARTED");
  // Removing the leader: the next student (first added) leads instead.
  const next = c.isLeader
    ? await prisma.codingChallengeContestant.findFirst({
        where: { teamId: c.teamId, id: { not: id } },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      })
    : null;
  await prisma.$transaction([
    prisma.codingChallengeContestant.delete({ where: { id } }),
    ...(next ? [prisma.codingChallengeContestant.update({ where: { id: next.id }, data: { isLeader: true } })] : []),
  ]);
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CONTESTANT_REMOVED",
    entity: "CodingChallenge",
    entityId: c.challengeId,
    oldValue: { studentNo: c.student.studentNo },
  });
  paths(c.challengeId);
}

// Make this student the team's leader — the only ID that opens the team's
// editor. Not once the current leader has started (the team's work is theirs).
export async function setChallengeTeamLeader(id: string) {
  const user = await requirePermission(KEY);
  const c = await ownContestant(id);
  if (c.isLeader) return;
  const current = await prisma.codingChallengeContestant.findFirst({
    where: { teamId: c.teamId, isLeader: true },
    include: { student: { select: { studentNo: true } } },
  });
  if (current?.startedAt) throw new Error("LEADER_STARTED");
  await prisma.$transaction([
    prisma.codingChallengeContestant.updateMany({ where: { teamId: c.teamId, isLeader: true }, data: { isLeader: false } }),
    prisma.codingChallengeContestant.update({ where: { id }, data: { isLeader: true } }),
  ]);
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_LEADER_CHANGED",
    entity: "CodingChallenge",
    entityId: c.challengeId,
    oldValue: { leader: current?.student.studentNo ?? null },
    newValue: { leader: c.student.studentNo, teamId: c.teamId },
  });
  paths(c.challengeId);
}

// Unlock a locked editor (the admin decided it was a mistake): the warning
// count starts again from zero and the seat may open on any computer.
export async function unlockChallengeContestant(id: string) {
  const user = await requirePermission(KEY);
  const c = await ownContestant(id);
  if (c.status === "SUBMITTED") throw new Error("ALREADY_SUBMITTED");
  await prisma.codingChallengeContestant.update({
    where: { id },
    data: { lockedAt: null, violations: 0, lastViolationAt: null, sessionHash: null },
  });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_CONTESTANT_UNLOCKED",
    entity: "CodingChallenge",
    entityId: c.challengeId,
    oldValue: { studentNo: c.student.studentNo, violations: c.violations, lastViolation: c.lastViolation, lockedAt: c.lockedAt },
  });
  paths(c.challengeId);
}

// Let the contestant continue on another computer (the first one broke).
export async function resetChallengeComputer(id: string) {
  const user = await requirePermission(KEY);
  const c = await ownContestant(id);
  await prisma.codingChallengeContestant.update({ where: { id }, data: { sessionHash: null } });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_COMPUTER_RESET",
    entity: "CodingChallenge",
    entityId: c.challengeId,
    oldValue: { studentNo: c.student.studentNo, userAgent: c.userAgent },
  });
  paths(c.challengeId);
}

export async function scoreChallengeContestant(input: { contestantId: string; score: number | null; note: string }) {
  const user = await requirePermission(KEY);
  const data = scoreSchema.parse(input);
  const c = await ownContestant(data.contestantId);
  if (data.score !== null && data.score > c.challenge.maxScore) throw new Error("SCORE_ABOVE_MAX");
  const manual = data.score === null ? null : Math.round(data.score * 100) / 100;
  // Clearing the box goes back to the automatic score, when there is one.
  const auto = c.autoScore === null ? null : Number(c.autoScore);
  const score = manual ?? auto;
  await prisma.codingChallengeContestant.update({
    where: { id: c.id },
    data: {
      score,
      judgeNote: data.note || null,
      scoredAt: score === null ? null : new Date(),
      scoredById: manual === null ? null : user.id,
    },
  });
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_SCORED",
    entity: "CodingChallenge",
    entityId: c.challengeId,
    oldValue: { studentNo: c.student.studentNo, score: c.score === null ? null : Number(c.score) },
    newValue: { studentNo: c.student.studentNo, score },
  });
  paths(c.challengeId);
}

// ── Live data for the admin page (polled) ─────────────────────────────

export interface MonitorRow {
  id: string;
  teamId: string;
  studentNo: string;
  fullName: string;
  status: "NOT_STARTED" | "CODING" | "SUBMITTED" | "LOCKED";
  violations: number;
  lastViolation: string | null;
  lastViolationAt: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  lastSeenAt: string | null;
  lastSavedAt: string | null;
  userAgent: string | null;
  hasComputer: boolean;
  members: { studentNo: string; fullName: string }[];
  score: number | null;
  judgeNote: string | null;
  codeChars: number;
  pasteAttempts: number;
  // Automatic comparison with the example (null = not scored that way yet).
  autoScore: number | null;
  autoParts: AutoScoreParts | null;
  // true = a judge gave the score by hand; false = it's the automatic one.
  judged: boolean;
  // The two halves of the automatic score: the code comparison and how the
  // rendered page looks (measured in the admin's browser; null = not yet).
  codePercent: number | null;
  look: LookScore | null;
  // The page should be looked at (again): it has work and no up-to-date look.
  lookPending: boolean;
}

export async function getChallengeMonitor(challengeId: string): Promise<{ rows: MonitorRow[]; now: string }> {
  await requirePermission(KEY);
  await ownChallenge(challengeId);
  const all = await prisma.codingChallengeContestant.findMany({
    where: { challengeId },
    include: { student: { select: { studentNo: true, fullName: true } } },
    orderBy: { createdAt: "asc" },
  });
  // One row per team: the leader's seat holds the team's work and score.
  const list = all.filter((c) => c.isLeader);
  const challenge = await prisma.codingChallenge.findUnique({
    where: { id: challengeId },
    select: { language: true, sampleFiles: true },
  });
  const canLook = !!challenge && LANGUAGE_META[challenge.language].run === "web" && readFiles(challenge.sampleFiles).length > 0;
  return {
    now: new Date().toISOString(),
    rows: list.map((c) => {
      const files = readFiles(c.files);
      const detail = readAutoDetail(c.autoScoreDetail);
      const look = detail?.look ?? null;
      const hasWork = files.some((f) => !f.name.endsWith("/") && f.content.trim() !== "");
      return {
      id: c.id,
      teamId: c.teamId,
      studentNo: c.student.studentNo,
      fullName: c.student.fullName,
      status: c.status === "SUBMITTED" ? "SUBMITTED" : c.lockedAt ? "LOCKED" : c.startedAt ? "CODING" : "NOT_STARTED",
      violations: c.violations,
      lastViolation: c.lastViolation,
      lastViolationAt: c.lastViolationAt?.toISOString() ?? null,
      startedAt: c.startedAt?.toISOString() ?? null,
      submittedAt: c.submittedAt?.toISOString() ?? null,
      lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
      lastSavedAt: c.lastSavedAt?.toISOString() ?? null,
      userAgent: c.userAgent,
      hasComputer: c.sessionHash !== null,
      members: all
        .filter((m) => m.teamId === c.teamId && !m.isLeader)
        .map((m) => ({ studentNo: m.student.studentNo, fullName: m.student.fullName })),
      score: c.score === null ? null : Number(c.score),
      judgeNote: c.judgeNote,
      codeChars: files.reduce((n, f) => n + (f.name.endsWith("/") ? 0 : f.content.length), 0),
      pasteAttempts: c.pasteAttempts,
      autoScore: c.autoScore === null ? null : Number(c.autoScore),
      autoParts: detail?.parts ?? null,
      judged: c.scoredById !== null,
      codePercent: detail?.codePercent ?? null,
      look,
      lookPending: canLook && !!c.startedAt && hasWork && (!look || look.hash !== workHash(files)),
      };
    }),
  };
}

export async function getContestantWork(id: string): Promise<{
  files: CodingFile[];
  language: CodingLanguageValue;
  phase: ReturnType<typeof challengePhase>;
}> {
  await requirePermission(KEY);
  const c = await ownContestant(id);
  return {
    // The admin's images are added back so the work's preview shows them.
    files: withAssets(readFiles(c.files), readFiles(c.challenge.assetFiles)),
    language: c.challenge.language,
    phase: challengePhase(c.challenge.startsAt, c.challenge.endsAt),
  };
}

// ── Live screen (projector view) ──────────────────────────────────────

export interface ScreenTeam {
  teamId: string;
  className: string;
  leader: string | null;
  members: string[];
  status: "NOT_STARTED" | "CODING" | "SUBMITTED" | "LOCKED";
  online: boolean;
  violations: number;
  lastViolation: string | null;
  pasteAttempts: number;
  codeChars: number;
  lastSavedAt: string | null;
  // The team's own files (the admin's images are sent once, separately).
  files: CodingFile[];
  score: number | null;
}

export interface ChallengeScreen {
  now: string;
  title: string;
  subject: string | null;
  language: CodingLanguageValue;
  startsAt: string;
  endsAt: string;
  maxScore: number;
  resultsPublished: boolean;
  teams: ScreenTeam[];
}

const SCREEN_ONLINE_MS = 45_000;

// One row per class (its leader's seat), polled by the live screen. Images are
// left out — `getChallengeScreenAssets` sends them once.
export async function getChallengeScreen(challengeId: string): Promise<ChallengeScreen> {
  await requirePermission(KEY);
  const c = await prisma.codingChallenge.findFirst({
    where: { id: challengeId, deletedAt: null },
    include: {
      course: { select: { name: true } },
      teams: {
        orderBy: { createdAt: "asc" },
        include: {
          class: { select: { name: true, currentSemesterNumber: true } },
          contestants: {
            orderBy: { createdAt: "asc" },
            include: { student: { select: { fullName: true } } },
          },
        },
      },
    },
  });
  if (!c) throw new Error("NOT_FOUND");
  const now = Date.now();
  return {
    now: new Date(now).toISOString(),
    title: c.title,
    subject: c.course?.name ?? null,
    language: c.language,
    startsAt: c.startsAt.toISOString(),
    endsAt: c.endsAt.toISOString(),
    maxScore: c.maxScore,
    resultsPublished: c.resultsPublished,
    teams: c.teams.map((t) => {
      const lead = t.contestants.find((m) => m.isLeader) ?? null;
      const files = lead ? readFiles(lead.files) : [];
      return {
        teamId: t.id,
        className: formatClassLabel(t.class),
        leader: lead?.student.fullName ?? null,
        members: t.contestants.filter((m) => !m.isLeader).map((m) => m.student.fullName),
        status: !lead
          ? "NOT_STARTED"
          : lead.status === "SUBMITTED"
            ? "SUBMITTED"
            : lead.lockedAt
              ? "LOCKED"
              : lead.startedAt
                ? "CODING"
                : "NOT_STARTED",
        online: !!lead?.lastSeenAt && now - lead.lastSeenAt.getTime() < SCREEN_ONLINE_MS,
        violations: lead?.violations ?? 0,
        lastViolation: lead?.lastViolation ?? null,
        pasteAttempts: lead?.pasteAttempts ?? 0,
        codeChars: files.reduce((n, f) => n + (f.name.endsWith("/") ? 0 : f.content.length), 0),
        lastSavedAt: lead?.lastSavedAt?.toISOString() ?? null,
        files,
        score: lead?.score == null ? null : Number(lead.score),
      };
    }),
  };
}

export async function getChallengeScreenAssets(challengeId: string): Promise<CodingFile[]> {
  await requirePermission(KEY);
  const c = await ownChallenge(challengeId);
  return readFiles(c.assetFiles);
}

// Compares every team that has work with the example code. Teams a judge has
// scored by hand keep their score (their automatic score is still updated).
export async function autoScoreChallengeTeams(challengeId: string): Promise<{ scored: number; skipped: number }> {
  const user = await requirePermission(KEY);
  const challenge = await ownChallenge(challengeId);
  const sampleFiles = readFiles(challenge.sampleFiles);
  if (sampleFiles.length === 0) throw new Error("NO_SAMPLE");
  const leaders = await prisma.codingChallengeContestant.findMany({
    where: { challengeId, isLeader: true, startedAt: { not: null } },
    select: { id: true, files: true, scoredById: true, autoScoreDetail: true },
  });
  const now = new Date();
  const updates = leaders
    .map((c) => {
      const files = readFiles(c.files);
      return {
        id: c.id,
        data: autoScoreUpdate(
          { sampleFiles, maxScore: challenge.maxScore },
          files,
          !!c.scoredById,
          now,
          lookStillValid(c.autoScoreDetail, files)
        ),
      };
    })
    .filter((u) => Object.keys(u.data).length > 0);
  await prisma.$transaction(updates.map((u) => prisma.codingChallengeContestant.update({ where: { id: u.id }, data: u.data })));
  await audit({
    userId: user.id,
    action: "CODING_CHALLENGE_AUTO_SCORED",
    entity: "CodingChallenge",
    entityId: challengeId,
    newValue: { scored: updates.length, skipped: leaders.length - updates.length },
  });
  paths(challengeId);
  return { scored: updates.length, skipped: leaders.length - updates.length };
}

// ── "Look" score: the admin's browser renders each page ───────────────

export interface LookJob {
  sample: CodingFile[];
  teams: { contestantId: string; hash: string; files: CodingFile[] }[];
}

// What the admin's browser needs to render and compare: the example and
// each started team's work (with the admin's images), plus a fingerprint so
// a page that changed meanwhile isn't scored with an old measurement.
export async function getLookJob(challengeId: string, onlyPending = false): Promise<LookJob> {
  await requirePermission(KEY);
  const challenge = await ownChallenge(challengeId);
  if (LANGUAGE_META[challenge.language].run !== "web") throw new Error("LOOK_NOT_WEB");
  const sample = readFiles(challenge.sampleFiles);
  if (sample.length === 0) throw new Error("NO_SAMPLE");
  const assets = readFiles(challenge.assetFiles);
  const leaders = await prisma.codingChallengeContestant.findMany({
    where: { challengeId, isLeader: true, startedAt: { not: null } },
    select: { id: true, files: true, autoScoreDetail: true },
    orderBy: { createdAt: "asc" },
  });
  return {
    sample: withAssets(sample, assets),
    teams: leaders
      .map((c) => ({ c, files: readFiles(c.files) }))
      .filter(({ files }) => files.some((f) => !f.name.endsWith("/") && f.content.trim() !== ""))
      .filter(({ c, files }) => !onlyPending || !lookStillValid(c.autoScoreDetail, files))
      .map(({ c, files }) => ({ contestantId: c.id, hash: workHash(files), files: withAssets(files, assets) })),
  };
}

const lookPartsSchema = z.object({
  layout: z.number().min(0).max(1),
  text: z.number().min(0).max(1),
  colors: z.number().min(0).max(1),
  page: z.number().min(0).max(1),
});
const lookResultsSchema = z
  .array(
    z.object({
      contestantId: z.string().min(1).max(64),
      hash: z.string().min(1).max(64),
      percent: z.number().min(0).max(100),
      parts: lookPartsSchema,
    })
  )
  .max(200);

// Saves the measured look and recomputes the automatic score from the
// CURRENT files. A result measured on files that have changed since is
// skipped (the next pass measures the new ones). A judge's score is kept.
export async function saveLookScores(
  challengeId: string,
  input: unknown
): Promise<{ saved: number; skipped: number }> {
  const user = await requirePermission(KEY);
  const results = lookResultsSchema.parse(input);
  const challenge = await ownChallenge(challengeId);
  const sampleFiles = readFiles(challenge.sampleFiles);
  if (sampleFiles.length === 0) throw new Error("NO_SAMPLE");
  if (results.length === 0) return { saved: 0, skipped: 0 };
  const seats = await prisma.codingChallengeContestant.findMany({
    where: { challengeId, isLeader: true, id: { in: results.map((r) => r.contestantId) } },
    select: { id: true, files: true, scoredById: true },
  });
  const byId = new Map(seats.map((s) => [s.id, s]));
  const now = new Date();
  const updates: { id: string; data: Record<string, unknown> }[] = [];
  for (const r of results) {
    const seat = byId.get(r.contestantId);
    if (!seat) continue;
    const files = readFiles(seat.files);
    if (workHash(files) !== r.hash) continue;
    const look: LookScore = { percent: Math.round(r.percent * 10) / 10, parts: r.parts, hash: r.hash };
    const data = autoScoreUpdate({ sampleFiles, maxScore: challenge.maxScore }, files, !!seat.scoredById, now, look);
    if (Object.keys(data).length > 0) updates.push({ id: seat.id, data });
  }
  if (updates.length > 0) {
    await prisma.$transaction(
      updates.map((u) => prisma.codingChallengeContestant.update({ where: { id: u.id }, data: u.data }))
    );
    await audit({
      userId: user.id,
      action: "CODING_CHALLENGE_LOOK_SCORED",
      entity: "CodingChallenge",
      entityId: challengeId,
      newValue: { saved: updates.length, skipped: results.length - updates.length },
    });
    paths(challengeId);
  }
  return { saved: updates.length, skipped: results.length - updates.length };
}
