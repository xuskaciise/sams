import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getUserAccess } from "@/lib/auth";
import {
  getDeanDepartmentIds,
  studentDeanWhere,
  classDeanWhere,
} from "@/lib/dean-scope";
import { resolvePageParams } from "@/lib/pagination";

export interface RecourseScope {
  isDean: boolean;
  departmentIds: string[];
  studentScope: Prisma.StudentWhereInput;
  classScope: Prisma.ClassWhereInput;
}

// Same "ownership-check-IS-the-query" scope resolver as Missed Exams /
// Daily Log: ADMIN sees everything, DEAN only their own faculties —
// re-derived from the caller's role every call, never from the route.
export async function resolveRecourseScope(userId: string): Promise<RecourseScope> {
  const { roleNames } = await getUserAccess(userId);
  // A user who is ADMIN (even if also DEAN) already holds university-wide
  // student access, so ADMIN wins here — only a pure DEAN is faculty-scoped.
  if (!roleNames.includes("DEAN") || roleNames.includes("ADMIN")) {
    return { isDean: false, departmentIds: [], studentScope: {}, classScope: {} };
  }
  const departmentIds = await getDeanDepartmentIds(userId);
  return {
    isDean: true,
    departmentIds,
    studentScope: studentDeanWhere(departmentIds),
    classScope: classDeanWhere(departmentIds),
  };
}

export interface RecourseRow {
  id: string;
  studentId: string;
  studentNo: string;
  studentName: string;
  academicYearId: string;
  classId: string;
  className: string;
  courseId: string;
  courseName: string;
  courseCode: string;
  description: string;
  createdAt: Date;
}

export interface PlannedCourseOption {
  id: string;
  name: string;
  code: string;
  semesterNumber: number;
}

// The courses planned for a class (ClassCoursePlan, every semester level
// of its cycle), minus soft-deleted courses. A course planned at several
// levels is returned once, at its lowest level.
export async function getClassPlannedCourses(
  classId: string
): Promise<PlannedCourseOption[]> {
  const plans = await prisma.classCoursePlan.findMany({
    where: { classId, course: { deletedAt: null } },
    select: {
      semesterNumber: true,
      course: { select: { id: true, name: true, code: true } },
    },
    orderBy: [{ semesterNumber: "asc" }, { course: { name: "asc" } }],
  });
  const seen = new Set<string>();
  const out: PlannedCourseOption[] = [];
  for (const p of plans) {
    if (seen.has(p.course.id)) continue;
    seen.add(p.course.id);
    out.push({ ...p.course, semesterNumber: p.semesterNumber });
  }
  return out;
}

export interface RecoursePanelSearchParams {
  year?: string;
  q?: string;
  // Table filters: the re-course class, that class's current semester,
  // and the re-course course.
  class?: string;
  semester?: string;
  course?: string;
  page?: string;
  pageSize?: string;
}

// Shared by the paginated list AND the Excel export so the exported rows
// are always exactly the filtered, scope-checked set the table shows.
export function buildRecourseWhere(
  scope: RecourseScope,
  academicYearId: string,
  searchParams: RecoursePanelSearchParams
): Prisma.RecourseRegistrationWhereInput {
  const q = searchParams.q?.trim();
  const semesterFilter = Math.floor(Number(searchParams.semester)) || null;
  return {
    academicYearId,
    ...(searchParams.class ? { classId: searchParams.class } : {}),
    ...(searchParams.course ? { courseId: searchParams.course } : {}),
    ...(semesterFilter
      ? { class: { currentSemesterNumber: semesterFilter } }
      : {}),
    student: {
      ...scope.studentScope,
      ...(q
        ? {
            OR: [
              { studentNo: { contains: q, mode: "insensitive" } },
              { fullName: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
  };
}

export async function getRecoursePanelData(
  userId: string,
  searchParams: RecoursePanelSearchParams
) {
  const scope = await resolveRecourseScope(userId);
  if (scope.isDean && scope.departmentIds.length === 0) {
    return {
      registrations: [] as RecourseRow[],
      total: 0,
      page: 1,
      pageSize: 10,
      academicYears: [] as { id: string; name: string; isActive: boolean }[],
      classes: [] as {
        id: string;
        name: string;
        currentSemesterNumber: number | null;
      }[],
      filterCourses: [] as { id: string; name: string; code: string }[],
      selectedYearId: "",
      unassigned: true,
    };
  }

  const [academicYears, classes] = await Promise.all([
    prisma.academicYear.findMany({
      orderBy: { startDate: "desc" },
      select: { id: true, name: true, isActive: true },
    }),
    prisma.class.findMany({
      where: { deletedAt: null, ...scope.classScope },
      orderBy: { name: "asc" },
      select: { id: true, name: true, currentSemesterNumber: true },
    }),
  ]);

  const selectedYearId =
    academicYears.find((y) => y.id === searchParams.year)?.id ??
    academicYears.find((y) => y.isActive)?.id ??
    academicYears[0]?.id ??
    "";

  const { page, pageSize, skip, take } = resolvePageParams(searchParams);
  const where = buildRecourseWhere(scope, selectedYearId, searchParams);

  // Course filter options: only courses that actually have a re-course in
  // this academic year (within the caller's student scope).
  const filterCourses = await prisma.course.findMany({
    where: {
      recourseRegistrations: {
        some: { academicYearId: selectedYearId, student: scope.studentScope },
      },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, code: true },
  });

  const [rows, total] = await Promise.all([
    prisma.recourseRegistration.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
      include: {
        student: { select: { studentNo: true, fullName: true } },
        class: { select: { name: true } },
        course: { select: { name: true, code: true } },
      },
    }),
    prisma.recourseRegistration.count({ where }),
  ]);

  const registrations: RecourseRow[] = rows.map((r) => ({
    id: r.id,
    studentId: r.studentId,
    studentNo: r.student.studentNo,
    studentName: r.student.fullName,
    academicYearId: r.academicYearId,
    classId: r.classId,
    className: r.class.name,
    courseId: r.courseId,
    courseName: r.course.name,
    courseCode: r.course.code,
    description: r.description,
    createdAt: r.createdAt,
  }));

  return {
    registrations,
    total,
    page,
    pageSize,
    academicYears,
    classes,
    filterCourses,
    selectedYearId,
    unassigned: false,
  };
}

export type RecoursePanelData = Awaited<ReturnType<typeof getRecoursePanelData>>;
