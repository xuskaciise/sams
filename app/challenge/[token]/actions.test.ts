import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": "10.0.0.1", "user-agent": "Mozilla/5.0 Chrome/131" })),
}));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingChallengeContestant: { findFirst: vi.fn(), update: vi.fn() },
    codingChallenge: { findFirst: vi.fn() },
  },
}));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { sessionHash } from "@/lib/challenge-server";
import {
  enterChallenge,
  getChallengeResults,
  reportChallengeViolation,
  saveChallengeWork,
  startChallenge,
  submitChallengeWork,
} from "./actions";

const MY_KEY = "my-session-key-aaaaaaaaaaaaaaaaaa";
const OTHER_KEY = "other-session-key-bbbbbbbbbbbbbbb";
const ID = { token: "tok12345", studentNo: "CMS2401", sessionKey: MY_KEY };
const files = [{ name: "index.html", content: "<h1>Hi</h1>" }];

function seat(overrides: Record<string, unknown> = {}, challenge: Record<string, unknown> = {}) {
  return {
    id: "seat-1",
    challengeId: "ch-1",
    status: "IN_PROGRESS",
    startedAt: new Date(Date.now() - 10 * 60_000),
    sessionHash: sessionHash(MY_KEY),
    lockedAt: null,
    isLeader: true,
    violations: 0,
    lastViolationAt: null,
    files,
    challenge: {
      title: "Shop page",
      instructions: "Build a shop page",
      imageDataUrl: null,
      language: "HTML_CSS",
      startsAt: new Date(Date.now() - 30 * 60_000),
      endsAt: new Date(Date.now() + 30 * 60_000),
      ...challenge,
    },
    student: { fullName: "Asha Ali", studentNo: "CMS2401" },
    team: {
      class: { name: "CMS24-A" },
      contestants: [
        { isLeader: true, student: { fullName: "Asha Ali" } },
        { isLeader: false, student: { fullName: "Bile Hassan" } },
      ],
    },
    ...overrides,
  };
}

const find = vi.mocked(prisma.codingChallengeContestant.findFirst);
const update = vi.mocked(prisma.codingChallengeContestant.update);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("enterChallenge", () => {
  it("only lets registered contestants in", async () => {
    find.mockResolvedValue(null);
    expect(await enterChallenge({ ...ID, studentNo: "NOPE" })).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("lets only the team leader in, and names the leader to the others", async () => {
    find.mockResolvedValue(seat({ isLeader: false, student: { fullName: "Bile Hassan", studentNo: "CMS2402" } }) as never);
    expect(await enterChallenge({ ...ID, studentNo: "CMS2402" })).toEqual({
      ok: false,
      reason: "NOT_LEADER",
      leaderName: "Asha Ali",
    });
  });

  it("shows the leader their class and team members", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await enterChallenge(ID);
    expect(r.ok && r.seat.className).toBe("CMS24-A");
    expect(r.ok && r.seat.members).toEqual(["Bile Hassan"]);
  });

  it("a non-leader can't save the team's work either", async () => {
    find.mockResolvedValue(seat({ isLeader: false }) as never);
    const r = await saveChallengeWork({ ...ID, files });
    expect(!r.ok && r.reason).toBe("NOT_LEADER");
    expect(update).not.toHaveBeenCalled();
  });

  it("tells a contestant that their seat is open on another computer", async () => {
    find.mockResolvedValue(seat({ sessionHash: sessionHash(OTHER_KEY) }) as never);
    const r = await enterChallenge(ID);
    expect(r.ok && r.seat.state).toBe("OTHER_COMPUTER");
  });
});

describe("startChallenge", () => {
  it("can't start before the start time", async () => {
    find.mockResolvedValue(
      seat({ startedAt: null, sessionHash: null }, { startsAt: new Date(Date.now() + 60_000) }) as never
    );
    const r = await startChallenge(ID);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe("NOT_LIVE");
    expect(update).not.toHaveBeenCalled();
  });

  it("the first open starts the seat on this computer with the starter files, no warning", async () => {
    find.mockResolvedValue(seat({ startedAt: null, sessionHash: null, files: null }) as never);
    const r = await startChallenge(ID);
    expect(r.ok).toBe(true);
    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.sessionHash).toBe(sessionHash(MY_KEY));
    expect(data.startedAt).toBeInstanceOf(Date);
    expect(data.violations).toBeUndefined();
    expect(r.ok && r.workspace.files.length).toBeGreaterThan(0);
  });

  it("opening again on the same computer (reload / left the page) is a warning", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await startChallenge(ID);
    expect(r.ok && r.workspace.warnedForReload).toBe(true);
    expect(update.mock.calls[0][0].data).toMatchObject({ violations: 1, lockedAt: null });
  });

  it("a second time locks the editor", async () => {
    find.mockResolvedValue(seat({ violations: 1, lastViolationAt: new Date(Date.now() - 60_000) }) as never);
    const r = await startChallenge(ID);
    expect(r.ok && r.workspace.locked).toBe(true);
    expect((update.mock.calls[0][0].data as { lockedAt: Date }).lockedAt).toBeInstanceOf(Date);
    expect(vi.mocked(audit)).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_CONTESTANT_LOCKED" }));
  });

  it("after the organiser reset the computer it continues without a warning", async () => {
    find.mockResolvedValue(seat({ sessionHash: null }) as never);
    const r = await startChallenge(ID);
    expect(r.ok && r.workspace.warnedForReload).toBe(false);
    expect(update.mock.calls[0][0].data).toMatchObject({ sessionHash: sessionHash(MY_KEY) });
  });

  it("refuses another computer", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await startChallenge({ ...ID, sessionKey: OTHER_KEY });
    expect(!r.ok && r.reason).toBe("OTHER_COMPUTER");
    expect(update).not.toHaveBeenCalled();
  });
});

