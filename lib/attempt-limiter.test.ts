import { describe, expect, it } from "vitest";
import { createAttemptLimiter } from "./attempt-limiter";

describe("createAttemptLimiter", () => {
  it("locks after max failures and unlocks when the window passes", () => {
    const l = createAttemptLimiter(3, 1000);
    l.fail("k", 0); l.fail("k", 10);
    expect(l.isLocked("k", 20)).toBe(0);
    l.fail("k", 30);
    expect(l.isLocked("k", 40)).toBe(960);
    expect(l.isLocked("k", 1001)).toBe(0);
  });

  it("reset clears a key; keys are independent", () => {
    const l = createAttemptLimiter(1, 1000);
    l.fail("a", 0);
    expect(l.isLocked("a", 1)).toBeGreaterThan(0);
    expect(l.isLocked("b", 1)).toBe(0);
    l.reset("a");
    expect(l.isLocked("a", 2)).toBe(0);
  });
});
