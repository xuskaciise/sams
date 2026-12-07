"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { lookupResultsByLink, type LookupOutcome } from "@/lib/result-links";

// PUBLIC Server Action (no session) — the one deliberate exception to
// "every action starts with requirePermission", same as the login action:
// the lookup is scoped to this one link's course+semester and to PUBLISHED
// results only (plus the last 4 phone digits when the link requires them).
// Throttled: wrong guesses per link+student (5 / 15 min), wrong guesses per
// IP (40 / 15 min), and ALL lookups per IP (60 / 15 min) so the ID-only mode
// can't be used to sweep a whole class quickly.
const WINDOW = 15 * 60 * 1000;
const perStudent = createAttemptLimiter(5, WINDOW);
const perIp = createAttemptLimiter(40, WINDOW);
const perIpTotal = createAttemptLimiter(60, WINDOW);

const lookupSchema = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
  last4: z.union([z.string().regex(/^\d{4}$/), z.literal("")]).optional(),
});

export type PublicLookupResult =
  | LookupOutcome
  | { ok: false; reason: "INVALID" | "LOCKED"; retryInMinutes?: number };

export async function lookupMyResults(input: {
  token: string;
  studentNo: string;
  last4?: string;
}): Promise<PublicLookupResult> {
  const parsed = lookupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const { token, studentNo, last4 } = parsed.data;

  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  const studentKey = `${token}:${studentNo.toLowerCase()}`;
  const lockedMs = Math.max(
    perStudent.isLocked(studentKey),
    perIp.isLocked(ip),
    perIpTotal.isLocked(ip)
  );
  if (lockedMs > 0) {
    return { ok: false, reason: "LOCKED", retryInMinutes: Math.ceil(lockedMs / 60000) };
  }

  perIpTotal.fail(ip);
  const outcome = await lookupResultsByLink(token, studentNo, last4 || null);
  if (!outcome.ok && outcome.reason === "NO_MATCH") {
    perStudent.fail(studentKey);
    perIp.fail(ip);
  }
  if (outcome.ok) perStudent.reset(studentKey);
  return outcome;
}
