import { prisma } from "@/lib/db";

// Lecturer's own courses (course + semester) and quizzes, for the Quizzes
// page. Scoped through `lecturer: { userId }`.

export interface QuizCourseOption {
  key: string; // courseId|semesterId
  courseId: string;
  semesterId: string;
  label: string;
  classCount: number;
  active: boolean;
}

export interface QuizListItem {
  id: string;
  title: string;
  totalMarks: number;
  questionCount: number;
  courseKey: string;
  running: { sessionId: string; pin: string } | null;
  lastPlayedAt: string | null;
  lastSessionId: string | null;
  plays: number;
}

export async function getQuizzesPageData(userId: string) {
  const [assignments, quizzes] = await Promise.all([
    prisma.lecturerCourseAssignment.findMany({
      where: { lecturer: { userId } },
      include: { course: true, semester: { include: { academicYear: true } } },
    }),
    prisma.quiz.findMany({
      where: { deletedAt: null, lecturer: { userId } },
      include: {
        _count: { select: { questions: true } },
        sessions: { orderBy: { createdAt: "desc" }, select: { id: true, pin: true, status: true, createdAt: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  const courses = new Map<string, QuizCourseOption>();
  for (const a of assignments) {
    const key = `${a.courseId}|${a.semesterId}`;
    const existing = courses.get(key);
    if (existing) existing.classCount += 1;
    else
      courses.set(key, {
        key,
        courseId: a.courseId,
        semesterId: a.semesterId,
        label: `${a.course.name} · ${a.semester.name} (${a.semester.academicYear.name})`,
        classCount: 1,
        active: a.semester.isActive,
      });
  }
  const courseList = [...courses.values()].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.label.localeCompare(b.label)
  );

  const recent = Date.now() - 12 * 60 * 60 * 1000;
  const items: QuizListItem[] = quizzes.map((q) => {
    const running = q.sessions.find((s) => s.status !== "FINISHED" && s.createdAt.getTime() >= recent);
    const last = q.sessions[0];
    return {
      id: q.id,
      title: q.title,
      totalMarks: Number(q.totalMarks),
      questionCount: q._count.questions,
      courseKey: `${q.courseId}|${q.semesterId}`,
      running: running ? { sessionId: running.id, pin: running.pin } : null,
      lastPlayedAt: last ? last.createdAt.toISOString() : null,
      lastSessionId: last?.id ?? null,
      plays: q.sessions.length,
    };
  });
  return { courses: courseList, quizzes: items };
}

export async function getQuizForEditor(userId: string, quizId: string) {
  return prisma.quiz.findFirst({
    where: { id: quizId, deletedAt: null, lecturer: { userId } },
    include: {
      course: true,
      semester: { include: { academicYear: true } },
      questions: { orderBy: [{ order: "asc" }, { createdAt: "asc" }] },
      sessions: {
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { players: true } } },
      },
    },
  });
}

export async function getSessionResults(userId: string, quizId: string, sessionId: string) {
  return prisma.quizSession.findFirst({
    where: { id: sessionId, quizId, quiz: { deletedAt: null, lecturer: { userId } } },
    include: {
      quiz: {
        include: {
          course: true,
          questions: { orderBy: [{ order: "asc" }, { createdAt: "asc" }] },
        },
      },
      players: { include: { answers: true }, orderBy: { name: "asc" } },
    },
  });
}

/** The game still open for this quiz, if any (same 12h window as the PIN lookup). */
export function pickRunningSession<T extends { status: string; createdAt: Date }>(sessions: T[]): T | undefined {
  const recent = Date.now() - 12 * 60 * 60 * 1000;
  return sessions.find((s) => s.status !== "FINISHED" && s.createdAt.getTime() >= recent);
}
