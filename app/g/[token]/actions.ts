"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { createAttemptLimiter } from "@/lib/attempt-limiter";
import { joinSignupGroup, viewSignup, type JoinOutcome, type SignupOutcome } from "@/lib/group-signup";

// PUBLIC Server Actions (no session) — documented exception like /r and
// /quiz. A student is only accepted when they are ACTIVE-enrolled in this
// link's exact class/course/semester; one generic NO_MATCH otherwise.
// Throttled per IP: wrong IDs (60 / 15 min) and all calls (1500 / 15 min —
// a whole class often shares one lab IP).
const WINDOW = 15 * 60 * 1000;
const wrongId = createAttemptLimiter(60, WINDOW);
const calls = createAttemptLimiter(1500, WINDOW);

const base = z.object({
  token: z.string().min(8).max(64),
  studentNo: z.string().trim().min(1).max(40),
});

type Limited = { ok: false; reason: "INVALID" | "LOCKED"; retryInMinutes?: number };

async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

async function gate(ip: string): Promise<Limited | null> {
  const lockedMs = Math.max(wrongId.isLocked(ip), calls.isLocked(ip));
  if (lockedMs > 0) return { ok: false, reason: "LOCKED", retryInMinutes: Math.ceil(lockedMs / 60000) };
  calls.fail(ip);
  return null;
}

export async function openGroupSignup(input: { token: string; studentNo: string }): Promise<SignupOutcome | Limited> {
  const parsed = base.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const ip = await clientIp();
  const blocked = await gate(ip);
  if (blocked) return blocked;
  const out = await viewSignup(parsed.data.token, parsed.data.studentNo);
  if (!out.ok && out.reason === "NO_MATCH") wrongId.fail(ip);
  return out;
}

export async function joinGroup(input: {
  token: string;
  studentNo: string;
  groupId: string;
}): Promise<JoinOutcome | Limited> {
  const parsed = base.extend({ groupId: z.string().min(1).max(64) }).safeParse(input);
  if (!parsed.success) return { ok: false, reason: "INVALID" };
  const ip = await clientIp();
  const blocked = await gate(ip);
  if (blocked) return blocked;
  const { token, studentNo, groupId } = parsed.data;
  const out = await joinSignupGroup(token, studentNo, groupId);
  if (!out.ok && out.reason === "NO_MATCH") wrongId.fail(ip);
  if (out.ok) {
    await audit({
      action: "GROUP_SELF_JOINED",
      entity: "StudentGroup",
      entityId: groupId,
      newValue: { studentId: out.student.id, studentNo: out.student.studentNo },
      ipAddress: ip,
    });
  }
  return out;
}
