import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/auth", () => ({ requirePermission: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: {
    codingChallenge: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    codingChallengeTeam: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    codingChallengeContestant: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
    course: { findFirst: vi.fn() },
    class: { findFirst: vi.fn() },
    student: { findFirst: vi.fn() },
  },
}));

import { requirePermission } from "@/lib/auth";
import { workHash } from "@/lib/challenge-score";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import {
  addChallengeContestant,
  addChallengeTeam,
  autoScoreChallengeTeams,
  createChallenge,
  getChallengeScreen,
  getLookJob,
  saveLookScores,
  removeChallengeContestant,
  scoreChallengeContestant,
  setChallengeTeamLeader,
  unlockChallengeContestant,
  updateChallenge,
} from "./actions";

const ADMIN = { id: "admin-1" };
const tomorrow = new Date(Date.now() + 24 * 3600_000);
const local = (d: Date) => d.toISOString().slice(0, 16);
const input = {
  title: "Shop page challenge",
  courseId: null,
  language: "HTML_CSS" as const,
  instructions: "Build a product page with three cards.",
  imageDataUrl: "",
  sampleFiles: [],
  assetFiles: [],
  startsLocal: local(tomorrow),
  durationMinutes: 60,
  maxScore: 100,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePermission).mockResolvedValue(ADMIN as never);
});

describe("permission", () => {
  it("every action checks challenge.manage first", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(createChallenge(input)).rejects.toThrow("FORBIDDEN");
    await expect(addChallengeContestant("t1", "s1")).rejects.toThrow("FORBIDDEN");
    await expect(scoreChallengeContestant({ contestantId: "c1", score: 5, note: "" })).rejects.toThrow("FORBIDDEN");
    expect(requirePermission).toHaveBeenCalledWith("challenge.manage");
    expect(prisma.codingChallenge.create).not.toHaveBeenCalled();
  });
});

describe("createChallenge", () => {
  it("creates it with an end = start + minutes and a link token, and audits", async () => {
    vi.mocked(prisma.codingChallenge.create).mockResolvedValue({ id: "ch-1", title: input.title, language: "HTML_CSS", courseId: null } as never);
    await createChallenge(input);
    const data = vi.mocked(prisma.codingChallenge.create).mock.calls[0][0].data;
    expect((data.endsAt as Date).getTime() - (data.startsAt as Date).getTime()).toBe(60 * 60_000);
    expect(String(data.token).length).toBeGreaterThanOrEqual(8);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_CREATED" }));
  });

  it("keeps the example code and images", async () => {
    vi.mocked(prisma.codingChallenge.create).mockResolvedValue({ id: "ch-1", title: input.title, language: "HTML_CSS", courseId: null } as never);
    const logo = { name: "assets/logo.png", content: "data:image/png;base64,iVBORw0KGgo=" };
    await createChallenge({
      ...input,
      sampleFiles: [{ name: "index.html", content: "<h1>Shop</h1>" }, { name: "style.css", content: "  " }],
      assetFiles: [logo],
    });
    const data = vi.mocked(prisma.codingChallenge.create).mock.calls[0][0].data;
    expect(data.sampleFiles).toEqual([{ name: "index.html", content: "<h1>Shop</h1>" }]);
    expect(data.assetFiles).toEqual([logo]);
  });

  it("refuses images for a language that can't show them, and example code that can't run", async () => {
    await expect(
      createChallenge({ ...input, language: "PYTHON", assetFiles: [{ name: "assets/a.png", content: "data:image/png;base64,iVBORw0KGgo=" }] })
    ).rejects.toThrow("INVALID_ASSETS");
    await expect(
      createChallenge({ ...input, language: "PYTHON", sampleFiles: [{ name: "main.py", content: "print(1)" }] })
    ).rejects.toThrow("INVALID_SAMPLE");
  });

  it("refuses a challenge that would already be over", async () => {
    await expect(
      createChallenge({ ...input, startsLocal: "2020-01-01T09:00", durationMinutes: 30 })
    ).rejects.toThrow("ENDS_IN_PAST");
  });
});

