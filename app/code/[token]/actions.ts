"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { PASTE_LOCK_LIMIT, isPastDeadline, mergeSavedFiles, readFiles, sanitizeFiles, type CodingFile } from "@/lib/coding";
import { tooFastCode } from "@/lib/coding-integrity";
import {
  DEVICE_KEY_PATTERN,
  bindCodingDevice,
  deviceHash,
  newDeviceKey,
  openCodingWorkspace,
  resolveCodingStudent,
  taskAssetsFor,
  type CodingWorkspace,
} from "@/lib/coding-server";

// PUBLIC Server Actions (no session) — a documented exception to "every
// action starts with requirePermission", same as /r/[token] and login.
// Every call re-resolves the student from (token, student ID[, last 4 phone
// digits]) and re-checks the deadline + SUBMITTED lock server-side; the
// browser's own read-only state is cosmetic. Opening is throttled like the
// results lookup; saves get a much larger budget (autosave runs often).
const WINDOW = 15 * 60 * 1000;
const perStudent = createAttemptLimiter(5, WINDOW);
const perIp = createAttemptLimiter(40, WINDOW);
// A whole lab shares one campus IP and students take turns on computers, so
// this is generous; guessing IDs is stopped by perIp (wrong tries only).
const perIpOpens = createAttemptLimiter(400, WINDOW);
const perIpSaves = createAttemptLimiter(10_000, WINDOW);

const identitySchema = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
  last4: z.union([z.string().regex(/^\d{4}$/), z.literal("")]).optional(),
  // The browser's stored copy of the device key (localStorage), used when
  // the cookie is missing.
  deviceId: z.string().max(100).optional(),
});

// Device key: only tells the lecturer which computers a student used (and
// when they were last seen) — it never blocks anyone. Kept in an httpOnly
// cookie AND the browser's localStorage.
const DEVICE_COOKIE = "sams_code_device";

async function deviceKey(clientId: string | undefined, createIfMissing: boolean): Promise<string | null> {
  const jar = await cookies();
  const fromCookie = jar.get(DEVICE_COOKIE)?.value;
  let key =
    fromCookie && DEVICE_KEY_PATTERN.test(fromCookie)
      ? fromCookie
      : clientId && DEVICE_KEY_PATTERN.test(clientId)
        ? clientId
        : null;
  if (!key && createIfMissing) key = newDeviceKey();
  if (key && key !== fromCookie) {
    jar.set(DEVICE_COOKIE, key, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/code",
      maxAge: 400 * 24 * 3600,
    });
  }
  return key;
}

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

async function userAgent() {
  return (await headers()).get("user-agent");
}

export type OpenResult =
  | { ok: true; workspace: CodingWorkspace; deviceId: string }
  | {
      ok: false;
      reason:
        | "INVALID"
        | "LOCKED"
        | "NOT_FOUND"
        | "UNAVAILABLE"
        | "NO_MATCH";
      retryInMinutes?: number;
      deviceId?: string;
    };

export async function openMyWorkspace(input: {
  token: string;
  studentNo: string;
  last4?: string;
  deviceId?: string;
}): Promise<OpenResult> {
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

  const key = (await deviceKey(parsed.data.deviceId, true))!;
  await bindCodingDevice(resolved, deviceHash(key), await userAgent());
  return { ok: true, workspace: await openCodingWorkspace(resolved), deviceId: key };
}

export type SaveResult =
  | { ok: true; savedAt: string }
  | { ok: false; reason: "INVALID" | "LOCKED" | "DEADLINE" | "SUBMITTED" | "DENIED" | "OTHER_DEVICE" | "LOCKED_OUT" };

// Where the student is in the editor (for the lecturer's live Review).
const presenceSchema = z.object({
  activeFile: z.string().max(250).optional(),
  cursorLine: z.number().int().min(1).max(100000).optional(),
});

function presenceData(p: z.infer<typeof presenceSchema>) {
  return {
    ...(p.activeFile !== undefined ? { activeFile: p.activeFile } : {}),
    ...(p.cursorLine !== undefined ? { cursorLine: p.cursorLine } : {}),
  };
}

const saveSchema = identitySchema.merge(presenceSchema).extend({
  files: z.array(z.object({ name: z.string(), content: z.string() })).max(60),
  // Ignored now — the server keeps the paste count (reportPasteAttempt).
  pasteAttempts: z.number().int().min(0).max(100000).optional(),
  // Since the last save (see lib/coding-integrity.ts).
  assisted: z.number().int().min(0).max(1_000_000).optional(),
  awayCount: z.number().int().min(0).max(1000).optional(),
  awaySeconds: z.number().int().min(0).max(86_400).optional(),
});

// Signs for the lecturer: time outside the editor (told by the page) and
// code that grew faster than typing (worked out here, from the two versions).
function activityData(
  input: z.infer<typeof saveSchema>,
  existing: { files: unknown; lastSavedAt: Date },
  files: CodingFile[],
  now: Date
) {
  const fast = tooFastCode(
    readFiles(existing.files),
    files,
    now.getTime() - existing.lastSavedAt.getTime(),
    input.assisted ?? 0
  );
  return {
    ...(fast ? { fastChars: { increment: fast } } : {}),
    ...(input.awayCount ? { awayCount: { increment: input.awayCount } } : {}),
    ...(input.awaySeconds ? { awaySeconds: { increment: input.awaySeconds } } : {}),
  };
}

