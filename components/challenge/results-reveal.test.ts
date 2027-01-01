import { describe, expect, it } from "vitest";
import { rankClasses } from "./results-reveal";

describe("rankClasses", () => {
  it("puts the most points first, with percentages", () => {
    const r = rankClasses(
      [
        { className: "B", total: 72.5 },
        { className: "A", total: 85 },
        { className: "C", total: 40 },
      ],
      100
    );
    expect(r.map((c) => [c.className, c.rank, c.percent])).toEqual([
      ["A", 1, 85],
      ["B", 2, 72.5],
      ["C", 3, 40],
    ]);
  });

  it("gives tied classes the same place", () => {
    const r = rankClasses(
      [
        { className: "A", total: 80 },
        { className: "B", total: 80 },
        { className: "C", total: 50 },
      ],
      80
    );
    expect(r.map((c) => c.rank)).toEqual([1, 1, 3]);
    expect(r[0].percent).toBe(100);
  });
});
