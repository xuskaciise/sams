import { describe, it, expect } from "vitest";
import { memberStanding, remainingAmount, toCents } from "./finance";

const now = new Date("2026-12-10T12:00:00");

describe("finance standing", () => {
  it("is PAID when payments cover the amount, even with float-style sums", () => {
    expect(memberStanding({ due: 0.3, paid: 0.1 + 0.2, dueDate: null, now })).toBe("PAID");
    expect(memberStanding({ due: 5, paid: 5, dueDate: null, now })).toBe("PAID");
  });

  it("is UNPAID / PARTIAL before the due date", () => {
    const due = new Date("2026-12-20");
    expect(memberStanding({ due: 5, paid: 0, dueDate: due, now })).toBe("UNPAID");
    expect(memberStanding({ due: 5, paid: 2, dueDate: due, now })).toBe("PARTIAL");
  });

  it("is OVERDUE once the due day has passed and not fully paid", () => {
    const due = new Date("2026-12-01");
    expect(memberStanding({ due: 5, paid: 0, dueDate: due, now })).toBe("OVERDUE");
    expect(memberStanding({ due: 5, paid: 2, dueDate: due, now })).toBe("OVERDUE");
    expect(memberStanding({ due: 5, paid: 5, dueDate: due, now })).toBe("PAID");
  });

  it("is not overdue on the due day itself", () => {
    expect(
      memberStanding({ due: 5, paid: 0, dueDate: new Date("2026-12-10"), now })
    ).toBe("UNPAID");
  });

  it("remaining never goes negative and rounds to cents", () => {
    expect(remainingAmount(5, 2.5)).toBe(2.5);
    expect(remainingAmount(5, 9)).toBe(0);
    expect(toCents(19.99)).toBe(1999);
  });
});
