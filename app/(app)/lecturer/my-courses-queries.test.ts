import { beforeEach, describe, expect, it, vi } from "vitest";

const findMany = vi.fn();
const assessmentGroupBy = vi.fn();
const enrollmentGroupBy = vi.fn();
vi.mock("@/lib/db", () => ({
  prisma: {
    lecturerCourseAssignment: { findMany: (...a: unknown[]) => findMany(...a) },
    assessment: { groupBy: (...a: unknown[]) => assessmentGroupBy(...a) },
    studentCourseEnrollment: { groupBy: (...a: unknown[]) => enrollmentGroupBy(...a) },
  },
}));

import { getMyCoursesOverview } from "./my-courses-queries";

const assignment = {
  id: "a1",
  courseId: "c1",
  classId: "k1",
  semesterId: "s1",
  creditHours: { toString: () => "3" },
  course: { name: "E-Commerce", code: "EC101" },
  class: { name: "CMS24-A-FT", studyMode: "FT", currentSemesterNumber: 5 },
  semester: { name: "Semester 1", isActive: true, isClosed: false, academicYear: { name: "2026-2027" } },
  _count: { timetableSlots: 2 },
};

describe("getMyCoursesOverview", () => {
  beforeEach(() => vi.clearAllMocks());

  it("scopes to the lecturer's own assignments", async () => {
    findMany.mockResolvedValue([]);
    expect(await getMyCoursesOverview("u1")).toEqual([]);
    expect(findMany.mock.calls[0][0].where).toEqual({ lecturer: { userId: "u1" } });
    expect(assessmentGroupBy).not.toHaveBeenCalled();
  });

  it("adds students, assessment status counts and weekly sessions", async () => {
    findMany.mockResolvedValue([assignment]);
    assessmentGroupBy.mockResolvedValue([
      { assignmentId: "a1", status: "DRAFT", _count: { _all: 2 } },
      { assignmentId: "a1", status: "PUBLISHED", _count: { _all: 3 } },
      { assignmentId: "other", status: "DRAFT", _count: { _all: 9 } },
    ]);
    enrollmentGroupBy.mockResolvedValue([
      { courseId: "c1", classId: "k1", semesterId: "s1", _count: { _all: 41 } },
    ]);
    const [card] = await getMyCoursesOverview("u1");
    expect(card).toMatchObject({
      courseName: "E-Commerce",
      studyMode: "FT",
      students: 41,
      assessments: { total: 5, draft: 2, published: 3, closed: 0 },
      sessionsPerWeek: 2,
      creditHours: 3,
      semesterLabel: "Semester 1 (2026-2027)",
    });
    expect(enrollmentGroupBy.mock.calls[0][0].where).toMatchObject({
      status: "ACTIVE",
      OR: [{ courseId: "c1", classId: "k1", semesterId: "s1" }],
    });
  });
});