describe("reportChallengeViolation", () => {
  it("first time: a warning, nothing locked", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await reportChallengeViolation({ ...ID, kind: "FULLSCREEN" });
    expect(r).toEqual({ ok: true, counted: true, violations: 1, locked: false });
    expect(update.mock.calls[0][0].data).toMatchObject({ violations: 1, lastViolation: "Left full screen" });
  });

  it("second time: locks and saves the work sent with it", async () => {
    find.mockResolvedValue(seat({ violations: 1, lastViolationAt: new Date(Date.now() - 60_000) }) as never);
    const r = await reportChallengeViolation({ ...ID, kind: "TAB", files });
    expect(r).toEqual({ ok: true, counted: true, violations: 2, locked: true });
    expect(update.mock.calls[0][0].data).toMatchObject({ violations: 2, files });
    expect((update.mock.calls[0][0].data as { lockedAt: Date }).lockedAt).toBeInstanceOf(Date);
  });

  it("several events from one action count once", async () => {
    find.mockResolvedValue(seat({ violations: 1, lastViolationAt: new Date(Date.now() - 1000) }) as never);
    const r = await reportChallengeViolation({ ...ID, kind: "WINDOW" });
    expect(r).toEqual({ ok: true, counted: false, violations: 1, locked: false });
    expect(update).not.toHaveBeenCalled();
  });

  it("counts every paste attempt, even one that isn't a new warning", async () => {
    find.mockResolvedValue(seat({ violations: 1, lastViolationAt: new Date(Date.now() - 1000) }) as never);
    const r = await reportChallengeViolation({ ...ID, kind: "PASTE" });
    expect(r).toMatchObject({ ok: true, counted: false });
    expect(update.mock.calls[0][0].data).toEqual({ pasteAttempts: { increment: 1 } });
  });

  it("a counted paste attempt adds to the paste count too", async () => {
    find.mockResolvedValue(seat() as never);
    await reportChallengeViolation({ ...ID, kind: "PASTE" });
    expect(update.mock.calls[0][0].data).toMatchObject({ violations: 1, pasteAttempts: { increment: 1 } });
  });

  it("rejects an unknown kind", async () => {
    expect(await reportChallengeViolation({ ...ID, kind: "HACK" })).toEqual({ ok: false, reason: "INVALID" });
  });
});

