import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  courseResultLink: { findUnique: vi.fn() },
  lecturerCourseAssignment: { findMany: vi.fn() },
  student: { findFirst: vi.fn() },
  studentCourseEnrollment: { findFirst: vi.fn() },
  assessment: { findMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));

import { lookupResultsByLink, phoneLast4 } from "./result-links";

const link = {
  id: "l1",
  token: "tok",
  lecturerId: "lec1",
  courseId: "c1",
  semesterId: "s1",
  revokedAt: null,
  requirePhone: true,
  course: { name: "E-Commerce", code: "EC1" },
  lecturer: { fullName: "Dr X" },
  semester: { name: "Semester 1", academicYear: { name: "2026-2027" } },
};
const assignment = { id: "a1", classId: "k1", class: { name: "CMS24-A-FT" } };
const student = { id: "st1", studentNo: "CMS001", fullName: "Amina Ali", phoneNumber: "+252 61 555 1234" };

describe("phoneLast4", () => {
  it("takes the last 4 digits, ignoring formatting", () => {
    expect(phoneLast4("+252 61-555-1234")).toBe("1234");
    expect(phoneLast4("123")).toBeNull();
    expect(phoneLast4(null)).toBeNull();
  });
});

describe("lookupResultsByLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.courseResultLink.findUnique.mockResolvedValue(link);
    db.lecturerCourseAssignment.findMany.mockResolvedValue([assignment]);
    db.student.findFirst.mockResolvedValue(student);
    db.studentCourseEnrollment.findFirst.mockResolvedValue({ id: "en1", classId: "k1" });
    db.assessment.findMany.mockResolvedValue([
      {
        title: "Quiz 1",
        examPhase: "MIDTERM",
        maximumMarks: 10,
        assessmentType: { name: "Quiz" },
        results: [{ mark: 8.5, attendanceStatus: "PRESENT", isCorrected: false }],
      },
      { title: "Project", examPhase: "FINAL", maximumMarks: 20, assessmentType: { name: "Project" }, results: [] },
    ]);
  });

  it("returns only published marks for the matching student", async () => {
    const res = await lookupResultsByLink("tok", "cms001", "1234");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({ studentName: "Amina Ali", earned: 8.5, possible: 10 });
    expect(res.data.assessments[1]).toMatchObject({ title: "Project", published: false, mark: null });
    const where = db.assessment.findMany.mock.calls[0][0];
    expect(where.include.results.where).toEqual({ enrollmentId: "en1", status: "PUBLISHED" });
    expect(where.where).toEqual({ assignmentId: "a1", deletedAt: null });
  });

  it("scopes the enrollment to this link's course, semester and the lecturer's classes", async () => {
    await lookupResultsByLink("tok", "CMS001", "1234");
    expect(db.studentCourseEnrollment.findFirst.mock.calls[0][0].where).toMatchObject({
      studentId: "st1",
      courseId: "c1",
      semesterId: "s1",
      classId: { in: ["k1"] },
    });
    expect(db.lecturerCourseAssignment.findMany.mock.calls[0][0].where).toEqual({
      lecturerId: "lec1",
      courseId: "c1",
      semesterId: "s1",
    });
  });

  it("gives the same NO_MATCH for wrong digits, unknown ID, no phone, or not enrolled", async () => {
    expect(await lookupResultsByLink("tok", "CMS001", "9999")).toEqual({ ok: false, reason: "NO_MATCH" });
    db.student.findFirst.mockResolvedValueOnce(null);
    expect(await lookupResultsByLink("tok", "X", "1234")).toEqual({ ok: false, reason: "NO_MATCH" });
    db.student.findFirst.mockResolvedValueOnce({ ...student, phoneNumber: null });
    expect(await lookupResultsByLink("tok", "CMS001", "1234")).toEqual({ ok: false, reason: "NO_MATCH" });
    db.studentCourseEnrollment.findFirst.mockResolvedValueOnce(null);
    expect(await lookupResultsByLink("tok", "CMS001", "1234")).toEqual({ ok: false, reason: "NO_MATCH" });
    expect(db.assessment.findMany).not.toHaveBeenCalled();
  });

  it("ID-only links (requirePhone off) open marks without phone digits", async () => {
    db.courseResultLink.findUnique.mockResolvedValue({ ...link, requirePhone: false });
    db.student.findFirst.mockResolvedValue({ ...student, phoneNumber: null });
    const res = await lookupResultsByLink("tok", "CMS001", null);
    expect(res.ok).toBe(true);
    db.student.findFirst.mockResolvedValueOnce(null);
    expect(await lookupResultsByLink("tok", "NOPE", null)).toEqual({ ok: false, reason: "NO_MATCH" });
  });

  it("rejects unknown and disabled links before touching student data", async () => {
    db.courseResultLink.findUnique.mockResolvedValueOnce(null);
    expect(await lookupResultsByLink("nope", "CMS001", "1234")).toEqual({ ok: false, reason: "LINK_NOT_FOUND" });
    db.courseResultLink.findUnique.mockResolvedValueOnce({ ...link, revokedAt: new Date() });
    expect(await lookupResultsByLink("tok", "CMS001", "1234")).toEqual({ ok: false, reason: "LINK_DISABLED" });
    expect(db.student.findFirst).not.toHaveBeenCalled();
  });
});