describe("updateChallenge", () => {
  it("can't change the language once someone started", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({
      id: "ch-1",
      language: "JAVASCRIPT",
      startsAt: new Date(),
      endsAt: tomorrow,
    } as never);
    vi.mocked(prisma.codingChallengeContestant.count).mockResolvedValue(2);
    await expect(updateChallenge("ch-1", input)).rejects.toThrow("LANGUAGE_LOCKED");
    expect(prisma.codingChallenge.update).not.toHaveBeenCalled();
  });
});

describe("classes and contestants", () => {
  it("a class can only join once", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({ id: "ch-1" } as never);
    vi.mocked(prisma.class.findFirst).mockResolvedValue({ id: "cl-a", name: "CMS24-A" } as never);
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue({ id: "t1" } as never);
    await expect(addChallengeTeam({ challengeId: "ch-1", classId: "cl-a", maxContestants: 3 })).rejects.toThrow(
      "CLASS_ALREADY_IN"
    );
  });

  const team = (count: number) => ({
    id: "t1",
    challengeId: "ch-1",
    classId: "cl-a",
    maxContestants: 3,
    _count: { contestants: count },
  });

  it("refuses a full class", async () => {
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue(team(3) as never);
    await expect(addChallengeContestant("t1", "s1")).rejects.toThrow("TEAM_FULL");
  });

  it("only takes active students of that class", async () => {
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue(team(1) as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue(null);
    await expect(addChallengeContestant("t1", "s-other")).rejects.toThrow("STUDENT_NOT_IN_CLASS");
    expect(vi.mocked(prisma.student.findFirst).mock.calls[0][0]?.where).toMatchObject({
      id: "s-other",
      classId: "cl-a",
      isActive: true,
    });
  });

  it("a student can only be in a challenge once", async () => {
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue(team(1) as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue({ id: "s1", studentNo: "CMS2401", fullName: "Asha" } as never);
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue({ id: "x" } as never);
    await expect(addChallengeContestant("t1", "s1")).rejects.toThrow("ALREADY_CONTESTANT");
  });

  it("a contestant who started can't be removed", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue({
      id: "c1",
      challengeId: "ch-1",
      startedAt: new Date(),
      student: { studentNo: "CMS2401" },
      challenge: {},
    } as never);
    await expect(removeChallengeContestant("c1")).rejects.toThrow("CONTESTANT_STARTED");
    expect(prisma.codingChallengeContestant.delete).not.toHaveBeenCalled();
  });
});

describe("team leader", () => {
  const team = { id: "t1", challengeId: "ch-1", classId: "cl-a", maxContestants: 3, _count: { contestants: 0 } };
  const student = { id: "s1", studentNo: "CMS2401", fullName: "Asha" };

  it("the first student added leads the team", async () => {
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue(team as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue(student as never);
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.codingChallengeContestant.count).mockResolvedValue(0);
    vi.mocked(prisma.codingChallengeContestant.create).mockResolvedValue({ id: "c1" } as never);
    await addChallengeContestant("t1", "s1");
    expect(vi.mocked(prisma.codingChallengeContestant.create).mock.calls[0][0].data).toMatchObject({ isLeader: true });
  });

  it("later students are members, not leaders", async () => {
    vi.mocked(prisma.codingChallengeTeam.findFirst).mockResolvedValue(team as never);
    vi.mocked(prisma.student.findFirst).mockResolvedValue(student as never);
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.codingChallengeContestant.count).mockResolvedValue(1);
    vi.mocked(prisma.codingChallengeContestant.create).mockResolvedValue({ id: "c2" } as never);
    await addChallengeContestant("t1", "s1");
    expect(vi.mocked(prisma.codingChallengeContestant.create).mock.calls[0][0].data).toMatchObject({ isLeader: false });
  });

  it("the leader can't change once the current leader has started", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst)
      .mockResolvedValueOnce({ id: "c2", teamId: "t1", challengeId: "ch-1", isLeader: false, student, challenge: {} } as never)
      .mockResolvedValueOnce({ id: "c1", startedAt: new Date(), student: { studentNo: "CMS2400" } } as never);
    await expect(setChallengeTeamLeader("c2")).rejects.toThrow("LEADER_STARTED");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("makes a new leader and clears the old one", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst)
      .mockResolvedValueOnce({ id: "c2", teamId: "t1", challengeId: "ch-1", isLeader: false, student, challenge: {} } as never)
      .mockResolvedValueOnce({ id: "c1", startedAt: null, student: { studentNo: "CMS2400" } } as never);
    await setChallengeTeamLeader("c2");
    expect(prisma.codingChallengeContestant.updateMany).toHaveBeenCalledWith({
      where: { teamId: "t1", isLeader: true },
      data: { isLeader: false },
    });
    expect(prisma.codingChallengeContestant.update).toHaveBeenCalledWith({ where: { id: "c2" }, data: { isLeader: true } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_LEADER_CHANGED" }));
  });
});

