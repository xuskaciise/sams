import { formatClassLabel } from "@/lib/class-label";
import { prisma } from "@/lib/db";
import { readFiles, type CodingLanguageValue } from "@/lib/coding";

export interface ChallengeListRow {
  id: string;
  title: string;
  subject: string | null;
  language: CodingLanguageValue;
  startsAt: Date;
  endsAt: Date;
  classes: string[];
  contestants: number;
  submitted: number;
}

export async function getChallengeList(): Promise<ChallengeListRow[]> {
  const rows = await prisma.codingChallenge.findMany({
    where: { deletedAt: null },
    orderBy: { startsAt: "desc" },
    include: {
      course: { select: { name: true } },
      teams: { include: { class: { select: { name: true } } } },
      contestants: { select: { status: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    subject: r.course?.name ?? null,
    language: r.language,
    startsAt: r.startsAt,
    endsAt: r.endsAt,
    classes: r.teams.map((t) => t.class.name).sort(),
    contestants: r.contestants.length,
    submitted: r.contestants.filter((c) => c.status === "SUBMITTED").length,
  }));
}

export async function getCourseOptions() {
  return prisma.course.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, code: true },
    orderBy: { name: "asc" },
  });
}

export async function getChallengeDetail(id: string) {
  const c = await prisma.codingChallenge.findFirst({
    where: { id, deletedAt: null },
    include: {
      course: { select: { id: true, name: true, code: true } },
      teams: {
        orderBy: { createdAt: "asc" },
        include: {
          class: { select: { id: true, name: true, currentSemesterNumber: true } },
          contestants: {
            include: { student: { select: { id: true, studentNo: true, fullName: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });
  if (!c) return null;

  // Each class's current, active students — the pool contestants are picked from.
  const classIds = c.teams.map((t) => t.classId);
  const students = classIds.length
    ? await prisma.student.findMany({
        where: { classId: { in: classIds }, isActive: true },
        select: { id: true, studentNo: true, fullName: true, classId: true },
        orderBy: { fullName: "asc" },
      })
    : [];

  return {
    id: c.id,
    title: c.title,
    courseId: c.courseId,
    subject: c.course ? `${c.course.name} (${c.course.code})` : null,
    language: c.language,
    instructions: c.instructions,
    imageDataUrl: c.imageDataUrl,
    sampleFiles: readFiles(c.sampleFiles),
    assetFiles: readFiles(c.assetFiles),
    startsAt: c.startsAt.toISOString(),
    endsAt: c.endsAt.toISOString(),
    token: c.token,
    maxScore: c.maxScore,
    resultsPublished: c.resultsPublished,
    teams: c.teams.map((t) => ({
      id: t.id,
      classId: t.classId,
      className: formatClassLabel(t.class),
      maxContestants: t.maxContestants,
      contestants: t.contestants.map((x) => ({
        id: x.id,
        studentId: x.student.id,
        studentNo: x.student.studentNo,
        fullName: x.student.fullName,
        isLeader: x.isLeader,
        started: x.startedAt !== null,
      })),
      pool: students.filter((s) => s.classId === t.classId).map(({ id, studentNo, fullName }) => ({ id, studentNo, fullName })),
    })),
  };
}
export type ChallengeDetail = NonNullable<Awaited<ReturnType<typeof getChallengeDetail>>>;

// Every class, and which of them study the challenge's subject: a class with
// a course assignment for it in the active semester (else in any semester).
export async function getClassOptions(courseId: string | null) {
  const [classes, taking] = await Promise.all([
    prisma.class.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        name: true,
        currentSemesterNumber: true,
        _count: { select: { students: { where: { isActive: true } } } },
      },
      orderBy: { name: "asc" },
    }),
    courseId
      ? prisma.lecturerCourseAssignment.findMany({
          where: { courseId },
          select: { classId: true, semester: { select: { isActive: true } } },
        })
      : Promise.resolve([]),
  ]);
  const active = new Set(taking.filter((t) => t.semester.isActive).map((t) => t.classId));
  const subject = active.size > 0 ? active : new Set(taking.map((t) => t.classId));
  return classes.map((c) => ({
    id: c.id,
    name: c.name,
    semester: c.currentSemesterNumber,
    students: c._count.students,
    takesSubject: subject.has(c.id),
  }));
}
export type ChallengeClassOption = Awaited<ReturnType<typeof getClassOptions>>[number];
