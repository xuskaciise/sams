import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { courseGroupKey, type MyResultLink } from "./my-courses-shared";

export type { MyResultLink };

// Everything the lecturer "My Courses" card view shows, per assignment.
// Scoped through `lecturer: { userId }` — the query IS the ownership check,
// same as every other lecturer-portal query. Student counts are ACTIVE
// enrollments for the assignment's exact course+class+semester tuple (there
// is no direct enrollment->assignment relation, see CLAUDE.md).
export interface MyCourseCard {
  id: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  classLabel: string;
  studyMode: "FT" | "PT" | null;
  level: number | null;
  semesterId: string;
  semesterLabel: string;
  semesterActive: boolean;
  semesterClosed: boolean;
  students: number;
  assessments: { total: number; draft: number; published: number; closed: number };
  sessionsPerWeek: number;
  creditHours: number | null;
}


/** Existing public results links, keyed by courseGroupKey. */
export async function getMyResultLinks(userId: string): Promise<Record<string, MyResultLink>> {
  const links = await prisma.courseResultLink.findMany({
    where: { lecturer: { userId } },
    select: { courseId: true, semesterId: true, token: true, revokedAt: true, requirePhone: true },
  });
  return Object.fromEntries(
    links.map((l) => [
      courseGroupKey(l.courseId, l.semesterId),
      { token: l.token, disabled: l.revokedAt !== null, requirePhone: l.requirePhone },
    ])
  );
}

export async function getMyCoursesOverview(userId: string): Promise<MyCourseCard[]> {
  const assignments = await prisma.lecturerCourseAssignment.findMany({
    where: { lecturer: { userId } },
    include: {
      course: true,
      class: true,
      semester: { include: { academicYear: true } },
      _count: { select: { timetableSlots: true } },
    },
    orderBy: [{ semester: { startDate: "desc" } }, { course: { name: "asc" } }],
  });
  if (assignments.length === 0) return [];

  const ids = assignments.map((a) => a.id);
  const [statusRows, enrollmentRows] = await Promise.all([
    prisma.assessment.groupBy({
      by: ["assignmentId", "status"],
      where: { assignmentId: { in: ids }, deletedAt: null },
      _count: { _all: true },
    }),
    prisma.studentCourseEnrollment.groupBy({
      by: ["courseId", "classId", "semesterId"],
      where: {
        status: "ACTIVE",
        OR: assignments.map((a) => ({
          courseId: a.courseId,
          classId: a.classId,
          semesterId: a.semesterId,
        })),
      },
      _count: { _all: true },
    }),
  ]);

  const studentsByTuple = new Map<string, number>();
  for (const r of enrollmentRows) {
    studentsByTuple.set(`${r.courseId}|${r.classId}|${r.semesterId}`, r._count._all);
  }

  return assignments.map((a) => {
    const counts = { total: 0, draft: 0, published: 0, closed: 0 };
    for (const r of statusRows) {
      if (r.assignmentId !== a.id) continue;
      const n = r._count._all;
      counts.total += n;
      if (r.status === "DRAFT") counts.draft += n;
      else if (r.status === "PUBLISHED") counts.published += n;
      else counts.closed += n;
    }
    return {
      id: a.id,
      courseId: a.courseId,
      courseName: a.course.name,
      courseCode: a.course.code,
      classLabel: formatClassLabel(a.class),
      studyMode: a.class.studyMode,
      level: a.class.currentSemesterNumber,
      semesterId: a.semesterId,
      semesterLabel: `${a.semester.name} (${a.semester.academicYear.name})`,
      semesterActive: a.semester.isActive,
      semesterClosed: a.semester.isClosed,
      students: studentsByTuple.get(`${a.courseId}|${a.classId}|${a.semesterId}`) ?? 0,
      assessments: counts,
      sessionsPerWeek: a._count.timetableSlots,
      creditHours: a.creditHours === null ? null : Number(a.creditHours),
    };
  });
}
