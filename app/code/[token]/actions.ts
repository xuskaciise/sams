"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { isPastDeadline, sanitizeFiles } from "@/lib/coding";
import { openCodingWorkspace, resolveCodingStudent, type CodingWorkspace } from "@/lib/coding-server";

// PUBLIC Server Actions (no session) — a documented exception to "every
// action starts with requirePermission", same as /r/[token] and login.
// Every call re-resolves the student from (token, student ID[, last 4 phone
// digits]) and re-checks the deadline + SUBMITTED lock server-side; the
// browser's own read-only state is cosmetic. Opening is throttled like the
// results lookup; saves get a much larger budget (autosave runs often).
const WINDOW = 15 * 60 * 1000;
const perStudent = createAttemptLimiter(5, WINDOW);
const perIp = createAttemptLimiter(40, WINDOW);
const perIpOpens = createAttemptLimiter(60, WINDOW);
const perIpSaves = createAttemptLimiter(2000, WINDOW);

const identitySchema = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
  last4: z.union([z.string().regex(/^\d{4}$/), z.literal("")]).optional(),
});

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

export type OpenResult =
  | { ok: true; workspace: CodingWorkspace }
  | { ok: false; reason: "INVALID" | "LOCKED" | "NOT_FOUND" | "UNAVAILABLE" | "NO_MATCH"; retryInMinutes?: number };

export async function openMyWorkspace(input: { token: string; studentNo: string; last4?: string }): Promise<OpenResult> {
  const parsed = identitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const { token, studentNo, last4 } = parsed.data;

  const ip = await clientIp();
  const studentKey = `${token}:${studentNo.toLowerCase()}`;
  const lockedMs = Math.max(perStudent.isLocked(studentKey), perIp.isLocked(ip), perIpOpens.isLocked(ip));
  if (lockedMs > 0) return { ok: false, reason: "LOCKED", retryInMinutes: Math.ceil(lockedMs / 60000) };
  perIpOpens.fail(ip);

  const resolved = await resolveCodingStudent(token, studentNo, last4 || null);
  if (!resolved.ok) {
    if (resolved.reason === "NO_MATCH") {
      perStudent.fail(studentKey);
      perIp.fail(ip);
    }
    return { ok: false, reason: resolved.reason };
  }
  perStudent.reset(studentKey);
  return { ok: true, workspace: await openCodingWorkspace(resolved) };
}

export type SaveResult =
  | { ok: true; savedAt: string }
  | { ok: false; reason: "INVALID" | "LOCKED" | "DEADLINE" | "SUBMITTED" | "DENIED" };

const saveSchema = identitySchema.extend({
  files: z.array(z.object({ name: z.string(), content: z.string() })).max(40),
  pasteAttempts: z.number().int().min(0).max(100000),
});

async function authorizeWrite(input: z.infer<typeof identitySchema>) {
  const resolved = await resolveCodingStudent(input.token, input.studentNo, input.last4 || null);
  if (!resolved.ok) return { error: "DENIED" as const };
  if (isPastDeadline(resolved.task.deadline)) return { error: "DEADLINE" as const };
  const existing = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } },
  });
  if (existing?.status === "SUBMITTED") return { error: "SUBMITTED" as const };
  return { resolved, existing };
}

export async function saveMyWork(input: z.infer<typeof saveSchema>): Promise<SaveResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const ip = await clientIp();
  if (perIpSaves.isLocked(ip) > 0) return { ok: false, reason: "LOCKED" };
  perIpSaves.fail(ip);

  const auth = await authorizeWrite(parsed.data);
  if ("error" in auth) return { ok: false, reason: auth.error! };
  const { resolved, existing } = auth;
  const files = sanitizeFiles(parsed.data.files, resolved.task.language);
  if (!files) return { ok: false, reason: "INVALID" };

  const now = new Date();
  // pasteAttempts only ever grows (a reload resets the browser's counter).
  const pasteAttempts = Math.max(existing?.pasteAttempts ?? 0, parsed.data.pasteAttempts);
  await prisma.codingSubmission.upsert({
    where: { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } },
    create: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId, files, pasteAttempts, lastSavedAt: now },
    update: { files, pasteAttempts, lastSavedAt: now },
  });
  return { ok: true, savedAt: now.toISOString() };
}

export async function submitMyWork(input: z.infer<typeof saveSchema>): Promise<SaveResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const ip = await clientIp();
  if (perIpSaves.isLocked(ip) > 0) return { ok: false, reason: "LOCKED" };
  perIpSaves.fail(ip);

  const auth = await authorizeWrite(parsed.data);
  if ("error" in auth) return { ok: false, reason: auth.error! };
  const { resolved, existing } = auth;
  const files = sanitizeFiles(parsed.data.files, resolved.task.language);
  if (!files) return { ok: false, reason: "INVALID" };

  const now = new Date();
  const pasteAttempts = Math.max(existing?.pasteAttempts ?? 0, parsed.data.pasteAttempts);
  await prisma.codingSubmission.upsert({
    where: { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } },
    create: {
      codingTaskId: resolved.task.id,
      enrollmentId: resolved.enrollmentId,
      files,
      pasteAttempts,
      lastSavedAt: now,
      status: "SUBMITTED",
      submittedAt: now,
    },
    update: { files, pasteAttempts, lastSavedAt: now, status: "SUBMITTED", submittedAt: now },
  });
  return { ok: true, savedAt: now.toISOString() };
}