// Writes need the workspace to exist (opening creates it). Any device may
// write; bindCodingDevice just records it and bumps "last seen" for the
// lecturer's monitor.
async function authorizeWrite(input: z.infer<typeof identitySchema>) {
  const resolved = await resolveCodingStudent(input.token, input.studentNo, input.last4 || null);
  if (!resolved.ok) return { error: "DENIED" as const };
  if (isPastDeadline(resolved.task.deadline)) return { error: "DEADLINE" as const };
  const key = await deviceKey(input.deviceId, false);
  if (!key) return { error: "OTHER_DEVICE" as const };
  const existing = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } },
  });
  if (!existing) return { error: "DENIED" as const };
  if (existing.status === "SUBMITTED") return { error: "SUBMITTED" as const };
  if (existing.lockedAt) return { error: "LOCKED_OUT" as const };
  await bindCodingDevice(resolved, deviceHash(key), await userAgent());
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
  const files = sanitizeFiles(
    mergeSavedFiles(
      parsed.data.files,
      readFiles(existing.files),
      taskAssetsFor(resolved.task).map((f) => f.name)
    ),
    resolved.task.language
  );
  if (!files) return { ok: false, reason: "INVALID" };

  const now = new Date();
  await prisma.codingSubmission.update({
    where: { id: existing.id },
    data: { files, lastSavedAt: now, ...presenceData(parsed.data), ...activityData(parsed.data, existing, files, now) },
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
  const files = sanitizeFiles(
    mergeSavedFiles(
      parsed.data.files,
      readFiles(existing.files),
      taskAssetsFor(resolved.task).map((f) => f.name)
    ),
    resolved.task.language
  );
  if (!files) return { ok: false, reason: "INVALID" };

  const now = new Date();
  await prisma.codingSubmission.update({
    where: { id: existing.id },
    data: { files, lastSavedAt: now, status: "SUBMITTED", submittedAt: now, ...presenceData(parsed.data), ...activityData(parsed.data, existing, files, now) },
  });
  return { ok: true, savedAt: now.toISOString() };
}

// "Still here" — sent once a minute while the editor is open, so the
// lecturer's monitor can show who is in the editor right now. Read-only
// apart from the computer's last-seen time; also tells the page if the
// lecturer unlocked/locked something meanwhile.
const pingSchema = identitySchema.merge(presenceSchema);

export async function pingMyWorkspace(
  input: z.infer<typeof pingSchema>
): Promise<{ ok: boolean; reason?: "OTHER_DEVICE" | "DENIED" | "LOCKED_OUT" }> {
  const parsed = pingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "DENIED" };
  const ip = await clientIp();
  if (perIpSaves.isLocked(ip) > 0) return { ok: true };
  perIpSaves.fail(ip);
  const resolved = await resolveCodingStudent(parsed.data.token, parsed.data.studentNo, parsed.data.last4 || null);
  if (!resolved.ok) return { ok: false, reason: "DENIED" };
  const key = await deviceKey(parsed.data.deviceId, false);
  if (!key) return { ok: false, reason: "OTHER_DEVICE" };
  await bindCodingDevice(resolved, deviceHash(key), await userAgent());
  const current = await prisma.codingSubmission.findUnique({
    where: { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } },
    select: { lockedAt: true },
  });
  if (current?.lockedAt) return { ok: false, reason: "LOCKED_OUT" };
  const presence = presenceData(parsed.data);
  if (Object.keys(presence).length > 0) {
    await prisma.codingSubmission.updateMany({
      where: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId, status: "IN_PROGRESS" },
      data: presence,
    });
  }
  return { ok: true };
}

export type PasteReport =
  | { ok: true; attempts: number; limit: number; lockedOut: boolean }
  | { ok: false; reason: "DENIED" | "OTHER_DEVICE" };

// A blocked paste try. The SERVER keeps the count (a reload can't reset
// it); the PASTE_LOCK_LIMIT-th try locks the workspace — saving stops and
// the editor shows a locked screen until the lecturer unlocks it.
export async function reportPasteAttempt(input: z.infer<typeof identitySchema>): Promise<PasteReport> {
  const parsed = identitySchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "DENIED" };
  const ip = await clientIp();
  if (perIpSaves.isLocked(ip) > 0) return { ok: false, reason: "DENIED" };
  perIpSaves.fail(ip);

  const resolved = await resolveCodingStudent(parsed.data.token, parsed.data.studentNo, parsed.data.last4 || null);
  if (!resolved.ok) return { ok: false, reason: "DENIED" };
  const key = await deviceKey(parsed.data.deviceId, false);
  if (!key) return { ok: false, reason: "OTHER_DEVICE" };
  await bindCodingDevice(resolved, deviceHash(key), await userAgent());
  const where = { codingTaskId_enrollmentId: { codingTaskId: resolved.task.id, enrollmentId: resolved.enrollmentId } };
  const existing = await prisma.codingSubmission.findUnique({ where });
  if (!existing) return { ok: false, reason: "DENIED" };
  if (existing.lockedAt || existing.status === "SUBMITTED" || isPastDeadline(resolved.task.deadline)) {
    return { ok: true, attempts: existing.pasteAttempts, limit: PASTE_LOCK_LIMIT, lockedOut: !!existing.lockedAt };
  }

  const updated = await prisma.codingSubmission.update({
    where: { id: existing.id },
    data: { pasteAttempts: { increment: 1 } },
  });
  let lockedOut = false;
  if (updated.pasteAttempts >= PASTE_LOCK_LIMIT) {
    await prisma.codingSubmission.update({ where: { id: existing.id }, data: { lockedAt: new Date() } });
    lockedOut = true;
  }
  return { ok: true, attempts: updated.pasteAttempts, limit: PASTE_LOCK_LIMIT, lockedOut };
}