describe("unlock and score", () => {
  const contestant = {
    id: "c1",
    challengeId: "ch-1",
    status: "IN_PROGRESS",
    startedAt: new Date(),
    violations: 2,
    lastViolation: "Left full screen",
    lockedAt: new Date(),
    score: null,
    student: { studentNo: "CMS2401", fullName: "Asha" },
    challenge: { maxScore: 100 },
  };

  it("unlock clears the lock, the warnings and the computer, and is audited", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue(contestant as never);
    await unlockChallengeContestant("c1");
    expect(vi.mocked(prisma.codingChallengeContestant.update).mock.calls[0][0].data).toEqual({
      lockedAt: null,
      violations: 0,
      lastViolationAt: null,
      sessionHash: null,
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_CONTESTANT_UNLOCKED" }));
  });

  it("a score can't be above the challenge's highest score", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue(contestant as never);
    await expect(scoreChallengeContestant({ contestantId: "c1", score: 120, note: "" })).rejects.toThrow("SCORE_ABOVE_MAX");
  });

  it("saves the score with who and when", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue(contestant as never);
    await scoreChallengeContestant({ contestantId: "c1", score: 87.5, note: "Good layout" });
    expect(vi.mocked(prisma.codingChallengeContestant.update).mock.calls[0][0].data).toMatchObject({
      score: 87.5,
      judgeNote: "Good layout",
      scoredById: "admin-1",
    });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_SCORED" }));
  });
});

describe("live screen", () => {
  it("needs challenge.manage", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(getChallengeScreen("ch-1")).rejects.toThrow("FORBIDDEN");
    expect(prisma.codingChallenge.findFirst).not.toHaveBeenCalled();
  });

  it("shows one tile per class from its leader's seat, with paste attempts", async () => {
    const now = new Date();
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({
      id: "ch-1",
      title: "Shop",
      course: { name: "Web" },
      language: "HTML_CSS",
      startsAt: now,
      endsAt: new Date(now.getTime() + 3600_000),
      maxScore: 100,
      resultsPublished: false,
      teams: [
        {
          id: "t1",
          class: { name: "CMS23-A-FT", currentSemesterNumber: 7 },
          contestants: [
            {
              isLeader: true,
              student: { fullName: "Asha" },
              files: [{ name: "index.html", content: "<h1>Hi</h1>" }],
              status: "IN_PROGRESS",
              lockedAt: null,
              startedAt: now,
              lastSeenAt: now,
              violations: 1,
              lastViolation: "Left full screen",
              pasteAttempts: 3,
              lastSavedAt: now,
              score: null,
            },
            { isLeader: false, student: { fullName: "Bile" } },
          ],
        },
        { id: "t2", class: { name: "CMS23-B-FT", currentSemesterNumber: 7 }, contestants: [] },
      ],
    } as never);
    const s = await getChallengeScreen("ch-1");
    expect(s.teams[0]).toMatchObject({
      className: "CMS23-A-FT (Semester 7)",
      leader: "Asha",
      members: ["Bile"],
      status: "CODING",
      online: true,
      pasteAttempts: 3,
      violations: 1,
      codeChars: 11,
    });
    expect(s.teams[1]).toMatchObject({ status: "NOT_STARTED", leader: null, files: [] });
  });
});

