"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { lookupResultsByLink, type LookupOutcome } from "@/lib/result-links";

// PUBLIC Server Action (no session) — the one deliberate exception to
// "every action starts with requirePermission", same as the login action:
// the caller proves who they are with the student ID + last 4 phone digits,
// and the lookup itself is scoped to this one link's course+semester and to
// PUBLISHED results only. Wrong guesses are throttled per link+student
// (5 per 15 min) and per IP (40 per 15 min).
const perStudent = createAttemptLimiter(5, 15 * 60 * 1000);
const perIp = createAttemptLimiter(40, 15 * 60 * 1000);

const lookupSchema = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
  last4: z.string().regex(/^\d{4}$/),
});

export type PublicLookupResult =
  | LookupOutcome
  | { ok: false; reason: "INVALID" | "LOCKED"; retryInMinutes?: number };

export async function lookupMyResults(input: {
  token: string;
  studentNo: string;
  last4: string;
}): Promise<PublicLookupResult> {
  const parsed = lookupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const { token, studentNo, last4 } = parsed.data;

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const studentKey = `${token}:${studentNo.toLowerCase()}`;
  const lockedMs = Math.max(perStudent.isLocked(studentKey), perIp.isLocked(ip));
  if (lockedMs > 0) {
    return { ok: false, reason: "LOCKED", retryInMinutes: Math.ceil(lockedMs / 60000) };
  }

  const outcome = await lookupResultsByLink(token, studentNo, last4);
  if (!outcome.ok && outcome.reason === "NO_MATCH") {
    perStudent.fail(studentKey);
    perIp.fail(ip);
  }
  if (outcome.ok) perStudent.reset(studentKey);
  return outcome;
}
