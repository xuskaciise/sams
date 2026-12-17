import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatClassLabel } from "@/lib/class-label";
import { courseGroupKey } from "../my-courses-shared";
import { getClassResultReport } from "./queries";
import type { ClassReport } from "./report-logic";
import { ReportsClient, type CourseOption } from "./reports-client";

// The chosen course lives in the URL (?course=), so a refresh or a shared
// link opens the same report. Every class is loaded through
// getClassResultReport, whose query only matches this lecturer's own
// assignments; all filtering happens in the browser on that data.
export default async function LecturerReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>;
}) {
  const ctx = await getSessionContext();
  if (!ctx || !ctx.permissions.has("reports.view.own")) redirect("/");

  const assignments = await prisma.lecturerCourseAssignment.findMany({
    where: { lecturer: { userId: ctx.user.id } },
    select: {
      id: true,
      courseId: true,
      semesterId: true,
      course: { select: { name: true, code: true } },
      class: { select: { name: true, currentSemesterNumber: true } },
      semester: { select: { name: true, isActive: true, academicYear: { select: { name: true } } } },
    },
    orderBy: [{ semester: { startDate: "desc" } }, { course: { name: "asc" } }, { class: { name: "asc" } }],
  });

  const courses = new Map<string, CourseOption & { assignmentIds: string[] }>();
  for (const a of assignments) {
    const key = courseGroupKey(a.courseId, a.semesterId);
    const course = courses.get(key) ?? {
      key,
      name: a.course.name,
      code: a.course.code,
      semester: `${a.semester.name} · ${a.semester.academicYear.name}`,
      active: a.semester.isActive,
      classes: 0,
      assignmentIds: [],
    };
    course.classes++;
    course.assignmentIds.push(a.id);
    courses.set(key, course);
  }
  const all = [...courses.values()];
  const { course: wanted } = await searchParams;
  const selected = courses.get(wanted ?? "") ?? all.find((c) => c.active) ?? all[0] ?? null;

  const reports = selected
    ? await Promise.all(selected.assignmentIds.map((id) => getClassResultReport(ctx.user.id, id)))
    : [];
  const classes = reports.flatMap((r): ClassReport[] =>
    r
      ? [
          {
            assignmentId: r.assignment.id,
            classLabel: formatClassLabel(r.assignment.class),
            assessments: r.assessments,
            students: r.students.map((s) => ({
              enrollmentId: s.enrollmentId,
              studentNo: s.studentNo,
              studentName: s.studentName,
              groupName: s.groupName,
              marks: s.marks,
              work: s.work,
              carriedOver: s.carriedOver,
              carriedSubtotal: s.carriedSubtotal,
            })),
          },
        ]
      : []
  );

  const strip = (c: (typeof all)[number]): CourseOption => ({
    key: c.key,
    name: c.name,
    code: c.code,
    semester: c.semester,
    active: c.active,
    classes: c.classes,
  });
  return (
    <ReportsClient
      key={selected?.key ?? "none"}
      courses={all.map(strip)}
      selected={selected ? strip(selected) : null}
      classes={classes}
      lecturerName={ctx.user.fullName}
    />
  );
}
