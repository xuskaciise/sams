import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    lecturerCourseAssignment: { findFirst: vi.fn() },
    studentCourseEnrollment: { findMany: vi.fn() },
    assessment: { findMany: vi.fn() },
    studentGroup: { findMany: vi.fn() },
    assessmentResult: { findMany: vi.fn() },
    codingSubmission: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/carry-over", async (orig) => ({
  ...(await orig<typeof import("@/lib/carry-over")>()),
  getCarriedOverMarks: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { getCarriedOverMarks } from "@/lib/carry-over";
import { getClassResultReport } from "./queries";

const assignment = {
  id: "assign-1",
  courseId: "course-1",
  classId: "class-1",
  semesterId: "sem-1",
  course: { name: "Databases" },
  class: { name: "CMS2518-A-FT" },
  semester: { name: "Semester 1", academicYear: { name: "2025-2026" } },
};

const enrollments = [
  { id: "enr-1", studentId: "student-1", student: { studentNo: "S1", fullName: "Alice" } },
  { id: "enr-2", studentId: "student-2", student: { studentNo: "S2", fullName: "Bob" } },
];

describe("getClassResultReport", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.studentCourseEnrollment.findMany).mockResolvedValue(
      enrollments as never
    );
    vi.mocked(prisma.assessment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.studentGroup.findMany).mockResolvedValue([]);
    vi.mocked(prisma.assessmentResult.findMany).mockResolvedValue([]);
    vi.mocked(prisma.codingSubmission.findMany).mockResolvedValue([]);
    vi.mocked(getCarriedOverMarks).mockResolvedValue({});
  });

  it("reports carried-over marks as a SEPARATE subtotal — never added into the class's own earned/possible/percentage, no combined total", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(assignment as never);
    vi.mocked(prisma.assessment.findMany).mockResolvedValue([
      {
        id: "a1",
        title: "Quiz 1",
        status: "PUBLISHED",
        maximumMarks: 20,
        examPhase: "MIDTERM",
        assessmentType: { name: "Quiz" },
        results: [{ enrollmentId: "enr-1", mark: 18, attendanceStatus: "PRESENT", isCorrected: false }],
      },
    ] as never);
    const source = {
      enrollmentId: "old-enr",
      classLabel: "CMS-3A",
      lecturerName: "Dr. Old",
      semesterName: "Semester 1",
      marks: [],
      earned: 8.5,
      possible: 10,
    };
    vi.mocked(getCarriedOverMarks).mockResolvedValue({ "enr-1": [source] });

    const report = await getClassResultReport("user-1", "assign-1");
    const alice = report!.students.find((s) => s.enrollmentId === "enr-1")!;

    expect(alice.earned).toBe(18);
    expect(alice.possible).toBe(20);
    expect(alice.percentage).toBe(90);
    expect(alice.carriedOver).toEqual([source]);
    expect(alice.carriedSubtotal).toEqual({ earned: 8.5, possible: 10 });
    expect(alice).not.toHaveProperty("carryOverTotals");

    const bob = report!.students.find((s) => s.enrollmentId === "enr-2")!;
    expect(bob.carriedOver).toEqual([]);
    expect(bob.carriedSubtotal).toBeNull();
  });

  it("scopes the assignment lookup to this lecturer's userId — another lecturer's assignment id returns null", async () => {
    // This IS the ownership defense against URL manipulation: the where
    // clause ties the lookup to the session's lecturer, so an assignment
    // id belonging to a different lecturer simply never matches.
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(null);

    const result = await getClassResultReport("user-a", "someone-elses-assignment");

    expect(prisma.lecturerCourseAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "someone-elses-assignment", lecturer: { userId: "user-a" } },
      })
    );
    expect(result).toBeNull();
    expect(prisma.assessment.findMany).not.toHaveBeenCalled();
  });

  it("only ever selects PUBLISHED results when building the matrix", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(
      assignment as never
    );

    await getClassResultReport("user-1", "assign-1");

    expect(prisma.assessment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignmentId: "assign-1", deletedAt: null },
        include: expect.objectContaining({
          results: { where: { status: "PUBLISHED" } },
        }),
      })
    );
  });

  it("builds a per-student matrix from published results, treating a still-draft assessment as an empty cell for everyone", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(
      assignment as never
    );
    vi.mocked(prisma.assessment.findMany).mockResolvedValue([
      {
        id: "a1",
        title: "Quiz 1",
        status: "PUBLISHED",
        maximumMarks: 20,
        examPhase: "MIDTERM",
        assessmentType: { name: "Quiz" },
        results: [
          { enrollmentId: "enr-1", mark: 18, attendanceStatus: "PRESENT", isCorrected: false },
        ],
      },
      {
        id: "a2",
        title: "Quiz 2 (ungraded draft)",
        status: "DRAFT",
        maximumMarks: 20,
        examPhase: "MIDTERM",
        assessmentType: { name: "Quiz" },
        results: [],
      },
      {
        id: "a3",
        title: "Final Exam",
        status: "PUBLISHED",
        maximumMarks: 50,
        examPhase: "FINAL",
        assessmentType: { name: "Exam" },
        results: [
          { enrollmentId: "enr-1", mark: 40, attendanceStatus: "PRESENT", isCorrected: false },
        ],
      },
    ] as never);

    const report = await getClassResultReport("user-1", "assign-1");

    const alice = report?.students.find((s) => s.enrollmentId === "enr-1");
    expect(alice?.marks["a1"]).toMatchObject({ mark: 18 });
    expect(alice?.marks["a2"]).toBeNull();
    expect(alice?.earned).toBe(58);
    expect(alice?.possible).toBe(70);
    // Per-part subtotals use the same earned/possible math as the total.
    expect(alice?.phaseTotals).toEqual({
      MIDTERM: { earned: 18, possible: 20 },
      FINAL: { earned: 40, possible: 50 },
    });
    expect(report?.assessments.map((a) => a.examPhase)).toEqual(["MIDTERM", "MIDTERM", "FINAL"]);

    const bob = report?.students.find((s) => s.enrollmentId === "enr-2");
    expect(bob?.marks["a1"]).toBeNull();
    expect(bob?.earned).toBe(0);
    expect(bob?.possible).toBe(0);
    expect(bob?.percentage).toBeNull();
  });

  it("attaches each student's group from assignment-scoped group membership", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(
      assignment as never
    );
    vi.mocked(prisma.studentGroup.findMany).mockResolvedValue([
      {
        id: "group-1",
        name: "Group A",
        members: [{ studentId: "student-1" }],
      },
    ] as never);

    const report = await getClassResultReport("user-1", "assign-1");

    const alice = report?.students.find((s) => s.enrollmentId === "enr-1");
    const bob = report?.students.find((s) => s.enrollmentId === "enr-2");
    expect(alice).toMatchObject({ groupId: "group-1", groupName: "Group A" });
    expect(bob).toMatchObject({ groupId: null, groupName: null });
    expect(report?.groups).toEqual([{ id: "group-1", name: "Group A" }]);
  });

  it("says who handed in work, without ever exposing an unpublished mark", async () => {
    vi.mocked(prisma.lecturerCourseAssignment.findFirst).mockResolvedValue(assignment as never);
    vi.mocked(prisma.assessment.findMany).mockResolvedValue([
      {
        id: "a1",
        title: "Coding 1",
        status: "DRAFT",
        kind: "CODING",
        maximumMarks: 10,
        examPhase: "MIDTERM",
        assessmentType: { name: "Assignment" },
        codingTask: { deadline: new Date("2026-12-20T00:00:00Z") },
        results: [],
      },
    ] as never);
    vi.mocked(prisma.assessmentResult.findMany).mockResolvedValue([
      { assessmentId: "a1", enrollmentId: "enr-1", attendanceStatus: "PRESENT", mark: 7.25 },
    ] as never);
    vi.mocked(prisma.codingSubmission.findMany).mockResolvedValue([
      {
        enrollmentId: "enr-1",
        status: "SUBMITTED",
        submittedAt: new Date("2026-12-10T08:00:00Z"),
        codingTask: { assessmentId: "a1" },
      },
    ] as never);

    const report = await getClassResultReport("user-1", "assign-1");
    const [alice, bob] = report!.students;

    expect(alice.work["a1"]).toEqual({
      recorded: "DRAFT",
      attendanceStatus: "PRESENT",
      hasMark: true,
      isZero: false,
      coding: "SUBMITTED",
      submittedAt: "2026-12-10T08:00:00.000Z",
    });
    expect(alice.marks["a1"]).toBeNull();
    expect(JSON.stringify(report)).not.toContain("7.25");
    expect(bob.work["a1"]).toMatchObject({ recorded: null, hasMark: false, coding: null });
    expect(report!.assessments[0]).toMatchObject({ kind: "CODING", deadline: "2026-12-20T00:00:00.000Z" });
  });
});