describe("example design and images", () => {
  const logo = { name: "assets/logo.png", content: "data:image/png;base64,iVBORw0KGgo=" };
  const sample = [{ name: "index.html", content: "<h1>Expected</h1>" }];

  it("the editor gets the admin's images (read-only) and the expected design", async () => {
    find.mockResolvedValue(seat({}, { assetFiles: [logo], sampleFiles: sample }) as never);
    const r = await startChallenge(ID);
    expect(r.ok && r.workspace.files.map((f) => f.name)).toEqual(["index.html", "assets/logo.png"]);
    expect(r.ok && r.workspace.assetNames).toEqual(["assets/logo.png"]);
    expect(r.ok && r.workspace.sample).toEqual(sample);
  });

  it("the admin's images are never stored with the team's work", async () => {
    find.mockResolvedValue(seat({}, { assetFiles: [logo] }) as never);
    await saveChallengeWork({ ...ID, files: [...files, logo] });
    expect(update.mock.calls[0][0].data).toMatchObject({ files });
  });
});

describe("saving and submitting", () => {
  it("a locked seat can't save", async () => {
    find.mockResolvedValue(seat({ lockedAt: new Date() }) as never);
    const r = await saveChallengeWork({ ...ID, files });
    expect(r).toEqual({ ok: false, reason: "NOT_CODING", state: "LOCKED" });
    expect(update).not.toHaveBeenCalled();
  });

  it("another computer can't save", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await saveChallengeWork({ ...ID, sessionKey: OTHER_KEY, files });
    expect(!r.ok && r.reason).toBe("NOT_CODING");
  });

  it("refuses saves long after the end", async () => {
    find.mockResolvedValue(seat({}, { endsAt: new Date(Date.now() - 5 * 60_000) }) as never);
    expect(await saveChallengeWork({ ...ID, files })).toEqual({ ok: false, reason: "TIME_UP" });
  });

  it("refuses files the language doesn't allow", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await saveChallengeWork({ ...ID, files: [{ name: "hack.exe", content: "x" }] });
    expect(r).toEqual({ ok: false, reason: "BAD_FILES" });
  });

  it("submit stores the files and marks it SUBMITTED", async () => {
    find.mockResolvedValue(seat() as never);
    const r = await submitChallengeWork({ ...ID, files });
    expect(r.ok).toBe(true);
    expect(update.mock.calls[0][0].data).toMatchObject({ status: "SUBMITTED", files });
  });

  it("submit never gives a score by itself — the judges do", async () => {
    find.mockResolvedValue(seat({ scoredById: null }, { sampleFiles: files, maxScore: 20 }) as never);
    await submitChallengeWork({ ...ID, files });
    const data = update.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("score");
    expect(data).not.toHaveProperty("autoScore");
  });
});

describe("published results for the contestants' page", () => {
  it("returns nothing for a bad token and before the results are shown", async () => {
    expect(await getChallengeResults("x")).toBeNull();
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue(null);
    expect(await getChallengeResults("tok12345")).toBeNull();
    expect(vi.mocked(prisma.codingChallenge.findFirst).mock.calls[0][0]).toMatchObject({
      where: { token: "tok12345", resultsPublished: true },
    });
  });

  it("ranks the classes with points and percentages once shown", async () => {
    const past = new Date(Date.now() - 3600_000);
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({
      startsAt: new Date(past.getTime() - 3600_000),
      endsAt: past,
      maxScore: 50,
      teams: [
        { id: "t1", class: { name: "CMS-A" } },
        { id: "t2", class: { name: "CMS-B" } },
      ],
      contestants: [
        { id: "c1", teamId: "t1", score: 30, submittedAt: past, student: { studentNo: "1", fullName: "A" } },
        { id: "c2", teamId: "t2", score: 45, submittedAt: past, student: { studentNo: "2", fullName: "B" } },
      ],
    } as never);
    const r = await getChallengeResults("tok12345");
    expect(r?.maxScore).toBe(50);
    expect(r?.classes.map((c) => [c.className, c.rank, c.percent])).toEqual([
      ["CMS-B", 1, 90],
      ["CMS-A", 2, 60],
    ]);
  });
});