describe("automatic scoring", () => {
  const sample = [{ name: "index.html", content: "<h1>Shop</h1><p>Phone $299</p>" }];

  it("scores every started team, keeping a judge's score", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({ id: "ch-1", sampleFiles: sample, maxScore: 10 } as never);
    vi.mocked(prisma.codingChallengeContestant.findMany).mockResolvedValue([
      { id: "a", files: sample, scoredById: null },
      { id: "b", files: sample, scoredById: "admin-1" },
    ] as never);
    const r = await autoScoreChallengeTeams("ch-1");
    expect(r).toEqual({ scored: 2, skipped: 0 });
    const calls = vi.mocked(prisma.codingChallengeContestant.update).mock.calls.map((c) => c[0]);
    expect(calls[0]).toMatchObject({ where: { id: "a" }, data: { autoScore: 10, score: 10 } });
    expect(calls[1].data).toMatchObject({ autoScore: 10 });
    expect(calls[1].data).not.toHaveProperty("score");
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_AUTO_SCORED" }));
  });

  it("needs example code", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({ id: "ch-1", sampleFiles: null, maxScore: 10 } as never);
    await expect(autoScoreChallengeTeams("ch-1")).rejects.toThrow("NO_SAMPLE");
  });

  it("clearing a judge's score goes back to the automatic one", async () => {
    vi.mocked(prisma.codingChallengeContestant.findFirst).mockResolvedValue({
      id: "c1",
      challengeId: "ch-1",
      score: 4,
      autoScore: 7.5,
      student: { studentNo: "X1" },
      challenge: { maxScore: 10 },
    } as never);
    await scoreChallengeContestant({ contestantId: "c1", score: null, note: "" });
    expect(vi.mocked(prisma.codingChallengeContestant.update).mock.calls[0][0].data).toMatchObject({ score: 7.5, scoredById: null });
  });
});

describe("page look scoring", () => {
  const sample = [{ name: "index.html", content: "<h1>Shop</h1><p>Phone $299</p>" }];
  const work = [{ name: "index.html", content: "<h1>Shop</h1>" }];
  const parts = { layout: 0.8, text: 0.7, colors: 0.9, page: 1 };

  it("gives the browser the example and each started team's page with a fingerprint", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({
      id: "ch-1",
      language: "HTML_CSS",
      sampleFiles: sample,
      assetFiles: [],
      maxScore: 10,
    } as never);
    vi.mocked(prisma.codingChallengeContestant.findMany).mockResolvedValue([
      { id: "a", files: work, autoScoreDetail: null },
      { id: "b", files: [], autoScoreDetail: null },
    ] as never);
    const job = await getLookJob("ch-1");
    expect(job.sample).toEqual(sample);
    expect(job.teams).toEqual([{ contestantId: "a", hash: workHash(work), files: work }]);
  });

  it("refuses languages that don't draw a page", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({ id: "ch-1", language: "PYTHON", sampleFiles: sample } as never);
    await expect(getLookJob("ch-1")).rejects.toThrow("LOOK_NOT_WEB");
  });

  it("saves the look into the automatic score and skips pages that changed since", async () => {
    vi.mocked(prisma.codingChallenge.findFirst).mockResolvedValue({ id: "ch-1", sampleFiles: sample, maxScore: 10 } as never);
    vi.mocked(prisma.codingChallengeContestant.findMany).mockResolvedValue([
      { id: "a", files: work, scoredById: null },
      { id: "b", files: work, scoredById: null },
    ] as never);
    const r = await saveLookScores("ch-1", [
      { contestantId: "a", hash: workHash(work), percent: 90, parts },
      { contestantId: "b", hash: "stale", percent: 90, parts },
    ]);
    expect(r).toEqual({ saved: 1, skipped: 1 });
    const calls = vi.mocked(prisma.codingChallengeContestant.update).mock.calls.map((c) => c[0]);
    expect(calls).toHaveLength(1);
    expect(calls[0].where).toEqual({ id: "a" });
    expect(calls[0].data).toMatchObject({ autoScoreDetail: { look: { percent: 90, hash: workHash(work) } } });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CODING_CHALLENGE_LOOK_SCORED" }));
  });

  it("needs the manage permission", async () => {
    vi.mocked(requirePermission).mockRejectedValue(new Error("FORBIDDEN"));
    await expect(saveLookScores("ch-1", [])).rejects.toThrow("FORBIDDEN");
    await expect(getLookJob("ch-1")).rejects.toThrow("FORBIDDEN");
  });
});
