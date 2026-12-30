import { describe, expect, it } from "vitest";
import {
  VIOLATION_DEBOUNCE_MS,
  applyViolation,
  buildLeaderboard,
  canStillSave,
  challengePhase,
  formatDuration,
} from "./challenge";

const at = (iso: string) => new Date(iso);

describe("challengePhase", () => {
  const start = at("2027-01-10T09:00:00Z");
  const end = at("2027-01-10T10:00:00Z");
  it("is upcoming before the start, live during, ended at/after the end", () => {
    expect(challengePhase(start, end, at("2027-01-10T08:59:59Z"))).toBe("UPCOMING");
    expect(challengePhase(start, end, start)).toBe("LIVE");
    expect(challengePhase(start, end, at("2027-01-10T09:59:59Z"))).toBe("LIVE");
    expect(challengePhase(start, end, end)).toBe("ENDED");
  });
  it("accepts a save that left just before the end, not long after", () => {
    expect(canStillSave(end, at("2027-01-10T10:00:30Z"))).toBe(true);
    expect(canStillSave(end, at("2027-01-10T10:05:00Z"))).toBe(false);
  });
});

describe("applyViolation", () => {
  const now = at("2027-01-10T09:30:00Z");
  it("first one is a warning, the second locks", () => {
    const first = applyViolation({ violations: 0, lastViolationAt: null, lockedAt: null }, now);
    expect(first).toEqual({ counted: true, violations: 1, lock: false });
    const second = applyViolation(
      { violations: 1, lastViolationAt: at("2027-01-10T09:20:00Z"), lockedAt: null },
      now
    );
    expect(second).toEqual({ counted: true, violations: 2, lock: true });
  });
  it("counts several events from one action once", () => {
    const soon = new Date(now.getTime() - VIOLATION_DEBOUNCE_MS + 500);
    expect(applyViolation({ violations: 1, lastViolationAt: soon, lockedAt: null }, now)).toEqual({
      counted: false,
      violations: 1,
      lock: false,
    });
  });
  it("does nothing once locked", () => {
    expect(applyViolation({ violations: 2, lastViolationAt: null, lockedAt: now }, now).counted).toBe(false);
  });
});

describe("buildLeaderboard", () => {
  const teams = [
    { id: "a", className: "CMS24-A" },
    { id: "b", className: "CMS24-B" },
    { id: "c", className: "CMS24-C" },
  ];
  const c = (id: string, teamId: string, score: number | null, submittedAt: string | null = null) => ({
    id,
    teamId,
    studentNo: id,
    fullName: `Student ${id}`,
    score,
    submittedAt,
  });

  it("ranks classes by the sum of their contestants' scores (unscored = 0)", () => {
    const { classes } = buildLeaderboard(teams, [
      c("1", "a", 80),
      c("2", "a", 70),
      c("3", "b", 95),
      c("4", "b", null),
      c("5", "c", 60),
      c("6", "c", 60),
    ]);
    expect(classes.map((r) => [r.className, r.total, r.rank])).toEqual([
      ["CMS24-A", 150, 1],
      ["CMS24-C", 120, 2],
      ["CMS24-B", 95, 3],
    ]);
    expect(classes.find((r) => r.teamId === "b")!.scored).toBe(1);
  });

  it("gives equal classes the same rank", () => {
    const { classes } = buildLeaderboard(teams.slice(0, 2), [c("1", "a", 50), c("2", "b", 50)]);
    expect(classes.map((r) => r.rank)).toEqual([1, 1]);
  });

  it("ranks contestants by score, then who submitted first", () => {
    const { individuals } = buildLeaderboard(teams, [
      c("1", "a", 90, "2027-01-10T09:50:00Z"),
      c("2", "b", 90, "2027-01-10T09:40:00Z"),
      c("3", "c", null),
      c("4", "c", 100, "2027-01-10T09:55:00Z"),
    ]);
    expect(individuals.map((r) => [r.id, r.rank, r.className])).toEqual([
      ["4", 1, "CMS24-C"],
      ["2", 2, "CMS24-B"],
      ["1", 3, "CMS24-A"],
      ["3", 4, "CMS24-C"],
    ]);
  });
});

describe("formatDuration", () => {
  it("shows mm:ss under an hour and h:mm:ss above", () => {
    expect(formatDuration(65_000)).toBe("01:05");
    expect(formatDuration(3_725_000)).toBe("1:02:05");
    expect(formatDuration(-5)).toBe("00:00");
  });
});
